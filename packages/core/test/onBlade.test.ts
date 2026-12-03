import { describe, expect, it } from 'vitest';
import { BASES, BladeSim, EFFECTS, baseOnBlade, defaultStyle, effectOnBlade, evaluateStyle, newBlock, parseStyle, registerStyleSim, styleToCpp, styleToSim, unregisterStyleSim, type StyleDoc } from '../src';

const withBase = (kind: string, params: Record<string, string | number> = {}): StyleDoc => {
  const d = defaultStyle(); const b = newBlock(BASES.find((x) => x.kind === kind)!); Object.assign(b.params, params); d.base = b; return d;
};
const withEffect = (kind: string, params: Record<string, string | number> = {}): StyleDoc => {
  const d = defaultStyle(); const e = newBlock(EFFECTS.find((x) => x.kind === kind)!); Object.assign(e.params, params); d.effects = [e]; return d;
};

describe('what a Simple style shows on the blade', () => {
  it('clash, blast and lockup reach their full colour at the centre of the hit', () => {
    const d = defaultStyle();
    for (const kind of ['blast', 'clash', 'lockup']) {
      const i = d.effects.findIndex((e) => e.kind === kind);
      expect(effectOnBlade(d, i)!.strength, kind).toBeGreaterThan(0.97);
    }
  });

  it('a stab at the standard reach is only about half its colour at the tip, and a longer reach fills the tip', () => {
    const standard = effectOnBlade(withEffect('stab'), 0)!;
    expect(standard.strength).toBeGreaterThan(0.5);
    expect(standard.strength).toBeLessThan(0.65);
    // The orange is mixed with the blue blade under it.
    expect(standard.colour[2]).toBeGreaterThan(0.3);
    // The Reach hint: full from about 15% of the blade, level (the chip says full from 97%).
    expect(effectOnBlade(withEffect('stab', { reach: 15 }), 0)!.strength).toBeGreaterThan(0.97);
    expect(effectOnBlade(withEffect('stab', { reach: 17 }), 0)!.strength).toBeGreaterThan(0.99);
  });

  it('a drag at the standard reach falls short of its colour at the tip; a longer reach fills it', () => {
    expect(effectOnBlade(withEffect('drag'), 0)!.strength).toBeLessThan(0.97);
    // The Reach hint: full from about 4% with the hilt flat.
    expect(effectOnBlade(withEffect('drag', { reach: 4 }), 0)!.strength).toBeGreaterThan(0.99);
  });

  it('a steady blade is all its one colour', () => {
    const m = baseOnBlade(withBase('steady', { base: '#00ff00' }));
    expect(m.shares).toHaveLength(1);
    expect(m.shares[0].share).toBeGreaterThan(0.99);
    expect(m.average[1]).toBeGreaterThan(0.99);
  });

  it('Unstable: the hot colour is laid over about half the blade, and the sparks darken the rest a little', () => {
    const m = baseOnBlade(withBase('unstable'));
    const [base, alt] = m.shares;
    expect(base.key).toBe('base'); expect(alt.key).toBe('alt');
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
  const cases: [string, number, (s: BladeSim) => void][] = [
    ['stab', 2, (s) => s.trigger('stab', 0.5)], ['stab', 24, (s) => s.trigger('stab', 0.5)],
    ['drag', 2, (s) => s.setLockup('drag')], ['drag', 18, (s) => s.setLockup('drag')],
  ];
  it.each(cases)('%s at reach %i%%', (kind, reach, act) => {
    const doc = withEffect(kind, { reach });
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
    expect(styleToCpp(withEffect('stab', { reach: 768 }), 'X')).toMatch(/ResponsiveStabL<RgbArg<STAB_COLOR_ARG, Rgb<255,120,0>>>/);
    expect(styleToCpp(withEffect('stab', { reach: 7768 }), 'X')).toContain(`Int<${32768 - Math.round(24 * 327.68)}>`);
    // Past the top of the slider, the top.
    expect(styleToCpp(withEffect('drag', { reach: 90 }), 'X')).toContain(`Int<${32768 - Math.round(50 * 327.68)}>`);
  });
});
