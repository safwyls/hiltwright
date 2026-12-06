// @vitest-environment jsdom
// The card check and the card trip together, as Install › Card uses them: useCardTrip fed by useCardCheck, against a
// fake card reader. A card lacking a chosen font is prepared and read again; a card taken out leaves nothing to do.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { SaberConfigModel } from '@hiltwright/core';
import { useCardCheck } from '../../src/renderer/src/useCardCheck';
import { useCardTrip } from '../../src/renderer/src/cardTrip';
import type { Board, BoardInfo } from '../../src/renderer/src/board';
import type { SaberRecord } from '../../src/shared/api';
import { GOOD_VOICE, card, fakeApi, fakeBoard, fontPack, installApi, libFont, model, saberRecord, type FakeApi } from './cardTestFakes';

let f: FakeApi;
let hidden = false;

beforeEach(async () => {
  hidden = false;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  localStorage.clear();
  f = fakeApi({ library: [libFont('Graflex', 40_000_000)], packs: [fontPack('pack-kylo', 'Kylo')] });
  await installApi(f);
});
afterEach(() => { cleanup(); });

interface Props { board: Board; saber: SaberRecord | null; model: SaberConfigModel | null; info: BoardInfo | null }

function renderCardPage(p: Props) {
  return renderHook(({ board, saber, model: m, info }: Props) => {
    const check = useCardCheck(board, saber);
    const trip = useCardTrip({ board, saber, model: m, info, check });
    return { check, trip };
  }, { initialProps: p });
}

/** A saber whose card (volume 5A1C3F0E) is in the reader at E:\, holding only Rey_Training. */
function readerSetup() {
  const saber = saberRecord({ cards: [{ serial: '5A1C3F0E', label: 'NIHILUS', at: '2026-11-01' }] });
  f.state.cards = [card({ root: 'E:\\', volumeSerial: '5A1C3F0E', volumeId: '5A1C3F0E' })];
  f.state.contents['E:\\'] = { fonts: ['Rey_Training'], voice: GOOD_VOICE };
  const b = fakeBoard({ library: [saber] });
  const props: Props = { board: b.board, saber, model: model({ prop: 'sa22c', fonts: ['Rey_Training', 'Graflex'] }), info: null };
  return { saber, b, props };
}

describe('Install › Card with the card in a reader', () => {
  it('copies a chosen font the card lacks, reads the card again, and is then ready', async () => {
    const { props } = readerSetup();
    const { result } = renderCardPage(props);

    await waitFor(() => expect(result.current.check.cardCheck?.source).toBe('reader'));
    await waitFor(() => expect(result.current.trip.fontsToCopy).toEqual([{ folder: 'Graflex', bytes: 40_000_000, from: 'library' }]));
    expect(result.current.trip.inReader).toBe(true);
    expect(result.current.trip.route).toBe('reader');
    expect(result.current.trip.cardReady).toBe(false);
    expect(result.current.trip.notInLibrary).toEqual([]);

    const looks = f.api.sd.look.mock.calls.length;
    await act(async () => { await result.current.trip.prepare(); });
    expect(f.api.fontLibrary.copyToCard).toHaveBeenCalledWith('Graflex', 'E:\\', false, '5A1C3F0E');
    expect(result.current.trip.prepNote?.tone).toBe('green');

    // The trip asks the check to look again; the card now lists the font.
    await waitFor(() => expect(f.api.sd.look.mock.calls.length).toBeGreaterThan(looks));
    await waitFor(() => expect(result.current.check.cardCheck).toMatchObject({ source: 'reader', fonts: expect.arrayContaining(['Rey_Training', 'Graflex']) }));
    await waitFor(() => expect(result.current.trip.cardReady).toBe(true));
    expect(result.current.trip.fontsToCopy).toEqual([]);
    expect(result.current.trip.copyWork).toBe(false);
    expect(result.current.trip.cardWork).toBe(false);
  });

  it('copies a font from a font pack when the library has none', async () => {
    const { props } = readerSetup();
    const { result } = renderCardPage({ ...props, model: model({ prop: 'sa22c', fonts: ['Kylo'] }) });
    await waitFor(() => expect(result.current.trip.fontsToCopy).toEqual([{ folder: 'Kylo', bytes: 0, from: 'pack', packId: 'pack-kylo' }]));
    await act(async () => { await result.current.trip.prepare(); });
    expect(f.api.packs.copyFontToCard).toHaveBeenCalledWith('pack-kylo', 'E:\\', { replace: false, volumeId: '5A1C3F0E' });
    await waitFor(() => expect(result.current.trip.cardReady).toBe(true));
  });

  it('leaves nothing to prepare once the card is taken out of the reader', async () => {
    const { props } = readerSetup();
    const { result } = renderCardPage(props);
    await waitFor(() => expect(result.current.trip.inReader).toBe(true));
    await waitFor(() => expect(result.current.trip.fontsToCopy).toHaveLength(1));

    f.state.cards = [];
    act(() => result.current.check.again());
    await waitFor(() => expect(result.current.trip.inReader).toBe(false));
    await waitFor(() => expect(result.current.check.cardChecking).toBe(false));

    await act(async () => { await result.current.trip.prepare(); });
    expect(f.api.fontLibrary.copyToCard).not.toHaveBeenCalled();
    expect(f.api.packs.copyFontToCard).not.toHaveBeenCalled();
    expect(f.api.sd.clearPresets).not.toHaveBeenCalled();
    expect(f.api.sd.installVoicePack).not.toHaveBeenCalled();
    expect(result.current.trip.prepNote).toBeNull();
  });
});
