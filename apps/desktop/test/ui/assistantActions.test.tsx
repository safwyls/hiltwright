// @vitest-environment jsdom
// What the assistant does in the app (assistantActions.ts), against the real saber session and workspace on a simulated
// ProffieOS saber (board.sim.ts): what each tool changes, what it asks first, what it refuses, and what Undo takes back.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';
import { STARTER_LOOKS, defaultTree, lookFingerprint, printStyle, swatchHex, type FirmwareManifest, type LookDef, type SaberConfigModel } from '@hiltwright/core';
import type { FontMeasures, SaberRecord } from '../../src/shared/api';
import type { AppPage, AppToolName } from '../../src/shared/appTools';
import type { AssistantProposal } from '../../src/shared/assistant';
import { placeStyle, runAppTool, type ActionUi, type AppHandle } from '../../src/renderer/src/assistantActions';
import { useBoard } from '../../src/renderer/src/board';
import { FAVOURITES_FIRST_KEY } from '../../src/renderer/src/favouritesFirst';
import type { Target } from '../../src/renderer/src/pageParts';
import { fontLibraryList, fontMeasures, packList, voicePackList } from '../../src/renderer/src/sharedLists';
import type { EditorHandle } from '../../src/renderer/src/StyleEditor';
import { setTourLock } from '../../src/renderer/src/tourLock';
import { duringWork } from '../../src/renderer/src/work';
import { useWorkspace } from '../../src/renderer/src/workspace';
import { SimSaber, installMain, installSerial, run, start, tick, until, type FakeMain, type Log } from './board.sim';
import { modelPreset, planModel } from './L1.fakes';
import { fontPack, libFont, saberRecord, voiceChoice } from './cardTestFakes';

const [PLAIN, OTHER] = STARTER_LOOKS.filter((l) => l.roles.includes('main') && l.args.includes(1));
const CRYSTAL_ONLY = STARTER_LOOKS.find((l) => !l.roles.includes('main'))!;
const MINE: LookDef = { id: 'mine_ember', name: 'Ember', source: 'built', by: 'you', code: 'StylePtr<Red>()', header: null, roles: ['main'], args: [1], preview: '#ff0000', description: 'Mine.', style: defaultTree() } as unknown as LookDef;

/** How the fonts were measured: Lost is deep and harsh, Starlight (a pack) smooth and bright, TeensySF in the middle. Found was not readable. */
const MEASURED: FontMeasures = {
  library: {
    TeensySF: { humLow: 290, humMiddle: 405, humNoise: 0.0088, humShake: 0.215, clashNoise: 0.54, clashOver: 13, ignition: 1.2 },
    Kyberphonic_Lost: { humLow: 120, humMiddle: 260, humNoise: 0.2, humShake: 0.32, clashNoise: 0.7, clashOver: 19, ignition: 1.5 },
  },
  packs: { p1: { humLow: 700, humMiddle: 1300, humNoise: 0.0003, humShake: 0.12, clashNoise: 0.3, clashOver: 6, ignition: 1 } },
};

interface Home { main: FakeMain; sim: SimSaber; app: () => AppHandle; page: { now: AppPage; stay: boolean }; pointed: Target[]; shown: string[]; refreshed: { n: number }; editor: { now: EditorHandle | null } }

/** The app as the assistant works it: the real board and workspaces, with the pages and the editor stood in for. */
async function home(o: { plugged?: boolean; library?: SaberRecord[]; looks?: LookDef[]; configure?: (s: SimSaber, m: FakeMain) => void } = {}): Promise<Home> {
  const log: Log = []; const main = installMain(log); const sim = new SimSaber(log);
  main.library = o.library ?? [];
  o.configure?.(sim, main);
  installSerial(o.plugged === false ? [] : [sim.port]);
  // The lists the assistant reads that the simulated main does not keep.
  const extra: Record<string, Record<string, unknown>> = {
    looks: { list: async () => o.looks ?? [MINE] },
    fontLibrary: { list: async () => [libFont('TeensySF', 1), libFont('Kyberphonic_Lost', 1), libFont('Kyberphonic_Found', 1)], measures: async () => MEASURED },
    packs: { list: async () => [fontPack('p1', 'Starlight'), fontPack('p2', 'Locked', { copy: false })] },
    build: { preview: vi.fn(async () => ({ errors: ['Blade 1 has no data pin.'], warnings: [], config: '' })) },
  };
  const voices = async () => ({ packs: [voiceChoice('v1', 'Butler', 'library' as never), voiceChoice('v2', 'Pilot', 'library' as never)], support: null, source: null, credit: null });
  const base = window.hiltwright as unknown as Record<string, Record<string, unknown>>;
  Object.defineProperty(window, 'hiltwright', { configurable: true, writable: true, value: new Proxy(base, { get: (t, k: string) => (k in extra ? extra[k] : k === 'sd' ? new Proxy(t.sd, { get: (s, f: string) => (f === 'voicePacks' ? voices : s[f]) }) : t[k]) }) });
  await Promise.all([fontLibraryList.refresh(), packList.refresh(), voicePackList.refresh(), fontMeasures.refresh()]);

  const page = { now: 'presets' as AppPage, stay: false }; const pointed: Target[] = []; const shown: string[] = []; const refreshed = { n: 0 }; const editor = { now: null as EditorHandle | null };
  const { result } = renderHook(() => { const board = useBoard(); return { board, ws: useWorkspace(board), liveWs: useWorkspace(board, 'board') }; });
  await until(() => result.current.board.libraryLoaded, 'the saber list to load', 5000);
  if (o.plugged !== false) { await run(() => result.current.board.connect(true)); await until(() => result.current.liveWs.live, 'the saber to be connected'); }
  const app = (): AppHandle => ({
    ...result.current, page: page.now, editor: editor.now,
    go: async (p) => { if (page.stay) return false; page.now = p; return true; },
    show: async (p, s) => { if (page.stay) return false; page.now = p; shown.push(`${p} ${s.what}:${s.id}${s.colour ?? ''}`); return true; },
    openEditor: async (l) => { if (page.stay) return false; editor.now = fakeEditor(l); page.now = 'editor'; return true; },
    point: (p) => { pointed.push(p); }, refresh: () => { refreshed.n++; },
  });
  return { main, sim, app, page, pointed, shown, refreshed, editor };
}
const fakeEditor = (l: LookDef | null, over: Partial<EditorHandle> = {}): EditorHandle => ({ style: () => ({ name: l?.name ?? 'My style', code: 'Red', labels: [] }), take: vi.fn(() => true), save: vi.fn(async () => ({ ...MINE, id: 'saved_1', name: l?.name ?? 'My style' })), savedAs: l?.id ?? null, unsaved: true, ...over });

/** The chat: what was said to be done, and what was asked. */
function chat(answer = true) {
  const done: { text: string; undo?: () => Promise<string | null> }[] = []; const asked: string[] = []; const state = { answer, stopped: false };
  const ui: ActionUi = { done: (text, undo) => { done.push({ text, undo }); }, ask: async (text) => { asked.push(text); return state.answer; }, stopped: () => state.stopped };
  return { ui, done, asked, state };
}
const use = (h: Home, name: AppToolName, args: unknown, c = chat()) => run(() => runAppTool(name, args, h.app, c.ui));
const edit = (over: object = {}) => ({ do: 'edit', preset: null, name: null, font: null, track: null, to: null, ...over });

/** A saber set up in Hiltwright that is not plugged in. */
const away = (model: SaberConfigModel, over: Partial<SaberRecord> = {}): SaberRecord => saberRecord({ id: 'away', name: 'Nihilus', model, presets: [], ...over });
const LIST = () => planModel([modelPreset('TeensySF'), modelPreset('Starlight')], { fonts: ['TeensySF', 'Starlight'], presetsFrom: { name: 'edits made here', at: '2026-12-01T10:00:00.000Z' } });
const saved = (h: Home, id = 'away') => h.main.library.find((s) => s.id === id)!.model!;

/** Firmware Hiltwright built for the simulated saber: PLAIN on every main blade, and OTHER in the last preset's. */
const FIRMWARE: FirmwareManifest = {
  hash: 'fw1', os: 'v7.8', at: '2026-11-01T00:00:00.000Z',
  looks: [PLAIN, OTHER, CRYSTAL_ONLY].map((l) => ({ id: l.id, name: l.name, args: [...l.args], hash: lookFingerprint(l) })),
  presets: [{ name: 'Mara Jade Skywalker', looks: [PLAIN.id, CRYSTAL_ONLY.id] }, { name: 'Valkyrie', looks: [PLAIN.id, CRYSTAL_ONLY.id] }, { name: 'Preset: 3', looks: [OTHER.id, CRYSTAL_ONLY.id] }],
};
/** The plugged-in saber, known to Hiltwright with this firmware. */
const known = async (over: Partial<SaberRecord> = {}, configure?: (s: SimSaber, m: FakeMain) => void) => {
  const h = await home({ configure });
  const id = h.app().liveWs.saber!.id;
  await run(() => h.app().board.updateSaber({ firmware: FIRMWARE, model: planModel([modelPreset('Mara Jade Skywalker', [PLAIN.id, CRYSTAL_ONLY.id]), modelPreset('Valkyrie', [PLAIN.id, CRYSTAL_ONLY.id]), modelPreset('Preset: 3', [OTHER.id, CRYSTAL_ONLY.id])]), ...over }, id));
  await until(() => !!h.app().liveWs.saber?.firmware, 'the firmware to be known');
  h.sim.sent.length = 0;
  return { h, id };
};

beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); vi.spyOn(console, 'log').mockImplementation(() => undefined); });
afterEach(() => { cleanup(); setTourLock(false); document.body.innerHTML = ''; delete document.documentElement.dataset.theme; vi.useRealTimers(); vi.restoreAllMocks(); });

describe('presets in the setup', () => {
  it('are changed in order, at once, and one Undo takes it all back', async () => {
    const h = await home({ plugged: false, library: [away(LIST())] }); const c = chat(); const before = structuredClone(saved(h));
    const r = await use(h, 'change_presets', { where: 'setup', changes: [edit({ do: 'add', font: 'Kyberphonic_Lost' }), edit({ preset: 3, name: 'Lost' }), edit({ do: 'move', preset: 3, to: 1 }), edit({ do: 'remove', preset: 2 })] }, c);
    expect(r.ok, r.text).toBe(true);
    expect(saved(h).presets.map((p) => [p.name, p.font])).toEqual([['Lost', 'Kyberphonic_Lost;common'], ['Starlight', 'Starlight;common']]);
    expect(saved(h).fonts).toContain('Kyberphonic_Lost');
    expect(c.asked).toEqual([]);
    expect(c.done).toHaveLength(1);
    expect(await run(() => c.done[0].undo!())).toBeNull();
    expect(saved(h)).toEqual(before);
  });

  it('are left alone when any part of the request does not fit', async () => {
    const h = await home({ plugged: false, library: [away(LIST())] }); const before = structuredClone(saved(h));
    for (const changes of [[edit({ preset: 1, name: 'A' }), edit({ preset: 1, font: 'Nonexistent' })], [edit({ preset: 9, name: 'A' })], [edit({ preset: 1, font: 'Kyberphonic' })], [edit({ do: 'move', preset: 1, to: 5 })], [], 'x', [{ do: 'explode' }]]) {
      const c = chat(); const r = await use(h, 'change_presets', { where: 'setup', changes }, c);
      expect(r.ok, JSON.stringify(changes)).toBe(false); expect(c.done).toEqual([]);
    }
    expect((await use(h, 'change_presets', { where: 'setup', changes: [edit({ preset: 1, font: 'Kyberphonic' })] })).text).toMatch(/no font called "Kyberphonic".*"Kyberphonic_Lost", "Kyberphonic_Found"/);
    expect(saved(h)).toEqual(before);
    expect(h.main.callsTo('library.update')).toEqual([]);
  });

  it('are not put back over a later change', async () => {
    const h = await home({ plugged: false, library: [away(LIST())] }); const c = chat();
    await use(h, 'change_presets', { where: 'setup', changes: [edit({ preset: 1, name: 'First' })] }, c);
    await use(h, 'change_presets', { where: 'setup', changes: [edit({ preset: 2, name: 'Second' })] }, c);
    expect(await run(() => c.done[0].undo!())).toMatch(/has changed again since/);
    expect(saved(h).presets.map((p) => p.name)).toEqual(['First', 'Second']);
    expect(await run(() => c.done[1].undo!())).toBeNull();
    expect(await run(() => c.done[0].undo!())).toBeNull();
    expect(saved(h).presets.map((p) => p.name)).toEqual(['TeensySF', 'Starlight']);
  });

  it('start a list from the saber\'s own, which stays as it is, and Undo leaves no list behind', async () => {
    const { h, id } = await known(); const c = chat();
    const r = await use(h, 'change_presets', { where: 'setup', changes: [edit({ preset: 2, name: 'Mara' })] }, c);
    expect(r.ok, r.text).toBe(true);
    const m = saved(h, id);
    expect(m.presetsFrom).toMatchObject({ name: 'edits made here', base: [{ name: 'Mara Jade Skywalker', font: 'Mara Jade Skywalker;common' }, { name: 'Valkyrie' }, { name: 'Preset: 3' }] });
    // Every preset keeps the styles it had.
    expect(m.presets.map((p) => [p.name, p.looks])).toEqual([['Mara Jade Skywalker', [PLAIN.id, CRYSTAL_ONLY.id]], ['Mara', [PLAIN.id, CRYSTAL_ONLY.id]], ['Preset: 3', [OTHER.id, CRYSTAL_ONLY.id]]]);
    expect(h.sim.writes()).toEqual([]);
    expect(await run(() => c.done[0].undo!())).toBeNull();
    expect(saved(h, id).presetsFrom).toBeUndefined();
  });

  it('wait while a job uses the setup, and during the tour', async () => {
    const h = await home({ plugged: false, library: [away(LIST())] }); const before = structuredClone(saved(h));
    let end!: () => void; const job = duringWork('install' as never, () => new Promise<void>((r) => { end = r; }));
    expect((await use(h, 'change_presets', { where: 'setup', changes: [edit({ preset: 1, name: 'A' })] })).text).toMatch(/busy with a job/);
    end(); await job;
    setTourLock(true);
    expect((await use(h, 'change_presets', { where: 'setup', changes: [edit({ preset: 1, name: 'A' })] })).text).toMatch(/guided tour/);
    expect(saved(h)).toEqual(before);
  });

  it('say so when there is no saber to set up', async () => {
    const h = await home({ plugged: false });
    expect((await use(h, 'change_presets', { where: 'setup', changes: [edit({ do: 'add' })] })).text).toMatch(/no saber to set up yet/);
  });
});

describe('fonts and voices', () => {
  it('are chosen, and a font a preset uses stays', async () => {
    const h = await home({ plugged: false, library: [away({ ...LIST(), fonts: ['TeensySF', 'Starlight', 'Spare'] })] }); const c = chat();
    const r = await use(h, 'choose_fonts', { add: ['kyberphonic_lost'], drop: ['Spare'], voice_pack: 'Butler' }, c);
    expect(r.ok, r.text).toBe(true);
    expect(saved(h)).toMatchObject({ fonts: ['TeensySF', 'Starlight', 'Kyberphonic_Lost'], voicePack: 'v1' });
    const kept = await use(h, 'choose_fonts', { add: [], drop: ['Starlight'], voice_pack: null }, c);
    expect(kept).toMatchObject({ ok: false, text: expect.stringMatching(/still used by preset 2/) });
    // One the maker does not allow on a card is not offered.
    expect((await use(h, 'choose_fonts', { add: ['Locked'], drop: [], voice_pack: null })).ok).toBe(false);
    expect((await use(h, 'choose_fonts', { add: [], drop: [], voice_pack: 'Nobody' })).text).toMatch(/Butler, Pilot/);
    expect(c.done).toHaveLength(1);
  });
});

describe('styles in the setup', () => {
  it('go on the presets named, with their settings, and the main blade unless told otherwise', async () => {
    const h = await home({ plugged: false, library: [away(LIST())] }); const c = chat();
    const r = await use(h, 'put_style', { where: 'setup', presets: [1, 2], blade: null, style: 'mine_ember', settings: [{ setting: 'Base color', value: '#00ff00' }] }, c);
    expect(r.ok, r.text).toBe(true);
    expect(saved(h).presets.map((p) => [p.looks, p.lookArgs])).toEqual([[['mine_ember', null], ['0,65535,0', null]], [['mine_ember', null], ['0,65535,0', null]]]);
    expect(saved(h).looks?.map((l) => l.id)).toEqual(['mine_ember']); // the owner's style goes along
    expect(c.done[0].text).toBe('Put "Ember" with Base colour #00ff00 on "TeensySF" and "Starlight".');
    // Only a setting: the style stays.
    await use(h, 'put_style', { where: 'setup', presets: [2], blade: null, style: null, settings: [{ setting: 'Base colour', value: '#0000ff' }] }, c);
    expect(saved(h).presets[1]).toMatchObject({ looks: ['mine_ember', null], lookArgs: ['0,0,65535', null] });
    expect((await use(h, 'put_style', { where: 'setup', presets: [2], blade: 1, style: 'mine_ember', settings: [] }, c)).text).toMatch(/already/);
    expect(c.done).toHaveLength(2);
  });

  it('are refused where they do not belong, and nothing changes', async () => {
    const h = await home({ plugged: false, library: [away(LIST())] }); const before = structuredClone(saved(h));
    for (const [args, says] of [
      [{ presets: [1], blade: 1, style: CRYSTAL_ONLY.id }, /is for the .*crystal.*not the main blade/],
      [{ presets: [1], blade: 5, style: PLAIN.id }, /no blade 5/],
      [{ presets: [7], blade: null, style: PLAIN.id }, /no preset 7/],
      [{ presets: [], blade: null, style: PLAIN.id }, /which presets/],
      [{ presets: [1], blade: null, style: 'no_such' }, /no single style/],
      [{ presets: [1], blade: null, style: 'mine_ember', settings: [{ setting: 'Sparkle', value: '1' }] }, /no live setting called "Sparkle"/],
      [{ presets: [1], blade: null, style: 'mine_ember', settings: [{ setting: 'Base colour', value: 'red' }] }, /takes a colour as #rrggbb/],
    ] as [object, RegExp][]) {
      const r = await use(h, 'put_style', { where: 'setup', settings: [], ...args });
      expect(r.ok, JSON.stringify(args)).toBe(false); expect(r.text).toMatch(says);
    }
    expect(saved(h)).toEqual(before);
  });
});

describe('the saber that is plugged in', () => {
  it('is changed only after the owner says yes', async () => {
    const { h } = await known(); const no = chat(false);
    const r = await use(h, 'change_presets', { where: 'saber', changes: [edit({ preset: 1, name: 'Mara' })] }, no);
    expect(r).toEqual({ ok: false, text: expect.stringMatching(/Not now/) });
    expect(no.asked[0]).toMatch(/^Change the presets on .+ now\? Renamed "Mara Jade Skywalker" to "Mara"\.$/);
    expect((await use(h, 'put_style', { where: 'saber', presets: [1], blade: null, style: OTHER.id, settings: [] }, no)).ok).toBe(false);
    expect((await use(h, 'adjust_saber', { volume: 900, brightness: null, clash: null, effect: 'on' }, no)).ok).toBe(false);
    expect(no.asked).toHaveLength(3);
    expect(h.sim.writes()).toEqual([]);
    expect(no.done).toEqual([]);
  });

  it('takes several preset changes in order, each counted from the list the last one left', async () => {
    const { h, id } = await known(); const c = chat();
    const r = await use(h, 'change_presets', { where: 'saber', changes: [edit({ preset: 1, name: 'Mara', track: 'tracks/mars.wav' }), edit({ do: 'move', preset: 3, to: 1 }), edit({ do: 'copy', preset: 2 }), edit({ do: 'remove', preset: 4 }), edit({ preset: 1, font: 'TeensySF' })] }, c);
    expect(r.ok, r.text).toBe(true);
    expect(h.sim.presets.map((p) => [p.name, p.font, p.track])).toEqual([['Preset: 3', 'TeensySF;common', 'tracks/General.wav'], ['Mara', 'Mara Jade Skywalker;common', 'tracks/mars.wav'], ['Mara', 'Mara Jade Skywalker;common', 'tracks/mars.wav']]);
    // The renamed preset keeps the style chosen for it.
    expect(h.app().liveWs.model!.presets[1].looks).toEqual([PLAIN.id, CRYSTAL_ONLY.id]);
    expect(saved(h, id).presetsFrom).toBeUndefined();
    expect(c.done).toHaveLength(1); expect(c.done[0].undo).toBeUndefined();
    expect(h.main.snapshots.get(id)!.length).toBeGreaterThan(1);
  });

  it('is not written to when the request does not fit it', async () => {
    const { h } = await known(); const c = chat();
    for (const [changes, says] of [
      [[edit({ do: 'add', font: 'TeensySF' })], /cannot be added on the saber itself/],
      [[edit({ preset: 1, font: 'Kyberphonic_Lost' })], /on the saber's card/],
      [[edit({ do: 'remove', preset: 1 }), edit({ do: 'remove', preset: 1 }), edit({ do: 'remove', preset: 1 })], /keep one preset/],
    ] as [object[], RegExp][]) expect((await use(h, 'change_presets', { where: 'saber', changes }, c)).text).toMatch(says);
    expect(c.asked).toEqual([]); expect(h.sim.writes()).toEqual([]);
  });

  it('says how far it got when the saber stops confirming, or the owner presses Stop', async () => {
    const { h } = await known(); const c = chat();
    h.sim.rejectSets = true;
    const r = await use(h, 'change_presets', { where: 'saber', changes: [edit({ preset: 1, name: 'A' }), edit({ preset: 2, name: 'B' })] }, c);
    expect(r).toMatchObject({ ok: false, text: expect.stringMatching(/^Nothing was changed: /) });
    expect(c.done).toEqual([]);
    h.sim.rejectSets = false;
    c.state.stopped = true;
    expect((await use(h, 'change_presets', { where: 'saber', changes: [edit({ preset: 1, name: 'A' })] }, c)).text).toMatch(/pressed Stop/);
    expect(h.sim.presets[0].name).toBe('Mara Jade Skywalker');
  });

  it('is left alone when its presets changed while the owner was being asked', async () => {
    const { h } = await known();
    let answer!: (yes: boolean) => void; const c = chat(); c.ui.ask = () => new Promise((r) => { answer = r; });
    const { promise } = await start(() => runAppTool('change_presets', { where: 'saber', changes: [edit({ preset: 1, name: 'A' })] }, h.app, c.ui));
    await tick(100);
    await run(() => h.app().board.choosePreset(1)); await run(() => h.app().board.deletePreset());
    answer(true);
    expect(await run(() => promise)).toMatchObject({ ok: false, text: expect.stringMatching(/changed while the owner was being asked/) });
    expect(h.sim.presets.map((p) => p.name)).toEqual(['Mara Jade Skywalker', 'Preset: 3']);
  });

  it('takes a style its firmware has, in the colours asked for, and keeps them with its setup', async () => {
    const { h, id } = await known(); const c = chat();
    const r = await use(h, 'put_style', { where: 'saber', presets: [2], blade: null, style: OTHER.id, settings: [{ setting: 'Base colour', value: '#00ff00' }] }, c);
    expect(r.ok, r.text).toBe(true);
    expect(h.sim.presets[1].styles[0]).toBe('builtin 2 1 0,65535,0');
    expect(saved(h, id).presets[1].looks).toEqual([OTHER.id, CRYSTAL_ONLY.id]);
    // Only the colour, of the style that is there.
    await use(h, 'put_style', { where: 'saber', presets: [2], blade: null, style: null, settings: [{ setting: 'Base colour', value: '#ff0000' }] }, c);
    expect(h.sim.presets[1].styles[0]).toBe('builtin 2 1 65535,0,0');
    expect((await use(h, 'put_style', { where: 'saber', presets: [2], blade: null, style: OTHER.id, settings: [] }, c)).text).toMatch(/already/);
    expect(c.asked).toHaveLength(2);
  });

  it('tells the owner a colour as the fields show it, and the model as LED values, so handing it back changes nothing', async () => {
    const { h } = await known(); const c = chat(); const red = (value: string, style: string | null) => use(h, 'put_style', { where: 'saber', presets: [2], blade: null, style, settings: [{ setting: 'Base colour', value }] }, c);
    const put = await red('#c1121f', OTHER.id);
    expect(put.text).toContain('Rgb<138,1,2>'); expect(put.text).not.toMatch(/#[0-9a-f]{6}/i); expect(c.asked[0]).toContain(swatchHex('#8a0102'));
    const lit = h.sim.presets[1].styles[0];
    const again = await red(/Rgb<[\d,]+>/.exec(put.text)![0], null);
    expect(again.ok, again.text).toBe(true); expect(h.sim.presets[1].styles[0]).toBe(lit);
    expect(again.text).not.toMatch(/#[0-9a-f]{6}/i);
  });

  it('cannot take a style its firmware lacks', async () => {
    const { h } = await known(); const c = chat();
    const r = await use(h, 'put_style', { where: 'saber', presets: [1], blade: null, style: 'mine_ember', settings: [] }, c);
    expect(r).toMatchObject({ ok: false, text: expect.stringMatching(/not in the firmware.*Put it in the setup/) });
    expect(c.asked).toEqual([]); expect(h.sim.writes()).toEqual([]);
  });

  it('leaves the list for the next install alone while one waits', async () => {
    const { h, id } = await known();
    await use(h, 'change_presets', { where: 'setup', changes: [edit({ preset: 1, name: 'Waiting' })] });
    const waiting = structuredClone(saved(h, id));
    expect((await use(h, 'put_style', { where: 'saber', presets: [1], blade: null, style: OTHER.id, settings: [] })).ok).toBe(true);
    expect((await use(h, 'change_presets', { where: 'saber', changes: [edit({ preset: 2, name: 'Now' })] })).ok).toBe(true);
    expect(h.sim.presets.map((p) => p.name)).toEqual(['Mara Jade Skywalker', 'Now', 'Preset: 3']);
    expect(h.sim.presets[0].styles[0]).toBe('builtin 2 1');
    expect(saved(h, id)).toEqual(waiting);
  });

  it('is turned down and lit, reads back what it has, and is put back by Undo', async () => {
    const { h } = await known({}, (s) => { s.dimming = 16384; }); const c = chat();
    const r = await use(h, 'adjust_saber', { volume: 900, brightness: 50, clash: null, effect: 'on' }, c);
    expect(r.ok, r.text).toBe(true);
    expect(c.asked[0]).toMatch(/Set the volume to 900 \(now 1400\), set the blade brightness to 50% \(now 100%\) and ignite the blade on .+\? Keep the blade clear/);
    expect([h.sim.volume, h.sim.dimming, h.sim.on]).toEqual([900, 8192, true]);
    expect(r.text).toMatch(/the volume is 900, and was 1400/);
    expect(h.refreshed.n).toBe(1);
    expect(await run(() => c.done[0].undo!())).toBeNull();
    expect([h.sim.volume, h.sim.dimming]).toEqual([1400, 16384]);
  });

  it('is not asked for what it cannot do', async () => {
    const { h } = await known(); const c = chat();
    expect((await use(h, 'adjust_saber', { volume: null, brightness: 50, clash: null, effect: null }, c)).text).toMatch(/cannot change its blade brightness/);
    expect((await use(h, 'adjust_saber', { volume: 9000, brightness: null, clash: null, effect: null }, c)).text).toMatch(/0 to 3000/);
    expect((await use(h, 'adjust_saber', { volume: null, brightness: null, clash: null, effect: 'clash' }, c)).text).toMatch(/needs the blade on/);
    expect((await use(h, 'adjust_saber', { volume: null, brightness: null, clash: null, effect: 'reboot' }, c)).ok).toBe(false);
    expect(c.asked).toEqual([]); expect(h.sim.writes()).toEqual([]);
  });

  it('is out of reach without its card, while the card is borrowed, and unplugged', async () => {
    const change = { where: 'saber', changes: [edit({ preset: 1, name: 'A' })] };
    const bare = await home({ configure: (s) => { s.noCard = true; } });
    expect((await use(bare, 'change_presets', change)).text).toMatch(/cannot read its SD card/);
    cleanup();
    const { h } = await known();
    h.app().board.cardShared('E:\\'); await tick(50);
    expect((await use(h, 'change_presets', change)).text).toMatch(/borrowed by this computer/);
    expect((await use(h, 'adjust_saber', { volume: 900, brightness: null, clash: null, effect: null })).text).toMatch(/borrowed/);
    cleanup();
    const gone = await home({ plugged: false, library: [away(LIST())] });
    expect((await use(gone, 'change_presets', change)).text).toMatch(/No saber is plugged in/);
  });
});

describe('sabers', () => {
  it('are picked and renamed, with a way back, and planned ahead', async () => {
    const h = await home({ plugged: false, library: [away(LIST()), saberRecord({ id: 'b', name: 'Bail', model: LIST() })] }); const c = chat();
    expect((await use(h, 'change_saber', { do: 'pick', name: 'bail' }, c)).ok).toBe(true);
    expect(h.app().ws.saber!.id).toBe('b');
    expect((await use(h, 'change_saber', { do: 'rename', name: 'Organa' }, c)).ok).toBe(true);
    expect(h.main.library.map((s) => s.name)).toEqual(['Nihilus', 'Organa']);
    await run(() => c.done[1].undo!()); expect(h.main.library[1].name).toBe('Bail');
    await run(() => c.done[0].undo!()); await tick(50); expect(h.app().ws.saber!.id).toBe('away');
    expect((await use(h, 'change_saber', { do: 'pick', name: 'Yoda' })).text).toMatch(/"Nihilus", "Bail"/);
    expect((await use(h, 'change_saber', { do: 'plan', name: 'Bail' })).text).toMatch(/already/);
    expect((await use(h, 'change_saber', { do: 'plan', name: 'Kestis' }, c)).ok).toBe(true);
    expect(h.app().ws.saber).toMatchObject({ name: 'Kestis', planned: true });
    // The board is not known until the owner says which it is.
    expect(h.app().ws.model).not.toHaveProperty('boardFrom'); expect(h.app().ws.model).not.toHaveProperty('wiringConfirmation');
  });
});

describe('looking things up', () => {
  it('gives each list in words, and nothing that points at a computer or a board', async () => {
    const { h } = await known(); const serial = h.app().board.saber!.identity.usbSerial!;
    const texts: string[] = [];
    for (const what of ['setup', 'saber', 'sabers', 'fonts', 'styles', 'check']) { const r = await use(h, 'look_up', { what, search: null }); expect(r.ok, `${what}: ${r.text}`).toBe(true); texts.push(r.text); }
    const [setup, saber, sabers, fonts, styles, check] = texts;
    expect(setup).toContain(`"${PLAIN.name}" (${PLAIN.id})`);
    expect(saber).toMatch(/^3\. "Preset: 3", font "GeneralPrincess"/m);
    expect(sabers).toMatch(/plugged in and connected, 3 presets, the one being worked on/);
    expect(fonts).toContain('"Starlight", comes with Hiltwright'); expect(fonts).not.toContain('Locked'); expect(fonts).toContain('Voice packs: Butler, Pilot.');
    expect(styles).toContain('mine_ember: "Ember", for main blade, the owner\'s.');
    expect(check).toMatch(/stop a build:\n- Blade 1 has no data pin\.[\s\S]*The next one is/);
    expect(serial).toBeTruthy();
    for (const t of texts) expect(t).not.toContain(serial);
    expect((await use(h, 'look_up', { what: 'fonts', search: 'lost' })).text.split('\n')[0]).toBe('"Kyberphonic_Lost". Sound: very deep, crackling hum, hard clashes');
    // Words for a sound put the fonts in order by what was measured, and one that could not be measured says nothing of it.
    const heard = (await use(h, 'look_up', { what: 'fonts', search: 'deep and aggressive' })).text;
    expect(heard).toMatch(/^By how they were measured, the nearest first:\n"Kyberphonic_Lost"/); expect(heard).not.toContain('Kyberphonic_Found');
    expect((await use(h, 'look_up', { what: 'fonts', search: 'found' })).text).toMatch(/^"Kyberphonic_Found"\n/);
    expect((await use(h, 'look_up', { what: 'passwords', search: null })).ok).toBe(false);
  });

  it('is there without a saber too', async () => {
    const h = await home({ plugged: false });
    expect((await use(h, 'look_up', { what: 'setup', search: null })).ok).toBe(false);
    expect((await use(h, 'look_up', { what: 'saber', search: null })).ok).toBe(false);
    for (const what of ['sabers', 'fonts', 'styles']) expect((await use(h, 'look_up', { what, search: null })).ok, what).toBe(true);
  });
});

describe('the pages', () => {
  const at = (el: HTMLElement) => { el.getBoundingClientRect = () => ({ left: 10, top: 10, width: 100, height: 20, right: 110, bottom: 30, x: 10, y: 10, toJSON: () => '' }); return el; };

  it('are opened, unless the owner stays with a style not saved', async () => {
    const h = await home({ plugged: false });
    expect(await use(h, 'go_to', { page: 'build' })).toEqual({ ok: true, text: 'Install › Build & Flash is open.' });
    expect(h.page.now).toBe('build');
    h.page.stay = true;
    expect(await use(h, 'go_to', { page: 'looks' })).toMatchObject({ ok: false, text: expect.stringMatching(/stayed/) });
    expect((await use(h, 'go_to', { page: 'secrets' })).ok).toBe(false);
  });

  it('have their parts ringed, and a part that is not there is said to be missing', async () => {
    const h = await home({ plugged: false });
    const el = at(document.createElement('div')); el.dataset.tour = 'wiring-confirm'; document.body.append(el);
    expect((await use(h, 'point_at', { part: 'wiring-confirm', label: null })).ok).toBe(true);
    expect(h.page.now).toBe('wiring'); expect(h.pointed).toEqual(['wiring-confirm']);
    expect(await use(h, 'point_at', { part: 'looks-use' })).toMatchObject({ ok: false, text: expect.stringMatching(/not on Styles as it stands/) });
    expect((await use(h, 'point_at', { part: 'constructor' })).ok).toBe(false);
    expect(h.pointed).toEqual(['wiring-confirm']);
  });

  it('have one button, field or tab ringed by its words, and only a tab is pressed', async () => {
    const h = await home({ plugged: false }); h.page.now = 'demo'; const pressed: string[] = [];
    document.body.innerHTML = '<main class="main"><div data-tour="demo-panel"><button role="tab" aria-selected="false">Sound</button><button>Load a sound font</button></div><label class="field"><span class="label">Volume</span><input type="range" aria-label="Volume"></label><button>Retract</button></main>';
    document.querySelectorAll<HTMLElement>('main *').forEach(at);
    document.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { pressed.push(b.textContent!); b.setAttribute('aria-selected', 'true'); }));
    expect(await use(h, 'point_at', { part: null, label: 'sound' })).toMatchObject({ ok: true, text: expect.stringMatching(/Ringed "sound".*opened that tab/) });
    expect(await use(h, 'point_at', { part: null, label: 'Retract' })).toMatchObject({ ok: true, text: expect.not.stringMatching(/opened/) });
    expect((await use(h, 'point_at', { part: 'demo-panel', label: 'load a sound' })).ok).toBe(true);
    expect((await use(h, 'point_at', { part: null, label: 'Volume' })).ok).toBe(true);
    expect(h.pointed.map((p) => (p as HTMLElement).textContent)).toEqual(['Sound', 'Retract', 'Load a sound font', 'Volume']);
    expect((h.pointed[3] as HTMLElement).className).toBe('field');
    expect(pressed).toEqual(['Sound']);
    expect(await use(h, 'point_at', { part: null, label: 'Install everything' })).toMatchObject({ ok: false, text: expect.stringMatching(/Nothing on Demo room says/) });
    expect((await use(h, 'point_at', { part: null, label: null })).ok).toBe(false);
  });

  it('have what a closed tab holds ringed too, with the tab opened first', async () => {
    const h = await home({ plugged: false }); h.page.now = 'settings';
    document.body.innerHTML = '<main class="main"><button role="tab" id="t2" aria-selected="false">Updates</button><div role="tabpanel" aria-labelledby="t2" hidden><button role="switch" aria-label="Get beta updates"></button></div></main>';
    const main = document.querySelector('main')!; at(main.querySelector('button')!);
    const inside = main.querySelector<HTMLElement>('[role=switch]')!;
    main.querySelector('button')!.addEventListener('click', () => { main.querySelector<HTMLElement>('[role=tabpanel]')!.hidden = false; at(inside); });
    expect(await use(h, 'point_at', { part: null, label: 'Get beta updates' })).toMatchObject({ ok: true, text: expect.stringMatching(/in the tab "Updates", which was opened/) });
    expect(h.pointed).toEqual([inside]);
  });

  it('are read as the owner sees them', async () => {
    const h = await home({ plugged: false });
    document.body.innerHTML = '<main class="main"><h2>Presets</h2><div class="note red">No font.</div></main>';
    expect((await use(h, 'read_page', {})).text).toBe('Install › Presets, as the owner sees it now:\n# Presets\nError: No font.');
  });
});

describe('showing one thing', () => {
  /** The rows a page would draw, marked as it marks them. */
  const page = (...items: string[]) => { document.body.innerHTML = '<main class="main"></main>'; for (const i of items) { const [id, name] = i.split('|'); const el = document.createElement('div'); el.dataset.item = id; if (name) el.dataset.name = name; el.textContent = name ?? id; el.getBoundingClientRect = () => ({ left: 10, top: 10, width: 100, height: 20, right: 110, bottom: 30, x: 10, y: 10, toJSON: () => '' }); document.querySelector('main')!.append(el); } };
  const see = (h: Home, what: string, name: string, play = false, colour: string | null = null) => use(h, 'show', { what, name, play, colour });
  /** The demo room as far as showing goes: its panel, and a blade that is lit. */
  const room = (...items: string[]) => {
    page(...items); const main = document.querySelector('main')!;
    main.insertAdjacentHTML('beforeend', '<div data-tour="demo-panel"></div><div data-tour="demo-deck" data-lit="true"></div>');
    main.querySelectorAll<HTMLElement>('[data-tour]').forEach((el) => { el.getBoundingClientRect = () => ({ left: 10, top: 10, width: 100, height: 20, right: 110, bottom: 30, x: 10, y: 10, toJSON: () => '' }); });
  };

  it('finds a style by the owner\'s words, and has it ringed on Styles', async () => {
    const h = await home({ plugged: false }); page('style:hw_unstable', 'style:hw_comet', 'style:mine_ember');
    const r = await see(h, 'style', 'an angry red one like Kylo Ren');
    expect(r).toMatchObject({ ok: true, text: expect.stringMatching(/^The style "Unstable" is in view on Styles, with a ring around it\./) });
    expect(h.shown).toEqual(['looks style:hw_unstable']); expect(h.pointed).toEqual(['style:hw_unstable']);
    expect((await see(h, 'style', 'tip glows when I swing')).text).toMatch(/^The style "Tip comet"/);
    // Their own style by its name, before any whose words fit better.
    expect((await see(h, 'style', 'ember')).text).toMatch(/^The style "Ember" is in view/);
    expect((await see(h, 'style', 'qqqq'))).toMatchObject({ ok: false, text: expect.stringMatching(/nothing was shown/) });
    expect(h.shown).toHaveLength(3);
  });

  it('puts a style on the blade in the demo room when that is open or asked for, and says what it saw', async () => {
    const h = await home({ plugged: false }); h.page.now = 'demo'; room('style:hw_comet');
    expect((await see(h, 'style', 'Tip comet', false, '#00ff00')).text).toMatch(/on the blade in the demo room, chosen on the Blade tab, and the blade has ignited\. The saber moves by itself/);
    expect(h.shown).toEqual(['demo style:hw_comet#00ff00']); expect(h.pointed).toEqual(['demo-panel']);
    expect((await see(h, 'style', 'Tip comet', false, 'green'))).toMatchObject({ ok: false, text: expect.stringMatching(/#rrggbb/) });
  });

  it('shows a style the demo room cannot play on Styles instead', async () => {
    const h = await home({ plugged: false, looks: [{ ...MINE, id: 'mine_odd', name: 'Oddity', source: 'pasted', style: undefined, code: 'not a style((' } as unknown as LookDef] });
    page('style:mine_odd');
    expect(await see(h, 'style', 'Oddity', true)).toMatchObject({ ok: true, text: expect.stringMatching(/on Styles.*The demo room cannot play this one/) });
    expect(h.shown).toEqual(['looks style:mine_odd']);
  });

  it('finds fonts and presets, by number too', async () => {
    const h = await home({ plugged: false, library: [away(planModel([modelPreset('Kylo'), modelPreset('Luke')], { fonts: ['Kylo', 'Luke'], presetsFrom: { name: 'edits made here', at: '2026-12-01T10:00:00.000Z' } }))] });
    page('font:Kyberphonic_Lost', 'preset:0', 'preset:1');
    expect((await see(h, 'font', 'lost')).text).toMatch(/^The font "Kyberphonic_Lost" is in view on Font library/);
    expect((await see(h, 'preset', '2')).text).toMatch(/^Preset 2, "Luke" is in view on Install › Presets/);
    expect((await see(h, 'preset', 'the Kylo preset')).text).toMatch(/^Preset 1, "Kylo"/);
    expect((await see(h, 'preset', '9'))).toMatchObject({ ok: false, text: expect.stringMatching(/no preset 9: the list has 2/) });
    expect(h.shown).toEqual(['library font:Kyberphonic_Lost', 'presets preset:1', 'presets preset:0']);
  });

  it('knows a well-known saber by whose it is, in its colour', async () => {
    const h = await home({ plugged: false }); h.page.now = 'demo'; room('style:hw_blade', 'style:hw_film', 'style:hw_unstable');
    expect((await see(h, 'style', 'a style that matches obi wan')).text).toMatch(/^The style "Film flicker" is on the blade in the demo room.*Its base colour there is Rgb<5,38,255>, which looks about #[0-9a-f]{6} with the glow/);
    expect((await see(h, 'style', 'Luke Skywalker, steady')).text).toMatch(/^The style "Steady"/);
    expect((await see(h, 'style', 'Kylo Ren')).text).toMatch(/^The style "Unstable"/);
    // A colour that is asked for goes before the saber's own.
    await see(h, 'style', 'Obi-Wan', false, '#22ff3c');
    expect(h.shown).toEqual(['demo style:hw_film#0526ff', 'demo style:hw_blade#03ff0b', 'demo style:hw_unstable#ff0000', 'demo style:hw_film#03ff0b']);
    h.page.now = 'looks';
    expect((await see(h, 'style', 'Obi-Wan')).text).toMatch(/"Film flicker" is in view on Styles.*The colour of Obi-Wan Kenobi's blade is #2a6bff/);
    // The owner's own of that name comes first.
    const own = await home({ plugged: false, looks: [{ ...MINE, id: 'mine_obi', name: 'My Obi-Wan' }] }); page('style:mine_obi');
    expect((await see(own, 'style', 'the obi wan one')).text).toMatch(/^The style "My Obi-Wan" is in view on Styles, with a ring around it\.$/);
  });

  it('puts a white saber on the blade in white, however it is described', async () => {
    const h = await home({ plugged: false, looks: [{ ...MINE, id: 'mine_green', name: 'Unstable Green', preview: '#00ff23' }] }); h.page.now = 'demo'; room('style:hw_blade', 'style:hw_film', 'style:hw_lava', 'style:mine_green');
    const hers = ["Ahsoka's redeemed blades", 'Ahsoka Tano soft white']; const plain = ['soft white blade', 'a pure white one'];
    for (const q of [...hers, ...plain]) expect((await see(h, 'style', q)).text, q).toMatch(/^The style "(Film flicker|Steady)".*Its base colour there is Rgb<255,255,255>, which looks about #[0-9a-f]{6} with the glow\.$/);
    expect(h.shown).toEqual([...hers.map(() => 'demo style:hw_film#ffffff'), ...plain.map(() => 'demo style:hw_blade#ffffff')]);
    // A colour in the words counts as asked for, unless the style is named for it.
    await see(h, 'style', "Ahsoka's old green blades"); await see(h, 'style', 'the unstable green one');
    expect(h.shown.slice(-2)).toEqual(['demo style:hw_film#03ff0b', 'demo style:mine_green']);
  });

  it('says which colour the blade has when none was given, and when a style brings another of its own', async () => {
    const h = await home({ plugged: false }); h.page.now = 'demo'; room('style:hw_blade', 'style:hw_lava', 'style:hw_rainbow', 'style:hw_hum');
    expect((await see(h, 'style', 'Steady')).text).toMatch(/Its base colour there is its own, Rgb<0,0,255>, which looks about #[0-9a-f]{6}/);
    expect((await see(h, 'style', 'Lava lamp', false, '#ffffff')).text).toMatch(/Its base colour there is Rgb<255,255,255>.*Its second colour is still its own, Rgb<255,160,0>, which looks about #[0-9a-f]{6}, so the blade is not all one colour\./);
    // A shade of the same colour is not another one, and one that has no base colour cannot be given one.
    expect((await see(h, 'style', 'Humming', false, '#0000ff')).text).not.toMatch(/second colour/);
    expect((await see(h, 'style', 'Rainbow', false, '#ffffff')).text).toMatch(/It has no base colour to change, so the colour asked for is not on it\./);
    expect((await see(h, 'style', 'Rainbow')).text).not.toMatch(/colour/);
  });

  it('takes a colour as it should look, and leaves LED values as they are', async () => {
    const h = await home({ plugged: false }); h.page.now = 'demo'; room('style:hw_blade');
    for (const c of ['#c1121f', 'Rgb<193,18,31>', 'rgb<0, 24, 255>']) await see(h, 'style', 'Steady', false, c);
    expect(h.shown).toEqual(['demo style:hw_blade#8a0102', 'demo style:hw_blade#c1121f', 'demo style:hw_blade#0018ff']);
    expect((await see(h, 'style', 'Steady', false, 'Rgb<300,0,0>')).ok).toBe(false);
  });

  it('picks a font by how it was measured to sound, on the page that is open', async () => {
    const h = await home({ plugged: false, library: [away(LIST())] }); h.page.now = 'demo'; room('font:Kyberphonic_Lost', 'font:Starlight', 'font:TeensySF');
    const r = await see(h, 'font', 'deep and aggressive');
    expect(r).toMatchObject({ ok: true, text: expect.stringMatching(/^The font "Kyberphonic_Lost" is loaded in the demo room.*Measured from its sounds: very deep, crackling hum, hard clashes/) });
    expect(r.text).not.toMatch(/nearest/);
    // One that comes with Hiltwright is heard there too, and nothing left the page.
    expect((await see(h, 'font', 'something calm and smooth')).text).toMatch(/^The font "Starlight".*very smooth hum/);
    expect(h.shown).toEqual(['demo font:Kyberphonic_Lost', 'demo font:Starlight']);
    // No font is both: the nearest is shown, and what it lacks is said.
    expect((await see(h, 'font', 'bright and aggressive')).text).toMatch(/None of the 3 fonts that could be measured is really (bright|aggressive).*comes nearest/);
    // A name still finds a font, whatever it sounds like.
    expect((await see(h, 'font', 'teensysf')).text).toMatch(/^The font "TeensySF"/);
  });

  it('goes to another page for a font only when the open one does not have it, and says so', async () => {
    const h = await home({ plugged: false, library: [away(LIST())] }); h.page.now = 'library'; page('font:Kyberphonic_Lost', 'font:Starlight');
    expect((await see(h, 'font', 'deep and aggressive')).text).toMatch(/in view on Font library/);
    expect((await see(h, 'font', 'Starlight')).text).toMatch(/in view on Install › Fonts.*Font library does not have it, so Install › Fonts was opened/);
    // One that will do on the open page goes before a better one elsewhere: Starlight ignites faster, on another page.
    h.page.now = 'library'; page('font:TeensySF', 'font:Starlight'); expect((await see(h, 'font', 'a quick one')).text).toMatch(/^The font "TeensySF" is in view on Font library/);
    h.page.now = 'fonts'; expect((await see(h, 'font', 'a quick one')).text).toMatch(/^The font "Starlight"/);
    page('font:Kyberphonic_Lost');
    // From a page with no fonts on it, their usual page. To be heard, the demo room.
    h.page.now = 'settings'; expect((await see(h, 'font', 'deep')).text).toMatch(/on Font library/);
    h.page.now = 'library'; room('font:Kyberphonic_Lost'); expect((await see(h, 'font', 'deep', true)).text).toMatch(/loaded in the demo room/);
    expect(h.shown.map((s) => s.split(' ')[0])).toEqual(['library', 'fonts', 'library', 'fonts', 'library', 'demo']);
  });

  it('only points at a preset of the plugged-in saber: nothing is sent to it', async () => {
    const h = await home(); h.page.now = 'live-presets'; page('preset:0', 'preset:1');
    const sent = h.sim.sent.length;
    expect((await see(h, 'preset', '2'))).toMatchObject({ ok: true, text: expect.stringMatching(/on Live › Presets.*It was not chosen, only shown/) });
    expect(h.sim.sent.length).toBe(sent);
  });

  it('asks the page who and what is on it: a theme, a person, a layer', async () => {
    const h = await home({ plugged: false });
    page('theme:station|Station', 'theme:ember|Ember glow');
    expect((await see(h, 'theme', 'ember')).text).toMatch(/^The theme "Ember glow" is in view on Settings.*It was not chosen/);
    expect(h.shown).toEqual(['settings theme:', 'settings theme:ember']);
    page('layer:1|Clash flash', 'layer:0|Blade');
    expect(await see(h, 'layer', 'clash')).toMatchObject({ ok: false, text: expect.stringMatching(/No style is open/) });
    h.editor.now = fakeEditor(MINE);
    expect((await see(h, 'layer', 'the clash layer')).text).toMatch(/^The layer "Clash flash"/);
    expect(await see(h, 'layer', 'zzz')).toMatchObject({ ok: false, text: expect.stringMatching(/There are: .*Blade/) });
  });

  it('says so when it is not there, or the owner stays where they are', async () => {
    const h = await home({ plugged: false }); page();
    expect(await see(h, 'style', 'Unstable')).toMatchObject({ ok: false, text: expect.stringMatching(/"Unstable" is not on Styles as it stands now/) });
    expect(h.pointed).toEqual([]);
    h.page.stay = true;
    expect(await see(h, 'style', 'Unstable')).toMatchObject({ ok: false, text: expect.stringMatching(/stayed/) });
    expect((await see(h, 'secret', 'x')).ok).toBe(false); expect((await see(h, 'style', '  ')).ok).toBe(false);
  }, 15_000);
});

describe('styles in the editor', () => {
  const proposal = (over: Partial<AssistantProposal> = {}): AssistantProposal => ({ name: 'Ember', code: printStyle(defaultTree().tree), labels: [], summary: 'Red now.', fresh: false, ...over });
  const place = (h: Home, p: AssistantProposal, anyway = false) => run(() => placeStyle(p, h.app, anyway));

  it('go into the open one, or wait when the owner changed it', async () => {
    const h = await home({ plugged: false }); const open = h.editor.now = fakeEditor(MINE);
    expect(await place(h, proposal())).toMatchObject({ waiting: false, result: { ok: true } });
    expect(open.take).toHaveBeenCalledWith(proposal(), false);
    vi.mocked(open.take).mockReturnValue(false);
    expect(await place(h, proposal())).toMatchObject({ waiting: true, result: { ok: false } });
    expect(h.editor.now).toBe(open);
  });

  it('open an editor of their own when new, and never replace the one that is open', async () => {
    const h = await home({ plugged: false }); const open = h.editor.now = fakeEditor(MINE);
    expect(await place(h, proposal({ fresh: true }))).toMatchObject({ waiting: false });
    expect(open.take).not.toHaveBeenCalled();
    expect(h.editor.now).not.toBe(open); expect(h.editor.now!.take).toHaveBeenCalledWith(proposal({ fresh: true }), true);
    h.page.stay = true;
    expect(await place(h, proposal({ fresh: true }))).toMatchObject({ waiting: true, result: { ok: false } });
    setTourLock(true);
    expect(await place(h, proposal())).toMatchObject({ waiting: true });
  });

  it('are saved, and one saved before is replaced only after a yes', async () => {
    const h = await home({ plugged: false }); const c = chat(false);
    expect((await use(h, 'save_style', {}, c)).text).toMatch(/No style is open/);
    h.editor.now = fakeEditor(null);
    expect(await use(h, 'save_style', {}, c)).toMatchObject({ ok: true, text: expect.stringContaining('saved_1') });
    expect(c.asked).toEqual([]);
    const over = h.editor.now = fakeEditor(MINE);
    expect((await use(h, 'save_style', {}, c)).ok).toBe(false);
    expect(c.asked[0]).toMatch(/version saved before is replaced/); expect(over.save).not.toHaveBeenCalled();
    c.state.answer = true;
    expect((await use(h, 'save_style', {}, c)).ok).toBe(true);
    h.editor.now = fakeEditor(MINE, { unsaved: false });
    expect((await use(h, 'save_style', {}, c)).text).toMatch(/saved already. Its id is mine_ember/);
    h.editor.now = fakeEditor(null, { save: async () => { throw new Error('Give the style a name first.'); } });
    expect(await use(h, 'save_style', {}, c)).toEqual({ ok: false, text: 'Give the style a name first.' });
  });

  it('are opened when they were made there', async () => {
    const h = await home({ plugged: false });
    expect((await use(h, 'open_style', { style: 'Ember' })).text).toMatch(/"Ember" is open/);
    expect((await use(h, 'open_style', { style: PLAIN.id })).text).toMatch(/not made in the style editor/);
    expect((await use(h, 'open_style', { style: null })).ok).toBe(true);
  });
});

describe('settings of the app', () => {
  it('are changed, and put back by Undo', async () => {
    const h = await home({ plugged: false }); const c = chat();
    document.documentElement.dataset.theme = 'station';
    expect((await use(h, 'change_app', { theme: 'Hoth', favourites_first: true }, c)).ok).toBe(true);
    expect(document.documentElement.dataset.theme).toBe('hoth'); expect(localStorage.getItem(FAVOURITES_FIRST_KEY)).toBeTruthy();
    expect(await run(() => c.done[0].undo!())).toBeNull();
    expect(document.documentElement.dataset.theme).toBe('station');
    expect((await use(h, 'change_app', { theme: 'Mauve', favourites_first: null }, c)).text).toMatch(/The themes are: Station/);
    expect((await use(h, 'change_app', { theme: 'Station', favourites_first: null }, c)).text).toMatch(/already/);
  });
});

describe('whatever a model sends', () => {
  it('comes back as a result, never as an error, and changes nothing', async () => {
    const { h, id } = await known(); const before = structuredClone(saved(h, id)); const c = chat(false);
    for (const name of ['go_to', 'point_at', 'look_up', 'choose_fonts', 'change_presets', 'put_style', 'change_saber', 'adjust_saber'] as AppToolName[]) {
      for (const args of [null, 5, 'x', [], {}, { where: 'saber' }, { where: 'setup', presets: 'all', changes: {}, settings: 4, add: 7, drop: {}, page: {}, part: [], what: 3, do: 'x', name: {}, volume: 'loud' }]) {
        const r = await use(h, name, args, c);
        expect(typeof r.text, `${name} ${JSON.stringify(args)}`).toBe('string');
      }
    }
    expect(saved(h, id)).toEqual(before); expect(h.sim.writes()).toEqual([]); expect(c.done).toEqual([]);
  });
});
