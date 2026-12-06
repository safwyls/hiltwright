// @vitest-environment jsdom
// Colours chosen for a style before the firmware carrying it was installed (pendingColours.ts): which are waiting,
// and that they are written to the saber once its firmware has the style in that slot, then dropped from the model.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { formatBuiltin, type FirmwareManifest, type ModelBlade, type SaberConfigModel } from '@hiltwright/core';
import type { SaberRecord } from '../../src/shared/api';
import type { Board } from '../../src/renderer/src/board';
import { usePendingLookColours, waitingColours } from '../../src/renderer/src/pendingColours';

afterEach(cleanup);

const BLADE: ModelBlade = { id: 'b1', role: 'main', type: 'pixel', pixels: 132, order: 'GRB', extra: [], leds: [], parallel: 1, wiring: { kind: 'own', dataPin: 'bladePin', powerPins: ['bladePowerPin2'] } };

function firmware(presets: { name: string; looks: string[] }[], hash = 'h1'): FirmwareManifest {
  const ids = [...new Set(presets.flatMap((p) => p.looks))];
  return { hash, os: 'v8.10', at: '2026-11-01T00:00:00.000Z', looks: ids.map((id) => ({ id, name: id, args: [] })), presets };
}
type P = SaberConfigModel['presets'][number];
function model(presets: P[], extra: Partial<SaberConfigModel> = {}): SaberConfigModel {
  return { name: 'hiltwright_x', board: 'V2', buttons: 2, prop: 'fett263', blades: [BLADE, { ...BLADE, id: 'b2' }], presets, looks: [], ...extra };
}
const preset = (name: string, looks: (string | null)[], lookArgs: (string | null)[]): P => ({ name, font: 'F;common', track: '', looks, lookArgs });

describe('waitingColours', () => {
  it('lists a colour whose style the firmware has in that slot', () => {
    const m = model([preset('Jedi', ['hw_a', null], ['1 2 3', null])]);
    const fw = firmware([{ name: 'Jedi', looks: ['hw_a', 'hw_b'] }]);
    expect(waitingColours(m, fw)).toEqual([{ i: 0, k: 0, args: '1 2 3', name: 'Jedi' }]);
  });

  it('lists one entry for each preset and blade that is waiting', () => {
    const m = model([preset('Jedi', ['hw_a', 'hw_b'], ['1', '2']), preset('Sith', ['hw_a', null], ['3', null])]);
    const fw = firmware([{ name: 'Jedi', looks: ['hw_a', 'hw_b'] }, { name: 'Sith', looks: ['hw_a', 'hw_c'] }]);
    expect(waitingColours(m, fw)).toEqual([
      { i: 0, k: 0, args: '1', name: 'Jedi' },
      { i: 0, k: 1, args: '2', name: 'Jedi' },
      { i: 1, k: 0, args: '3', name: 'Sith' },
    ]);
  });

  it('skips a slot without colour arguments', () => {
    const m = model([preset('Jedi', ['hw_a', 'hw_b'], [null, null])]);
    expect(waitingColours(m, firmware([{ name: 'Jedi', looks: ['hw_a', 'hw_b'] }]))).toEqual([]);
  });

  it('skips a slot without a style id, even with colour arguments', () => {
    const m = model([preset('Jedi', [null, null], ['1', null])]);
    expect(waitingColours(m, firmware([{ name: 'Jedi', looks: ['hw_a', 'hw_b'] }]))).toEqual([]);
  });

  it('skips a slot where the firmware has a different style', () => {
    const m = model([preset('Jedi', ['hw_a', null], ['1', null])]);
    expect(waitingColours(m, firmware([{ name: 'Jedi', looks: ['hw_other', 'hw_b'] }]))).toEqual([]);
  });

  it('skips a slot where the firmware has no style or no such preset', () => {
    const m = model([preset('Jedi', ['hw_a', null], ['1', null]), preset('Sith', ['hw_a', null], ['2', null])]);
    expect(waitingColours(m, firmware([{ name: 'Jedi', looks: [] }]))).toEqual([]);
  });

  it('lists nothing while the presets are staged for the next flash', () => {
    const m = model([preset('Jedi', ['hw_a', null], ['1', null])], { presetsFrom: { name: 'Bank', at: '2026-11-01T00:00:00.000Z' } });
    expect(waitingColours(m, firmware([{ name: 'Jedi', looks: ['hw_a', 'hw_b'] }]))).toEqual([]);
  });

  it('copes with a preset that has no looks or colour arguments at all', () => {
    const m = model([{ font: 'F;common', track: '', name: 'Plain' }]);
    expect(waitingColours(m, firmware([{ name: 'Plain', looks: ['hw_a'] }]))).toEqual([]);
  });
});

// ---- the hook ----

interface Setup { m?: SaberConfigModel; fw?: FirmwareManifest | null; status?: string; busy?: boolean; info?: unknown; confirm?: (index: number) => boolean; noSaberModel?: boolean }
const defaultModel = () => model([preset('Jedi', ['hw_a', 'hw_b'], ['10,20,30', '40,50,60'])]);
const defaultFirmware = () => firmware([{ name: 'Jedi', looks: ['hw_a', 'hw_b'] }]);
const DEFAULT_INFO = { currentPreset: 0, presets: [{ name: 'Jedi', font: '', track: '', styles: [], variation: 0 }] };

function fakeBoard(s: Setup = {}) {
  const setPresetStyles = vi.fn(async (index: number, _styles: Record<number, string>, _label: string) => (s.confirm ? s.confirm(index) : true));
  const choosePreset = vi.fn(async (_i: number) => true);
  const updateSaber = vi.fn(async () => {});
  const rec = { id: 'sab', name: 'Sab', model: s.noSaberModel ? undefined : (s.m ?? defaultModel()), firmware: s.fw === null ? undefined : (s.fw ?? defaultFirmware()) } as unknown as SaberRecord;
  const board = { status: s.status ?? 'connected', busy: s.busy ?? false, info: 'info' in s ? s.info : DEFAULT_INFO, saber: rec, setPresetStyles, choosePreset, updateSaber } as unknown as Board;
  return { board, setPresetStyles, choosePreset, updateSaber, rec };
}
const savedModel = (updateSaber: ReturnType<typeof vi.fn>): SaberConfigModel => (updateSaber.mock.calls[0] as unknown as [{ model: SaberConfigModel }, string])[0].model;

describe('usePendingLookColours', () => {
  it('writes each waiting colour to the saber, then returns to the preset that was current', async () => {
    const f = fakeBoard({ info: { ...DEFAULT_INFO, currentPreset: 2 } });
    renderHook(() => usePendingLookColours(f.board));
    await waitFor(() => expect(f.updateSaber).toHaveBeenCalled());
    expect(f.setPresetStyles).toHaveBeenCalledTimes(2);
    expect(f.setPresetStyles).toHaveBeenCalledWith(0, { 1: formatBuiltin({ preset: 0, blade: 1, args: '10,20,30' }) }, expect.any(String));
    expect(f.setPresetStyles).toHaveBeenCalledWith(0, { 2: formatBuiltin({ preset: 0, blade: 2, args: '40,50,60' }) }, expect.any(String));
    expect(f.choosePreset).toHaveBeenCalledWith(2);
  });

  it('does not select a preset again when none was current', async () => {
    const f = fakeBoard({ info: { ...DEFAULT_INFO, currentPreset: null } });
    renderHook(() => usePendingLookColours(f.board));
    await waitFor(() => expect(f.updateSaber).toHaveBeenCalled());
    expect(f.choosePreset).not.toHaveBeenCalled();
  });

  it('writes to the saber\'s preset with the same name, not just the same place', async () => {
    const m = model([preset('Jedi', ['hw_a', null], ['10,20,30', null]), preset('Sith', ['hw_a', null], ['1,2,3', null])]);
    const fw = firmware([{ name: 'Jedi', looks: ['hw_a', 'x'] }, { name: 'Sith', looks: ['hw_a', 'x'] }]);
    // On the saber the two presets sit the other way round.
    const info = { currentPreset: 0, presets: [{ name: 'Sith' }, { name: 'Jedi' }] };
    const f = fakeBoard({ m, fw, info });
    renderHook(() => usePendingLookColours(f.board));
    await waitFor(() => expect(f.updateSaber).toHaveBeenCalled());
    expect(f.setPresetStyles).toHaveBeenCalledWith(1, { 1: 'builtin 0 1 10,20,30' }, expect.any(String));
    expect(f.setPresetStyles).toHaveBeenCalledWith(0, { 1: 'builtin 1 1 1,2,3' }, expect.any(String));
  });

  it('falls back to the preset\'s own place when the saber has no preset of that name', async () => {
    const f = fakeBoard({ info: { currentPreset: 0, presets: [{ name: 'Renamed' }] } });
    renderHook(() => usePendingLookColours(f.board));
    await waitFor(() => expect(f.updateSaber).toHaveBeenCalled());
    expect(f.setPresetStyles).toHaveBeenCalledWith(0, expect.any(Object), expect.any(String));
  });

  it('removes confirmed colours from the saved model in one save, and drops lookArgs when none are left', async () => {
    const f = fakeBoard();
    renderHook(() => usePendingLookColours(f.board));
    await waitFor(() => expect(f.updateSaber).toHaveBeenCalled());
    expect(f.updateSaber).toHaveBeenCalledTimes(1);
    expect((f.updateSaber.mock.calls[0] as unknown[])[1]).toBe('sab');
    const saved = savedModel(f.updateSaber);
    expect(saved.presets[0]).not.toHaveProperty('lookArgs');
    expect(saved.presets[0].looks).toEqual(['hw_a', 'hw_b']);
  });

  it('keeps a colour the saber did not confirm, and clears the others', async () => {
    const m = model([preset('Jedi', ['hw_a', 'hw_b'], ['10,20,30', '40,50,60'])]);
    const f = fakeBoard({ m });
    // The first write (blade 1) fails, the second succeeds.
    let n = 0;
    f.setPresetStyles.mockImplementation(async () => n++ !== 0);
    renderHook(() => usePendingLookColours(f.board));
    await waitFor(() => expect(f.updateSaber).toHaveBeenCalled());
    expect(savedModel(f.updateSaber).presets[0].lookArgs).toEqual(['10,20,30', null]);
  });

  it('does not save when no colour was confirmed, and does not try again for the same state', async () => {
    const f = fakeBoard({ confirm: () => false });
    const { rerender } = renderHook(({ b }) => usePendingLookColours(b), { initialProps: { b: f.board } });
    await waitFor(() => expect(f.setPresetStyles).toHaveBeenCalledTimes(2));
    expect(f.updateSaber).not.toHaveBeenCalled();
    rerender({ b: { ...f.board } as Board });
    rerender({ b: { ...f.board } as Board });
    await new Promise((r) => setTimeout(r, 20));
    expect(f.setPresetStyles).toHaveBeenCalledTimes(2);
  });

  it('does not write again after re-rendering with the same state', async () => {
    const f = fakeBoard();
    const { rerender } = renderHook(({ b }) => usePendingLookColours(b), { initialProps: { b: f.board } });
    await waitFor(() => expect(f.updateSaber).toHaveBeenCalled());
    rerender({ b: { ...f.board } as Board });
    await new Promise((r) => setTimeout(r, 20));
    expect(f.setPresetStyles).toHaveBeenCalledTimes(2);
    expect(f.updateSaber).toHaveBeenCalledTimes(1);
  });

  it('tries again for a different firmware', async () => {
    const f = fakeBoard({ confirm: () => false });
    const { rerender } = renderHook(({ b }) => usePendingLookColours(b), { initialProps: { b: f.board } });
    await waitFor(() => expect(f.setPresetStyles).toHaveBeenCalledTimes(2));
    const next = { ...f.board, saber: { ...f.rec, firmware: { ...f.rec.firmware!, hash: 'h2' } } } as unknown as Board;
    rerender({ b: next });
    await waitFor(() => expect(f.setPresetStyles).toHaveBeenCalledTimes(4));
  });

  it.each([
    ['the saber is not connected', { status: 'idle' }],
    ['the saber is busy', { busy: true }],
    ['nothing is known about the saber yet', { info: null }],
    ['there is no firmware record', { fw: null }],
    ['there is no saved model', { noSaberModel: true }],
    ['the presets are staged for the next flash', { m: model([preset('Jedi', ['hw_a', 'hw_b'], ['1', '2'])], { presetsFrom: { name: 'Bank', at: '2026-11-01T00:00:00.000Z' } }) }],
    ['no colour is waiting', { m: model([preset('Jedi', ['hw_a', 'hw_b'], [null, null])]) }],
  ] as [string, Setup][])('does nothing while %s', async (_why, s) => {
    const f = fakeBoard(s);
    renderHook(() => usePendingLookColours(f.board));
    await new Promise((r) => setTimeout(r, 20));
    expect(f.setPresetStyles).not.toHaveBeenCalled();
    expect(f.choosePreset).not.toHaveBeenCalled();
    expect(f.updateSaber).not.toHaveBeenCalled();
  });

  it('writes once the saber finishes being busy', async () => {
    const f = fakeBoard({ busy: true });
    const { rerender } = renderHook(({ b }) => usePendingLookColours(b), { initialProps: { b: f.board } });
    await new Promise((r) => setTimeout(r, 10));
    expect(f.setPresetStyles).not.toHaveBeenCalled();
    rerender({ b: { ...f.board, busy: false } as Board });
    await waitFor(() => expect(f.updateSaber).toHaveBeenCalled());
  });
});
