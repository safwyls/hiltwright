// @vitest-environment jsdom
// The app's shell (App.tsx): the sidebar and its shortcuts, the top bar and the status bar, a page that fails, the
// note offering back a style a crash took away, store problems, updates, the first-start offer and the guided tour,
// and the two pages that live in the shell: the Armory and the Controls console. The pages themselves are stubs
// (mShellFakes.ts) that show what the shell gives them; they have their own tests.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { defaultStyle, defaultTree } from '@hiltwright/core';
import * as F from './mShellFakes';
import { boardInfo, preset, saberRecord } from './cardTestFakes';
import type { SaberRecord } from '../../src/shared/api';
import { TOUR } from '../../src/renderer/src/tourSteps';
import { flattenTour, startForPage } from '../../src/renderer/src/tourEngine';
import { EXAMPLE_NAME } from '../../src/renderer/src/tourSaber';
import { TOUR_OFFERED_KEY, holdConnect, setTourLock, takeHeldConnect } from '../../src/renderer/src/tourLock';
import { STYLE_DRAFT_KEY, type StyleDraft } from '../../src/renderer/src/styleDraft';
import { batteryLabel } from '../../src/renderer/src/battery';
import { firmwareLine, infoFromRecord, draftModel, queuedLookIds } from '../../src/renderer/src/saberModel';
import { flowStatus, nextStep, type Workspace } from '../../src/renderer/src/workspace';
import { removeBlock, removeWords } from '../../src/renderer/src/armoryRemove';
import { QUICK_COMMANDS, destructiveReason } from '../../src/renderer/src/consoleCommands';
import { chipText, initialState, type UpdateState } from '../../src/shared/updates';

// Pages pull in WebGL (BladePreview), three.js (Demo) and their own API calls: each is a stub that shows its props.
vi.mock('../../src/renderer/src/board', async (orig) => { const f = await import('./mShellFakes'); return { ...(await orig<object>()), useBoard: () => f.useFakeBoard() }; });
vi.mock('../../src/renderer/src/Presets', async () => ({ Presets: (await import('./mShellFakes')).stub('Presets') }));
vi.mock('../../src/renderer/src/Fonts', async () => ({ Fonts: (await import('./mShellFakes')).stub('Fonts') }));
vi.mock('../../src/renderer/src/FontChoice', async () => ({ FontChoice: (await import('./mShellFakes')).stub('FontChoice') }));
vi.mock('../../src/renderer/src/Build', async () => ({ Build: (await import('./mShellFakes')).stub('Build') }));
vi.mock('../../src/renderer/src/Looks', async () => ({ Looks: (await import('./mShellFakes')).stub('Looks') }));
vi.mock('../../src/renderer/src/Wiring', async (orig) => ({ ...(await orig<object>()), Wiring: (await import('./mShellFakes')).stub('Wiring') }));
vi.mock('../../src/renderer/src/StyleEditor', async () => ({ StyleEditor: (await import('./mShellFakes')).stub('StyleEditor') }));
vi.mock('../../src/renderer/src/FontLibrary', async () => ({ FontLibrary: (await import('./mShellFakes')).stub('FontLibrary') }));
vi.mock('../../src/renderer/src/Display', async () => ({ Display: (await import('./mShellFakes')).stub('Display') }));
vi.mock('../../src/renderer/src/Visualizers', async () => ({ Visualizers: (await import('./mShellFakes')).stub('Visualizers') }));
vi.mock('../../src/renderer/src/VisualizerEditor', async () => ({ VisualizerEditor: (await import('./mShellFakes')).stub('VisualizerEditor') }));
vi.mock('../../src/renderer/src/Contributors', async () => ({ Contributors: (await import('./mShellFakes')).stub('Contributors') }));
vi.mock('../../src/renderer/src/Settings', async () => ({ Settings: (await import('./mShellFakes')).stub('Settings') }));
vi.mock('../../src/renderer/src/About', async () => ({ About: (await import('./mShellFakes')).stub('About') }));
vi.mock('../../src/renderer/src/Controls', async () => ({ SaberControls: (await import('./mShellFakes')).stub('Controls') }));
vi.mock('../../src/renderer/src/Demo', async () => ({ Demo: (await import('./mShellFakes')).demoStub() }));
// The tour's overlay is tested on its own: here a dialog showing the step, with the shell's callbacks kept.
vi.mock('../../src/renderer/src/Tour', async (orig) => {
  const { createElement } = await import('react');
  const tour = (await import('./mShellFakes')).lastProps;
  return {
    ...(await orig<object>()),
    Tour: (p: { index: number; page: string; onIndex: (i: number) => void; onEnd: () => void }) => {
      tour.Tour = p as unknown as Record<string, unknown>;
      return createElement('div', { role: 'dialog', 'aria-label': 'Tour stub' },
        createElement('p', null, `index: ${p.index}`),
        createElement('button', { type: 'button', onClick: () => p.onIndex(p.index + 1) }, 'Tour next'),
        createElement('button', { type: 'button', onClick: () => p.onEnd() }, 'End tour'));
    },
  };
});

import { App } from '../../src/renderer/src/App';

// ---------------- fakes ----------------

const DATA = 'C:\\Users\\owner\\AppData\\Roaming\\Hiltwright';
const api = {
  setActive: vi.fn(), draftsGet: vi.fn(), draftsClear: vi.fn(), pageCrash: vi.fn(), storeProblems: vi.fn(), userDataPath: vi.fn(), openPath: vi.fn(),
  fontsOpen: vi.fn(), remove: vi.fn(), exportShare: vi.fn(), importShare: vi.fn(), updState: vi.fn(), updCheck: vi.fn(), updDownload: vi.fn(), looksList: vi.fn(),
};

function installApi() {
  (window as unknown as { hiltwright: unknown }).hiltwright = F.fakeWindowApi({ appVersion: '9.8.7', platform: 'win32' }, {
    theme: { initial: 'station', set: vi.fn(async (id: string) => id) },
    looks: { list: api.looksList },
    tour: { setActive: api.setActive },
    drafts: { get: api.draftsGet, clear: api.draftsClear, put: vi.fn(async () => undefined) },
    app: { pageCrash: api.pageCrash, storeProblems: api.storeProblems, userDataPath: api.userDataPath, openPath: api.openPath, boardAccess: vi.fn(async () => true) },
    fontLibrary: { open: api.fontsOpen, list: vi.fn(async () => []) },
    library: { remove: api.remove, exportShare: api.exportShare, importShare: api.importShare, list: vi.fn(async () => []) },
    updates: { state: api.updState, onChange: vi.fn(() => () => undefined), check: api.updCheck, download: api.updDownload, install: vi.fn(), beta: vi.fn(async () => false), setBeta: vi.fn() },
    usb: { proffieBoards: vi.fn(async () => []) },
  });
}

const latest = (): UpdateState => ({ ...initialState('9.8.7', true), phase: 'latest' });

// jsdom has no layout, so no scrollIntoView; the console keeps its last line in view.
beforeAll(() => { Element.prototype.scrollIntoView = vi.fn(); });

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(TOUR_OFFERED_KEY, '2026-11-01T10:00:00.000Z');
  F.resetStubs();
  F.resetBoard();
  for (const f of Object.values(api)) f.mockReset();
  api.setActive.mockResolvedValue(true);
  api.draftsGet.mockResolvedValue(null);
  api.draftsClear.mockResolvedValue(undefined);
  api.pageCrash.mockResolvedValue(null);
  api.storeProblems.mockResolvedValue([]);
  api.userDataPath.mockResolvedValue(DATA);
  api.openPath.mockResolvedValue(undefined);
  api.fontsOpen.mockResolvedValue(undefined);
  api.remove.mockResolvedValue(undefined);
  api.exportShare.mockResolvedValue(null);
  api.importShare.mockResolvedValue(null);
  api.updState.mockResolvedValue(latest());
  api.updCheck.mockResolvedValue(latest());
  api.looksList.mockResolvedValue([]);
  installApi();
});
afterEach(() => { cleanup(); setTourLock(false); takeHeldConnect(); vi.restoreAllMocks(); });

// ---------------- sabers ----------------

const identity = (serial: string | null, version: string | null = 'v8.10 hiltwright', config: string | null = null) => ({
  usbSerial: serial, configName: config, version, prop: version ? 'fett263' : null, buttons: version ? 2 : null, installed: version ? 'Nov 20 2026 10:00:00' : null, pixelBlades: [132], bladeConfig: 0,
});
const PRESETS = [preset('SmthJedi', 'Jedi'), preset('SmthGrey', 'Grey'), preset('RgueCmdr', 'Rogue')];
function kylo(over: Partial<SaberRecord> = {}) { return saberRecord({ id: 'kylo', name: 'Kylo', identity: identity('USB-KYLO', 'v8.10 hiltwright', 'config/hiltwright_kylo_custom.h'), presets: PRESETS, fonts: ['SmthJedi', 'SmthGrey'], lastSeen: '2026-11-20T10:00:00.000Z', ...over }); }
const obi = () => saberRecord({ id: 'obi', name: 'Obi', identity: identity('USB-OBI', 'v7.14', 'config/obi_old.h'), presets: [preset('Obi1')], lastSeen: '2026-10-02T10:00:00.000Z' });
const quinlan = () => saberRecord({ id: 'quinlan', name: 'Quinlan', identity: identity('USB-QUI'), presets: [] });
const ahab = () => saberRecord({ id: 'ahab', name: 'Ahab', planned: true, identity: identity(null, null), presets: [], model: { name: 'hiltwright_ahab', board: 'V2', buttons: 2, prop: 'fett263', blades: [], presets: [] } as unknown as SaberRecord['model'] });

const liveInfo = (s: SaberRecord, over: Parameters<typeof boardInfo>[0] = {}) => boardInfo({ ...infoFromRecord(s), battery: 3.91, ...over });
/** The board with this saber plugged in, connected and read. */
function connected(s: SaberRecord, library: SaberRecord[] = [s], over: Record<string, unknown> = {}) {
  return { status: 'connected', portName: 'COM5', saber: s, info: liveInfo(s), library, libraryLoaded: true, plugged: [{ serial: s.identity.usbSerial, port: 'COM5' }], ...over };
}

const styleDraft = (name: string): StyleDraft => ({ version: 1, draft: { doc: { ...defaultStyle(), name }, tree: defaultTree(), mode: 'simple' }, editingId: null, savedMode: 'simple', origin: null, docChanged: true, treeChanged: false });

// ---------------- helpers ----------------

/** Let pending promises (the API's answers, and what the shell does with them) run. */
const settle = async () => { await act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); }); await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const norm = (s: string | null | undefined) => (s ?? '').replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
const squash = (s: string | null | undefined) => norm(s).replace(/\s/g, '');

async function start(board: Record<string, unknown> = {}) {
  F.resetBoard({ libraryLoaded: true, ...board });
  const user = userEvent.setup({ delay: null });
  const r = render(<App />);
  await settle();
  return { user, ...r };
}

/** The sidebar's pages, in its order, and the stub each shows (null: drawn by the shell itself). */
const PAGES: { title: RegExp; heading: RegExp; stub: string | null; mode?: string }[] = [
  { title: /^Armory$/, heading: /^Armory$/, stub: null },
  { title: /^1\s*Wiring/, heading: /^Wiring$/, stub: 'Wiring' },
  { title: /^2\s*Fonts/, heading: /^Fonts$/, stub: 'FontChoice' },
  { title: /^3\s*Presets/, heading: /^Presets$/, stub: 'Presets', mode: 'install' },
  { title: /^4\s*Display/, heading: /^Display$/, stub: 'Display' },
  { title: /^5\s*Card/, heading: /^Card$/, stub: 'Fonts', mode: 'install' },
  { title: /^6\s*Build & Flash/, heading: /^Build & Flash$/, stub: 'Build' },
  { title: /Presets/, heading: /^Live presets$/, stub: 'Presets', mode: 'live' },
  { title: /^Controls/, heading: /^Controls$/, stub: 'Controls' },
  { title: /Card/, heading: /Card/, stub: 'Fonts', mode: 'live' },
  { title: /^Styles/, heading: /^Styles$/, stub: 'Looks' },
  { title: /^Style editor/, heading: /^Style editor$/, stub: 'StyleEditor' },
  { title: /^Font library/, heading: /^Font library$/, stub: 'FontLibrary' },
  { title: /^Visualizers/, heading: /^Visualizers$/, stub: 'Visualizers' },
  { title: /^Visualizer editor/, heading: /^Visualizer editor$/, stub: 'VisualizerEditor' },
  { title: /^Contributors/, heading: /^Contributors$/, stub: 'Contributors' },
  { title: /^Demo room/, heading: /^Demo room$/, stub: 'Demo' },
  { title: /^Settings/, heading: /^Settings$/, stub: 'Settings' },
  { title: /^About/, heading: /^About$/, stub: 'About' },
];
const ARMORY = 0, WIRING = 1, PRESETS_I = 3, DISPLAY = 4, CARD = 5, BUILD = 6, LIVE_PRESETS = 7, CONTROLS = 8, LIVE_CARD = 9, STYLES = 10, EDITOR = 11, VISUALIZERS = 13, VIZ_EDITOR = 14, DEMO = 16, SETTINGS = 17, ABOUT = 18;

const nav = () => screen.getByRole('navigation');
const links = () => within(nav()).getAllByRole('link');
function link(i: number) {
  const l = links()[i];
  expect(norm(l.textContent)).toMatch(PAGES[i].title);
  return l;
}
const heading = () => norm(screen.getByRole('heading', { level: 1 }).textContent);
const region = (name: string) => screen.queryByRole('region', { name: `${name} stub` });
const shown = (name: string, label: string) => {
  const r = region(name);
  if (!r) throw new Error(`${name} is not showing`);
  return within(r).getByText(new RegExp(`^${label}: `)).textContent!.replace(`${label}: `, '');
};
const banner = () => screen.getByRole('banner');
const footer = () => screen.getByRole('contentinfo');
const go = async (user: ReturnType<typeof userEvent.setup>, i: number) => { await user.click(link(i)); await settle(); };
const ctrl = (key: string, extra: Partial<KeyboardEventInit> = {}) => act(() => { fireEvent.keyDown(document.body, { key, code: /\d/.test(key) ? `Digit${key}` : key, ctrlKey: true, ...extra }); });
const quietErrors = () => vi.spyOn(console, 'error').mockImplementation(() => undefined);

// ---------------- 1. start ----------------

describe('when it starts', () => {
  it('opens on the Armory, its link alone marked as the current page', async () => {
    await start();
    expect(heading()).toBe('Armory');
    expect(link(ARMORY).getAttribute('aria-current')).toBe('page');
    expect(links().filter((l) => l.getAttribute('aria-current') === 'page')).toHaveLength(1);
  });

  it('tells main once that no tour is running, in case a reload left one on', async () => {
    await start();
    expect(api.setActive).toHaveBeenCalledTimes(1);
    expect(api.setActive).toHaveBeenCalledWith(false);
  });

  it('names Hiltwright and its version in the status bar', async () => {
    await start();
    expect(norm(footer().textContent)).toContain('Hiltwright 9.8.7');
  });
});

// ---------------- 2. pages ----------------

describe('moving between pages', () => {
  it('shows each sidebar link\'s page and sets the heading, marking that link alone as current', async () => {
    const { user } = await start(connected(kylo()));
    for (const [i, p] of PAGES.entries()) {
      if (i === ARMORY || i === DEMO) continue;
      await go(user, i);
      expect(heading(), `link ${i}`).toMatch(p.heading);
      if (p.stub) expect(region(p.stub), `link ${i}`).not.toBeNull();
      if (p.mode) expect(shown(p.stub!, 'mode')).toBe(p.mode);
      expect(link(i).getAttribute('aria-current')).toBe('page');
      expect(links().filter((l) => l.getAttribute('aria-current') === 'page')).toHaveLength(1);
    }
  });

  it('brings the Armory back from another page', async () => {
    const { user } = await start();
    await go(user, BUILD);
    await go(user, ARMORY);
    expect(heading()).toBe('Armory');
    expect(screen.getByRole('listbox', { name: 'Sabers to pick from' })).toBeTruthy();
  });

  it('numbers Install\'s pages one to six, Display among them, and no other page', async () => {
    await start();
    expect(links().map((l) => l.querySelector('.stepn')?.textContent ?? null)).toEqual(PAGES.map((_p, i) => (i >= WIRING && i <= BUILD ? String(i) : null)));
  });

  it('gives Install the picked saber and Live the plugged-in one', async () => {
    const { user } = await start(connected(kylo(), [kylo(), ahab()]));
    await user.click(within(screen.getByRole('listbox', { name: 'Sabers to pick from' })).getByRole('option', { name: /Ahab/ }));
    await settle();
    await go(user, PRESETS_I);
    expect(shown('Presets', 'saber')).toBe('Ahab');
    expect(shown('Presets', 'mode')).toBe('install');
    await go(user, LIVE_PRESETS);
    expect(shown('Presets', 'saber')).toBe('Kylo');
    expect(shown('Presets', 'mode')).toBe('live');
    await go(user, LIVE_CARD);
    expect(shown('Fonts', 'saber')).toBe('Kylo');
    expect(shown('Fonts', 'mode')).toBe('live');
    await go(user, DISPLAY);
    expect(shown('Display', 'saber')).toBe('Ahab');
    await go(user, CARD);
    expect(shown('Fonts', 'saber')).toBe('Ahab');
    expect(shown('Fonts', 'mode')).toBe('install');
  });

  it('says the demo room is opening until it has loaded', async () => {
    const { user } = await start();
    F.closeDemoGate();
    await user.click(link(DEMO));
    expect(heading()).toBe('Demo room');
    expect(screen.getByText(/Opening the demo room…/)).toBeTruthy();
    expect(region('Demo')).toBeNull();
    await act(async () => { F.demoGate.release(); await F.demoGate.promise; });
    await settle();
    expect(region('Demo')).not.toBeNull();
    expect(screen.queryByText(/Opening the demo room…/)).toBeNull();
  });
});

// ---------------- 3. shortcuts ----------------

describe('Ctrl and a number', () => {
  it('Ctrl+1 to Ctrl+9 open the first nine pages in sidebar order', async () => {
    const { user } = await start();
    await go(user, BUILD);
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
      await ctrl(String(n));
      await settle();
      expect(heading(), `Ctrl+${n}`).toMatch(PAGES[n - 1].heading);
    }
  });

  it.each([['Alt', { altKey: true }], ['Shift', { shiftKey: true }]] as const)('does nothing with %s held as well', async (_k, extra) => {
    await start();
    await ctrl('6', extra);
    await settle();
    expect(heading()).toBe('Armory');
  });

  it('does nothing for Ctrl+0', async () => {
    const { user } = await start();
    await go(user, WIRING);
    await ctrl('0');
    await settle();
    expect(heading()).toBe('Wiring');
  });

  it('names each of the first nine links\' shortcut in its title', async () => {
    await start();
    expect(links().slice(0, 9).map((l) => l.getAttribute('title'))).toEqual(['Ctrl+1', 'Ctrl+2', 'Ctrl+3', 'Ctrl+4', 'Ctrl+5', 'Ctrl+6', 'Ctrl+7', 'Ctrl+8', 'Ctrl+9']);
  });

  it('does not claim a shortcut for the links past the ninth, which have none', async () => {
    await start();
    for (const l of links().slice(9)) expect(l.getAttribute('title') ?? '').not.toMatch(/Ctrl\+\d/);
  });
});

// ---------------- 4. leave guard ----------------

describe('visualizers and their editor', () => {
  const call = async (stub: string, prop: string, ...args: unknown[]) => { await act(async () => { (F.lastProps[stub][prop] as (...a: unknown[]) => void)(...args); }); await settle(); };
  const viz = (id: string) => ({ id, name: id, by: '', about: '', play: 'loop', seconds: 2, for: [], elements: [] });

  it('opens the one picked on Visualizers or Display, each time afresh, and a new one from nothing', async () => {
    const { user } = await start(connected(kylo()));
    await go(user, VISUALIZERS);
    await call('Visualizers', 'onEdit', viz('viz_one'));
    expect(heading()).toBe('Visualizer editor');
    expect(shown('VisualizerEditor', 'editing')).toBe('viz_one');
    await go(user, DISPLAY);
    await call('Display', 'onEdit', viz('viz_two'));
    expect(shown('VisualizerEditor', 'editing')).toBe('viz_two');
    const before = F.mounts.VisualizerEditor;
    await call('VisualizerEditor', 'onOpen', null);
    expect(shown('VisualizerEditor', 'editing')).toBe('null');
    expect(F.mounts.VisualizerEditor).toBe(before + 1);
    await call('VisualizerEditor', 'onLibrary');
    expect(heading()).toBe('Visualizers');
    await call('Visualizers', 'onDisplay');
    expect(heading()).toBe('Display');
  });

  it('asks before unsaved work in the editor is left', async () => {
    const { user } = await start();
    await go(user, VIZ_EDITOR);
    await user.click(screen.getByRole('button', { name: 'Install leave guard' }));
    await user.click(link(STYLES)); await settle();
    expect(heading()).toBe('Visualizer editor');
    await act(async () => { F.guard.proceed!(); }); await settle();
    expect(heading()).toBe('Styles');
  });
});

describe('unsaved work in the Style editor', () => {
  async function inEditorWithGuard() {
    const s = await start();
    await go(s.user, EDITOR);
    await s.user.click(screen.getByRole('button', { name: 'Install leave guard' }));
    return s;
  }

  it('asks before a sidebar link leaves, and moves only once told to proceed', async () => {
    const { user } = await inEditorWithGuard();
    await user.click(link(WIRING));
    await settle();
    expect(F.guard.calls).toBe(1);
    expect(heading()).toBe('Style editor');
    await act(async () => { F.guard.proceed!(); });
    await settle();
    expect(heading()).toBe('Wiring');
  });

  it('asks before a shortcut leaves too', async () => {
    await inEditorWithGuard();
    await ctrl('7');
    await settle();
    expect(F.guard.calls).toBe(1);
    expect(heading()).toBe('Style editor');
    await act(async () => { F.guard.proceed!(); });
    await settle();
    expect(heading()).toBe('Build & Flash');
  });

  it('does not ask when the page chosen is the one showing', async () => {
    const { user } = await inEditorWithGuard();
    await user.click(link(EDITOR));
    await settle();
    expect(F.guard.calls).toBe(0);
    expect(heading()).toBe('Style editor');
  });

  it('asks before the tour starts', async () => {
    const { user } = await inEditorWithGuard();
    await user.click(screen.getByRole('button', { name: 'Take the tour' }));
    await settle();
    expect(F.guard.calls).toBe(1);
    expect(api.setActive).not.toHaveBeenCalledWith(true);
    expect(screen.queryByRole('dialog', { name: 'Tour stub' })).toBeNull();
    await act(async () => { F.guard.proceed!(); });
    await settle();
    expect(api.setActive).toHaveBeenCalledWith(true);
    expect(screen.getByRole('dialog', { name: 'Tour stub' })).toBeTruthy();
  });

  it('asks before a draft is restored', async () => {
    api.draftsGet.mockResolvedValue({ key: STYLE_DRAFT_KEY, savedAt: new Date().toISOString(), value: styleDraft('Ember') });
    const { user } = await inEditorWithGuard();
    await user.click(screen.getByRole('button', { name: /Restore the style/ }));
    await settle();
    expect(F.guard.calls).toBe(1);
    expect(shown('StyleEditor', 'restored')).toBe('null');
    await act(async () => { F.guard.proceed!(); });
    await settle();
    expect(shown('StyleEditor', 'restored')).toBe('Ember');
  });
});

// ---------------- 5. no saber ----------------

describe('with no saber and no board', () => {
  it('says so in the top bar, the status bar and the Armory', async () => {
    await start({ status: 'idle', library: [], libraryLoaded: true });
    expect(norm(banner().textContent)).toContain('No saber yet');
    expect(norm(banner().textContent)).toContain('plug one in, or plan one in the Armory');
    expect(norm(banner().textContent)).toContain('Not connected');
    expect(norm(footer().textContent)).toContain('No saber yet');
    expect(norm(screen.getByRole('listbox', { name: 'Sabers to pick from' }).textContent)).toContain('No sabers yet. Plug one in and it is remembered, or start a new one to set up ahead.');
    expect(screen.getByText('Start here')).toBeTruthy();
  });

  it('connects, letting the owner choose a port, when Connect is pressed', async () => {
    const { user } = await start({ status: 'idle' });
    await user.click(within(banner()).getByRole('button', { name: 'Connect' }));
    expect(F.board.connect).toHaveBeenCalledWith(true);
  });

  it('says it is reading the sabers until the list has been read', async () => {
    await start({ status: 'idle', library: [], libraryLoaded: false });
    expect(norm(banner().textContent)).toContain('Reading your sabers…');
    expect(norm(footer().textContent)).toContain('Reading your sabers…');
    expect(norm(screen.getByRole('listbox', { name: 'Sabers to pick from' }).textContent)).toContain('Reading your sabers…');
    expect(norm(banner().textContent)).not.toContain('No saber yet');
  });
});

// ---------------- 6. connection ----------------

describe('the connection', () => {
  it.each([['connecting', 'Opening port…'], ['reading', 'Reading the saber…']])('while %s says "%s", with Connect disabled', async (status, words) => {
    await start({ status, library: [kylo()] });
    expect(norm(banner().textContent)).toContain(words);
    const button = within(banner()).queryByRole('button', { name: /Connect/ });
    expect(button === null || (button as HTMLButtonElement).disabled).toBe(true);
  });

  it.each([['error', 'Error'], ['no-port', 'No saber found']])('says "%s" as "%s"', async (status, words) => {
    await start({ status, error: 'boom', library: [kylo()] });
    expect(norm(banner().textContent)).toContain(words);
  });

  it('when connected names the port, and disconnects on Disconnect', async () => {
    const { user } = await start(connected(kylo()));
    expect(norm(banner().textContent)).toContain('Connected · COM5');
    await user.click(within(banner()).getByRole('button', { name: 'Disconnect' }));
    expect(F.board.disconnect).toHaveBeenCalled();
  });

  it('names the saber it is switching to', async () => {
    await start({ status: 'idle', library: [kylo(), quinlan()], switchingTo: { serial: 'USB-QUI', name: 'Quinlan' } });
    expect(norm(banner().textContent)).toContain('Connecting to Quinlan…');
  });

  it.each([3.91, 1.2])('shows the battery reading %f as the battery chip words', async (v) => {
    const s = kylo();
    await start(connected(s, [s], { info: liveInfo(s, { battery: v }) }));
    expect(norm(banner().textContent)).toContain(batteryLabel(v));
  });
});

// ---------------- 7. the saber worked on ----------------

describe('the saber worked on', () => {
  it('plugged in: its name, "plugged in", and its firmware line', async () => {
    const s = kylo();
    await start(connected(s));
    expect(norm(banner().textContent)).toContain('Kylo');
    expect(norm(banner().textContent)).toContain('plugged in');
    expect(norm(banner().textContent)).not.toContain('not plugged in');
    expect(squash(footer().textContent)).toContain(squash('Working on Kylo plugged in'));
    expect(norm(footer().textContent)).toContain(firmwareLine(liveInfo(s), 'Kylo')!);
  });

  it('not plugged in: says so, and the firmware it last read', async () => {
    const s = kylo();
    await start({ status: 'idle', library: [s] });
    expect(norm(banner().textContent)).toContain('Kylo');
    expect(norm(banner().textContent)).toContain('not plugged in');
    expect(norm(footer().textContent)).toContain(`Last read: ${firmwareLine(infoFromRecord(s), 'Kylo')}`);
  });

  it('planned: "planned ahead" and "planned, not seen yet"', async () => {
    await start({ status: 'idle', library: [ahab()] });
    expect(norm(banner().textContent)).toContain('Ahab');
    expect(norm(banner().textContent)).toContain('planned ahead');
    expect(norm(footer().textContent)).toContain('planned, not seen yet');
  });

  it('puts the number of styles waiting for a build on the Build & Flash link', async () => {
    const s = kylo({ model: { name: 'hiltwright_kylo', board: 'V2', buttons: 2, prop: 'fett263', blades: [{ id: 'b1', role: 'main', type: 'pixel', pixels: 132, order: 'GRB', extra: [], leds: [], parallel: 1, wiring: { kind: 'own', dataPin: 'bladePin', powerPins: ['bladePowerPin2', 'bladePowerPin3'] } }], looks: [], presets: PRESETS.map((p, i) => ({ name: p.name, font: p.font, track: '', looks: i === 0 ? ['hw_aurora'] : i === 1 ? ['hw_lava'] : [] })) } as unknown as SaberRecord['model'] });
    const queued = queuedLookIds(draftModel(infoFromRecord(s), s), s.firmware).length;
    expect(queued).toBe(2);
    await start({ status: 'idle', library: [s] });
    expect(within(link(BUILD)).getByLabelText(`${queued} queued`)).toBeTruthy();
  });

  it('has no badge when nothing is waiting', async () => {
    await start({ status: 'idle', library: [kylo()] });
    expect(within(link(BUILD)).queryByLabelText(/queued/)).toBeNull();
  });
});

// ---------------- 8. a page that fails ----------------

describe('a page that fails', () => {
  it('shows what went wrong in that page, keeps the sidebar working, and tries again', async () => {
    quietErrors();
    F.throwing.add('Build');
    const { user } = await start();
    await go(user, BUILD);
    const alert = screen.getByRole('alert');
    expect(norm(alert.textContent)).toContain('Something went wrong in the Build & Flash page');
    await go(user, WIRING);
    expect(region('Wiring')).not.toBeNull();
    expect(screen.queryByText(/Something went wrong/)).toBeNull();
    await go(user, BUILD);
    expect(screen.getByText(/Something went wrong in the Build & Flash page/)).toBeTruthy();
    F.throwing.delete('Build');
    const reads = api.draftsGet.mock.calls.length;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await settle();
    expect(region('Build')).not.toBeNull();
    expect(screen.queryByText(/Something went wrong/)).toBeNull();
    expect(api.draftsGet.mock.calls.length).toBeGreaterThan(reads);
  });

  it('names the page by its title', async () => {
    quietErrors();
    F.throwing.add('Looks');
    const { user } = await start();
    await go(user, STYLES);
    expect(screen.getByText(/Something went wrong in the Styles page/)).toBeTruthy();
  });
});

// ---------------- 9. draft offer ----------------

describe('a style a crash took away', () => {
  const offer = () => api.draftsGet.mockResolvedValue({ key: STYLE_DRAFT_KEY, savedAt: new Date().toISOString(), value: styleDraft('Ember') });
  const note = () => screen.queryAllByRole('alert').find((a) => /was saved/.test(a.textContent ?? '')) ?? null;

  it('reads the draft kept under the editor\'s key', async () => {
    await start();
    expect(api.draftsGet).toHaveBeenCalledWith(STYLE_DRAFT_KEY);
  });

  it('says Hiltwright stopped when the page crashed', async () => {
    offer();
    api.pageCrash.mockResolvedValue({ reason: 'crashed', exitCode: 1, at: new Date().toISOString() });
    await start();
    expect(norm(note()!.textContent)).toContain('Hiltwright stopped before "Ember" was saved.');
  });

  it('says Hiltwright closed when it was not a crash', async () => {
    offer();
    await start();
    expect(norm(note()!.textContent)).toContain('Hiltwright closed');
    expect(norm(note()!.textContent)).toContain('"Ember"');
  });

  it('shows above whatever page is open', async () => {
    offer();
    const { user } = await start();
    await go(user, WIRING);
    expect(note()).not.toBeNull();
  });

  it('opens the Style editor on the draft when restored, and goes', async () => {
    offer();
    const { user } = await start();
    await user.click(screen.getByRole('button', { name: /Restore the style/ }));
    await settle();
    expect(heading()).toBe('Style editor');
    expect(shown('StyleEditor', 'restored')).toBe('Ember');
    expect(note()).toBeNull();
  });

  it('clears the draft when discarded, and goes', async () => {
    offer();
    const { user } = await start();
    await user.click(screen.getByRole('button', { name: /Discard the changes/ }));
    await settle();
    expect(api.draftsClear).toHaveBeenCalledWith(STYLE_DRAFT_KEY);
    expect(note()).toBeNull();
    expect(heading()).toBe('Armory');
  });

  it('shows nothing when there is no draft', async () => {
    await start();
    expect(note()).toBeNull();
  });

  it('shows nothing when the draft cannot be read', async () => {
    api.draftsGet.mockRejectedValue(new Error('disk gone'));
    await start();
    expect(note()).toBeNull();
  });
});

// ---------------- 10. store problems ----------------

describe('data files that could not be read', () => {
  const PROBLEMS = [
    { store: 'saber list', keptAs: 'library.broken-1.json', startedFrom: 'backup', place: 'data' },
    { store: 'font details', keptAs: 'fonts.broken-1.json', startedFrom: 'nothing', place: 'fonts' },
    { store: 'styles', keptAs: 'looks.broken-1.json', startedFrom: 'readable records', place: 'data' },
  ];
  const notes = () => screen.queryAllByRole('alert').filter((a) => /could not be read/.test(a.textContent ?? ''));
  const noteFor = (store: string) => notes().find((a) => a.textContent?.includes(`Your ${store} could`))!;

  it('has one note for each, saying where the file was kept and how Hiltwright started', async () => {
    api.storeProblems.mockResolvedValue(PROBLEMS);
    await start();
    expect(notes()).toHaveLength(3);
    expect(norm(noteFor('saber list').textContent)).toContain("Your saber list could not be read. The file was kept as library.broken-1.json in Hiltwright's data folder, and Hiltwright started from its backup copy.");
    expect(norm(noteFor('font details').textContent)).toContain('Your font details could not be read. The file was kept as fonts.broken-1.json in the font library folder, and Hiltwright started with an empty one.');
    expect(norm(noteFor('styles').textContent)).toContain("Your styles could not be read. The file was kept as looks.broken-1.json in Hiltwright's data folder, and Hiltwright started with the entries it could read.");
  });

  it('opens the right folder for each', async () => {
    api.storeProblems.mockResolvedValue(PROBLEMS);
    const { user } = await start();
    await user.click(within(noteFor('font details')).getByRole('button', { name: /Open folder/ }));
    await settle();
    expect(api.fontsOpen).toHaveBeenCalledTimes(1);
    expect(api.fontsOpen.mock.calls[0][0]).toBeUndefined();
    await user.click(within(noteFor('saber list')).getByRole('button', { name: /Open folder/ }));
    await settle();
    expect(api.openPath).toHaveBeenCalledWith(DATA);
  });

  it('dismisses one note only, and keeps it dismissed after another page', async () => {
    api.storeProblems.mockResolvedValue(PROBLEMS);
    const { user } = await start();
    await user.click(within(noteFor('styles')).getByRole('button', { name: /Dismiss/ }));
    await settle();
    expect(notes()).toHaveLength(2);
    expect(notes().some((n) => n.textContent?.includes('Your styles'))).toBe(false);
    await go(user, WIRING);
    await go(user, ARMORY);
    expect(notes()).toHaveLength(2);
    expect(notes().some((n) => n.textContent?.includes('Your styles'))).toBe(false);
  });

  it('shows none when the problems cannot be read', async () => {
    api.storeProblems.mockRejectedValue(new Error('no'));
    await start();
    expect(notes()).toHaveLength(0);
  });
});

// ---------------- 11. updates ----------------

describe('updates', () => {
  it('shows the chip\'s words in the status bar, and opens About with the updates view while it downloads', async () => {
    const s: UpdateState = { ...initialState('9.8.7', true), phase: 'downloading', version: '0.4.0', percent: 40 };
    api.updState.mockResolvedValue(s);
    const { user } = await start();
    const chip = within(footer()).getByRole('button', { name: new RegExp(chipText(s)!) });
    expect(chipText(s)).toBe('Downloading, 40%');
    await user.click(chip);
    await settle();
    expect(heading()).toBe('About');
    expect(shown('About', 'updates')).toBe('view');
  });

  it('starts the download from the chip when a version is available, staying on the page', async () => {
    const s: UpdateState = { ...initialState('9.8.7', true), phase: 'available', version: '0.4.0' };
    api.updState.mockResolvedValue(s);
    api.updDownload.mockResolvedValue({ ...s, phase: 'downloading', percent: 0 });
    const { user } = await start();
    await user.click(within(footer()).getByRole('button', { name: /Version 0\.4\.0 is available/ }));
    await settle();
    expect(api.updDownload).toHaveBeenCalledTimes(1);
    expect(heading()).toBe('Armory');
  });

  it('shows no chip when there is nothing to say', async () => {
    await start();
    expect(within(footer()).queryByRole('button', { name: /Version|update/i })).toBeNull();
  });
});

// ---------------- 12. first-start offer ----------------

describe('the first-start offer', () => {
  const offerDialog = () => screen.queryByRole('dialog', { name: 'New to Hiltwright?' });

  it('offers the tour, with "Take a five-minute tour" focused', async () => {
    localStorage.removeItem(TOUR_OFFERED_KEY);
    await start();
    expect(offerDialog()).not.toBeNull();
    expect(document.activeElement).toBe(within(offerDialog()!).getByRole('button', { name: 'Take a five-minute tour' }));
    expect(within(offerDialog()!).getByRole('button', { name: 'Not now' })).toBeTruthy();
  });

  it.each(['Not now', 'Escape'])('%s closes it and remembers it was answered', async (how) => {
    localStorage.removeItem(TOUR_OFFERED_KEY);
    const { user, unmount } = await start();
    if (how === 'Escape') await user.keyboard('{Escape}');
    else await user.click(screen.getByRole('button', { name: 'Not now' }));
    await settle();
    expect(offerDialog()).toBeNull();
    const stored = localStorage.getItem(TOUR_OFFERED_KEY);
    expect(stored).toBeTruthy();
    expect(Number.isNaN(new Date(stored!).getTime())).toBe(false);
    expect(api.setActive).not.toHaveBeenCalledWith(true);
    unmount();
    render(<App />);
    await settle();
    expect(offerDialog()).toBeNull();
  });

  it('starts the tour at step 1 from "Take a five-minute tour", and remembers the answer', async () => {
    localStorage.removeItem(TOUR_OFFERED_KEY);
    const { user } = await start();
    await user.click(screen.getByRole('button', { name: 'Take a five-minute tour' }));
    await settle();
    expect(localStorage.getItem(TOUR_OFFERED_KEY)).toBeTruthy();
    expect(api.setActive).toHaveBeenCalledWith(true);
    expect(within(screen.getByRole('dialog', { name: 'Tour stub' })).getByText('index: 0')).toBeTruthy();
    expect(offerDialog()).toBeNull();
  });

  it('is not offered once answered', async () => {
    await start();
    expect(offerDialog()).toBeNull();
  });
});

// ---------------- 13. starting the tour ----------------

describe('starting the tour', () => {
  const steps = flattenTour(TOUR);
  const tourIndex = () => (F.lastProps.Tour as { index: number } | undefined)?.index;
  const tourOn = () => screen.queryByRole('dialog', { name: 'Tour stub' });

  it('"Take the tour" starts at step 1', async () => {
    const { user } = await start();
    await go(user, BUILD);
    await user.click(screen.getByRole('button', { name: 'Take the tour' }));
    await settle();
    expect(api.setActive).toHaveBeenCalledWith(true);
    expect(tourOn()).not.toBeNull();
    expect(tourIndex()).toBe(0);
  });

  it.each([[BUILD, 'build'], [EDITOR, 'editor'], [ARMORY, 'armory'], [CONTROLS, 'diag']] as const)('"Show me this page" on page %i starts at its chapter', async (i, page) => {
    const { user } = await start();
    if (i !== ARMORY) await go(user, i);
    await user.click(within(banner()).getByRole('button', { name: 'Show me this page' }));
    await settle();
    expect(tourIndex()).toBe(startForPage(steps, page));
    expect(steps[tourIndex()!].page).toBe(page);
  });

  it('leaves the page area empty until main has been told, then shows the tour', async () => {
    const told = F.deferred<boolean>();
    const { user } = await start();
    api.setActive.mockReturnValueOnce(told.promise);
    await go(user, WIRING);
    await user.click(screen.getByRole('button', { name: 'Take the tour' }));
    await settle();
    expect(norm(screen.getByRole('main').textContent)).toBe('');
    expect(tourOn()).toBeNull();
    await act(async () => { told.resolve(true); await told.promise; });
    await settle();
    expect(tourOn()).not.toBeNull();
  });

  it('disables both buttons while it runs, and a second start does nothing', async () => {
    const { user } = await start();
    await user.click(screen.getByRole('button', { name: 'Take the tour' }));
    await settle();
    const take = screen.getByRole('button', { name: 'Take the tour' }) as HTMLButtonElement;
    const show = within(banner()).getByRole('button', { name: 'Show me this page' }) as HTMLButtonElement;
    expect(take.disabled).toBe(true);
    expect(show.disabled).toBe(true);
    await act(async () => { fireEvent.click(take); fireEvent.click(show); });
    await settle();
    expect(api.setActive.mock.calls.filter((c) => c[0] === true)).toHaveLength(1);
  });

  it('still starts when main does not answer', async () => {
    const { user } = await start();
    api.setActive.mockRejectedValueOnce(new Error('main is gone'));
    await user.click(screen.getByRole('button', { name: 'Take the tour' }));
    await settle();
    expect(tourOn()).not.toBeNull();
  });
});

// ---------------- 14. during the tour ----------------

describe('during the tour', () => {
  const steps = flattenTour(TOUR);
  const first = (page: string) => steps.findIndex((s) => s.page === page);
  async function touring(board: Record<string, unknown> = { status: 'idle', library: [kylo()] }) {
    const s = await start(board);
    await s.user.click(screen.getByRole('button', { name: 'Take the tour' }));
    await settle();
    return s;
  }
  const to = async (n: number) => { await act(async () => { (F.lastProps.Tour as unknown as { onIndex: (i: number) => void }).onIndex(n); }); await settle(); };

  it('opens each step\'s page as the tour reaches it', async () => {
    await touring();
    await to(first('build'));
    expect(heading()).toBe('Build & Flash');
    expect(region('Build')).not.toBeNull();
    await to(first('library'));
    expect(heading()).toBe('Font library');
  });

  it('gives every page the example saber, plugged in and connected', async () => {
    await touring();
    expect(norm(banner().textContent)).toContain(EXAMPLE_NAME);
    expect(norm(banner().textContent)).toContain('plugged in');
    expect(norm(banner().textContent)).not.toContain('not plugged in');
    expect(norm(banner().textContent)).toContain('Connected · Example');
    await to(first('presets'));
    expect(shown('Presets', 'saber')).toBe(EXAMPLE_NAME);
    await to(first('live-presets'));
    expect(shown('Presets', 'saber')).toBe(EXAMPLE_NAME);
  });

  it('hides the draft note and the update chip', async () => {
    api.draftsGet.mockResolvedValue({ key: STYLE_DRAFT_KEY, savedAt: new Date().toISOString(), value: styleDraft('Ember') });
    const s: UpdateState = { ...initialState('9.8.7', true), phase: 'available', version: '0.4.0' };
    api.updState.mockResolvedValue(s);
    const { user } = await start({ status: 'idle', library: [kylo()] });
    expect(screen.getByText(/was saved/)).toBeTruthy();
    expect(within(footer()).getByRole('button', { name: new RegExp(chipText(s)!) })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Take the tour' }));
    await settle();
    expect(screen.queryByText(/was saved/)).toBeNull();
    expect(within(footer()).queryByRole('button', { name: new RegExp(chipText(s)!) })).toBeNull();
  });

  it('tells Settings the tour runs, and gives About no updates view', async () => {
    await touring();
    await to(first('settings'));
    expect(shown('Settings', 'touring')).toBe('true');
    await to(first('about'));
    expect(shown('About', 'updates')).toBe('none');
  });

  it('tells Settings no tour runs, and gives About the updates view, outside the tour', async () => {
    const { user } = await start();
    await go(user, SETTINGS);
    expect(shown('Settings', 'touring')).toBe('false');
    await go(user, ABOUT);
    expect(shown('About', 'updates')).toBe('view');
  });
});

// ---------------- 15. ending the tour ----------------

describe('ending the tour', () => {
  const end = async () => { await act(async () => { (F.lastProps.Tour as unknown as { onEnd: () => void }).onEnd(); }); await settle(); };

  it('tells main, then shows the page it started from again, freshly, with the owner\'s saber', async () => {
    const { user } = await start({ status: 'idle', library: [kylo()] });
    await go(user, WIRING);
    expect(shown('Wiring', 'saber')).toBe('Kylo');
    await user.click(within(banner()).getByRole('button', { name: 'Show me this page' }));
    await settle();
    expect(shown('Wiring', 'saber')).toBe(EXAMPLE_NAME);
    const before = F.mounts.Wiring;
    await end();
    expect(api.setActive).toHaveBeenLastCalledWith(false);
    expect(screen.queryByRole('dialog', { name: 'Tour stub' })).toBeNull();
    expect(heading()).toBe('Wiring');
    expect(F.mounts.Wiring).toBe(before + 1);
    expect(shown('Wiring', 'saber')).toBe('Kylo');
    expect(norm(banner().textContent)).not.toContain(EXAMPLE_NAME);
  });

  it('goes back to the page it started from after visiting others', async () => {
    const { user } = await start({ status: 'idle', library: [kylo()] });
    await go(user, STYLES);
    await user.click(screen.getByRole('button', { name: 'Take the tour' }));
    await settle();
    await act(async () => { (F.lastProps.Tour as unknown as { onIndex: (i: number) => void }).onIndex(flattenTour(TOUR).findIndex((s) => s.page === 'build')); });
    await settle();
    await end();
    expect(heading()).toBe('Styles');
  });

  it('puts the window\'s storage back as it was, keeping the offer answered', async () => {
    localStorage.setItem('hiltwright.tab', 'one');
    const { user } = await start({ status: 'idle', library: [kylo()] });
    const offered = localStorage.getItem(TOUR_OFFERED_KEY);
    await user.click(screen.getByRole('button', { name: 'Take the tour' }));
    await settle();
    localStorage.setItem('hiltwright.tab', 'two');
    localStorage.setItem('hiltwright.added', 'x');
    localStorage.setItem('other.key', 'kept');
    await end();
    expect(localStorage.getItem('hiltwright.tab')).toBe('one');
    expect(localStorage.getItem('hiltwright.added')).toBeNull();
    expect(localStorage.getItem(TOUR_OFFERED_KEY)).toBe(offered);
  });

  it('makes a connection that was held while it ran', async () => {
    const { user } = await start({ status: 'idle', library: [kylo()] });
    await user.click(screen.getByRole('button', { name: 'Take the tour' }));
    await settle();
    expect(holdConnect()).toBe(true);
    expect(F.board.connect).not.toHaveBeenCalled();
    await end();
    expect(F.board.connect).toHaveBeenCalledWith(false);
  });

  it('connects nothing when no connection was held', async () => {
    const { user } = await start({ status: 'idle', library: [kylo()] });
    await user.click(screen.getByRole('button', { name: 'Take the tour' }));
    await settle();
    await end();
    expect(F.board.connect).not.toHaveBeenCalled();
  });
});

// ---------------- 16. a new saber ----------------

describe('Armory: a new saber', () => {
  const nameBox = () => screen.queryByRole('textbox', { name: 'Name for the new saber' });

  it.each([
    ['Darth Vader!! 2', 'hiltwright_darth_vader_2'],
    ['  --Ahsoka--  ', 'hiltwright_ahsoka'],
    ['***', 'hiltwright_saber'],
  ])('plans "%s" as model %s, picks it and opens Wiring', async (typed, modelName) => {
    const { user } = await start({ status: 'idle', library: [] });
    await user.click(screen.getByRole('button', { name: 'New saber' }));
    await user.type(nameBox()!, typed);
    await user.click(screen.getByRole('button', { name: 'Start' }));
    await settle();
    expect(F.board.planSaber).toHaveBeenCalledTimes(1);
    const [name, model] = (F.board.planSaber as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(name.trim()).toBe(typed.trim());
    expect(model).toMatchObject({ name: modelName, board: 'V2', buttons: 2, prop: 'fett263', presets: [] });
    expect(heading()).toBe('Wiring');
    expect(shown('Wiring', 'saber')).toBe(name);
  });

  it('names a saber left blank after how many there are', async () => {
    const { user } = await start({ status: 'idle', library: [obi()] });
    await user.click(screen.getByRole('button', { name: 'New saber' }));
    await user.click(screen.getByRole('button', { name: 'Start' }));
    await settle();
    const [name, model] = (F.board.planSaber as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(name).toBe('Saber 2');
    expect(model.name).toBe('hiltwright_saber_2');
  });

  it('says why when it is refused, without Electron\'s prefix, and keeps the form', async () => {
    const { user } = await start({ status: 'idle', library: [] });
    (F.board.planSaber as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("Error invoking remote method 'library:plan': Error: the disk is full"));
    await user.click(screen.getByRole('button', { name: 'New saber' }));
    await user.type(nameBox()!, 'Ezra');
    await user.click(screen.getByRole('button', { name: 'Start' }));
    await settle();
    const alert = screen.getAllByRole('alert').find((a) => /not started/.test(a.textContent ?? ''))!;
    expect(norm(alert.textContent)).toContain('The new saber was not started: the disk is full');
    expect(norm(alert.textContent)).not.toContain('Error invoking');
    expect(nameBox()).not.toBeNull();
    expect(heading()).toBe('Armory');
  });

  it('closes without planning on "Do not start a new saber"', async () => {
    const { user } = await start({ status: 'idle', library: [] });
    await user.click(screen.getByRole('button', { name: 'New saber' }));
    await user.click(screen.getByRole('button', { name: 'Do not start a new saber' }));
    expect(nameBox()).toBeNull();
    expect(F.board.planSaber).not.toHaveBeenCalled();
  });
});

// ---------------- 17. picking ----------------

describe('Armory: picking a saber', () => {
  const list = () => screen.getByRole('listbox', { name: 'Sabers to pick from' });
  const option = (name: RegExp) => within(list()).getByRole('option', { name });
  const all = () => [kylo(), ahab(), obi(), quinlan()];
  const board = () => connected(kylo(), all(), { plugged: [{ serial: 'USB-KYLO', port: 'COM5' }, { serial: 'USB-QUI', port: 'COM7' }] });

  it('lists each saber, with plans set up ahead and what is connected or plugged in', async () => {
    await start(board());
    expect(within(list()).getAllByRole('option')).toHaveLength(4);
    expect(norm(option(/Ahab/).textContent)).toContain('Set up ahead');
    expect(norm(option(/Kylo/).textContent)).toContain('Connected');
    expect(norm(option(/Quinlan/).textContent)).toContain('Plugged in · COM7');
    expect(norm(option(/Obi/).textContent)).not.toMatch(/Plugged in|Connected/);
  });

  it('makes the saber picked the one worked on', async () => {
    const { user } = await start(board());
    await user.click(option(/Obi/));
    await settle();
    expect(norm(banner().textContent)).toContain('Obi');
    expect(norm(banner().textContent)).toContain('not plugged in');
    expect(option(/Obi/).getAttribute('aria-selected')).toBe('true');
    await go(user, WIRING);
    expect(shown('Wiring', 'saber')).toBe('Obi');
  });

  it('switches to a saber plugged in but not connected', async () => {
    const { user } = await start(board());
    await user.click(option(/Quinlan/));
    await settle();
    expect(F.board.switchTo).toHaveBeenCalledWith('USB-QUI', 'Quinlan');
  });

  it('says why when the switch answers', async () => {
    const { user } = await start(board());
    (F.board.switchTo as ReturnType<typeof vi.fn>).mockResolvedValue('That saber was not found on USB.');
    await user.click(option(/Quinlan/));
    await settle();
    expect(norm(document.body.textContent)).toContain('Quinlan was not connected: That saber was not found on USB.');
  });

  it('does not switch to a saber that is not plugged in', async () => {
    const { user } = await start(board());
    await user.click(option(/Obi/));
    await settle();
    expect(F.board.switchTo).not.toHaveBeenCalled();
  });

  it('renames the live saber', async () => {
    const { user } = await start(board());
    await user.click(screen.getByRole('button', { name: 'Rename' }));
    const box = screen.getByRole('textbox', { name: 'Saber name' });
    await user.clear(box);
    await user.type(box, 'Kylo Ren');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await settle();
    expect(F.board.renameSaber).toHaveBeenCalledWith('Kylo Ren');
  });

  it('reads the live saber again', async () => {
    const { user } = await start(board());
    await user.click(screen.getByRole('button', { name: 'Read again' }));
    expect(F.board.identify).toHaveBeenCalled();
  });
});

// ---------------- 18. what you are doing ----------------

describe('Armory: what you are doing with the saber', () => {
  const group = (name: string) => screen.getByRole('radiogroup', { name: `What you are doing with ${name}` });
  const radio = (name: string, which: RegExp) => within(group(name)).getByRole('radio', { name: which });
  const checked = (el: HTMLElement) => (el as HTMLInputElement).checked || el.getAttribute('aria-checked') === 'true';

  it('offers "Adjust it live" only while the saber is plugged in', async () => {
    const { unmount } = await start(connected(kylo()));
    expect(radio('Kylo', /Adjust it live/)).toBeTruthy();
    expect(radio('Kylo', /Change its setup/)).toBeTruthy();
    unmount();
    await start({ status: 'idle', library: [obi()] });
    // Not offered: absent, or shown but not choosable.
    const live = within(group('Obi')).queryByRole('radio', { name: /Adjust it live/ });
    expect(live === null || (live as HTMLInputElement).disabled === true || live.getAttribute('aria-disabled') === 'true').toBe(true);
    expect(radio('Obi', /Change its setup/)).toBeTruthy();
  });

  it('"Adjust it live" opens Live presets', async () => {
    const { user } = await start(connected(kylo()));
    await user.click(radio('Kylo', /Adjust it live/));
    await settle();
    const open = within(group('Kylo')).getAllByRole('button').find((b) => /Live presets|Adjust/i.test(b.textContent ?? '') || /Live presets/.test(b.getAttribute('aria-label') ?? ''));
    expect(open).toBeTruthy();
    await user.click(open!);
    await settle();
    expect(heading()).toBe('Live presets');
  });

  it('has a row for each step that opens its page, and continues with the next step', async () => {
    const s = obi();
    const { user } = await start({ status: 'idle', library: [s] });
    await user.click(radio('Obi', /Change its setup/));
    await settle();
    const ws = { saber: s, info: infoFromRecord(s), live: false, model: draftModel(infoFromRecord(s), s), plans: [], loading: false } as unknown as Workspace;
    const rows = flowStatus(ws);
    for (const r of rows) expect(norm(group('Obi').textContent)).toContain(r.label);
    const titles: Record<string, RegExp> = { wiring: /Wiring/, fonts: /Fonts/, presets: /Presets/, card: /Card/, build: /Build/ };
    const cont = within(group('Obi')).getByRole('button', { name: /Continue with/ });
    expect(norm(cont.textContent) + (cont.getAttribute('aria-label') ?? '')).toMatch(titles[nextStep(ws)]);
    await user.click(cont);
    await settle();
    expect(heading()).toMatch(titles[nextStep(ws)]);
    await go(user, ARMORY);
    await user.click(radio('Obi', /Change its setup/));
    const presetsRow = within(group('Obi')).getAllByRole('button').find((b) => /Presets/.test(b.textContent ?? '') && !/Continue/.test(b.textContent ?? ''))!;
    await user.click(presetsRow);
    await settle();
    expect(heading()).toBe('Presets');
  });

  it('follows the page last opened, and remembers the choice for the saber across a remount', async () => {
    const { user, unmount } = await start(connected(kylo()));
    await go(user, LIVE_PRESETS);
    await go(user, ARMORY);
    expect(checked(radio('Kylo', /Adjust it live/))).toBe(true);
    expect(checked(radio('Kylo', /Change its setup/))).toBe(false);
    await go(user, WIRING);
    await go(user, ARMORY);
    expect(checked(radio('Kylo', /Change its setup/))).toBe(true);
    unmount();
    await start(connected(kylo()));
    expect(checked(radio('Kylo', /Change its setup/))).toBe(true);
    expect(checked(radio('Kylo', /Adjust it live/))).toBe(false);
  });
});

// ---------------- 19. remove, share, import, adopt ----------------

describe('Armory: remove, share, import and adopt', () => {
  const pick = async (user: ReturnType<typeof userEvent.setup>, name: RegExp) => {
    await user.click(within(screen.getByRole('listbox', { name: 'Sabers to pick from' })).getByRole('option', { name }));
    await settle();
  };
  const noteText = () => norm(document.body.textContent);

  it('asks before removing, in the words of removeWords, and removes on confirm', async () => {
    const s = obi();
    const { user } = await start(connected(kylo(), [kylo(), s]));
    await pick(user, /Obi/);
    await user.click(screen.getByRole('button', { name: 'Remove Obi' }));
    await settle();
    const dialog = screen.getByRole('alertdialog');
    const words = removeWords(s, DATA);
    expect(norm(dialog.textContent)).toContain(norm(words.title));
    for (const w of [...words.removed, ...words.kept, words.after]) expect(norm(dialog.textContent)).toContain(norm(w));
    await user.click(within(dialog).getByRole('button', { name: words.button }));
    await settle();
    expect(api.remove).toHaveBeenCalledWith('obi');
    expect(F.board.refreshLibrary).toHaveBeenCalled();
    expect(api.remove.mock.invocationCallOrder[0]).toBeLessThan((F.board.refreshLibrary as ReturnType<typeof vi.fn>).mock.invocationCallOrder.at(-1)!);
  });

  it.each(['Cancel', 'Escape', 'backdrop'])('closes the question without removing on %s', async (how) => {
    const { user } = await start(connected(kylo(), [kylo(), obi()]));
    await pick(user, /Obi/);
    await user.click(screen.getByRole('button', { name: 'Remove Obi' }));
    await settle();
    const dialog = screen.getByRole('alertdialog');
    if (how === 'Cancel') await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    else if (how === 'Escape') await user.keyboard('{Escape}');
    else {
      const backdrop = dialog.parentElement!;
      fireEvent.pointerDown(backdrop); fireEvent.mouseDown(backdrop); fireEvent.click(backdrop);
    }
    await settle();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(api.remove).not.toHaveBeenCalled();
  });

  it('will not remove the saber plugged in, and says why', async () => {
    const s = kylo();
    await start(connected(s));
    const button = screen.getByRole('button', { name: 'Remove Kylo' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('title')).toBe(removeBlock(s, s.id));
  });

  it('shares a saber and says where the file went', async () => {
    api.exportShare.mockResolvedValue({ file: 'C:\\Users\\owner\\Documents\\Obi.hwsaber', presets: 7, styles: 2, fonts: [], customProp: null });
    const { user } = await start({ status: 'idle', library: [obi()] });
    await user.click(screen.getByRole('button', { name: 'Share Obi' }));
    await settle();
    expect(api.exportShare).toHaveBeenCalledWith('Obi', expect.anything());
    expect(noteText()).toContain('Obi.hwsaber');
    expect(noteText()).toMatch(/7 presets?/);
  });

  it('says nothing when sharing is cancelled', async () => {
    const { user } = await start({ status: 'idle', library: [obi()] });
    const before = noteText();
    await user.click(screen.getByRole('button', { name: 'Share Obi' }));
    await settle();
    expect(api.exportShare).toHaveBeenCalled();
    expect(noteText()).toBe(before);
  });

  it('says why when sharing fails', async () => {
    api.exportShare.mockRejectedValue(new Error('the folder is read-only'));
    const { user } = await start({ status: 'idle', library: [obi()] });
    await user.click(screen.getByRole('button', { name: 'Share Obi' }));
    await settle();
    expect(noteText()).toContain('Obi was not shared: the folder is read-only');
  });

  it('imports a shared saber and says so', async () => {
    const brought = saberRecord({ id: 'rey', name: 'Rey', planned: true });
    api.importShare.mockResolvedValue({ saber: brought, from: 'Rey.hwsaber', app: 'Hiltwright 0.3.0', stylesAdded: 1, fonts: [], customProp: null, propMissing: false });
    const { user } = await start({ status: 'idle', library: [obi()] });
    const before = noteText();
    await user.click(screen.getByRole('button', { name: 'Import' }));
    await settle();
    expect(api.importShare).toHaveBeenCalled();
    expect(noteText()).not.toBe(before);
    expect(noteText()).toMatch(/Rey/);
  });

  it('says why when importing fails', async () => {
    api.importShare.mockRejectedValue(new Error('that is not a saber file'));
    const { user } = await start({ status: 'idle', library: [obi()] });
    await user.click(screen.getByRole('button', { name: 'Import' }));
    await settle();
    expect(noteText()).toContain('The saber was not imported: that is not a saber file');
  });

  it('offers neither Share nor Remove for the example saber', async () => {
    const { user } = await start({ status: 'idle', library: [obi()] });
    await user.click(screen.getByRole('button', { name: 'Take the tour' }));
    await settle();
    expect(screen.queryByRole('button', { name: `Share ${EXAMPLE_NAME}` })).toBeNull();
    expect(screen.queryByRole('button', { name: `Remove ${EXAMPLE_NAME}` })).toBeNull();
  });

  describe('a new board that may be a plan', () => {
    const fresh = () => saberRecord({ id: 'fresh', name: 'New saber 1', identity: identity('USB-NEW', null), presets: [] });
    const boardWithPlan = () => connected(fresh(), [fresh(), ahab()], { info: liveInfo(fresh(), { version: null }) });

    it('asks whether it is a plan, and adopts it once confirmed', async () => {
      const { user } = await start(boardWithPlan());
      expect(screen.getByText(/Is this a saber you set up ahead\?/)).toBeTruthy();
      await user.click(screen.getByRole('button', { name: /It is .Ahab./ }));
      await settle();
      expect(F.board.adoptPlan).not.toHaveBeenCalled();
      await user.click(screen.getByRole('button', { name: 'Adopt' }));
      await settle();
      expect(F.board.adoptPlan).toHaveBeenCalledWith('ahab');
    });

    it('backs out on "Not now"', async () => {
      const { user } = await start(boardWithPlan());
      await user.click(screen.getByRole('button', { name: /It is .Ahab./ }));
      await settle();
      await user.click(screen.getByRole('button', { name: 'Not now' }));
      await settle();
      expect(screen.queryByRole('button', { name: 'Adopt' })).toBeNull();
      expect(F.board.adoptPlan).not.toHaveBeenCalled();
    });

    it('does not ask when there are no plans', async () => {
      await start(connected(fresh(), [fresh()], { info: liveInfo(fresh(), { version: null }) }));
      expect(screen.queryByText(/Is this a saber you set up ahead\?/)).toBeNull();
    });

    it('does not ask about a saber with a setup of its own', async () => {
      const own = () => kylo({ model: { name: 'hiltwright_kylo', board: 'V2', buttons: 2, prop: 'fett263', blades: [], presets: [] } as unknown as SaberRecord['model'] });
      await start(connected(own(), [own(), ahab()]));
      expect(screen.queryByText(/Is this a saber you set up ahead\?/)).toBeNull();
    });
  });
});

// ---------------- 20. notes ----------------

describe('Armory notes', () => {
  it('says when no battery is connected', async () => {
    const s = kylo();
    await start(connected(s, [s], { info: liveInfo(s, { battery: 1.2 }) }));
    expect(norm(document.body.textContent)).toContain('No battery detected: Kylo is running on USB power alone');
  });

  it('says nothing about the battery when one is connected', async () => {
    await start(connected(kylo()));
    expect(norm(document.body.textContent)).not.toContain('No battery detected');
  });

  it('names the commands the firmware rejected', async () => {
    const s = kylo();
    await start(connected(s, [s], { info: liveInfo(s, { rejected: ['get_volume', 'list_tracks'] }) }));
    const text = norm(document.body.textContent);
    expect(text).toContain('This firmware does not know');
    expect(text).toContain('get_volume');
    expect(text).toContain('list_tracks');
  });
});

// ---------------- 21. Controls console ----------------

// ---------------- the assistant ----------------

describe('the assistant', () => {
  type Event = { type: 'tool'; id: string; name: string; args: unknown };
  const heard = new Set<(e: Event) => void>();
  const ai = { reset: vi.fn(async () => undefined), stop: vi.fn(async () => undefined), send: vi.fn(async (_r: { app: string; style: unknown }) => ({ ok: true })), toolResult: vi.fn(async (_id: string, _r: { ok: boolean; text: string }) => undefined) };
  let n = 0;
  /** The assistant uses a tool: what the page answers, or null while it has not. */
  const use = async (name: string, args: unknown) => {
    const id = `t${++n}`;
    await act(async () => { for (const l of [...heard]) l({ type: 'tool', id, name, args }); });
    await settle();
    return () => ai.toolResult.mock.calls.find((c) => c[0] === id)?.[1] ?? null;
  };
  beforeEach(() => {
    heard.clear(); for (const f of Object.values(ai)) f.mockClear();
    (window as unknown as { hiltwright: Record<string, unknown> }).hiltwright.ai = {
      ...ai, status: async () => ({ state: 'ready', account: { email: 'owner@example.com', name: null }, welcome: false, kept: true }), models: async () => ({ models: [], chosen: null }),
      onEvent: (cb: (e: Event) => void) => { heard.add(cb); return () => { heard.delete(cb); }; },
    };
  });
  const button = () => within(banner()).getByRole('button', { name: 'Assistant' }) as HTMLButtonElement;
  const panel = () => screen.queryByRole('region', { name: 'Assistant' });

  it('is a button in the top bar on every page, and asks main nothing until it is pressed', async () => {
    const { user } = await start();
    for (let i = 0; i < PAGES.length; i++) { await go(user, i); expect(button().getAttribute('aria-expanded'), String(PAGES[i].title)).toBe('false'); }
    expect(panel()).toBeNull(); expect(ai.reset).not.toHaveBeenCalled();
  });

  it('stays through every page, with its chat, and suggests what fits the page', async () => {
    const { user } = await start({ library: [kylo()] });
    await user.click(button()); await settle();
    expect(button().getAttribute('aria-expanded')).toBe('true');
    expect(panel()!.textContent).toContain('Ask about Armory');
    const seen = new Set<string>();
    for (let i = 0; i < PAGES.length; i++) {
      await go(user, i);
      expect(heading()).toMatch(PAGES[i].heading);
      seen.add(within(panel()!).getByRole('log').textContent!);
    }
    expect(seen.size).toBe(PAGES.length);
    expect(ai.reset).toHaveBeenCalledTimes(1); // the panel was not made again
    // The sidebar can be down to its icons now, so each says its page.
    expect(links().slice(BUILD, EDITOR + 1).map((l) => l.getAttribute('title'))).toEqual(['Install › Build & Flash · Ctrl+7', 'Live › Presets · Ctrl+8', 'Live › Controls · Ctrl+9', 'Live › Card', 'Styles', 'Style editor']);
    await user.click(within(panel()!).getByRole('button', { name: 'What can you do for me?' })); await settle();
    expect(ai.send.mock.calls[0][0]).toMatchObject({ app: expect.stringMatching(/on the page About\.[\s\S]*"Kylo"/), style: null });
    await user.click(button()); expect(panel()).toBeNull();
    await user.click(button()); expect(within(panel()!).getByText('What can you do for me?', { selector: '.assistyou' })).toBeTruthy();
  });

  it('starts each page from its beginning, however far the last one was scrolled beside the chat', async () => {
    const { user } = await start();
    const main = screen.getByRole('main'); main.scrollLeft = 200; main.scrollTop = 30;
    await go(user, STYLES);
    expect([main.scrollLeft, main.scrollTop]).toEqual([0, 0]);
  });

  it('opens pages, hands the page the one thing to show, and rings a part of a page', async () => {
    const { user } = await start({ library: [kylo()] });
    await user.click(button()); await settle();
    const went = await use('go_to', { page: 'demo' });
    await waitFor(() => expect(went()).toMatchObject({ ok: true }));
    expect(heading()).toBe('Demo room'); expect(shown('Demo', 'show')).toBe('null');
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 10, top: 10, width: 100, height: 20, right: 110, bottom: 30, x: 10, y: 10, toJSON: () => '' });
    // From a page with no styles on it, their own is opened: it has the thing to show from the start, and nothing once it is left.
    await go(user, 0); expect(heading()).toBe('Armory');
    const row = document.createElement('div'); row.dataset.item = 'style:hw_unstable'; screen.getByRole('main').append(row);
    const style = await use('show', { what: 'style', name: 'crackling unstable blade', play: false, colour: null });
    await waitFor(() => expect(style()).toMatchObject({ ok: true, text: expect.stringContaining('"Unstable" is in view on Styles') }));
    expect(heading()).toBe('Styles'); expect(shown('Looks', 'show')).toBe('style:hw_unstable'); expect(screen.getByTestId('point-ring')).toBeTruthy();
    row.remove(); await go(user, DEMO); expect(shown('Demo', 'show')).toBe('null');
    const rung = await use('point_at', { part: 'armory-new' });
    await waitFor(() => expect(rung()).toMatchObject({ ok: true, text: expect.stringContaining('Armory') }));
    expect(heading()).toBe('Armory'); expect(screen.getByTestId('point-ring')).toBeTruthy();
    // A saber in the list is ringed where it stands, and stays as it was.
    const saber = await use('show', { what: 'saber', name: 'Kylo', play: false, colour: null });
    await waitFor(() => expect(saber()).toMatchObject({ ok: true, text: expect.stringMatching(/"Kylo" is in view on Armory.*It was not chosen/) }));
    fireEvent.pointerDown(screen.getByRole('heading', { level: 1 }));
    expect(screen.queryByTestId('point-ring')).toBeNull();
  });

  it('asks like any other way out before leaving a style that is not saved', async () => {
    const { user } = await start();
    await go(user, EDITOR); await user.click(screen.getByRole('button', { name: 'Install leave guard' }));
    await user.click(button()); await settle();
    const stayed = await use('go_to', { page: 'looks' });
    expect(F.guard.calls).toBe(1); expect(stayed()).toBeNull();
    await act(async () => { F.guard.stay!(); }); await settle();
    expect(stayed()).toMatchObject({ ok: false, text: expect.stringMatching(/not saved yet/) }); expect(heading()).toBe('Style editor');
    const left = await use('open_style', { style: null });
    expect(F.guard.calls).toBe(2); expect(left()).toBeNull();
    await act(async () => { F.guard.stay!(); }); await settle();
    expect(left()).toMatchObject({ ok: false });
  });

  it('is put away while the tour runs, does nothing then, and is back after', async () => {
    const { user } = await start({ library: [kylo()] });
    await user.click(button()); await settle();
    await user.click(screen.getByRole('button', { name: 'Take the tour' })); await settle();
    expect(screen.getByRole('dialog', { name: 'Tour stub' })).toBeTruthy();
    expect(button().disabled).toBe(true); expect(panel()).toBeNull(); expect(ai.stop).toHaveBeenCalled();
    const before = heading();
    expect((await use('go_to', { page: 'about' }))()).toMatchObject({ ok: false, text: expect.stringMatching(/tour/) });
    expect(heading()).toBe(before);
    await user.click(screen.getByRole('button', { name: 'End tour' })); await settle();
    expect(button().disabled).toBe(false); expect(panel()).toBeTruthy();
  });
});

describe('the Controls console', () => {
  const field = () => screen.getByRole('textbox', { name: 'Serial command' }) as HTMLInputElement;
  const sendButton = () => screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement;
  const quick = (c: string) => screen.getByRole('button', { name: c }) as HTMLButtonElement;
  const send = () => F.board.send as ReturnType<typeof vi.fn>;
  async function onControls(board: Record<string, unknown>) {
    const s = await start(board);
    await go(s.user, CONTROLS);
    send().mockClear();
    return s;
  }

  it('is disabled, and says to connect, while no saber is connected', async () => {
    await onControls({ status: 'idle', library: [kylo()] });
    expect(field().disabled).toBe(true);
    expect(sendButton().disabled).toBe(true);
    for (const c of QUICK_COMMANDS) expect(quick(c).disabled).toBe(true);
    expect(screen.getByText(/Connect a saber, then type a command/)).toBeTruthy();
  });

  it('sends a typed command, waiting for quiet, and clears the field', async () => {
    const { user } = await onControls(connected(kylo()));
    await user.type(field(), 'version');
    await user.click(sendButton());
    await settle();
    expect(send()).toHaveBeenCalledWith('version', { idleMs: 700 });
    expect(field().value).toBe('');
  });

  it('sends nothing for an empty command', async () => {
    const { user } = await onControls(connected(kylo()));
    await user.click(sendButton());
    await user.type(field(), '   ');
    await user.click(sendButton());
    await settle();
    expect(send()).not.toHaveBeenCalled();
  });

  describe('a command that may do harm', () => {
    const askFor = async (user: ReturnType<typeof userEvent.setup>, command: string) => {
      await user.type(field(), command);
      await user.click(sendButton());
      await settle();
      return screen.getByRole('alertdialog', { name: 'Confirm the command' });
    };

    it('asks first, giving the reason', async () => {
      const { user } = await onControls(connected(kylo()));
      const dialog = await askFor(user, 'reboot');
      expect(norm(dialog.textContent)).toContain(`${destructiveReason('reboot')} Send reboot anyway?`);
      expect(send()).not.toHaveBeenCalled();
    });

    it('sends it on "Send it"', async () => {
      const { user } = await onControls(connected(kylo()));
      const dialog = await askFor(user, 'del presets.ini');
      await user.click(within(dialog).getByRole('button', { name: 'Send it' }));
      await settle();
      expect(send()).toHaveBeenCalledWith('del presets.ini', { idleMs: 700 });
      expect(screen.queryByRole('alertdialog', { name: 'Confirm the command' })).toBeNull();
    });

    it('does not send it on "Do not send"', async () => {
      const { user } = await onControls(connected(kylo()));
      const dialog = await askFor(user, 'reboot');
      await user.click(within(dialog).getByRole('button', { name: 'Do not send' }));
      await settle();
      expect(send()).not.toHaveBeenCalled();
      expect(screen.queryByRole('alertdialog', { name: 'Confirm the command' })).toBeNull();
    });

    it('drops the question when the owner types again', async () => {
      const { user } = await onControls(connected(kylo()));
      await askFor(user, 'reboot');
      await user.type(field(), 'x');
      await settle();
      expect(screen.queryByRole('alertdialog', { name: 'Confirm the command' })).toBeNull();
      expect(send()).not.toHaveBeenCalled();
    });
  });

  it('sends show_current_preset until the end of its preset block', async () => {
    const { user } = await onControls(connected(kylo()));
    await user.click(quick('show_current_preset'));
    await settle();
    expect(send()).toHaveBeenCalledWith('show_current_preset', expect.objectContaining({ until: F.board.isPresetBlockEnd }));
  });

  it('sends a quick command', async () => {
    const { user } = await onControls(connected(kylo()));
    await user.click(quick('battery'));
    await settle();
    expect(send().mock.calls.map((c) => c[0])).toContain('battery');
  });

  it('shows console lines as they arrive', async () => {
    await onControls(connected(kylo()));
    expect(screen.queryByText(/hello from the saber/)).toBeNull();
    await act(async () => { F.setBoard({ lines: [{ kind: 'in', text: 'hello from the saber', at: Date.now() }] }); });
    expect(screen.getByText(/hello from the saber/)).toBeTruthy();
    await act(async () => { F.setBoard({ lines: [{ kind: 'in', text: 'hello from the saber', at: Date.now() }, { kind: 'out', text: 'get_volume', at: Date.now() }] }); });
    expect(screen.getByText(/get_volume/, { selector: ':not(button)' })).toBeTruthy();
  });

  it('shows the saber controls with the board', async () => {
    await onControls(connected(kylo()));
    expect(shown('Controls', 'saber')).toBe('Kylo');
  });
});
