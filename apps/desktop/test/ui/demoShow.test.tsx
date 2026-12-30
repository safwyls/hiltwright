// @vitest-environment jsdom
// The demo room showing a style or a font for the assistant (Demo.tsx): the panel turns to the right tab, the thing is
// chosen, the blade comes on after that and not before, and the saber then moves when that is what a style answers to.
// The room itself (three.js) is a stand-in that notes what it was asked, in order. The Scene panel's choice of how the
// blade is drawn is checked here too, against the same stand-in.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StrictMode, useState } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { STARTER_LOOKS, parseStyle, treeToLook } from '@hiltwright/core';
import type { Showing } from '../../src/renderer/src/showing';
import { SWINGS, TILTS } from '../../src/renderer/src/flourish';
import { DEFAULT_SCENE } from '../../src/shared/demoSettings';
import { fontLibraryList, packList } from '../../src/renderer/src/sharedLists';
import { noSaberBoard } from '../../src/renderer/web/noSaber';
import { installAudio, kApi, libFont, useApi } from './K-fakes';
import { installDomStubs } from './L1.fakes';

const asked: unknown[][] = [];
/** Seconds of preon the room waits before the blade lights. */
let preon = 0;
vi.mock('../../src/renderer/src/demoScene', async (orig) => {
  class DemoScene {
    isLit = false; private wait: ReturnType<typeof setTimeout> | null = null;
    onMotion?: (m: object) => void; scene = { add: () => undefined, traverse: () => undefined };
    get isOn() { return this.isLit || this.wait !== null; }
    constructor(_el: HTMLElement, look: string) { asked.push(['room', look]); }
    private say() { this.onMotion?.({ swing: 0, tilt: 0, turn: 0, twist: 0, on: this.isLit }); }
    setOn(on: boolean) {
      if (on === this.isOn) return;
      asked.push(['on', on]);
      if (!on) { if (this.wait) clearTimeout(this.wait); this.wait = null; this.isLit = false; this.say(); return; }
      this.wait = setTimeout(() => { this.wait = null; this.isLit = true; this.say(); }, preon * 1000);
    }
    setLook(id: string, _args?: unknown, blade = 'main') { if (blade === 'main') asked.push(['look', id]); }
    setArgs(args: Map<number, string>, blade = 'main') { if (blade === 'main' && args.size) asked.push(['colours', [...args]]); }
    play(moves: unknown) { asked.push(['play', moves]); }
    applySettings(s: unknown) { asked.push(['scene', s]); }
    dispose() { if (this.wait) clearTimeout(this.wait); }
  }
  // Everything else a page may ask of the room does nothing here.
  const proto = new Proxy(DemoScene.prototype, { get: (t, k, r) => (Reflect.has(t, k) || typeof k === 'symbol' || k === 'sound' || k === 'onEvent' ? Reflect.get(t, k, r) : () => undefined) });
  return { ...(await orig<object>()), DemoScene: new Proxy(DemoScene, { construct: (C, a) => { const o = Reflect.construct(C, a) as object; Object.setPrototypeOf(o, proto); return o; } }) };
});
vi.mock('../../src/renderer/src/fontEngine', () => ({
  FontEngine: { load: async (s: { name: string }) => { asked.push(['font', s.name]); return { name: s.name, isOn: false, hasForce: true, setVolume: () => undefined, dispose: () => undefined, ignite: () => undefined, announce: () => undefined, preon: () => ({ preon, out: 0 }), retract: () => ({ in: 0, postoff: 0 }) }; } },
}));

import { Demo } from '../../src/renderer/src/Demo';

const FONTS = [libFont('Alpha'), libFont('Starlight')];
beforeEach(async () => {
  vi.useFakeTimers(); localStorage.clear(); installAudio(); installDomStubs(); asked.length = 0; preon = 0;
  globalThis.ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} } as never;
  const k = kApi({ fonts: FONTS });
  k.api.fontLibrary.readFont.mockImplementation(async (name: string) => ({ name, files: [], skipped: 0 }));
  useApi(k); await Promise.all([fontLibraryList.refresh(), packList.refresh()]);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

let n = 0;
const the = (what: 'style' | 'font', id: string, colour?: string): Showing => ({ what, id, colour, page: 'demo', n: ++n });
let show: (s: Showing) => void;
/** Time passes a step at a time, so what the page sets is drawn as it would be. */
const pass = async (ms: number) => { for (let t = 0; t < ms; t += 50) await act(async () => { await vi.advanceTimersByTimeAsync(50); }); };
async function open(first: Showing | null = null) {
  function Room() { const [s, set] = useState<Showing | null>(first); show = (x) => act(() => set(x)); return <Demo board={noSaberBoard} show={s} />; }
  render(<StrictMode><Room /></StrictMode>);
  await pass(20);
}
const item = (id: string) => document.querySelector<HTMLElement>(`[data-item="${id}"]`);
const tab = () => screen.getAllByRole('tab').find((t) => t.getAttribute('aria-selected') === 'true')?.textContent;
const what = (...kinds: string[]) => asked.filter(([k]) => kinds.includes(k as string));
const lit = () => document.querySelector<HTMLElement>('[data-tour="demo-deck"]')!.dataset.lit;

describe('how the blade is drawn', () => {
  const drawn = () => (what('scene').at(-1)![1] as { drawing: string }).drawing;
  const pick = (name: string) => screen.getByRole('radio', { name });

  it('is a choice under Light that the room takes at once and that is kept with the scene', async () => {
    localStorage.setItem('hiltwright.demo.lightOpen', '1');
    await open(); await pass(500);
    expect(pick('On film').getAttribute('aria-checked')).toBe('true'); expect(drawn()).toBe('film');
    fireEvent.click(pick('In the hand')); await pass(2000);
    expect(pick('In the hand').getAttribute('aria-checked')).toBe('true'); expect(drawn()).toBe('hand');
    expect(vi.mocked(window.hiltwright.hilts.setRoom)).toHaveBeenLastCalledWith({ scene: { ...DEFAULT_SCENE, drawing: 'hand' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reset' })); await pass(100);
    expect(drawn()).toBe('film');
  });

  it('is on film for a scene kept before there was a choice, with the rest of that scene as it was', async () => {
    const { drawing: _none, ...older } = DEFAULT_SCENE;
    vi.mocked(window.hiltwright.hilts.room).mockResolvedValue({ scene: { ...older, glow: 2 } as never, chosen: null, adopted: [location.origin] });
    await open(); await pass(500);
    expect(what('scene').at(-1)![1]).toEqual({ ...DEFAULT_SCENE, glow: 2 });
  });
});

describe('a style shown in the demo room', () => {
  it('turns the panel to Blade, puts the style on, then ignites, then swings for one that answers a swing', async () => {
    localStorage.setItem('hiltwright.demo.tab', 'sound');
    await open(); await pass(1000);
    expect(lit()).toBe('true'); expect(tab()).toBe('Sound'); asked.length = 0;
    show(the('style', 'hw_comet'));
    expect(tab()).toBe('Blade'); expect(what('on', 'look')).toEqual([['on', false]]); expect(item('style:hw_comet')).toBeNull();
    await pass(8000);
    expect(what('on', 'look', 'play').map(([k, v]) => (k === 'play' ? k : `${k} ${String(v)}`))).toEqual(['on false', 'look hw_comet', 'on true', 'play']);
    expect(what('play')[0][1]).toEqual(SWINGS);
    expect(item('style:hw_comet')?.textContent).toContain('Tip comet'); expect(lit()).toBe('true');
  });

  it('does not light the blade on another style first when the room opens for it', async () => {
    await open(the('style', 'hw_horizon'));
    await pass(8000);
    const seen = what('on', 'look').map(([k, v]) => `${k} ${String(v)}`);
    expect(seen.filter((x) => x.startsWith('on'))).toEqual(['on true']);
    expect(seen.indexOf('look hw_horizon')).toBeLessThan(seen.indexOf('on true'));
    expect(what('play')[0][1]).toEqual(TILTS);
  });

  it('says it is on only once the blade is lit, however long the preon, and tries a colour asked for', async () => {
    await open(); await pass(1000); preon = 3; asked.length = 0;
    show(the('style', 'hw_unstable', '#00ff00'));
    await pass(3000);
    expect(what('look')).toEqual([['look', 'hw_unstable']]); expect(item('style:hw_unstable')).toBeNull(); expect(lit()).toBe('false');
    await pass(2000);
    expect(item('style:hw_unstable')).not.toBeNull(); expect(lit()).toBe('true');
    expect(what('colours')).toEqual([['colours', [[1, expect.any(String)]]]]);
    await pass(3000);
    expect(what('play')).toEqual([['play', []]]); // it moves by itself, so there is nothing to show by swinging
  });

  it('says when the font has no sound for a light the style has', async () => {
    const glow = treeToLook({ version: 2, name: 'Glowing', tree: parseStyle('Layers<Blue,InOutTrL<TrWipe<300>,TrWipeIn<500>>,TransitionEffectL<TrConcat<TrInstant,AlphaL<White,Int<20000>>,TrFadeX<WavLen<EFFECT_PREON>>>,EFFECT_PREON>>') }, 'glowing', 'Glowing');
    vi.mocked(window.hiltwright.looks.list).mockResolvedValue([glow]);
    await open(the('font', 'Alpha')); await pass(8000);
    expect(document.body.textContent).not.toContain('has no preon sound');
    show(the('style', 'glowing')); await pass(8000);
    expect(document.body.textContent).toContain('Alpha has no preon sound, so the light Glowing has for before ignition does not play.');
  });

  it('gives way to the next one asked for', async () => {
    await open(); await pass(1000); asked.length = 0;
    show(the('style', 'hw_comet')); await pass(300);
    show(the('style', 'hw_twist')); await pass(9000);
    expect(what('look')).toEqual([['look', 'hw_twist']]); expect(what('play')).toHaveLength(1);
    expect(item('style:hw_twist')).not.toBeNull();
  });

  it('is not moved for someone who asked for less motion', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: /reduce/.test(q), addEventListener: () => undefined, removeEventListener: () => undefined }));
    await open(); show(the('style', 'hw_comet')); await pass(9000);
    expect(what('play')).toEqual([]); expect(lit()).toBe('true');
    vi.unstubAllGlobals();
  });

  it('stops when the room is left', async () => {
    await open(); await pass(1000); asked.length = 0;
    show(the('style', 'hw_comet')); await pass(300);
    cleanup(); await pass(9000);
    expect(what('look', 'play')).toEqual([]);
  });
});

describe('a font shown in the demo room', () => {
  it('turns the panel to Sound, loads it, and swings so it is heard', async () => {
    localStorage.setItem('hiltwright.demo.tab', 'blade');
    await open(); await pass(1000); asked.length = 0;
    show(the('font', 'Starlight'));
    expect(tab()).toBe('Sound'); expect(item('font:Starlight')).toBeNull();
    await pass(9000);
    expect(what('font')).toEqual([['font', 'Starlight']]); expect(what('play')[0][1]).toEqual(SWINGS);
    expect(item('font:Starlight')).not.toBeNull(); expect(lit()).toBe('true');
  });

  it('leaves the blade on when the font is not there after all', async () => {
    await open(); await pass(1000); asked.length = 0;
    show(the('font', 'Gone')); await pass(9000);
    expect(what('font', 'play')).toEqual([]); expect(item('font:Gone')).toBeNull(); expect(lit()).toBe('true');
  });
});

it('every main blade style of ours can be shown there', async () => {
  await open();
  for (const l of STARTER_LOOKS.filter((x) => x.roles.includes('main'))) { show(the('style', l.id)); await pass(3000); expect(item(`style:${l.id}`), l.name).not.toBeNull(); }
});
