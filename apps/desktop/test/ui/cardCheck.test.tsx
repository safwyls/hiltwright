// @vitest-environment jsdom
// useCardCheck: what a saber's own SD card holds, wherever the card is: in a card reader on this computer, in the
// saber (asked over serial), or out of both. Also the drive watch that checks again when a card goes in or out, and
// linking a reader card to its saber.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { parseList, voicePackFromSerial, wiringFromConfig } from '@hiltwright/core';
import { useCardCheck } from '../../src/renderer/src/useCardCheck';
import type { Board } from '../../src/renderer/src/board';
import type { SaberRecord } from '../../src/shared/api';
import { CAT, DIR, GOOD_VOICE, boardInfo, card, deferred, fakeApi, fakeBoard, installApi, preset, remoteError, saberRecord, sent, type FakeApi } from './cardTestFakes';

let f: FakeApi;
let hidden = false;

beforeEach(async () => {
  hidden = false;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  localStorage.clear();
  f = fakeApi();
  await installApi(f);
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

const FONT_LINES = ['Graflex', 'Rey_Training', ''];
const VOICE_CAT = ['voice_pack_version=2'];
const VOICE_DIR = ['mnum 0', 'Done listing files.'];
const answers = (over: Record<string, string[]> = {}) => ({ list_fonts: FONT_LINES, [CAT]: VOICE_CAT, [DIR]: VOICE_DIR, ...over });

/** A saber plugged in and connected, as itself. */
function plugged(saber: SaberRecord, over: Parameters<typeof fakeBoard>[0] = {}) {
  return fakeBoard({ status: 'connected', saber, info: boardInfo(), answers: answers(), ...over });
}

const render = (board: Board, saber: SaberRecord | null) =>
  renderHook(({ b, s }) => useCardCheck(b, s), { initialProps: { b: board, s: saber } });

/** Let pending promises run (real timers). */
const pause = (ms = 30) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

const countOf = (send: ReturnType<typeof vi.fn>, cmd: string) => sent(send).filter((c) => c === cmd).length;

describe('with no saber', () => {
  it('asks nothing and knows nothing about a card', async () => {
    const b = fakeBoard({ status: 'connected', saber: saberRecord(), info: boardInfo(), answers: answers() });
    const { result } = render(b.board, null);
    await pause();
    expect(b.send).not.toHaveBeenCalled();
    expect(f.api.sd.look).not.toHaveBeenCalled();
    expect(result.current.cardCheck).toBeNull();
    expect(result.current.voice).toBeNull();
  });
});

describe('a saber plugged in', () => {
  it('asks the saber for its fonts and its voice pack, and says what it answered', async () => {
    const saber = saberRecord();
    const b = plugged(saber);
    const { result } = render(b.board, saber);
    await waitFor(() => expect(result.current.cardCheck).toEqual({ source: 'saber', fonts: ['Graflex', 'Rey_Training'] }));
    expect(result.current.cardCheck).toEqual({ source: 'saber', fonts: parseList(FONT_LINES) });
    expect(sent(b.send)).toEqual(expect.arrayContaining(['list_fonts', CAT, DIR]));
    expect(result.current.voice).toEqual(voicePackFromSerial(VOICE_CAT, VOICE_DIR));
    await waitFor(() => expect(result.current.cardChecking).toBe(false));
  });

  it('asks only once per connection: another page on the same connection does not ask again', async () => {
    const saber = saberRecord();
    const b = plugged(saber);
    const first = render(b.board, saber);
    await waitFor(() => expect(first.result.current.cardCheck?.source).toBe('saber'));
    await waitFor(() => expect(first.result.current.cardChecking).toBe(false));
    expect(countOf(b.send, 'list_fonts')).toBe(1);
    first.unmount();

    const second = render(b.board, saber);
    expect(second.result.current.cardCheck).toEqual({ source: 'saber', fonts: ['Graflex', 'Rey_Training'] });
    await pause(50);
    await waitFor(() => expect(second.result.current.cardChecking).toBe(false));
    expect(countOf(b.send, 'list_fonts')).toBe(1);
    expect(countOf(b.send, CAT)).toBe(1);
    expect(countOf(b.send, DIR)).toBe(1);
    expect(second.result.current.voice).toEqual(voicePackFromSerial(VOICE_CAT, VOICE_DIR));
  });

  it('asks again on a new connection to the same saber', async () => {
    const saber = saberRecord();
    const b = plugged(saber);
    const { result, rerender } = render(b.board, saber);
    await waitFor(() => expect(result.current.cardCheck?.source).toBe('saber'));
    expect(countOf(b.send, 'list_fonts')).toBe(1);
    // Unplugged and plugged back in: the board goes idle, then connects with a new info object for the new connection.
    rerender({ b: fakeBoard({ status: 'idle', saber: null, info: null, library: [saber] }).board, s: saber });
    await pause(50);
    const again = fakeBoard({ status: 'connected', saber, info: boardInfo(), answers: answers({ list_fonts: ['Graflex', 'Vader'] }) });
    rerender({ b: again.board, s: saber });
    await waitFor(() => expect(result.current.cardCheck).toEqual({ source: 'saber', fonts: ['Graflex', 'Vader'] }));
    expect(countOf(again.send, 'list_fonts')).toBe(1);
  });

  it('asks the saber afresh on again()', async () => {
    const saber = saberRecord();
    let fonts = FONT_LINES;
    const b = plugged(saber, { send: async (cmd) => ({ lines: cmd === 'list_fonts' ? fonts : (answers() as Record<string, string[]>)[cmd] ?? [] }) });
    const { result } = render(b.board, saber);
    await waitFor(() => expect(result.current.cardCheck?.source).toBe('saber'));
    await waitFor(() => expect(result.current.cardChecking).toBe(false));
    fonts = ['Graflex', 'Rey_Training', 'Vader'];
    act(() => result.current.again());
    await waitFor(() => expect(result.current.cardCheck).toEqual({ source: 'saber', fonts: ['Graflex', 'Rey_Training', 'Vader'] }));
    expect(countOf(b.send, 'list_fonts')).toBe(2);
  });

  it('says the firmware does not answer the card commands when cat and dir come back "Whut?"', async () => {
    const saber = saberRecord();
    const b = plugged(saber, { answers: answers({ [CAT]: ['Whut? :cat'], [DIR]: ['Whut? :dir'] }) });
    const { result } = render(b.board, saber);
    await waitFor(() => expect(result.current.voiceWhy).toBe('this firmware does not answer the card commands (cat and dir)'));
    expect(result.current.voice).toBeNull();
  });

  it('says the card is out when the saber reports it cannot read its card', async () => {
    const saber = saberRecord();
    const fail = ['Failed to mount SD card.'];
    const b = plugged(saber, { answers: { list_fonts: fail, [CAT]: fail, [DIR]: fail } });
    const { result } = render(b.board, saber);
    await waitFor(() => expect(result.current.cardCheck).toEqual({ source: 'out' }));
    expect(result.current.voice).toBeNull();
  });

  it('says the card is out when the saber said so while it was being read (sdMissing)', async () => {
    const saber = saberRecord();
    const b = plugged(saber, { info: boardInfo({ sdMissing: true }) });
    const { result } = render(b.board, saber);
    await waitFor(() => expect(result.current.cardCheck).toEqual({ source: 'out' }));
    expect(result.current.voice).toBeNull();
  });

  it('knows nothing about the card when the saber does not answer, rather than calling it empty', async () => {
    const saber = saberRecord();
    const b = plugged(saber, { send: async () => { throw new Error('timed out'); } });
    const { result } = render(b.board, saber);
    await waitFor(() => expect(result.current.voiceWhy).toBe('the saber is not answering'));
    await waitFor(() => expect(result.current.cardChecking).toBe(false));
    expect(result.current.cardCheck).toBeNull();
    expect(result.current.voice).toBeNull();
  });

  it('does not ask a different saber that happens to be plugged in', async () => {
    const saber = saberRecord();
    const other = saberRecord({ name: 'Other' });
    const b = fakeBoard({ status: 'connected', saber: other, info: boardInfo(), library: [saber, other], answers: answers() });
    const { result } = render(b.board, saber);
    await waitFor(() => expect(f.api.sd.look).toHaveBeenCalled());
    await pause(50);
    expect(b.send).not.toHaveBeenCalled();
    expect(result.current.cardCheck?.source).not.toBe('saber');
  });

  it('does not ask a saber that is not connected', async () => {
    const saber = saberRecord();
    const b = fakeBoard({ status: 'idle', saber: null, info: null, library: [saber], answers: answers() });
    const { result } = render(b.board, saber);
    await waitFor(() => expect(f.api.sd.look).toHaveBeenCalled());
    await pause(50);
    expect(b.send).not.toHaveBeenCalled();
    expect(result.current.cardCheck?.source).not.toBe('saber');
  });
});

describe('a card shared with this computer', () => {
  it('reads the shared card as a drive and never asks the saber', async () => {
    const saber = saberRecord();
    const shared = card({ root: 'G:\\', saberSerial: saber.identity.usbSerial, volumeSerial: null, volumeId: 'AB12CD34' });
    f.state.cards = [shared];
    f.state.contents['G:\\'] = { fonts: ['Graflex'], voice: GOOD_VOICE };
    const b = plugged(saber, { card: { shared: true, root: 'G:\\' } });
    const { result } = render(b.board, saber);
    await waitFor(() => expect(result.current.cardCheck).toEqual({ source: 'reader', root: 'G:\\', by: 'shared', card: shared, fonts: ['Graflex'] }));
    await pause(50);
    expect(b.send).not.toHaveBeenCalled();
  });
});

describe("the saber's card in a card reader", () => {
  it('reads the card that is known to be its own, and its voice pack', async () => {
    const saber = saberRecord({ cards: [{ serial: '5A1C3F0E', label: 'NIHILUS', at: '2026-11-01' }] });
    const mine = card();
    const stranger = card({ root: 'F:\\', volumeSerial: '0BADF00D', volumeId: '0BADF00D', label: 'OTHER' });
    f.state.cards = [stranger, mine];
    f.state.contents['E:\\'] = { fonts: ['Graflex', 'Kylo'], voice: GOOD_VOICE };
    f.state.contents['F:\\'] = { fonts: ['Wrong'], voice: GOOD_VOICE };
    const b = fakeBoard({ library: [saber] });
    const { result } = render(b.board, saber);
    await waitFor(() => expect(result.current.cardCheck).toEqual({ source: 'reader', root: 'E:\\', by: 'linked', card: mine, fonts: ['Graflex', 'Kylo'] }));
    expect(result.current.voice).toEqual(GOOD_VOICE);
    expect(b.send).not.toHaveBeenCalled();
  });

  it('does not take a card that belongs to no known saber for this saber', async () => {
    const saber = saberRecord();
    f.state.cards = [card({ volumeSerial: '0BADF00D', volumeId: '0BADF00D' })];
    f.state.contents['E:\\'] = { fonts: ['Wrong'], voice: GOOD_VOICE };
    const b = fakeBoard({ library: [saber] });
    const { result } = render(b.board, saber);
    await waitFor(() => expect(f.api.sd.look).toHaveBeenCalled());
    await pause(50);
    await waitFor(() => expect(result.current.cardChecking).toBe(false));
    expect(result.current.cardCheck?.source).not.toBe('reader');
  });

  describe('a card known only by its presets', () => {
    const presetCard = (saber: SaberRecord) => card({ volumeSerial: null, volumeId: 'VOL-P', presets: saber.presets.map((p) => ({ font: p.font, name: p.name })) });

    it("gives way to the saber's own answer when the saber is plugged in and lists fonts", async () => {
      const saber = saberRecord({ presets: [preset('Graflex;common', 'Graflex')] });
      f.state.cards = [presetCard(saber)];
      f.state.contents['E:\\'] = { fonts: ['Old'], voice: GOOD_VOICE };
      const b = plugged(saber);
      const { result } = render(b.board, saber);
      await waitFor(() => expect(result.current.cardCheck).toEqual({ source: 'saber', fonts: ['Graflex', 'Rey_Training'] }));
      await waitFor(() => expect(result.current.cardChecking).toBe(false));
      expect(result.current.cardCheck?.source).toBe('saber');
    });

    it('is used when the saber is not plugged in', async () => {
      const saber = saberRecord({ presets: [preset('Graflex;common', 'Graflex')] });
      const c = presetCard(saber);
      f.state.cards = [c];
      f.state.contents['E:\\'] = { fonts: ['Graflex'], voice: GOOD_VOICE };
      const b = fakeBoard({ library: [saber] });
      const { result } = render(b.board, saber);
      await waitFor(() => expect(result.current.cardCheck).toEqual({ source: 'reader', root: 'E:\\', by: 'presets', card: c, fonts: ['Graflex'] }));
    });

    it('is used when the saber said its card is out', async () => {
      const saber = saberRecord({ presets: [preset('Graflex;common', 'Graflex')] });
      f.state.cards = [presetCard(saber)];
      f.state.contents['E:\\'] = { fonts: ['Graflex'], voice: GOOD_VOICE };
      const b = plugged(saber, { info: boardInfo({ sdMissing: true }) });
      const { result } = render(b.board, saber);
      await waitFor(() => expect(result.current.cardCheck?.source).toBe('reader'));
      await waitFor(() => expect(result.current.cardChecking).toBe(false));
      expect(result.current.cardCheck).toMatchObject({ source: 'reader', by: 'presets', fonts: ['Graflex'] });
    });

    it('is used when the saber listed no fonts', async () => {
      const saber = saberRecord({ presets: [preset('Graflex;common', 'Graflex')] });
      f.state.cards = [presetCard(saber)];
      f.state.contents['E:\\'] = { fonts: ['Graflex'], voice: GOOD_VOICE };
      const b = plugged(saber, { answers: answers({ list_fonts: [] }) });
      const { result } = render(b.board, saber);
      await waitFor(() => expect(result.current.cardCheck?.source).toBe('reader'));
      await waitFor(() => expect(result.current.cardChecking).toBe(false));
      expect(result.current.cardCheck).toMatchObject({ source: 'reader', by: 'presets', fonts: ['Graflex'] });
    });
  });

  it('reads the wiring from the first config file on the card that has one', async () => {
    const saber = saberRecord({ cards: [{ serial: '5A1C3F0E', label: 'NIHILUS', at: '2026-11-01' }] });
    f.state.cards = [card()];
    f.state.contents['E:\\'] = { fonts: ['Graflex'], voice: GOOD_VOICE };
    f.state.configFiles['E:\\'] = [{ name: 'notes.h', text: '// nothing to read here\n' }, { name: 'SF_nihilus.h', text: CONFIG }, { name: 'stock.h', text: STOCK }];
    const b = fakeBoard({ library: [saber] });
    const { result } = render(b.board, saber);
    await waitFor(() => expect(result.current.cardConfig).not.toBeNull());
    expect(result.current.cardConfig).toEqual({ name: 'SF_nihilus.h', wiring: wiringFromConfig(CONFIG) });
    expect(f.api.sd.configFiles).toHaveBeenCalledWith('E:\\');
  });

  it("falls back to the saber's answer when the reader card cannot be read", async () => {
    const saber = saberRecord({ cards: [{ serial: '5A1C3F0E', label: 'NIHILUS', at: '2026-11-01' }] });
    f.state.cards = [card()];
    f.state.readError = new Error('the drive went away');
    const b = plugged(saber);
    const { result } = render(b.board, saber);
    await waitFor(() => expect(result.current.cardCheck).toEqual({ source: 'saber', fonts: ['Graflex', 'Rey_Training'] }));
    await waitFor(() => expect(result.current.cardChecking).toBe(false));
    expect(result.current.cardCheck?.source).toBe('saber');
  });

  it('knows nothing when the reader card cannot be read and the saber is not plugged in', async () => {
    const saber = saberRecord({ cards: [{ serial: '5A1C3F0E', label: 'NIHILUS', at: '2026-11-01' }] });
    f.state.cards = [card()];
    f.state.readError = new Error('the drive went away');
    const b = fakeBoard({ library: [saber] });
    const { result } = render(b.board, saber);
    await waitFor(() => expect(f.api.sd.listFonts).toHaveBeenCalled());
    await waitFor(() => expect(result.current.cardChecking).toBe(false));
    expect(result.current.cardCheck).toBeNull();
  });
});

describe('checking', () => {
  it('says it is checking a saber not checked before, and stops when the check ends', async () => {
    const saber = saberRecord({ cards: [{ serial: '5A1C3F0E', label: 'NIHILUS', at: '2026-11-01' }] });
    f.state.contents['E:\\'] = { fonts: ['Graflex'], voice: GOOD_VOICE };
    const gate = deferred<void>();
    f.api.sd.look.mockImplementationOnce(async () => { await gate.promise; return { answered: true, cards: [card()], ms: 5 }; });
    const b = fakeBoard({ library: [saber] });
    const { result } = render(b.board, saber);
    await waitFor(() => expect(result.current.cardChecking).toBe(true));
    expect(result.current.cardCheck).toBeNull();
    await act(async () => { gate.resolve(); });
    await waitFor(() => expect(result.current.cardChecking).toBe(false));
    expect(result.current.cardCheck?.source).toBe('reader');
  });

  it('shows the last result at once for a saber checked before, even on another page, and checks again quietly', async () => {
    const saber = saberRecord({ cards: [{ serial: '5A1C3F0E', label: 'NIHILUS', at: '2026-11-01' }] });
    f.state.cards = [card()];
    f.state.contents['E:\\'] = { fonts: ['Graflex'], voice: GOOD_VOICE };
    const b = fakeBoard({ library: [saber] });
    const first = render(b.board, saber);
    await waitFor(() => expect(first.result.current.cardCheck?.source).toBe('reader'));
    await waitFor(() => expect(first.result.current.cardChecking).toBe(false));
    const seen = first.result.current.cardCheck;
    first.unmount();

    const looks = f.api.sd.look.mock.calls.length;
    const gate = deferred<void>();
    f.api.sd.look.mockImplementationOnce(async () => { await gate.promise; return { answered: true, cards: [card()], ms: 5 }; });
    const second = render(b.board, saber);
    expect(second.result.current.cardCheck).toEqual(seen);
    expect(second.result.current.cardChecking).toBe(false);
    await waitFor(() => expect(f.api.sd.look.mock.calls.length).toBeGreaterThan(looks));
    expect(second.result.current.cardChecking).toBe(false);
    expect(second.result.current.cardCheck).toEqual(seen);
    await act(async () => { gate.resolve(); });
    await pause();
    expect(second.result.current.cardChecking).toBe(false);
  });

  it('says it is checking again after again()', async () => {
    const saber = saberRecord({ cards: [{ serial: '5A1C3F0E', label: 'NIHILUS', at: '2026-11-01' }] });
    f.state.cards = [card()];
    f.state.contents['E:\\'] = { fonts: ['Graflex'], voice: GOOD_VOICE };
    const b = fakeBoard({ library: [saber] });
    const { result } = render(b.board, saber);
    await waitFor(() => expect(result.current.cardCheck?.source).toBe('reader'));
    await waitFor(() => expect(result.current.cardChecking).toBe(false));
    const gate = deferred<void>();
    f.api.sd.look.mockImplementationOnce(async () => { await gate.promise; return { answered: true, cards: [card()], ms: 5 }; });
    act(() => result.current.again());
    await waitFor(() => expect(result.current.cardChecking).toBe(true));
    await act(async () => { gate.resolve(); });
    await waitFor(() => expect(result.current.cardChecking).toBe(false));
  });
});

describe('the drive watch', () => {
  /** Run the fake clock forward, letting promises settle along the way. */
  const tick = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
  const settle = async () => { for (let i = 0; i < 10; i++) await tick(0); };

  it('checks again when a card is put in, and counts the change', async () => {
    vi.useFakeTimers();
    const saber = saberRecord({ cards: [{ serial: '5A1C3F0E', label: 'NIHILUS', at: '2026-11-01' }] });
    f.state.contents['E:\\'] = { fonts: ['Graflex'], voice: GOOD_VOICE };
    const b = fakeBoard({ library: [saber] });
    const { result } = render(b.board, saber);
    await settle();
    await tick(2500); await settle();
    await tick(2500); await settle();
    expect(f.api.sd.mounted).toHaveBeenCalled();
    expect(result.current.drives).toBe(0);
    expect(result.current.cardCheck?.source).not.toBe('reader');
    const looks = f.api.sd.look.mock.calls.length;

    f.state.mounted = [...f.state.mounted, { root: 'E:\\', volumeId: '5A1C3F0E' }];
    f.state.cards = [card()];
    await tick(2500); await settle();
    expect(result.current.drives).toBe(1);
    expect(f.api.sd.look.mock.calls.length).toBeGreaterThan(looks);
    expect(result.current.cardCheck).toMatchObject({ source: 'reader', root: 'E:\\', fonts: ['Graflex'] });

    // Nothing changes: no further count.
    await tick(2500); await settle();
    expect(result.current.drives).toBe(1);
  });

  it('counts a card swapped for another at the same drive letter as a change', async () => {
    vi.useFakeTimers();
    const saber = saberRecord();
    f.state.mounted = [{ root: 'E:\\', volumeId: '11111111' }];
    const b = fakeBoard({ library: [saber] });
    const { result } = render(b.board, saber);
    await settle();
    await tick(2500); await settle();
    await tick(2500); await settle();
    expect(result.current.drives).toBe(0);
    f.state.mounted = [{ root: 'E:\\', volumeId: '22222222' }];
    await tick(2500); await settle();
    expect(result.current.drives).toBe(1);
  });

  it('does not count the drives found at the first poll as a change', async () => {
    vi.useFakeTimers();
    const saber = saberRecord();
    f.state.mounted = [{ root: 'C:\\', volumeId: 'SYSTEM01' }, { root: 'E:\\', volumeId: '11111111' }, { root: 'F:\\', volumeId: '33333333' }];
    const b = fakeBoard({ library: [saber] });
    const { result } = render(b.board, saber);
    await settle();
    await tick(2500); await settle();
    expect(f.api.sd.mounted).toHaveBeenCalled();
    expect(result.current.drives).toBe(0);
  });

  it('does not poll while the window is hidden', async () => {
    vi.useFakeTimers();
    hidden = true;
    const saber = saberRecord();
    const b = fakeBoard({ library: [saber] });
    const { result } = render(b.board, saber);
    await settle();
    const polls = f.api.sd.mounted.mock.calls.length;
    f.state.mounted = [...f.state.mounted, { root: 'E:\\', volumeId: '5A1C3F0E' }];
    await tick(10_000); await settle();
    expect(f.api.sd.mounted.mock.calls.length).toBe(polls);
    expect(result.current.drives).toBe(0);
  });
});

describe('linking a reader card to its saber', () => {
  const presetSaber = () => saberRecord({ presets: [preset('Graflex;common', 'Graflex')] });

  it("remembers the card's volume serial with the saber, then checks again", async () => {
    const saber = presetSaber();
    f.state.cards = [card({ volumeSerial: 'ABCD1234', volumeId: 'ABCD1234', label: 'NIHILUS', presets: [{ font: 'Graflex;common', name: 'Graflex' }] })];
    f.state.contents['E:\\'] = { fonts: ['Graflex'], voice: GOOD_VOICE };
    const b = fakeBoard({ library: [saber] });
    const { result } = render(b.board, saber);
    await waitFor(() => expect(result.current.cardCheck).toMatchObject({ source: 'reader', by: 'presets' }));
    await waitFor(() => expect(result.current.cardChecking).toBe(false));
    const looks = f.api.sd.look.mock.calls.length;
    await act(async () => { await result.current.linkReaderCard(); });
    expect(f.api.library.linkCard).toHaveBeenCalledWith(saber.id, { serial: 'ABCD1234', label: 'NIHILUS' });
    expect(b.refreshLibrary).toHaveBeenCalled();
    await waitFor(() => expect(f.api.sd.look.mock.calls.length).toBeGreaterThan(looks));
    expect(result.current.linkNote).toBeNull();
  });

  it('says why the card could not be remembered, without Electron\'s wrapping', async () => {
    const saber = presetSaber();
    f.state.cards = [card({ volumeSerial: 'ABCD1234', volumeId: 'ABCD1234', presets: [{ font: 'Graflex;common', name: 'Graflex' }] })];
    f.state.contents['E:\\'] = { fonts: ['Graflex'], voice: GOOD_VOICE };
    f.api.library.linkCard.mockRejectedValueOnce(remoteError('library:linkCard', 'the saber list could not be saved'));
    const b = fakeBoard({ library: [saber] });
    const { result } = render(b.board, saber);
    await waitFor(() => expect(result.current.cardCheck?.source).toBe('reader'));
    await act(async () => { await result.current.linkReaderCard(); });
    await waitFor(() => expect(result.current.linkNote).toBe('Could not remember the card: the saber list could not be saved'));
  });

  it('does nothing for a reader card without a volume serial', async () => {
    const saber = presetSaber();
    f.state.cards = [card({ volumeSerial: null, volumeId: null, presets: [{ font: 'Graflex;common', name: 'Graflex' }] })];
    f.state.contents['E:\\'] = { fonts: ['Graflex'], voice: GOOD_VOICE };
    const b = fakeBoard({ library: [saber] });
    const { result } = render(b.board, saber);
    await waitFor(() => expect(result.current.cardCheck?.source).toBe('reader'));
    await act(async () => { await result.current.linkReaderCard(); });
    expect(f.api.library.linkCard).not.toHaveBeenCalled();
    expect(b.refreshLibrary).not.toHaveBeenCalled();
  });

  it('does nothing when the card was read through the saber, not a reader', async () => {
    const saber = presetSaber();
    const b = plugged(saber);
    const { result } = render(b.board, saber);
    await waitFor(() => expect(result.current.cardCheck?.source).toBe('saber'));
    await act(async () => { await result.current.linkReaderCard(); });
    expect(f.api.library.linkCard).not.toHaveBeenCalled();
  });
});

// An installer's config, as found on a saber's card (from core's configWiring tests).
const CONFIG = `#ifdef CONFIG_TOP
#include "proffieboard_v2_config.h"
#define NUM_BLADES 1
#define NUM_BUTTONS 1
#define ENABLE_WS2811
#endif

#ifdef CONFIG_PROP
#include "../props/saber_fett263_buttons.h"
#endif

#ifdef CONFIG_PRESETS
Preset presets[] = {
    { "Loth_Hero;common", "tracks/Loth_Hero.wav", StylePtr<Blue>() },
};
BladeConfig blades[] = {
    {
        0,
        WS281XBladePtr<144, bladePin, Color8::GRB, PowerPINS<bladePowerPin2, bladePowerPin3>>(),
        CONFIGARRAY(presets)
    },
};
#endif
`;
const STOCK = `#ifdef CONFIG_TOP
#include "proffieboard_config.h"
#define NUM_BLADES 1
#define NUM_BUTTONS 2
#endif
#ifdef CONFIG_PRESETS
Preset presets[] = { { "TeensySF", "tracks/venus.wav", StyleNormalPtr<CYAN, WHITE, 300, 800>(), "cyan"} };
BladeConfig blades[] = {
 { 0, WS2811BladePtr<97, WS2811_800kHz>(), CONFIGARRAY(presets) },
};
#endif
`;
