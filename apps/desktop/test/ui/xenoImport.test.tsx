// @vitest-environment jsdom
// The Xenopixel import on Fonts & SD (XenoImport): choosing the old card and the fonts on it, converting them onto the
// ProffieOS card one at a time with what became of each, and adding a preset per font on the connected saber, with
// the font's colour when the preset's style takes one. Rendered in jsdom with a fake window.hiltwright (K-fakes.ts)
// and a Board as a plain object (cardTestFakes.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor as rtlWaitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { formatBuiltin, type FirmwareManifest, type PresetRecord } from '@hiltwright/core';
import type { CardInfo, FontEntry, XenoFontInfo } from '../../src/shared/api';
import { NO_XENO_FONTS } from '../../src/shared/importWords';
import { boardInfo, deferred, fakeBoard, remoteError, saberRecord } from './cardTestFakes';
import { cardInfo, installAudio, kApi, useApi, xenoFont, type KApi } from './K-fakes';

const waitFor = <T,>(cb: () => T | Promise<T>) => rtlWaitFor(cb, { interval: 5 });

let k: KApi;
let onChanged: ReturnType<typeof vi.fn>;
let work: typeof import('../../src/renderer/src/work');

beforeEach(() => { localStorage.clear(); installAudio(); });
afterEach(cleanup);

interface BoardSetup { connected?: boolean; firmware?: FirmwareManifest; current?: PresetRecord | null }

function presetBoard(o: BoardSetup = {}) {
  const connected = o.connected ?? false;
  const saber = saberRecord(o.firmware ? { firmware: o.firmware } : {});
  const b = fakeBoard({ status: connected ? 'connected' : 'idle', info: connected ? boardInfo({ currentPreset: 0, presets: o.current ? [o.current] : [] }) : null, saber: connected ? saber : null });
  const duplicatePreset = vi.fn(async () => true);
  const currentPresetNow = vi.fn(() => (o.current === undefined ? { font: 'old', track: '', styles: ['StylePtr<Blue>()'], name: 'old', variation: 0 } : o.current));
  const editPreset = vi.fn(async (_patch: Record<string, unknown>, _label: string) => true);
  Object.assign(b.plain, { duplicatePreset, currentPresetNow, editPreset });
  return { board: b.board, duplicatePreset, currentPresetNow, editPreset };
}

async function mount(o: { card?: CardInfo | null; fonts?: XenoFontInfo[] | null; board?: ReturnType<typeof presetBoard> } = {}, prep?: (k: KApi) => void) {
  k = kApi();
  const fonts = o.fonts === undefined ? [xenoFont('1'), xenoFont('2')] : o.fonts;
  k.api.importer.pickXeno.mockResolvedValue(fonts ? { root: 'X:\\', fonts } : null);
  prep?.(k);
  useApi(k);
  vi.resetModules();
  const { XenoImport } = await import('../../src/renderer/src/XenoImport');
  work = await import('../../src/renderer/src/work');
  onChanged = vi.fn();
  const board = o.board ?? presetBoard();
  render(<XenoImport card={o.card === undefined ? cardInfo() : o.card} board={board.board} onChanged={onChanged} />);
  return { user: userEvent.setup({ delay: null }), board };
}

/** Mount and choose the old card. */
async function picked(o: Parameters<typeof mount>[0] = {}, prep?: (k: KApi) => void) {
  const m = await mount(o, prep);
  await m.user.click(screen.getByRole('button', { name: 'Choose the old card' }));
  await waitFor(() => expect(k.api.importer.pickXeno).toHaveBeenCalled());
  return m;
}

const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const holding = (t: string) => (_: string, el: Element | null) => !!el && norm(el.textContent).includes(t) && ![...el.children].some((c) => norm(c.textContent).includes(t));
const box = (name: string) => screen.getByRole('checkbox', { name: `Import ${name}` }) as HTMLInputElement;
const section = () => screen.getByRole('region', { name: /Xenopixel/ });
/** The smallest part of the page that holds this font's checkbox and its status. */
const fontLine = (name: string) => box(name).closest('label, li, tr, div') as HTMLElement;
const convert = () => screen.getByRole('button', { name: /^Convert \d+ onto the card$/ }) as HTMLButtonElement;
const presetsButton = () => screen.getByRole('button', { name: 'Add a preset for each' }) as HTMLButtonElement;
/** The colour class on a message or a parent close to it. */
function tone(el: HTMLElement): string | null {
  for (let e: HTMLElement | null = el, i = 0; e && i < 4; e = e.parentElement, i++) {
    for (const t of ['red', 'green', 'amber']) if (e.classList.contains(t)) return t;
  }
  return null;
}
const entry = (root: string, folder: string): FontEntry => ({ name: folder, path: `${root}${folder}`, report: { files: 30, bytes: 1, type: 'polyphonic', effects: {}, issues: [] } });

// ---- 20. Choosing the old card ----

describe('choosing the old card', () => {
  it('explains the import and asks for the old card', async () => {
    const { user } = await mount();
    expect(norm(section().textContent)).toMatch(/Xenopixel/);
    expect(screen.queryByRole('checkbox')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Choose the old card' }));
    expect(k.api.importer.pickXeno).toHaveBeenCalledTimes(1);
  });

  it('changes nothing when the owner cancels', async () => {
    await picked({ fonts: null });
    await new Promise((r) => setTimeout(r, 10));
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByRole('button', { name: 'Choose the old card' })).toBeTruthy();
    expect(screen.queryByText(NO_XENO_FONTS)).toBeNull();
  });

  it('lists each font, checked, with its slot, folder, sounds, tracks, size and effect', async () => {
    await picked({ fonts: [xenoFont('1', { name: 'Fire Blade', folder: 'fire_blade', tracks: 2, effect: 'Flame', bytes: 1_000_000 }), xenoFont('2', { name: 'Calm', folder: 'calm', tracks: 1, bytes: 1_000_000 }), xenoFont('3', { name: 'Plain', folder: 'plain', sounds: 12, bytes: 1_000_000 })] });
    expect(box('Fire Blade').checked).toBe(true);
    expect(box('Calm').checked).toBe(true);
    expect(box('Plain').checked).toBe(true);
    expect(screen.getByText(holding('slot 1 → fire_blade · 30 sounds · 2 tracks · 1.0 MB · Flame'))).toBeTruthy();
    expect(screen.getByText(holding('slot 2 → calm · 30 sounds · 1 track · 1.0 MB'))).toBeTruthy();
    expect(norm(fontLine('Calm').textContent)).not.toContain('1 tracks');
    const plain = screen.getByText(holding('slot 3 → plain · 12 sounds · 1.0 MB'));
    expect(norm(plain.textContent)).not.toMatch(/track/);
    expect(norm(plain.textContent)).not.toMatch(/1\.0 MB ·/);
    expect(screen.getByRole('button', { name: 'Choose another card' })).toBeTruthy();
  });

  it('says when the folder holds no Xenopixel fonts', async () => {
    await picked({ fonts: [] });
    expect(await screen.findByText(holding(NO_XENO_FONTS))).toBeTruthy();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('starts over with another card, clearing what happened to the last one', async () => {
    const { user } = await picked();
    await user.click(convert());
    await waitFor(() => expect(within(fontLine('Font 1')).getByText('On the card')).toBeTruthy());
    k.api.importer.pickXeno.mockResolvedValue({ root: 'Y:\\', fonts: [xenoFont('1'), xenoFont('7', { name: 'Seven', folder: 'seven' })] });
    await user.click(screen.getByRole('button', { name: 'Choose another card' }));
    await waitFor(() => expect(box('Seven')).toBeTruthy());
    expect(screen.queryByText('On the card')).toBeNull();
    expect(box('Font 1').disabled).toBe(false);
    expect(screen.queryByText(/converted onto the card/)).toBeNull();
  });
});

// ---- 21. Converting ----

describe('converting', () => {
  it('counts the checked fonts on the button', async () => {
    const { user } = await picked({ fonts: [xenoFont('1'), xenoFont('2'), xenoFont('3')] });
    expect(convert().textContent).toContain('Convert 3 onto the card');
    await user.click(box('Font 2'));
    expect(box('Font 2').checked).toBe(false);
    expect(convert().textContent).toContain('Convert 2 onto the card');
  });

  it('cannot convert with no ProffieOS card in, and says to put it in', async () => {
    await picked({ card: null });
    expect(convert().disabled).toBe(true);
    expect(screen.getByText(holding('Put the ProffieOS card in a reader to copy onto it.'))).toBeTruthy();
  });

  it('cannot convert with nothing checked', async () => {
    const { user } = await picked();
    await user.click(box('Font 1'));
    await user.click(box('Font 2'));
    expect(convert().disabled).toBe(true);
  });

  it('converts the checked fonts one at a time, says which, and counts as a copy while it runs', async () => {
    const first = deferred<FontEntry>(); const second = deferred<FontEntry>();
    const { user } = await picked({ fonts: [xenoFont('1'), xenoFont('2'), xenoFont('3')], card: cardInfo({ root: 'E:\\', volumeId: 'ABCD1234' }) }, (k) => {
      k.api.importer.xenoFont.mockImplementationOnce(() => first.promise).mockImplementationOnce(() => second.promise);
    });
    await user.click(box('Font 2'));
    await user.click(convert());
    await waitFor(() => expect(k.api.importer.xenoFont).toHaveBeenCalledTimes(1));
    expect(k.api.importer.xenoFont).toHaveBeenCalledWith('X:\\1', 'E:\\', 'xeno_1', false, 'ABCD1234');
    expect(await screen.findByText(holding('Converting Font 1…'))).toBeTruthy();
    expect(work.workNow()).toContain('copy');
    expect(convert().disabled).toBe(true);
    first.resolve(entry('E:\\', 'xeno_1'));
    await waitFor(() => expect(k.api.importer.xenoFont).toHaveBeenCalledTimes(2));
    expect(k.api.importer.xenoFont).toHaveBeenLastCalledWith('X:\\3', 'E:\\', 'xeno_3', false, 'ABCD1234');
    expect(await screen.findByText(holding('Converting Font 3…'))).toBeTruthy();
    second.resolve(entry('E:\\', 'xeno_3'));
    await screen.findByText(holding('2 fonts converted onto the card.'));
    expect(work.workNow()).not.toContain('copy');
    expect(k.api.importer.xenoFont).toHaveBeenCalledTimes(2);
  });

  it('says what became of each font, and sums it up in red when any failed', async () => {
    const { user } = await picked({ fonts: [xenoFont('1', { name: 'Good' }), xenoFont('2', { name: 'Had' }), xenoFont('3', { name: 'Bad' })] }, (k) => {
      k.api.importer.xenoFont.mockImplementation(async (src: string, root: string, folder: string) => {
        if (src.endsWith('2')) throw remoteError('importer:xenoFont', `${folder} is already on the card.`);
        if (src.endsWith('3')) throw remoteError('importer:xenoFont', 'A sound could not be read.');
        return entry(root, folder);
      });
    });
    await user.click(convert());
    const msg = await screen.findByText(holding('1 font converted onto the card. 1 already there and left alone. 1 failed; see the log. Put the card back in the saber before adding presets.'));
    expect(tone(msg)).toBe('red');
    expect(within(fontLine('Good')).getByText('On the card')).toBeTruthy();
    expect(box('Good').disabled).toBe(true);
    expect(within(fontLine('Had')).getByText('Already there')).toBeTruthy();
    expect(within(fontLine('Bad')).getByText('Failed')).toBeTruthy();
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('sums it up in green when every font went on', async () => {
    const { user } = await picked();
    await user.click(convert());
    const msg = await screen.findByText(holding('2 fonts converted onto the card. Put the card back in the saber before adding presets.'));
    expect(tone(msg)).toBe('green');
    expect(norm(msg.textContent)).not.toMatch(/already there|failed/);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('skips the fonts already on the card when converting again', async () => {
    let failOnce = true;
    const { user } = await picked({}, (k) => {
      k.api.importer.xenoFont.mockImplementation(async (src: string, root: string, folder: string) => {
        if (src.endsWith('1') && failOnce) { failOnce = false; throw remoteError('importer:xenoFont', 'The card was busy.'); }
        return entry(root, folder);
      });
    });
    await user.click(convert());
    await waitFor(() => expect(within(fontLine('Font 1')).getByText('Failed')).toBeTruthy());
    expect(within(fontLine('Font 2')).getByText('On the card')).toBeTruthy();
    k.api.importer.xenoFont.mockClear();
    await user.click(convert());
    await waitFor(() => expect(within(fontLine('Font 1')).getByText('On the card')).toBeTruthy());
    expect(k.api.importer.xenoFont).toHaveBeenCalledTimes(1);
    expect(k.api.importer.xenoFont.mock.calls[0][0]).toBe('X:\\1');
    expect(onChanged).toHaveBeenCalledTimes(2);
  });
});

// ---- 22. Presets ----

describe('presets', () => {
  const manifest = (args: number[]): FirmwareManifest => ({
    hash: 'h', os: '8.10', at: '2026-11-01T10:00:00.000Z',
    looks: [{ id: 'look_a', name: 'Steady', args }],
    presets: [{ name: 'one', looks: ['look_a'] }],
  });
  const builtinPreset: PresetRecord = { font: 'old', track: 'tracks/a.wav', styles: ['builtin 0 1'], name: 'old', variation: 0 };

  it('cannot add presets until the saber is connected', async () => {
    const { user } = await picked();
    await user.click(convert());
    await screen.findByText(holding('converted onto the card'));
    expect(presetsButton().disabled).toBe(true);
    expect(presetsButton().title).toBe('Connect the saber first');
  });

  it('cannot add presets before any font is on the card', async () => {
    await picked({ board: presetBoard({ connected: true }) });
    expect(presetsButton().disabled).toBe(true);
  });

  it('adds a preset for each font on the card, in order, after the current one', async () => {
    const pb = presetBoard({ connected: true });
    const { user } = await picked({ board: pb, fonts: [xenoFont('1', { name: 'Fire', folder: 'fire' }), xenoFont('2', { name: 'Ice', folder: 'ice' })] });
    await user.click(convert());
    await screen.findByText(holding('2 fonts converted onto the card.'));
    expect(presetsButton().disabled).toBe(false);
    await user.click(presetsButton());
    expect(await screen.findByText(holding('2 presets added after the current one. The saber only finds the fonts once the card is back in it.'))).toBeTruthy();
    expect(pb.duplicatePreset).toHaveBeenCalledTimes(2);
    expect(pb.editPreset).toHaveBeenCalledTimes(2);
    expect(pb.editPreset.mock.calls[0]).toEqual([{ font: 'fire;common', name: 'Fire', track: '' }, 'Preset for Fire']);
    expect(pb.editPreset.mock.calls[1]).toEqual([{ font: 'ice;common', name: 'Ice', track: '' }, 'Preset for Ice']);
    const order = [
      pb.duplicatePreset.mock.invocationCallOrder[0], pb.editPreset.mock.invocationCallOrder[0],
      pb.duplicatePreset.mock.invocationCallOrder[1], pb.editPreset.mock.invocationCallOrder[1],
    ];
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('gives a font that was already there a preset, but not one that failed', async () => {
    const pb = presetBoard({ connected: true });
    const { user } = await picked({ board: pb, fonts: [xenoFont('1', { name: 'Had', folder: 'had' }), xenoFont('2', { name: 'Bad', folder: 'bad' })] }, (k) => {
      k.api.importer.xenoFont.mockImplementation(async (src: string) => {
        throw remoteError('importer:xenoFont', src.endsWith('1') ? 'had is already on the card.' : 'A sound could not be read.');
      });
    });
    await user.click(convert());
    await screen.findByText(holding('1 failed; see the log.'));
    expect(presetsButton().disabled).toBe(false);
    await user.click(presetsButton());
    expect(await screen.findByText(holding('1 preset added after the current one.'))).toBeTruthy();
    expect(pb.editPreset).toHaveBeenCalledTimes(1);
    expect(pb.editPreset.mock.calls[0][0]).toMatchObject({ font: 'had;common', name: 'Had' });
  });

  it('cannot add presets when every font failed', async () => {
    const { user } = await picked({ board: presetBoard({ connected: true }) }, (k) => {
      k.api.importer.xenoFont.mockRejectedValue(remoteError('importer:xenoFont', 'A sound could not be read.'));
    });
    await user.click(convert());
    await screen.findByText(holding('failed; see the log.'));
    expect(presetsButton().disabled).toBe(true);
  });

  it('gives the preset the font\'s colour when its builtin style takes argument 1', async () => {
    const pb = presetBoard({ connected: true, firmware: manifest([1, 2]), current: builtinPreset });
    const { user } = await picked({ board: pb, fonts: [xenoFont('1', { name: 'Fire', folder: 'fire', colorWord: '65535,0,0' })] });
    await user.click(convert());
    await screen.findByText(holding('1 font converted onto the card.'));
    await user.click(presetsButton());
    await waitFor(() => expect(pb.editPreset).toHaveBeenCalledTimes(1));
    expect(pb.editPreset.mock.calls[0]).toEqual([
      { font: 'fire;common', name: 'Fire', track: '', styles: { 1: formatBuiltin({ preset: 0, blade: 1, args: '65535,0,0' }) } },
      'Preset for Fire',
    ]);
  });

  it('leaves the style alone when the builtin style takes no colour', async () => {
    const pb = presetBoard({ connected: true, firmware: manifest([2]), current: builtinPreset });
    const { user } = await picked({ board: pb, fonts: [xenoFont('1', { name: 'Fire', folder: 'fire' })] });
    await user.click(convert());
    await screen.findByText(holding('1 font converted onto the card.'));
    await user.click(presetsButton());
    await waitFor(() => expect(pb.editPreset).toHaveBeenCalledTimes(1));
    expect(pb.editPreset.mock.calls[0][0]).not.toHaveProperty('styles');
  });

  it('leaves the style alone when the current preset\'s style is not a builtin', async () => {
    const pb = presetBoard({ connected: true, firmware: manifest([1]), current: { ...builtinPreset, styles: ['StylePtr<Red>()'] } });
    const { user } = await picked({ board: pb, fonts: [xenoFont('1', { name: 'Fire', folder: 'fire' })] });
    await user.click(convert());
    await screen.findByText(holding('1 font converted onto the card.'));
    await user.click(presetsButton());
    await waitFor(() => expect(pb.editPreset).toHaveBeenCalledTimes(1));
    expect(pb.editPreset.mock.calls[0][0]).not.toHaveProperty('styles');
  });

  it('leaves the style alone when the saber has no firmware record', async () => {
    const pb = presetBoard({ connected: true, current: builtinPreset });
    const { user } = await picked({ board: pb, fonts: [xenoFont('1', { name: 'Fire', folder: 'fire' })] });
    await user.click(convert());
    await screen.findByText(holding('1 font converted onto the card.'));
    await user.click(presetsButton());
    await waitFor(() => expect(pb.editPreset).toHaveBeenCalledTimes(1));
    expect(pb.editPreset.mock.calls[0][0]).not.toHaveProperty('styles');
  });
});
