// @vitest-environment jsdom
// The saber being worked on and its build model (workspace.ts): which saber is picked, when it is live, and the
// six-step install flow's labels and next step. Written from the behaviour the install flow promises.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { withWiringConfirmation, type ModelBlade, type SaberConfigModel } from '@hiltwright/core';
import type { SaberRecord } from '../../src/shared/api';
import type { Board } from '../../src/renderer/src/board';
import { draftModel, infoFromRecord } from '../../src/renderer/src/saberModel';
import { EXAMPLE_ID } from '../../src/renderer/src/tourSaber';
import { INSTALL_STEPS, STEP_AFTER, stepNumber } from '../../src/renderer/src/installSteps';
import { flowStatus, fontsMissingAsLastRead, nextStep, starterModel, useWorkspace, type Workspace } from '../../src/renderer/src/workspace';

const KEY = 'hiltwright.saber';

function saber(id: string, name: string, extra: Partial<SaberRecord> = {}): SaberRecord {
  return {
    id, name, firstSeen: '2026-11-01T10:00:00.000Z', lastSeen: '2026-11-02T10:00:00.000Z',
    identity: { usbSerial: null, configName: null, version: 'v8.10', prop: 'fett263', buttons: 2, installed: null, pixelBlades: [132], bladeConfig: 0 },
    presets: [], fonts: [], tracks: [], ...extra,
  };
}

interface Fake { status?: string; info?: unknown; saber?: SaberRecord | null; library?: SaberRecord[]; libraryLoaded?: boolean; updateSaber?: ReturnType<typeof vi.fn> }
function board(f: Fake = {}): Board {
  return { status: 'idle', info: null, saber: null, library: [], libraryLoaded: true, updateSaber: vi.fn(async () => {}), ...f } as unknown as Board;
}
/** A board with `plugged` plugged in and answering. Its live info carries a battery of 77 so it can be told from a record's. */
function pluggedIn(plugged: SaberRecord, library: SaberRecord[] = [plugged]): Board {
  const info = { ...infoFromRecord(plugged), battery: 77 };
  return board({ status: 'connected', info, saber: plugged, library });
}

// Drafting a model stamps it with the app's version.
beforeEach(() => { localStorage.clear(); Object.assign(window, { hiltwright: { appVersion: '0.0.0-test' } }); });
afterEach(cleanup);

describe('the saber being worked on (follow pick)', () => {
  const a = saber('a', 'Anakin');
  const b = saber('b', 'Bail');

  it('uses the first saber in the library when nothing is chosen or plugged in', () => {
    const { result } = renderHook(() => useWorkspace(board({ library: [a, b] })));
    expect(result.current.saber?.id).toBe('a');
    expect(result.current.live).toBe(false);
  });

  it('has no saber and no model with an empty library', () => {
    const { result } = renderHook(() => useWorkspace(board()));
    expect(result.current.saber).toBeNull();
    expect(result.current.model).toBeNull();
  });

  it('works on the saber chosen, and remembers the choice', () => {
    const { result } = renderHook(() => useWorkspace(board({ library: [a, b] })));
    act(() => result.current.choose('b'));
    expect(result.current.saber?.id).toBe('b');
    expect(localStorage.getItem(KEY)).toBe('b');
  });

  it('reads the remembered choice back when it starts', () => {
    localStorage.setItem(KEY, 'b');
    const { result } = renderHook(() => useWorkspace(board({ library: [a, b] })));
    expect(result.current.saber?.id).toBe('b');
  });

  it('picks a saber that is plugged in on its own', () => {
    const { result } = renderHook(() => useWorkspace(pluggedIn(b, [a, b])));
    expect(result.current.saber?.id).toBe('b');
    expect(result.current.live).toBe(true);
  });

  it('picks the saber when it is plugged in after the page opened', () => {
    const { result, rerender } = renderHook(({ bd }) => useWorkspace(bd), { initialProps: { bd: board({ library: [a, b] }) } });
    expect(result.current.saber?.id).toBe('a');
    rerender({ bd: pluggedIn(b, [a, b]) });
    expect(result.current.saber?.id).toBe('b');
  });

  it('does not let the tour example saber change the owner pick', () => {
    const example = saber(EXAMPLE_ID, 'Example saber');
    localStorage.setItem(KEY, 'a');
    // The tour shows its example through the stand-in board, so the pages may show it while it is "plugged in"; what must
    // not happen is the owner's remembered pick moving to it, so the owner's saber is back when the tour ends.
    const { result, rerender } = renderHook(({ bd }) => useWorkspace(bd), { initialProps: { bd: pluggedIn(example, [a, b]) } });
    expect(localStorage.getItem(KEY)).toBe('a');
    rerender({ bd: board({ library: [a, b] }) });
    expect(result.current.saber?.id).toBe('a');
    expect(localStorage.getItem(KEY)).toBe('a');
  });

  it('does not remember the tour example saber as a pick when there was none', () => {
    const example = saber(EXAMPLE_ID, 'Example saber');
    const { rerender } = renderHook(({ bd }) => useWorkspace(bd), { initialProps: { bd: pluggedIn(example, [a, b]) } });
    rerender({ bd: board({ library: [a, b] }) });
    expect(localStorage.getItem(KEY)).not.toBe(EXAMPLE_ID);
  });

  it('is not live when another saber is picked while one is plugged in, and shows that saber from its record', () => {
    const { result } = renderHook(() => useWorkspace(pluggedIn(a, [a, b])));
    expect(result.current.live).toBe(true);
    act(() => result.current.choose('b'));
    expect(result.current.saber?.id).toBe('b');
    expect(result.current.live).toBe(false);
    expect(result.current.info).toEqual(infoFromRecord(b));
  });

  it('uses the board\'s live info while live', () => {
    const { result } = renderHook(() => useWorkspace(pluggedIn(a)));
    expect(result.current.info?.battery).toBe(77);
  });

  it('is not live when the board is plugged in but not answering yet', () => {
    const bd = board({ status: 'reading', info: null, saber: null, library: [a] });
    const { result } = renderHook(() => useWorkspace(bd));
    expect(result.current.live).toBe(false);
    expect(result.current.saber?.id).toBe('a');
  });

  it('works the info out from the saber\'s record when it is not live', () => {
    const rec = saber('a', 'Anakin', { fonts: ['Jedi'], tracks: ['mars.wav'] });
    const { result } = renderHook(() => useWorkspace(board({ library: [rec] })));
    expect(result.current.info).toEqual(infoFromRecord(rec));
  });

  it('drafts the model from the saber\'s record', () => {
    const rec = saber('a', 'Anakin', { presets: [{ name: 'Jedi', font: 'Jedi;common', track: '', styles: [], variation: 0 }] });
    const { result } = renderHook(() => useWorkspace(board({ library: [rec] })));
    expect(result.current.model).toEqual(draftModel(infoFromRecord(rec), rec));
  });

  it('saves a model to the saber being worked on', async () => {
    const updateSaber = vi.fn(async () => {});
    const { result } = renderHook(() => useWorkspace(board({ library: [a, b], updateSaber })));
    act(() => result.current.choose('b'));
    const next = result.current.model as SaberConfigModel;
    await act(async () => { await result.current.saveModel(next); });
    expect(updateSaber).toHaveBeenCalledTimes(1);
    expect(updateSaber).toHaveBeenCalledWith({ model: next }, 'b');
  });

  it('saves nothing when there is no saber', async () => {
    const updateSaber = vi.fn(async () => {});
    const { result } = renderHook(() => useWorkspace(board({ updateSaber })));
    const next = starterModel(a);
    await act(async () => { await result.current.saveModel(next); });
    expect(updateSaber).not.toHaveBeenCalled();
  });

  it('lists the planned sabers', () => {
    const plan = saber('p', 'Plan', { planned: true });
    const { result } = renderHook(() => useWorkspace(board({ library: [a, plan] })));
    expect(result.current.plans.map((s) => s.id)).toEqual(['p']);
  });

  it('is loading until the library is read, unless a saber is live', () => {
    const notYet = renderHook(() => useWorkspace(board({ libraryLoaded: false })));
    expect(notYet.result.current.loading).toBe(true);
    const loaded = renderHook(() => useWorkspace(board({ libraryLoaded: true })));
    expect(loaded.result.current.loading).toBe(false);
    const live = renderHook(() => useWorkspace(Object.assign(pluggedIn(a), { libraryLoaded: false })));
    expect(live.result.current.loading).toBe(false);
  });
});

describe('the saber being worked on (follow board)', () => {
  const a = saber('a', 'Anakin');
  const b = saber('b', 'Bail');

  it('is always the plugged-in saber, whatever was chosen', () => {
    localStorage.setItem(KEY, 'a');
    const { result } = renderHook(() => useWorkspace(pluggedIn(b, [a, b]), 'board'));
    expect(result.current.saber?.id).toBe('b');
    expect(result.current.live).toBe(true);
    act(() => result.current.choose('a'));
    expect(result.current.saber?.id).toBe('b');
  });

  it('uses the chosen saber only while nothing is plugged in', () => {
    localStorage.setItem(KEY, 'b');
    const { result } = renderHook(() => useWorkspace(board({ library: [a, b] }), 'board'));
    expect(result.current.saber?.id).toBe('b');
    expect(result.current.live).toBe(false);
  });

  it('never writes the remembered pick', () => {
    const { result } = renderHook(() => useWorkspace(pluggedIn(b, [a, b]), 'board'));
    act(() => result.current.choose('a'));
    expect(localStorage.getItem(KEY)).toBeNull();
  });
});

describe('starterModel', () => {
  it('is the model drafted from the saber\'s own record', () => {
    const rec = saber('a', 'Anakin', { presets: [{ name: 'Jedi', font: 'Jedi;common', track: '', styles: [], variation: 0 }] });
    expect(starterModel(rec)).toEqual(draftModel(infoFromRecord(rec), rec));
  });
});

// ---- the install flow's labels ----

const BLADE: ModelBlade = { id: 'b1', role: 'main', type: 'pixel', pixels: 132, order: 'GRB', extra: [], leds: [], parallel: 1, wiring: { kind: 'own', dataPin: 'bladePin', powerPins: ['bladePowerPin2', 'bladePowerPin3'] } };
const ACCENT: ModelBlade = { ...BLADE, id: 'b2', role: 'accent' };

function model(extra: Partial<SaberConfigModel> = {}, confirmed = true, blades: SaberConfigModel['blades'] = [BLADE]): SaberConfigModel {
  const m: SaberConfigModel = { name: 'hiltwright_x', board: 'V2', buttons: 2, prop: 'fett263', blades, presets: [], looks: [], ...extra };
  return withWiringConfirmation(m, confirmed);
}
function ws(m: SaberConfigModel | null, over: { fonts?: string[] | null; saber?: Partial<SaberRecord> } = {}): Workspace {
  const rec = saber('a', 'Anakin', over.saber);
  const info = over.fonts === null ? null : { ...infoFromRecord(rec), fonts: over.fonts ?? [] };
  return { saber: rec, info, live: false, model: m, choose: () => {}, saveModel: async () => {}, plans: [], loading: false } as unknown as Workspace;
}
const preset = (name: string, font: string) => ({ name, font, track: '' });
const label = (w: Workspace, step: string) => flowStatus(w).find((s) => s.step === step)?.label;

describe('fonts the saber lacked when last read', () => {
  it('lists the chosen fonts missing from the last font list, ignoring case', () => {
    const w = ws(model({ fonts: ['Alpha', 'Beta', 'Gamma'] }), { fonts: ['alpha', 'GAMMA'] });
    expect(fontsMissingAsLastRead(w)).toEqual(['Beta']);
  });

  it('is empty when the saber had every font', () => {
    expect(fontsMissingAsLastRead(ws(model({ fonts: ['Alpha'] }), { fonts: ['ALPHA'] }))).toEqual([]);
  });

  it('counts the fonts the presets name as chosen', () => {
    const w = ws(model({ presets: [preset('One', 'Delta;common')] }), { fonts: ['Other'] });
    expect(fontsMissingAsLastRead(w)).toEqual(['Delta']);
  });

  it('is null when the saber never listed fonts', () => {
    expect(fontsMissingAsLastRead(ws(model({ fonts: ['Alpha'] }), { fonts: [] }))).toBeNull();
    expect(fontsMissingAsLastRead(ws(model({ fonts: ['Alpha'] }), { fonts: null }))).toBeNull();
  });
});

describe('flowStatus', () => {
  it('lists the six steps in order', () => {
    expect(flowStatus(ws(model())).map((s) => s.step)).toEqual(['wiring', 'fonts', 'presets', 'display', 'card', 'build']);
  });

  it('goes through the steps one after the other, to the last', () => {
    const ids = INSTALL_STEPS.map((s) => s.id);
    expect(ids).toEqual(flowStatus(ws(model())).map((s) => s.step));
    expect(Object.entries(STEP_AFTER)).toEqual(ids.slice(0, -1).map((id, i) => [id, ids[i + 1]]));
    expect([stepNumber('wiring'), stepNumber('build')]).toEqual([1, 6]);
  });

  it('says whether the saber has a screen, and how many pictures are picked for one', () => {
    expect(label(ws(null), 'display')).toBe('no screen set up');
    expect(label(ws(model()), 'display')).toBe('no screen set up');
    expect(label(ws(model({ display: { type: 'oled-128x32' } })), 'display')).toBe('no pictures picked yet');
    expect(label(ws(model({ display: { type: 'oled-128x32', shows: { on: 'hwv_hum' } } })), 'display')).toBe('1 picture picked');
    expect(label(ws(model({ display: { type: 'oled-128x32', shows: { on: 'hwv_hum', clsh: 'hwv_shock' } } })), 'display')).toBe('2 pictures picked');
  });

  it('says wiring is not started without a model', () => {
    expect(label(ws(null), 'wiring')).toBe('not started');
  });

  it('counts blades, singular and plural, confirmed or not', () => {
    expect(label(ws(model()), 'wiring')).toBe('1 blade, confirmed');
    expect(label(ws(model({}, false)), 'wiring')).toBe('1 blade, not confirmed yet');
    expect(label(ws(model({}, true, [BLADE, ACCENT])), 'wiring')).toBe('2 blades, confirmed');
    expect(label(ws(model({}, false, [BLADE, ACCENT])), 'wiring')).toBe('2 blades, not confirmed yet');
  });

  it('counts the fonts chosen, or says none yet', () => {
    expect(label(ws(model()), 'fonts')).toBe('none chosen yet');
    expect(label(ws(model({ fonts: ['Alpha', 'Beta'] })), 'fonts')).toBe('2 chosen');
  });

  it('counts the presets, noting when they are staged for the next flash', () => {
    const three = [preset('A', 'A;common'), preset('B', 'B;common'), preset('C', 'C;common')];
    expect(label(ws(model()), 'presets')).toBe('none yet');
    expect(label(ws(model({ presets: three })), 'presets')).toBe('3');
    expect(label(ws(model({ presets: three, presetsFrom: { name: 'Bank', at: '2026-11-01T00:00:00.000Z' } })), 'presets')).toBe('3, staged for the next flash');
  });

  it('says the card is not read yet when no fonts were ever listed', () => {
    expect(label(ws(model({ fonts: ['Alpha'] }), { fonts: [] }), 'card')).toBe('not read yet');
  });

  it('counts the fonts still to copy to the card, singular and plural', () => {
    expect(label(ws(model({ fonts: ['Alpha', 'Beta'] }), { fonts: ['alpha'] }), 'card')).toBe('1 font to copy, as last read');
    expect(label(ws(model({ fonts: ['Alpha', 'Beta', 'Gamma'] }), { fonts: ['alpha'] }), 'card')).toBe('2 fonts to copy, as last read');
  });

  it('says the card has every font when none are missing', () => {
    expect(label(ws(model({ fonts: ['Alpha'] }), { fonts: ['Alpha'] }), 'card')).toBe('has every font, as last read');
  });

  it('says when the saber was last flashed, or that it was not', () => {
    expect(label(ws(model()), 'build')).toBe('not flashed yet');
    const flashed = ws(model(), { saber: { firmware: { hash: 'h', os: 'v8.10', at: '2026-11-01T18:00:00.000Z', looks: [], presets: [] } } });
    expect(label(flashed, 'build')).toMatch(/^flashed .*2026/);
  });
});

describe('nextStep', () => {
  const presets = [preset('A', 'A;common')];

  it('is wiring without a model', () => {
    expect(nextStep(ws(null))).toBe('wiring');
  });

  it('is wiring until the wiring is confirmed', () => {
    expect(nextStep(ws(model({ fonts: ['A'], presets }, false), { fonts: ['A'] }))).toBe('wiring');
  });

  it('is fonts when no fonts are chosen', () => {
    expect(nextStep(ws(model()))).toBe('fonts');
  });

  it('is presets when there are none', () => {
    expect(nextStep(ws(model({ fonts: ['A'] })))).toBe('presets');
  });

  it('is card when the card was never read', () => {
    expect(nextStep(ws(model({ fonts: ['A'], presets }), { fonts: [] }))).toBe('card');
  });

  it('is card when the card lacks a chosen font', () => {
    expect(nextStep(ws(model({ fonts: ['A', 'B'], presets }), { fonts: ['a'] }))).toBe('card');
  });

  it('is build when everything else is done', () => {
    expect(nextStep(ws(model({ fonts: ['A'], presets }), { fonts: ['a'] }))).toBe('build');
  });
});
