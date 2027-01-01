// @vitest-environment jsdom
// useCardTrip: everything a saber's card needs before the next flash, worked out from the card check (faked here as a
// plain object) and done in one go while the card is in a reader: copy the chosen fonts it lacks, put the voice pack
// on, and remove its presets file so a staged preset list takes effect.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { SaberConfigModel, VoicePackStatus } from '@hiltwright/core';
import { presetsClearedOnTrip, useCardTrip } from '../../src/renderer/src/cardTrip';
import type { Board, BoardInfo } from '../../src/renderer/src/board';
import type { CardInfo, SaberRecord } from '../../src/shared/api';
import type { OwnedBy } from '../../src/renderer/src/cardOwner';
import { GOOD_VOICE, NO_VOICE, boardInfo, card, deferred, fakeApi, fakeBoard, fontPack, installApi, libFont, model, remoteError, saberRecord, uid, voiceChoice, type FakeApi } from './cardTestFakes';

type TripArgs = Parameters<typeof useCardTrip>[0];
type Check = TripArgs['check'];

let f: FakeApi;

beforeEach(async () => {
  localStorage.clear();
  f = fakeApi({
    library: [libFont('Graflex', 40_000_000), libFont('Rey_Training', 25_000_000), libFont('Both', 10_000_000)],
    packs: [fontPack('pack-kylo', 'Kylo'), fontPack('pack-both', 'Both'), fontPack('pack-locked', 'Locked', { copy: false }), fontPack('hilt-thing', 'HiltThing', { kind: 'hilt' })],
    voicePacks: [voiceChoice('english-b', 'English B', 'downloaded'), voiceChoice('english-a', 'English A', 'bundled')],
  });
  await installApi(f);
});
afterEach(() => { cleanup(); });

type CardCheckValue = { source: 'reader'; root: string; by: OwnedBy; card: CardInfo; fonts: string[] } | { source: 'saber'; fonts: string[] } | { source: 'out' } | null;

/** What useCardCheck would return, as a plain object. */
function fakeCheck(cardCheck: CardCheckValue, voice: VoicePackStatus | null = GOOD_VOICE) {
  const again = vi.fn();
  const linkReaderCard = vi.fn(async () => {});
  const check = { cardCheck, cardCheckRef: { current: cardCheck }, voice, voiceWhy: null, cardConfig: null, cardChecking: false, linkNote: null, linkReaderCard, drives: 0, again };
  return { check: check as unknown as Check, again, linkReaderCard };
}

const readerCheck = (fonts: string[], o: { root?: string; by?: OwnedBy; card?: Partial<CardInfo> } = {}): CardCheckValue => {
  const root = o.root ?? 'E:\\';
  return { source: 'reader', root, by: o.by ?? 'linked', card: card({ root, volumeId: 'VOL-1', ...o.card }), fonts };
};

interface Props { board: Board; saber: SaberRecord | null; model: SaberConfigModel | null; info: BoardInfo | null; check: Check }
const render = (p: Props) => renderHook((q: Props) => useCardTrip(q), { initialProps: p });

/** Defaults: an idle board, a fresh saber, a Fett263 model choosing `fonts`, no info. */
function setup(o: { fonts?: string[]; model?: Partial<SaberConfigModel>; check: Check; saber?: SaberRecord | null; board?: Board; info?: BoardInfo | null }) {
  const saber = o.saber === undefined ? saberRecord() : o.saber;
  const b = fakeBoard({ library: saber ? [saber] : [] });
  const props: Props = { board: o.board ?? b.board, saber, model: model({ fonts: o.fonts ?? [], ...o.model }), info: o.info ?? null, check: o.check };
  return { ...render(props), props, saber, b };
}

/** A staged preset list, as loading a bank leaves it on the model. */
const staged = (at = new Date().toISOString() + uid('')) => ({ presetsFrom: { bank: 'bank_one', name: 'Bank one', at } });

describe('what is on the card now', () => {
  it("is the reader card's fonts", () => {
    const { result } = setup({ check: fakeCheck(readerCheck(['Graflex'])).check, info: boardInfo({ fonts: ['Other'] }) });
    expect(result.current.onCardNow).toEqual(['Graflex']);
  });

  it("is the saber's own answer when the card was read through the saber", () => {
    const { result } = setup({ check: fakeCheck({ source: 'saber', fonts: ['Kylo'] }).check, info: boardInfo({ fonts: ['Other'] }) });
    expect(result.current.onCardNow).toEqual(['Kylo']);
  });

  it("is the saber's last-read fonts when the card check knows nothing", () => {
    const { result } = setup({ check: fakeCheck(null, null).check, info: boardInfo({ fonts: ['Graflex', 'Kylo'] }) });
    expect(result.current.onCardNow).toEqual(['Graflex', 'Kylo']);
  });

  it('is unknown when neither the check nor the last read says', () => {
    expect(setup({ check: fakeCheck(null, null).check, info: boardInfo({ fonts: [] }) }).result.current.onCardNow).toBeNull();
    expect(setup({ check: fakeCheck({ source: 'out' }, null).check, info: null }).result.current.onCardNow).toBeNull();
  });
});

describe('the fonts to copy', () => {
  it('takes a font from the library first, with its size, else from a font pack that may be copied', async () => {
    const { result } = setup({ fonts: ['Graflex', 'Kylo', 'Both'], check: fakeCheck(readerCheck([])).check, model: { prop: 'sa22c' } });
    await waitFor(() => expect(result.current.fontsToCopy).toHaveLength(3));
    expect(result.current.fontsToCopy).toEqual(expect.arrayContaining([
      { folder: 'Graflex', bytes: 40_000_000, from: 'library' },
      { folder: 'Kylo', bytes: 0, from: 'pack', packId: 'pack-kylo' },
      { folder: 'Both', bytes: 10_000_000, from: 'library' },
    ]));
    expect(result.current.copyBytes).toBe(50_000_000);
    expect(result.current.notInLibrary).toEqual([]);
  });

  it('leaves out fonts already on the card, whatever their case', async () => {
    const { result } = setup({ fonts: ['Graflex', 'Rey_Training'], check: fakeCheck(readerCheck(['GRAFLEX'])).check, model: { prop: 'sa22c' } });
    await waitFor(() => expect(result.current.fontsToCopy.map((x) => x.folder)).toEqual(['Rey_Training']));
    expect(result.current.copyBytes).toBe(25_000_000);
  });

  it('counts the fonts the presets name as chosen too', async () => {
    const { result } = setup({ fonts: [], model: { prop: 'sa22c', presets: [{ font: 'Rey_Training;common', track: '', name: 'Rey' }] }, check: fakeCheck(readerCheck([])).check });
    await waitFor(() => expect(result.current.fontsToCopy.map((x) => x.folder)).toEqual(['Rey_Training']));
  });

  it('says which missing fonts have no copy anywhere, and does not list them to copy', async () => {
    const { result } = setup({ fonts: ['Graflex', 'Nowhere', 'Locked', 'HiltThing'], check: fakeCheck(readerCheck([])).check, model: { prop: 'sa22c' } });
    await waitFor(() => expect(result.current.fontsToCopy.map((x) => x.folder)).toEqual(['Graflex']));
    expect(result.current.notInLibrary).toEqual(['Nowhere', 'Locked', 'HiltThing']);
    expect(result.current.cardReady).toBe(false);
  });

  it("names nothing as missing while the card's fonts are unknown, and offers to copy every font it has a copy of", async () => {
    const { result } = setup({ fonts: ['Graflex', 'Kylo', 'Nowhere'], check: fakeCheck(null, null).check, info: null, model: { prop: 'sa22c' } });
    await waitFor(() => expect(result.current.fontsToCopy).toHaveLength(2));
    expect(result.current.fontsToCopy.map((x) => x.folder)).toEqual(['Graflex', 'Kylo']);
    expect(result.current.notInLibrary).toEqual([]);
    expect(result.current.cardKnown).toBe(false);
    expect(result.current.cardReady).toBe(false);
  });
});

describe('the presets file', () => {
  it('is to be removed when the model has a staged preset list', () => {
    const { result } = setup({ check: fakeCheck(readerCheck([])).check, model: { prop: 'sa22c', ...staged() } });
    expect(result.current.clearPresets).toBe(true);
    expect(result.current.cardWork).toBe(true);
  });

  it('is left alone without a staged list', () => {
    const { result } = setup({ check: fakeCheck(readerCheck([])).check, model: { prop: 'sa22c' } });
    expect(result.current.clearPresets).toBe(false);
    expect(result.current.cardWork).toBe(false);
  });

  it('is left alone for a planned saber', () => {
    const { result } = setup({ saber: saberRecord({ planned: true }), check: fakeCheck(readerCheck([])).check, model: { prop: 'sa22c', ...staged() } });
    expect(result.current.clearPresets).toBe(false);
  });

  it('is left for the flash to remove when there is nothing to copy', () => {
    const { result } = setup({ check: fakeCheck(readerCheck([])).check, model: { prop: 'sa22c', ...staged() } });
    expect(result.current.copyWork).toBe(false);
    expect(result.current.presetsAtFlash).toBe(true);
  });

  it('is not left for the flash when the trip copies anyway', async () => {
    const { result } = setup({ fonts: ['Graflex'], check: fakeCheck(readerCheck([])).check, model: { prop: 'sa22c', ...staged() } });
    await waitFor(() => expect(result.current.copyWork).toBe(true));
    expect(result.current.clearPresets).toBe(true);
    expect(result.current.presetsAtFlash).toBe(false);
  });
});

describe('the voice pack', () => {
  it('puts the bundled pack on a Fett263 card that has none', async () => {
    const { result } = setup({ check: fakeCheck(readerCheck([]), NO_VOICE).check, model: { prop: 'fett263' } });
    await waitFor(() => expect(result.current.voiceNeed).toEqual({ pack: 'english-a', why: 'missing' }));
    expect(result.current.voiceName).toBe('English A');
    expect(result.current.copyWork).toBe(true);
    expect(result.current.cardWork).toBe(true);
    expect(result.current.cardReady).toBe(false);
  });

  it("puts the owner's chosen pack on in place of a working one Hiltwright did not put there", async () => {
    const { result } = setup({ check: fakeCheck(readerCheck([]), GOOD_VOICE).check, model: { prop: 'fett263', voicePack: 'english-b' } });
    await waitFor(() => expect(result.current.voiceNeed).toEqual({ pack: 'english-b', why: 'change' }));
    expect(result.current.voiceName).toBe('English B');
  });

  it('needs nothing on a Fett263 card with a working pack', async () => {
    const { result } = setup({ check: fakeCheck(readerCheck([]), GOOD_VOICE).check, model: { prop: 'fett263' } });
    await waitFor(() => expect(result.current.cardReady).toBe(true));
    expect(result.current.voiceNeed).toBeNull();
    expect(result.current.copyWork).toBe(false);
  });

  it('needs nothing for another prop, even on a card without a pack', async () => {
    const { result } = setup({ check: fakeCheck(readerCheck([]), NO_VOICE).check, model: { prop: 'sa22c' } });
    await waitFor(() => expect(result.current.cardReady).toBe(true));
    expect(result.current.voiceNeed).toBeNull();
    expect(result.current.copyWork).toBe(false);
    expect(result.current.cardWork).toBe(false);
  });
});

describe('whether the card is ready', () => {
  it('is known when the check is from a reader or the saber, and not otherwise', () => {
    expect(setup({ check: fakeCheck(readerCheck([])).check }).result.current.cardKnown).toBe(true);
    expect(setup({ check: fakeCheck({ source: 'saber', fonts: [] }).check }).result.current.cardKnown).toBe(true);
    expect(setup({ check: fakeCheck({ source: 'out' }, null).check }).result.current.cardKnown).toBe(false);
    expect(setup({ check: fakeCheck(null, null).check }).result.current.cardKnown).toBe(false);
  });

  it('is ready when the card read through the saber has every chosen font', async () => {
    const { result } = setup({ fonts: ['Graflex'], check: fakeCheck({ source: 'saber', fonts: ['graflex'] }).check, model: { prop: 'sa22c' } });
    await waitFor(() => expect(result.current.cardReady).toBe(true));
    expect(result.current.fontsToCopy).toEqual([]);
  });

  it('is not ready on a Fett263 saber while its voice pack is unknown', async () => {
    const { result } = setup({ fonts: ['Graflex'], check: fakeCheck({ source: 'saber', fonts: ['Graflex'] }, null).check, model: { prop: 'fett263' } });
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(result.current.cardKnown).toBe(true);
    expect(result.current.cardReady).toBe(false);
  });

  it('is not ready while fonts remain to copy', async () => {
    const { result } = setup({ fonts: ['Graflex'], check: fakeCheck(readerCheck([])).check, model: { prop: 'sa22c' } });
    await waitFor(() => expect(result.current.copyWork).toBe(true));
    expect(result.current.cardReady).toBe(false);
  });
});

describe('where the card is', () => {
  it('is in a reader, copied to directly', () => {
    const { result } = setup({ check: fakeCheck(readerCheck([])).check });
    expect(result.current.inReader).toBe(true);
    expect(result.current.route).toBe('reader');
    expect(result.current.sharedRoot).toBe(false);
  });

  it("is reached through the saber when the reader card is the saber's card shared over USB", () => {
    const saber = saberRecord();
    const board = fakeBoard({ status: 'connected', saber, info: boardInfo(), card: { shared: true, root: 'G:\\' } }).board;
    const { result } = setup({ saber, board, check: fakeCheck(readerCheck([], { root: 'G:\\', by: 'shared' })).check });
    expect(result.current.inReader).toBe(true);
    expect(result.current.route).toBe('saber');
    expect(result.current.sharedRoot).toBe(true);
  });

  it('is a reader card when the shared card is another drive', () => {
    const saber = saberRecord();
    const board = fakeBoard({ status: 'connected', saber, info: boardInfo(), card: { shared: true, root: 'G:\\' } }).board;
    const { result } = setup({ saber, board, check: fakeCheck(readerCheck([], { root: 'E:\\' })).check });
    expect(result.current.route).toBe('reader');
    expect(result.current.sharedRoot).toBe(false);
  });

  it('is not in a reader when the check came from the saber', () => {
    expect(setup({ check: fakeCheck({ source: 'saber', fonts: [] }).check }).result.current.inReader).toBe(false);
  });
});

describe('preparing the card', () => {
  it('removes the presets file, copies each font and puts the voice pack on, all to the card that was read', async () => {
    const at = new Date().toISOString() + uid('');
    const fc = fakeCheck(readerCheck([]), NO_VOICE);
    const { result, saber, b } = setup({ fonts: ['Graflex', 'Kylo'], check: fc.check, model: { prop: 'fett263', presetsFrom: { name: 'Bank', at } } });
    await waitFor(() => expect(result.current.fontsToCopy).toHaveLength(2));
    await waitFor(() => expect(result.current.voiceNeed).not.toBeNull());
    const order: string[] = [];
    f.api.sd.clearPresets.mockImplementation(async () => { order.push('clearPresets'); return []; });
    b.snapshotSaved.mockImplementation(async () => { order.push('snapshotSaved'); });
    f.api.fontLibrary.copyToCard.mockImplementation(async (folder: string) => { order.push(`library ${folder}`); return { name: folder, path: '', report: {} } as never; });
    f.api.packs.copyFontToCard.mockImplementation(async (id: string) => { order.push(`pack ${id}`); return { name: id, path: '', report: {} } as never; });
    f.api.sd.installVoicePack.mockImplementation(async () => { order.push('voice'); return { status: GOOD_VOICE, backup: null, replaced: 0 }; });
    expect(presetsClearedOnTrip(saber!.id, at)).toBe(false);

    await act(async () => { await result.current.prepare(); });

    expect(f.api.sd.clearPresets).toHaveBeenCalledWith('E:\\', saber!.id, 'VOL-1');
    expect(b.snapshotSaved).toHaveBeenCalledWith(saber!.id);
    expect(f.api.fontLibrary.copyToCard).toHaveBeenCalledWith('Graflex', 'E:\\', false, 'VOL-1');
    expect(f.api.packs.copyFontToCard).toHaveBeenCalledWith('pack-kylo', 'E:\\', { replace: false, volumeId: 'VOL-1' });
    expect(f.api.sd.installVoicePack).toHaveBeenCalledWith('E:\\', { pack: 'english-a' }, 'VOL-1');
    expect(order).toEqual(['clearPresets', 'snapshotSaved', 'library Graflex', 'pack pack-kylo', 'voice']);

    expect(presetsClearedOnTrip(saber!.id, at)).toBe(true);
    expect(result.current.clearPresets).toBe(false);
    expect(result.current.prepping).toBeNull();
    expect(fc.again).toHaveBeenCalled();
    expect(result.current.prepNote?.tone).toBe('green');
    expect(result.current.prepNote?.text.startsWith('The card is ready: Hiltwright ')).toBe(true);
    // What was done: the presets file, the fonts, the voice pack. Its last sentence says what to do with the card.
    expect(result.current.prepNote?.text).toMatch(/presets file/);
    expect(result.current.prepNote?.text).toMatch(/copied/);
    expect(result.current.prepNote?.text).toContain('English A');
    expect(result.current.prepNote?.text).toMatch(/Put the card back in the saber[^.]*\.?$/);
  });

  it('asks for the card back from the saber when it was borrowed over USB', async () => {
    const saber = saberRecord();
    const board = fakeBoard({ status: 'connected', saber, info: boardInfo(), card: { shared: true, root: 'G:\\' } }).board;
    const fc = fakeCheck(readerCheck([], { root: 'G:\\', by: 'shared' }));
    const { result } = setup({ saber, board, fonts: ['Graflex'], check: fc.check, model: { prop: 'sa22c' } });
    await waitFor(() => expect(result.current.fontsToCopy).toHaveLength(1));
    await act(async () => { await result.current.prepare(); });
    expect(f.api.fontLibrary.copyToCard).toHaveBeenCalledWith('Graflex', 'G:\\', false, 'VOL-1');
    expect(result.current.prepNote?.tone).toBe('green');
    expect(result.current.prepNote?.text).toContain('Graflex');
    expect(result.current.prepNote?.text).toMatch(/Give the card back[^.]*\.?$/);
  });

  it('says what it is doing while it works', async () => {
    const gate = deferred<void>();
    f.api.fontLibrary.copyToCard.mockImplementationOnce(async (folder: string) => { await gate.promise; return { name: folder, path: '', report: {} } as never; });
    const fc = fakeCheck(readerCheck([]));
    const { result } = setup({ fonts: ['Graflex'], check: fc.check, model: { prop: 'sa22c' } });
    await waitFor(() => expect(result.current.fontsToCopy).toHaveLength(1));
    let done!: Promise<void>;
    act(() => { done = result.current.prepare(); });
    await waitFor(() => expect(result.current.prepping).toContain('Copying Graflex'));
    expect(result.current.cardReady).toBe(false);
    await act(async () => { gate.resolve(); await done; });
    expect(result.current.prepping).toBeNull();
  });

  it('links a card known only by its presets before writing to it', async () => {
    const fc = fakeCheck(readerCheck([], { by: 'presets', card: { volumeSerial: 'ABCD1234' } }));
    const order: string[] = [];
    fc.linkReaderCard.mockImplementation(async () => { order.push('link'); });
    f.api.fontLibrary.copyToCard.mockImplementation(async (folder: string) => { order.push('copy'); return { name: folder, path: '', report: {} } as never; });
    const { result } = setup({ fonts: ['Graflex'], check: fc.check, model: { prop: 'sa22c' } });
    await waitFor(() => expect(result.current.fontsToCopy).toHaveLength(1));
    await act(async () => { await result.current.prepare(); });
    expect(order).toEqual(['link', 'copy']);
  });

  it('does not link a card already known as its own, nor one without a volume serial', async () => {
    for (const c of [readerCheck([], { by: 'linked' }), readerCheck([], { by: 'presets', card: { volumeSerial: null } })]) {
      const fc = fakeCheck(c);
      const { result, unmount } = setup({ fonts: ['Graflex'], check: fc.check, model: { prop: 'sa22c' } });
      await waitFor(() => expect(result.current.fontsToCopy).toHaveLength(1));
      await act(async () => { await result.current.prepare(); });
      expect(fc.linkReaderCard).not.toHaveBeenCalled();
      unmount();
    }
  });

  it('stops at a failure, says what was done and why, and checks the card again', async () => {
    f.api.fontLibrary.copyToCard
      .mockImplementationOnce(async (folder: string) => ({ name: folder, path: '', report: {} }) as never)
      .mockImplementationOnce(async () => { throw remoteError('fontLibrary:copyToCard', 'the card is full'); });
    const fc = fakeCheck(readerCheck([]), NO_VOICE);
    const { result } = setup({ fonts: ['Graflex', 'Rey_Training', 'Kylo'], check: fc.check, model: { prop: 'fett263' } });
    await waitFor(() => expect(result.current.fontsToCopy).toHaveLength(3));
    await waitFor(() => expect(result.current.voiceNeed).not.toBeNull());
    await act(async () => { await result.current.prepare(); });

    expect(result.current.prepNote?.tone).toBe('red');
    const text = result.current.prepNote?.text ?? '';
    expect(text).toContain('The card was not finished');
    // Graflex was copied before the failure: the note says so (by name, or as one font).
    expect(text).toMatch(/Graflex|1 font/);
    expect(text).toContain('the card is full');
    expect(text).not.toContain('Error invoking remote method');
    expect(f.api.packs.copyFontToCard).not.toHaveBeenCalled();
    expect(f.api.sd.installVoicePack).not.toHaveBeenCalled();
    expect(result.current.prepping).toBeNull();
    expect(fc.again).toHaveBeenCalled();
  });

  it('says the presets file was removed when a copy after it fails', async () => {
    const at = new Date().toISOString() + uid('');
    f.api.fontLibrary.copyToCard.mockRejectedValueOnce(remoteError('fontLibrary:copyToCard', 'the card is full'));
    const fc = fakeCheck(readerCheck([]));
    const { result, saber } = setup({ fonts: ['Graflex'], check: fc.check, model: { prop: 'sa22c', presetsFrom: { name: 'Bank', at } } });
    await waitFor(() => expect(result.current.fontsToCopy).toHaveLength(1));
    await act(async () => { await result.current.prepare(); });
    expect(result.current.prepNote?.tone).toBe('red');
    expect(result.current.prepNote?.text).toContain('The card was not finished');
    expect(result.current.prepNote?.text).toMatch(/presets file/);
    expect(result.current.prepNote?.text).toContain('the card is full');
    // The presets file did go: it is not asked for again.
    expect(presetsClearedOnTrip(saber!.id, at)).toBe(true);
  });

  it('keeps the presets file marked as still to remove when removing it fails', async () => {
    const at = new Date().toISOString() + uid('');
    f.api.sd.clearPresets.mockRejectedValueOnce(remoteError('sd:clearPresets', 'another card is in the drive'));
    const fc = fakeCheck(readerCheck([]));
    const { result, saber } = setup({ fonts: ['Graflex'], check: fc.check, model: { prop: 'sa22c', presetsFrom: { name: 'Bank', at } } });
    await waitFor(() => expect(result.current.fontsToCopy).toHaveLength(1));
    await act(async () => { await result.current.prepare(); });
    expect(result.current.prepNote?.tone).toBe('red');
    expect(result.current.prepNote?.text).toContain('another card is in the drive');
    expect(f.api.fontLibrary.copyToCard).not.toHaveBeenCalled();
    expect(presetsClearedOnTrip(saber!.id, at)).toBe(false);
    expect(result.current.clearPresets).toBe(true);
  });

  it('does nothing without a reader card, a saber or a model', async () => {
    const cases: { check: Check; saber?: SaberRecord | null; noModel?: boolean }[] = [
      { check: fakeCheck({ source: 'saber', fonts: [] }).check },
      { check: fakeCheck({ source: 'out' }, null).check },
      { check: fakeCheck(null, null).check },
      { check: fakeCheck(readerCheck([])).check, saber: null },
      { check: fakeCheck(readerCheck([])).check, noModel: true },
    ];
    for (const c of cases) {
      const s = setup({ fonts: ['Graflex'], check: c.check, saber: c.saber, model: { prop: 'fett263', ...staged() } });
      if (c.noModel) s.rerender({ ...s.props, model: null });
      await act(async () => { await s.result.current.prepare(); });
      expect(s.result.current.prepNote).toBeNull();
      s.unmount();
    }
    expect(f.api.sd.clearPresets).not.toHaveBeenCalled();
    expect(f.api.fontLibrary.copyToCard).not.toHaveBeenCalled();
    expect(f.api.packs.copyFontToCard).not.toHaveBeenCalled();
    expect(f.api.sd.installVoicePack).not.toHaveBeenCalled();
  });

  it('forgets its note when another saber is picked', async () => {
    const fc = fakeCheck(readerCheck([]));
    const { result, rerender, props } = setup({ fonts: ['Graflex'], check: fc.check, model: { prop: 'sa22c' } });
    await waitFor(() => expect(result.current.fontsToCopy).toHaveLength(1));
    await act(async () => { await result.current.prepare(); });
    expect(result.current.prepNote).not.toBeNull();
    rerender({ ...props, saber: saberRecord({ name: 'Another' }) });
    expect(result.current.prepNote).toBeNull();
  });
});

describe('the display’s pictures', () => {
  const display = (shows: NonNullable<SaberConfigModel['display']>['shows'], over = {}) => ({ prop: 'sa22c' as const, display: { type: 'oled-128x32' as const, shows, ...over } });

  it('are not asked about for a saber without a display', async () => {
    const { result } = setup({ check: fakeCheck(readerCheck([])).check, model: { prop: 'sa22c' } });
    expect(result.current).toMatchObject({ displayNeed: null, displayPending: false, displayOn: false, cardReady: true });
    expect(f.api.sd.displayOnCard).not.toHaveBeenCalled();
  });

  it('are put on with the rest, and the card is then ready until the pick changes', async () => {
    f.state.visualizers = []; f.state.display = { mark: null, ours: false, fonts: [{ font: 'Graflex', moments: ['on', 'boot'] }] };
    const s = setup({ fonts: ['Graflex'], check: fakeCheck(readerCheck(['Graflex'])).check, model: display({ on: 'hwv_hum' }) });
    expect(s.result.current).toMatchObject({ displayPending: true, displayNeed: null, cardReady: false });
    await waitFor(() => expect(s.result.current).toMatchObject({ displayNeed: 'put', copyWork: true, cardReady: false }));
    expect(f.api.sd.displayOnCard).toHaveBeenCalledWith('E:\\', ['Graflex']);
    // The font's own start-up picture is for a moment with no pick, so it takes nobody's place.
    expect(s.result.current.fontPictures).toEqual([{ font: 'Graflex', moments: ['on'] }]);
    await act(async () => { await s.result.current.prepare(); });
    expect(f.writes).toEqual(['writeDisplay E:\\ on']);
    expect(f.api.sd.writeDisplay).toHaveBeenCalledWith('E:\\', expect.objectContaining({ fps: 15 }), 'VOL-1');
    expect(s.result.current.prepNote?.text).toContain('copied the display’s pictures into the card’s common folder');
    // Checked again, as prepare asks: the card now has them.
    s.rerender({ ...s.props, check: fakeCheck(readerCheck(['Graflex'])).check });
    await waitFor(() => expect(s.result.current).toMatchObject({ displayNeed: null, displayOn: true, cardReady: true }));
    s.rerender({ ...s.props, model: model(display({ on: 'hwv_levels' })) });
    await waitFor(() => expect(s.result.current.displayNeed).toBe('change'));
    s.rerender({ ...s.props, model: model(display(undefined)) });
    await waitFor(() => expect(s.result.current.displayNeed).toBe('remove'));
    await act(async () => { await s.result.current.prepare(); });
    expect(f.writes[1]).toBe('writeDisplay E:\\ none');
  });

  it('for a single preset go in its folder, and a font’s own that one replaces is not warned about', async () => {
    f.state.visualizers = []; f.state.display = { mark: null, ours: false, fonts: [{ font: 'Graflex', moments: ['font'] }] };
    const on = (name: string, picture?: string) => ({ name, font: `common/hw-${name.toLowerCase()};Graflex;common`, track: '', ...(picture ? { picture } : {}) });
    const s = setup({ fonts: ['Graflex'], check: fakeCheck(readerCheck(['Graflex'])).check, model: { ...display({ font: 'hwv_namelock' }), presets: [on('Luke', 'hwv_jump'), on('Ben')] } });
    await waitFor(() => expect(s.result.current.displayNeed).toBe('put'));
    // Ben still shows the font's.
    expect(s.result.current.fontPictures).toEqual([{ font: 'Graflex', moments: ['font'] }]);
    await act(async () => { await s.result.current.prepare(); });
    expect(f.writes).toEqual(['writeDisplay E:\\ hw-luke:font hw-ben:font']);
    const read = fakeCheck(readerCheck(['Graflex'])).check;
    s.rerender({ ...s.props, check: read, model: model({ ...display({ font: 'hwv_namelock' }), presets: [on('Luke', 'hwv_jump'), on('Ben', 'hwv_jump')] }) });
    await waitFor(() => expect(s.result.current).toMatchObject({ displayNeed: 'change', fontPictures: [] }));
    // All taken off: the pictures go, and the folders the fonts name stay.
    s.rerender({ ...s.props, check: read, model: model({ ...display(undefined), presets: [on('Luke'), on('Ben')] }) });
    await waitFor(() => expect(s.result.current.displayNeed).toBe('remove'));
    await act(async () => { await s.result.current.prepare(); });
    expect(f.writes[1]).toBe('writeDisplay E:\\ hw-luke: hw-ben:');
    expect(s.result.current.prepNote?.text).toContain('took the display’s pictures off');
  });

  it('are made again when a font copied with them may bring its own', async () => {
    const saber = saberRecord(), on = { name: 'Luke', font: 'common/hw-luke;Graflex;common', track: '' };
    f.state.library = [libFont('Graflex', 1000)];
    const first = setup({ saber, check: fakeCheck(readerCheck(['Graflex'])).check, fonts: ['Graflex'], model: { ...display({ font: 'hwv_namelock' }), presets: [on] } });
    await waitFor(() => expect(first.result.current.displayNeed).toBe('put'));
    await act(async () => { await first.result.current.prepare(); });
    first.unmount();
    const later = setup({ saber, check: fakeCheck(readerCheck([])).check, fonts: ['Graflex'], model: { ...display({ font: 'hwv_namelock' }), presets: [on] } });
    await waitFor(() => expect(later.result.current).toMatchObject({ displayNeed: null, displayPending: false }));
    await waitFor(() => expect(later.result.current.fontsToCopy).toHaveLength(1));
    await act(async () => { await later.result.current.prepare(); });
    expect(f.writes.slice(1)).toEqual(['copyToCard Graflex', 'writeDisplay E:\\ hw-luke:font']);
  });

  it('go by what was last put on while the card is in the saber', async () => {
    const saber = saberRecord();
    const on = setup({ saber, check: fakeCheck(readerCheck([])).check, model: display({ on: 'hwv_hum' }) });
    await waitFor(() => expect(on.result.current.displayNeed).toBe('put'));
    await act(async () => { await on.result.current.prepare(); });
    on.unmount();
    const inSaber = setup({ saber, check: fakeCheck({ source: 'saber', fonts: [] }).check, model: display({ on: 'hwv_hum' }) });
    expect(inSaber.result.current).toMatchObject({ displayNeed: null, displayOn: true });
    inSaber.rerender({ ...inSaber.props, model: model(display({ on: 'hwv_hum' }, { fps: 20 })) });
    expect(inSaber.result.current.displayNeed).toBe('change');
  });

  it('that cannot be read from the card go by the last put on too', async () => {
    f.api.sd.displayOnCard.mockRejectedValueOnce(remoteError('sd:displayOnCard', 'EIO'));
    const { result } = setup({ check: fakeCheck(readerCheck([])).check, model: display({ on: 'hwv_hum' }) });
    await waitFor(() => expect(result.current.displayNeed).toBe('put'));
  });
});

describe('presets removed on a trip this session', () => {
  it('are remembered per saber and staged list, so a later page does not ask to remove them again', async () => {
    const at = new Date().toISOString() + uid('');
    const saber = saberRecord();
    const first = setup({ saber, check: fakeCheck(readerCheck([])).check, model: { prop: 'sa22c', presetsFrom: { name: 'Bank', at } } });
    expect(first.result.current.clearPresets).toBe(true);
    await act(async () => { await first.result.current.prepare(); });
    first.unmount();

    expect(presetsClearedOnTrip(saber.id, at)).toBe(true);
    expect(presetsClearedOnTrip(saberRecord().id, at)).toBe(false);
    const later = setup({ saber, check: fakeCheck(readerCheck([])).check, model: { prop: 'sa22c', presetsFrom: { name: 'Bank', at } } });
    expect(later.result.current.clearPresets).toBe(false);
    // A newer staged list is a new list: its presets file is still to be removed.
    const newer = setup({ saber, check: fakeCheck(readerCheck([])).check, model: { prop: 'sa22c', presetsFrom: { name: 'Bank', at: `${at}-later` } } });
    expect(newer.result.current.clearPresets).toBe(true);
  });
});
