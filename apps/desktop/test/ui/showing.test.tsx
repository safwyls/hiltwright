// @vitest-environment jsdom
// Each page picking out the one thing the assistant shows on it (showing.ts): whatever would hide it is cleared, it is
// selected as a click would, and its row is marked so the ring finds it. Where a click would do something, such as
// switching the preset on a plugged-in saber, it is marked and nothing more.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StrictMode, useState, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { STARTER_LOOKS, aliasFor, defaultStyle, defaultTree, styleToLook, treeToLook, type LookDef } from '@hiltwright/core';
import { Contributors } from '../../src/renderer/src/Contributors';
import { FontChoice } from '../../src/renderer/src/FontChoice';
import { FontLibrary } from '../../src/renderer/src/FontLibrary';
import { Fonts } from '../../src/renderer/src/Fonts';
import { Presets } from '../../src/renderer/src/Presets';
import { SETTINGS_TAB_KEY, Settings } from '../../src/renderer/src/Settings';
import { fontLibraryList, packList } from '../../src/renderer/src/sharedLists';
import { useShowing, type Showing } from '../../src/renderer/src/showing';
import type { ShowKind } from '../../src/shared/appTools';
import { noSaberBoard, noSaberWorkspace } from '../../src/renderer/web/noSaber';
import { GOOD_VOICE, card, fakeBoard, installApi as installFontApi, libFont as cardLibFont, model as fontModel, saberRecord } from './cardTestFakes';
import { Harness, fontApi, makeRig } from './fontScreens.harness';
import { installAudio, kApi, libFont, useApi } from './K-fakes';
import { fakeLooksApi, installDomStubs } from './L1.fakes';
import { boardInfo, inModel, installApi, makeApi, model, mount, onSaber, saber } from './installScreens.harness';

vi.mock('../../src/renderer/src/BladePreview', async (orig) => ({ ...(await orig<object>()), BladePreview: () => <div data-testid="preview" /> }));

import { Looks } from '../../src/renderer/src/Looks';
import { StyleEditor } from '../../src/renderer/src/StyleEditor';

beforeEach(() => { localStorage.clear(); installAudio(); installDomStubs(); HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as never; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

let n = 0;
const the = (what: ShowKind, id: string): Showing => ({ what, id, page: 'armory', n: ++n });
let show: (s: Showing | null) => void;
/** A page as App.tsx gives it what to show, under StrictMode as the app runs. */
function Shown({ of, first = null }: { of: (s: Showing | null) => ReactNode; first?: Showing | null }) {
  const [s, set] = useState<Showing | null>(first);
  show = (x) => act(() => set(x));
  return <>{of(s)}</>;
}
const item = (id: string) => document.querySelector<HTMLElement>(`[data-item="${id}"]`);
const type = (box: HTMLElement, value: string) => fireEvent.change(box, { target: { value } });

describe('a thing to show', () => {
  function Page({ s, ready, act: does }: { s: Showing | null; ready: boolean; act: (s: Showing) => void }) { useShowing(s, ready, does); return null; }

  it('is shown once: not again when the lists are read again, or when the page is left and opened again', () => {
    const act = vi.fn(); const s = the('style', 'hw_fire');
    const page = (ready: boolean, what = s) => <StrictMode><Page s={what} ready={ready} act={act} /></StrictMode>;
    const r = render(page(false)); expect(act).not.toHaveBeenCalled();
    r.rerender(page(true)); expect(act.mock.calls).toEqual([[s]]);
    r.rerender(page(false)); r.rerender(page(true)); r.unmount();
    const again = render(page(true)); expect(act).toHaveBeenCalledTimes(1);
    // Asked for once more, it is.
    again.rerender(page(true, the('style', 'hw_fire'))); expect(act).toHaveBeenCalledTimes(2);
  });
});

describe('Styles', () => {
  const card = (id: string) => item(`style:${id}`);
  const open = async (first: Showing | null = null, list: LookDef[] = []) => {
    fakeLooksApi({ list });
    render(<StrictMode><Shown first={first} of={(s) => <Looks ws={noSaberWorkspace} board={noSaberBoard} show={s} onPresets={() => undefined} onBuild={() => undefined} onDemo={() => undefined} onEdit={() => undefined} onNew={() => undefined} />} /></StrictMode>);
    await waitFor(() => expect(card(STARTER_LOOKS[0].id)).not.toBeNull());
  };

  it('selects the style, clearing a search that hides it', async () => {
    await open();
    const search = screen.getByRole('textbox', { name: /find|search/i });
    type(search, 'zzzz'); expect(card('hw_unstable')).toBeNull();
    show(the('style', 'hw_unstable'));
    expect(card('hw_unstable')?.getAttribute('aria-pressed')).toBe('true');
    expect(within(screen.getByRole('region', { name: 'Selected style' })).getByRole('heading', { name: 'Unstable' })).toBeTruthy();
    expect((search as HTMLInputElement).value).toBe('');
  });

  it('keeps a search that does not hide it, and shows each thing once', async () => {
    await open();
    const search = screen.getByRole('textbox', { name: /find|search/i });
    type(search, 'unst');
    show(the('style', 'hw_unstable'));
    expect((search as HTMLInputElement).value).toBe('unst');
    // The owner looks at something else after it: drawing the page again does not take them back.
    type(search, ''); fireEvent.click(card('hw_comet')!);
    show(null);
    expect(card('hw_comet')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('waits for the owner\'s own styles to be read when the page opens on one', async () => {
    const mine = { ...styleToLook(defaultStyle('Ember'), 'look_ember') };
    await open(the('style', 'look_ember'), [mine]);
    await waitFor(() => expect(card('look_ember')?.getAttribute('aria-pressed')).toBe('true'));
  });
});

describe('the Font library', () => {
  const FONTS = [libFont('Alpha', { maker: 'Forge' }), libFont('Kylo_Ren', { name: 'Kylo Ren', maker: 'Anvil' }), libFont('Zulu', { maker: 'Anvil' })];
  const row = (folder: string) => item(`font:${folder}`);
  const open = async () => {
    useApi(kApi({ fonts: FONTS })); await fontLibraryList.refresh();
    render(<StrictMode><Shown of={(s) => <FontLibrary board={fakeBoard().board} onDemo={() => undefined} show={s} />} /></StrictMode>);
    await waitFor(() => expect(row('Alpha')).not.toBeNull());
  };

  it('selects the font, clearing the search and unfolding its group', async () => {
    localStorage.setItem('hiltwright.fontlib.group', 'maker');
    await open();
    for (const h of document.querySelectorAll<HTMLElement>('button[aria-expanded="true"]')) fireEvent.click(h);
    expect(row('Kylo_Ren')).toBeNull();
    show(the('font', 'Kylo_Ren'));
    await waitFor(() => expect(row('Kylo_Ren')?.getAttribute('aria-selected')).toBe('true'));
    type(document.querySelector<HTMLElement>('input[type="text"], input[type="search"]')!, 'alpha');
    await waitFor(() => expect(row('Zulu')).toBeNull());
    show(the('font', 'Zulu'));
    await waitFor(() => expect(row('Zulu')?.getAttribute('aria-selected')).toBe('true'));
    expect(row('Kylo_Ren')?.getAttribute('aria-selected')).toBe('false');
  });
});

describe('Contributors', () => {
  it('has everyone in view for one asked for in words, then selects the one meant', async () => {
    useApi(kApi({ fonts: [libFont('Alpha', { maker: 'Forge' }), libFont('Beta', { maker: 'Anvil' })] })); await Promise.all([fontLibraryList.refresh(), packList.refresh()]);
    render(<StrictMode><Shown of={(s) => <Contributors onFonts={() => undefined} onLooks={() => undefined} onDemo={() => undefined} show={s} />} /></StrictMode>);
    await waitFor(() => expect(item('contributor:Forge')).not.toBeNull());
    type(screen.getByRole('textbox'), 'zzz'); expect(item('contributor:Anvil')).toBeNull();
    show(the('contributor', ''));
    expect(item('contributor:Anvil')?.getAttribute('aria-selected')).toBe('false');
    show(the('contributor', 'Anvil'));
    expect(item('contributor:Anvil')?.getAttribute('aria-selected')).toBe('true');
  });
});

describe('Presets', () => {
  const rec = () => saber({ presets: [onSaber('Alpha'), onSaber('Beta')], fonts: ['Alpha', 'Beta'], model: model({ presets: [inModel('Alpha'), inModel('Beta')], fonts: ['Alpha', 'Beta'] }) });
  const open = async (mode: 'install' | 'live', plugged: boolean) => {
    await installApi(makeApi());
    const m = mount(rec(), (ws, board) => <Shown of={(s) => <Presets ws={ws} board={board} go={() => undefined as never} mode={mode} show={s} />} />, { plugged, info: boardInfo({ presets: rec().presets }), follow: mode === 'live' ? 'board' : 'pick' } as never);
    await screen.findByRole('listbox', { name: 'Presets' });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    return m;
  };
  const selected = () => document.querySelector('[data-item^="preset:"][aria-selected="true"]')?.getAttribute('data-item');

  it('selects the row in Install', async () => {
    await open('install', false);
    expect(selected()).toBe('preset:0');
    show(the('preset', '1')); expect(selected()).toBe('preset:1');
  });

  it('never switches the preset on a plugged-in saber', async () => {
    const m = await open('live', true);
    show(the('preset', '1'));
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(item('preset:1')).not.toBeNull(); expect(selected()).toBe('preset:0');
    expect(m.fns.choosePreset).not.toHaveBeenCalled();
  });
});

describe('the fonts of a saber', () => {
  it('has a library font in view on Install › Fonts, clearing the filter', async () => {
    await installFontApi(fontApi({ library: [cardLibFont('Graflex', 1), cardLibFont('Vader', 1)], packs: [], voicePacks: [], cards: [], contents: {} }));
    const s = saberRecord({ presets: [], model: fontModel({ fonts: ['Graflex'], presets: [] }) }); const start = { saber: s };
    render(<Harness start={start} rig={makeRig(start)} go={() => undefined} screen={(p) => <Shown of={(x) => <FontChoice {...p} go={p.go as never} show={x} />} />} />);
    await waitFor(() => expect(item('font:Vader')).not.toBeNull());
    expect(item('font:Graflex')?.closest('[data-tour="fontchoice-chosen"]')).not.toBeNull();
    type(screen.getByRole('textbox', { name: 'Find a font in the library' }), 'zzz'); expect(item('font:Vader')).toBeNull();
    show(the('font', 'Vader')); expect(item('font:Vader')).not.toBeNull();
  });

  it('opens a font on the card beside the list', async () => {
    await installFontApi(fontApi({ library: [], packs: [], voicePacks: [], cards: [card()], contents: { 'E:\\': { fonts: ['Kylo', 'Graflex'], voice: GOOD_VOICE } } }));
    const s = saberRecord({ presets: [], model: fontModel({ fonts: [], presets: [] }) }); const start = { saber: s };
    render(<Harness start={start} rig={makeRig(start)} go={() => undefined} mode="live" screen={(p) => <Shown of={(x) => <Fonts board={p.board} ws={p.ws} go={p.go as never} mode="live" show={x} />} />} />);
    await waitFor(() => expect(item('font:Graflex')).not.toBeNull());
    fireEvent.click(screen.getAllByRole('tab').find((t) => t.getAttribute('aria-selected') !== 'true')!);
    show(the('font', 'Graflex'));
    expect(item('font:Graflex')?.className).toBe('on');
    expect(screen.getAllByRole('tab').find((t) => t.getAttribute('aria-selected') === 'true')?.textContent).toBe('Selected font');
  });
});

describe('the style editor', () => {
  const open = (look: LookDef) => {
    fakeLooksApi();
    render(<StrictMode><Shown of={(s) => <StyleEditor editing={look} onSaved={() => undefined} onDemo={() => undefined} show={s} />} /></StrictMode>);
  };

  it('opens a layer in Full', () => {
    open(treeToLook({ ...defaultTree(), name: 'Ember' }, 'look_ember', aliasFor('look_ember')));
    expect(item('layer:0')?.dataset.name).toBe('Blade');
    show(the('layer', '1')); expect(item('layer:1')?.getAttribute('aria-current')).toBe('true');
    show(the('layer', '0')); expect(item('layer:0')?.getAttribute('aria-current')).toBe('true');
    show(the('layer', '')); expect(item('layer:0')?.getAttribute('aria-current')).toBe('true');
  });

  it('marks the cards in Simple, by the names on them', () => {
    open(styleToLook(defaultStyle('Ember'), 'look_ember'));
    const names = [...document.querySelectorAll<HTMLElement>('[data-item^="layer:"]')].map((e) => e.dataset.name);
    expect(names).toEqual(expect.arrayContaining(['Blade', 'Ignition', 'Retraction']));
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('Settings', () => {
  it('opens Appearance for a theme, whichever tab was open', () => {
    Object.assign(window, { hiltwright: { appVersion: '1.0.0', theme: { initial: 'station', set: vi.fn() } } });
    localStorage.setItem(SETTINGS_TAB_KEY, 'fonts');
    render(<StrictMode><Shown of={(s) => <Settings touring={false} show={s} />} /></StrictMode>);
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    show(the('theme', ''));
    expect(screen.getAllByRole('radio').length).toBeGreaterThan(1);
  });

  it('marks each theme by name', () => {
    Object.assign(window, { hiltwright: { appVersion: '1.0.0', theme: { initial: 'station', set: vi.fn() } } });
    render(<Settings touring={false} />);
    const themes = [...document.querySelectorAll<HTMLElement>('[data-item^="theme:"]')];
    expect(themes.length).toBe(screen.getAllByRole('radio').length);
    for (const t of themes) expect(t.textContent).toContain(t.dataset.name);
  });
});
