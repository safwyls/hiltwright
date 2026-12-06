// @vitest-environment jsdom
// The workshop on the website (web/WebApp.tsx): the narrow-screen notice, its pages and the address, handing styles
// off to the app as a .hwstyle file, the theme, full screen, drafts and page faults. Also the empty saber state the
// web pages are given (web/noSaber.ts) and the sound font folders a visitor opens for the visit (web/webFonts.ts).
// Styles, the Style editor and the demo room are stubs (mShellFakes.ts): they pull in WebGL and three.js.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { STYLE_SHARE_EXTENSION, defaultStyle, defaultTree, makeStyleShare, type LookDef } from '@hiltwright/core';
import * as F from './mShellFakes';
import { THEMES } from '../../src/shared/themes';
import { FONT_BYTES_CAP } from '../../src/shared/fontSounds';
import { STYLE_DRAFT_KEY, type StyleDraft } from '../../src/renderer/src/styleDraft';

vi.mock('../../src/renderer/src/Looks', async () => ({ Looks: (await import('./mShellFakes')).webLooksStub() }));
vi.mock('../../src/renderer/src/StyleEditor', async () => ({ StyleEditor: (await import('./mShellFakes')).stub('StyleEditor') }));
vi.mock('../../src/renderer/src/Demo', async () => ({ Demo: (await import('./mShellFakes')).stub('Demo') }));

import { WebApp } from '../../src/renderer/web/WebApp';

// ---------------- browser stand-ins ----------------

const media = { narrow: false, listeners: new Set<(e: { matches: boolean }) => void>() };
function setNarrow(narrow: boolean) {
  media.narrow = narrow;
  act(() => { for (const l of [...media.listeners]) l({ matches: narrow }); });
}
const fs = { enabled: true, element: null as Element | null, request: vi.fn(), exit: vi.fn() };
const downloads: { name: string; blob: Blob | null }[] = [];
let lastBlob: Blob | null = null;

const api = { looksList: vi.fn(), themeSet: vi.fn(), draftsGet: vi.fn(), draftsClear: vi.fn(), pageCrash: vi.fn() };

beforeAll(() => { Element.prototype.scrollIntoView = vi.fn(); });

beforeEach(() => {
  F.resetStubs();
  media.narrow = false; media.listeners.clear();
  (window as unknown as { matchMedia: unknown }).matchMedia = vi.fn((q: string) => ({
    get matches() { return /max-width:\s*899px/.test(q) ? media.narrow : false; },
    media: q, onchange: null,
    addEventListener: (_t: string, cb: (e: { matches: boolean }) => void) => media.listeners.add(cb),
    removeEventListener: (_t: string, cb: (e: { matches: boolean }) => void) => media.listeners.delete(cb),
    addListener: (cb: (e: { matches: boolean }) => void) => media.listeners.add(cb),
    removeListener: (cb: (e: { matches: boolean }) => void) => media.listeners.delete(cb),
    dispatchEvent: () => true,
  }));
  fs.enabled = true; fs.element = null;
  fs.request.mockReset().mockResolvedValue(undefined);
  fs.exit.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, get: () => fs.enabled });
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fs.element });
  (document.documentElement as unknown as { requestFullscreen: unknown }).requestFullscreen = fs.request;
  (document as unknown as { exitFullscreen: unknown }).exitFullscreen = fs.exit;
  downloads.length = 0; lastBlob = null;
  (URL as unknown as { createObjectURL: unknown }).createObjectURL = vi.fn((b: Blob) => { lastBlob = b; return 'blob:test'; });
  (URL as unknown as { revokeObjectURL: unknown }).revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    if (this.download) downloads.push({ name: this.download, blob: lastBlob });
  });
  for (const f of Object.values(api)) f.mockReset();
  api.looksList.mockResolvedValue([]);
  api.themeSet.mockImplementation(async (id: string) => id);
  api.draftsGet.mockResolvedValue(null);
  api.draftsClear.mockResolvedValue(undefined);
  api.pageCrash.mockResolvedValue(null);
  (window as unknown as { hiltwright: unknown }).hiltwright = F.fakeWindowApi({ appVersion: 'website', platform: 'web' }, {
    looks: { list: api.looksList },
    theme: { initial: 'station', set: api.themeSet },
    drafts: { get: api.draftsGet, clear: api.draftsClear, put: vi.fn(async () => undefined) },
    app: { pageCrash: api.pageCrash },
  });
  document.documentElement.dataset.theme = 'station';
  history.replaceState(null, '', '/workshop/');
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

// ---------------- helpers ----------------

const look = (id: string, name: string, source: LookDef['source'] = 'pasted'): LookDef => ({ id, name, source, by: 'you', code: 'StylePtr<Black>()', header: null, roles: [] } as unknown as LookDef);
const styleDraft = (name: string, editingId: string | null): StyleDraft => ({ version: 1, draft: { doc: { ...defaultStyle(), name }, tree: defaultTree(), mode: 'simple' }, editingId, savedMode: 'simple', origin: null, docChanged: true, treeChanged: false });
const settle = async () => { await act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); }); await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const norm = (s: string | null | undefined) => (s ?? '').replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();

async function open(hash = '') {
  if (hash) history.replaceState(null, '', `/workshop/${hash}`);
  const user = userEvent.setup({ delay: null });
  const r = render(<WebApp />);
  await settle();
  return { user, ...r };
}
const heading = () => norm(screen.getByRole('heading', { level: 1 }).textContent);
const navLink = (name: RegExp) => within(screen.getByRole('navigation')).getByRole('link', { name });
const region = (name: string) => screen.queryByRole('region', { name: `${name} stub` });
const shown = (name: string, label: string) => {
  const r = region(name);
  if (!r) throw new Error(`${name} is not showing`);
  return within(r).getByText(new RegExp(`^${label}: `)).textContent!.replace(`${label}: `, '');
};
const hrefOf = (el: HTMLElement) => el.getAttribute('href');

// ---------------- 22. narrow screens ----------------

describe('on a narrow screen', () => {
  const notice = () => screen.queryByText(/The workshop needs a bigger screen/);

  it('says the workshop needs a bigger screen, with a way back and a way in', async () => {
    media.narrow = true;
    await open();
    expect(notice()).not.toBeNull();
    expect(hrefOf(screen.getByRole('link', { name: /Back to the website/ }))).toBe('../index.html');
    expect(screen.getByRole('button', { name: /Open it anyway/ })).toBeTruthy();
  });

  it('opens the workshop for this visit on "Open it anyway", and stays open as the screen changes', async () => {
    media.narrow = true;
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: /Open it anyway/ }));
    expect(notice()).toBeNull();
    expect(heading()).toBe('Styles');
    setNarrow(false);
    setNarrow(true);
    expect(notice()).toBeNull();
  });

  it('follows the screen as it changes', async () => {
    await open();
    expect(notice()).toBeNull();
    setNarrow(true);
    expect(notice()).not.toBeNull();
    setNarrow(false);
    expect(notice()).toBeNull();
  });
});

// ---------------- 23. pages and the address ----------------

describe('pages and the address', () => {
  it.each([['', 'Styles', 'Looks'], ['#editor', 'Style editor', 'StyleEditor'], ['#demo', 'Demo room', 'Demo']])('opens on the page for "%s"', async (hash, title, stub) => {
    await open(hash);
    expect(heading()).toBe(title);
    expect(region(stub)).not.toBeNull();
    expect(navLink(new RegExp(title)).getAttribute('aria-current')).toBe('page');
  });

  it('replaces the address\'s hash for each page, without adding to the history', async () => {
    const { user } = await open();
    const before = history.length;
    await user.click(navLink(/Style editor/));
    await settle();
    expect(heading()).toBe('Style editor');
    expect(location.hash).toBe('#editor');
    await user.click(navLink(/Demo room/));
    await settle();
    expect(heading()).toBe('Demo room');
    expect(location.hash).toBe('#demo');
    expect(navLink(/Demo room/).getAttribute('aria-current')).toBe('page');
    expect(navLink(/Styles/).getAttribute('aria-current')).not.toBe('page');
    await user.click(navLink(/Styles/));
    await settle();
    expect(heading()).toBe('Styles');
    expect(location.hash).toBe('');
    expect(location.href.endsWith('/workshop/#')).toBe(true);
    expect(history.length).toBe(before);
  });

  it('opens a new, empty editor each time Style editor is chosen in the sidebar', async () => {
    F.webLooks.sel = look('mine', 'Ember');
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Stub edit' }));
    await settle();
    expect(shown('StyleEditor', 'editing')).toBe('mine');
    await user.click(navLink(/Style editor/));
    await settle();
    expect(shown('StyleEditor', 'editing')).toBe('null');
    const mounts = F.mounts.StyleEditor;
    await user.click(navLink(/Style editor/));
    await settle();
    expect(F.mounts.StyleEditor).toBe(mounts + 1);
    expect(shown('StyleEditor', 'editing')).toBe('null');
  });

  it('links to the app, help and the website', async () => {
    await open();
    const getApp = screen.getAllByRole('link', { name: /Get the app/ });
    expect(getApp.length).toBeGreaterThanOrEqual(2);
    expect(within(screen.getByRole('navigation')).getByRole('link', { name: /Get the app/ })).toBeTruthy();
    expect(within(screen.getByRole('banner')).getByRole('link', { name: /Get the app/ })).toBeTruthy();
    for (const a of getApp) expect(hrefOf(a)).toBe('../download.html');
    expect(hrefOf(screen.getByRole('link', { name: /Help/ }))).toBe('../docs/styles.html');
    expect(hrefOf(screen.getByRole('link', { name: /Hiltwright/ }))).toBe('../index.html');
  });

  it('says it is the workshop on the web', async () => {
    await open();
    expect(norm(screen.getByRole('banner').textContent)).toContain('Workshop on the web');
  });
});

// ---------------- 24. from Styles ----------------

describe('from Styles', () => {
  it('gives Styles the empty saber state and a demo room to send to', async () => {
    await open();
    expect(shown('Looks', 'board')).toBe('idle');
    expect(shown('Looks', 'saber')).toBe('none');
    expect(shown('Looks', 'demo')).toBe('true');
  });

  it('opens the editor on a style, in the browser', async () => {
    F.webLooks.sel = look('mine', 'Ember');
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Stub edit' }));
    await settle();
    expect(heading()).toBe('Style editor');
    expect(shown('StyleEditor', 'editing')).toBe('mine');
    expect(shown('StyleEditor', 'inBrowser')).toBe('true');
  });

  it('opens a new style in the editor', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Stub new' }));
    await settle();
    expect(heading()).toBe('Style editor');
    expect(shown('StyleEditor', 'editing')).toBe('null');
  });

  it('opens the demo room with a style, in the browser', async () => {
    F.webLooks.sel = look('mine', 'Ember');
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Stub demo' }));
    await settle();
    expect(heading()).toBe('Demo room');
    expect(shown('Demo', 'initialLook')).toBe('mine');
    expect(shown('Demo', 'inBrowser')).toBe('true');
  });

  it('asks the editor\'s leave guard before leaving, and moves once told to proceed', async () => {
    const { user } = await open('#editor');
    await user.click(screen.getByRole('button', { name: 'Install leave guard' }));
    await user.click(navLink(/Styles/));
    await settle();
    expect(F.guard.calls).toBe(1);
    expect(heading()).toBe('Style editor');
    await act(async () => { F.guard.proceed!(); });
    await settle();
    expect(heading()).toBe('Styles');
  });

  it('asks the leave guard before "Style editor", pressed in the editor, opens a new style', async () => {
    const { user } = await open('#editor');
    await user.click(screen.getByRole('button', { name: 'Install leave guard' }));
    await user.click(navLink(/Style editor/));
    await settle();
    expect(F.guard.calls).toBe(1);
  });
});

// ---------------- 25. hand-off ----------------

describe('handing a style off to the app', () => {
  const handOff = () => screen.getByRole('region', { name: 'Hand-off' });
  const saved = async (i = 0) => JSON.parse(await downloads[i].blob!.text());

  it('says a starter style comes with the app, and offers only the app', async () => {
    F.webLooks.sel = look('hw_aurora', 'Aurora', 'starter');
    F.webLooks.yours = [];
    await open();
    expect(norm(handOff().textContent)).toContain('Aurora comes with the Hiltwright app');
    expect(within(handOff()).getByRole('link', { name: /Get the app/ })).toBeTruthy();
    expect(within(handOff()).queryByRole('button', { name: /Save/ })).toBeNull();
  });

  it.each([
    ['Ember', 'Ember'],
    ['Ember: blue / red!!', 'Ember-blue-red'],
    ['  --Ronin--  ', 'Ronin'],
    ['***', 'styles'],
    ['A'.repeat(75), 'A'.repeat(60)],
  ])('saves "%s" for the app as %s.hwstyle, holding that style', async (name, stem) => {
    const s = look('mine', name);
    F.webLooks.sel = s;
    F.webLooks.yours = [s];
    const { user } = await open();
    await user.click(within(handOff()).getByRole('button', { name: /Save for the app/ }));
    await settle();
    expect(downloads).toHaveLength(1);
    expect(downloads[0].name).toBe(`${stem}.${STYLE_SHARE_EXTENSION}`);
    expect(await saved()).toEqual({ ...JSON.parse(JSON.stringify(makeStyleShare([s], 'website'))), exportedAt: expect.any(String) });
  });

  it('saves all of the visitor\'s own styles in one file when there are several', async () => {
    const yours = [look('a', 'Ember'), look('b', 'Frost'), look('c', 'Ronin')];
    F.webLooks.sel = yours[1];
    F.webLooks.yours = yours;
    const { user } = await open();
    await user.click(within(handOff()).getByRole('button', { name: /Save all 3/ }));
    await settle();
    expect(downloads[0].name).toBe(`my-styles.${STYLE_SHARE_EXTENSION}`);
    expect(await saved()).toEqual({ ...JSON.parse(JSON.stringify(makeStyleShare(yours, 'website'))), exportedAt: expect.any(String) });
  });

  it('offers no "Save all" for a single style of their own', async () => {
    const s = look('mine', 'Ember');
    F.webLooks.sel = s;
    F.webLooks.yours = [s];
    await open();
    expect(within(handOff()).queryByRole('button', { name: /Save all/ })).toBeNull();
  });

  it('says the styles last until the tab closes', async () => {
    const s = look('mine', 'Ember');
    F.webLooks.sel = s;
    F.webLooks.yours = [s];
    await open();
    expect(norm(handOff().textContent)).toMatch(/until .*tab.*clos/i);
  });
});

// ---------------- 26. theme ----------------

describe('theme', () => {
  const combo = () => screen.getByRole('combobox', { name: 'Theme' });

  it('lists every theme and shows the current one\'s name', async () => {
    document.documentElement.dataset.theme = 'hull';
    const { user } = await open();
    expect(norm(combo().textContent)).toContain(THEMES.find((t) => t.id === 'hull')!.name);
    await user.click(combo());
    expect(within(screen.getByRole('listbox')).getAllByRole('option').map((o) => norm(o.textContent))).toEqual(THEMES.map((t) => t.name));
  });

  it('applies the theme chosen and saves it', async () => {
    const { user } = await open();
    const other = THEMES[2];
    await user.click(combo());
    await user.click(within(screen.getByRole('listbox')).getByRole('option', { name: other.name }));
    await settle();
    expect(document.documentElement.dataset.theme).toBe(other.id);
    expect(api.themeSet).toHaveBeenCalledWith(other.id);
    expect(norm(combo().textContent)).toContain(other.name);
  });
});

// ---------------- 27. full screen ----------------

describe('full screen', () => {
  // A toggle: found whether it is drawn as a button or as a link.
  const button = (name: RegExp) => screen.queryByRole('button', { name }) ?? screen.getByRole('link', { name });

  it('goes full screen, then offers to leave it once the browser says it is', async () => {
    const { user } = await open();
    const go = button(/^Full screen$/);
    expect(go.getAttribute('aria-pressed')).toBe('false');
    await user.click(go);
    expect(fs.request).toHaveBeenCalled();
    expect(fs.request.mock.contexts[0]).toBe(document.documentElement);
    fs.element = document.documentElement;
    act(() => { document.dispatchEvent(new Event('fullscreenchange')); });
    const leave = button(/Leave full screen/);
    expect(leave.getAttribute('aria-pressed')).toBe('true');
    await user.click(leave);
    expect(fs.exit).toHaveBeenCalled();
  });

  it('is not offered when the browser does not allow it', async () => {
    fs.enabled = false;
    await open();
    expect(screen.queryByRole('button', { name: /full screen/i })).toBeNull();
    expect(screen.queryByRole('link', { name: /full screen/i })).toBeNull();
  });

  it('shows no error when the browser refuses', async () => {
    fs.request.mockRejectedValue(new Error('not allowed'));
    const { user } = await open();
    await user.click(button(/^Full screen$/));
    await settle();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(button(/^Full screen$/).getAttribute('aria-pressed')).toBe('false');
  });
});

// ---------------- 28. drafts and faults ----------------

describe('drafts and page faults', () => {
  const offer = (editingId: string | null) => api.draftsGet.mockResolvedValue({ key: STYLE_DRAFT_KEY, savedAt: new Date().toISOString(), value: styleDraft('Ember', editingId) });
  const note = () => screen.queryAllByRole('alert').find((a) => /was saved/.test(a.textContent ?? '')) ?? null;

  it('offers back a draft', async () => {
    offer(null);
    await open();
    expect(api.draftsGet).toHaveBeenCalledWith(STYLE_DRAFT_KEY);
    expect(norm(note()!.textContent)).toContain('"Ember"');
  });

  it('restores it in the editor, on the style it was editing, at #editor', async () => {
    offer('mine');
    api.looksList.mockResolvedValue([look('other', 'Frost'), look('mine', 'Ember')]);
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: /Restore the style/ }));
    await settle();
    expect(api.looksList).toHaveBeenCalled();
    expect(heading()).toBe('Style editor');
    expect(shown('StyleEditor', 'editing')).toBe('mine');
    expect(shown('StyleEditor', 'restored')).toBe('Ember');
    expect(location.hash).toBe('#editor');
    expect(note()).toBeNull();
  });

  it('restores it on no saved style when the one it was editing has gone', async () => {
    offer('gone');
    api.looksList.mockResolvedValue([look('other', 'Frost')]);
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: /Restore the style/ }));
    await settle();
    expect(shown('StyleEditor', 'editing')).toBe('null');
    expect(shown('StyleEditor', 'restored')).toBe('Ember');
  });

  it('still restores it when the styles cannot be read', async () => {
    offer('mine');
    api.looksList.mockRejectedValue(new Error('storage refused'));
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: /Restore the style/ }));
    await settle();
    expect(heading()).toBe('Style editor');
    expect(shown('StyleEditor', 'restored')).toBe('Ember');
  });

  it('discards it', async () => {
    offer(null);
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: /Discard the changes/ }));
    await settle();
    expect(api.draftsClear).toHaveBeenCalledWith(STYLE_DRAFT_KEY);
    expect(note()).toBeNull();
  });

  it('offers nothing without a draft', async () => {
    await open();
    expect(note()).toBeNull();
  });

  it('shows what went wrong in a page that fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    F.throwing.add('Demo');
    await open('#demo');
    expect(screen.getByText(/Something went wrong in the Demo room page/)).toBeTruthy();
    expect(screen.getByRole('navigation')).toBeTruthy();
  });
});

// ---------------- 29. the empty saber state ----------------

describe('the empty saber state', () => {
  const load = async () => { vi.resetModules(); return import('../../src/renderer/web/noSaber'); };

  it('is a board with no saber: idle, an empty library already read, nothing plugged, the card not shared', async () => {
    const { noSaberBoard: b } = await load();
    expect(b.status).toBe('idle');
    expect(b.saber).toBeNull();
    expect(b.info).toBeNull();
    expect(b.library).toEqual([]);
    expect(b.libraryLoaded).toBe(true);
    expect(b.card.shared).toBe(false);
    expect(b.plugged ?? []).toEqual([]);
    await expect(b.refreshLibrary()).resolves.toBeUndefined();
    await expect(b.setPresetStyles(0, { 1: 'x' }, 'label')).resolves.toBe(false);
  });

  it('is a workspace with no saber that does nothing when asked to change', async () => {
    const { noSaberWorkspace: w } = await load();
    expect(w.saber).toBeNull();
    expect(w.live).toBe(false);
    expect(w.loading).toBe(false);
    expect(w.plans).toEqual([]);
    expect(() => w.choose('someone')).not.toThrow();
    await expect(Promise.resolve(w.saveModel({} as never))).resolves.toBeUndefined();
    expect(w.saber).toBeNull();
  });
});

// ---------------- 30 to 32. font folders opened for the visit ----------------

type Fonts = typeof import('../../src/renderer/web/webFonts');
const loadFonts = async (): Promise<Fonts> => { vi.resetModules(); return import('../../src/renderer/web/webFonts'); };
const file = (path: string, body: string | Uint8Array<ArrayBuffer> = 'x') => ({ file: new File([body], path.split('/').pop()!), path });
/** A file the browser cannot read. */
function unreadable(path: string) {
  const f = new File(['lost'], path.split('/').pop()!);
  const fail = () => Promise.reject(new DOMException('The file could not be read.', 'NotReadableError'));
  Object.assign(f, { arrayBuffer: fail, text: fail, bytes: fail, stream: () => { throw new DOMException('The file could not be read.', 'NotReadableError'); } });
  return { file: f, path };
}

describe('opening a font folder', () => {
  let input: HTMLInputElement | null = null;
  beforeEach(() => {
    input = null;
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) { input = this; });
  });
  const withFiles = (el: HTMLInputElement, files: File[]) => Object.defineProperty(el, 'files', { configurable: true, value: Object.assign([...files], { item: (i: number) => files[i] ?? null }) });
  const rel = (path: string, body = 'x') => { const f = new File([body], path.split('/').pop()!); Object.defineProperty(f, 'webkitRelativePath', { value: path }); return f; };

  it('asks for a folder through a hidden input, and gives the fonts found in it', async () => {
    const w = await loadFonts();
    const result = w.openFontFolder();
    expect(input).not.toBeNull();
    expect(document.body.contains(input)).toBe(true);
    expect(input!.type).toBe('file');
    // As an attribute or as the property (jsdom does not reflect the property onto the attribute).
    expect(input!.hasAttribute('webkitdirectory') || (input as unknown as { webkitdirectory?: boolean }).webkitdirectory === true).toBe(true);
    expect(input!.multiple).toBe(true);
    withFiles(input!, [rel('Kylo/hum01.wav'), rel('Kylo/clsh/clsh1.wav')]);
    input!.dispatchEvent(new Event('change'));
    const r = await result;
    expect(r).toMatchObject({ added: ['Kylo'] });
    expect(document.body.contains(input)).toBe(false);
    expect(w.listOpenFonts().map((f) => f.folder)).toEqual(['Kylo']);
  });

  it('uses the file name for a file without a relative path', async () => {
    const w = await loadFonts();
    const result = w.openFontFolder();
    withFiles(input!, [new File(['x'], 'notes.txt')]);
    input!.dispatchEvent(new Event('change'));
    const r = await result;
    expect(r!.added).toEqual([]);
    expect(r!.skipped[0].name).toBe('notes.txt');
  });

  it('gives null, and removes the input, when the visitor backs out', async () => {
    const w = await loadFonts();
    const result = w.openFontFolder();
    input!.dispatchEvent(new Event('cancel'));
    expect(await result).toBeNull();
    expect(document.body.contains(input)).toBe(false);
  });
});

describe('fonts kept for the visit', () => {
  it('says when the folder picked has no sound font, naming it', async () => {
    const w = await loadFonts();
    const r = w.rememberFonts([file('Holiday/photos/beach.jpg'), file('Holiday/readme.txt')]);
    expect(r.added).toEqual([]);
    expect(r.skipped).toHaveLength(1);
    expect(r.skipped[0].name).toBe('Holiday');
    expect(r.skipped[0].why).toContain('No sound font was found in it');
    expect(w.listOpenFonts()).toEqual([]);
  });

  it('adds every font of a folder of fonts', async () => {
    const w = await loadFonts();
    const r = w.rememberFonts([file('Fonts/Kylo/hum01.wav'), file('Fonts/Ronin/hum/hum1.wav'), file('Fonts/Ember/clsh01.wav')]);
    expect([...r.added].sort()).toEqual(['Ember', 'Kylo', 'Ronin']);
    expect(w.listOpenFonts().map((f) => f.folder).sort()).toEqual(['Ember', 'Kylo', 'Ronin']);
  });

  it('replaces a font opened again from the same folder', async () => {
    const w = await loadFonts();
    w.rememberFonts([file('Kylo/hum01.wav', 'old'), file('Kylo/clsh01.wav', 'old')]);
    w.rememberFonts([file('Kylo/hum01.wav', 'brand new')]);
    const listed = w.listOpenFonts().filter((f) => f.folder === 'Kylo');
    expect(listed).toHaveLength(1);
    expect(listed[0].bytes).toBe('brand new'.length);
    const sounds = await w.readOpenFont('Kylo');
    expect(Object.keys(sounds.files)).toEqual(['hum01.wav']);
  });

  it('lists each font with its folder as name, its .wav count and bytes, no type or tracks, and SmoothSwing when it has it', async () => {
    const w = await loadFonts();
    w.rememberFonts([
      file('Ember/hum01.wav', 'hum!'), file('Ember/clsh/clsh1.wav', 'clash'), file('Ember/config.ini', 'humStart=200\n'), file('Ember/smoothsw.ini', 'Version=2\n'),
      file('Plain/hum.wav', 'hm'),
    ]);
    const ember = w.listOpenFonts().find((f) => f.folder === 'Ember')!;
    expect(ember.meta.name).toBe('Ember');
    expect(ember.report.files).toBe(2);
    expect(ember.bytes).toBe('hum!'.length + 'clash'.length + 'humStart=200\n'.length + 'Version=2\n'.length);
    expect(ember.report.type).toBe('unknown');
    expect(ember.support.type).toBe('unknown');
    expect(ember.support.tracks).toBe(0);
    expect(ember.support.smoothSwing).toBe(true);
    expect(w.listOpenFonts().find((f) => f.folder === 'Plain')!.support.smoothSwing).toBe(false);
  });
});

describe('reading a font opened for the visit', () => {
  it('reads only the playable sounds, keyed as the app keys them, and its ini files', async () => {
    const w = await loadFonts();
    w.rememberFonts([
      file('Ember/hum01.wav', 'hum!'), file('Ember/clsh/clsh3.wav', 'clash'), file('Ember/tr/001/000.wav', 'tr'),
      file('Ember/tracks/theme.wav', 'music'), file('Ember/track1.wav', 'music'), file('Ember/config.ini', 'humStart=200\nvolHum=10\n'), file('Ember/smoothsw.ini', 'Version=2\n'),
    ]);
    const s = await w.readOpenFont('Ember');
    expect(Object.keys(s.files).sort()).toEqual(['clsh/clsh3.wav', 'hum01.wav', 'tr/001/000.wav']);
    expect(new TextDecoder().decode(s.files['clsh/clsh3.wav'])).toBe('clash');
    expect(s.ini).toEqual({ humStart: '200', volHum: '10' });
    expect(s.smoothsw).toEqual({ Version: '2' });
    expect(s.bytes).toBe('hum!'.length + 'clash'.length + 'tr'.length);
    expect(s.skipped).toBe(0);
  });

  it('gives empty ini settings when there are none', async () => {
    const w = await loadFonts();
    w.rememberFonts([file('Kylo/hum01.wav')]);
    const s = await w.readOpenFont('Kylo');
    expect(s.ini).toEqual({});
    expect(s.smoothsw).toEqual({});
  });

  it('skips and counts a sound that cannot be read, and an ini that cannot be read is empty', async () => {
    const w = await loadFonts();
    w.rememberFonts([file('Kylo/hum01.wav', 'hum!'), unreadable('Kylo/clsh01.wav'), unreadable('Kylo/config.ini')]);
    const s = await w.readOpenFont('Kylo');
    expect(Object.keys(s.files)).toEqual(['hum01.wav']);
    expect(s.skipped).toBe(1);
    expect(s.bytes).toBe(4);
    expect(s.ini).toEqual({});
  });

  it('skips and counts the sounds past the size cap', async () => {
    const w = await loadFonts();
    const big = new Uint8Array(Math.ceil(FONT_BYTES_CAP * 0.45));
    w.rememberFonts([file('Huge/hum01.wav', big), file('Huge/clsh01.wav', big), file('Huge/blst01.wav', big)]);
    const s = await w.readOpenFont('Huge');
    const read = Object.values(s.files).reduce((n, b) => n + b.byteLength, 0);
    expect(Object.keys(s.files)).toHaveLength(2);
    expect(s.skipped).toBe(1);
    expect(s.bytes).toBe(read);
    expect(s.bytes).toBeLessThanOrEqual(FONT_BYTES_CAP);
  });

  it('says a font that is not open must be opened again', async () => {
    const w = await loadFonts();
    await expect(w.readOpenFont('Nowhere')).rejects.toThrow('The font "Nowhere" is not open here. Open its folder again.');
  });
});

