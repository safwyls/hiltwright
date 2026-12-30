import { describe, expect, it } from 'vitest';
import { BASES, BladeSim, EFFECTS, defaultStyle, evaluateStyle, inFullColour, newBlock, parseStyle, registerStyleSim, styleToCpp, styleToSim, unregisterStyleSim, type StyleDoc } from '../src';
import { baseOnBlade, effectOnBlade } from './onBlade';

const withBase = (kind: string, params: Record<string, string | number> = {}): StyleDoc => {
  const d = defaultStyle(); const b = newBlock(BASES.find((x) => x.kind === kind)!); Object.assign(b.params, params); d.base = b; return d;
};
const withEffect = (kind: string, params: Record<string, string | number> = {}): StyleDoc => {
  const d = defaultStyle(); const e = newBlock(EFFECTS.find((x) => x.kind === kind)!); Object.assign(e.params, params); d.effects = [e]; return d;
};

/** A stab or a drag as styles were saved before `glow`, with ProffieOS's own sizes. */
const older = (kind: 'stab' | 'drag', reach?: number): StyleDoc => { const d = withEffect(kind); const { glow: _glow, ...params } = d.effects[0].params; d.effects[0].params = reach === undefined ? params : { ...params, reach }; return d; };

describe('what a Simple style shows on the blade', () => {
  it.each(EFFECTS.map((e) => [e.name, e.kind] as const))('%s reaches the colour picked for it', (_name, kind) => {
    expect(effectOnBlade(withEffect(kind), 0)!.strength).toBeGreaterThan(0.97);
  });

  it('a stab and a drag are the whole colour at the tip at any reach, however the blade is held', () => {
    for (const kind of ['stab', 'drag']) for (const glow of [4, 12, 25, 50]) for (const pose of [{ angle: 0, twist: 0 }, { angle: -90, twist: 0 }, { angle: 85, twist: 90 }, { angle: -30, twist: 180 }])
      expect(effectOnBlade(withEffect(kind, { glow }), 0, pose)!.strength, `${kind} ${glow}% ${JSON.stringify(pose)}`).toBeGreaterThan(0.97);
  });

  it('a longer reach lights more of the blade', () => {
    const lit = (glow: number) => { const id = 'reach_lit'; registerStyleSim(id, styleToSim(withEffect('drag', { glow, color: '#ffffff' }))); try { const s = new BladeSim(id, 100, 1); s.setOn(true); s.frame(0); for (let t = 0; t < 600; t += 16) s.frame(t); s.setLockup('drag'); let f = s.frame(600); for (let t = 616; t < 900; t += 16) f = s.frame(t); let n = 0; for (let i = 0; i < 100; i++) if (f[i * 3] > 0.5) n++; return n; } finally { unregisterStyleSim(id); } };
    expect(lit(5)).toBeGreaterThan(2); expect(lit(20)).toBeGreaterThan(lit(5) + 10); expect(lit(50)).toBeGreaterThan(lit(20) + 20);
  });

  it('a style saved before that keeps what its code does until it is opened, and then gets the whole colour', () => {
    // 57% of a stab and 85% of a drag at ProffieOS's own sizes, with the blue blade in the rest.
    for (const [kind, least, most] of [['stab', 0.5, 0.65], ['drag', 0.8, 0.9]] as const) for (const was of [older(kind), older(kind, 2)]) {
      const before = effectOnBlade(was, 0)!; expect(before.strength).toBeGreaterThan(least); expect(before.strength).toBeLessThan(most); expect(before.colour[2]).toBeGreaterThan(0.1);
      const now = inFullColour(was);
      expect(effectOnBlade(now, 0)!.strength).toBeGreaterThan(0.97);
      expect(now.effects[0].params).toEqual(withEffect(kind).effects[0].params);
    }
    // One whose reach was chosen keeps it, and nothing else about a style changes.
    expect(inFullColour(older('stab', 30)).effects[0].params).toEqual({ color: '#ff7800', glow: 30 });
    const d = defaultStyle(); expect(inFullColour(d)).toBe(d);
  });

  it('a steady blade is all its one colour', () => {
    const m = baseOnBlade(withBase('steady', { base: '#00ff00' }));
    expect(m.shares).toHaveLength(1);
    expect(m.shares[0].share).toBeGreaterThan(0.99);
    expect(m.average[1]).toBeGreaterThan(0.99);
  });

  it('Unstable: a red blade is only red, and the cracks take light away, less the shallower they are', () => {
    const m = baseOnBlade(withBase('cracks'));
    expect(m.average[0]).toBeGreaterThan(0.5); expect(m.average[0]).toBeLessThan(0.7);
    expect(m.average.slice(1)).toEqual([0, 0]);
    expect(m.shares.map((s) => s.key)).toEqual(['base']);
    expect(baseOnBlade(withBase('cracks', { depth: 20 })).average[0]).toBeGreaterThan(0.8);
  });

  it('Lava lamp: the blobs give about half the light, as the help says', () => {
    const [base, alt] = baseOnBlade(withBase('lava')).shares;
    expect(base.key).toBe('base'); expect(alt.key).toBe('alt');
    expect(alt.share).toBeGreaterThan(0.4); expect(alt.share).toBeLessThan(0.6);
    expect(base.share).toBeGreaterThan(0.4); expect(base.share).toBeLessThan(0.6);
  });

  it('the older Unstable, for styles saved with it: a hot colour over the blade, and sparks that darken the rest a little', () => {
    const [base, alt] = baseOnBlade(withBase('unstable')).shares;
    expect(alt.share).toBeGreaterThan(0.3); expect(alt.share).toBeLessThan(0.5);
    expect(base.share).toBeGreaterThan(0.3); expect(base.share).toBeLessThan(0.5);
    expect(base.share + alt.share).toBeLessThan(0.9); // the dark sparks
  });

  it('an effect with no colour of its own has nothing to measure', () => {
    expect(effectOnBlade(defaultStyle(), 99)).toBeNull();
  });
});

describe('stab and drag reach: the C++ and the simulator agree', () => {
  const N = 48; const STEP = 1000 / 60;
  const frames = (id: string, act: (s: BladeSim) => void, pose: { angle: number; twist: number }) => {
    const sim = new BladeSim(id, N, 5); sim.setAngle(pose.angle); sim.setTwist(pose.twist); sim.setOn(true);
    const out: Float32Array[] = []; let t = 0;
    for (; t < 600; t += STEP) sim.frame(t);
    act(sim);
    for (; t < 1500; t += STEP) out.push(sim.frame(t).slice());
    return out;
  };
  const stab = (s: BladeSim) => s.trigger('stab', 0.5); const drag = (s: BladeSim) => s.setLockup('drag');
  const cases: [string, 'stab' | 'drag', number, (s: BladeSim) => void, StyleDoc][] = [
    ['a stab', 'stab', 12, stab, withEffect('stab')], ['a stab', 'stab', 24, stab, withEffect('stab', { glow: 24 })],
    ['a drag', 'drag', 5, drag, withEffect('drag')], ['a drag', 'drag', 18, drag, withEffect('drag', { glow: 18 })],
    ['an older stab', 'stab', 2, stab, older('stab', 2)], ['an older stab', 'stab', 24, stab, older('stab', 24)],
    ['an older drag', 'drag', 2, drag, older('drag', 2)], ['an older drag', 'drag', 18, drag, older('drag', 18)],
  ];
  it.each(cases)('%s (%s) at reach %i%%', (_name, kind, reach, act, doc) => {
    const cpp = styleToCpp(doc, 'X');
    if (reach === 2) expect(cpp).toMatch(kind === 'stab' ? /ResponsiveStabL<RgbArg<STAB_COLOR_ARG, Rgb<255,120,0>>>/ : /ResponsiveDragL<RgbArg<DRAG_COLOR_ARG, Rgb<255,180,60>>>/);
    else expect(cpp).toContain(`Int<${32768 - Math.round(reach * 327.68)}>`);
    const { make, report } = evaluateStyle(parseStyle(cpp.replace(/^\s*using\s+\w+\s*=\s*/, '').replace(/;\s*$/, '')));
    expect(report.unsupported).toEqual([]);
    registerStyleSim('reach_cpp', make); registerStyleSim('reach_hand', styleToSim(doc));
    try {
      for (const pose of [{ angle: 0, twist: 0 }, { angle: -80, twist: 40 }, { angle: 70, twist: 90 }]) {
        const a = frames('reach_cpp', act, pose); const b = frames('reach_hand', act, pose);
        let worst = 0; a.forEach((f, k) => { for (let i = 0; i < f.length; i++) worst = Math.max(worst, Math.abs(f[i] - b[k][i])); });
        expect(worst, JSON.stringify(pose)).toBeLessThanOrEqual(1 / 255);
      }
    } finally { unregisterStyleSim('reach_cpp'); unregisterStyleSim('reach_hand'); }
  });

  it('a style saved while reach was in blade units reads as the nearest percentage', () => {
    expect(styleToCpp(older('stab', 768), 'X')).toMatch(/ResponsiveStabL<RgbArg<STAB_COLOR_ARG, Rgb<255,120,0>>>/);
    expect(styleToCpp(older('stab', 7768), 'X')).toContain(`Int<${32768 - Math.round(24 * 327.68)}>`);
    // Past the top of the slider, the top.
    expect(styleToCpp(older('drag', 90), 'X')).toContain(`Int<${32768 - Math.round(50 * 327.68)}>`);
  });
});
