// How fast a layer moves: found in its code, whoever wrote it, and changed there. Whatever runs, sweeps or drifts in a
// ProffieOS style has its speed in one known place, so "slower" and "faster as I raise the blade" change one number and
// leave the rest of the layer alone.

import { SENSORS } from './layerCard';
import { fixedNumber, parseStyle, printStyle, type Node } from './styleTree';

/** What a speed can follow. */
export type Follows = 'raise' | 'lower' | 'swing';

/** `ends`: the speed at either end of the sensor, as a share of the layer's own. A level blade, or a still one, keeps that. */
const FOLLOWS: Record<Follows, { sensor: string; ends: readonly [number, number]; words: string }> = {
  raise: { sensor: 'BladeAngle<>', ends: [0.25, 1.75], words: 'a quarter of that speed pointing straight down, that speed when level, and 1.75 times that speed pointing straight up' },
  lower: { sensor: 'BladeAngle<>', ends: [1.75, 0.25], words: '1.75 times that speed pointing straight down, that speed when level, and a quarter of that speed pointing straight up' },
  swing: { sensor: 'SwingSpeed<450>', ends: [1, 5], words: 'that speed while the blade is still, and up to five times that speed in a hard swing' },
};
export const FOLLOW_CHOICES = Object.keys(FOLLOWS) as Follows[];
export const followWords = (f: Follows): string => FOLLOWS[f].words;

/** Where each template keeps its speed. The first two take bare numbers, and have an X form that takes functions. */
const SPEED_AT: Record<string, number> = { Stripes: 1, HardStripes: 1, StripesX: 1, HardStripesX: 1, Saw: 0, Sin: 0, SlowNoise: 0 };
const speedAt = (n: Node): number | null => (Object.hasOwn(SPEED_AT, n.name) && n.args.length > SPEED_AT[n.name] ? SPEED_AT[n.name] : null);

const int = (v: number): Node => ({ name: 'Int', args: [{ name: String(v), args: [] }] });
/** A live setting's number is the owner's to turn on the saber, so it is not written over. */
const plainNumber = (n: Node): number | null => (n.name === 'IntArg' ? null : fixedNumber(n));

/** A speed times `k`: a number, or one that runs between two. Null for anything else. */
function times(speed: Node, k: number): Node | null {
  const v = plainNumber(speed);
  if (v !== null) return int(v === 0 ? 0 : Math.sign(v) * Math.max(1, Math.round(Math.abs(v * k))));
  if (speed.name !== 'Scale' || speed.args.length !== 3) return null;
  const a = times(speed.args[1], k); const b = times(speed.args[2], k);
  return a && b ? { name: 'Scale', args: [speed.args[0], a, b] } : null;
}

/** What a speed follows already. */
const sensorOf = (speed: Node): 'angle' | 'swing' | null => {
  if (speed.name !== 'Scale' || speed.args.length !== 3) return null;
  return SENSORS.angle.names.includes(speed.args[0].name) ? 'angle' : SENSORS.swing.names.includes(speed.args[0].name) ? 'swing' : null;
};

/** Halfway between two speeds. Two that cancel out, as in bands that run downhill, give the first. */
function between(a: Node, b: Node): Node {
  const x = plainNumber(a); const y = plainNumber(b);
  if (x !== null && y !== null) return Math.round((x + y) / 2) === 0 ? a : int(Math.round((x + y) / 2));
  if (a.name === 'Scale' && b.name === 'Scale' && a.args.length === 3 && b.args.length === 3 && printStyle(a.args[0]) === printStyle(b.args[0])) return { name: 'Scale', args: [a.args[0], between(a.args[1], b.args[1]), between(a.args[2], b.args[2])] };
  return a;
}
/** The speed without what it follows: that of a level blade, or a still one. */
const steady = (speed: Node): Node => { const by = sensorOf(speed); return by === 'swing' ? speed.args[1] : by === 'angle' ? between(speed.args[1], speed.args[2]) : speed; };

export interface SpeedChange {
  /** In percent of how fast it goes now. */
  percent?: number | null;
  /** 'none' takes away what it follows. Null leaves that as it is. */
  follows?: Follows | 'none' | null;
}

function changed(speed: Node, to: SpeedChange): Node | null {
  const own = times(to.follows ? steady(speed) : speed, (to.percent ?? 100) / 100);
  if (!own || !to.follows || to.follows === 'none') return own;
  const { sensor, ends } = FOLLOWS[to.follows]; const a = times(own, ends[0]); const b = times(own, ends[1]);
  return a && b ? { name: 'Scale', args: [parseStyle(sensor), a, b] } : null;
}

/** A layer with every speed in it changed alike, or null when nothing in it has a speed that can be. */
export function setSpeed(layer: Node, to: SpeedChange): Node | null {
  let done = 0;
  const walk = (n: Node): Node => {
    const at = speedAt(n);
    // A speed that wavers by itself (cracks.ts) has a speed of its own inside, which is not how fast the layer moves.
    const args = n.args.map((a, i) => (i === at ? a : walk(a)));
    const now = at === null ? null : changed(n.args[at], to);
    if (at === null || !now) return { ...n, args };
    done++; args[at] = now;
    if (n.name !== 'Stripes' && n.name !== 'HardStripes') return { ...n, args };
    args[0] = int(fixedNumber(args[0]) ?? 0);
    return { ...n, name: `${n.name}X`, args };
  };
  const out = walk(layer);
  return done ? out : null;
}

/** What the speed of anything in a layer follows. */
export function speedFollows(layer: Node): 'angle' | 'swing' | null {
  const at = speedAt(layer);
  const own = at === null ? null : sensorOf(layer.args[at]);
  if (own) return own;
  for (const a of layer.args) { const f = speedFollows(a); if (f) return f; }
  return null;
}
/** Whether anything in a layer has a speed that can be changed. */
export const hasSpeed = (layer: Node): boolean => setSpeed(layer, { percent: 100 }) !== null;
