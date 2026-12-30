// @vitest-environment jsdom
// (jsdom, not plain Node: importing demoScene needs a window, as three looks for one.)
// Switching the demo room's saber on and off (DemoScene.setOn): timed by the font's preon and postoff when one is
// loaded, and with none, by a second each when the style has a light for them. The room itself is never drawn.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BladeSim, addParts, defaultTree, evaluateStyle, parseStyle, registerStyleSim, unregisterStyleSim } from '@hiltwright/core';
import { DemoScene, type IgnitionSound } from '../../src/renderer/src/demoScene';

const [PLAIN, LIGHTS, SET] = ['demo_off_plain', 'demo_off_lights', 'demo_off_set'];
let raised: unknown[][];
beforeEach(() => {
  vi.useFakeTimers();
  registerStyleSim(PLAIN, evaluateStyle(defaultTree().tree).make);
  const s = addParts(defaultTree().tree, [], [{ part: 'hilt_glow' }, { part: 'cooling_hilt' }]); if ('error' in s) throw new Error(s.error);
  registerStyleSim(LIGHTS, evaluateStyle(s.tree).make);
  registerStyleSim(SET, evaluateStyle(parseStyle('Layers<Rgb<0,0,255>,InOutTrL<TrInstant,TrInstant>,TransitionEffectL<TrConcat<TrInstant,Rgb<255,0,0>,TrDelay<300>>,EFFECT_PREON>>')).make);
});
afterEach(() => { vi.useRealTimers(); unregisterStyleSim(PLAIN); unregisterStyleSim(LIGHTS); unregisterStyleSim(SET); });

/** A room with this style and font, without the scene its constructor builds. */
function room(style: string, sound: IgnitionSound | null = null): DemoScene {
  const sim = new BladeSim(style, 60, 1); raised = [];
  const effect = sim.doEffect.bind(sim); sim.doEffect = ((...a: Parameters<typeof effect>) => { raised.push([a[0], a[3]]); return effect(...a); }) as typeof sim.doEffect;
  return Object.assign(Object.create(DemoScene.prototype) as object, { sim, staffSim: null, preonTimer: null, postoffTimer: null, sound }) as unknown as DemoScene;
}
const font = (preon: number, postoff: number): IgnitionSound => ({ preon: () => ({ preon, out: 0.4 }), cancelPreon: vi.fn(), retract: () => ({ in: 0.5, postoff }) });

describe('the saber in the demo room', () => {
  it('lights at once with no font, for a style with nothing to show first', () => {
    const r = room(PLAIN); r.setOn(true); expect(r.isLit).toBe(true);
    r.setOn(false); vi.advanceTimersByTime(5000); expect(raised.map(([e]) => e)).not.toContain('EFFECT_POSTOFF');
  });

  it('gives a style with lights a second for each when no font is loaded', () => {
    const r = room(LIGHTS); r.setOn(true);
    expect(raised).toEqual([['EFFECT_PREON', 1]]); expect([r.isOn, r.isLit]).toEqual([true, false]);
    vi.advanceTimersByTime(1000); expect(r.isLit).toBe(true);
    raised.length = 0; r.setOn(false); expect(raised).toEqual([]);
    vi.advanceTimersByTime(1000); expect(raised).toEqual([['EFFECT_POSTOFF', 1]]);
  });

  it('goes by the font when there is one: its lengths, and nothing for a sound the font does not have', () => {
    const r = room(LIGHTS, font(2.5, 1.5)); r.setOn(true); expect(raised).toEqual([['EFFECT_PREON', 2.5]]);
    vi.advanceTimersByTime(2400); expect(r.isLit).toBe(false); vi.advanceTimersByTime(100); expect(r.isLit).toBe(true);
    raised.length = 0; r.setOn(false); vi.advanceTimersByTime(500); expect(raised).toEqual([['EFFECT_POSTOFF', 1.5]]);
    // EFFECT_PREON comes with or without the sound (prop_base.h On), and EFFECT_POSTOFF only with it (hybrid_font.h SB_Off).
    const quiet = room(LIGHTS, font(0, 0)); quiet.setOn(true); expect(quiet.isLit).toBe(true); expect(raised).toEqual([['EFFECT_PREON', 0]]);
    raised.length = 0; quiet.setOn(false); vi.advanceTimersByTime(5000); expect(raised).toEqual([]);
  });

  it('shows a preon light with a set time over the lit blade when the font has no preon sound, as a saber does', () => {
    const seen = (style: string) => { const r = room(style, font(0, 0)); const sim = (r as unknown as { sim: BladeSim }).sim; sim.frame(0); r.setOn(true); sim.frame(20); const px = sim.frame(100); return [px[0] > 0.5, px[2] > 0.5]; };
    expect(seen(SET)).toEqual([true, false]); expect(seen(LIGHTS)[1]).toBe(true);
  });

  it('stays dark when switched off again during the preon', () => {
    const sound = font(2, 1); const r = room(LIGHTS, sound); r.setOn(true); r.setOn(false);
    expect(sound.cancelPreon).toHaveBeenCalled(); vi.advanceTimersByTime(5000); expect(r.isLit).toBe(false); expect(raised.map(([e]) => e)).toEqual(['EFFECT_PREON']);
  });
});
