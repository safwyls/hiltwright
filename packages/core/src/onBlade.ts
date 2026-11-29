// What a Simple style's colours come to on the blade, measured by running the simulator.
//
// A colour picked in the editor is rarely what the blade shows on its own. Effects are layers painted over the blade
// with a strength (alpha) that varies along the blade and over time: a clash is the full colour only at the centre of
// the hit, and a stab at its standard reach never gets past about half the colour, even at the tip, so the blade
// shows through. Two-colour patterns do the same between their own colours: Unstable's hot colour is a noise layer
// over the base colour and covers most of the blade most of the time. These numbers are the simulator's linear LED
// values (PWM duty, 0 to 1); how a lit LED of a given value looks on screen is the renderer's business.

import { BladeSim, prims, registerStyleSim, unregisterStyleSim, type ColorFn } from './sim';
import { BASES, EFFECTS, type Block, type StyleDoc } from './styleBuilder';

export type Rgb = [number, number, number];

export interface BaseMix {
  /** The blade's colour averaged over its length and a few seconds. */
  average: Rgb;
  /** How much of that light each colour setting of the pattern gives, 0 to 1, in the order of the block's colour knobs. */
  shares: { key: string; share: number }[];
}

export interface EffectPeak {
  /** The LED where the effect is strongest, at its strongest moment, with the blade under it. */
  colour: Rgb;
  /** How much of the effect's own colour that LED shows, 0 to 1. The rest is the blade underneath. */
  strength: number;
}

const N = 132; // the editor preview's blade
const STEP = 1000 / 60;
const PROBE = '__on_blade_probe';

function run(make: () => ColorFn, from: number, until: number, setup: (s: BladeSim) => void, act: ((s: BladeSim) => void) | null, each: (f: Float32Array, t: number) => void): void {
  registerStyleSim(PROBE, make);
  try {
    const sim = new BladeSim(PROBE, N, 11);
    setup(sim);
    sim.setOn(true);
    let t = 0;
    for (; t < from; t += STEP) sim.frame(t);
    act?.(sim);
    for (; t < until; t += STEP) each(sim.frame(t), t);
  } finally { unregisterStyleSim(PROBE); }
}

const level = (s: BladeSim) => { s.setAngle(0); s.setTwist(0); s.setSwing(0); };
const colourKeys = (b: Block, defs: typeof BASES | typeof EFFECTS) => (defs.find((d) => d.kind === b.kind) ?? defs[0]).knobs.filter((k) => k.kind === 'color').map((k) => k.key);
const baseSim = (b: Block) => (BASES.find((d) => d.kind === b.kind) ?? BASES[0]).sim(b.params);

/** The blade pattern on its own: its average colour, and how much each of its colour settings shows. */
export function baseOnBlade(doc: StyleDoc): BaseMix {
  const keys = colourKeys(doc.base, BASES);
  const sum: Rgb = [0, 0, 0]; let frames = 0;
  run(() => baseSim(doc.base), 0, 3000, level, null, (f) => { for (let i = 0; i < N; i++) for (let c = 0; c < 3; c++) sum[c] += f[i * 3 + c]; frames++; });
  const average = sum.map((v) => v / (frames * N)) as Rgb;
  // Each colour setting gets a channel of its own (red, then green), so what each contributes can be read apart.
  if (!keys.length || keys.length > 3) return { average, shares: [] };
  const probe: Block = { kind: doc.base.kind, params: { ...doc.base.params } };
  keys.forEach((k, i) => { probe.params[k] = ['#ff0000', '#00ff00', '#0000ff'][i]; });
  const own: Rgb = [0, 0, 0]; frames = 0;
  run(() => baseSim(probe), 0, 3000, level, null, (f) => { for (let i = 0; i < N; i++) for (let c = 0; c < 3; c++) own[c] += f[i * 3 + c]; frames++; });
  return { average, shares: keys.map((key, i) => ({ key, share: own[i] / (frames * N) })) };
}

/** How each effect is set off for the measurement. Effects that are always running need nothing. */
function setOff(b: Block): ((s: BladeSim) => void) | null {
  switch (b.kind) {
    case 'blast': return (s) => s.trigger('blast', 0.5);
    case 'clash': return (s) => s.trigger('clash', 0.5);
    case 'stab': return (s) => s.trigger('stab', 0.5);
    case 'lockup': return (s) => s.setLockup('normal', 0.5);
    case 'drag': return (s) => s.setLockup('drag');
    case 'lightning': return (s) => s.setLockup('lb');
    case 'swing': return (s) => s.setSwing(Number(b.params.max) || 500);
    default: return null;
  }
}

/**
 * One effect over the blade pattern, at its strongest: on a level, untwisted blade, the LED and moment where the
 * effect shows the most of its own colour. Null for an effect with no colour of its own.
 */
export function effectOnBlade(doc: StyleDoc, index: number): EffectPeak | null {
  const fx = doc.effects[index];
  if (!fx) return null;
  const def = EFFECTS.find((d) => d.kind === fx.kind) ?? EFFECTS[0];
  const key = colourKeys(fx, EFFECTS)[0];
  if (!key) return null;
  const make = (colour: string) => () => prims.layers(baseSim(doc.base), def.sim({ ...fx.params, [key]: colour }));
  const capture = (colour: string) => { const out: Float32Array[] = []; run(make(colour), 300, 1800, level, setOff(fx), (f) => out.push(f.slice())); return out; };
  // The same run with the effect in white and in black: the difference is the effect's strength on each LED, whatever
  // the blade under it is doing (the random draws are the same, since the colour does not change what is drawn).
  const white = capture('#ffffff'); const black = capture('#000000'); const real = capture(String(fx.params[key] ?? def.defaults[key]));
  let best = -1; let at: [number, number] = [0, 0];
  for (let k = 0; k < white.length; k++) {
    for (let i = 0; i < N; i++) {
      const a = (white[k][i * 3] - black[k][i * 3] + white[k][i * 3 + 1] - black[k][i * 3 + 1] + white[k][i * 3 + 2] - black[k][i * 3 + 2]) / 3;
      if (a > best + 1e-6) { best = a; at = [k, i]; }
    }
  }
  const [k, i] = at;
  return { colour: [real[k][i * 3], real[k][i * 3 + 1], real[k][i * 3 + 2]], strength: Math.max(0, Math.min(1, best)) };
}
