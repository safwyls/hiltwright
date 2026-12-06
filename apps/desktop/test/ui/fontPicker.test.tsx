// @vitest-environment jsdom
// FontPicker, the 'Choose a sound font' dialog on Presets: the rows, the groups, the search, folders that are not in
// the library, and listening to a font's name sound.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { LibraryFont, LibraryFontDetail } from '../../src/shared/api';
import { FontPicker } from '../../src/renderer/src/FontPicker';
import { setFavouritesFirst } from '../../src/renderer/src/favouritesFirst';

type Meta = Partial<LibraryFont['meta']>;
function font(folder: string, o: { name?: string; meta?: Meta; type?: LibraryFont['support']['type']; smooth?: boolean; special?: string[]; bytes?: number } = {}): LibraryFont {
  const bytes = o.bytes ?? 40_000_000;
  return {
    folder,
    meta: { name: o.name ?? folder, maker: '', notes: '', added: '2026-01-01T00:00:00.000Z', ...o.meta },
    report: { files: 40, bytes, type: o.type ?? 'polyphonic', effects: {}, issues: [] },
    support: { type: o.type ?? 'polyphonic', smoothSwing: o.smooth ?? false, effects: [], special: o.special ?? [], tracks: 0 },
    bytes,
  };
}

const KYLO = font('Kylo_Ren', { name: 'Kylo Ren', meta: { maker: 'Forgeworks', bundle: 'Sequel Set', notes: 'crackling hum' }, smooth: true, bytes: 52_000_000 });
const RONIN = font('Ronin_v2', { name: 'Ronin Blade', meta: { maker: 'Blade Smiths' }, type: 'monophonic', special: ['lockup spark'], bytes: 8_000_000 });
const EMBER = font('Ember_Glow', { name: 'Ember Glow', meta: { favourite: true } });
const LIBRARY = [KYLO, RONIN, EMBER];

const readSound = vi.fn();
const detail = vi.fn();

class FakeAudio {
  destination = {};
  decodeAudioData = async () => ({});
  createBufferSource() { return { buffer: null, connect: (n: unknown) => n, start: vi.fn(), stop: vi.fn(), onended: null }; }
  createGain() { return { gain: { value: 0 }, connect: () => ({}) }; }
  close = async () => undefined;
}

beforeAll(() => { (globalThis as Record<string, unknown>).AudioContext = FakeAudio; });
beforeEach(() => {
  localStorage.clear();
  readSound.mockReset().mockResolvedValue(new ArrayBuffer(8));
  detail.mockReset().mockImplementation(async (folder: string) => ({ ...font(folder), sounds: [{ path: 'font.wav', effect: 'font name', kind: 'shared', seconds: 2, size: 100 }], tracks: [] } satisfies LibraryFontDetail));
  (window as unknown as { hiltwright: unknown }).hiltwright = { fontLibrary: { detail, readSound } };
});
afterEach(cleanup);

interface Props { fonts: LibraryFont[]; loading: boolean; current: string; onCard: Set<string> | null; chosen?: string[]; folders?: string[]; onPick: (f: LibraryFont) => void; onPickFolder?: (f: string) => void; onClose: () => void; onManage: () => void }
function setup(over: Partial<Props> = {}) {
  const props: Props = { fonts: LIBRARY, loading: false, current: '', onCard: null, onPick: vi.fn(), onClose: vi.fn(), onManage: vi.fn(), ...over };
  render(<FontPicker {...props} />);
  return { props, user: userEvent.setup() };
}

/** The smallest part of the dialog that holds this font's name and its Use / In use. */
function rowOf(text: string): HTMLElement {
  let el: HTMLElement | null = screen.getByText(text, { exact: true });
  while (el && el.parentElement) {
    const has = within(el).queryAllByRole('button').some((b) => /^Use(\s|$)/.test(b.textContent ?? '') && !/folder name/.test(b.textContent ?? '')) || /In use/.test(el.textContent ?? '');
    if (has) return el;
    el = el.parentElement;
  }
  throw new Error(`no row for ${text}`);
}
/** The offer "Use <name> as the folder name" for a typed folder: the part of the list that holds it and its Use. */
function offerRow(typed: string): HTMLElement {
  let el: HTMLElement | null = screen.getByText((_, e) => e?.textContent === `Use ${typed} as the folder name` && e.children.length > 0 && e.tagName === 'SPAN');
  while (el && !within(el).queryByRole('button', { name: 'Use' })) el = el.parentElement;
  if (!el) throw new Error('no offer');
  return el;
}
const useIn = (row: HTMLElement) => within(row).getAllByRole('button').find((b) => /^Use(\s|$)/.test(b.textContent ?? ''));
const searchBox = () => (screen.queryByRole('searchbox') ?? screen.getByRole('textbox')) as HTMLInputElement;
const shownNames = () => LIBRARY.filter((f) => screen.queryByText(f.meta.name, { exact: true })).map((f) => f.folder);
const before = (a: HTMLElement, b: HTMLElement) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('the rows', () => {
  it('is a dialog called "Choose a sound font"', () => {
    setup();
    expect(screen.getByRole('dialog', { name: 'Choose a sound font' })).toBeTruthy();
  });

  it('shows each font\'s name, maker, folder, type, SmoothSwing and size', () => {
    setup();
    const row = rowOf('Kylo Ren');
    for (const t of ['Forgeworks', 'Kylo_Ren', 'Polyphonic', 'SmoothSwing', '52 MB']) expect(row.textContent, t).toContain(t);
    const ronin = rowOf('Ronin Blade');
    expect(ronin.textContent).toContain('Monophonic');
    expect(ronin.textContent).not.toContain('SmoothSwing');
  });

  it('calls onPick with the font when "Use" is pressed', async () => {
    const { props, user } = setup();
    await user.click(useIn(rowOf('Ronin Blade'))!);
    expect(props.onPick).toHaveBeenCalledWith(RONIN);
  });

  it('says "In use" instead of a Use button for the font in use, ignoring case', () => {
    setup({ current: 'kylo_REN' });
    const row = rowOf('Kylo Ren');
    expect(row.textContent).toContain('In use');
    expect(useIn(row)).toBeUndefined();
    expect(useIn(rowOf('Ronin Blade'))).toBeTruthy();
  });
});

describe('what is on the card', () => {
  it('says "On card" or "Not on card" for each font when the card\'s fonts are known', () => {
    setup({ onCard: new Set(['Ronin_v2']) });
    expect(rowOf('Ronin Blade').textContent).toContain('On card');
    expect(rowOf('Ronin Blade').textContent).not.toContain('Not on card');
    expect(rowOf('Kylo Ren').textContent).toContain('Not on card');
  });

  it('says neither when the card is not known', () => {
    setup({ onCard: null });
    expect(document.body.textContent).not.toMatch(/on card/i);
  });
});

describe('groups', () => {
  it('puts "Chosen on Fonts" first, then "Rest of the library", each with its count', () => {
    setup({ chosen: ['Ronin_v2'] });
    const chosen = screen.getByText(/Chosen on Fonts/);
    const rest = screen.getByText(/Rest of the library/);
    expect(before(chosen, rest)).toBe(true);
    expect(chosen.textContent).toMatch(/1/);
    expect(rest.textContent).toMatch(/2/);
    expect(before(chosen, rowOf('Ronin Blade'))).toBe(true);
    expect(before(rowOf('Ronin Blade'), rest)).toBe(true);
    expect(before(rest, rowOf('Kylo Ren'))).toBe(true);
  });

  it('leaves out a group the search empties', async () => {
    const { user } = setup({ chosen: ['Ronin_v2'] });
    await user.type(searchBox(), 'kylo');
    expect(screen.queryByText(/Chosen on Fonts/)).toBeNull();
    expect(screen.getByText(/Rest of the library/)).toBeTruthy();
  });

  it('shows "Favourites" then "Rest of the library" when favourites come first and there is a favourite', () => {
    setFavouritesFirst(true);
    setup();
    const fav = screen.getByText(/^Favourites/);
    const rest = screen.getByText(/Rest of the library/);
    expect(before(fav, rowOf('Ember Glow'))).toBe(true);
    expect(before(rowOf('Ember Glow'), rest)).toBe(true);
    expect(before(rest, rowOf('Kylo Ren'))).toBe(true);
  });

  it('has no groups when favourites do not come first', () => {
    setFavouritesFirst(false);
    setup();
    expect(screen.queryByText(/^Favourites/)).toBeNull();
    expect(screen.queryByText(/Rest of the library/)).toBeNull();
    expect(shownNames()).toHaveLength(3);
  });

  it('has no groups when favourites come first but there are none', () => {
    setFavouritesFirst(true);
    setup({ fonts: [KYLO, RONIN] });
    expect(screen.queryByText(/^Favourites/)).toBeNull();
  });
});

describe('the search', () => {
  it.each([
    ['name', 'kylo ren', ['Kylo_Ren']],
    ['maker', 'blade smiths', ['Ronin_v2']],
    ['bundle', 'sequel', ['Kylo_Ren']],
    ['folder', 'kylo_', ['Kylo_Ren']],
    ['notes', 'crackling', ['Kylo_Ren']],
    ['special features', 'lockup spark', ['Ronin_v2']],
  ])('finds fonts by %s', async (_what, typed, expected) => {
    const { user } = setup();
    await user.type(searchBox(), typed);
    expect(shownNames()).toEqual(expected);
  });

  it('says "No fonts match." when nothing does', async () => {
    const { user } = setup();
    await user.type(searchBox(), 'zzzzzz');
    expect(screen.getByText('No fonts match.')).toBeTruthy();
    expect(shownNames()).toEqual([]);
  });
});

describe('folders that are not in the library', () => {
  it('lists them under "Not in the library" with their own Use, apart from common and library fonts', async () => {
    const { props, user } = setup({ folders: ['Old_Font', 'common', 'Ronin_v2'], onPickFolder: vi.fn() });
    expect(screen.getByText(/Not in the library/)).toBeTruthy();
    const row = rowOf('Old_Font');
    await user.click(useIn(row)!);
    expect(props.onPickFolder).toHaveBeenCalledWith('Old_Font');
    expect(screen.queryByText('common', { exact: true })).toBeNull();
    // Ronin is a library font: one row, not two.
    expect(screen.getAllByText('Ronin Blade', { exact: true })).toHaveLength(1);
  });

  it('shows none of them without onPickFolder', () => {
    setup({ folders: ['Old_Font'] });
    expect(screen.queryByText(/Not in the library/)).toBeNull();
    expect(screen.queryByText('Old_Font')).toBeNull();
  });

  it('offers a valid typed folder name, and calls onPickFolder with it', async () => {
    const { props, user } = setup({ onPickFolder: vi.fn() });
    await user.type(searchBox(), 'My_New_Font');
    await user.click(useIn(offerRow('My_New_Font'))!);
    expect(props.onPickFolder).toHaveBeenCalledWith('My_New_Font');
  });

  it.each(['bad:name', 'a/b', 'a\\b', 'what?', 'semi;colon', 'star*', 'quo"te', 'less<than', 'more>than', 'pi|pe', 'common', 'Common', 'Ronin_v2', 'ronin_v2', 'Old_Font'])('does not offer "%s" as a folder name', async (typed) => {
    const { user } = setup({ folders: ['Old_Font'], onPickFolder: vi.fn() });
    await user.type(searchBox(), typed);
    expect(screen.queryByText(/as the folder name/)).toBeNull();
  });

  it('offers no typed folder name without onPickFolder', async () => {
    const { user } = setup();
    await user.type(searchBox(), 'My_New_Font');
    expect(screen.queryByText(/as the folder name/)).toBeNull();
  });
});

describe('an empty library', () => {
  it('says so, with a button that closes the picker and opens the library page', async () => {
    const { props, user } = setup({ fonts: [] });
    expect(screen.getByText(/The font library is empty\./)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /add fonts/i }));
    expect(props.onClose).toHaveBeenCalled();
    expect(props.onManage).toHaveBeenCalled();
  });

  it('says it is loading, not that the library is empty, while the fonts are still being read', () => {
    setup({ fonts: [], loading: true });
    expect(screen.queryByText(/The font library is empty\./)).toBeNull();
    expect(document.body.textContent).toMatch(/loading|reading/i);
  });
});

describe('closing', () => {
  it('closes with the close button', async () => {
    const { props, user } = setup();
    await user.click(screen.getByRole('button', { name: /close/i }));
    expect(props.onClose).toHaveBeenCalled();
  });

  it('closes with Escape', async () => {
    const { props, user } = setup();
    await user.keyboard('{Escape}');
    expect(props.onClose).toHaveBeenCalled();
  });

  it('closes on a press on the backdrop, but not on one inside the dialog', async () => {
    const { props, user } = setup();
    await user.click(screen.getByRole('dialog'));
    expect(props.onClose).not.toHaveBeenCalled();
    const backdrop = screen.getByRole('dialog').parentElement!;
    await user.click(backdrop);
    expect(props.onClose).toHaveBeenCalled();
  });

  it('"Manage the library" closes the picker and opens the library page', async () => {
    const { props, user } = setup();
    await user.click(screen.getByRole('button', { name: /Manage the library/ }));
    expect(props.onClose).toHaveBeenCalled();
    expect(props.onManage).toHaveBeenCalled();
  });
});

describe('listening', () => {
  const listen = (row: HTMLElement) => within(row).getByRole('button', { name: /listen/i });

  it('reads the font\'s details and plays its "font name" sound', async () => {
    const { user } = setup();
    await user.click(listen(rowOf('Kylo Ren')));
    await waitFor(() => expect(readSound).toHaveBeenCalledWith('Kylo_Ren', 'font.wav'));
    expect(detail).toHaveBeenCalledWith('Kylo_Ren');
  });

  it('says so when the font has no font.wav', async () => {
    detail.mockResolvedValue({ ...RONIN, sounds: [{ path: 'hum01.wav', effect: 'hum', kind: 'poly', seconds: 1, size: 10 }], tracks: [] });
    const { user } = setup();
    await user.click(listen(rowOf('Ronin Blade')));
    expect(await screen.findByText('Ronin Blade has no font.wav to play.')).toBeTruthy();
    expect(readSound).not.toHaveBeenCalled();
  });

  it('says why a listen failed, without Electron\'s "Error invoking remote method" prefix', async () => {
    detail.mockRejectedValue(new Error("Error invoking remote method 'fontlib:detail': Error: the folder has gone"));
    const { user } = setup();
    await user.click(listen(rowOf('Kylo Ren')));
    const text = (await screen.findByText(/Could not play/)).textContent;
    expect(text).toContain('Could not play Kylo Ren: the folder has gone');
    expect(text).not.toContain('Error invoking');
  });

  it('says why when the sound itself cannot be read', async () => {
    readSound.mockRejectedValue(new Error('no such file'));
    const { user } = setup();
    await user.click(listen(rowOf('Kylo Ren')));
    expect((await screen.findByText(/Could not play/)).textContent).toContain('Could not play Kylo Ren: no such file');
  });
});
