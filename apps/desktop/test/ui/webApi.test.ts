// @vitest-environment jsdom
// The website's stand-in for the app's API (renderer/web/webApi.ts): what a browser can keep for the visit, what it
// fetches, and what it refuses because only the app can do it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HiltInput, HiltInfo, PackInfo } from '../../src/shared/api';
import type { HiltFit } from '../../src/shared/demoSettings';
import type { LookDef } from '@hiltwright/core';

type Api = typeof import('../../src/renderer/web/webApi');
type FetchReply = { ok: boolean; status: number; json?: () => Promise<unknown>; arrayBuffer?: () => Promise<ArrayBuffer> };

const fetchStub = vi.fn();

/** A fresh copy of the module, as a new page load would be: it reads storage as it loads. */
async function load(): Promise<Api> {
  vi.resetModules();
  return import('../../src/renderer/web/webApi');
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  fetchStub.mockReset().mockRejectedValue(new Error('offline'));
  vi.stubGlobal('fetch', fetchStub);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const look = (id: string, code = 'StylePtr<Black>()', name = id): LookDef => ({ id, name, source: 'pasted', by: 'you', code, header: null, roles: [] } as unknown as LookDef);
const STYLES_KEY = 'hiltwright.web.styles';
const NEEDS = 'This needs the Hiltwright app.';
/** Call something that may throw at once or reject later, and give back its rejection. */
const rejection = (fn: () => unknown) => expect((async () => fn())());

describe('the basics', () => {
  it('says it is the website, on the web', async () => {
    const { webApi } = await load();
    expect(webApi.appVersion).toBe('website');
    expect(webApi.platform).toBe('web');
  });

  it('installs itself as window.hiltwright, and exports what it needs the app for', async () => {
    const mod = await load();
    expect(window.hiltwright).toBe(mod.webApi);
    expect(mod.NEEDS_APP).toBe(NEEDS);
  });
});

describe('styles last the visit', () => {
  it('lists a style once it is added', async () => {
    const { webApi } = await load();
    expect(await webApi.looks.list()).toEqual([]);
    const after = await webApi.looks.add(look('a'));
    expect(after.map((l) => l.id)).toEqual(['a']);
    expect((await webApi.looks.list()).map((l) => l.id)).toEqual(['a']);
  });

  it('replaces a style added again under the same id', async () => {
    const { webApi } = await load();
    await webApi.looks.add(look('a', 'StylePtr<Red>()'));
    await webApi.looks.add(look('b'));
    const list = await webApi.looks.add(look('a', 'StylePtr<Blue>()'));
    expect(list).toHaveLength(2);
    expect(list.find((l) => l.id === 'a')!.code).toBe('StylePtr<Blue>()');
  });

  it('replaces a style on update, and says no saber was changed', async () => {
    const { webApi } = await load();
    await webApi.looks.add(look('a', 'StylePtr<Red>()'));
    const r = await webApi.looks.update('a', look('a', 'StylePtr<Green>()'));
    expect(r.sabersUpdated).toBe(0);
    expect(r.looks).toHaveLength(1);
    expect(r.looks[0].code).toBe('StylePtr<Green>()');
  });

  it('adds a style on update when it was not there', async () => {
    const { webApi } = await load();
    const r = await webApi.looks.update('new', look('new'));
    expect(r.looks.map((l) => l.id)).toEqual(['new']);
    expect(r.sabersUpdated).toBe(0);
  });

  it('drops a style on remove, and ignores one that is not there', async () => {
    const { webApi } = await load();
    await webApi.looks.add(look('a'));
    await webApi.looks.add(look('b'));
    expect((await webApi.looks.remove('a')).map((l) => l.id)).toEqual(['b']);
    expect((await webApi.looks.remove('zzz')).map((l) => l.id)).toEqual(['b']);
  });

  it('keeps them in session storage, and a fresh page load reads them back', async () => {
    const first = await load();
    await first.webApi.looks.add(look('a', 'StylePtr<Red>()'));
    await first.webApi.looks.add(look('b'));
    expect(JSON.parse(sessionStorage.getItem(STYLES_KEY)!)).toHaveLength(2);
    const second = await load();
    expect((await second.webApi.looks.list()).map((l) => l.id)).toEqual(['a', 'b']);
  });

  it('skips stored entries that have no string id or no string code', async () => {
    sessionStorage.setItem(STYLES_KEY, JSON.stringify([look('ok'), { id: 'no-code', name: 'x' }, { code: 'StylePtr<Red>()' }, { id: 5, code: 'x' }, { id: 'bad-code', code: 7 }, null, 'text']));
    const { webApi } = await load();
    expect((await webApi.looks.list()).map((l) => l.id)).toEqual(['ok']);
  });

  it('starts with no styles when what was stored is not JSON', async () => {
    sessionStorage.setItem(STYLES_KEY, 'not json at all');
    expect(await (await load()).webApi.looks.list()).toEqual([]);
  });

  it('starts with no styles when what was stored is JSON but not a list', async () => {
    sessionStorage.setItem(STYLES_KEY, '{"not":"a list"}');
    expect(await (await load()).webApi.looks.list()).toEqual([]);
  });

  it('does not lose styles while the page is open when storage refuses to save', async () => {
    const { webApi } = await load();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError'); });
    await webApi.looks.add(look('a'));
    await webApi.looks.add(look('b'));
    expect((await webApi.looks.list()).map((l) => l.id)).toEqual(['a', 'b']);
  });

  it('starts empty, and works, when storage cannot even be read', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('SecurityError'); });
    const { webApi } = await load();
    expect(await webApi.looks.list()).toEqual([]);
    await webApi.looks.add(look('a'));
    expect((await webApi.looks.list()).map((l) => l.id)).toEqual(['a']);
  });

  it('cannot import a file: that needs the app', async () => {
    const { webApi } = await load();
    await rejection(() => webApi.looks.importFile()).rejects.toThrow(NEEDS);
  });
});

describe('theme', () => {
  it('stores a theme in local storage and gives back its id', async () => {
    const { webApi } = await load();
    expect(await webApi.theme.set('hoth')).toBe('hoth');
    expect(localStorage.getItem('hiltwright.web.theme')).toContain('hoth');
  });

  it('gives the fallback theme for an id it does not know, and stores that', async () => {
    const { THEMES, themeById } = await import('../../src/shared/themes');
    const { webApi } = await load();
    const got = await webApi.theme.set('no-such-theme');
    expect(got).toBe(themeById('no-such-theme').id);
    expect(got).toBe(THEMES[0].id);
    expect(localStorage.getItem('hiltwright.web.theme')).toContain(got);
    expect(localStorage.getItem('hiltwright.web.theme')).not.toContain('no-such-theme');
  });

  it('opens an old theme id as the theme it became', async () => {
    const { webApi } = await load();
    expect(await webApi.theme.set('saberbench')).toBe('original');
  });

  it('starts with what was stored on the last visit, or with nothing', async () => {
    expect((await load()).webApi.theme.initial).toBe('');
    await (await load()).webApi.theme.set('naboo');
    expect((await load()).webApi.theme.initial).toBe('naboo');
  });

  it('starts with nothing when storage cannot be read', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('SecurityError'); });
    expect((await load()).webApi.theme.initial).toBe('');
  });
});

describe('drafts', () => {
  it('keeps a draft for the visit, with when it was kept', async () => {
    const { webApi } = await load();
    expect(await webApi.drafts.get('style-editor')).toBeNull();
    const t0 = Date.now();
    await webApi.drafts.put('style-editor', { name: 'Ember', n: [1, 2] });
    const got = (await webApi.drafts.get('style-editor'))!;
    expect(got.key).toBe('style-editor');
    expect(got.value).toEqual({ name: 'Ember', n: [1, 2] });
    expect(Math.abs(new Date(got.savedAt).getTime() - t0)).toBeLessThan(5000);
  });

  it('replaces a draft kept under the same key, and keeps keys apart', async () => {
    const { webApi } = await load();
    await webApi.drafts.put('a', 1);
    await webApi.drafts.put('b', 'two');
    await webApi.drafts.put('a', 3);
    expect((await webApi.drafts.get('a'))!.value).toBe(3);
    expect((await webApi.drafts.get('b'))!.value).toBe('two');
  });

  it('clears a draft, and only that one', async () => {
    const { webApi } = await load();
    await webApi.drafts.put('a', 1);
    await webApi.drafts.put('b', 2);
    await webApi.drafts.clear('a');
    expect(await webApi.drafts.get('a')).toBeNull();
    expect((await webApi.drafts.get('b'))!.value).toBe(2);
    await webApi.drafts.clear('never-there');
  });

  it('is in session storage, so a fresh page load finds it', async () => {
    await (await load()).webApi.drafts.put('a', { x: 1 });
    expect((await (await load()).webApi.drafts.get('a'))!.value).toEqual({ x: 1 });
  });
});

describe('hilts loaded in the visit', () => {
  const input = (name: string, bytes = [1, 2, 3], over: Partial<HiltInput> = {}): HiltInput => ({ format: 'glb', data: new Uint8Array(bytes).buffer, sideFiles: [], name, ...over });
  const added = (r: unknown) => (r as { added: HiltInfo }).added;

  it('adds a hilt under a new id and lists it', async () => {
    const { webApi } = await load();
    const r = await webApi.hilts.add(input('Mace'), 'new');
    expect(added(r).name).toBe('Mace');
    expect(added(r).format).toBe('glb');
    expect(added(r).id).toBeTruthy();
    expect((await webApi.hilts.list()).map((h) => h.name)).toEqual(['Mace']);
  });

  it('keeps the credit it came with', async () => {
    const { webApi } = await load();
    const r = await webApi.hilts.add(input('Mace', [1], { creator: 'Someone' }), 'new');
    expect(added(r).creator).toBe('Someone');
  });

  it('reports the hilt already there when another has the same name in mode "new"', async () => {
    const { webApi } = await load();
    const first = added(await webApi.hilts.add(input('Mace'), 'new'));
    const second = await webApi.hilts.add(input('Mace', [9]), 'new');
    expect(second).toEqual({ taken: { id: first.id, name: 'Mace' } });
    expect(await webApi.hilts.list()).toHaveLength(1);
  });

  it('adds under "<name> (2)" in the other modes', async () => {
    const { webApi } = await load();
    await webApi.hilts.add(input('Mace'), 'new');
    const both = added(await webApi.hilts.add(input('Mace', [4]), 'keepBoth'));
    expect(both.name).toBe('Mace (2)');
    expect((await webApi.hilts.list()).map((h) => h.name)).toEqual(['Mace', 'Mace (2)']);
  });

  it('swaps the model of a hilt on replace, keeping its id, name and fit', async () => {
    const { webApi } = await load();
    const first = added(await webApi.hilts.add(input('Mace', [1, 1, 1]), 'new'));
    const fit: HiltFit = { flip: true, rollDeg: 30, lengthCm: 28 };
    await webApi.hilts.setFit(first.id, fit);
    const again = added(await webApi.hilts.add(input('Another name', [7, 7]), { replace: first.id }));
    expect(again.id).toBe(first.id);
    expect(again.name).toBe('Mace');
    expect(again.fit).toEqual(fit);
    expect(new Uint8Array((await webApi.hilts.model(first.id)).data as ArrayBuffer)).toEqual(new Uint8Array([7, 7]));
    expect(await webApi.hilts.list()).toHaveLength(1);
  });

  it('gives a hilt\'s model back', async () => {
    const { webApi } = await load();
    const h = added(await webApi.hilts.add(input('Mace', [5, 6, 7], { format: 'stl' }), 'new'));
    const m = await webApi.hilts.model(h.id);
    expect(m.format).toBe('stl');
    expect(Array.from(new Uint8Array(m.data as ArrayBuffer))).toEqual([5, 6, 7]);
    expect(m.sideFiles).toEqual([]);
  });

  it('says a hilt is no longer here when its model is asked for after it is gone, or never was', async () => {
    const { webApi } = await load();
    await rejection(() => webApi.hilts.model('nope')).rejects.toThrow('That hilt is no longer here.');
    const h = added(await webApi.hilts.add(input('Mace'), 'new'));
    await webApi.hilts.remove(h.id);
    await rejection(() => webApi.hilts.model(h.id)).rejects.toThrow('That hilt is no longer here.');
    expect(await webApi.hilts.list()).toEqual([]);
  });

  it('keeps a hilt\'s fit and credit when they are changed', async () => {
    const { webApi } = await load();
    const h = added(await webApi.hilts.add(input('Mace'), 'new'));
    const fit: HiltFit = { flip: false, rollDeg: 90, lengthCm: null };
    await webApi.hilts.setFit(h.id, fit);
    await webApi.hilts.setCreator(h.id, 'Maker');
    const now = (await webApi.hilts.list())[0];
    expect(now.fit).toEqual(fit);
    expect(now.creator).toBe('Maker');
  });

  it('keeps pack fits for the visit, and lets one be reset', async () => {
    const { webApi } = await load();
    expect(await webApi.hilts.packFits()).toEqual({});
    const fit: HiltFit = { flip: true, rollDeg: 10, lengthCm: 30 };
    await webApi.hilts.setPackFit('punk-saber', fit);
    expect(await webApi.hilts.packFits()).toEqual({ 'punk-saber': fit });
    await webApi.hilts.resetPackFit('punk-saber');
    expect(await webApi.hilts.packFits()).toEqual({});
  });

  it('starts every visit with none of them', async () => {
    const first = await load();
    await first.webApi.hilts.add(input('Mace'), 'new');
    await first.webApi.hilts.setPackFit('punk-saber', { flip: false, rollDeg: 0, lengthCm: null });
    const second = await load();
    expect(await second.webApi.hilts.list()).toEqual([]);
    expect(await second.webApi.hilts.packFits()).toEqual({});
  });

  it('remembers the room\'s scene, and nothing about the chosen hilt', async () => {
    const first = await load();
    const scene = { background: 'dark', floor: false } as unknown as Parameters<Api['webApi']['hilts']['setRoom']>[0]['scene'];
    await first.webApi.hilts.setRoom({ scene, chosen: 'pack:punk-saber' });
    const room = await first.webApi.hilts.room();
    expect(room.scene).toEqual(scene);
    expect(room.chosen).toBeNull();
    const second = await load();
    expect((await second.webApi.hilts.room()).scene).toEqual(scene);
  });

  it('has no scene before one is set, and always says this page origin is adopted', async () => {
    const { webApi } = await load();
    const room = await webApi.hilts.room();
    expect(room.scene).toBeNull();
    expect(room.chosen).toBeNull();
    expect(room.adopted).toContain(window.location.origin);
  });
});

describe('published hilts', () => {
  const manifest = { id: 'punk-saber', kind: 'hilt', name: 'Punk Saber', creator: 'someone', licence: 'CC BY 4.0', allow: { copyToCard: false, demoPlayback: true }, fit: { flip: false, rollDeg: 0, lengthCm: 30 }, packed: '2026-01-01' };
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]);
  const indices = new Uint32Array([0, 1, 2]);
  const groups = [{ start: 0, count: 3, color: [1, 0.5, 0] as [number, number, number], metalness: 0.2, roughness: 0.8, name: 'body' }];
  const json = { ...manifest, positions: positions.length, normals: normals.length, indices: indices.length, groups };
  const bin = (() => {
    const out = new Uint8Array(positions.byteLength + normals.byteLength + indices.byteLength);
    out.set(new Uint8Array(positions.buffer), 0);
    out.set(new Uint8Array(normals.buffer), positions.byteLength);
    out.set(new Uint8Array(indices.buffer), positions.byteLength + normals.byteLength);
    return out;
  })();
  const arrayBufferOf = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

  function serve(over: { json?: Partial<FetchReply>; bin?: Partial<FetchReply> } = {}) {
    fetchStub.mockImplementation(async (url: unknown) => {
      const u = String(url);
      if (u.endsWith('hilts/punk-saber.json')) return { ok: true, status: 200, json: async () => json, ...over.json } satisfies FetchReply;
      if (u.endsWith('hilts/punk-saber.bin')) return { ok: true, status: 200, arrayBuffer: async () => arrayBufferOf(bin), ...over.bin } satisfies FetchReply;
      return { ok: false, status: 404 } satisfies FetchReply;
    });
  }

  it('lists the one published hilt, with its info and where its model is, and no mesh sizes', async () => {
    serve();
    const { webApi } = await load();
    const list = await webApi.packs.list();
    expect(list).toHaveLength(1);
    const p = list[0] as PackInfo & Record<string, unknown>;
    expect(p).toMatchObject({ id: 'punk-saber', kind: 'hilt', name: 'Punk Saber', creator: 'someone', licence: 'CC BY 4.0', allow: manifest.allow, fit: manifest.fit, file: 'hilts/punk-saber.bin', sounds: 0 });
    for (const k of ['positions', 'normals', 'indices', 'groups']) expect(p).not.toHaveProperty(k);
  });

  it('lists nothing when the hilt cannot be fetched', async () => {
    const { webApi } = await load();
    expect(await webApi.packs.list()).toEqual([]);
  });

  it('lists nothing when the fetch is not ok', async () => {
    serve({ json: { ok: false, status: 404 } });
    const { webApi } = await load();
    expect(await webApi.packs.list()).toEqual([]);
  });

  it('gives the mesh as typed arrays split by the counts, with its groups, fit, name and credit', async () => {
    serve();
    const { webApi } = await load();
    const m = await webApi.packs.mesh('punk-saber');
    expect(m.positions).toBeInstanceOf(Float32Array);
    expect(m.normals).toBeInstanceOf(Float32Array);
    expect(m.indices).toBeInstanceOf(Uint32Array);
    expect(Array.from(m.positions)).toEqual(Array.from(positions));
    expect(Array.from(m.normals)).toEqual(Array.from(normals));
    expect(Array.from(m.indices)).toEqual(Array.from(indices));
    expect(m.groups).toEqual(groups);
    expect(m.fit).toEqual(manifest.fit);
    expect(m.name).toBe('Punk Saber');
    expect(m.creator).toBe('someone');
  });

  it('refuses a hilt that is not published here', async () => {
    serve();
    const { webApi } = await load();
    await rejection(() => webApi.packs.mesh('mace')).rejects.toThrow('The hilt mace is not on this website.');
  });

  it('says so when the model could not be fetched', async () => {
    serve({ bin: { ok: false, status: 503 } });
    const { webApi } = await load();
    await rejection(() => webApi.packs.mesh('punk-saber')).rejects.toThrow('could not be fetched (503)');
  });

  it('says so when the model came back the wrong size', async () => {
    serve({ bin: { arrayBuffer: async () => arrayBufferOf(bin.slice(0, bin.length - 4)) } });
    const { webApi } = await load();
    await rejection(() => webApi.packs.mesh('punk-saber')).rejects.toThrow('came back damaged');
  });

  it('says so when the model came back too long', async () => {
    serve({ bin: { arrayBuffer: async () => arrayBufferOf(new Uint8Array([...bin, 0, 0, 0, 0])) } });
    const { webApi } = await load();
    await rejection(() => webApi.packs.mesh('punk-saber')).rejects.toThrow('came back damaged');
  });
});

describe('everything else needs the app', () => {
  it('rejects a call to a namespace the website lacks, naming it', async () => {
    const { webApi } = await load();
    const api = webApi as unknown as Record<string, Record<string, () => unknown>>;
    await rejection(() => api.library.list()).rejects.toThrow(`${NEEDS} (library.list)`);
    await rejection(() => api.flash.usb()).rejects.toThrow(`${NEEDS} (flash.usb)`);
  });

  it('rejects a member the website lacks in a namespace it has', async () => {
    const { webApi } = await load();
    const api = webApi as unknown as Record<string, Record<string, (...a: unknown[]) => unknown>>;
    await rejection(() => api.fontLibrary.remove('Kylo')).rejects.toThrow(`${NEEDS} (fontLibrary.remove)`);
    await rejection(() => api.hilts.export()).rejects.toThrow(`${NEEDS} (hilts.export)`);
  });

  it('gives an unsubscribe for an "on…" member, which never calls back', async () => {
    const { webApi } = await load();
    const api = webApi as unknown as Record<string, Record<string, (cb: () => void) => () => void>>;
    const cb = vi.fn();
    const off = api.usb.onChange(cb);
    expect(typeof off).toBe('function');
    expect(() => off()).not.toThrow();
    const offSd = webApi.sd.onReadFontProgress(cb);
    expect(typeof offSd).toBe('function');
    expect(() => offSd()).not.toThrow();
    await new Promise((r) => setTimeout(r, 20));
    expect(cb).not.toHaveBeenCalled();
  });
});

describe('sound fonts opened for the visit', () => {
  it('lists the fonts opened in the page and reads their sounds, and refuses one that is not open', async () => {
    const { webApi } = await load();
    const { rememberFonts } = await import('../../src/renderer/web/webFonts');
    rememberFonts([{ file: new File(['hum!'], 'hum01.wav'), path: 'Ember/hum01.wav' }]);
    const list = await webApi.fontLibrary.list();
    expect(list.map((f) => f.folder)).toContain('Ember');
    const sounds = await webApi.fontLibrary.readFont('Ember');
    expect(Object.keys(sounds.files)).toEqual(['hum01.wav']);
    await rejection(() => webApi.fontLibrary.readFont('Nowhere')).rejects.toThrow('not open here');
  });
});
