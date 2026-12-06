// @vitest-environment jsdom
// TrackPicker, the 'Choose a music track' dialog on Presets: the groups of tracks, the search, a path typed in full,
// and listening to a track.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FontSound, LibraryFont, LibraryFontDetail } from '../../src/shared/api';
import { TrackPicker } from '../../src/renderer/src/TrackPicker';

// The picker remembers a library font's tracks for the rest of the run, by folder and size, so each test names its
// own folders.
let serial = 0;
const fresh = (base: string) => `${base}${++serial}`;

function font(folder: string, name: string, tracks: number): LibraryFont {
  const bytes = 1_000_000 + serial;
  return {
    folder,
    meta: { name, maker: '', notes: '', added: '2026-01-01T00:00:00.000Z' },
    report: { files: 10, bytes, type: 'polyphonic', effects: {}, issues: [] },
    support: { type: 'polyphonic', smoothSwing: false, effects: [], special: [], tracks },
    bytes,
  };
}
const track = (path: string, seconds: number | null = 125): FontSound => ({ path, effect: 'track', kind: 'other', seconds, size: 5_000_000 });

const details = new Map<string, FontSound[] | Error | Promise<FontSound[]>>();
const detail = vi.fn();
const readSound = vi.fn();

class FakeAudio {
  destination = {};
  decodeAudioData = async () => ({});
  createBufferSource() { return { buffer: null, connect: (n: unknown) => n, start: vi.fn(), stop: vi.fn(), onended: null }; }
  createGain() { return { gain: { value: 0 }, connect: () => ({}) }; }
  close = async () => undefined;
}

beforeAll(() => { (globalThis as Record<string, unknown>).AudioContext = FakeAudio; });
beforeEach(() => {
  details.clear();
  readSound.mockReset().mockResolvedValue(new ArrayBuffer(8));
  detail.mockReset().mockImplementation(async (folder: string) => {
    const d = details.get(folder);
    if (d instanceof Error) throw d;
    const tracks = await d;
    return { ...font(folder, folder, tracks?.length ?? 0), sounds: [], tracks: tracks ?? [] } satisfies LibraryFontDetail;
  });
  (window as unknown as { hiltwright: unknown }).hiltwright = { fontLibrary: { detail, readSound } };
});
afterEach(cleanup);

interface Props { library: LibraryFont[]; libraryRead: boolean; fontFolder: string; cardTracks: string[]; current: string; onPick: (t: string) => void; onClose: () => void }
function setup(over: Partial<Props> = {}) {
  const props: Props = { library: [], libraryRead: true, fontFolder: '', cardTracks: [], current: '', onPick: vi.fn(), onClose: vi.fn(), ...over };
  render(<TrackPicker {...props} />);
  return { props, user: userEvent.setup() };
}

/** The smallest part of the dialog that holds this text and a Use button or "In use". */
function rowOf(text: string | RegExp): HTMLElement {
  let el: HTMLElement | null = typeof text === 'string' ? screen.getByText(text, { exact: true }) : screen.getByText(text);
  while (el && el.parentElement) {
    const has = within(el).queryAllByRole('button').some((b) => /^Use(\s|$)/.test(b.textContent ?? '')) || /In use/.test(el.textContent ?? '');
    if (has) return el;
    el = el.parentElement;
  }
  throw new Error(`no row for ${String(text)}`);
}
const useIn = (row: HTMLElement) => within(row).queryAllByRole('button').find((b) => /^Use(\s|$)/.test(b.textContent ?? ''));
const searchBox = () => (screen.queryByRole('searchbox') ?? screen.getByRole('textbox')) as HTMLInputElement;
const before = (a: HTMLElement, b: HTMLElement) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('the dialog', () => {
  it('is called "Choose a music track"', () => {
    setup();
    expect(screen.getByRole('dialog', { name: 'Choose a music track' })).toBeTruthy();
  });

  it('closes with the close button, Escape, and a press on the backdrop', async () => {
    const { props, user } = setup();
    await user.click(screen.getByRole('button', { name: /close/i }));
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('dialog').parentElement!);
    expect(props.onClose).toHaveBeenCalledTimes(3);
  });

  it('stays open when a press is inside the dialog', async () => {
    const { props, user } = setup();
    await user.click(screen.getByRole('dialog'));
    expect(props.onClose).not.toHaveBeenCalled();
  });
});

describe('No track', () => {
  it('comes first, and says "In use" when no track is chosen', () => {
    setup({ cardTracks: ['tracks/theme.wav'], current: '' });
    const none = rowOf('No track');
    expect(none.textContent).toContain('In use');
    expect(useIn(none)).toBeUndefined();
    expect(before(none, rowOf('theme.wav'))).toBe(true);
  });

  it('is chosen with Use when a track is chosen now, calling onPick with nothing', async () => {
    const { props, user } = setup({ cardTracks: ['tracks/theme.wav'], current: 'tracks/theme.wav' });
    await user.click(useIn(rowOf('No track'))!);
    expect(props.onPick).toHaveBeenCalledWith('');
  });

  it('is hidden while searching', async () => {
    const { user } = setup({ cardTracks: ['tracks/theme.wav'] });
    await user.type(searchBox(), 'theme');
    expect(screen.queryByText('No track')).toBeNull();
  });
});

describe('the groups', () => {
  it('lists the preset\'s own font first, then the card, then the other library fonts, with each track\'s details', async () => {
    const own = fresh('Own'); const other = fresh('Other');
    details.set(own, [track('tracks/duel.wav', 125), track('tracks/short.wav', 59)]);
    details.set(other, [track('tracks/march.wav', 3605)]);
    const { props, user } = setup({
      library: [font(own, 'Own Font', 2), font(other, 'Other Font', 1)],
      fontFolder: own,
      cardTracks: ['tracks/on-card-only.wav'],
    });
    await screen.findByText('duel.wav');
    const ownHead = screen.getByText(new RegExp(`In ${own}`));
    const cardHead = screen.getByText(/On the card/);
    const otherHead = screen.getByText(/In other library fonts/);
    expect(before(ownHead, rowOf('duel.wav'))).toBe(true);
    expect(before(rowOf('duel.wav'), cardHead)).toBe(true);
    expect(before(cardHead, rowOf('on-card-only.wav'))).toBe(true);
    expect(before(rowOf('on-card-only.wav'), otherHead)).toBe(true);
    expect(before(otherHead, rowOf('march.wav'))).toBe(true);

    const duel = rowOf('duel.wav');
    expect(duel.textContent).toContain(`${own}/tracks/duel.wav`);
    expect(duel.textContent).toContain('2:05');
    expect(rowOf('short.wav').textContent).toContain('0:59');
    // Only tracks of other fonts say whose they are.
    expect(duel.textContent).not.toContain('in Own Font');
    expect(rowOf('march.wav').textContent).toContain('in Other Font');

    await user.click(useIn(rowOf('march.wav'))!);
    expect(props.onPick).toHaveBeenCalledWith(`${other}/tracks/march.wav`);
  });

  it('calls the library group "In library fonts" when the preset has no font folder', async () => {
    const a = fresh('Lib');
    details.set(a, [track('tracks/solo.wav')]);
    setup({ library: [font(a, 'Lib Font', 1)], fontFolder: '' });
    await screen.findByText('solo.wav');
    expect(screen.getByText(/In library fonts/)).toBeTruthy();
    expect(screen.queryByText(/In other library fonts/)).toBeNull();
  });

  it('leaves a card track out of "On the card" when the library has it', async () => {
    const a = fresh('Dup');
    details.set(a, [track('tracks/same.wav')]);
    setup({ library: [font(a, 'Dup Font', 1)], fontFolder: '', cardTracks: [`${a}/tracks/same.wav`, 'tracks/only-card.wav'] });
    await screen.findByText('only-card.wav');
    expect(screen.getAllByText('same.wav', { exact: true })).toHaveLength(1);
  });

  it('shows a card track with its path, and Use calls onPick with it', async () => {
    const { props, user } = setup({ cardTracks: ['tracks/theme.wav'] });
    const row = rowOf('theme.wav');
    expect(row.textContent).toContain('tracks/theme.wav');
    await user.click(useIn(row)!);
    expect(props.onPick).toHaveBeenCalledWith('tracks/theme.wav');
  });

  it('marks the track in use', async () => {
    const a = fresh('Cur');
    details.set(a, [track('tracks/now.wav'), track('tracks/next.wav')]);
    setup({ library: [font(a, 'Cur Font', 2)], fontFolder: a, current: `${a}/tracks/now.wav` });
    await screen.findByText('now.wav');
    expect(rowOf('now.wav').textContent).toContain('In use');
    expect(useIn(rowOf('next.wav'))).toBeTruthy();
    expect(rowOf('No track').textContent).not.toContain('In use');
  });

  it('shows a track found nowhere as in use, and says where it is not', () => {
    setup({ current: 'gone/missing.wav', cardTracks: ['tracks/other.wav'] });
    const row = rowOf('missing.wav');
    expect(row.textContent).toContain('In use');
    expect(row.textContent).toContain('not on the card as last read, nor in the library');
  });
});

describe('reading the library', () => {
  it('says the tracks are being read until the library has been', () => {
    setup({ libraryRead: false });
    expect(screen.getByText('Reading the tracks in the font library…')).toBeTruthy();
  });

  it('says so while a font\'s details are still coming, and not afterwards', async () => {
    const a = fresh('Slow');
    let release!: (t: FontSound[]) => void;
    details.set(a, new Promise<FontSound[]>((r) => { release = r; }));
    setup({ library: [font(a, 'Slow Font', 1)] });
    expect(screen.getByText('Reading the tracks in the font library…')).toBeTruthy();
    release([track('tracks/late.wav')]);
    await screen.findByText('late.wav');
    expect(screen.queryByText('Reading the tracks in the font library…')).toBeNull();
  });

  it('only asks about fonts that have tracks', async () => {
    const a = fresh('Has'); const b = fresh('None');
    details.set(a, [track('tracks/one.wav')]);
    setup({ library: [font(a, 'Has', 1), font(b, 'None', 0)] });
    await screen.findByText('one.wav');
    expect(detail).toHaveBeenCalledWith(a);
    expect(detail).not.toHaveBeenCalledWith(b);
  });

  it('leaves out the tracks of a font whose details could not be read, and keeps the rest', async () => {
    const bad = fresh('Bad'); const good = fresh('Good');
    details.set(bad, new Error('unreadable'));
    details.set(good, [track('tracks/fine.wav')]);
    setup({ library: [font(bad, 'Bad Font', 3), font(good, 'Good Font', 1)] });
    await screen.findByText('fine.wav');
    expect(document.body.textContent).not.toContain('Bad Font');
    expect(screen.queryByText('Reading the tracks in the font library…')).toBeNull();
  });
});

describe('the search', () => {
  async function ready() {
    const a = fresh('Duel'); const b = fresh('Parade');
    details.set(a, [track('tracks/fate.wav')]);
    details.set(b, [track('tracks/march.wav')]);
    const r = setup({ library: [font(a, 'Duel Font', 1), font(b, 'Parade Font', 1)], cardTracks: ['tracks/hymn.wav'] });
    await screen.findByText('march.wav');
    return { ...r, a, b };
  }

  it.each([['path', 'tracks/fate', 'fate.wav'], ['font name', 'parade font', 'march.wav'], ['folder', 'duel', 'fate.wav']])('filters by %s', async (_what, typed, shown) => {
    const { user } = await ready();
    await user.type(searchBox(), typed);
    expect(screen.getByText(shown)).toBeTruthy();
    for (const other of ['fate.wav', 'march.wav', 'hymn.wav'].filter((x) => x !== shown)) expect(screen.queryByText(other)).toBeNull();
  });

  it('says what to do when nothing matches', async () => {
    const { user } = await ready();
    await user.type(searchBox(), 'zzzz');
    expect(screen.getByText('No tracks match. To use a path on the card, type it in full, ending in .wav.')).toBeTruthy();
  });

  it('offers a path typed in full, ending in .wav, with backslashes turned to slashes', async () => {
    const { props, user } = await ready();
    // Pasted, because typing a backslash would be read as an escape by the typing helper.
    await user.click(searchBox());
    await user.paste('tracks\\new\\song.wav');
    const offer = screen.getByText((_, e) => e?.tagName === 'SPAN' && e.textContent === 'Use tracks/new/song.wav');
    let row: HTMLElement | null = offer;
    while (row && !within(row).queryByRole('button', { name: 'Use' })) row = row.parentElement;
    await user.click(within(row!).getByRole('button', { name: 'Use' }));
    expect(props.onPick).toHaveBeenCalledWith('tracks/new/song.wav');
  });

  it.each(['song', 'tracks/a;b.wav', 'tracks/a:b.wav', 'tracks/a*b.wav', 'tracks/a?b.wav', 'tracks/a"b.wav', 'tracks/a<b.wav', 'tracks/a>b.wav', 'tracks/a|b.wav'])('does not offer "%s" as a path', async (typed) => {
    const { user } = await ready();
    await user.type(searchBox(), typed);
    expect(screen.queryByText(/^Use\s/)).toBeNull();
    expect(screen.getByText(/No tracks match/)).toBeTruthy();
  });

  it('does not offer a path that is already listed', async () => {
    const { user } = await ready();
    await user.type(searchBox(), 'tracks/hymn.wav');
    expect(screen.getAllByText('hymn.wav', { exact: true })).toHaveLength(1);
    expect(screen.queryByText(/^Use\s*tracks\/hymn\.wav/)).toBeNull();
  });
});

describe('listening', () => {
  it('plays the library track', async () => {
    const a = fresh('Play');
    details.set(a, [track('tracks/tune.wav')]);
    const { user } = setup({ library: [font(a, 'Play Font', 1)], fontFolder: a });
    await screen.findByText('tune.wav');
    await user.click(within(rowOf('tune.wav')).getByRole('button', { name: /listen/i }));
    await waitFor(() => expect(readSound).toHaveBeenCalledWith(a, 'tracks/tune.wav'));
  });

  it('says why a track could not be played', async () => {
    readSound.mockRejectedValue(new Error("Error invoking remote method 'fontlib:readSound': Error: file is gone"));
    const a = fresh('Fail');
    details.set(a, [track('tracks/tune.wav')]);
    const { user } = setup({ library: [font(a, 'Fail Font', 1)], fontFolder: a });
    await screen.findByText('tune.wav');
    await user.click(within(rowOf('tune.wav')).getByRole('button', { name: /listen/i }));
    const text = (await screen.findByText(/Could not play/)).textContent;
    expect(text).toContain('Could not play tune.wav: file is gone');
    expect(text).not.toContain('Error invoking');
  });
});
