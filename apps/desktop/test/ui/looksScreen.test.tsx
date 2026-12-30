// @vitest-environment jsdom
// The Styles page (Looks): browsing and filtering the styles, trying colours on the preview, putting a style into a
// preset of the working saber (queued for the next build, or written live), pasting and importing styles, fixing
// who made one, removing the owner's own, and the page as the website shows it. The preview is a stand-in.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import {
  STARTER_LOOKS, analyzeStyleCode, argInfo, hexToColorWord, lookFingerprint, styleToLook, defaultStyle,
  type FirmwareManifest, type LookDef,
} from '@hiltwright/core';
import type { ContributorInfo } from '../../src/shared/api';
import type { Board } from '../../src/renderer/src/board';
import type { Workspace } from '../../src/renderer/src/workspace';
import { modelAfterPutIn, planPutIn, putInResult, putInWords } from '../../src/renderer/src/styleToSaber';
import { noSaberBoard, noSaberWorkspace } from '../../src/renderer/web/noSaber';
import {
  deferred, fakeLooksApi, firmwareWith, installDomStubs, modelPreset, pastedLook, planModel, remoteError, saberPreset, saberSetup,
  type FakeLooksApi,
} from './L1.fakes';

vi.mock('../../src/renderer/src/BladePreview', async (orig) => ({
  ...(await orig<object>()),
  BladePreview: (p: { lookId: string; version?: number; args?: ReadonlyMap<number, string> | null }) => (
    <div data-testid="preview" data-look={p.lookId} data-version={p.version ?? 0} data-args={p.args ? JSON.stringify([...p.args]) : ''} />
  ),
}));

type LooksProps = {
  ws: Workspace; board: Board; initialCreator?: string; onPresets: () => void; onBuild: () => void; onDemo: (id: string) => void;
  onEdit: (l: LookDef) => void; onNew: () => void; browser?: { handOff: (sel: LookDef, yours: LookDef[]) => ReactNode; demo: boolean };
};

let clip: ReturnType<typeof installDomStubs>;
beforeEach(() => {
  clip = installDomStubs();
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const FIRST = STARTER_LOOKS[0];
const CHIP = /^(On the saber|main blade|crystal|accent|motor|Motion)\b/;
/** Every style card on the page, in order. */
const cards = () => screen.queryAllByRole('button').filter((b) => b.hasAttribute('aria-pressed') && !CHIP.test(b.textContent?.trim() ?? '') && b.closest('.toolbar') === null);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const findCard = (name: string) => cards().find((c) => new RegExp(`^\\s*${esc(name)}`).test(c.textContent ?? '')) ?? null;
const panel = () => screen.getByRole('region', { name: 'Selected style' });
const said = (el: Element = document.body) => (el.textContent ?? '').replace(/\s+/g, ' ');
const put = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const chip = (name: string) => screen.getByRole('button', { name: new RegExp(`^${esc(name)}`) });

async function choose(user: ReturnType<typeof userEvent.setup>, combo: string, option: string | RegExp) {
  await user.click(screen.getByRole('combobox', { name: combo }));
  const list = screen.getByRole('listbox');
  await user.click(within(list).getByRole('option', { name: option }));
}
async function optionsOf(user: ReturnType<typeof userEvent.setup>, combo: string): Promise<string[]> {
  await user.click(screen.getByRole('combobox', { name: combo }));
  const names = within(screen.getByRole('listbox')).getAllByRole('option').map((o) => (o.textContent ?? '').replace(/\s+/g, ' ').trim());
  await user.keyboard('{Escape}');
  return names;
}

interface Opts { list?: LookDef[]; people?: ContributorInfo[]; ws?: Workspace; board?: Board; initialCreator?: string; browser?: LooksProps['browser']; fresh?: boolean; timers?: boolean }

async function show(o: Opts = {}) {
  const api: FakeLooksApi = fakeLooksApi({ list: o.list ?? [], people: o.people });
  if (o.fresh) vi.resetModules();
  const { Looks } = await import('../../src/renderer/src/Looks');
  const props: LooksProps = {
    ws: o.ws ?? noSaberWorkspace, board: o.board ?? noSaberBoard, onPresets: vi.fn(), onBuild: vi.fn(), onDemo: vi.fn(), onEdit: vi.fn(), onNew: vi.fn(),
    ...(o.initialCreator ? { initialCreator: o.initialCreator } : {}), ...(o.browser ? { browser: o.browser } : {}),
  };
  const user = userEvent.setup({ delay: null, ...(o.timers ? { advanceTimers: vi.advanceTimersByTime } : {}) });
  // user-event puts its own clipboard in place; the page's copy should land in ours.
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: clip.writeText }, configurable: true });
  const utils = render(<Looks {...props} />);
  await waitFor(() => expect(api.looks.list).toHaveBeenCalled());
  if (!o.initialCreator) await waitFor(() => expect(findCard(FIRST.name)).not.toBeNull());
  if (o.list?.length && !o.initialCreator) await waitFor(() => expect(findCard(o.list![o.list!.length - 1].name)).not.toBeNull());
  return { api, props, user, ...utils };
}
async function select(user: ReturnType<typeof userEvent.setup>, name: string) {
  const c = findCard(name);
  if (!c) throw new Error(`no card for ${name}`);
  await user.click(c);
  await waitFor(() => expect(within(panel()).getByRole('heading', { name })).toBeTruthy());
}

// ---------------- reading and browsing ----------------

describe('reading and browsing', () => {
  it('says it is reading the styles, with no cards, until the list arrives', async () => {
    const d = deferred<LookDef[]>();
    const api = fakeLooksApi();
    api.looks.list.mockReturnValue(d.promise);
    const { Looks } = await import('../../src/renderer/src/Looks');
    render(<Looks ws={noSaberWorkspace} board={noSaberBoard} onPresets={vi.fn()} onBuild={vi.fn()} onDemo={vi.fn()} onEdit={vi.fn()} onNew={vi.fn()} />);
    expect(screen.getByText(/Reading your styles…/)).toBeTruthy();
    expect(cards()).toHaveLength(0);
    const crimson = pastedLook({ name: 'Crimson' });
    await act(async () => { d.resolve([crimson]); await d.promise; });
    await waitFor(() => expect(cards()).toHaveLength(STARTER_LOOKS.length + 1));
    expect(screen.queryByText(/Reading your styles…/)).toBeNull();
  });

  it('shows every starter and every listed style as a card, named by style then maker and roles, the first starter selected', async () => {
    const crimson = pastedLook({ name: 'Crimson', by: 'Fett263' });
    await show({ list: [crimson] });
    const all = cards();
    expect(all).toHaveLength(STARTER_LOOKS.length + 1);
    for (const l of [...STARTER_LOOKS, crimson]) {
      const c = findCard(l.name)!;
      expect(c, l.name).toBeTruthy();
      const name = c.getAttribute('aria-label') ?? '';
      const acc = name || (c.textContent ?? '');
      expect(acc.startsWith(l.name), `${l.name}: ${acc}`).toBe(true);
    }
    expect(screen.getByRole('button', { name: /^Crimson\b.*Fett263.*main blade/ })).toBeTruthy();
    expect(findCard(FIRST.name)!.getAttribute('aria-pressed')).toBe('true');
    expect(findCard('Crimson')!.getAttribute('aria-pressed')).toBe('false');
    expect(within(panel()).getByRole('heading', { name: FIRST.name })).toBeTruthy();
  });

  it('credits a named maker on the card and in the selected style\'s line', async () => {
    const { user } = await show({ list: [pastedLook({ name: 'Crimson', by: 'Fett263' })] });
    expect(said(findCard('Crimson')!)).toContain('Fett263');
    await select(user, 'Crimson');
    expect(said(panel())).toContain('by Fett263, for main blade or side blade');
  });

  it('calls the owner\'s own style "Yours" and an unknown maker\'s "Unknown author"', async () => {
    const { user } = await show({ list: [pastedLook({ name: 'Mine', by: 'you' }), pastedLook({ name: 'Found', by: 'unknown' })] });
    await select(user, 'Mine');
    expect(said(panel())).toMatch(/Yours, for main blade or side blade/);
    expect(said(panel())).not.toMatch(/by Yours/);
    await select(user, 'Found');
    expect(said(panel())).toMatch(/Unknown author, for main blade or side blade/);
  });
});

// ---------------- filters ----------------

describe('filters', () => {
  it('searches names and makers, ignoring case', async () => {
    const { user } = await show({ list: [pastedLook({ name: 'Crimson', by: 'Fett263' }), pastedLook({ name: 'Azure', by: 'NoSloppy' })] });
    const box = screen.getByRole('textbox', { name: 'Search styles' });
    put(box, 'cRiMsOn');
    expect(cards().map((c) => findCard('Crimson') === c)).toEqual([true]);
    put(box, 'nosloppy');
    expect(cards()).toHaveLength(1);
    expect(findCard('Azure')).not.toBeNull();
    put(box, '');
    expect(cards()).toHaveLength(STARTER_LOOKS.length + 2);
  });

  it('each role chip keeps the styles for that role, and pressing it again clears it', async () => {
    const side = pastedLook({ name: 'Sidecar', roles: ['side'] });
    const { user } = await show({ list: [side] });
    const all = [...STARTER_LOOKS, side];
    // Longest names first, so "Embers" is not taken for "Ember…".
    const byLength = all.map((l) => l.name).sort((a, b) => b.length - a.length);
    const nameOf = (c: HTMLElement) => byLength.find((nm) => (c.textContent ?? '').trimStart().startsWith(nm)) ?? '?';
    for (const [chipName, role] of [['crystal', 'crystal'], ['accent', 'accent'], ['motor', 'motor'], ['main blade', 'main']] as const) {
      const c = screen.getByRole('button', { name: chipName });
      await user.click(c);
      expect(c.getAttribute('aria-pressed'), chipName).toBe('true');
      expect(cards().map(nameOf).sort(), chipName).toEqual(all.filter((l) => l.roles.includes(role)).map((l) => l.name).sort());
      await user.click(c);
      expect(c.getAttribute('aria-pressed'), chipName).toBe('false');
      expect(cards(), chipName).toHaveLength(all.length);
    }
  });

  it('"Motion" keeps the styles whose code reads BladeAngle, TwistAngle, SwingSpeed or SwingAcceleration', async () => {
    const movers = ['BladeAngle', 'TwistAngle', 'SwingSpeed', 'SwingAcceleration'].map((w) => pastedLook({ name: `Mover ${w}`, code: `StylePtr<Mix<${w}<>,Red,Blue>>()` }));
    const still = pastedLook({ name: 'Stiller', code: 'StylePtr<Red>()' });
    const { user } = await show({ list: [...movers, still] });
    await user.click(screen.getByRole('button', { name: 'Motion' }));
    for (const m of movers) expect(findCard(m.name), m.name).not.toBeNull();
    expect(findCard('Stiller')).toBeNull();
  });

  it('"On the saber" counts and keeps the styles the saber\'s firmware has in their current version', async () => {
    const mine = pastedLook({ name: 'Crimson' });
    const old = pastedLook({ name: 'Faded' });
    const fw = firmwareWith([{ name: 'Jedi', looks: ['hw_blade', mine.id] }, { name: 'Sith', looks: [old.id, 'hw_blade'] }], [mine, old]);
    // The saber was built with an older version of "Faded".
    fw.looks = fw.looks.map((l) => (l.id === old.id ? { ...l, hash: 'not-this-version' } : l.id === mine.id ? { ...l, hash: lookFingerprint(mine) } : l));
    const s = saberSetup({ model: planModel([modelPreset('Jedi'), modelPreset('Sith')]), presets: [saberPreset('Jedi'), saberPreset('Sith')], firmware: fw });
    const { user } = await show({ list: [mine, old], ws: s.ws, board: s.board });
    const onSaber = chip('On the saber');
    expect(said(onSaber)).toMatch(/On the saber\s*2/);
    expect((onSaber as HTMLButtonElement).disabled).toBe(false);
    await user.click(onSaber);
    expect(onSaber.getAttribute('aria-pressed')).toBe('true');
    expect(cards()).toHaveLength(2);
    expect(findCard('Steady')).not.toBeNull();
    expect(findCard('Crimson')).not.toBeNull();
  });

  it('"On the saber" is disabled when the saber has no firmware', async () => {
    await show();
    expect((chip('On the saber') as HTMLButtonElement).disabled).toBe(true);
  });

  it('lists every creator with a count, the owner\'s and unknown ones grouped, names matched regardless of case', async () => {
    const list = [
      pastedLook({ name: 'A1', by: 'Fett263' }), pastedLook({ name: 'A2', by: 'fett263' }),
      pastedLook({ name: 'Y1', by: 'you' }), pastedLook({ name: 'Y2', by: '' }), pastedLook({ name: 'U1', by: 'unknown' }),
    ];
    const { user } = await show({ list });
    const opts = await optionsOf(user, 'Creator');
    expect(opts[0]).toBe(`Every creator (${STARTER_LOOKS.length + list.length})`);
    expect(opts.filter((o) => /^fett263\b/i.test(o))).toHaveLength(1);
    expect(opts.find((o) => /^fett263\b/i.test(o))).toMatch(/\b2\b/);
    expect(opts.find((o) => /^You\b/.test(o))).toMatch(/\b2\b/);
    expect(opts.find((o) => /^Unknown\b/.test(o))).toMatch(/\b1\b/);
    expect(opts.find((o) => /^Hiltwright\b/.test(o))).toMatch(new RegExp(`\\b${STARTER_LOOKS.length}\\b`));
    await choose(user, 'Creator', /^fett263\b/i);
    expect(cards()).toHaveLength(2);
    expect(findCard('A1')).not.toBeNull();
    expect(findCard('A2')).not.toBeNull();
    await choose(user, 'Creator', /^You\b/);
    expect(cards()).toHaveLength(2);
    expect(findCard('Y1')).not.toBeNull();
    expect(findCard('Y2')).not.toBeNull();
  });

  it('starts on the creator it is given', async () => {
    const list = [pastedLook({ name: 'A1', by: 'Fett263' }), pastedLook({ name: 'B1', by: 'NoSloppy' })];
    await show({ list, initialCreator: 'Fett263' });
    await waitFor(() => expect(cards()).toHaveLength(1));
    expect(findCard('A1')).not.toBeNull();
  });

  it('says nothing matches when a filter leaves no style', async () => {
    const { user } = await show();
    put(screen.getByRole('textbox', { name: 'Search styles' }), 'zzzzzz');
    expect(cards()).toHaveLength(0);
    expect(said()).toContain('No styles match. Clear a filter, or paste one.');
  });

  it('shows the first visible style when the selected one is filtered out', async () => {
    const { user } = await show({ list: [pastedLook({ name: 'Crimson' })] });
    await select(user, 'Crimson');
    await user.click(screen.getByRole('button', { name: 'motor' }));
    const first = cards()[0];
    const motor = STARTER_LOOKS.find((l) => l.roles.includes('motor'))!;
    expect(first).toBe(findCard(motor.name));
    expect(within(panel()).getByRole('heading', { name: motor.name })).toBeTruthy();
  });
});

// ---------------- building, editing, demo, code ----------------

describe('the selected style\'s actions', () => {
  it('"Build a style" asks for a new style', async () => {
    const { user, props } = await show();
    await user.click(screen.getByRole('button', { name: 'Build a style' }));
    expect(props.onNew).toHaveBeenCalledTimes(1);
  });

  it('"Edit the layers" opens a built style in the editor', async () => {
    const built = { ...styleToLook(defaultStyle('Ashfall'), 'look_ashfall_1') };
    const { user, props } = await show({ list: [built] });
    await select(user, 'Ashfall');
    await user.click(within(panel()).getByRole('button', { name: 'Edit the layers' }));
    expect(props.onEdit).toHaveBeenCalledWith(built);
  });

  it('keeps "Edit the layers", "Remove from library" and its question out of the part that scrolls', async () => {
    const { user } = await show({ list: [styleToLook(defaultStyle('Ashfall'), 'look_ashfall_1')] });
    await select(user, 'Ashfall');
    const scrolls = panel().querySelector('.scroll')!;
    for (const name of ['Edit the layers', 'Remove from library']) expect(scrolls.contains(within(panel()).getByRole('button', { name }))).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Remove from library' }));
    expect(scrolls.contains(within(panel()).getByRole('alertdialog', { name: 'Remove this style' }))).toBe(false);
  });

  it('offers no "Edit the layers" on a starter or a pasted style', async () => {
    const { user } = await show({ list: [pastedLook({ name: 'Crimson' })] });
    expect(screen.queryByRole('button', { name: 'Edit the layers' })).toBeNull();
    await select(user, 'Crimson');
    expect(screen.queryByRole('button', { name: 'Edit the layers' })).toBeNull();
  });

  it('"Demo room" takes a style the preview can run to the demo room', async () => {
    const { user, props } = await show();
    await user.click(within(panel()).getByRole('button', { name: 'Demo room' }));
    expect(props.onDemo).toHaveBeenCalledWith(FIRST.id);
  });

  it('offers no "Demo room" for a crystal or accent style', async () => {
    const { user } = await show();
    const only = STARTER_LOOKS.filter((l) => l.roles.every((r) => r === 'crystal' || r === 'accent'));
    expect(only.length).toBeGreaterThan(0);
    for (const l of only) {
      await select(user, l.name);
      expect(within(panel()).queryByRole('button', { name: 'Demo room' }), l.name).toBeNull();
    }
  });

  it('shows the code with its header, copies that same text, and hides it again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const look = pastedLook({ name: 'Crimson', header: '// Crimson by Fett263\n// CC-BY' });
    const { user } = await show({ list: [look], timers: true });
    await select(user, 'Crimson');
    const showBtn = within(panel()).getByRole('button', { name: 'Show the code' });
    expect(showBtn.getAttribute('aria-expanded')).toBe('false');
    await user.click(showBtn);
    expect(said(panel())).toContain('// Crimson by Fett263');
    const shown = said(panel());
    const flat = (s: string) => s.replace(/\s+/g, '');
    expect(flat(shown)).toContain(flat(look.code));
    expect(flat(shown).indexOf(flat('// Crimson by Fett263'))).toBeLessThan(flat(shown).indexOf(flat(look.code)));
    await user.click(within(panel()).getByRole('button', { name: 'Copy the style' }));
    expect(clip.writeText).toHaveBeenCalledTimes(1);
    const copied = clip.writeText.mock.calls[0][0];
    expect(copied.startsWith('// Crimson by Fett263')).toBe(true);
    expect(flat(copied)).toContain(flat(look.code));
    expect(flat(shown)).toContain(flat(copied));
    expect(within(panel()).getByRole('button', { name: /Copied/ })).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(1600); });
    expect(within(panel()).queryByRole('button', { name: /Copied/ })).toBeNull();
    expect(within(panel()).getByRole('button', { name: 'Copy the style' })).toBeTruthy();
    const hideBtn = within(panel()).getByRole('button', { name: 'Hide the code' });
    expect(hideBtn.getAttribute('aria-expanded')).toBe('true');
    await user.click(hideBtn);
    expect(within(panel()).queryByRole('button', { name: 'Copy the style' })).toBeNull();
    expect(said(panel())).not.toContain('// Crimson by Fett263');
  });

  it('closes the code when another style is chosen', async () => {
    const { user } = await show({ list: [pastedLook({ name: 'Crimson' })] });
    await select(user, 'Crimson');
    await user.click(within(panel()).getByRole('button', { name: 'Show the code' }));
    await select(user, FIRST.name);
    expect(within(panel()).getByRole('button', { name: 'Show the code' }).getAttribute('aria-expanded')).toBe('false');
    expect(within(panel()).queryByRole('button', { name: 'Copy the style' })).toBeNull();
  });
});

// ---------------- trying colours ----------------

const panelPreviewArgs = (): [number, string][] => {
  const p = within(panel()).getAllByTestId('preview')[0];
  const a = p.getAttribute('data-args');
  return a ? JSON.parse(a) : [];
};

describe('trying colours', () => {
  it('offers one input per live argument: colours as colour inputs, the rest as number boxes', async () => {
    await show();
    for (const n of FIRST.args) {
      const info = argInfo(n);
      const label = `Try a ${info.name.toLowerCase()}`;
      if (info.kind === 'color') expect((screen.getByLabelText(label) as HTMLInputElement).type, label).toBe('color');
      else {
        const box = screen.getByRole('spinbutton', { name: label }) as HTMLInputElement;
        expect(box.placeholder).toBe('default');
      }
    }
    expect(said(panel())).toContain('Try its colours');
  });

  it('passes a tried colour and number to the preview, writes nothing, and "Back to defaults" clears them', async () => {
    const s = saberSetup({ model: planModel([modelPreset('Jedi')]), presets: [saberPreset('Jedi')] });
    const { api, user } = await show({ ws: s.ws, board: s.board });
    expect(screen.queryByRole('button', { name: 'Back to defaults' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Try a base colour'), { target: { value: '#ff0000' } });
    const time = FIRST.args.find((n) => argInfo(n).kind !== 'color')!;
    const box = screen.getByRole('spinbutton', { name: `Try a ${argInfo(time).name.toLowerCase()}` });
    put(box, '450');
    await waitFor(() => expect(new Map(panelPreviewArgs()).get(1)).toBe(hexToColorWord('#ff0000')));
    expect(new Map(panelPreviewArgs()).get(time)).toBe('450');
    expect(api.looks.update).not.toHaveBeenCalled();
    expect(api.looks.add).not.toHaveBeenCalled();
    expect(s.saveModel).not.toHaveBeenCalled();
    expect(s.setPresetStyles).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Back to defaults' }));
    expect(panelPreviewArgs()).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Back to defaults' })).toBeNull();
  });

  it('forgets tried colours when another style is chosen', async () => {
    const { user } = await show();
    fireEvent.change(screen.getByLabelText('Try a base colour'), { target: { value: '#ff0000' } });
    await screen.findByRole('button', { name: 'Back to defaults' });
    await select(user, STARTER_LOOKS[1].name);
    expect(screen.queryByRole('button', { name: 'Back to defaults' })).toBeNull();
    expect(panelPreviewArgs()).toEqual([]);
  });

  it('says so when nothing in the style can be changed live', async () => {
    const { user } = await show({ list: [pastedLook({ name: 'Fixed', code: 'StylePtr<Red>()', args: [], defaults: {} })] });
    await select(user, 'Fixed');
    expect(said(panel())).toContain('Nothing in this style can be changed live.');
  });
});

// ---------------- putting a style on the saber ----------------

type Setup = ReturnType<typeof saberSetup>;
function expected(s: Setup, look: LookDef, preset: number, blade: number, tried = new Map<number, string>()) {
  const live = s.ws.live;
  const locked = live ? (s.info.sdMissing ? 'no-card' : (s.board as unknown as { card: { shared: boolean } }).card.shared ? 'card-shared' : null) : null;
  const plan = planPutIn({ model: s.ws.model!, firmware: s.saber.firmware, saberPresets: s.info.presets, live, locked, look, preset, blade, tried });
  const presetName = s.ws.model!.presets[preset].name;
  const words = putInWords(plan, { saber: s.saber.name, preset: presetName, blade, queuedElsewhere: false, kb: look.kb ?? null, tried: tried.size > 0 });
  const result = (ok: boolean) => putInResult(plan, { saber: s.saber.name, preset: presetName, blade, look: look.name, tried: tried.size > 0 }, ok);
  return { plan, words, result, model: modelAfterPutIn(s.ws.model!, plan, look, preset, blade) };
}
const threePresets = () => planModel([modelPreset('Jedi'), modelPreset('Sith'), modelPreset('Grey')]);
const threeOnSaber = (styles: string[][] = [[], [], []]) => ['Jedi', 'Sith', 'Grey'].map((n, i) => saberPreset(n, styles[i]));

describe('without a saber', () => {
  it('says to start a saber in the Armory, with no preset picker', async () => {
    await show();
    expect(said()).toContain('No saber yet: start one in the Armory, and styles can be put into its presets before it is ever plugged in.');
    expect(screen.queryByRole('combobox', { name: 'Preset to put the style in' })).toBeNull();
  });

  it('says it is reading the sabers while they load', async () => {
    await show({ ws: { ...noSaberWorkspace, loading: true } });
    expect(said()).toContain('Reading your sabers…');
    expect(said()).not.toContain('No saber yet');
    expect(screen.queryByRole('combobox', { name: 'Preset to put the style in' })).toBeNull();
  });
});

describe('choosing where the style goes', () => {
  it('lists the presets, starting on the saber\'s current one, and the blade slots, marking the unusual ones', async () => {
    const s = saberSetup({ model: threePresets(), presets: threeOnSaber(), currentPreset: 1 });
    const { user } = await show({ ws: s.ws, board: s.board });
    const presetBox = screen.getByRole('combobox', { name: 'Preset to put the style in' });
    expect(said(presetBox)).toContain('2. Sith');
    expect(await optionsOf(user, 'Preset to put the style in')).toEqual(['1. Jedi', '2. Sith', '3. Grey']);
    expect(said(screen.getByRole('combobox', { name: 'Blade slot' }))).toContain('1. main blade');
    expect(await optionsOf(user, 'Blade slot')).toEqual(['1. main blade', '2. crystal (unusual)']);
  });

  it('shows the button and line putInWords gives for the chosen preset and blade', async () => {
    const s = saberSetup({ model: threePresets(), presets: threeOnSaber(), currentPreset: 1 });
    const { user } = await show({ ws: s.ws, board: s.board });
    let e = expected(s, FIRST, 1, 1);
    expect(screen.getByRole('button', { name: e.words.button })).toBeTruthy();
    expect(said()).toContain(e.words.hint);
    await choose(user, 'Preset to put the style in', '3. Grey');
    e = expected(s, FIRST, 2, 1);
    expect(screen.getByRole('button', { name: e.words.button })).toBeTruthy();
    expect(said()).toContain(e.words.hint);
    await choose(user, 'Blade slot', /^2\. crystal/);
    e = expected(s, FIRST, 2, 2);
    expect(screen.getByRole('button', { name: e.words.button })).toBeTruthy();
    expect(said()).toContain(e.words.hint);
  });
});

describe('queued in the plan', () => {
  it('saves the plan with the style in the slot and says it goes in with the next Build & Flash', async () => {
    const s = saberSetup({ model: threePresets(), presets: threeOnSaber(), currentPreset: 1 });
    const { user } = await show({ ws: s.ws, board: s.board });
    const e = expected(s, FIRST, 1, 1);
    expect(e.plan.kind).toBe('plan');
    await user.click(screen.getByRole('button', { name: 'Add to Sith' }));
    await waitFor(() => expect(s.saveModel).toHaveBeenCalledTimes(1));
    expect(s.saveModel).toHaveBeenCalledWith(e.model);
    const note = e.result(true)!;
    expect(note.text).toBe('"Steady" goes into Sith, blade 1, with the next Build & Flash.');
    await waitFor(() => expect(said()).toContain(note.text));
    expect(s.setPresetStyles).not.toHaveBeenCalled();
  });
});

function liveSetup(o: { confirm?: boolean | Promise<boolean>; busy?: boolean; sdMissing?: boolean; shared?: boolean } = {}) {
  // The saber's firmware has Steady in Jedi's blade 1; Sith runs another style there now.
  const fw = firmwareWith([{ name: 'Jedi', looks: ['hw_blade', 'hw_accent'] }, { name: 'Sith', looks: ['hw_pulse', 'hw_accent'] }, { name: 'Grey', looks: ['hw_pulse', 'hw_accent'] }], [...STARTER_LOOKS]);
  return saberSetup({
    model: threePresets(), presets: threeOnSaber([['builtin 0 1', 'builtin 0 2'], ['builtin 1 1', 'builtin 1 2'], ['builtin 2 1', 'builtin 2 2']]),
    firmware: fw, live: true, currentPreset: 1, ...o,
  });
}

describe('written live', () => {
  // HW 2026-12-07: a crystal on "Follow the blade" changes with the blade's colour in the same write.
  it("a style put on the main blade takes the crystal following its colour along, in the same write", async () => {
    const base = firmwareWith([{ name: 'Jedi', looks: ['hw_blade', 'hw_accent'] }, { name: 'Sith', looks: ['hw_pulse', 'hw_accent'] }, { name: 'Grey', looks: ['hw_pulse', 'hw_accent'] }], [...STARTER_LOOKS]);
    const fw: FirmwareManifest = {
      ...base,
      looks: base.looks.map((l) => ({ ...l, defaults: STARTER_LOOKS.find((x) => x.id === l.id)?.defaults })),
      // Jedi's blade was built red; Sith's crystal took Pulsing's blue from its blade.
      presets: [
        { name: 'Jedi', looks: ['hw_blade', 'hw_accent'], args: ['65535,0,0', '65535,0,0'], fromBlade: [1] },
        { name: 'Sith', looks: ['hw_pulse', 'hw_accent'], args: [null, '0,0,65535'], fromBlade: [1] },
        { name: 'Grey', looks: ['hw_pulse', 'hw_accent'] },
      ],
    };
    const s = saberSetup({
      model: threePresets(), presets: threeOnSaber([['builtin 0 1', 'builtin 0 2'], ['builtin 1 1', 'builtin 1 2'], ['builtin 2 1', 'builtin 2 2']]),
      firmware: fw, live: true, currentPreset: 1,
    });
    const { user } = await show({ ws: s.ws, board: s.board });
    const e = expected(s, FIRST, 1, 1);
    const style = (e.plan as { style: string }).style;
    // Steady is only built into Jedi's slot, so Sith's blade runs that slot, red; its crystal follows to red.
    expect(style).toBe('builtin 0 1');
    await user.click(screen.getByRole('button', { name: 'Use it in Sith' }));
    expect(s.setPresetStyles).toHaveBeenCalledWith(1, { 1: style, 2: 'builtin 1 2 65535,0,0' }, 'Steady → Sith');
  });

  it('writes the slot to the saber, saying so while it writes, then records it once the saber confirms', async () => {
    const d = deferred<boolean>();
    const s = liveSetup({ confirm: d.promise });
    const { user } = await show({ ws: s.ws, board: s.board });
    const e = expected(s, FIRST, 1, 1);
    expect(e.plan.kind).toBe('live');
    expect(e.words.button).toBe('Use it in Sith');
    await user.click(screen.getByRole('button', { name: 'Use it in Sith' }));
    expect(s.setPresetStyles).toHaveBeenCalledTimes(1);
    expect(s.setPresetStyles).toHaveBeenCalledWith(1, { 1: (e.plan as { style: string }).style }, 'Steady → Sith');
    expect((e.plan as { style: string }).style).toMatch(/^builtin 0 1\b/);
    const writing = await screen.findByRole('button', { name: 'Writing to the saber…' });
    expect((writing as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { d.resolve(true); await d.promise; });
    await waitFor(() => expect(s.saveModel).toHaveBeenCalledTimes(1));
    expect(s.saveModel).toHaveBeenCalledWith(e.model);
    await waitFor(() => expect(said()).toContain(e.result(true)!.text));
    expect(e.result(true)!.text).toContain('The saber confirmed it.');
  });

  it('records nothing and says so when the saber does not confirm the write', async () => {
    const s = liveSetup({ confirm: false });
    const { user } = await show({ ws: s.ws, board: s.board });
    const e = expected(s, FIRST, 1, 1);
    await user.click(screen.getByRole('button', { name: 'Use it in Sith' }));
    const red = e.result(false)!;
    expect(red.tone).toBe('red');
    await waitFor(() => expect(said()).toContain(red.text));
    expect(s.saveModel).not.toHaveBeenCalled();
  });

  it('cannot be pressed while the saber is busy', async () => {
    const s = liveSetup({ busy: true });
    const { user } = await show({ ws: s.ws, board: s.board });
    const b = screen.getByRole('button', { name: 'Use it in Sith' }) as HTMLButtonElement;
    expect(b.disabled).toBe(true);
    await user.click(b);
    expect(s.setPresetStyles).not.toHaveBeenCalled();
  });
});

describe('blocked', () => {
  it.each([
    ['the saber cannot read its card', { sdMissing: true }, 'no-card'],
    ['the card is borrowed by this computer', { shared: true }, 'card-shared'],
  ] as const)('gives a disabled button and the hint when %s', async (_why, o, reason) => {
    const s = liveSetup(o);
    const { user } = await show({ ws: s.ws, board: s.board });
    const e = expected(s, FIRST, 1, 1);
    expect(e.plan).toEqual({ kind: 'blocked', reason });
    const b = screen.getByRole('button', { name: 'Use it in Sith' }) as HTMLButtonElement;
    expect(b.disabled).toBe(true);
    expect(said()).toContain(e.words.hint);
    await user.click(b);
    expect(s.setPresetStyles).not.toHaveBeenCalled();
    expect(s.saveModel).not.toHaveBeenCalled();
  });
});

describe('already there', () => {
  it('gives a disabled "Already in" when the slot holds the style', async () => {
    const s = saberSetup({ model: planModel([modelPreset('Jedi'), modelPreset('Sith', ['hw_blade', null])]), presets: threeOnSaber().slice(0, 2), currentPreset: 1 });
    await show({ ws: s.ws, board: s.board });
    const e = expected(s, FIRST, 1, 1);
    expect(e.plan.kind).toBe('already');
    const b = screen.getByRole('button', { name: 'Already in Sith' }) as HTMLButtonElement;
    expect(b.disabled).toBe(true);
    expect(said()).toContain(e.words.hint);
  });
});

describe('tried colours go with the style', () => {
  it('plans with the tried colour and says the colours you chose go too', async () => {
    const s = saberSetup({ model: threePresets(), presets: threeOnSaber(), currentPreset: 1 });
    const { user } = await show({ ws: s.ws, board: s.board });
    fireEvent.change(screen.getByLabelText('Try a base colour'), { target: { value: '#ff0000' } });
    const tried = new Map([[1, hexToColorWord('#ff0000')]]);
    const e = expected(s, FIRST, 1, 1, tried);
    await waitFor(() => expect(said()).toContain(e.words.hint));
    await user.click(screen.getByRole('button', { name: e.words.button }));
    await waitFor(() => expect(s.saveModel).toHaveBeenCalledTimes(1));
    expect(s.saveModel).toHaveBeenCalledWith(e.model);
    expect(e.model!.presets[1].lookArgs?.[0]).toBe(hexToColorWord('#ff0000'));
    await waitFor(() => expect(said()).toContain('with the colours you chose'));
    expect(said()).toContain(e.result(true)!.text);
  });
});

describe('queued styles and Presets', () => {
  it('offers to build and flash a queued style, and opens Presets', async () => {
    const s = saberSetup({ model: planModel([modelPreset('Jedi', ['hw_blade', null])]), presets: [saberPreset('Jedi')], currentPreset: 0 });
    const { user, props } = await show({ ws: s.ws, board: s.board });
    await user.click(screen.getByRole('button', { name: 'Build & flash queued styles' }));
    expect(props.onBuild).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Open Presets' }));
    expect(props.onPresets).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Presets page' }));
    expect(props.onPresets).toHaveBeenCalledTimes(2);
  });
});

describe('state chips', () => {
  it('says "On the saber" for a style the firmware has in this version, on the panel and the card', async () => {
    const s = liveSetup();
    await show({ ws: s.ws, board: s.board });
    expect(said(panel())).toContain('On the saber');
    expect(said(findCard(FIRST.name)!).toLowerCase()).toContain('on the saber');
  });

  it('says "Queued" for a style the plan uses and the firmware lacks', async () => {
    const s = saberSetup({ model: planModel([modelPreset('Jedi', ['hw_blade', null])]), presets: [saberPreset('Jedi')], firmware: firmwareWith([{ name: 'Jedi', looks: ['hw_pulse', 'hw_accent'] }], [...STARTER_LOOKS]) });
    await show({ ws: s.ws, board: s.board });
    expect(said(panel())).toContain('Queued');
    expect(said(findCard(FIRST.name)!).toLowerCase()).toContain('queued');
    expect(said(panel())).not.toContain('Needs a build');
  });

  it('says "Needs a build" otherwise', async () => {
    const s = saberSetup({ model: threePresets(), presets: threeOnSaber() });
    await show({ ws: s.ws, board: s.board });
    expect(said(panel())).toContain('Needs a build');
    expect(said(findCard(FIRST.name)!).toLowerCase()).not.toContain('queued');
    expect(said(findCard(FIRST.name)!).toLowerCase()).not.toContain('on the saber');
  });
});

// ---------------- pasting ----------------

const GOOD = '/* Crimson Wave\n   by Fett263 */\nStylePtr<Layers<RgbArg<BASE_COLOR_ARG,Rgb<255,0,0>>,ResponsiveClashL<RgbArg<CLASH_COLOR_ARG,White>>,InOutTrL<TrWipe<300>,TrWipeIn<500>>>>()';
const FIXED = 'StylePtr<Red>()';

async function openPaste(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Paste style code' }));
  return screen.getByRole('dialog', { name: 'Paste style code' });
}
const typeCode = (dlg: HTMLElement, code: string) => fireEvent.change(within(dlg).getByRole('textbox', { name: 'Style code' }), { target: { value: code } });

describe('pasting a style', () => {
  it('opens a dialog with the code, name and author, and closes on Escape, Close and the backdrop', async () => {
    const { user } = await show();
    let dlg = await openPaste(user);
    expect(within(dlg).getByRole('textbox', { name: 'Style code' })).toBeTruthy();
    expect(within(dlg).getByRole('textbox', { name: 'Style name' })).toBeTruthy();
    expect(within(dlg).getByRole('textbox', { name: 'Style author' })).toBeTruthy();
    expect(within(dlg).getByRole('checkbox', { name: 'Author unknown' })).toBeTruthy();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Paste style code' })).toBeNull();
    dlg = await openPaste(user);
    await user.click(within(dlg).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog', { name: 'Paste style code' })).toBeNull();
    dlg = await openPaste(user);
    const backdrop = dlg.parentElement!;
    fireEvent.mouseDown(backdrop); fireEvent.click(backdrop);
    expect(screen.queryByRole('dialog', { name: 'Paste style code' })).toBeNull();
  });

  it('lists each problem with code that is not a style', async () => {
    const { user } = await show();
    const dlg = await openPaste(user);
    const bad = 'StylePtr<Layers<Red>()';
    const problems = analyzeStyleCode(bad).problems;
    expect(problems.length).toBeGreaterThan(0);
    typeCode(dlg, bad);
    for (const p of problems) await waitFor(() => expect(said(dlg)).toContain(p));
    expect(said(dlg)).not.toContain('Looks like a style.');
  });

  it('accepts a style, naming its live colours and keeping its header', async () => {
    const { user } = await show();
    const dlg = await openPaste(user);
    typeCode(dlg, GOOD);
    await waitFor(() => expect(said(dlg)).toContain('Looks like a style.'));
    expect(said(dlg)).toContain('Base colour');
    expect(said(dlg)).toContain('Clash colour');
    expect(said(dlg)).toContain('Header kept.');
  });

  it('says when a style has no live colours and no header', async () => {
    const { user } = await show();
    const dlg = await openPaste(user);
    typeCode(dlg, FIXED);
    await waitFor(() => expect(said(dlg)).toContain('Looks like a style.'));
    expect(said(dlg)).toContain('This style has no live arguments, so its colours are fixed.');
    expect(said(dlg)).toContain('No header found;');
  });

  it('cannot save until the code is a style and an author is given or marked unknown', async () => {
    const { user } = await show();
    const dlg = await openPaste(user);
    const save = () => within(dlg).getByRole('button', { name: 'Save style' }) as HTMLButtonElement;
    expect(save().disabled).toBe(true);
    typeCode(dlg, GOOD);
    await waitFor(() => expect(said(dlg)).toContain('Looks like a style.'));
    expect(save().disabled).toBe(true);
    const author = within(dlg).getByRole('textbox', { name: 'Style author' }) as HTMLInputElement;
    put(author, 'Fett263');
    expect(save().disabled).toBe(false);
    await user.click(within(dlg).getByRole('checkbox', { name: 'Author unknown' }));
    expect(author.disabled).toBe(true);
    expect(author.value).toBe('');
    expect(save().disabled).toBe(false);
    // Unticked again: Save goes by what the author box shows.
    await user.click(within(dlg).getByRole('checkbox', { name: 'Author unknown' }));
    expect(author.disabled).toBe(false);
    expect(save().disabled).toBe(author.value.trim() === '');
    put(author, '');
    expect(save().disabled).toBe(true);
    typeCode(dlg, 'not a style');
    put(author, 'Fett263');
    expect(save().disabled).toBe(true);
  });

  it('saves the paste as the owner described it, selects it and empties the dialog for next time', async () => {
    const { user, api } = await show();
    let dlg = await openPaste(user);
    typeCode(dlg, GOOD);
    put(within(dlg).getByRole('textbox', { name: 'Style name' }), '  Crimson Wave! ');
    put(within(dlg).getByRole('textbox', { name: 'Style author' }), 'Fett263');
    api.looks.add.mockImplementation(async (l: LookDef) => [l]);
    await user.click(within(dlg).getByRole('button', { name: 'Save style' }));
    await waitFor(() => expect(api.looks.add).toHaveBeenCalledTimes(1));
    const a = analyzeStyleCode(GOOD);
    const saved = api.looks.add.mock.calls[0][0];
    expect(saved).toMatchObject({
      source: 'pasted', by: 'Fett263', name: 'Crimson Wave!', code: a.expression, header: a.header, roles: ['main', 'side'],
      args: a.args, defaults: a.defaults, preview: a.preview,
    });
    expect(saved.id).toMatch(/^look_crimson_wave_[0-9a-z]+$/);
    expect(saved.description).toContain(' · ');
    expect(saved.description).toContain('Crimson Wave');
    expect(saved.description).toContain('by Fett263');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Paste style code' })).toBeNull());
    await waitFor(() => expect(within(panel()).getByRole('heading', { name: 'Crimson Wave!' })).toBeTruthy());
    expect(findCard('Crimson Wave!')!.getAttribute('aria-pressed')).toBe('true');
    dlg = await openPaste(user);
    expect((within(dlg).getByRole('textbox', { name: 'Style code' }) as HTMLTextAreaElement).value).toBe('');
    expect((within(dlg).getByRole('textbox', { name: 'Style name' }) as HTMLInputElement).value).toBe('');
    expect((within(dlg).getByRole('textbox', { name: 'Style author' }) as HTMLInputElement).value).toBe('');
    expect((within(dlg).getByRole('checkbox', { name: 'Author unknown' }) as HTMLInputElement).checked).toBe(false);
  });

  it('saves an unnamed paste by an unknown author as "Pasted style", described as pasted code', async () => {
    const { user, api } = await show();
    const dlg = await openPaste(user);
    typeCode(dlg, FIXED);
    await user.click(within(dlg).getByRole('checkbox', { name: 'Author unknown' }));
    await user.click(within(dlg).getByRole('button', { name: 'Save style' }));
    await waitFor(() => expect(api.looks.add).toHaveBeenCalledTimes(1));
    const saved = api.looks.add.mock.calls[0][0];
    expect(saved).toMatchObject({ name: 'Pasted style', by: 'unknown', header: null, description: 'Pasted style code.', source: 'pasted' });
    expect(saved.id).toMatch(/^look_pasted_[0-9a-z]+$/);
  });

  it('keeps the dialog open with the reason when the save is refused', async () => {
    const { user, api } = await show();
    api.looks.add.mockRejectedValue(remoteError('looks:add', 'disk full'));
    const dlg = await openPaste(user);
    typeCode(dlg, GOOD);
    put(within(dlg).getByRole('textbox', { name: 'Style author' }), 'Fett263');
    await user.click(within(dlg).getByRole('button', { name: 'Save style' }));
    const alert = await within(dlg).findByRole('alert');
    expect(said(alert)).toContain('Could not save the style: disk full');
    expect(said(alert)).not.toContain('Error invoking');
    expect(screen.getByRole('dialog', { name: 'Paste style code' })).toBeTruthy();
  });
});

// ---------------- importing ----------------

const toneOf = (text: string) => {
  const el = screen.getByText((_c, e) => !!e && said(e).includes(text) && [...e.children].every((k) => !said(k).includes(text)));
  const note = el.closest('.note') ?? el;
  return /\bred\b/.test(note.className) ? 'red' : /\bgreen\b/.test(note.className) ? 'green' : note.className;
};

describe('importing styles', () => {
  it('changes nothing when no file is chosen', async () => {
    const { user, api } = await show({ list: [pastedLook({ name: 'Crimson' })] });
    await user.click(screen.getByRole('button', { name: 'Import styles' }));
    expect(api.looks.importFile).toHaveBeenCalledTimes(1);
    expect(cards()).toHaveLength(STARTER_LOOKS.length + 1);
    expect(said()).not.toMatch(/added|already in your Styles|Could not import/);
  });

  it.each([
    [2, 1, 0, '2 styles added; 1 already in your Styles.', 'green'],
    [1, 0, 0, '1 style added.', 'green'],
    [0, 3, 0, 'No new styles; 3 already in your Styles.', 'green'],
    [1, 0, 2, '2 left out: they are not a style Hiltwright can use', 'green'],
    [0, 0, 1, '1 left out: it is', 'red'],
  ] as const)('with %i added, %i the same and %i refused, says "%s"', async (added, same, refused, words, tone) => {
    const { user, api } = await show();
    const news = Array.from({ length: Math.max(added, 1) }, (_x, i) => pastedLook({ name: `Imported ${i + 1}` }));
    api.looks.importFile.mockResolvedValue({ looks: news, added: news.slice(0, added).map((l) => l.id), same, refused });
    await user.click(screen.getByRole('button', { name: 'Import styles' }));
    await waitFor(() => expect(said()).toContain(words));
    expect(cards()).toHaveLength(STARTER_LOOKS.length + news.length);
    if (added) expect(within(panel()).getByRole('heading', { name: 'Imported 1' })).toBeTruthy();
    expect(toneOf(words)).toBe(tone);
  });

  it('says in red why an import failed', async () => {
    const { user, api } = await show();
    api.looks.importFile.mockRejectedValue(remoteError('looks:importFile', 'not a .hwstyle file'));
    await user.click(screen.getByRole('button', { name: 'Import styles' }));
    await waitFor(() => expect(said()).toContain('Could not import the styles: not a .hwstyle file'));
    expect(toneOf('Could not import the styles: not a .hwstyle file')).toBe('red');
  });
});

// ---------------- crediting ----------------

async function rename(user: ReturnType<typeof userEvent.setup>, to: string) {
  await user.click(within(panel()).getByRole('button', { name: 'Edit' }));
  const box = within(panel()).getByRole('textbox', { name: 'Author' });
  put(box, to);
  await user.click(within(panel()).getByRole('button', { name: 'Save' }));
}

describe('fixing who made a style', () => {
  it('saves a new author on a pasted style and shows the list that comes back', async () => {
    const look = pastedLook({ name: 'Crimson', by: 'Fett263' });
    const { user, api } = await show({ list: [look] });
    api.looks.update.mockImplementation(async (_id: string, l: LookDef) => ({ looks: [{ ...l, name: 'Crimson (renamed list)' }], sabersUpdated: 0 }));
    await select(user, 'Crimson');
    await rename(user, 'NoSloppy');
    await waitFor(() => expect(api.looks.update).toHaveBeenCalledTimes(1));
    expect(api.looks.update).toHaveBeenCalledWith(look.id, { ...look, by: 'NoSloppy' });
    await waitFor(() => expect(findCard('Crimson (renamed list)')).not.toBeNull());
  });

  it.each([
    ['pasted', 'unknown'], ['built', 'you'],
  ] as const)('a cleared author on a %s style becomes "%s"', async (source, by) => {
    const look = source === 'pasted' ? pastedLook({ name: 'Crimson', by: 'Fett263' }) : { ...styleToLook(defaultStyle('Crimson'), 'look_crimson_1'), by: 'Fett263' };
    const { user, api } = await show({ list: [look] });
    await select(user, 'Crimson');
    await rename(user, '');
    await waitFor(() => expect(api.looks.update).toHaveBeenCalledTimes(1));
    expect(api.looks.update).toHaveBeenCalledWith(look.id, { ...look, by });
  });

  it('offers no Edit on a starter', async () => {
    await show();
    expect(within(panel()).queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  it('says in red why a new author was not saved', async () => {
    const { user, api } = await show({ list: [pastedLook({ name: 'Crimson' })] });
    api.looks.update.mockRejectedValue(remoteError('looks:update', 'store locked'));
    await select(user, 'Crimson');
    await rename(user, 'NoSloppy');
    await waitFor(() => expect(said()).toContain('store locked'));
    expect(said()).not.toContain('Error invoking');
    expect(toneOf('store locked')).toBe('red');
  });
});

describe('carrying a logo and link over to a renamed author', () => {
  const people: ContributorInfo[] = [{ name: 'Fett263', logo: 'data:image/png;base64,AAAA', url: 'https://fett263.com' }, { name: 'NoSloppy', logo: null, url: 'https://nosloppy.example' }];

  it('offers it for a new name with neither, and copies on "Give them"', async () => {
    const look = pastedLook({ name: 'Crimson', by: 'Fett263' });
    const { user, api } = await show({ list: [look], people, fresh: true });
    api.looks.update.mockImplementation(async (_id: string, l: LookDef) => ({ looks: [l], sabersUpdated: 0 }));
    await select(user, 'Crimson');
    await rename(user, 'Alice');
    await waitFor(() => expect(said()).toContain('Give Alice the logo and link of Fett263?'));
    // The offer's title: shown, or the name of the offer itself.
    const titled = screen.queryByText('Carry the credit over') ?? document.querySelector('[aria-label="Carry the credit over"], [title="Carry the credit over"]');
    expect(titled).not.toBeNull();
    await user.click(screen.getByRole('button', { name: 'Give them' }));
    await waitFor(() => expect(api.contributors.copy).toHaveBeenCalledWith('Fett263', 'Alice'));
    await waitFor(() => expect(said()).toContain('Alice now has the same logo and link as Fett263.'));
  });

  it('says why the copy failed', async () => {
    const look = pastedLook({ name: 'Crimson', by: 'Fett263' });
    const { user, api } = await show({ list: [look], people, fresh: true });
    api.looks.update.mockImplementation(async (_id: string, l: LookDef) => ({ looks: [l], sabersUpdated: 0 }));
    api.contributors.copy.mockRejectedValue(remoteError('contributors:copy', 'no such logo'));
    await select(user, 'Crimson');
    await rename(user, 'Alice');
    await user.click(await screen.findByRole('button', { name: 'Give them' }));
    await waitFor(() => expect(said()).toContain('Could not copy the logo and link: no such logo'));
  });

  it('closes the offer on "No thanks"', async () => {
    const look = pastedLook({ name: 'Crimson', by: 'Fett263' });
    const { user, api } = await show({ list: [look], people, fresh: true });
    api.looks.update.mockImplementation(async (_id: string, l: LookDef) => ({ looks: [l], sabersUpdated: 0 }));
    await select(user, 'Crimson');
    await rename(user, 'Alice');
    await user.click(await screen.findByRole('button', { name: 'No thanks' }));
    expect(said()).not.toContain('Give Alice the logo and link of Fett263?');
    expect(api.contributors.copy).not.toHaveBeenCalled();
  });

  it.each([
    ['only the case changes', 'FETT263'], ['the new name is "you"', 'you'], ['the new name is "unknown"', 'unknown'], ['the new name already has a link', 'NoSloppy'],
  ])('makes no offer when %s', async (_why, to) => {
    const look = pastedLook({ name: 'Crimson', by: 'Fett263' });
    const { user, api } = await show({ list: [look], people, fresh: true });
    api.looks.update.mockImplementation(async (_id: string, l: LookDef) => ({ looks: [l], sabersUpdated: 0 }));
    await select(user, 'Crimson');
    await rename(user, to);
    await waitFor(() => expect(api.looks.update).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 30));
    expect(said()).not.toMatch(/the logo and link of/);
    expect(screen.queryByRole('button', { name: 'Give them' })).toBeNull();
  });
});

// ---------------- removing ----------------

describe('removing a style', () => {
  it('is offered on pasted and built styles, not starters', async () => {
    const { user } = await show({ list: [pastedLook({ name: 'Crimson' }), styleToLook(defaultStyle('Ashfall'), 'look_ashfall_1')] });
    expect(screen.queryByRole('button', { name: 'Remove from library' })).toBeNull();
    await select(user, 'Crimson');
    expect(screen.getByRole('button', { name: 'Remove from library' })).toBeTruthy();
    await select(user, 'Ashfall');
    expect(screen.getByRole('button', { name: 'Remove from library' })).toBeTruthy();
  });

  it('asks first, saying no saber uses it, and Cancel keeps it', async () => {
    const look = pastedLook({ name: 'Crimson' });
    const { user, api } = await show({ list: [look] });
    await select(user, 'Crimson');
    await user.click(screen.getByRole('button', { name: 'Remove from library' }));
    const dlg = screen.getByRole('alertdialog', { name: 'Remove this style' });
    expect(said(dlg)).toContain('Remove "Crimson" from your Styles?');
    expect(said(dlg)).toContain('No saber uses it.');
    await user.click(within(dlg).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(api.looks.remove).not.toHaveBeenCalled();
  });

  it('names each saber that has it queued, installed, or both', async () => {
    const look = pastedLook({ name: 'Crimson' });
    const queued = saberSetup({ name: 'Ahsoka', model: planModel([modelPreset('Jedi', [look.id, null])]), presets: [saberPreset('Jedi')] }).saber;
    const installed = saberSetup({ name: 'Kylo', model: planModel([modelPreset('Jedi')]), presets: [saberPreset('Jedi')], firmware: firmwareWith([{ name: 'Jedi', looks: [look.id, 'hw_accent'] }], [look]) }).saber;
    const both = saberSetup({ name: 'Rey', model: planModel([modelPreset('Jedi', [look.id, null])]), presets: [saberPreset('Jedi')], firmware: firmwareWith([{ name: 'Jedi', looks: [look.id, 'hw_accent'] }], [look]) }).saber;
    const neither = saberSetup({ name: 'Vader', model: planModel([modelPreset('Jedi')]), presets: [saberPreset('Jedi')] }).saber;
    const board = { ...noSaberBoard, library: [queued, installed, both, neither] } as unknown as Board;
    const { user } = await show({ list: [look], board });
    await select(user, 'Crimson');
    await user.click(screen.getByRole('button', { name: 'Remove from library' }));
    const dlg = screen.getByRole('alertdialog', { name: 'Remove this style' });
    expect(said(dlg)).toContain('Ahsoka has it queued');
    expect(said(dlg)).toContain('Kylo has it installed');
    expect(said(dlg)).toContain('Rey has it installed and queued');
    expect(said(dlg)).not.toContain('Vader');
    expect(said(dlg)).toContain('Those sabers keep their own copy');
    expect(said(dlg)).not.toContain('No saber uses it.');
  });

  it('says "That saber" when one saber uses it', async () => {
    const look = pastedLook({ name: 'Crimson' });
    const queued = saberSetup({ name: 'Ahsoka', model: planModel([modelPreset('Jedi', [look.id, null])]), presets: [saberPreset('Jedi')] }).saber;
    const { user } = await show({ list: [look], board: { ...noSaberBoard, library: [queued] } as unknown as Board });
    await select(user, 'Crimson');
    await user.click(screen.getByRole('button', { name: 'Remove from library' }));
    expect(said(screen.getByRole('alertdialog', { name: 'Remove this style' }))).toContain('That saber keeps its own copy for the next build.');
  });

  it('removes it on "Remove", shows the list that comes back and selects the first starter', async () => {
    const look = pastedLook({ name: 'Crimson' });
    const other = pastedLook({ name: 'Azure' });
    const { user, api } = await show({ list: [look, other] });
    api.looks.remove.mockResolvedValue([other]);
    await select(user, 'Crimson');
    await user.click(screen.getByRole('button', { name: 'Remove from library' }));
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(api.looks.remove).toHaveBeenCalledWith(look.id));
    await waitFor(() => expect(findCard('Crimson')).toBeNull());
    expect(findCard('Azure')).not.toBeNull();
    expect(within(panel()).getByRole('heading', { name: FIRST.name })).toBeTruthy();
  });

  it('says why a remove was refused', async () => {
    const look = pastedLook({ name: 'Crimson' });
    const { user, api } = await show({ list: [look] });
    api.looks.remove.mockRejectedValue(remoteError('looks:remove', 'in use'));
    await select(user, 'Crimson');
    await user.click(screen.getByRole('button', { name: 'Remove from library' }));
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(said()).toContain('Could not remove the style: in use'));
    expect(findCard('Crimson')).not.toBeNull();
  });
});

// ---------------- on the website ----------------

describe('on the website', () => {
  const site = (demo: boolean) => ({ handOff: vi.fn((sel: LookDef, _yours: LookDef[]) => <div data-testid="handoff">Take {sel.name} home</div>), demo });

  it('leaves out the saber, import and credit-editing controls and hands off the selected style', async () => {
    const look = pastedLook({ name: 'Crimson', by: 'Fett263' });
    const browser = site(false);
    const { user } = await show({ list: [look], browser });
    expect(screen.queryByRole('button', { name: /^On the saber/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Import styles' })).toBeNull();
    expect(said(panel())).not.toMatch(/Needs a build|Queued/);
    expect(screen.queryByRole('combobox', { name: 'Preset to put the style in' })).toBeNull();
    expect(screen.getByTestId('handoff').textContent).toBe(`Take ${FIRST.name} home`);
    expect(browser.handOff).toHaveBeenLastCalledWith(expect.objectContaining({ id: FIRST.id }), [look]);
    expect(screen.queryByRole('button', { name: 'Demo room' })).toBeNull();
    await select(user, 'Crimson');
    expect(screen.getByTestId('handoff').textContent).toBe('Take Crimson home');
    expect(within(panel()).queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(within(panel()).queryByRole('button', { name: /logo|link/i })).toBeNull();
  });

  it('shows "Demo room" when the site has one, and says tried colours stay here', async () => {
    await show({ browser: site(true) });
    expect(within(panel()).getByRole('button', { name: 'Demo room' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Try a base colour'), { target: { value: '#ff0000' } });
    await waitFor(() => expect(said(panel())).toContain('Tried here only.'));
  });
});
