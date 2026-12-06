// Main's IPC surface (main/ipc.ts registerIpc): every request the page can make has a handler, and every handler
// treats what the page sends as untrusted. Covered here: the saber library, preset banks, styles, the guided tour,
// board access, beta updates, and failures reaching the run log. Cards, opening things and firmware are in
// ipc.cards.test.ts. Each test registers the handlers afresh against its own temporary data folder.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { LookDef, PresetBank } from '@hiltwright/core';
import type { SaberRecord } from '../src/shared/api';
import { TOUR_REFUSAL } from '../src/main/tourGuard';
import { bank, caller, firmware, identity, preset, starterModel, style, type IpcState } from './ipc.harness';

const s = vi.hoisted(() => ({
  handlers: new Map(), userData: '', appPath: '', version: '0.3.0',
  openExternal: vi.fn(async () => undefined), openPath: vi.fn(async () => ''), showItemInFolder: vi.fn(),
})) as IpcState;
vi.mock('electron', async () => (await import('./ipc.harness')).electronStub(s));

const ENV = ['HILTWRIGHT_USER_DATA', 'HILTWRIGHT_SD_ROOT', 'HILTWRIGHT_SD_SERIAL', 'HILTWRIGHT_BUILD_ROOT', 'HILTWRIGHT_PACKS', 'HILTWRIGHT_NO_BOARD', 'HILTWRIGHT_TOOLCHAIN_DIR'];
let saved: Record<string, string | undefined> = {};
let root = '';
const call = caller(s);

beforeEach(async () => {
  saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
  root = await mkdtemp(join(tmpdir(), 'hw-ipc-'));
  s.userData = join(root, 'userData');
  s.appPath = join(root, 'app');
  await mkdir(s.userData, { recursive: true });
  await mkdir(join(root, 'card'), { recursive: true });
  for (const k of ENV) delete process.env[k];
  process.env.HILTWRIGHT_USER_DATA = s.userData;
  // Any look for cards sees only this folder, never a real drive; builds go to the temporary folder too.
  process.env.HILTWRIGHT_SD_ROOT = join(root, 'card');
  process.env.HILTWRIGHT_BUILD_ROOT = join(root, 'builds');
  s.handlers.clear();
  s.openExternal.mockClear(); s.openPath.mockClear(); s.showItemInFolder.mockClear();
  vi.resetModules();
  const electron = await import('electron');
  // Never the owner's real data folder.
  expect(electron.app.getPath('userData')).toBe(s.userData);
  const { registerIpc } = await import('../src/main/ipc');
  registerIpc();
});

afterEach(async () => {
  // A test that started the tour leaves main's tour state on; it lives in the module set reset before the next test.
  for (const k of ENV) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  vi.restoreAllMocks();
  await rm(root, { recursive: true, force: true });
});

const list = () => call('library:list') as Promise<SaberRecord[]>;
const connect = (over: Record<string, unknown> = {}) =>
  call('library:upsert', { identity: identity(), presets: [preset('One')], fonts: ['Kyber'], tracks: ['tracks/theme.wav'], ...over }) as Promise<SaberRecord>;

describe('every request the page can make', () => {
  it('has a handler in main', () => {
    const preload = readFileSync(fileURLToPath(new URL('../src/preload/index.ts', import.meta.url)), 'utf8');
    const channels = [...new Set([...preload.matchAll(/ipcRenderer\.invoke\('([^']+)'/g)].map((m) => m[1]))];
    expect(channels.length).toBeGreaterThan(80);
    const missing = channels.filter((c) => !s.handlers.has(c));
    expect(missing).toEqual([]);
  });
});

describe('the saber library', () => {
  it('a saber read from a board is remembered and listed', async () => {
    const rec = await connect({ name: 'Kylo' });
    expect(rec.name).toBe('Kylo');
    const all = await list();
    expect(all.map((r) => r.id)).toEqual([rec.id]);
    expect(all[0].presets.map((p) => p.name)).toEqual(['One']);
    expect(all[0].fonts).toEqual(['Kyber']);
    expect(all[0].identity.usbSerial).toBe('209133815232');
  });

  it('renames a saber', async () => {
    const rec = await connect();
    const renamed = await call('library:rename', rec.id, 'Ahsoka') as SaberRecord;
    expect(renamed.name).toBe('Ahsoka');
    expect((await list())[0].name).toBe('Ahsoka');
  });

  it('stores a build model and a firmware record, and clears each with null', async () => {
    const rec = await connect();
    await call('library:update', rec.id, { model: starterModel('hiltwright_kylo') });
    let [r] = await list();
    expect(r.model?.name).toBe('hiltwright_kylo');
    await call('library:update', rec.id, { firmware: firmware() });
    [r] = await list();
    expect(r.firmware?.hash).toBe('abc123def456');
    expect(r.model?.name).toBe('hiltwright_kylo');
    await call('library:update', rec.id, { model: null });
    [r] = await list();
    expect(r.model).toBeUndefined();
    expect(r.firmware?.hash).toBe('abc123def456');
    await call('library:update', rec.id, { firmware: null });
    [r] = await list();
    expect(r.firmware).toBeUndefined();
  });

  it('replaces the presets as last read', async () => {
    const rec = await connect();
    await call('library:update', rec.id, { presets: [preset('Two'), preset('Three')] });
    expect((await list())[0].presets.map((p) => p.name)).toEqual(['Two', 'Three']);
  });

  it('removes a saber', async () => {
    const a = await connect();
    const b = await connect({ identity: identity({ usbSerial: '207A349A5430' }) });
    await call('library:remove', a.id);
    expect((await list()).map((r) => r.id)).toEqual([b.id]);
  });

  describe('refuses ids and names that are not short strings', () => {
    it('an id that is not a string', async () => {
      await connect();
      for (const bad of [42, null, undefined, {}, ['a']]) {
        await expect(call('library:rename', bad, 'Name')).rejects.toThrow('Expected a short string');
        await expect(call('library:remove', bad)).rejects.toThrow('Expected a short string');
        await expect(call('library:update', bad, { presets: [] })).rejects.toThrow('Expected a short string');
      }
      expect(await list()).toHaveLength(1);
    });

    it('an id over 40 characters', async () => {
      await connect();
      const long = 'a'.repeat(41);
      await expect(call('library:rename', long, 'Name')).rejects.toThrow('Expected a short string');
      await expect(call('library:remove', long)).rejects.toThrow('Expected a short string');
      await expect(call('library:update', long, { presets: [] })).rejects.toThrow('Expected a short string');
    });

    it('an id of 40 characters is let through to the library, which does not know it', async () => {
      await expect(call('library:rename', 'a'.repeat(40), 'Name')).rejects.toThrow(/Unknown saber/);
    });

    it('a name that is not a string, or over 80 characters', async () => {
      const rec = await connect({ name: 'Kylo' });
      for (const bad of [7, null, { name: 'x' }, 'n'.repeat(81)]) {
        await expect(call('library:rename', rec.id, bad)).rejects.toThrow('Expected a short string');
      }
      await expect(call('library:plan', 'p'.repeat(81), starterModel())).rejects.toThrow('Expected a short string');
      await expect(call('library:plan', 12, starterModel())).rejects.toThrow('Expected a short string');
      expect((await list()).map((r) => r.name)).toEqual(['Kylo']);
    });

    it('a name of exactly 80 characters is accepted', async () => {
      const rec = await connect();
      const name = 'n'.repeat(80);
      expect((await call('library:rename', rec.id, name) as SaberRecord).name).toBe(name);
    });
  });

  describe('preset lists', () => {
    it('refuses a preset list that is not an array', async () => {
      await expect(connect({ presets: 'Preset 1' })).rejects.toThrow('Expected a preset list');
      await expect(connect({ presets: { 0: preset('One') } })).rejects.toThrow('Expected a preset list');
      expect(await list()).toEqual([]);
      const rec = await connect();
      await expect(call('library:update', rec.id, { presets: 'none' })).rejects.toThrow('Expected a preset list');
      expect((await list())[0].presets.map((p) => p.name)).toEqual(['One']);
    });

    it('refuses more than 200 presets, and takes 200', async () => {
      const many = (n: number) => Array.from({ length: n }, (_, i) => preset(`P${i}`));
      await expect(connect({ presets: many(201) })).rejects.toThrow('Expected a preset list');
      const rec = await connect({ presets: many(200) });
      expect(rec.presets).toHaveLength(200);
      await expect(call('library:update', rec.id, { presets: many(201) })).rejects.toThrow('Expected a preset list');
      expect((await list())[0].presets).toHaveLength(200);
    });

    it('cleans each preset: missing text becomes empty, styles stay strings, a variation that is not a number is 0', async () => {
      const rec = await connect({ presets: [{ styles: ['builtin 0 1', 'builtin 0 2'], variation: 'lots' }, { font: 'Kyber', track: 't.wav', name: 'Two', styles: ['builtin 1 1'], variation: 12 }] });
      const [p1, p2] = rec.presets;
      expect(p1.font).toBe('');
      expect(p1.track).toBe('');
      expect(p1.name).toBe('');
      expect(p1.variation).toBe(0);
      expect(p1.styles).toEqual(['builtin 0 1', 'builtin 0 2']);
      expect(p2).toMatchObject({ font: 'Kyber', track: 't.wav', name: 'Two', styles: ['builtin 1 1'], variation: 12 });
      // What was stored is the cleaned version.
      expect((await list())[0].presets[0]).toMatchObject({ font: '', track: '', name: '', variation: 0 });
    });

    it('cleans presets sent with an update too', async () => {
      const rec = await connect();
      const r = await call('library:update', rec.id, { presets: [{ name: 'Only', variation: null }] }) as SaberRecord;
      expect(r.presets[0]).toMatchObject({ name: 'Only', font: '', track: '', variation: 0 });
    });
  });

  describe('an identity of the wrong shape is cleaned rather than refused', () => {
    it('fields of the wrong type become null, long strings are cut to 200 characters', async () => {
      const rec = await connect({
        identity: { usbSerial: 42, configName: `config/${'c'.repeat(400)}.h`, version: { v: 8 }, prop: ['fett263'], buttons: 'two', installed: 'Sep 24 2026', pixelBlades: [132], bladeConfig: '0' },
      });
      const id = rec.identity;
      expect(id.usbSerial).toBeNull();
      expect(id.version).toBeNull();
      expect(id.prop).toBeNull();
      expect(id.configName).toHaveLength(200);
      expect(id.configName!.startsWith('config/ccc')).toBe(true);
      expect(id.installed).toBe('Sep 24 2026');
      expect(id.buttons).toBeNull();
      expect(id.bladeConfig).toBeNull();
      expect(id.pixelBlades).toEqual([132]);
    });

    it('pixel counts keep only numbers, at most 16 of them', async () => {
      const sent = [132, '144', 1, null, 2, ...Array.from({ length: 20 }, (_, i) => i + 3)];
      const rec = await connect({ identity: identity({ pixelBlades: sent as unknown as number[] }) });
      const numbers = sent.filter((x): x is number => typeof x === 'number');
      expect(rec.identity.pixelBlades.length).toBeLessThanOrEqual(16);
      expect(rec.identity.pixelBlades.length).toBeGreaterThan(0);
      expect(rec.identity.pixelBlades.every((x) => typeof x === 'number')).toBe(true);
      expect(rec.identity.pixelBlades).toEqual(numbers.slice(0, rec.identity.pixelBlades.length));
    });

    it('numbers in the right fields are kept', async () => {
      const rec = await connect({ identity: identity({ buttons: 3, bladeConfig: 1 }) });
      expect(rec.identity.buttons).toBe(3);
      expect(rec.identity.bladeConfig).toBe(1);
    });
  });

  describe('planning a saber ahead of its hilt', () => {
    it('saves a sound plan as a planned saber with its model', async () => {
      const rec = await call('library:plan', 'Grey', starterModel('hiltwright_grey')) as SaberRecord;
      expect(rec.planned).toBe(true);
      expect(rec.name).toBe('Grey');
      expect(rec.model?.name).toBe('hiltwright_grey');
      expect((await list()).map((r) => r.id)).toEqual([rec.id]);
    });

    it('refuses a plan with a problem, with the first problem found', async () => {
      await expect(call('library:plan', 'Bad', starterModel('3 bad name'))).rejects.toThrow('Config name must be letters, digits and underscores.');
      const noBlades = { ...starterModel(), blades: [] };
      await expect(call('library:plan', 'Bare', noBlades)).rejects.toThrow('At least one blade is needed.');
      expect(await list()).toEqual([]);
    });
  });
});

describe('preset banks', () => {
  const banks = () => call('banks:list') as Promise<PresetBank[]>;

  it('saves a good bank and lists it', async () => {
    const saved = await call('banks:save', bank()) as PresetBank[];
    expect(saved.map((b) => b.id)).toEqual(['bank_abc123']);
    expect((await banks())[0]).toMatchObject({ id: 'bank_abc123', name: 'My set', presets: [{ name: 'One', font: 'Kyber' }] });
  });

  it('takes an id of bank_ and 40 lowercase letters and digits', async () => {
    const id = `bank_${'a1'.repeat(20)}`;
    await call('banks:save', bank({ id }));
    expect((await banks()).map((b) => b.id)).toEqual([id]);
  });

  it('refuses anything that is not a bank', async () => {
    for (const bad of [null, 'bank_abc', 42, [], { id: 'bank_abc' }, { ...bank(), presets: 'none' }, { ...bank(), presets: [{ name: 'One' }] }, { ...bank(), name: 5 }]) {
      await expect(call('banks:save', bad)).rejects.toThrow('Expected a preset bank');
    }
    expect(await banks()).toEqual([]);
  });

  it('refuses an id that is not bank_ and 1 to 40 lowercase letters or digits', async () => {
    for (const id of ['bank_', 'bank_ABC', 'bank_ab-c', 'bank_ab c', 'bnk_abc', 'abc', `bank_${'a'.repeat(41)}`, '../bank_abc', 'bank_abc/..']) {
      await expect(call('banks:save', bank({ id })), id).rejects.toThrow('Expected a preset bank');
    }
    expect(await banks()).toEqual([]);
  });

  it('refuses names and fields far over any sensible length', async () => {
    const huge = 'x'.repeat(100_000);
    await expect(call('banks:save', bank({ name: huge }))).rejects.toThrow();
    await expect(call('banks:save', bank({ presets: [{ name: huge, font: 'Kyber', track: '', looks: {} }] }))).rejects.toThrow();
    await expect(call('banks:save', bank({ presets: [{ name: 'One', font: huge, track: '', looks: {} }] }))).rejects.toThrow();
    await expect(call('banks:save', bank({ presets: [{ name: 'One', font: 'Kyber', track: huge, looks: {} }] }))).rejects.toThrow();
    expect(await banks()).toEqual([]);
  });
});

describe('styles', () => {
  const looks = () => call('looks:list') as Promise<LookDef[]>;

  it('adds a style and lists it', async () => {
    await call('looks:add', style());
    expect((await looks()).map((l) => l.id)).toContain('my_blue');
  });

  it('refuses a value that is not a style', async () => {
    for (const bad of [null, 'StylePtr<Blue>()', 42, { ...style(), id: 'not an id!' }, { ...style(), code: 5 }, { ...style(), name: 'n'.repeat(5000) }]) {
      await expect(call('looks:add', bad)).rejects.toThrow('Expected a style');
    }
    expect((await looks()).map((l) => l.id)).not.toContain('my_blue');
  });

  it('refuses an update whose id is not the style\'s own', async () => {
    await call('looks:add', style());
    await expect(call('looks:update', 'other_style', style({ name: 'Changed' }))).rejects.toThrow('Style id mismatch');
    expect((await looks()).find((l) => l.id === 'my_blue')?.name).toBe('My blue');
  });

  it('refuses an update that is not a style', async () => {
    await expect(call('looks:update', 'my_blue', { id: 'my_blue' })).rejects.toThrow();
  });

  it('saving a style again gives the new version to every saber whose plan uses it', async () => {
    await call('looks:add', style());
    const uses = await call('library:plan', 'Uses', starterModel('hiltwright_uses', [style()])) as SaberRecord;
    const other = await call('library:plan', 'Other', starterModel('hiltwright_other')) as SaberRecord;
    const code = 'StylePtr<Cyan>()';
    const r = await call('looks:update', 'my_blue', style({ name: 'Cyan now', code })) as { looks: LookDef[]; sabersUpdated: number };
    expect(r.sabersUpdated).toBe(1);
    expect(r.looks.find((l) => l.id === 'my_blue')).toMatchObject({ name: 'Cyan now', code });
    const after = await list();
    expect(after.find((x) => x.id === uses.id)?.model?.looks?.[0]).toMatchObject({ id: 'my_blue', code });
    expect(after.find((x) => x.id === other.id)?.model?.looks ?? []).toEqual([]);
    expect((await looks()).find((l) => l.id === 'my_blue')?.code).toBe(code);
  });
});

describe('the guided tour', () => {
  it('refuses requests that change something while it runs, and lets reads through', async () => {
    const rec = await connect({ name: 'Kylo' });
    await call('tour:set', true);
    await expect(call('library:rename', rec.id, 'Tour')).rejects.toThrow(TOUR_REFUSAL);
    await expect(call('banks:save', bank())).rejects.toThrow(TOUR_REFUSAL);
    await expect(call('looks:add', style())).rejects.toThrow(TOUR_REFUSAL);
    await expect(call('library:remove', rec.id)).rejects.toThrow(TOUR_REFUSAL);
    const all = await list();
    expect(all.map((r) => r.name)).toEqual(['Kylo']);
    expect(await call('banks:list')).toEqual([]);
  });

  it('lifts the refusal when it ends', async () => {
    const rec = await connect();
    await call('tour:set', true);
    await expect(call('library:rename', rec.id, 'Tour')).rejects.toThrow(TOUR_REFUSAL);
    await call('tour:set', false);
    expect((await call('library:rename', rec.id, 'After') as SaberRecord).name).toBe('After');
    await call('banks:save', bank());
    expect((await call('banks:list') as PresetBank[]).map((b) => b.id)).toEqual(['bank_abc123']);
  });

  it('anything but true means the tour is off', async () => {
    const rec = await connect();
    for (const notTrue of ['true', 1, 'yes', {}, null]) {
      await call('tour:set', true);
      await call('tour:set', notTrue);
      expect((await call('library:rename', rec.id, `After ${String(notTrue)}`) as SaberRecord).name, String(notTrue)).toBe(`After ${String(notTrue)}`);
    }
  });
});

describe('board access', () => {
  it('is off while HILTWRIGHT_NO_BOARD is set', async () => {
    process.env.HILTWRIGHT_NO_BOARD = '1';
    expect(await call('app:boardAccess')).toBe(false);
  });

  it('is on otherwise', async () => {
    delete process.env.HILTWRIGHT_NO_BOARD;
    expect(await call('app:boardAccess')).toBe(true);
  });
});

describe('beta updates', () => {
  it('refuses anything but on or off', async () => {
    for (const bad of ['true', 1, null, undefined, {}]) {
      await expect(call('updates:setBeta', bad)).rejects.toThrow('Betas are on or off');
    }
  });

  it('turns betas on and off, saved', async () => {
    await call('updates:setBeta', true);
    expect(await call('updates:beta')).toBe(true);
    await call('updates:setBeta', false);
    expect(await call('updates:beta')).toBe(false);
  });
});

describe('a request that fails', () => {
  it('is written to the run log with its channel and why', async () => {
    const original = { log: console.log, warn: console.warn, error: console.error };
    const quiet = () => undefined;
    console.log = quiet; console.warn = quiet; console.error = quiet;
    const { startLog, runLog } = await import('../src/main/log');
    try {
      startLog(s.userData);
      const rec = await connect();
      await expect(call('library:rename', rec.id, 'n'.repeat(81))).rejects.toThrow('Expected a short string');
      await expect(call('banks:save', 'not a bank')).rejects.toThrow('Expected a preset bank');
    } finally {
      runLog()?.close();
      Object.assign(console, original);
    }
    const dir = join(s.userData, 'logs');
    const [file] = await readdir(dir);
    const text = await readFile(join(dir, file), 'utf8');
    expect(text).toMatch(/library:rename.*Expected a short string/);
    expect(text).toMatch(/banks:save.*Expected a preset bank/);
  });

  it('a refusal during the tour is logged too', async () => {
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => { lines.push(a.map(String).join(' ')); });
    await call('tour:set', true);
    await expect(call('banks:save', bank())).rejects.toThrow(TOUR_REFUSAL);
    expect(lines.some((l) => l.includes('banks:save') && l.includes(TOUR_REFUSAL))).toBe(true);
  });
});
