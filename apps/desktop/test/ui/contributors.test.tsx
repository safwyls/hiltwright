// @vitest-environment jsdom
// The Contributors page and the credit card it shares with other pages (Contributors, credits): who is listed and how
// they are counted, finding and choosing a person, what of theirs is in the library, and the card that shows and edits
// their logo and link. Rendered in jsdom with a fake window.hiltwright (K-fakes.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor as rtlWaitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { STARTER_LOOKS, type LookDef } from '@hiltwright/core';
import type { HiltInfo, LibraryFont, PackInfo } from '../../src/shared/api';
import { deferred, remoteError } from './cardTestFakes';
import { installAudio, kApi, libFont, useApi, type KApi, type KState } from './K-fakes';

const waitFor = <T,>(cb: () => T | Promise<T>) => rtlWaitFor(cb, { interval: 5 });
const BUILT_IN = STARTER_LOOKS.length;

let k: KApi;
let onFonts: ReturnType<typeof vi.fn>; let onLooks: ReturnType<typeof vi.fn>; let onDemo: ReturnType<typeof vi.fn>;

beforeEach(() => { localStorage.clear(); installAudio(); });
afterEach(cleanup);

async function mount(start: Partial<KState> = {}, prep?: (k: KApi) => void) {
  k = kApi(start);
  prep?.(k);
  useApi(k);
  vi.resetModules();
  const { Contributors } = await import('../../src/renderer/src/Contributors');
  onFonts = vi.fn(); onLooks = vi.fn(); onDemo = vi.fn();
  render(<Contributors onFonts={onFonts} onLooks={onLooks} onDemo={onDemo} />);
  return { user: userEvent.setup({ delay: null }) };
}
async function mountReady(start: Partial<KState> = {}, prep?: (k: KApi) => void) {
  const m = await mount(start, prep);
  await screen.findByRole('listbox', { name: 'Contributors' });
  return m;
}

// ---- makers ----

const look = (id: string, by: string): LookDef => ({ ...STARTER_LOOKS[0], id, name: `Look ${id}`, source: 'pasted', by });
const hiltPack = (id: string, creator: string): PackInfo => ({ id, kind: 'hilt', name: `Pack ${id}`, creator, licence: 'CC-BY', allow: { copyToCard: false, demoPlayback: true }, file: `${id}.hwpack`, sounds: 0, packed: '2026-11-01' });
const fontPack = (id: string, creator: string): PackInfo => ({ ...hiltPack(id, creator), kind: 'font' });
const hilt = (id: string, creator?: string): HiltInfo => ({ id, name: `Hilt ${id}`, format: 'stl', fit: {} as HiltInfo['fit'], ...(creator !== undefined ? { creator } : {}) });

// ---- finding things ----

const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const holding = (t: string) => (_: string, el: Element | null) => !!el && norm(el.textContent).includes(t) && ![...el.children].some((c) => norm(c.textContent).includes(t));
const options = () => within(screen.getByRole('listbox', { name: 'Contributors' })).queryAllByRole('option');
const optionOf = (name: string) => {
  const o = options().find((x) => within(x).queryByText(name, { exact: true }));
  if (!o) throw new Error(`no option for ${name}`);
  return o;
};
/** The names listed, in order, out of those given. */
const listed = (names: string[]) => options().map((o) => names.find((n) => within(o).queryByText(n, { exact: true })) ?? `?${norm(o.textContent)}`);
const work = (name: string) => screen.getByRole('region', { name: `${name}'s work` });

// ---- 17. Who is listed ----

describe('who is listed', () => {
  it('says it is gathering everyone until fonts, styles and hilts have all answered', async () => {
    const looks = deferred<LookDef[]>();
    await mount({ fonts: [libFont('A', { maker: 'Forge' })] }, (k) => { k.api.looks.list.mockImplementation(() => looks.promise); });
    expect(await screen.findByText(holding('Gathering everyone credited…'))).toBeTruthy();
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    looks.resolve([]);
    await waitFor(() => expect(screen.queryByText(/Gathering everyone credited/)).toBeNull());
    expect(listed(['Hiltwright', 'Forge'])).toEqual(['Hiltwright', 'Forge']);
  });

  it('waits for the fonts as well', async () => {
    const fonts = deferred<LibraryFont[]>();
    await mount({}, (k) => { k.api.fontLibrary.list.mockImplementation(() => fonts.promise); });
    expect(await screen.findByText(holding('Gathering everyone credited…'))).toBeTruthy();
    fonts.resolve([libFont('A', { maker: 'Forge' })]);
    await waitFor(() => expect(screen.queryByText(/Gathering everyone credited/)).toBeNull());
    expect(listed(['Hiltwright', 'Forge'])).toEqual(['Hiltwright', 'Forge']);
  });

  it('waits for the hilts as well', async () => {
    const hilts = deferred<HiltInfo[]>();
    await mount({}, (k) => { k.api.hilts.list.mockImplementation(() => hilts.promise); });
    expect(await screen.findByText(holding('Gathering everyone credited…'))).toBeTruthy();
    hilts.resolve([]);
    expect(await screen.findByRole('listbox', { name: 'Contributors' })).toBeTruthy();
  });

  it('lists font makers, style authors, hilt makers and everyone given a logo or link', async () => {
    await mountReady({
      fonts: [libFont('A', { maker: 'Forge' })],
      looks: [look('l1', 'Fett263')],
      packs: [hiltPack('p1', 'Graflex Works'), fontPack('p2', 'Font Pack Maker')],
      hilts: [hilt('h1', 'Jones')],
      contributors: [{ name: 'Logo Only', logo: 'data:image/png;base64,AAAA', url: null }],
    });
    const names = ['Hiltwright', 'Forge', 'Fett263', 'Graflex Works', 'Jones', 'Logo Only'];
    expect(listed(names).sort()).toEqual([...names].sort());
  });

  it('counts a name once whatever its case, shown as first spelled', async () => {
    await mountReady({
      fonts: [libFont('A', { maker: 'forge' }), libFont('B', { maker: 'FORGE' })],
      looks: [look('l1', 'Forge'), look('l2', 'NoSloppy')],
      hilts: [hilt('h1', 'nosloppy'), hilt('h2', 'FORGE')],
      contributors: [{ name: 'Forge', logo: null, url: 'https://forge.example' }, { name: 'NOSLOPPY', logo: null, url: 'https://x.example' }],
    });
    expect(options()).toHaveLength(3);
    expect(norm(optionOf('forge').textContent)).toContain('2 fonts · 1 style · 1 hilt');
    expect(norm(optionOf('NoSloppy').textContent)).toContain('1 style · 1 hilt');
  });

  it('counts nobody for "you", "me", "unknown" or an empty name', async () => {
    await mountReady({
      fonts: [libFont('A'), libFont('B', { maker: 'You' })],
      looks: [look('l1', 'you'), look('l2', 'Me'), look('l3', 'unknown'), look('l4', '')],
      hilts: [hilt('h1', ''), hilt('h2', 'UNKNOWN')],
    });
    expect(listed(['Hiltwright'])).toEqual(['Hiltwright']);
  });

  it('puts whoever has the most work first, then orders by name', async () => {
    await mountReady({
      fonts: [libFont('A', { maker: 'Zed' }), libFont('B', { maker: 'Zed' }), libFont('C', { maker: 'Beta' }), libFont('D', { maker: 'Alpha' })],
      looks: [look('l1', 'Alpha')],
      contributors: [{ name: 'Aaron', logo: null, url: 'https://aaron.example' }],
    });
    expect(listed(['Hiltwright', 'Zed', 'Alpha', 'Beta', 'Aaron'])).toEqual(['Hiltwright', 'Alpha', 'Zed', 'Beta', 'Aaron']);
  });

  it('heads the list with how many people there are', async () => {
    await mountReady({ fonts: [libFont('A', { maker: 'Forge' })], hilts: [hilt('h1', 'Jones')] });
    expect(screen.getByRole('heading', { name: 'Contributors · 3' })).toBeTruthy();
  });

  it('shows each person\'s logo or initials, name and counts', async () => {
    await mountReady({
      fonts: [libFont('A', { maker: 'Forge Works' }), libFont('B', { maker: 'Forge Works' }), libFont('C', { maker: 'Anvil' })],
      looks: [look('l1', 'Anvil'), look('l2', 'Anvil')],
      hilts: [hilt('h1', 'Anvil')],
      contributors: [{ name: 'Forge Works', logo: 'data:image/png;base64,AAAA', url: null }, { name: 'Nobody Yet', logo: null, url: 'https://n.example' }],
    });
    expect(within(optionOf('Forge Works')).getByRole('img', { name: 'Forge Works logo' })).toBeTruthy();
    expect(norm(optionOf('Forge Works').textContent)).toContain('2 fonts');
    expect(norm(optionOf('Forge Works').textContent)).not.toContain('style');
    expect(within(optionOf('Anvil')).queryByRole('img', { name: 'Anvil logo' })).toBeNull();
    expect(within(optionOf('Anvil')).getByText('A')).toBeTruthy();
    expect(norm(optionOf('Anvil').textContent)).toContain('1 font · 2 styles · 1 hilt');
    expect(norm(optionOf('Nobody Yet').textContent)).toContain('nothing here yet');
    expect(within(optionOf('Nobody Yet')).getByText('NY')).toBeTruthy();
    expect(norm(optionOf('Hiltwright').textContent)).toContain(`${BUILT_IN} styles`);
  });

  it('counts nothing from a source that failed, and still lists the rest', async () => {
    await mountReady({ fonts: [libFont('A', { maker: 'Forge' })], hilts: [hilt('h1', 'Jones')] }, (k) => {
      k.api.looks.list.mockRejectedValue(remoteError('looks:list', 'looks.json could not be read'));
      k.api.fontLibrary.list.mockRejectedValue(remoteError('fontLibrary:list', 'The disk is not ready.'));
    });
    expect(listed(['Hiltwright', 'Jones'])).toEqual(['Hiltwright', 'Jones']);
    expect(norm(optionOf('Hiltwright').textContent)).toContain(`${BUILT_IN} styles`);
  });

  it('always lists Hiltwright, for the built-in styles, even with an empty library', async () => {
    await mountReady();
    expect(listed(['Hiltwright'])).toEqual(['Hiltwright']);
    expect(screen.getByRole('heading', { name: 'Contributors · 1' })).toBeTruthy();
  });
});

// ---- 18. Choosing ----

describe('choosing a person', () => {
  const people = (): Partial<KState> => ({
    fonts: [
      libFont('Kylo', { name: 'Kylo Ren', maker: 'Forge', bundle: 'Sequel Set' }),
      libFont('Vader', { maker: 'Forge', bundle: 'Sequel Set' }),
      libFont('Plain', { name: 'Plain Hum', maker: 'Forge' }),
      libFont('Ronin', { maker: 'Anvil' }),
    ],
    looks: [look('l1', 'Anvil')],
    hilts: [hilt('h1', 'Jones')],
    contributors: [{ name: 'Linky', logo: null, url: 'https://linky.example' }],
  });

  it('filters the list by name', async () => {
    const { user } = await mountReady(people());
    await user.type(screen.getByRole('textbox', { name: 'Find a contributor' }), 'ANV');
    expect(listed(['Anvil'])).toEqual(['Anvil']);
    await user.clear(screen.getByRole('textbox', { name: 'Find a contributor' }));
    expect(options()).toHaveLength(5);
  });

  it('selects the first person shown until another is clicked', async () => {
    const { user } = await mountReady(people());
    expect(options()[0].getAttribute('aria-selected')).toBe('true');
    expect(options().slice(1).every((o) => o.getAttribute('aria-selected') === 'false')).toBe(true);
    expect(work('Hiltwright')).toBeTruthy();
    await user.click(optionOf('Anvil'));
    expect(optionOf('Anvil').getAttribute('aria-selected')).toBe('true');
    expect(optionOf('Hiltwright').getAttribute('aria-selected')).toBe('false');
    expect(work('Anvil')).toBeTruthy();
  });

  it('selects the first person a search leaves when none was clicked', async () => {
    const { user } = await mountReady(people());
    await user.type(screen.getByRole('textbox', { name: 'Find a contributor' }), 'jon');
    expect(optionOf('Jones').getAttribute('aria-selected')).toBe('true');
    expect(work('Jones')).toBeTruthy();
  });

  it('shows a font maker\'s fonts by bundle, those in none last, and opens the Font library', async () => {
    const { user } = await mountReady(people());
    await user.click(optionOf('Forge'));
    const w = work('Forge');
    expect(within(w).getByRole('heading', { name: 'Forge' })).toBeTruthy();
    expect(norm(w.textContent)).toContain('3 fonts');
    expect(within(w).getByText(holding('Credited as'))).toBeTruthy();
    const text = norm(w.textContent);
    expect(text).toContain('Fonts');
    const iSet = text.indexOf('Sequel Set'); const iKylo = text.indexOf('Kylo Ren'); const iVader = text.indexOf('Vader');
    const iNone = text.indexOf('Not in a bundle'); const iPlain = text.indexOf('Plain Hum');
    expect(iSet).toBeGreaterThan(-1);
    expect(iNone).toBeGreaterThan(-1);
    expect(iSet).toBeLessThan(iKylo);
    expect(iSet).toBeLessThan(iVader);
    expect(iKylo).toBeLessThan(iNone);
    expect(iVader).toBeLessThan(iNone);
    expect(iNone).toBeLessThan(iPlain);
    await user.click(within(w).getByRole('button', { name: 'Open the Font library' }));
    expect(onFonts).toHaveBeenCalledTimes(1);
  });

  it('shows no bundle headings when none of the fonts is in a bundle', async () => {
    const { user } = await mountReady(people());
    await user.click(optionOf('Anvil'));
    const w = work('Anvil');
    expect(norm(w.textContent)).toContain('Ronin');
    expect(norm(w.textContent)).not.toContain('Not in a bundle');
  });

  it('shows a style author\'s styles and opens them on the Styles page', async () => {
    const { user } = await mountReady(people());
    await user.click(optionOf('Anvil'));
    const w = work('Anvil');
    expect(norm(w.textContent)).toContain('Styles');
    expect(norm(w.textContent)).toContain('Look l1');
    await user.click(within(w).getByRole('button', { name: 'Show their styles' }));
    expect(onLooks).toHaveBeenCalledWith('Anvil');
  });

  it('shows a hilt maker\'s hilts and opens the demo room', async () => {
    const { user } = await mountReady(people());
    await user.click(optionOf('Jones'));
    const w = work('Jones');
    expect(norm(w.textContent)).toContain('Hilts');
    expect(norm(w.textContent)).toContain('Hilt h1');
    await user.click(within(w).getByRole('button', { name: 'Open the demo room' }));
    expect(onDemo).toHaveBeenCalledTimes(1);
  });

  it('says when nothing of a person is in the library', async () => {
    const { user } = await mountReady(people());
    await user.click(optionOf('Linky'));
    const w = work('Linky');
    expect(within(w).getByText(holding('Nothing of theirs is in the library at the moment;'))).toBeTruthy();
    expect(within(w).queryByRole('button', { name: 'Open the Font library' })).toBeNull();
    expect(within(w).queryByRole('button', { name: 'Show their styles' })).toBeNull();
    expect(within(w).queryByRole('button', { name: 'Open the demo room' })).toBeNull();
  });
});

// ---- 19. The credit card ----

describe('the credit card', () => {
  const choose = async (user: ReturnType<typeof userEvent.setup>, name: string) => { await user.click(optionOf(name)); return work(name); };

  it('shows the logo the owner set', async () => {
    const { user } = await mountReady({ fonts: [libFont('A', { maker: 'Forge' })], contributors: [{ name: 'Forge', logo: 'data:image/png;base64,AAAA', url: null }] });
    const w = await choose(user, 'Forge');
    const img = within(w).getByRole('img', { name: 'Forge logo' });
    expect(img.getAttribute('src')).toBe('data:image/png;base64,AAAA');
  });

  it('shows Hiltwright\'s own mark when the owner set no logo for it', async () => {
    await mountReady();
    expect(within(work('Hiltwright')).getByRole('img', { name: 'Hiltwright logo' })).toBeTruthy();
  });

  it('shows initials for someone with no logo', async () => {
    const { user } = await mountReady({ fonts: [libFont('A', { maker: 'Kyber Forge' })] });
    const w = await choose(user, 'Kyber Forge');
    expect(within(w).queryByRole('img', { name: 'Kyber Forge logo' })).toBeNull();
    expect(within(w).getAllByText('KF').length).toBeGreaterThan(0);
  });

  it('shows the link without its scheme, www. or trailing slash, and opens it', async () => {
    const { user } = await mountReady({ fonts: [libFont('A', { maker: 'Forge' })], contributors: [{ name: 'Forge', logo: null, url: 'https://www.forge.example/fonts/' }] });
    const w = await choose(user, 'Forge');
    const link = within(w).getByRole('button', { name: /^forge\.example\/fonts$/ });
    await user.click(link);
    expect(k.api.contributors.open).toHaveBeenCalledWith('Forge');
  });

  it('adds a logo and shows it on the card and in the list at once', async () => {
    const { user } = await mountReady({ fonts: [libFont('A', { maker: 'Forge' })] });
    const w = await choose(user, 'Forge');
    expect(within(w).queryByRole('button', { name: 'Remove logo' })).toBeNull();
    const lists = k.api.contributors.list.mock.calls.length;
    await user.click(within(w).getByRole('button', { name: 'Add logo' }));
    await waitFor(() => expect(k.api.contributors.setLogo).toHaveBeenCalledWith('Forge'));
    await waitFor(() => expect(k.api.contributors.list.mock.calls.length).toBeGreaterThan(lists));
    expect(await within(work('Forge')).findByRole('img', { name: 'Forge logo' })).toBeTruthy();
    expect(within(optionOf('Forge')).getByRole('img', { name: 'Forge logo' })).toBeTruthy();
    expect(within(work('Forge')).getByRole('button', { name: 'Change logo' })).toBeTruthy();
  });

  it('removes a logo the owner set', async () => {
    const { user } = await mountReady({ fonts: [libFont('A', { maker: 'Forge' })], contributors: [{ name: 'Forge', logo: 'data:image/png;base64,AAAA', url: null }] });
    const w = await choose(user, 'Forge');
    expect(within(w).getByRole('button', { name: 'Change logo' })).toBeTruthy();
    await user.click(within(w).getByRole('button', { name: 'Remove logo' }));
    await waitFor(() => expect(k.api.contributors.clearLogo).toHaveBeenCalledWith('Forge'));
  });

  it('offers no Remove logo for Hiltwright\'s own mark, and "Use the built-in logo" once the owner set one', async () => {
    await mountReady();
    expect(within(work('Hiltwright')).queryByRole('button', { name: 'Remove logo' })).toBeNull();
    expect(within(work('Hiltwright')).queryByRole('button', { name: 'Use the built-in logo' })).toBeNull();
    cleanup();
    const { user } = await mountReady({ contributors: [{ name: 'Hiltwright', logo: 'data:image/png;base64,BBBB', url: null }] });
    expect(within(work('Hiltwright')).getByRole('img', { name: 'Hiltwright logo' }).getAttribute('src')).toBe('data:image/png;base64,BBBB');
    await user.click(within(work('Hiltwright')).getByRole('button', { name: 'Use the built-in logo' }));
    await waitFor(() => expect(k.api.contributors.clearLogo).toHaveBeenCalledWith('Hiltwright'));
  });

  it('adds a link through the link form', async () => {
    const { user } = await mountReady({ fonts: [libFont('A', { maker: 'Forge' })] });
    const w = await choose(user, 'Forge');
    await user.click(within(w).getByRole('button', { name: 'Add link' }));
    const field = screen.getByLabelText('Link for Forge') as HTMLInputElement;
    expect(field.value).toBe('');
    await user.type(field, 'https://forge.example');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(k.api.contributors.setUrl).toHaveBeenCalledWith('Forge', 'https://forge.example'));
    await waitFor(() => expect(screen.queryByLabelText('Link for Forge')).toBeNull());
  });

  it('edits a link, starting from the one saved', async () => {
    const { user } = await mountReady({ fonts: [libFont('A', { maker: 'Forge' })], contributors: [{ name: 'Forge', logo: null, url: 'https://forge.example' }] });
    const w = await choose(user, 'Forge');
    await user.click(within(w).getByRole('button', { name: 'Edit link' }));
    const field = screen.getByLabelText('Link for Forge') as HTMLInputElement;
    expect(field.value).toBe('https://forge.example');
    await user.clear(field);
    await user.type(field, 'https://forge.example/shop');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(k.api.contributors.setUrl).toHaveBeenCalledWith('Forge', 'https://forge.example/shop'));
  });

  it('keeps the link form open and says why when main refuses the link', async () => {
    const { user } = await mountReady({ fonts: [libFont('A', { maker: 'Forge' })] }, (k) => {
      k.api.contributors.setUrl.mockRejectedValue(remoteError('contributors:setUrl', 'Only http and https addresses can be saved.'));
    });
    const w = await choose(user, 'Forge');
    await user.click(within(w).getByRole('button', { name: 'Add link' }));
    await user.type(screen.getByLabelText('Link for Forge'), 'ftp://forge.example');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(holding('Only http and https addresses can be saved.'))).toBeTruthy();
    expect(screen.queryByText(/Error invoking remote method/)).toBeNull();
    expect(screen.getByLabelText('Link for Forge')).toBeTruthy();
  });

  it('closes the link form on Cancel and saves nothing', async () => {
    const { user } = await mountReady({ fonts: [libFont('A', { maker: 'Forge' })] });
    const w = await choose(user, 'Forge');
    await user.click(within(w).getByRole('button', { name: 'Add link' }));
    await user.type(screen.getByLabelText('Link for Forge'), 'https://forge.example');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByLabelText('Link for Forge')).toBeNull());
    expect(k.api.contributors.setUrl).not.toHaveBeenCalled();
  });

  it('clears the message when another person is chosen', async () => {
    const { user } = await mountReady({ fonts: [libFont('A', { maker: 'Forge' }), libFont('B', { maker: 'Anvil' })] }, (k) => {
      k.api.contributors.setLogo.mockRejectedValue(remoteError('contributors:setLogo', 'That image could not be read.'));
    });
    const w = await choose(user, 'Forge');
    await user.click(within(w).getByRole('button', { name: 'Add logo' }));
    expect(await screen.findByText(holding('That image could not be read.'))).toBeTruthy();
    await choose(user, 'Anvil');
    await waitFor(() => expect(screen.queryByText(holding('That image could not be read.'))).toBeNull());
  });
});
