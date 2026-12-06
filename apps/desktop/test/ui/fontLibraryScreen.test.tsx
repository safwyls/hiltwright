// @vitest-environment jsdom
// The Font library page (FontLibrary): the list and its footer, search, filters and grouping, favourites, the selected
// font's details and sounds, copying to the card, working on several fonts at once, export and import, the old font
// bank, a missing library folder, moving the library, and font details that could not be read. Rendered in jsdom with
// a fake window.hiltwright (K-fakes.ts); asserts on what the owner sees and on the requests that go to main.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor as rtlWaitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { copyAnywayQuestion } from '@hiltwright/core';
import type { ImportResult, LibraryFont } from '../../src/shared/api';
import { bulkHeadline, importSummary } from '../../src/shared/fontBulk';
import { deferred, fakeBoard, remoteError } from './cardTestFakes';
import { cardInfo, detailOf, installAudio, kApi, libFont, sound, sources, useApi, type KApi, type KState } from './K-fakes';

/** waitFor, checking more often than every 50 ms: many waits are on requests to main, which change no markup. */
const waitFor = <T,>(cb: () => T | Promise<T>) => rtlWaitFor(cb, { interval: 5 });

// ---- mounting ----

let k: KApi;
let onDemo: ReturnType<typeof vi.fn>;
type Screen = typeof import('../../src/renderer/src/FontLibrary');
let mod: Screen;

beforeEach(() => { localStorage.clear(); installAudio(); });
afterEach(cleanup);

async function mount(start: Partial<KState> = {}, prep?: (k: KApi) => void) {
  k = kApi(start);
  prep?.(k);
  useApi(k);
  vi.resetModules();
  mod = await import('../../src/renderer/src/FontLibrary');
  onDemo = vi.fn();
  const r = render(<mod.FontLibrary board={fakeBoard().board} onDemo={onDemo} />);
  return { user: userEvent.setup({ delay: null }), ...r };
}

/** Mount and wait until the list has been read. */
async function mountReady(start: Partial<KState> = {}, prep?: (k: KApi) => void) {
  const m = await mount(start, prep);
  await waitFor(() => expect(screen.queryByText(/Reading your fonts/)).toBeNull());
  if ((start.fonts ?? []).length) await waitFor(() => expect(fontRows().length).toBeGreaterThan(0));
  return m;
}

// ---- finding things ----

const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
/** The smallest element whose text contains `t` (the words may be split over several inline parts). */
const holding = (t: string) => (_: string, el: Element | null) => !!el && norm(el.textContent).includes(t) && ![...el.children].some((c) => norm(c.textContent).includes(t));
// Found by attribute rather than by role: role queries are slow in jsdom, and these are asked for many times a test.
const fontRows = () => [...document.querySelectorAll<HTMLElement>('tr[aria-selected], [role="row"][aria-selected]')];
const rowOf = (name: string) => {
  const r = fontRows().find((x) => within(x).queryByText(name, { exact: true }));
  if (!r) throw new Error(`no row for ${name}`);
  return r;
};
const shownNames = (fonts: LibraryFont[]) => fonts.filter((f) => fontRows().some((r) => within(r).queryByText(f.meta.name, { exact: true }))).map((f) => f.meta.name);
const selectedNames = (fonts: LibraryFont[]) => fonts.filter((f) => fontRows().some((r) => r.getAttribute('aria-selected') === 'true' && within(r).queryByText(f.meta.name, { exact: true }))).map((f) => f.meta.name);
/** The panel on the right: "Selected font" for one, "Selected fonts" for several. */
const region = (label: RegExp) => {
  const r = [...document.querySelectorAll<HTMLElement>('section[aria-label], [role="region"][aria-label]')].find((e) => label.test(e.getAttribute('aria-label') ?? ''));
  if (!r) throw new Error(`no region ${label}`);
  return r;
};
const panel = () => region(/^Selected fonts?$/);
const libraryTable = () => region(/^Fonts in the library$/);
const button = (name: string | RegExp, scope: HTMLElement = document.body) => within(scope).getByRole('button', { name });
const groupHeadings = () => [...libraryTable().querySelectorAll<HTMLElement>('button[aria-expanded]')];
const headingOf = (name: RegExp) => {
  const h = groupHeadings().find((b) => name.test(norm(b.textContent)));
  if (!h) throw new Error(`no group heading ${name}`);
  return h;
};
const ctrlClick = (name: string) => fireEvent.click(within(rowOf(name)).getByText(name, { exact: true }), { ctrlKey: true });
const shiftClick = (name: string) => fireEvent.click(within(rowOf(name)).getByText(name, { exact: true }), { shiftKey: true });
const plainClick = (name: string) => fireEvent.click(within(rowOf(name)).getByText(name, { exact: true }));

const KYLO = () => libFont('Kylo_Ren', { name: 'Kylo Ren', maker: 'Forge', bundle: 'Sequel Set', notes: 'crackling hum', smooth: true, special: ['blaster', 'stab'], tracks: 1, from: 'kylo.zip' });
const RONIN = () => libFont('Ronin', { maker: 'Anvil', type: 'monophonic' });
const VADER = () => libFont('Vader', { maker: 'forge', bundle: 'Sequel Set', favourite: true });

// ---- 1. Loading and the list ----

describe('loading and the list', () => {
  it('says "Reading your fonts…" until the status and the list answer', async () => {
    const list = deferred<LibraryFont[]>();
    await mount({ fonts: [KYLO()] }, (k) => { k.api.fontLibrary.list.mockImplementationOnce(() => list.promise); });
    expect((await screen.findAllByText(holding('Reading your fonts…'))).length).toBeGreaterThan(0);
    list.resolve([KYLO()]);
    await waitFor(() => expect(screen.queryByText(/Reading your fonts/)).toBeNull());
    expect(rowOf('Kylo Ren')).toBeTruthy();
  });

  it('keeps reading while the status has not answered', async () => {
    const status = deferred<KState['status']>();
    await mount({ fonts: [KYLO()] }, (k) => { k.api.fontLibrary.status.mockImplementationOnce(() => status.promise); });
    expect((await screen.findAllByText(holding('Reading your fonts…'))).length).toBeGreaterThan(0);
    status.resolve(k.state.status);
    await waitFor(() => expect(screen.queryByText(/Reading your fonts/)).toBeNull());
  });

  it('shows each font as a row with its name, maker, type, extras, size and state', async () => {
    const fonts = [
      libFont('Alpha', { maker: 'Forge', smooth: true, special: ['blaster', 'stab'], tracks: 1, bytes: 5_100_000 }),
      libFont('Bravo', { type: 'monophonic', bytes: 20_000, issues: ['Sample rate is 22 kHz', 'Stereo file'] }),
      libFont('Charlie', { type: 'mixed', bytes: 300, issues: ['Mixed naming'], tracks: 2 }),
      libFont('Delta', { type: 'unknown', bytes: 2_500_000_000 }),
    ];
    await mountReady({ fonts });
    const text = (name: string) => norm(rowOf(name).textContent);
    expect(text('Alpha')).toContain('Forge');
    expect(text('Alpha')).toContain('Polyphonic · SmoothSwing');
    expect(text('Alpha')).toContain('2 special · 1 track');
    expect(text('Alpha')).toContain('5 MB');
    expect(text('Alpha')).toContain('Ready');
    expect(text('Bravo')).toContain('—');
    expect(text('Bravo')).toContain('Monophonic');
    expect(text('Bravo')).not.toContain('SmoothSwing');
    expect(text('Bravo')).toContain('no extras');
    expect(text('Bravo')).toContain('20 KB');
    expect(text('Bravo')).toContain('2 issues');
    expect(text('Charlie')).toContain('Mixed');
    expect(text('Charlie')).toContain('2 tracks');
    expect(text('Charlie')).toContain('1 KB');
    expect(text('Charlie')).toContain('1 issue');
    expect(text('Charlie')).not.toContain('1 issues');
    expect(text('Delta')).toContain('Unknown');
    expect(text('Delta')).toContain('2.5 GB');
  });

  it('shows the folder under a font whose name differs from it, and not when they are the same', async () => {
    await mountReady({ fonts: [KYLO(), RONIN()] });
    expect(norm(rowOf('Kylo Ren').textContent)).toContain('Kylo_Ren');
    expect(norm(rowOf('Ronin').textContent).split('Ronin').length - 1).toBe(1);
  });

  it('shows the library folder and how many fonts and how much they take in the footer', async () => {
    await mountReady({ fonts: [KYLO(), RONIN()] });
    expect(screen.getAllByText(holding(k.state.status.root)).length).toBeGreaterThan(0);
    expect(screen.getByText(holding('2 fonts · 10 MB'))).toBeTruthy();
  });

  it('says "1 font" in the footer for a library of one', async () => {
    await mountReady({ fonts: [RONIN()] });
    expect(screen.getByText(holding('1 font · 5 MB'))).toBeTruthy();
  });

  it('selects the first font and shows it on the right', async () => {
    await mountReady({ fonts: [KYLO(), RONIN()] });
    expect(rowOf('Kylo Ren').getAttribute('aria-selected')).toBe('true');
    expect(rowOf('Ronin').getAttribute('aria-selected')).toBe('false');
    expect(within(panel()).getByRole('heading', { name: 'Kylo Ren' })).toBeTruthy();
  });

  it('shows the font clicked on the right', async () => {
    const { user } = await mountReady({ fonts: [KYLO(), RONIN()] });
    await user.click(within(rowOf('Ronin')).getByText('Ronin', { exact: true }));
    expect(rowOf('Ronin').getAttribute('aria-selected')).toBe('true');
    expect(rowOf('Kylo Ren').getAttribute('aria-selected')).toBe('false');
    expect(await within(panel()).findByRole('heading', { name: 'Ronin' })).toBeTruthy();
  });
});

// ---- 2. Empty and failing ----

describe('an empty or unreadable library', () => {
  it('explains how to add fonts when there are none, with Export all disabled', async () => {
    await mountReady({ fonts: [] });
    expect(await screen.findByText(holding('No fonts yet. Add a font package as you downloaded it (.zip), or a font folder.'))).toBeTruthy();
    expect((button(/^Export all/) as HTMLButtonElement).disabled).toBe(true);
  });

  it('asks the owner to pick a font when none is selected', async () => {
    await mountReady({ fonts: [] });
    expect(await screen.findByText(holding('Pick a font to see and hear what is in it.'))).toBeTruthy();
  });

  it('says why when the list cannot be read', async () => {
    await mount({ fonts: [KYLO()] }, (k) => { k.api.fontLibrary.list.mockRejectedValue(remoteError('fontLibrary:list', 'The disk is not ready.')); });
    expect(await screen.findByText(holding('Could not read the font library: The disk is not ready.'))).toBeTruthy();
    expect(screen.queryByText(/Error invoking remote method/)).toBeNull();
  });

  it('says why when the status cannot be read', async () => {
    await mount({ fonts: [KYLO()] }, (k) => { k.api.fontLibrary.status.mockRejectedValue(remoteError('fontLibrary:status', 'Access is denied.')); });
    expect(await screen.findByText(holding('Could not read the font library: Access is denied.'))).toBeTruthy();
  });
});

// ---- 3. Search and filters ----

describe('search and filters', () => {
  const fonts = () => [
    libFont('Alpha', { name: 'Alpha' }),
    libFont('Bravo', { maker: 'Zeta Works' }),
    libFont('Charlie', { bundle: 'Omega Set' }),
    libFont('delta_x9', { name: 'Delta' }),
    libFont('Echo', { notes: 'Crackly and unstable' }),
  ];

  it('matches the name, maker, bundle, folder and notes, in any case', async () => {
    const all = fonts();
    const { user } = await mountReady({ fonts: all });
    const box = screen.getByRole('textbox', { name: 'Search fonts' });
    const search = async (t: string) => { await user.clear(box); if (t) await user.type(box, t); };
    await search('ALPHA'); expect(shownNames(all)).toEqual(['Alpha']);
    await search('zeta'); expect(shownNames(all)).toEqual(['Bravo']);
    await search('OMEGA set'); expect(shownNames(all)).toEqual(['Charlie']);
    await search('DELTA_X9'); expect(shownNames(all)).toEqual(['Delta']);
    await search('crackly'); expect(shownNames(all)).toEqual(['Echo']);
    await search(''); expect(shownNames(all)).toHaveLength(5);
  });

  it('says to clear a filter when nothing matches', async () => {
    const { user } = await mountReady({ fonts: fonts() });
    await user.type(screen.getByRole('textbox', { name: 'Search fonts' }), 'nothing like this');
    expect(await screen.findByText(holding('No fonts match. Clear a filter.'))).toBeTruthy();
    expect(fontRows()).toHaveLength(0);
  });

  it('toggles each chip and combines them', async () => {
    const all = [
      libFont('PolySmooth', { smooth: true }),
      libFont('PolyFav', { favourite: true }),
      libFont('MonoFav', { type: 'monophonic', favourite: true, tracks: 2 }),
      libFont('PolyTracks', { tracks: 1 }),
    ];
    const { user } = await mountReady({ fonts: all });
    const chip = (n: string) => button(n, screen.getByRole('textbox', { name: 'Search fonts' }).closest('div')!.parentElement!);
    const fav = button('Favourites'); const poly = button('Polyphonic'); const smooth = button('SmoothSwing'); const tracks = button('Has tracks');
    void chip;
    for (const b of [fav, poly, smooth, tracks]) expect(b.getAttribute('aria-pressed')).toBe('false');
    await user.click(fav);
    expect(fav.getAttribute('aria-pressed')).toBe('true');
    expect(shownNames(all)).toEqual(['PolyFav', 'MonoFav']);
    await user.click(poly);
    expect(shownNames(all)).toEqual(['PolyFav']);
    await user.click(fav);
    expect(fav.getAttribute('aria-pressed')).toBe('false');
    expect(shownNames(all)).toEqual(['PolySmooth', 'PolyFav', 'PolyTracks']);
    await user.click(poly);
    await user.click(smooth);
    expect(shownNames(all)).toEqual(['PolySmooth']);
    await user.click(smooth);
    await user.click(tracks);
    expect(tracks.getAttribute('aria-pressed')).toBe('true');
    expect(shownNames(all)).toEqual(['MonoFav', 'PolyTracks']);
  });

  it('explains favourites when the Favourites chip is on and nothing is hearted', async () => {
    const { user } = await mountReady({ fonts: fonts() });
    await user.click(button('Favourites'));
    expect(await screen.findByText(holding('No favourites yet. Press the heart beside a font to add it here.'))).toBeTruthy();
    expect(screen.queryByText(holding('No fonts match. Clear a filter.'))).toBeNull();
  });
});

// ---- 4. Grouping ----

describe('grouping', () => {
  const grouping = () => screen.getByRole('group', { name: 'Group fonts by' });
  const makers = () => [
    libFont('Alpha', { maker: 'forge' }),
    libFont('Bravo', { maker: 'Forge' }),
    libFont('Charlie', { maker: 'Anvil' }),
    libFont('Delta'),
  ];

  it('offers All, By maker and By bundle, with All pressed at first', async () => {
    await mountReady({ fonts: makers() });
    const g = grouping();
    expect(button('All', g).getAttribute('aria-pressed')).toBe('true');
    expect(button('By maker', g).getAttribute('aria-pressed')).toBe('false');
    expect(button('By bundle', g).getAttribute('aria-pressed')).toBe('false');
  });

  it('remembers the grouping when the page is opened again', async () => {
    const { user, unmount } = await mountReady({ fonts: makers() });
    await user.click(button('By bundle', grouping()));
    expect(button('By bundle', grouping()).getAttribute('aria-pressed')).toBe('true');
    unmount();
    render(<mod.FontLibrary board={fakeBoard().board} onDemo={vi.fn()} />);
    await waitFor(() => expect(fontRows().length).toBeGreaterThan(0));
    expect(button('By bundle', grouping()).getAttribute('aria-pressed')).toBe('true');
    expect(button('All', grouping()).getAttribute('aria-pressed')).toBe('false');
  });

  it('groups by maker in name order, any case, with "No maker given" last, each heading with its count and size', async () => {
    const { user } = await mountReady({ fonts: makers() });
    await user.click(button('By maker', grouping()));
    const heads = groupHeadings().map((b) => norm(b.textContent));
    expect(heads).toHaveLength(3);
    // A heading may start with the maker's initials (their logo), so the name is looked for, not anchored.
    expect(heads[0]).toMatch(/Anvil/);
    expect(heads[0]).toContain('1 font · 5 MB');
    expect(heads[1]).toMatch(/forge/i);
    expect(heads[1]).toContain('2 fonts · 10 MB');
    expect(heads[2]).toMatch(/No maker given/);
    expect(heads[2]).toContain('1 font · 5 MB');
  });

  it('folds a group when its heading is pressed, and unfolds it again', async () => {
    const all = makers();
    const { user } = await mountReady({ fonts: all });
    await user.click(button('By maker', grouping()));
    const anvil = headingOf(/Anvil/);
    expect(anvil.getAttribute('aria-expanded')).toBe('true');
    await user.click(anvil);
    expect(headingOf(/Anvil/).getAttribute('aria-expanded')).toBe('false');
    expect(shownNames(all)).not.toContain('Charlie');
    expect(shownNames(all)).toEqual(['Alpha', 'Bravo', 'Delta']);
    await user.click(headingOf(/Anvil/));
    expect(headingOf(/Anvil/).getAttribute('aria-expanded')).toBe('true');
    expect(shownNames(all)).toContain('Charlie');
  });

  it('offers to add a maker\'s logo, and asks main for it', async () => {
    const { user } = await mountReady({ fonts: [libFont('Alpha', { maker: 'Forge' }), libFont('Delta')] });
    await user.click(button('By maker', grouping()));
    expect(within(libraryTable()).queryByRole('button', { name: /^Remove Forge's logo/ })).toBeNull();
    expect(within(libraryTable()).queryByRole('button', { name: /^Change logo/ })).toBeNull();
    await user.click(within(libraryTable()).getByRole('button', { name: /^Add logo/ }));
    await waitFor(() => expect(k.api.contributors.setLogo).toHaveBeenCalledWith('Forge'));
  });

  it('offers to change or remove a logo the owner set', async () => {
    const { user } = await mountReady({ fonts: [libFont('Alpha', { maker: 'Anvil' })], contributors: [{ name: 'Anvil', logo: 'data:image/png;base64,AAAA', url: null }] });
    await user.click(button('By maker', grouping()));
    await waitFor(() => expect(within(libraryTable()).getByRole('button', { name: /^Change logo/ })).toBeTruthy());
    expect(within(libraryTable()).queryByRole('button', { name: /^Add logo/ })).toBeNull();
    await user.click(within(libraryTable()).getByRole('button', { name: "Remove Anvil's logo" }));
    await waitFor(() => expect(k.api.contributors.clearLogo).toHaveBeenCalledWith('Anvil'));
  });

  it('shows why when main refuses a maker\'s logo', async () => {
    const { user } = await mountReady({ fonts: [libFont('Alpha', { maker: 'Forge' })] }, (k) => {
      k.api.contributors.setLogo.mockRejectedValue(remoteError('contributors:setLogo', 'That image is too large.'));
    });
    await user.click(button('By maker', grouping()));
    await user.click(within(libraryTable()).getByRole('button', { name: /^Add logo/ }));
    expect(await screen.findByText(holding('That image is too large.'))).toBeTruthy();
  });

  const bundles = () => [
    libFont('Alpha', { maker: 'Forge', bundle: 'Sequel Set' }),
    libFont('Bravo', { maker: 'forge', bundle: 'Sequel Set' }),
    libFont('Charlie', { maker: 'Anvil', bundle: 'Classic Pack' }),
    libFont('Delta', { bundle: 'Classic Pack' }),
    libFont('Echo', { maker: 'Smith', bundle: 'Classic Pack' }),
    libFont('Foxtrot'),
  ];

  it('groups by bundle in name order with "Not in a bundle" last', async () => {
    const { user } = await mountReady({ fonts: bundles() });
    await user.click(button('By bundle', grouping()));
    const heads = groupHeadings().map((b) => norm(b.textContent));
    expect(heads).toHaveLength(3);
    expect(heads[0]).toMatch(/Classic Pack/);
    expect(heads[0]).toContain('3 fonts · 15 MB');
    expect(heads[1]).toMatch(/Sequel Set/);
    expect(heads[1]).toContain('2 fonts · 10 MB');
    expect(heads[2]).toMatch(/Not in a bundle/);
  });

  it('names the bundle\'s maker when every font in it names the same one, otherwise the makers', async () => {
    const { user } = await mountReady({ fonts: bundles() });
    await user.click(button('By bundle', grouping()));
    expect(norm(headingOf(/Sequel Set/).closest('tr, li, div')!.textContent)).toMatch(/by forge/i);
    const classic = norm(headingOf(/Classic Pack/).closest('tr, li, div')!.textContent);
    expect(classic).toContain('Anvil');
    expect(classic).toContain('Smith');
    expect(classic).not.toMatch(/by Anvil(?! ?,)/);
  });

  it('sets one maker for every font in a bundle', async () => {
    const all = bundles();
    const { user } = await mountReady({ fonts: all });
    await user.click(button('By bundle', grouping()));
    const buttons = within(libraryTable()).getAllByRole('button', { name: /^Set maker for all/ });
    // The Classic Pack heading comes first.
    await user.click(buttons[0]);
    const field = await screen.findByLabelText('Maker for every font in Classic Pack') as HTMLInputElement;
    expect(['Anvil', 'Smith']).toContain(field.value);
    await user.clear(field);
    await user.type(field, 'Crystal Works');
    await user.click(screen.getByRole('button', { name: 'Set' }));
    await waitFor(() => expect(k.api.fontLibrary.setMeta).toHaveBeenCalledTimes(3));
    for (const f of ['Charlie', 'Delta', 'Echo']) expect(k.api.fontLibrary.setMeta).toHaveBeenCalledWith(f, { maker: 'Crystal Works' });
    for (const f of ['Charlie', 'Delta', 'Echo']) await waitFor(() => expect(norm(rowOf(f).textContent)).toContain('Crystal Works'));
  });

  it('shows why when main refuses the maker for a bundle', async () => {
    const { user } = await mountReady({ fonts: bundles() }, (k) => {
      k.api.fontLibrary.setMeta.mockRejectedValue(remoteError('fontLibrary:setMeta', 'The library file is read-only.'));
    });
    await user.click(button('By bundle', grouping()));
    await user.click(within(libraryTable()).getAllByRole('button', { name: /^Set maker for all/ })[1]);
    const field = await screen.findByLabelText('Maker for every font in Sequel Set');
    await user.clear(field);
    await user.type(field, 'Someone');
    await user.click(screen.getByRole('button', { name: 'Set' }));
    expect(await screen.findByText(holding('The library file is read-only.'))).toBeTruthy();
  });

  it('exports a whole bundle as one file', async () => {
    const { user } = await mountReady({ fonts: bundles() });
    await user.click(button('By bundle', grouping()));
    await user.click(within(libraryTable()).getByRole('button', { name: /^Export the bundle Sequel Set/ }));
    expect(await screen.findByText(holding('Export the bundle Sequel Set (2 fonts) as one file,'))).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /^Choose where to save/ }));
    await waitFor(() => expect(k.api.fontLibrary.exportPack).toHaveBeenCalledTimes(1));
    const opts = k.api.fontLibrary.exportPack.mock.calls[0][0];
    expect([...(opts?.folders ?? [])].sort()).toEqual(['Alpha', 'Bravo']);
    expect(opts && 'passphrase' in opts).toBeFalsy();
  });
});

// ---- 5. Favourites ----

describe('favourites', () => {
  it('hearts a font from its row at once, without selecting the row', async () => {
    const set = deferred<LibraryFont>();
    const { user } = await mountReady({ fonts: [KYLO(), RONIN()] }, (k) => { k.api.fontLibrary.setMeta.mockImplementationOnce(() => set.promise); });
    const heart = within(rowOf('Ronin')).getByRole('button', { name: 'Favourite Ronin' });
    expect(heart.getAttribute('aria-pressed')).toBe('false');
    await user.click(heart);
    expect(within(rowOf('Ronin')).getByRole('button', { name: 'Favourite Ronin' }).getAttribute('aria-pressed')).toBe('true');
    expect(k.api.fontLibrary.setMeta).toHaveBeenCalledWith('Ronin', { favourite: true });
    expect(rowOf('Ronin').getAttribute('aria-selected')).toBe('false');
    expect(rowOf('Kylo Ren').getAttribute('aria-selected')).toBe('true');
    set.resolve({ ...RONIN(), meta: { ...RONIN().meta, favourite: true } });
    await waitFor(() => expect(within(rowOf('Ronin')).getByRole('button', { name: 'Favourite Ronin' }).getAttribute('aria-pressed')).toBe('true'));
  });

  it('takes the heart off a favourite', async () => {
    const { user } = await mountReady({ fonts: [VADER()] });
    const heart = within(rowOf('Vader')).getByRole('button', { name: 'Favourite Vader' });
    expect(heart.getAttribute('aria-pressed')).toBe('true');
    await user.click(heart);
    expect(within(rowOf('Vader')).getByRole('button', { name: 'Favourite Vader' }).getAttribute('aria-pressed')).toBe('false');
    expect(k.api.fontLibrary.setMeta).toHaveBeenCalledWith('Vader', { favourite: false });
  });

  it('has a heart in the panel for the selected font too', async () => {
    const { user } = await mountReady({ fonts: [KYLO()] });
    const heart = within(panel()).getByRole('button', { name: 'Favourite Kylo Ren' });
    expect(heart.getAttribute('aria-pressed')).toBe('false');
    await user.click(heart);
    await waitFor(() => expect(within(panel()).getByRole('button', { name: 'Favourite Kylo Ren' }).getAttribute('aria-pressed')).toBe('true'));
    expect(k.api.fontLibrary.setMeta).toHaveBeenCalledWith('Kylo_Ren', { favourite: true });
    expect(within(rowOf('Kylo Ren')).getByRole('button', { name: 'Favourite Kylo Ren' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('puts the heart back and says why when main refuses to add a favourite', async () => {
    const { user } = await mountReady({ fonts: [RONIN()] }, (k) => { k.api.fontLibrary.setMeta.mockRejectedValue(remoteError('fontLibrary:setMeta', 'The library file is locked.')); });
    await user.click(within(rowOf('Ronin')).getByRole('button', { name: 'Favourite Ronin' }));
    expect(await screen.findByText(holding('Could not add the font to your favourites: The library file is locked.'))).toBeTruthy();
    expect(within(rowOf('Ronin')).getByRole('button', { name: 'Favourite Ronin' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('puts the heart back and says why when main refuses to take a favourite off', async () => {
    const { user } = await mountReady({ fonts: [VADER()] }, (k) => { k.api.fontLibrary.setMeta.mockRejectedValue(remoteError('fontLibrary:setMeta', 'The library file is locked.')); });
    await user.click(within(rowOf('Vader')).getByRole('button', { name: 'Favourite Vader' }));
    expect(await screen.findByText(holding('Could not take the font off your favourites: The library file is locked.'))).toBeTruthy();
    expect(within(rowOf('Vader')).getByRole('button', { name: 'Favourite Vader' }).getAttribute('aria-pressed')).toBe('true');
  });
});

// ---- 6. The selected font ----

describe('the selected font', () => {
  it('heads the panel with the name, the maker, the bundle and the folder', async () => {
    await mountReady({ fonts: [KYLO()] });
    expect(within(panel()).getByRole('heading', { name: 'Kylo Ren' })).toBeTruthy();
    expect(within(panel()).getByText(holding('by Forge · Sequel Set · folder Kylo_Ren'))).toBeTruthy();
  });

  it('leaves out a maker and a bundle that are not set', async () => {
    await mountReady({ fonts: [libFont('Plain')] });
    const line = within(panel()).getByText(holding('folder Plain'));
    expect(norm(line.textContent)).not.toMatch(/\bby\b/);
    expect(norm(line.textContent)).not.toMatch(/^·|· ·/);
  });

  it('saves the name, maker, bundle and notes on leaving each field', async () => {
    const { user } = await mountReady({ fonts: [KYLO()] });
    const field = (n: string) => within(panel()).getByLabelText(n);
    await user.clear(field('Font name')); await user.type(field('Font name'), 'Ben Solo'); await user.tab();
    await waitFor(() => expect(k.api.fontLibrary.setMeta).toHaveBeenLastCalledWith('Kylo_Ren', { name: 'Ben Solo' }));
    await user.clear(field('Font maker')); await user.type(field('Font maker'), 'Kyberworks'); await user.tab();
    await waitFor(() => expect(k.api.fontLibrary.setMeta).toHaveBeenLastCalledWith('Kylo_Ren', { maker: 'Kyberworks' }));
    await user.clear(field('Bundle the font came in')); await user.type(field('Bundle the font came in'), '  Dark Side Set  '); await user.tab();
    await waitFor(() => expect(k.api.fontLibrary.setMeta).toHaveBeenLastCalledWith('Kylo_Ren', { bundle: 'Dark Side Set' }));
    await user.clear(field('Notes about the font')); await user.type(field('Notes about the font'), 'Bought 2026'); await user.tab();
    await waitFor(() => expect(k.api.fontLibrary.setMeta).toHaveBeenLastCalledWith('Kylo_Ren', { notes: 'Bought 2026' }));
    expect(k.api.fontLibrary.setMeta).toHaveBeenCalledTimes(4);
  });

  it('sends nothing when a field is left unchanged', async () => {
    const { user } = await mountReady({ fonts: [KYLO()] });
    for (const n of ['Font name', 'Font maker', 'Bundle the font came in', 'Notes about the font']) {
      await user.click(within(panel()).getByLabelText(n));
      await user.tab();
    }
    await new Promise((r) => setTimeout(r, 20));
    expect(k.api.fontLibrary.setMeta).not.toHaveBeenCalled();
  });

  it('shows why when main refuses a change', async () => {
    const { user } = await mountReady({ fonts: [KYLO()] }, (k) => { k.api.fontLibrary.setMeta.mockRejectedValue(remoteError('fontLibrary:setMeta', 'The name is too long.')); });
    const name = within(panel()).getByRole('textbox', { name: 'Font name' });
    await user.clear(name); await user.type(name, 'X'); await user.tab();
    expect(await screen.findByText(holding('The name is too long.'))).toBeTruthy();
  });

  it('asks for the maker before a logo', async () => {
    await mountReady({ fonts: [libFont('Plain')] });
    expect(within(panel()).getByText(holding('Name the maker first.'))).toBeTruthy();
    expect(within(panel()).queryByRole('button', { name: /^Add a logo/ })).toBeNull();
  });

  it('offers to add a logo for a maker who has none', async () => {
    const { user } = await mountReady({ fonts: [KYLO()] });
    const add = within(panel()).getByRole('button', { name: /^Add a logo/ });
    // 'Remove' here means the logo's; the font's own Remove (to the recycle bin) is another button.
    expect(within(panel()).queryAllByRole('button', { name: /^Remove$/ }).filter((b) => !/recycle/i.test(b.title))).toHaveLength(0);
    expect(within(panel()).queryByRole('button', { name: /^Change$/ })).toBeNull();
    await user.click(add);
    await waitFor(() => expect(k.api.contributors.setLogo).toHaveBeenCalledWith('Forge'));
  });

  it('offers to change or remove a logo the owner set', async () => {
    const { user } = await mountReady({ fonts: [KYLO()], contributors: [{ name: 'Forge', logo: 'data:image/png;base64,AAAA', url: null }] });
    await waitFor(() => expect(within(panel()).getByRole('button', { name: /^Change/ })).toBeTruthy());
    expect(within(panel()).queryByRole('button', { name: /^Add a logo/ })).toBeNull();
    const removes = within(panel()).getAllByRole('button', { name: /^Remove/ }).filter((b) => norm(b.textContent) === 'Remove' && !/recycle/i.test(b.title));
    expect(removes).toHaveLength(1);
    await user.click(removes[0]);
    await waitFor(() => expect(k.api.contributors.clearLogo).toHaveBeenCalledWith('Forge'));
  });

  it('says what the font supports', async () => {
    await mountReady({ fonts: [KYLO()] });
    const p = norm(panel().textContent);
    expect(p).toContain('What it supports');
    expect(p).toContain('Polyphonic');
    expect(p).toContain('SmoothSwing');
    expect(p).toContain('1 track');
    expect(p).toContain('40 sounds · 5 MB');
    expect(within(panel()).getByText(holding('Special effects: blaster, stab.'))).toBeTruthy();
  });

  it('says when a font has no special effects, and counts tracks in the plural', async () => {
    await mountReady({ fonts: [libFont('Plain', { type: 'monophonic', tracks: 3, files: 12 })] });
    expect(within(panel()).getByText(holding('No special effects beyond hum, ignition, retraction, swing and clash.'))).toBeTruthy();
    expect(norm(panel().textContent)).toContain('3 tracks');
    expect(norm(panel().textContent)).toContain('12 sounds · 5 MB');
    expect(norm(panel().textContent)).toContain('Monophonic');
  });

  it('shows each issue the check found', async () => {
    await mountReady({ fonts: [libFont('Plain', { issues: ['hum01.wav is 22 kHz; ProffieOS plays 44.1 kHz.', 'clsh02.wav is stereo.'] })] });
    expect(within(panel()).getByText(holding('hum01.wav is 22 kHz; ProffieOS plays 44.1 kHz.'))).toBeTruthy();
    expect(within(panel()).getByText(holding('clsh02.wav is stereo.'))).toBeTruthy();
  });

  it('says where the font was added from when known', async () => {
    await mountReady({ fonts: [KYLO(), libFont('Plain')] });
    expect(within(panel()).getByText(holding('Added from kylo.zip.'))).toBeTruthy();
    plainClick('Plain');
    await within(panel()).findByRole('heading', { name: 'Plain' });
    expect(within(panel()).queryByText(/Added from/)).toBeNull();
  });

  it('opens the demo room with the font, its folder, and the library folder', async () => {
    const { user } = await mountReady({ fonts: [KYLO()] });
    await user.click(within(panel()).getByRole('button', { name: /^Demo room/ }));
    expect(onDemo).toHaveBeenCalledWith('Kylo_Ren');
    await user.click(within(panel()).getByRole('button', { name: /^Show files/ }));
    expect(k.api.fontLibrary.open).toHaveBeenLastCalledWith('Kylo_Ren');
    await user.click(within(libraryTable()).getByRole('button', { name: /^Open$/ }));
    expect(k.api.fontLibrary.open).toHaveBeenCalledTimes(2);
    expect(k.api.fontLibrary.open.mock.calls[1][0]).toBeUndefined();
  });
});

// ---- 7. Listening ----

describe('listening', () => {
  const effectGroups = () => within(panel()).queryAllByRole('button').filter((b) => b.hasAttribute('aria-expanded'));
  const withSounds = (k: KApi) => {
    const f = k.state.fonts[0];
    k.state.details[f.folder] = detailOf(f, [
      sound('clsh01.wav', 'clash'), sound('zap01.wav', 'zap'), sound('hum01.wav', 'hum'), sound('hum02.wav', 'hum'),
      sound('boot.wav', 'boot'), sound('font.wav', 'font name'), sound('out01.wav', 'ignition'), sound('in01.wav', 'retraction'),
      sound('swng01.wav', 'swing'), sound('swingl1.wav', 'smoothswing'), sound('blst01.wav', 'blaster'),
    ], [sound('tracks/theme.wav', 'track', 65), sound('tracks/short.wav', 'track', 42)]);
  };

  it('groups the sounds by effect in the order a saber plays them, others after in name order, with counts', async () => {
    await mountReady({ fonts: [KYLO()] }, withSounds);
    await waitFor(() => expect(effectGroups().length).toBeGreaterThan(0));
    const names = effectGroups().map((b) => norm(b.textContent));
    const order = ['font name', 'boot', 'ignition', 'hum', 'retraction', 'swing', 'smoothswing', 'clash', 'blaster', 'zap'];
    expect(names).toHaveLength(order.length);
    names.forEach((n, i) => expect(n.startsWith(order[i])).toBe(true));
    expect(names[3]).toMatch(/2$/);
    expect(names[0]).toMatch(/1$/);
  });

  it('says it is reading the sounds until the font\'s details answer', async () => {
    const d = deferred<ReturnType<typeof detailOf>>();
    await mountReady({ fonts: [KYLO()] }, (k) => { k.api.fontLibrary.detail.mockImplementation(() => d.promise); });
    expect(within(panel()).getByText(holding('Reading the font\'s sounds…'))).toBeTruthy();
    d.resolve(detailOf(KYLO(), [sound('hum01.wav', 'hum')]));
    await waitFor(() => expect(within(panel()).queryByText(/Reading the font's sounds/)).toBeNull());
  });

  it('lists a group\'s sounds when it is opened', async () => {
    const { user } = await mountReady({ fonts: [KYLO()] }, withSounds);
    await waitFor(() => expect(effectGroups().length).toBeGreaterThan(0));
    expect(within(panel()).queryByRole('button', { name: 'Play hum01.wav' })).toBeNull();
    await user.click(effectGroups()[3]);
    expect(within(panel()).getByRole('button', { name: 'Play hum01.wav' })).toBeTruthy();
    expect(within(panel()).getByRole('button', { name: 'Play hum02.wav' })).toBeTruthy();
  });

  it('plays a sound, offers to stop it, and stops it without reading it again', async () => {
    const { user } = await mountReady({ fonts: [KYLO()] }, withSounds);
    await waitFor(() => expect(effectGroups().length).toBeGreaterThan(0));
    await user.click(effectGroups()[3]);
    await user.click(within(panel()).getByRole('button', { name: 'Play hum01.wav' }));
    expect(k.api.fontLibrary.readSound).toHaveBeenCalledWith('Kylo_Ren', 'hum01.wav');
    const stop = await within(panel()).findByRole('button', { name: 'Stop hum01.wav' });
    expect(within(panel()).getByRole('button', { name: /^Stop$/ })).toBeTruthy();
    await user.click(stop);
    expect(await within(panel()).findByRole('button', { name: 'Play hum01.wav' })).toBeTruthy();
    expect(k.api.fontLibrary.readSound).toHaveBeenCalledTimes(1);
    expect(within(panel()).queryByRole('button', { name: /^Stop$/ })).toBeNull();
  });

  it('stops with the Stop beside Sounds', async () => {
    const { user } = await mountReady({ fonts: [KYLO()] }, withSounds);
    await waitFor(() => expect(effectGroups().length).toBeGreaterThan(0));
    await user.click(effectGroups()[3]);
    await user.click(within(panel()).getByRole('button', { name: 'Play hum02.wav' }));
    await user.click(await within(panel()).findByRole('button', { name: /^Stop$/ }));
    expect(await within(panel()).findByRole('button', { name: 'Play hum02.wav' })).toBeTruthy();
  });

  it('goes back to Play when the sound ends', async () => {
    const { user } = await mountReady({ fonts: [KYLO()] }, withSounds);
    await waitFor(() => expect(effectGroups().length).toBeGreaterThan(0));
    await user.click(effectGroups()[3]);
    await user.click(within(panel()).getByRole('button', { name: 'Play hum01.wav' }));
    await within(panel()).findByRole('button', { name: 'Stop hum01.wav' });
    await waitFor(() => expect(sources.at(-1)?.onended).toBeTypeOf('function'));
    sources.at(-1)!.onended!();
    expect(await within(panel()).findByRole('button', { name: 'Play hum01.wav' })).toBeTruthy();
  });

  it('plays one of a group\'s sounds from the group\'s own button', async () => {
    const { user } = await mountReady({ fonts: [KYLO()] }, withSounds);
    await user.click(await within(panel()).findByRole('button', { name: 'Play a hum sound' }));
    await waitFor(() => expect(k.api.fontLibrary.readSound).toHaveBeenCalledTimes(1));
    expect(['hum01.wav', 'hum02.wav']).toContain(k.api.fontLibrary.readSound.mock.calls[0][1]);
    expect(await within(panel()).findByRole('button', { name: 'Stop hum sound' })).toBeTruthy();
  });

  it('stops the first sound when another starts', async () => {
    const { user } = await mountReady({ fonts: [KYLO()] }, withSounds);
    await waitFor(() => expect(effectGroups().length).toBeGreaterThan(0));
    await user.click(effectGroups()[3]);
    await user.click(within(panel()).getByRole('button', { name: 'Play hum01.wav' }));
    await within(panel()).findByRole('button', { name: 'Stop hum01.wav' });
    const first = sources.at(-1)!;
    await user.click(within(panel()).getByRole('button', { name: 'Play hum02.wav' }));
    expect(await within(panel()).findByRole('button', { name: 'Stop hum02.wav' })).toBeTruthy();
    expect(within(panel()).getByRole('button', { name: 'Play hum01.wav' })).toBeTruthy();
    expect(first.stop).toHaveBeenCalled();
  });

  it('says why a sound could not be played', async () => {
    const { user } = await mountReady({ fonts: [KYLO()] }, (k) => {
      withSounds(k);
      k.api.fontLibrary.readSound.mockRejectedValue(remoteError('fontLibrary:readSound', 'The file is missing.'));
    });
    await waitFor(() => expect(effectGroups().length).toBeGreaterThan(0));
    await user.click(effectGroups()[3]);
    await user.click(within(panel()).getByRole('button', { name: 'Play hum01.wav' }));
    expect(await screen.findByText(holding('Could not play hum01.wav: The file is missing.'))).toBeTruthy();
    await user.click(within(panel()).getByRole('button', { name: 'Play a clash sound' }));
    expect(await screen.findByText(holding('Could not play: The file is missing.'))).toBeTruthy();
  });

  it('lists the tracks with their names and lengths, and how a preset names them', async () => {
    const { user } = await mountReady({ fonts: [KYLO()] }, withSounds);
    const play = await within(panel()).findByRole('button', { name: 'Play tracks/theme.wav' });
    expect(within(panel()).getByRole('button', { name: 'Play tracks/short.wav' })).toBeTruthy();
    expect(within(panel()).getByText('theme.wav')).toBeTruthy();
    expect(within(panel()).getByText('short.wav')).toBeTruthy();
    expect(within(panel()).getByText('1:05')).toBeTruthy();
    expect(within(panel()).getByText('42.0 s')).toBeTruthy();
    expect(within(panel()).getByText(holding('On the card a preset names these as Kylo_Ren/tracks/theme.wav'))).toBeTruthy();
    await user.click(play);
    await waitFor(() => expect(k.api.fontLibrary.readSound).toHaveBeenCalledWith('Kylo_Ren', 'tracks/theme.wav'));
    expect(await within(panel()).findByRole('button', { name: 'Stop tracks/theme.wav' })).toBeTruthy();
  });
});

// ---- 8. Copying one font to the card ----

describe('copying one font to the card', () => {
  const copyButton = () => within(panel()).getAllByRole('button').find((b) => /card|Looking for a card|No card|Live › Card|Really replace/.test(norm(b.textContent)) && !/Replace it/.test(norm(b.textContent)))!;

  it('says it is looking for a card while the look is under way', async () => {
    const look = deferred<Awaited<ReturnType<KApi['api']['sd']['look']>>>();
    await mountReady({ fonts: [KYLO()] }, (k) => { k.api.sd.look.mockImplementation(() => look.promise); });
    await waitFor(() => expect(norm(copyButton().textContent)).toBe('Looking for a card…'));
    expect((copyButton() as HTMLButtonElement).disabled).toBe(true);
    look.resolve({ answered: true, cards: [cardInfo()], ms: 1 });
    await waitFor(() => expect(norm(copyButton().textContent)).toBe('Copy to card E:\\'));
    expect((copyButton() as HTMLButtonElement).disabled).toBe(false);
  });

  it('says there is no card when none is in', async () => {
    await mountReady({ fonts: [KYLO()], cards: [] });
    await waitFor(() => expect(norm(copyButton().textContent)).toBe('No card'));
    expect((copyButton() as HTMLButtonElement).disabled).toBe(true);
  });

  it('sends the owner to Live › Card when several cards are in and none was chosen', async () => {
    await mountReady({ fonts: [KYLO()], cards: [cardInfo(), cardInfo({ root: 'F:\\', volumeId: '11112222', volumeSerial: '11112222' })] });
    await waitFor(() => expect(norm(copyButton().textContent)).toBe('Choose the card on Live › Card'));
    expect((copyButton() as HTMLButtonElement).disabled).toBe(true);
  });

  it('copies the font to the only card and then offers to replace it', async () => {
    const { user } = await mountReady({ fonts: [KYLO()] });
    await waitFor(() => expect(norm(copyButton().textContent)).toBe('Copy to card E:\\'));
    expect(k.api.sd.hasFolder).toHaveBeenCalledWith('E:\\', 'Kylo_Ren');
    await user.click(copyButton());
    await waitFor(() => expect(k.api.fontLibrary.copyToCard).toHaveBeenCalledWith('Kylo_Ren', 'E:\\', false, '5A1C3F0E'));
    expect(await screen.findByText(holding('Copied to the card at E:\\ as Kylo_Ren (40 sounds).'))).toBeTruthy();
    await waitFor(() => expect(norm(copyButton().textContent)).toBe('Replace on card E:\\'));
  });

  it('offers to replace a font already on the card, and wants a second press', async () => {
    const { user } = await mountReady({ fonts: [KYLO()], onCard: new Set(['Kylo_Ren']) });
    await waitFor(() => expect(norm(copyButton().textContent)).toBe('Replace on card E:\\'));
    await user.click(copyButton());
    expect(k.api.fontLibrary.copyToCard).not.toHaveBeenCalled();
    await waitFor(() => expect(norm(copyButton().textContent)).toBe('Really replace Kylo_Ren?'));
    await user.click(copyButton());
    await waitFor(() => expect(k.api.fontLibrary.copyToCard).toHaveBeenCalledWith('Kylo_Ren', 'E:\\', true, '5A1C3F0E'));
    expect(await screen.findByText(holding('Replaced on the card at E:\\'))).toBeTruthy();
  });

  it('offers "Replace it" when main says the font is already on the card', async () => {
    const { user } = await mountReady({ fonts: [KYLO()] }, (k) => {
      k.api.fontLibrary.copyToCard.mockRejectedValueOnce(remoteError('fontLibrary:copyToCard', 'Kylo_Ren is already on the card.'));
    });
    await waitFor(() => expect(norm(copyButton().textContent)).toBe('Copy to card E:\\'));
    await user.click(copyButton());
    expect(await screen.findByText(holding('Kylo_Ren is already on the card.'))).toBeTruthy();
    for (let i = 0; i < 2 && k.api.fontLibrary.copyToCard.mock.calls.length < 2; i++) {
      await user.click(screen.getByRole('button', { name: /Replace it/ }));
      await new Promise((r) => setTimeout(r, 10));
    }
    await waitFor(() => expect(k.api.fontLibrary.copyToCard).toHaveBeenCalledTimes(2));
    expect(k.api.fontLibrary.copyToCard).toHaveBeenLastCalledWith('Kylo_Ren', 'E:\\', true, '5A1C3F0E');
  });

  it('wants a confirming press on "Replace it" before replacing', async () => {
    const { user } = await mountReady({ fonts: [KYLO()] }, (k) => {
      k.api.fontLibrary.copyToCard.mockRejectedValueOnce(remoteError('fontLibrary:copyToCard', 'Kylo_Ren is already on the card.'));
    });
    await waitFor(() => expect(norm(copyButton().textContent)).toBe('Copy to card E:\\'));
    await user.click(copyButton());
    await user.click(await screen.findByRole('button', { name: /Replace it/ }));
    await new Promise((r) => setTimeout(r, 10));
    expect(k.api.fontLibrary.copyToCard).toHaveBeenCalledTimes(1);
  });

  it('shows any other refusal as it is, with no "Replace it"', async () => {
    const { user } = await mountReady({ fonts: [KYLO()] }, (k) => {
      k.api.fontLibrary.copyToCard.mockRejectedValue(remoteError('fontLibrary:copyToCard', 'The card is full.'));
    });
    await waitFor(() => expect(norm(copyButton().textContent)).toBe('Copy to card E:\\'));
    await user.click(copyButton());
    expect(await screen.findByText(holding('The card is full.'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Replace it/ })).toBeNull();
  });

  for (const fs of ['exFAT', 'NTFS']) {
    it(`asks before copying to a card formatted ${fs}, and copies on "Copy anyway"`, async () => {
      const { user } = await mountReady({ fonts: [KYLO()], cards: [cardInfo({ fileSystem: fs })] });
      await waitFor(() => expect(norm(copyButton().textContent)).toBe('Copy to card E:\\'));
      await user.click(copyButton());
      expect(await screen.findByText(holding(copyAnywayQuestion('Kylo Ren', 'E:\\', fs)))).toBeTruthy();
      expect(k.api.fontLibrary.copyToCard).not.toHaveBeenCalled();
      await user.click(screen.getByRole('button', { name: 'Copy anyway' }));
      await waitFor(() => expect(k.api.fontLibrary.copyToCard).toHaveBeenCalledWith('Kylo_Ren', 'E:\\', false, '5A1C3F0E'));
    });
  }

  it('copies nothing when the owner cancels the file system question', async () => {
    const { user } = await mountReady({ fonts: [KYLO()], cards: [cardInfo({ fileSystem: 'exFAT' })] });
    await waitFor(() => expect(norm(copyButton().textContent)).toBe('Copy to card E:\\'));
    await user.click(copyButton());
    await screen.findByText(holding(copyAnywayQuestion('Kylo Ren', 'E:\\', 'exFAT')));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByText(holding(copyAnywayQuestion('Kylo Ren', 'E:\\', 'exFAT')))).toBeNull());
    expect(k.api.fontLibrary.copyToCard).not.toHaveBeenCalled();
  });
});

// ---- 9. Several fonts ----

describe('several fonts at once', () => {
  const five = () => [
    libFont('Alpha', { favourite: true }), libFont('Bravo'), libFont('Charlie'), libFont('Delta', { maker: 'Zeta' }), libFont('Echo'),
  ];

  it('adds and removes rows with Ctrl+click', async () => {
    const all = five();
    await mountReady({ fonts: all });
    ctrlClick('Charlie');
    expect(selectedNames(all)).toEqual(['Alpha', 'Charlie']);
    ctrlClick('Echo');
    expect(selectedNames(all)).toEqual(['Alpha', 'Charlie', 'Echo']);
    ctrlClick('Charlie');
    expect(selectedNames(all)).toEqual(['Alpha', 'Echo']);
  });

  it('selects a range with Shift+click from the last one clicked', async () => {
    const all = five();
    await mountReady({ fonts: all });
    plainClick('Bravo');
    shiftClick('Delta');
    expect(selectedNames(all)).toEqual(['Bravo', 'Charlie', 'Delta']);
  });

  it('selects every row shown with Ctrl+A, and goes back to one with Escape', async () => {
    const all = five();
    await mountReady({ fonts: all });
    fireEvent.keyDown(document.body, { key: 'a', ctrlKey: true });
    await waitFor(() => expect(selectedNames(all)).toHaveLength(5));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() => expect(selectedNames(all)).toHaveLength(1));
  });

  it('leaves Ctrl+A to a field being typed in', async () => {
    const all = five();
    await mountReady({ fonts: all });
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Search fonts' }), { key: 'a', ctrlKey: true });
    await new Promise((r) => setTimeout(r, 10));
    expect(selectedNames(all)).toHaveLength(1);
  });

  it('never selects fonts a search hides', async () => {
    const all = five();
    const { user } = await mountReady({ fonts: all });
    await user.type(screen.getByRole('textbox', { name: 'Search fonts' }), 'ha');
    expect(shownNames(all)).toEqual(['Alpha', 'Charlie']);
    fireEvent.keyDown(document.body, { key: 'a', ctrlKey: true });
    await waitFor(() => expect(within(panel()).getByText(holding('2 fonts selected'))).toBeTruthy());
    await user.clear(screen.getByRole('textbox', { name: 'Search fonts' }));
    expect(selectedNames(all)).toEqual(['Alpha', 'Charlie']);
  });

  it('never selects fonts in a folded group', async () => {
    const all = five();
    const { user } = await mountReady({ fonts: all });
    await user.click(button('By maker', screen.getByRole('group', { name: 'Group fonts by' })));
    await user.click(headingOf(/Zeta/));
    fireEvent.keyDown(document.body, { key: 'a', ctrlKey: true });
    await waitFor(() => expect(within(panel()).getByText(holding('4 fonts selected'))).toBeTruthy());
    await user.click(headingOf(/Zeta/));
    expect(selectedNames(all)).not.toContain('Delta');
  });

  it('says how many are selected, their size and favourites, and lists them', async () => {
    const all = five();
    await mountReady({ fonts: all });
    ctrlClick('Bravo'); ctrlClick('Charlie');
    const p = norm(panel().textContent);
    expect(p).toContain('3 fonts selected');
    expect(p).toContain('15 MB');
    expect(p).toMatch(/1 (is a )?favourite/);
    for (const n of ['Alpha', 'Bravo', 'Charlie']) expect(within(panel()).getAllByText(holding(n)).length).toBeGreaterThan(0);
  });

  it('copies the selected fonts to the card, leaving those already there, and reports each', async () => {
    const all = five();
    const { user } = await mountReady({ fonts: all, onCard: new Set(['Bravo']) }, (k) => {
      k.api.fontLibrary.copyToCard.mockImplementation(async (folder: string, root: string) => {
        if (folder === 'Charlie') throw remoteError('fontLibrary:copyToCard', 'The card is full.');
        k.state.onCard.add(folder);
        return { name: folder, path: `${root}${folder}`, report: { files: 40, bytes: 1, type: 'polyphonic', effects: {}, issues: [] } };
      });
    });
    ctrlClick('Bravo'); ctrlClick('Charlie'); ctrlClick('Delta');
    await user.click(await within(panel()).findByRole('button', { name: 'Copy 4 to card E:\\' }));
    const report = await screen.findByRole('status');
    // A font already on the card is "not copied" (the spec's words), as is the refused one.
    await waitFor(() => expect(norm(report.textContent)).toContain(bulkHeadline('Copied', 'not copied', [
      { name: 'Alpha', ok: true, text: '' }, { name: 'Bravo', ok: false, text: '' }, { name: 'Charlie', ok: false, text: '' }, { name: 'Delta', ok: true, text: '' },
    ]).text));
    const calls = k.api.fontLibrary.copyToCard.mock.calls.map((c) => c[0]);
    expect(calls.sort()).toEqual(['Alpha', 'Charlie', 'Delta']);
    for (const c of k.api.fontLibrary.copyToCard.mock.calls) expect(c.slice(1)).toEqual(['E:\\', false, '5A1C3F0E']);
    const text = norm(report.textContent);
    expect(text).toContain('Already on the card. Left as it is.');
    expect(text).toContain('Copied to the card (40 sounds).');
    expect(text).toContain('The card is full.');
    await user.click(within(report).getByRole('button', { name: 'Close this report' }));
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
  });

  it('heads the copy report "Copied 2 fonts." when all go', async () => {
    const all = five();
    const { user } = await mountReady({ fonts: all });
    ctrlClick('Bravo');
    await user.click(await within(panel()).findByRole('button', { name: 'Copy 2 to card E:\\' }));
    const report = await screen.findByRole('status');
    await waitFor(() => expect(norm(report.textContent)).toContain('Copied 2 fonts.'));
  });

  it('heads the copy report "Copied 1 of 2 fonts. 1 not copied." when one fails', async () => {
    const all = five();
    const { user } = await mountReady({ fonts: all }, (k) => {
      k.api.fontLibrary.copyToCard.mockImplementation(async (folder: string, root: string) => {
        if (folder === 'Bravo') throw remoteError('fontLibrary:copyToCard', 'The card is full.');
        return { name: folder, path: `${root}${folder}`, report: { files: 40, bytes: 1, type: 'polyphonic', effects: {}, issues: [] } };
      });
    });
    ctrlClick('Bravo');
    await user.click(await within(panel()).findByRole('button', { name: 'Copy 2 to card E:\\' }));
    const report = await screen.findByRole('status');
    await waitFor(() => expect(norm(report.textContent)).toContain('Copied 1 of 2 fonts. 1 not copied.'));
  });

  it('asks before copying several to a card a saber cannot read', async () => {
    const all = five();
    const { user } = await mountReady({ fonts: all, cards: [cardInfo({ fileSystem: 'NTFS' })] });
    ctrlClick('Bravo');
    await user.click(await within(panel()).findByRole('button', { name: 'Copy 2 to card E:\\' }));
    expect(await screen.findByRole('button', { name: 'Copy anyway' })).toBeTruthy();
    expect(k.api.fontLibrary.copyToCard).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Copy anyway' }));
    await waitFor(() => expect(k.api.fontLibrary.copyToCard).toHaveBeenCalledTimes(2));
  });

  it('asks before removing several, and removes nothing on Cancel', async () => {
    const all = five();
    const { user } = await mountReady({ fonts: all });
    ctrlClick('Bravo');
    await user.click(within(panel()).getByRole('button', { name: 'Remove 2' }));
    const alert = await screen.findByRole('alert');
    expect(norm(alert.textContent)).toContain('Remove 2 fonts from the library? Their folders go to the recycle bin, so you can put them back from there.');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByText(/Remove 2 fonts from the library/)).toBeNull());
    expect(k.api.fontLibrary.remove).not.toHaveBeenCalled();
  });

  it('removes the selected fonts, reports it, and reads the list again', async () => {
    const all = five();
    const { user } = await mountReady({ fonts: all });
    ctrlClick('Bravo');
    const lists = k.api.fontLibrary.list.mock.calls.length;
    await user.click(within(panel()).getByRole('button', { name: 'Remove 2' }));
    await user.click(await screen.findByRole('button', { name: 'Yes, remove 2' }));
    await waitFor(() => expect(k.api.fontLibrary.remove).toHaveBeenCalledTimes(2));
    expect(k.api.fontLibrary.remove.mock.calls.map((c) => c[0]).sort()).toEqual(['Alpha', 'Bravo']);
    expect(await screen.findByText(holding('Removed 2 fonts.'))).toBeTruthy();
    await waitFor(() => expect(k.api.fontLibrary.list.mock.calls.length).toBeGreaterThan(lists));
    await waitFor(() => expect(shownNames(all)).toEqual(['Charlie', 'Delta', 'Echo']));
  });

  it('says how many could not be removed', async () => {
    const all = five();
    const { user } = await mountReady({ fonts: all }, (k) => {
      k.api.fontLibrary.remove.mockImplementation(async (folder: string) => {
        if (folder === 'Bravo') throw remoteError('fontLibrary:remove', 'The folder is in use.');
        k.state.fonts = k.state.fonts.filter((f) => f.folder !== folder);
      });
    });
    ctrlClick('Bravo');
    await user.click(within(panel()).getByRole('button', { name: 'Remove 2' }));
    await user.click(await screen.findByRole('button', { name: 'Yes, remove 2' }));
    expect(await screen.findByText(holding('Removed 1 of 2 fonts.'))).toBeTruthy();
  });

  it('closes an open remove question when the selection changes', async () => {
    const all = five();
    const { user } = await mountReady({ fonts: all });
    ctrlClick('Bravo');
    await user.click(within(panel()).getByRole('button', { name: 'Remove 2' }));
    await screen.findByRole('button', { name: 'Yes, remove 2' });
    ctrlClick('Charlie');
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Yes, remove/ })).toBeNull());
    expect(k.api.fontLibrary.remove).not.toHaveBeenCalled();
  });

  it('closes an open copy-anyway question when the selection changes', async () => {
    const all = five();
    const { user } = await mountReady({ fonts: all, cards: [cardInfo({ fileSystem: 'exFAT' })] });
    ctrlClick('Bravo');
    await user.click(await within(panel()).findByRole('button', { name: 'Copy 2 to card E:\\' }));
    await screen.findByRole('button', { name: 'Copy anyway' });
    ctrlClick('Charlie');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Copy anyway' })).toBeNull());
  });

  it('hearts only the selected fonts that are not favourites yet', async () => {
    const all = five();
    const { user } = await mountReady({ fonts: all });
    ctrlClick('Bravo'); ctrlClick('Charlie');
    const fav = within(panel()).getByRole('button', { name: 'Favourite all 3' });
    expect(fav.getAttribute('aria-pressed')).not.toBe('true');
    await user.click(fav);
    await waitFor(() => expect(k.api.fontLibrary.setMeta).toHaveBeenCalledTimes(2));
    expect(k.api.fontLibrary.setMeta).toHaveBeenCalledWith('Bravo', { favourite: true });
    expect(k.api.fontLibrary.setMeta).toHaveBeenCalledWith('Charlie', { favourite: true });
    const unfav = await within(panel()).findByRole('button', { name: 'Unfavourite 3' });
    expect(unfav.getAttribute('aria-pressed')).toBe('true');
  });

  it('takes every selected font off the favourites when all are', async () => {
    const all = [libFont('Alpha', { favourite: true }), libFont('Bravo', { favourite: true }), libFont('Charlie')];
    const { user } = await mountReady({ fonts: all });
    ctrlClick('Bravo');
    const unfav = within(panel()).getByRole('button', { name: 'Unfavourite 2' });
    expect(unfav.getAttribute('aria-pressed')).toBe('true');
    await user.click(unfav);
    await waitFor(() => expect(k.api.fontLibrary.setMeta).toHaveBeenCalledTimes(2));
    expect(k.api.fontLibrary.setMeta).toHaveBeenCalledWith('Alpha', { favourite: false });
    expect(k.api.fontLibrary.setMeta).toHaveBeenCalledWith('Bravo', { favourite: false });
  });

  it('exports the selected fonts as one file', async () => {
    const all = five();
    const { user } = await mountReady({ fonts: all });
    ctrlClick('Charlie'); ctrlClick('Echo');
    await user.click(within(panel()).getByRole('button', { name: /^Export 3/ }));
    expect(await screen.findByText(holding('Export the 3 selected fonts as one file,'))).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /^Choose where to save/ }));
    await waitFor(() => expect(k.api.fontLibrary.exportPack).toHaveBeenCalledTimes(1));
    expect([...(k.api.fontLibrary.exportPack.mock.calls[0][0]?.folders ?? [])].sort()).toEqual(['Alpha', 'Charlie', 'Echo']);
  });

  it('goes back to one font with Clear', async () => {
    const all = five();
    const { user } = await mountReady({ fonts: all });
    ctrlClick('Bravo'); ctrlClick('Charlie');
    await user.click(within(panel()).getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(selectedNames(all)).toHaveLength(1));
    expect(within(panel()).queryByText(/fonts selected/)).toBeNull();
  });
});

// ---- 10. Export ----

describe('export', () => {
  const three = () => [libFont('Alpha'), libFont('Bravo'), libFont('Charlie')];
  const open = async (user: ReturnType<typeof userEvent.setup>) => { await user.click(button(/^Export all/)); };
  const pass1 = () => screen.getByLabelText('Passphrase for the export, optional') as HTMLInputElement;
  const pass2 = () => screen.getByLabelText('The passphrase again') as HTMLInputElement;
  const save = () => screen.getByRole('button', { name: /^Choose where to save/ }) as HTMLButtonElement;

  it('opens a form to export every font', async () => {
    const { user } = await mountReady({ fonts: three() });
    await open(user);
    const form = screen.getByRole('form', { name: 'Export fonts' });
    expect(within(form).getByText(holding('Export all 3 fonts as one file,'))).toBeTruthy();
  });

  it('words the form for one font when the selected font is exported on its own', async () => {
    const { user } = await mountReady({ fonts: [KYLO(), RONIN()] });
    await user.click(within(panel()).getByRole('button', { name: /^Export…/ }));
    const form = await screen.findByRole('form', { name: 'Export fonts' });
    expect(within(form).getByText(holding('Export Kylo Ren as one file, with its name, maker and notes, and the maker\'s logo and link.'))).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /^Choose where to save/ }));
    await waitFor(() => expect(k.api.fontLibrary.exportPack).toHaveBeenCalledTimes(1));
    expect(k.api.fontLibrary.exportPack.mock.calls[0][0]?.folders).toEqual(['Kylo_Ren']);
  });

  it('words the form for a library of one font', async () => {
    const { user } = await mountReady({ fonts: [KYLO()] });
    await open(user);
    expect(screen.getByText(holding('Export Kylo Ren as one file, with its name, maker and notes, and the maker\'s logo and link.'))).toBeTruthy();
  });

  it('wants the passphrase typed twice, the same both times', async () => {
    const { user } = await mountReady({ fonts: three() });
    await open(user);
    expect(pass2().disabled).toBe(true);
    expect(save().disabled).toBe(false);
    await user.type(pass1(), 'kyber');
    expect(pass2().disabled).toBe(false);
    expect(screen.getByText(holding('Keep the passphrase safe.'))).toBeTruthy();
    await user.type(pass2(), 'kyb3r');
    expect(screen.getByRole('alert').textContent).toContain('The two passphrases are not the same.');
    expect(save().disabled).toBe(true);
    await user.clear(pass2());
    await user.type(pass2(), 'kyber');
    expect(screen.queryByText(holding('The two passphrases are not the same.'))).toBeNull();
    expect(save().disabled).toBe(false);
  });

  it('exports every font with no passphrase and says where it went', async () => {
    const { user } = await mountReady({ fonts: three() }, (k) => {
      k.api.fontLibrary.exportPack.mockResolvedValue({ file: 'D:\\backup\\fonts.hwfonts', locked: false, fonts: 3, files: 120, bytes: 15_300_000 });
    });
    await open(user);
    await user.click(save());
    await waitFor(() => expect(k.api.fontLibrary.exportPack).toHaveBeenCalledTimes(1));
    const opts = k.api.fontLibrary.exportPack.mock.calls[0][0];
    expect(opts && 'passphrase' in opts).toBeFalsy();
    expect(opts && 'folders' in opts).toBeFalsy();
    expect(await screen.findByText(holding('Saved 3 fonts (15 MB of files) with their names, makers and notes to D:\\backup\\fonts.hwfonts. On the other computer, open Font library and press Add export file.'))).toBeTruthy();
  });

  it('locks the export with the passphrase and says so', async () => {
    const { user } = await mountReady({ fonts: three() }, (k) => {
      k.api.fontLibrary.exportPack.mockResolvedValue({ file: 'D:\\fonts.hwfonts', locked: true, fonts: 3, files: 120, bytes: 15_300_000 });
    });
    await open(user);
    await user.type(pass1(), 'kyber crystal');
    await user.type(pass2(), 'kyber crystal');
    await user.click(save());
    await waitFor(() => expect(k.api.fontLibrary.exportPack).toHaveBeenCalledWith({ passphrase: 'kyber crystal' }));
    expect(await screen.findByText(holding('Saved 3 fonts (15 MB of files) with their names, makers and notes to D:\\fonts.hwfonts. The file opens only with your passphrase. On the other computer, open Font library and press Add export file.'))).toBeTruthy();
  });

  it('words the result for one font', async () => {
    const { user } = await mountReady({ fonts: [KYLO()] }, (k) => {
      k.api.fontLibrary.exportPack.mockResolvedValue({ file: 'D:\\kylo.hwfonts', locked: false, fonts: 1, files: 40, bytes: 5_100_000 });
    });
    await open(user);
    await user.click(save());
    expect(await screen.findByText(holding('Saved 1 font (5 MB of files) with its name, maker and notes to D:\\kylo.hwfonts.'))).toBeTruthy();
  });

  it('says nothing when the owner cancels the save', async () => {
    const { user } = await mountReady({ fonts: three() });
    await open(user);
    await user.click(save());
    await waitFor(() => expect(k.api.fontLibrary.exportPack).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 10));
    expect(screen.queryByText(/^Saved /)).toBeNull();
    expect(screen.queryByText(holding('Saved'))).toBeNull();
  });

  it('shows why main refused the export', async () => {
    const { user } = await mountReady({ fonts: three() }, (k) => {
      k.api.fontLibrary.exportPack.mockRejectedValue(remoteError('fontLibrary:exportPack', 'There is not enough space on the disk.'));
    });
    await open(user);
    await user.click(save());
    expect(await screen.findByText(holding('There is not enough space on the disk.'))).toBeTruthy();
  });

  it('closes the form on Cancel and sends nothing', async () => {
    const { user } = await mountReady({ fonts: three() });
    await open(user);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByText(holding('Export all 3 fonts as one file,'))).toBeNull());
    expect(k.api.fontLibrary.exportPack).not.toHaveBeenCalled();
  });

  it('shows the progress while it works, with the buttons that start work disabled', async () => {
    const d = deferred<null>();
    const { user } = await mountReady({ fonts: three() }, (k) => { k.api.fontLibrary.exportPack.mockImplementation(() => d.promise); });
    await open(user);
    await user.click(save());
    expect(await screen.findByText(holding('Working…'))).toBeTruthy();
    expect((button(/Add package \(\.zip\)/) as HTMLButtonElement).disabled).toBe(true);
    expect((button(/^Add folder/) as HTMLButtonElement).disabled).toBe(true);
    expect((button(/^Add export file/) as HTMLButtonElement).disabled).toBe(true);
    k.say('Packing Alpha (1 of 3)');
    expect(await screen.findByText(holding('Packing Alpha (1 of 3)'))).toBeTruthy();
    d.resolve(null);
    await waitFor(() => expect((button(/^Add folder/) as HTMLButtonElement).disabled).toBe(false));
  });
});

// ---- 11. Adding ----

describe('adding fonts', () => {
  const added = (k: KApi, folders: string[]): ImportResult => {
    for (const f of folders) k.state.fonts.push(libFont(f));
    return { added: folders, skipped: [] };
  };

  for (const [label, method] of [['Add package (.zip)', 'addZip'], ['Add folder', 'addFolder'], ['Add export file', 'importPack']] as const) {
    it(`"${label}" adds the fonts, selects the first added and says what came in`, async () => {
      let result: ImportResult | null = null;
      const { user } = await mountReady({ fonts: [libFont('Alpha')] }, (k) => {
        k.api.fontLibrary[method].mockImplementation(async () => { result = added(k, ['Zulu', 'Yankee']); return result; });
      });
      const lists = k.api.fontLibrary.list.mock.calls.length;
      await user.click(button(label === 'Add folder' ? /^Add folder/ : label === 'Add export file' ? /^Add export file/ : /Add package \(\.zip\)/));
      await waitFor(() => expect(k.api.fontLibrary[method]).toHaveBeenCalledTimes(1));
      if (method === 'importPack') expect(k.api.fontLibrary.importPack.mock.calls[0][0]).toBeUndefined();
      expect(await screen.findByText(holding(importSummary(result!).text))).toBeTruthy();
      await waitFor(() => expect(k.api.fontLibrary.list.mock.calls.length).toBeGreaterThan(lists));
      await waitFor(() => expect(rowOf('Zulu').getAttribute('aria-selected')).toBe('true'));
      expect(rowOf('Alpha').getAttribute('aria-selected')).toBe('false');
    });
  }

  it('changes nothing when the owner cancels', async () => {
    const { user } = await mountReady({ fonts: [libFont('Alpha')] });
    const lists = k.api.fontLibrary.list.mock.calls.length;
    const before = norm(document.body.textContent);
    await user.click(button(/Add package \(\.zip\)/));
    await waitFor(() => expect(k.api.fontLibrary.addZip).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 20));
    expect(k.api.fontLibrary.list.mock.calls.length).toBe(lists);
    expect(norm(document.body.textContent)).toBe(before);
  });

  it('reads the contributors again when an export file brought makers\' logos or links', async () => {
    const { user } = await mountReady({ fonts: [libFont('Alpha')] }, (k) => {
      k.api.fontLibrary.importPack.mockImplementation(async () => ({ ...added(k, ['Zulu']), makers: ['Forge'] }));
    });
    const before = k.api.contributors.list.mock.calls.length;
    await user.click(button(/^Add export file/));
    await screen.findByText(holding('Also added the logo or link for Forge.'));
    await waitFor(() => expect(k.api.contributors.list.mock.calls.length).toBeGreaterThan(before));
  });

  it('shows why main refused to add', async () => {
    const { user } = await mountReady({ fonts: [libFont('Alpha')] }, (k) => {
      k.api.fontLibrary.addFolder.mockRejectedValue(remoteError('fontLibrary:addFolder', 'The folder could not be read.'));
    });
    await user.click(button(/^Add folder/));
    expect(await screen.findByText(holding('The folder could not be read.'))).toBeTruthy();
    expect(screen.queryByText(/Error invoking/)).toBeNull();
  });

  it('says what was left out and why', async () => {
    const result: ImportResult = { added: [], skipped: [{ name: 'Alpha', why: 'already here', reason: 'have' }] };
    const { user } = await mountReady({ fonts: [libFont('Alpha')] }, (k) => { k.api.fontLibrary.addZip.mockResolvedValue(result); });
    await user.click(button(/Add package \(\.zip\)/));
    expect(await screen.findByText(holding(importSummary(result).text))).toBeTruthy();
  });
});

// ---- 12. A locked export file ----

describe('a locked export file', () => {
  const locked = (wrong = false) => ({ needsPassphrase: true as const, name: 'fonts.hwfonts', wrong });
  const field = () => screen.getByLabelText('Passphrase for the file') as HTMLInputElement;
  const addButton = () => screen.getByRole('button', { name: 'Add the fonts' }) as HTMLButtonElement;

  it('asks for the passphrase and adds the fonts with it', async () => {
    const { user } = await mountReady({ fonts: [libFont('Alpha')] }, (k) => {
      k.api.fontLibrary.importPack.mockImplementation(async (p?: string) => {
        if (p === undefined) return locked();
        k.state.fonts.push(libFont('Zulu'));
        return { added: ['Zulu'], skipped: [] };
      });
    });
    await user.click(button(/^Add export file/));
    expect(await screen.findByRole('form', { name: 'Passphrase for the import' })).toBeTruthy();
    expect(screen.getByText(holding('fonts.hwfonts is locked with a passphrase. Type it to add the fonts.'))).toBeTruthy();
    expect(addButton().disabled).toBe(true);
    await user.type(field(), 'kyber');
    expect(addButton().disabled).toBe(false);
    await user.click(addButton());
    await waitFor(() => expect(k.api.fontLibrary.importPack).toHaveBeenLastCalledWith('kyber'));
    expect(await screen.findByText(holding(importSummary({ added: ['Zulu'], skipped: [] }).text))).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Passphrase for the import' })).toBeNull());
  });

  it('says when the passphrase is wrong, with the field emptied', async () => {
    const { user } = await mountReady({ fonts: [libFont('Alpha')] }, (k) => {
      k.api.fontLibrary.importPack.mockImplementation(async (p?: string) => locked(p !== undefined));
    });
    await user.click(button(/^Add export file/));
    await user.type(await screen.findByLabelText('Passphrase for the file'), 'wrong one');
    await user.click(addButton());
    expect(await screen.findByText(holding('That passphrase does not open fonts.hwfonts. Check it and try again.'))).toBeTruthy();
    expect(field().value).toBe('');
  });

  it('closes on Cancel and sends nothing', async () => {
    const { user } = await mountReady({ fonts: [libFont('Alpha')] }, (k) => { k.api.fontLibrary.importPack.mockResolvedValue(locked()); });
    await user.click(button(/^Add export file/));
    await screen.findByLabelText('Passphrase for the file');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByLabelText('Passphrase for the file')).toBeNull());
    expect(k.api.fontLibrary.importPack).toHaveBeenCalledTimes(1);
  });
});

// ---- 13. The old font bank ----

describe('the old font bank', () => {
  it('offers to add the fonts of a folder once used as a font bank', async () => {
    const { user } = await mountReady({ fonts: [libFont('Alpha')], status: { root: 'C:\\lib', isDefault: true, missing: false, legacyBank: 'D:\\Fonts' } }, (k) => {
      k.api.fontLibrary.importLegacy.mockImplementation(async () => { k.state.fonts.push(libFont('Zulu')); return { added: ['Zulu'], skipped: [] }; });
    });
    expect(screen.getByText(holding('You pointed Hiltwright at D:\\Fonts as a font bank before.'))).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /^Add its fonts to the library/ }));
    await waitFor(() => expect(k.api.fontLibrary.importLegacy).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(holding(importSummary({ added: ['Zulu'], skipped: [] }).text))).toBeTruthy();
    await waitFor(() => expect(rowOf('Zulu').getAttribute('aria-selected')).toBe('true'));
  });

  it('stops asking when the owner says so', async () => {
    const { user } = await mountReady({ fonts: [libFont('Alpha')], status: { root: 'C:\\lib', isDefault: true, missing: false, legacyBank: 'D:\\Fonts' } });
    await user.click(screen.getByRole('button', { name: /don.t ask again/i }));
    await waitFor(() => expect(k.api.fontLibrary.dismissLegacy).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByText(/as a font bank before/)).toBeNull());
  });

  it('says nothing about a font bank when there was none', async () => {
    await mountReady({ fonts: [libFont('Alpha')] });
    expect(screen.queryByText(/font bank/)).toBeNull();
  });
});

// ---- 14. The folder is missing ----

describe('a missing library folder', () => {
  const missing = { root: 'F:\\Saber fonts', isDefault: false, missing: true, legacyBank: null };

  it('says the folder cannot be found, and not that there are no fonts', async () => {
    await mountReady({ fonts: [], status: missing });
    const alert = await screen.findByText(holding('The font library folder cannot be found: F:\\Saber fonts.'));
    expect(alert.closest('[role="alert"]')).toBeTruthy();
    expect(screen.queryByText(/No fonts yet/)).toBeNull();
  });

  it('looks again for the status and the list', async () => {
    const { user } = await mountReady({ fonts: [], status: missing });
    const s = k.api.fontLibrary.status.mock.calls.length; const l = k.api.fontLibrary.list.mock.calls.length;
    k.state.status = { ...missing, missing: false };
    k.state.fonts = [libFont('Alpha')];
    await user.click(screen.getByRole('button', { name: 'Look again' }));
    await waitFor(() => expect(k.api.fontLibrary.status.mock.calls.length).toBeGreaterThan(s));
    await waitFor(() => expect(k.api.fontLibrary.list.mock.calls.length).toBeGreaterThan(l));
    await waitFor(() => expect(rowOf('Alpha')).toBeTruthy());
    expect(screen.queryByText(/cannot be found/)).toBeNull();
  });

  it('lets the owner say where it is, or go back to the default folder', async () => {
    const { user } = await mountReady({ fonts: [], status: missing });
    await user.click(screen.getByRole('button', { name: 'Choose where it is' }));
    await waitFor(() => expect(k.api.fontLibrary.chooseRoot).toHaveBeenCalledTimes(1));
    await user.click(screen.getByRole('button', { name: 'Use the default folder' }));
    await waitFor(() => expect(k.api.fontLibrary.resetRoot).toHaveBeenCalledTimes(1));
  });
});

// ---- 15. Moving the library ----

describe('moving the library', () => {
  it('moves the library with Change… and shows the new folder', async () => {
    const { user } = await mountReady({ fonts: [libFont('Alpha')] }, (k) => {
      k.api.fontLibrary.chooseRoot.mockImplementation(async () => { k.state.status = { root: 'E:\\Moved fonts', isDefault: false, missing: false, legacyBank: null }; return { ...k.state.status }; });
    });
    const lists = k.api.fontLibrary.list.mock.calls.length;
    await user.click(screen.getByRole('button', { name: /^Change…/ }));
    expect(await screen.findAllByText(holding('E:\\Moved fonts'))).not.toHaveLength(0);
    await waitFor(() => expect(k.api.fontLibrary.list.mock.calls.length).toBeGreaterThan(lists));
  });

  it('offers Default only away from the default folder', async () => {
    await mountReady({ fonts: [libFont('Alpha')] });
    expect(screen.queryByRole('button', { name: /^Default/ })).toBeNull();
    cleanup();
    const { user } = await mountReady({ fonts: [libFont('Alpha')], status: { root: 'E:\\fonts', isDefault: false, missing: false, legacyBank: null } });
    await user.click(screen.getByRole('button', { name: /^Default/ }));
    await waitFor(() => expect(k.api.fontLibrary.resetRoot).toHaveBeenCalledTimes(1));
  });

  it('shows why main refused to move the library', async () => {
    const { user } = await mountReady({ fonts: [libFont('Alpha')] }, (k) => {
      k.api.fontLibrary.chooseRoot.mockRejectedValue(remoteError('fontLibrary:chooseRoot', 'That folder is inside the app.'));
    });
    await user.click(screen.getByRole('button', { name: /^Change…/ }));
    expect(await screen.findByText(holding('That folder is inside the app.'))).toBeTruthy();
  });
});

// ---- 16. Font details that could not be read ----

describe('font details that could not be read', () => {
  const head = 'The font details (names, makers, notes) could not be read. The file was kept as fonts.broken-1.json in the library folder, and Hiltwright started';
  for (const [from, words] of [['backup', 'from its backup copy'], ['readable records', 'with the entries it could read'], ['nothing', 'with none']] as const) {
    it(`says the details were set aside and Hiltwright started ${words}`, async () => {
      const { user } = await mountReady({ fonts: [libFont('Alpha')], problems: [{ store: 'font details', keptAs: 'fonts.broken-1.json', startedFrom: from, place: 'fonts' }] });
      expect(await screen.findByText(holding(`${head} ${words}`))).toBeTruthy();
      await user.click(screen.getByRole('button', { name: 'Open the folder' }));
      await waitFor(() => expect(k.api.fontLibrary.open).toHaveBeenCalledTimes(1));
      expect(k.api.fontLibrary.open.mock.calls[0][0]).toBeUndefined();
    });
  }

  it('leaves problems with the app\'s own data to other pages', async () => {
    await mountReady({ fonts: [libFont('Alpha')], problems: [{ store: 'sabers', keptAs: 'sabers.broken-1.json', startedFrom: 'backup', place: 'data' }] });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/could not be read/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open the folder' })).toBeNull();
  });
});
