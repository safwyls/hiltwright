// @vitest-environment jsdom
// The demo room's hilts live in the app's data folder; what an earlier version kept in the page's own IndexedDB
// database and localStorage is handed to the app once (hiltStore.ts). jsdom has no IndexedDB, so a small fake stands in.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HiltInfo, HiltMergeResult, LegacyHilts, PackInfo } from '../../src/shared/api';

const MOVED = 'hiltwright.demo.movedToData';
const SCENE = 'hiltwright.demo.scene';
const CHOSEN = 'hiltwright.demo.hilt';

// ---- a minimal IndexedDB: databases(), open(), one object store of records with getAll, getAllKeys, get, openCursor ----

interface Rec { name: string; format: string; data: ArrayBuffer; fit: object; packId?: string; creator?: string }

class Req<T> extends EventTarget {
  result: T | undefined; error: Error | null = null; readyState = 'pending';
  onsuccess: ((e: Event) => void) | null = null; onerror: ((e: Event) => void) | null = null; onupgradeneeded: ((e: Event) => void) | null = null;
  transaction: unknown = null;
  succeed(value: T, before?: () => void) {
    setTimeout(() => {
      this.result = value; this.readyState = 'done'; before?.();
      const ev = new Event('success'); this.dispatchEvent(ev); this.onsuccess?.(ev);
    }, 0);
  }
}

function fakeIndexedDb(existing: Record<string, Rec[]> = {}) {
  const created: string[] = [];
  const opened: string[] = [];
  const store = (records: Rec[]) => ({
    getAll: () => { const r = new Req<Rec[]>(); r.succeed(records.slice()); return r; },
    getAllKeys: () => { const r = new Req<string[]>(); r.succeed(records.map((x) => x.name)); return r; },
    get: (key: string) => { const r = new Req<Rec | undefined>(); r.succeed(records.find((x) => x.name === key)); return r; },
    count: () => { const r = new Req<number>(); r.succeed(records.length); return r; },
    openCursor: () => {
      const r = new Req<unknown>();
      let i = 0;
      const step = () => {
        const value = records[i];
        const cursor = value ? { value, key: value.name, primaryKey: value.name, continue: () => { i++; step(); } } : null;
        r.succeed(cursor, undefined);
      };
      step();
      return r;
    },
  });
  const idb = {
    databases: vi.fn(async () => Object.keys(existing).map((name) => ({ name, version: 1 }))),
    open: vi.fn((name: string) => {
      opened.push(name);
      const r = new Req<unknown>();
      const isNew = !(name in existing);
      if (isNew) { created.push(name); existing[name] = []; }
      const records = existing[name];
      const db = {
        name, version: 1,
        objectStoreNames: { contains: (n: string) => n === 'hilts', length: 1, item: (i: number) => (i === 0 ? 'hilts' : null), [Symbol.iterator]: function* () { yield 'hilts'; } },
        transaction: () => {
          const tx = new EventTarget() as EventTarget & { objectStore: () => unknown; oncomplete: (() => void) | null; error: null };
          tx.oncomplete = null; tx.error = null;
          tx.objectStore = () => store(records);
          setTimeout(() => { const ev = new Event('complete'); tx.dispatchEvent(ev); tx.oncomplete?.(); }, 5);
          return tx;
        },
        close: () => {},
        createObjectStore: () => store(records),
      };
      setTimeout(() => {
        r.result = db;
        if (isNew) { const up = new Event('upgradeneeded'); r.dispatchEvent(up); r.onupgradeneeded?.(up); }
        r.readyState = 'done';
        const ev = new Event('success'); r.dispatchEvent(ev); r.onsuccess?.(ev);
      }, 0);
      return r;
    }),
    deleteDatabase: vi.fn(),
  };
  return { idb, created, opened };
}

// ---- the app's side ----

const api = { hilts: { room: vi.fn(), adopt: vi.fn(), list: vi.fn() } };
const result = (added: number, fits: number, skipped = 0): HiltMergeResult => ({ added, fits, skipped });
const hilt = (name: string, extra: Partial<Rec> = {}): Rec => ({ name, format: 'glb', data: new Uint8Array([1, 2, 3]).buffer, fit: { seatMm: 5 }, ...extra });
const pack = (id: string, name: string, kind: PackInfo['kind'] = 'hilt'): PackInfo => ({ id, kind, name, creator: 'X', licence: 'CC', allow: { copyToCard: true, demoPlayback: true }, file: `${id}.hwpack`, sounds: 0, packed: '' });

async function load() {
  vi.resetModules();
  return import('../../src/renderer/src/hiltStore');
}
const lastAdopt = (): LegacyHilts => api.hilts.adopt.mock.calls[0][0] as LegacyHilts;

beforeEach(() => {
  localStorage.clear();
  api.hilts.room.mockReset().mockResolvedValue({ scene: null, chosen: null, adopted: [] });
  api.hilts.adopt.mockReset().mockResolvedValue(result(0, 0));
  api.hilts.list.mockReset().mockResolvedValue([]);
  Object.assign(window, { hiltwright: api });
  vi.stubGlobal('indexedDB', fakeIndexedDb().idb);
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('bringing an earlier version\'s hilts over', () => {
  it('does nothing, and asks the app nothing, once they have been moved', async () => {
    localStorage.setItem(MOVED, '1');
    const { adoptOnce } = await load();
    expect(await adoptOnce([])).toBeNull();
    expect(api.hilts.room).not.toHaveBeenCalled();
    expect(api.hilts.adopt).not.toHaveBeenCalled();
  });

  it('does nothing when the app says this page origin was already adopted, and remembers that', async () => {
    api.hilts.room.mockResolvedValue({ scene: null, chosen: null, adopted: ['http://elsewhere', location.origin] });
    const { adoptOnce } = await load();
    expect(await adoptOnce([])).toBeNull();
    expect(api.hilts.adopt).not.toHaveBeenCalled();
    expect(localStorage.getItem(MOVED)).toBe('1');
  });

  it('hands over the page\'s origin and no hilts when the old database never existed, without creating it', async () => {
    const fake = fakeIndexedDb();
    vi.stubGlobal('indexedDB', fake.idb);
    const { adoptOnce } = await load();
    await adoptOnce([]);
    expect(api.hilts.adopt).toHaveBeenCalledTimes(1);
    expect(lastAdopt().origin).toBe(location.origin);
    expect(lastAdopt().hilts).toEqual([]);
    expect(fake.created).toEqual([]);
    expect(localStorage.getItem(MOVED)).toBe('1');
  });

  it('hands over the hilts in the old database', async () => {
    const fake = fakeIndexedDb({ 'hiltwright-demo': [hilt('Graflex', { creator: 'Kyber' }), hilt('YS')] });
    vi.stubGlobal('indexedDB', fake.idb);
    const { adoptOnce } = await load();
    await adoptOnce([]);
    const names = lastAdopt().hilts.map((h) => h.name).sort();
    expect(names).toEqual(['Graflex', 'YS']);
    const graflex = lastAdopt().hilts.find((h) => h.name === 'Graflex');
    expect(graflex).toMatchObject({ format: 'glb', creator: 'Kyber', fit: { seatMm: 5 } });
    expect(new Uint8Array(graflex!.data as ArrayBuffer)).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('hands over the scene settings, parsed', async () => {
    localStorage.setItem(SCENE, JSON.stringify({ room: 'hangar', bladeDiameter: 'thick' }));
    const { adoptOnce } = await load();
    await adoptOnce([]);
    expect(lastAdopt().scene).toEqual({ room: 'hangar', bladeDiameter: 'thick' });
  });

  it('leaves the scene out when there is none, or it is not valid JSON', async () => {
    const first = await load();
    await first.adoptOnce([]);
    expect(lastAdopt()).not.toHaveProperty('scene');
    localStorage.clear();
    api.hilts.adopt.mockClear();
    localStorage.setItem(SCENE, '{not json');
    const second = await load();
    await second.adoptOnce([]);
    expect(lastAdopt()).not.toHaveProperty('scene');
  });

  describe('the hilt that was chosen', () => {
    it('is a pack hilt when its name is one in the packs', async () => {
      localStorage.setItem(CHOSEN, 'Punk Saber');
      const { adoptOnce } = await load();
      await adoptOnce([pack('punk-saber', 'Punk Saber')]);
      expect(lastAdopt().chosen).toBe('pack:punk-saber');
    });

    it('is the owner\'s own hilt by name when no pack has that name', async () => {
      localStorage.setItem(CHOSEN, 'Graflex');
      const { adoptOnce } = await load();
      await adoptOnce([pack('punk-saber', 'Punk Saber')]);
      expect(lastAdopt().chosen).toBe('name:Graflex');
    });

    it('is the owner\'s own hilt when they had one with the same name as a pack\'s', async () => {
      vi.stubGlobal('indexedDB', fakeIndexedDb({ 'hiltwright-demo': [hilt('Punk Saber')] }).idb);
      localStorage.setItem(CHOSEN, 'Punk Saber');
      const { adoptOnce } = await load();
      await adoptOnce([pack('punk-saber', 'Punk Saber')]);
      expect(lastAdopt().chosen).toBe('name:Punk Saber');
    });

    it('is still the pack hilt when the old database holds only that pack\'s fit', async () => {
      vi.stubGlobal('indexedDB', fakeIndexedDb({ 'hiltwright-demo': [hilt('Punk Saber', { format: 'pack', packId: 'punk-saber' })] }).idb);
      localStorage.setItem(CHOSEN, 'Punk Saber');
      const { adoptOnce } = await load();
      await adoptOnce([pack('punk-saber', 'Punk Saber')]);
      expect(lastAdopt().chosen).toBe('pack:punk-saber');
    });

    it('is not a pack hilt when the pack of that name is a font pack', async () => {
      localStorage.setItem(CHOSEN, 'Jedi');
      const { adoptOnce } = await load();
      await adoptOnce([pack('jedi', 'Jedi', 'font')]);
      expect(lastAdopt().chosen).toBe('name:Jedi');
    });

    it('is left out when empty, the built-in hilt, or never chosen', async () => {
      for (const v of ['', 'Built-in', null]) {
        localStorage.clear();
        api.hilts.adopt.mockClear();
        if (v !== null) localStorage.setItem(CHOSEN, v);
        const { adoptOnce } = await load();
        await adoptOnce([]);
        expect(lastAdopt()).not.toHaveProperty('chosen');
      }
    });
  });

  it('gives the adopt result when something was added', async () => {
    api.hilts.adopt.mockResolvedValue(result(2, 0, 1));
    const { adoptOnce } = await load();
    expect(await adoptOnce([])).toEqual(result(2, 0, 1));
  });

  it('gives the adopt result when only a pack fit was added', async () => {
    api.hilts.adopt.mockResolvedValue(result(0, 1));
    const { adoptOnce } = await load();
    expect(await adoptOnce([])).toEqual(result(0, 1));
  });

  it('gives null when nothing was added or fitted', async () => {
    api.hilts.adopt.mockResolvedValue(result(0, 0, 4));
    const { adoptOnce } = await load();
    expect(await adoptOnce([])).toBeNull();
  });

  it('fails when the app fails, leaves the page unmarked, and tries again on the next call', async () => {
    api.hilts.adopt.mockRejectedValueOnce(new Error('disk full')).mockResolvedValue(result(1, 0));
    const { adoptOnce } = await load();
    await expect(adoptOnce([])).rejects.toThrow('disk full');
    expect(localStorage.getItem(MOVED)).toBeNull();
    expect(await adoptOnce([])).toEqual(result(1, 0));
    expect(api.hilts.adopt).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem(MOVED)).toBe('1');
  });

  it('shares one run between calls made while it is running', async () => {
    let release: (r: HiltMergeResult) => void = () => {};
    api.hilts.adopt.mockImplementation(() => new Promise<HiltMergeResult>((res) => { release = res; }));
    const { adoptOnce } = await load();
    const a = adoptOnce([]);
    const b = adoptOnce([]);
    await vi.waitFor(() => expect(api.hilts.adopt).toHaveBeenCalled());
    release(result(3, 0));
    expect(await a).toEqual(result(3, 0));
    expect(await b).toEqual(result(3, 0));
    expect(api.hilts.adopt).toHaveBeenCalledTimes(1);
  });
});

describe('listHilts', () => {
  it('adopts first, then lists the hilts the app has', async () => {
    const order: string[] = [];
    api.hilts.adopt.mockImplementation(async () => { order.push('adopt'); return result(1, 0); });
    const infos: HiltInfo[] = [{ id: 'h1', name: 'Graflex', format: 'glb', fit: {} as HiltInfo['fit'] }];
    api.hilts.list.mockImplementation(async () => { order.push('list'); return infos; });
    const { listHilts } = await load();
    expect(await listHilts([])).toEqual(infos);
    expect(order).toEqual(['adopt', 'list']);
  });

  it('lists straight away once everything was moved', async () => {
    localStorage.setItem(MOVED, '1');
    api.hilts.list.mockResolvedValue([]);
    const { listHilts } = await load();
    await listHilts([]);
    expect(api.hilts.adopt).not.toHaveBeenCalled();
    expect(api.hilts.list).toHaveBeenCalledTimes(1);
  });
});

describe('asArrayBuffer', () => {
  it('gives an ArrayBuffer back as it is', async () => {
    const { asArrayBuffer } = await load();
    const b = new Uint8Array([1, 2, 3]).buffer;
    expect(asArrayBuffer(b)).toBe(b);
  });

  it('gives a view\'s own bytes only, not the whole buffer under it', async () => {
    const { asArrayBuffer } = await load();
    const whole = new Uint8Array([9, 9, 1, 2, 3, 9]);
    const out = asArrayBuffer(whole.subarray(2, 5));
    expect(out).toBeInstanceOf(ArrayBuffer);
    expect(out.byteLength).toBe(3);
    expect([...new Uint8Array(out)]).toEqual([1, 2, 3]);
  });

  it('gives a copy, so changing it leaves the view alone', async () => {
    const { asArrayBuffer } = await load();
    const view = new Uint8Array([1, 2, 3]);
    new Uint8Array(asArrayBuffer(view))[0] = 7;
    expect(view[0]).toBe(1);
  });
});
