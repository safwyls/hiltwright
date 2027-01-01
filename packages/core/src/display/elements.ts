// The parts visualizers are made of. Each draws itself in its own box for a moment `p` of its time, 0 at the start and
// 1 at the end, and has settings the editor shows. Nothing here knows the screen's size or its colours.
//
// An element in a looping visualizer must look the same at 0 and at 1, or the loop jumps: its speeds are therefore
// whole numbers of turns, passes or beats per loop. The few that run one way (a blade lighting, a bar filling up) say
// so with `oneWay`, and belong in a visualizer that plays once.

import { CRYSTALS, crystalSize, crystalSolids, drawCrystal } from './crystals';
import { GLYPH_H, GLYPH_W, gapAt, grown, letterHeight, spell, spelledWidth, type Alphabet, type Letter, type Weight } from './letters';
import { Pen, chance, clamp, easeOut, frac } from './pen';
import { unpackFrames } from './picture';

export type SettingValue = number | string | boolean;
export type Setting =
  | { kind: 'range'; id: string; name: string; min: number; max: number; step: number; def: number; unit?: string }
  | { kind: 'choice'; id: string; name: string; options: readonly { id: string; name: string }[]; def: string }
  | { kind: 'switch'; id: string; name: string; def: boolean }
  | { kind: 'text'; id: string; name: string; max: number; def: string }
  /** Frames from a file (picture.ts). Nothing in the editor changes them, and an element without them is damaged. */
  | { kind: 'frames'; id: string; name: string; def: '' };

/** An element's settings as its drawing reads them: always there, always in range. */
export interface Values { n(id: string): number; s(id: string): string; on(id: string): boolean }

export type ElementGroup = 'Signals' | 'Scenes' | 'Shapes' | 'Words and signs';
export const ELEMENT_GROUPS: readonly ElementGroup[] = ['Signals', 'Scenes', 'Shapes', 'Words and signs'];

export interface ElementKind {
  id: string;
  name: string;
  /** What the element looks like, in a line. */
  about: string;
  group: ElementGroup;
  /** Where it goes when it is added: left, top, width and height in percent of the screen. */
  box: readonly [number, number, number, number];
  settings: readonly Setting[];
  /** With these settings it runs from a start to an end, so it jumps when it loops. */
  oneWay?: (v: Values) => boolean;
  draw: (pen: Pen, v: Values, p: number) => void;
}

const TAU = Math.PI * 2;
const range = (id: string, name: string, min: number, max: number, def: number, unit?: string, step = 1): Setting => ({ kind: 'range', id, name, min, max, step, def, ...(unit ? { unit } : {}) });
const choice = (id: string, name: string, def: string, ...options: [string, string][]): Setting => ({ kind: 'choice', id, name, def, options: options.map(([i, n]) => ({ id: i, name: n })) });
const toggle = (id: string, name: string, def: boolean): Setting => ({ kind: 'switch', id, name, def });
const VARIATION = range('seed', 'Variation', 1, 40, 1);
/** Back and forth between 0 and 1. */
const pingPong = (x: number) => { const f = frac(x); return f < 0.5 ? f * 2 : 2 - f * 2; };
/** A smooth wander between -1 and 1 that comes back to where it began as p goes from 0 to 1. */
function wander(seed: number, i: number, p: number, rate: number): number {
  let sum = 0;
  for (let k = 0; k < 3; k++) sum += Math.sin(TAU * ((rate * (k + 1) - (k ? Math.floor(chance(seed, i, k, 1) * rate) : 0)) * p + chance(seed, i, k))) / (k + 1);
  return sum / 1.6;
}
/** Soft clouds across a box, -1 to 1, that climb and come back as p goes from 0 to 1: noise on a grid that repeats upward every `tall` cells. */
function cloud(seed: number, x: number, y: number, p: number, rate: number): number {
  let sum = 0;
  for (let k = 0; k < 3; k++) {
    const fine = 2 ** k, tall = 3 * fine, gx = x * fine, gy = y * fine + rate * tall * p;
    const x0 = Math.floor(gx), y0 = Math.floor(gy), fx = gx - x0, fy = gy - y0, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const at = (i: number, j: number) => chance(seed, k, x0 + i, (((y0 + j) % tall) + tall) % tall);
    const top = at(0, 0) + (at(1, 0) - at(0, 0)) * sx, low = at(0, 1) + (at(1, 1) - at(0, 1)) * sx;
    sum += (top + (low - top) * sy - 0.5) / fine;
  }
  return clamp(sum * 1.5, -1, 1);
}

const wave: ElementKind = {
  id: 'wave', name: 'Waveform', about: 'A line that ripples like a sound', group: 'Signals', box: [0, 0, 100, 100],
  settings: [
    choice('shape', 'Shape', 'sine', ['sine', 'Smooth'], ['saw', 'Saw'], ['square', 'Square'], ['pulse', 'Heartbeat']),
    range('cycles', 'Waves', 1, 12, 3), range('height', 'Height', 10, 100, 70, '%'), range('travel', 'Travel', -8, 8, 2, 'per loop'),
    range('rough', 'Roughness', 0, 100, 30, '%'), range('beats', 'Beats', 0, 8, 1, 'per loop'), range('thick', 'Thickness', 1, 4, 1), VARIATION,
  ],
  draw(pen, v, p) {
    const mid = (pen.h - 1) / 2, beats = v.n('beats'), rough = v.n('rough') / 100, seed = v.n('seed'), t = v.n('thick') * pen.unit;
    const swell = beats ? 0.45 + 0.55 * (0.5 - 0.5 * Math.cos(TAU * beats * p)) : 1;
    const amp = Math.max(0, mid - t / 2) * (v.n('height') / 100) * swell;
    const at = (x: number) => {
      const u = (v.n('cycles') * x) / pen.w - v.n('travel') * p;
      const f = frac(u);
      const base = v.s('shape') === 'saw' ? f * 2 - 1 : v.s('shape') === 'square' ? (f < 0.5 ? 1 : -1)
        : v.s('shape') === 'pulse' ? (f < 0.06 ? f / 0.06 * 0.25 : f < 0.12 ? 0.25 - (f - 0.06) / 0.06 * 0.25 : f < 0.17 ? -(f - 0.12) / 0.05 * 0.3 : f < 0.22 ? -0.3 + (f - 0.17) / 0.05 * 1.3 : f < 0.28 ? 1 - (f - 0.22) / 0.06 * 1.6 : f < 0.34 ? -0.6 + (f - 0.28) / 0.06 * 0.6 : 0)
        : Math.sin(TAU * u);
      let extra = 0;
      if (rough) for (let k = 0; k < 3; k++) extra += Math.sin(TAU * ((3.3 + k * 2.9) * v.n('cycles') * x / pen.w + (k + 2) * (k % 2 ? 1 : -1) * p + chance(seed, k))) / (k + 1.5);
      return mid - amp * clamp(base * (1 - rough * 0.45) + extra * rough * 0.55, -1, 1);
    };
    let y = at(0);
    for (let x = 1; x < pen.w; x++) { const next = at(x); pen.line(x - 1, y, x, next, 1, t); y = next; }
  },
};

const bars: ElementKind = {
  id: 'bars', name: 'Level bars', about: 'A row of bars that bounce like an equaliser', group: 'Signals', box: [0, 0, 100, 100],
  settings: [
    range('count', 'Bars', 3, 32, 16), range('gap', 'Gap', 0, 4, 1), choice('from', 'Grow from', 'bottom', ['bottom', 'The bottom'], ['middle', 'The middle'], ['top', 'The top']),
    range('height', 'Height', 10, 100, 90, '%'), range('moves', 'Bounce', 1, 8, 3, 'per loop'), toggle('dome', 'Taller in the middle', false), toggle('caps', 'Caps', false), VARIATION,
  ],
  draw(pen, v, p) {
    const n = v.n('count'), gap = v.n('gap') * pen.unit, step = (pen.w + gap) / n, w = Math.max(1, step - gap), from = v.s('from'), u = pen.unit;
    for (let i = 0; i < n; i++) {
      const dome = v.on('dome') ? 0.35 + 0.65 * Math.sin((Math.PI * (i + 0.5)) / n) : 1;
      const level = clamp(0.5 + 0.5 * wander(v.n('seed'), i, p, v.n('moves')), 0.06, 1) * dome;
      const h = Math.max(u, Math.round(pen.h * (v.n('height') / 100) * level)), x = i * step;
      const y = from === 'top' ? 0 : from === 'middle' ? (pen.h - h) / 2 : pen.h - h;
      if (v.on('caps') && from !== 'middle') {
        pen.fill(x, from === 'top' ? 0 : pen.h - Math.max(u, h - 3 * u), w, Math.max(u, h - 3 * u));
        pen.fill(x, from === 'top' ? h - u : y, w, u);
      } else pen.fill(x, y, w, h);
    }
  },
};

const progress: ElementKind = {
  id: 'progress', name: 'Progress bar', about: 'A bar that fills up, or empties', group: 'Signals', box: [10, 62, 80, 22],
  settings: [range('from', 'From', 0, 100, 0, '%'), range('to', 'To', 0, 100, 100, '%'), range('blocks', 'Blocks', 0, 24, 0), toggle('edge', 'Outline', true)],
  oneWay: (v) => v.n('from') !== v.n('to'),
  draw(pen, v, p) {
    const u = pen.unit, pad = v.on('edge') ? 2 * u : 0;
    if (v.on('edge')) pen.box(0, 0, pen.w, pen.h, u);
    const inner = pen.w - pad * 2, h = pen.h - pad * 2;
    const at = (v.n('from') + (v.n('to') - v.n('from')) * clamp(p * 1.1, 0, 1)) / 100;
    const n = v.n('blocks');
    if (!n) { pen.fill(pad, pad, inner * at, h); return; }
    const step = (inner + u) / n;
    for (let i = 0; i < n; i++) if ((i + 0.5) / n <= at) pen.fill(pad + i * step, pad, step - u, h);
  },
};

const battery: ElementKind = {
  id: 'battery', name: 'Battery', about: 'A battery sign at the level you set', group: 'Signals', box: [30, 20, 40, 60],
  settings: [range('level', 'Level', 0, 100, 20, '%'), range('cells', 'Cells', 1, 8, 4), range('blink', 'Blink', 0, 8, 2, 'per loop'), choice('what', 'What blinks', 'cells', ['cells', 'The level'], ['all', 'All of it'])],
  draw(pen, v, p) {
    const u = pen.unit, lit = !v.n('blink') || frac(v.n('blink') * p) < 0.5;
    if (!lit && v.s('what') === 'all') return;
    const nub = Math.max(u, Math.round(pen.w * 0.06)), w = pen.w - nub, t = Math.max(u, Math.round(pen.h * 0.07));
    pen.box(0, 0, w, pen.h, t);
    pen.fill(w, pen.h * 0.3, nub, pen.h * 0.4);
    if (!lit) return;
    const n = v.n('cells'), pad = t + u, step = (w - pad * 2 + u) / n, full = Math.ceil((v.n('level') / 100) * n);
    for (let i = 0; i < full; i++) pen.fill(pad + i * step, pad, step - u, pen.h - pad * 2);
  },
};

const stars: ElementKind = {
  id: 'stars', name: 'Starfield', about: 'Stars that fly outward from the middle', group: 'Scenes', box: [0, 0, 100, 100],
  settings: [range('count', 'Stars', 5, 120, 45), range('speed', 'Speed', 1, 6, 1, 'per loop'), range('streak', 'Streaks', 0, 100, 25, '%'), VARIATION],
  draw(pen, v, p) {
    const cx = (pen.w - 1) / 2, cy = (pen.h - 1) / 2, seed = v.n('seed');
    for (let i = 0; i < v.n('count'); i++) {
      const a = chance(seed, i, 1) * TAU, far = 0.15 + chance(seed, i, 2) * 0.85;
      // Away from the middle in a screen's own shape, so a wide screen fills to its ends.
      const dx = Math.cos(a) * (cx + 2), dy = Math.sin(a) * (cy + 2);
      const reach = far / Math.max(0.35, Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))));
      const z = frac(chance(seed, i, 3) + v.n('speed') * p), r = (q: number) => 0.1 + 0.15 * far + q ** 1.5 * reach * 1.2;
      // A star begins faint, so none pops into view.
      if (z < 0.06) continue;
      const tail = (v.n('streak') / 100) * 0.35 * z;
      const x = cx + dx * r(z), y = cy + dy * r(z), b = z < 0.3 ? 0.5 : 1;
      if (tail > 0.01) pen.line(cx + dx * r(Math.max(0, z - tail)), cy + dy * r(Math.max(0, z - tail)), x, y, b);
      else pen.dot(x, y, b);
      if (z > 0.8 || pen.unit > 1) pen.fill(x, y, pen.unit, pen.unit);
    }
  },
};

const horizon: ElementKind = {
  id: 'horizon', name: 'Horizon', about: 'A grid on the ground that rolls toward you', group: 'Scenes', box: [0, 0, 100, 100],
  settings: [range('speed', 'Speed', 0, 8, 2, 'per loop'), range('lines', 'Lines across', 3, 10, 5), range('rays', 'Lines ahead', 4, 24, 12), range('sky', 'Sky', 10, 80, 42, '%'), toggle('sun', 'Sun', true)],
  draw(pen, v, p) {
    const u = pen.unit, hy = Math.round(pen.h * (v.n('sky') / 100)), cx = (pen.w - 1) / 2, n = v.n('lines'), ground = pen.h - hy;
    if (v.on('sun')) {
      const r = Math.max(2, hy - u);
      for (let y = 0; y < hy; y++) { const d = hy - y; if (d < r * 0.6 && Math.floor(d / (1.5 * u)) % 2 === 0) continue; const half = Math.sqrt(Math.max(0, r * r - d * d)); pen.fill(cx - half, y, half * 2 + 1, 1); }
    }
    pen.fill(0, hy, pen.w, u);
    for (let i = 0; i < n; i++) { const d = (i + frac(v.n('speed') * p)) / n; pen.fill(0, hy + ground * d * d, pen.w, u); }
    const rays = v.n('rays'), spread = pen.w * 2.4;
    for (let i = 0; i <= rays; i++) { const k = i / rays - 0.5; pen.line(cx + k * pen.w * 0.5, hy, cx + k * spread, pen.h - 1, 1); }
  },
};

const rain: ElementKind = {
  id: 'rain', name: 'Falling code', about: 'Trails that fall down the screen', group: 'Scenes', box: [0, 0, 100, 100],
  settings: [range('count', 'Trails', 4, 64, 26), range('speed', 'Speed', 1, 5, 1, 'per loop'), range('tail', 'Tail', 10, 100, 60, '%'), toggle('blocks', 'Broken up', true), VARIATION],
  draw(pen, v, p) {
    const n = v.n('count'), seed = v.n('seed'), u = pen.unit, tail = Math.max(2, pen.h * (v.n('tail') / 100));
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.2 + chance(seed, i, 1) * 0.6) * pen.w) / n;
      const head = frac(chance(seed, i, 2) + (v.n('speed') + (chance(seed, i, 3) < 0.4 ? 1 : 0)) * p) * (pen.h + tail);
      for (let d = 0; d < tail; d++) {
        const y = Math.floor(head - d);
        if (y < 0 || y >= pen.h || (v.on('blocks') && d > u && chance(seed, i, y, 4) < 0.35)) continue;
        pen.fill(x, y, u, 1, d <= u ? 1 : 0.9 * (1 - d / tail));
      }
    }
  },
};

const flames: ElementKind = {
  id: 'flames', name: 'Flames', about: 'Fire that climbs from the bottom', group: 'Scenes', box: [0, 0, 100, 100],
  settings: [range('height', 'Height', 10, 100, 65, '%'), range('speed', 'Speed', 1, 6, 3, 'per loop'), range('size', 'Size', 1, 10, 5), VARIATION],
  draw(pen, v, p) {
    const scale = pen.h * (0.12 + v.n('size') * 0.06), top = v.n('height') / 100;
    // Cells taller than they are wide, so the fire has tongues.
    pen.each((x, y) => {
      const up = 1 - y / Math.max(1, pen.h - 1);
      return clamp((top * 0.8 - up) * 2.4 + cloud(v.n('seed'), x / scale, y / scale / 1.9, p, v.n('speed')) * (0.5 + up * 1.3), 0, 1);
    });
  },
};

const mist: ElementKind = {
  id: 'mist', name: 'Mist', about: 'Soft clouds of light that drift', group: 'Scenes', box: [0, 0, 100, 100],
  settings: [range('light', 'Light', 5, 100, 40, '%'), range('speed', 'Speed', 1, 6, 1, 'per loop'), range('size', 'Size', 1, 10, 6), VARIATION],
  draw(pen, v, p) {
    const scale = pen.h * (0.3 + v.n('size') * 0.12), light = (v.n('light') / 100) * 1.3 - 0.35;
    pen.each((x, y) => clamp(light + 0.8 * cloud(v.n('seed'), x / scale, y / scale, p, v.n('speed')), 0, 1));
  },
};

/** A point of a bolt: how far along it runs, and how far across. */
type Spot = readonly [number, number];
interface Fork { at: Spot[]; /** How far along the bolt it leaves, 0 to 1. */ from: number; /** 1 for a fork, 2 for a fork of a fork. */ level: number }
/** A kinked line between two points: one kink off its middle, then a smaller one in each half, down to short pieces. Heights drawn one by one look like noise instead. */
function kinked(a: Spot, b: Spot, push: number, least: number, seed: number, ...at: number[]): Spot[] {
  let spots = [a, b];
  for (let level = 0; level < 7; level++, push *= 0.58) {
    const next = [spots[0]];
    for (let i = 1; i < spots.length; i++) {
      const [x0, y0] = spots[i - 1], [x1, y1] = spots[i], len = Math.hypot(x1 - x0, y1 - y0);
      if (len > least * 2) {
        const f = 0.3 + 0.4 * chance(seed, ...at, level, i, 1), r = chance(seed, ...at, level, i, 2) * 2 - 1;
        const side = ((r < 0 ? -0.3 : 0.3) + 0.7 * r) * Math.min(push, len * 0.4) / len;
        next.push([x0 + (x1 - x0) * f - (y1 - y0) * side, y0 + (y1 - y0) * f + (x1 - x0) * side]);
      }
      next.push(spots[i]);
    }
    if (next.length === spots.length) break;
    spots = next;
  }
  return spots;
}
/** The forks of a bolt, and theirs: to one side and then the other, always onward, about `gap` apart and up to `reach` long. */
function forksOf(bolt: Spot[], reach: number, gap: number, bend: number, least: number, seed: number, ...at: number[]): Fork[] {
  const all: Fork[] = [];
  const grow = (on: Spot[], from: number, level: number, reach: number, gap: number, tag: number) => {
    let last = on[0], side = chance(seed, ...at, tag, 64) < 0.5 ? 1 : -1;
    for (let k = 1; k < on.length - 1; k++) {
      const [a, b] = on[k];
      if (Math.hypot(a - last[0], b - last[1]) < gap * (0.6 + 0.8 * chance(seed, ...at, tag, k, 60))) continue;
      last = on[k]; side = -side;
      const before = on[Math.max(0, k - 2)], long = reach * (0.35 + 0.65 * chance(seed, ...at, tag, k, 62));
      const turn = Math.atan2(b - before[1], a - before[0]) * 0.5 + side * (0.4 + 0.5 * chance(seed, ...at, tag, k, 63));
      const fork: Fork = { at: kinked([a, b], [a + Math.cos(turn) * long, b + Math.sin(turn) * long], long * bend, least, seed, ...at, tag, k), from: from + (level === 1 ? 1 : 0.3) * k / on.length, level };
      all.push(fork);
      if (level === 1 && long > gap) grow(fork.at, fork.from, 2, long * 0.5, gap * 0.8, tag * 31 + k + 1);
    }
  };
  grow(bolt, 0, 1, reach, gap, 7);
  return all;
}

const bolts: ElementKind = {
  id: 'bolts', name: 'Lightning', about: 'Forked bolts that strike, or an arc that hangs on', group: 'Scenes', box: [0, 0, 100, 100],
  settings: [
    choice('does', 'The lightning', 'strike', ['strike', 'Strikes'], ['hold', 'Hangs on']), range('count', 'Bolts', 1, 5, 2), range('changes', 'Jumps', 2, 24, 5, 'per loop'), range('jag', 'Jaggedness', 10, 100, 60, '%'),
    choice('way', 'Runs', 'across', ['across', 'Left to right'], ['down', 'Top to bottom']), toggle('forks', 'Forks', true), VARIATION,
  ],
  draw(pen, v, p) {
    const across = v.s('way') === 'across', len = across ? pen.w : pen.h, wide = across ? pen.h : pen.w, far = wide - 1;
    const u = pen.unit, seed = v.n('seed'), n = v.n('changes'), count = v.n('count'), jag = v.n('jag') / 100, bend = 0.35 * (0.3 + jag);
    /** A bolt that would leave the box turns back at its edge. */
    const inside = ([a, b]: Spot): Spot => [a, clamp(b > far ? 2 * far - b : Math.abs(b), 0, Math.max(0, far))];
    /** Draw a line as far as `upTo`, 0 to 1, without the pieces `keep` turns down. */
    const trace = (spots: Spot[], t: number, upTo = 1, keep?: (k: number) => boolean) => {
      const stop = upTo * (spots.length - 1);
      for (let k = 0; k < spots.length - 1 && k < stop; k++) {
        if (keep && !keep(k)) continue;
        const q = Math.min(1, stop - k), [a0, b0] = spots[k], a1 = a0 + (spots[k + 1][0] - a0) * q, b1 = b0 + (spots[k + 1][1] - b0) * q;
        if (across) pen.line(a0, b0, a1, b1, 1, t); else pen.line(b0, a0, b1, a1, 1, t);
      }
    };
    const strike = (i: number) => {
      // Bolts take turns, and each jump is a new bolt. The quarter puts a frame on the flash even with a jump a frame.
      const at = n * p + 0.25 + (i && i + 0.4 * chance(seed, i, 8)) / count, step = Math.floor(at + 1e-9) % n, q = frac(at);
      const home = across ? wide / 2 : (wide * (i + 0.15 + 0.7 * chance(seed, i, step, 9))) / count, drift = Math.min(wide, len * 0.8);
      const end = (k: number) => clamp(home + (chance(seed, i, step, k) - 0.5) * drift, wide * 0.08, wide * 0.92);
      const bolt = kinked([0, end(50)], [len - 1, end(51)], Math.min(wide * 0.8, len * 0.5) * jag, 4 * u, seed, i, step).map(inside);
      const forks = v.on('forks') ? forksOf(bolt, Math.min(wide * 1.2, len * 0.6), (across ? 15 : 8) * u, bend, 3 * u, seed, i, step) : [];
      if (q < 0.25) { // It reaches out,
        const head = 0.3 + 2.4 * q;
        trace(bolt, u, head); for (const f of forks) trace(f.at, u, clamp((head - f.from) * 3, 0, 1));
      } else if (q < 0.5) { trace(bolt, 2 * u); for (const f of forks) trace(f.at, u); } // flashes thick,
      else if (q < 0.75) { trace(bolt, u); for (const f of forks) if (f.level === 1) trace(f.at, u, 0.6); } // thins,
      else trace(bolt, u, 1, (k) => chance(seed, i, step, k, 70) > (q - 0.55) * 2); // and breaks up.
    };
    const hold = (i: number) => {
      // Its bends slide from one place to the next, and the kinks between them jump four times on the way.
      const at = n * p + i / count, step = Math.floor(at + 1e-9) % n, q = frac(at), jump = Math.floor(q * 4 + 1e-9), bends = Math.max(2, Math.round(len / (32 * u))), home = (wide * (i + 0.5)) / count, sway = Math.min(wide, len) * jag;
      // Side by side across, the ends are drawn together.
      const place = (s: number, k: number) => (k === 0 || k === bends ? (across ? far * 0.3 + home * 0.4 : home) : clamp(home + (chance(seed, i, s, k, 1) - 0.5) * 1.3 * sway, 0, Math.max(0, far)));
      const spots = Array.from({ length: bends + 1 }, (_, k): Spot => [((len - 1) * (k + (k && k < bends ? (chance(seed, i, k, 2) - 0.5) * 0.6 : 0))) / bends, place(step, k) * (1 - q) + place((step + 1) % n, k) * q]);
      const bolt = [spots[0]];
      for (let k = 1; k <= bends; k++) bolt.push(...kinked(spots[k - 1], spots[k], 0.3 * sway, 4 * u, seed, i, step, jump, k).slice(1).map(inside));
      trace(bolt, (step + jump) % count === i ? 2 * u : u);
      if (v.on('forks')) for (const f of forksOf(bolt, Math.min(wide * 0.9, len * 0.5), (across ? 24 : 12) * u, bend, 3 * u, seed, i, step, jump)) if (f.level === 1) trace(f.at, u);
    };
    for (let i = 0; i < count; i++) if (v.s('does') === 'hold') hold(i); else strike(i);
  },
};

const rings: ElementKind = {
  id: 'rings', name: 'Rings', about: 'Circles that spread from the middle', group: 'Shapes', box: [0, 0, 100, 100],
  settings: [range('count', 'Rings', 1, 6, 3), range('speed', 'Speed', 1, 6, 1, 'per loop'), choice('way', 'Move', 'out', ['out', 'Outward'], ['in', 'Inward']), range('thick', 'Thickness', 1, 8, 2), toggle('fade', 'Fade at the edge', true)],
  draw(pen, v, p) {
    const cx = (pen.w - 1) / 2, cy = (pen.h - 1) / 2, far = Math.hypot(cx, cy), n = v.n('count');
    for (let i = 0; i < n; i++) {
      const q = frac(i / n + v.n('speed') * p), at = v.s('way') === 'out' ? q : 1 - q;
      pen.ring(cx, cy, at * far, v.n('thick') * pen.unit, v.on('fade') ? 1 - at * 0.85 : 1);
    }
  },
};

const spinner: ElementKind = {
  id: 'spinner', name: 'Reactor', about: 'A broken ring that turns around a core', group: 'Shapes', box: [37, 0, 26, 100],
  settings: [range('segments', 'Pieces', 2, 16, 8), range('speed', 'Speed', -12, 12, 4, 'pieces per loop'), range('fill', 'Piece length', 10, 90, 60, '%'), range('thick', 'Thickness', 1, 8, 3), toggle('core', 'Core', true), range('pulse', 'Core beats', 0, 8, 2, 'per loop')],
  draw(pen, v, p) {
    const cx = (pen.w - 1) / 2, cy = (pen.h - 1) / 2, r = Math.min(cx, cy), t = Math.min(r, v.n('thick') * pen.unit), n = v.n('segments');
    pen.each((x, y) => {
      const d = Math.hypot(x - cx, y - cy);
      if (d > r + 0.3 || d < r - t) return 0;
      return frac((Math.atan2(y - cy, x - cx) / TAU) * n - v.n('speed') * p) < v.n('fill') / 100 ? 1 : 0;
    });
    const room = r - t - 2 * pen.unit;
    if (v.on('core') && room > 0) pen.disc(cx, cy, room * (0.62 + 0.38 * (v.n('pulse') ? 0.5 - 0.5 * Math.cos(TAU * v.n('pulse') * p) : 1)));
  },
};

const scanner: ElementKind = {
  id: 'scanner', name: 'Scanner', about: 'A bar of light that sweeps back and forth', group: 'Shapes', box: [0, 0, 100, 100],
  settings: [range('passes', 'Sweeps', 1, 6, 1, 'per loop'), range('phase', 'Phase', 0, 355, 0, '°', 5), choice('way', 'Moves', 'across', ['across', 'Side to side'], ['down', 'Up and down']), range('thick', 'Thickness', 1, 10, 3), range('tail', 'Tail', 0, 100, 45, '%')],
  draw(pen, v, p) {
    const across = v.s('way') === 'across', len = across ? pen.w : pen.h, t = v.n('thick') * pen.unit, room = Math.max(0, len - t), passes = v.n('passes');
    // A whole turn is there and back, so at 180° it starts from the far end.
    const at = (q: number) => pingPong(frac(passes * q) + v.n('phase') / 360) * room;
    const bar = (a: number, b: number) => (across ? pen.fill(a, 0, t, pen.h, b) : pen.fill(0, a, pen.w, t, b));
    const reach = (v.n('tail') / 100) * 0.5, n = Math.ceil(reach * 2 * room);
    for (let k = n; k > 0; k--) bar(at(p - (reach * k) / n / passes), 0.85 * (1 - k / n));
    bar(at(p), 1);
  },
};

const radar: ElementKind = {
  id: 'radar', name: 'Radar', about: 'A sweep that lights up what it passes', group: 'Shapes', box: [0, 0, 25, 100],
  settings: [range('turns', 'Turns', 1, 4, 1, 'per loop'), range('blips', 'Contacts', 0, 12, 4), range('tail', 'Tail', 5, 100, 30, '%'), range('circles', 'Circles', 1, 4, 2), VARIATION],
  draw(pen, v, p) {
    const cx = (pen.w - 1) / 2, cy = (pen.h - 1) / 2, r = Math.min(cx, cy), turn = frac(v.n('turns') * p), tail = v.n('tail') / 100;
    const since = (a: number) => frac(turn - a / TAU);
    pen.each((x, y) => { const d = Math.hypot(x - cx, y - cy); return d <= r ? Math.max(0, 0.75 * (1 - since(Math.atan2(y - cy, x - cx)) / tail)) : 0; });
    pen.line(cx, cy, cx + Math.cos(turn * TAU) * r, cy + Math.sin(turn * TAU) * r);
    for (let i = 1; i <= v.n('circles'); i++) pen.ring(cx, cy, (r * i) / v.n('circles'), pen.unit, i === v.n('circles') ? 1 : 0.5);
    for (let i = 0; i < v.n('blips'); i++) {
      const a = chance(v.n('seed'), i, 1) * TAU, d = (0.25 + 0.6 * chance(v.n('seed'), i, 2)) * r, ago = since(a);
      if (ago < 0.7) pen.fill(cx + Math.cos(a) * d - pen.unit / 2, cy + Math.sin(a) * d - pen.unit / 2, 2 * pen.unit, 2 * pen.unit, 1 - ago);
    }
  },
};

const reticle: ElementKind = {
  id: 'reticle', name: 'Target', about: 'Corners that close in and lock', group: 'Shapes', box: [0, 0, 100, 100],
  settings: [range('size', 'Locked size', 10, 90, 45, '%'), toggle('cross', 'Cross', true), range('thick', 'Thickness', 1, 4, 2), range('blink', 'Blinks when locked', 0, 6, 2)],
  oneWay: () => true,
  draw(pen, v, p) {
    const cx = pen.w / 2, cy = pen.h / 2, t = v.n('thick') * pen.unit, close = easeOut(p / 0.6);
    if (p > 0.6 && v.n('blink') && frac(((p - 0.6) / 0.4) * v.n('blink')) >= 0.6) return;
    const end = (Math.min(pen.w, pen.h) / 2) * (v.n('size') / 100), hx = pen.w / 2 + (end * 1.3 - pen.w / 2) * close, hy = pen.h / 2 + (end - pen.h / 2) * close, leg = Math.max(2 * t, end * 0.6);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      const x = cx + sx * hx, y = cy + sy * hy;
      pen.fill(sx < 0 ? x : x - leg, sy < 0 ? y : y - t, leg, t); pen.fill(sx < 0 ? x : x - t, sy < 0 ? y : y - leg, t, leg);
    }
    if (v.on('cross')) { const u = pen.unit, arm = Math.max(u, end * 0.45); pen.fill(cx - arm, cy - u / 2, arm * 2, u); pen.fill(cx - u / 2, cy - arm, u, arm * 2); }
  },
};

const blade: ElementKind = {
  id: 'blade', name: 'Saber', about: 'A little saber that lights, burns or goes out', group: 'Shapes', box: [3, 25, 94, 50],
  settings: [
    choice('does', 'The blade', 'light', ['light', 'Lights'], ['burn', 'Burns'], ['out', 'Goes out']), choice('hilt', 'Hilt', 'left', ['left', 'On the left'], ['right', 'On the right'], ['none', 'Not shown']),
    range('thick', 'Blade width', 10, 100, 45, '%'), toggle('glow', 'Glow', true), VARIATION,
  ],
  oneWay: (v) => v.s('does') !== 'burn',
  draw(pen, v, p) {
    const u = pen.unit, flip = v.s('hilt') === 'right', hilt = v.s('hilt') === 'none' ? 0 : Math.round(pen.w * 0.2), cy = (pen.h - 1) / 2;
    const fill = (x: number, y: number, w: number, h: number, b = 1) => pen.fill(flip ? pen.w - x - w : x, y, w, h, b);
    if (hilt) {
      const hh = Math.max(3 * u, Math.round(pen.h * 0.42)), y = Math.round(cy - hh / 2 + 0.5);
      fill(0, y, hilt, hh);
      for (let x = 2 * u; x < hilt * 0.6; x += 3 * u) cut(pen, flip ? pen.w - x - u : x, y + u, u, hh - 2 * u);
      cut(pen, flip ? pen.w - Math.round(hilt * 0.78) - u : Math.round(hilt * 0.78), y, u, hh);
    }
    const room = pen.w - hilt, lit = v.s('does') === 'burn' ? 1 : v.s('does') === 'light' ? easeOut(p * 1.25) : 1 - clamp(p * 1.25, 0, 1) ** 1.6;
    const len = room * lit, half = Math.max(u, (pen.h * (v.n('thick') / 100)) / 2);
    if (len < 1) return;
    const step = Math.floor(p * 16 + 1e-9) % 16;
    for (let x = 0; x < len; x++) {
      const tip = Math.min(1, (len - x) / (half * 1.2)), core = half * Math.sqrt(tip);
      const shake = (chance(v.n('seed'), x >> 1, step) - 0.5) * u * 1.6;
      for (let y = 0; y < pen.h; y++) {
        const d = Math.abs(y - cy), b = d <= core + (v.on('glow') ? 0 : shake * 0.5) ? 1 : v.on('glow') ? Math.max(0, 0.7 - (d - core - shake) / (half * 1.4)) : 0;
        if (b > 0) pen.dot(flip ? pen.w - 1 - hilt - x : hilt + x, y, b);
      }
    }
  },
};
/** Dark lines in what an element has drawn itself. */
function cut(pen: Pen, x: number, y: number, w: number, h: number): void {
  for (let yy = Math.max(0, Math.round(y)); yy < Math.min(pen.h, Math.round(y + h)); yy++) for (let xx = Math.max(0, Math.round(x)); xx < Math.min(pen.w, Math.round(x + w)); xx++) pen.px[yy * pen.w + xx] = 0;
}

const crystal: ElementKind = {
  id: 'crystal', name: 'Kyber crystal', about: 'A crystal with a point at each end, in several shapes', group: 'Shapes', box: [10, 3, 80, 94],
  settings: [
    choice('cut', 'Crystal', CRYSTALS[0].id, ...CRYSTALS.map(({ id, name }): [string, string] => [id, name])),
    toggle('solid', 'Filled', true), range('thick', 'Outline', 1, 3, 1), choice('move', 'Movement', 'turn', ['still', 'Still'], ['turn', 'Turns'], ['back', 'Turns the other way']), range('turns', 'Turns', 1, 6, 1, 'per loop'),
    range('facing', 'Facing', 0, 355, 20, '°', 5), range('tilt', 'Tilt', -90, 90, 0, '°', 5), range('long', 'Length', 20, 100, 100, '%'), range('across', 'Thickness', 20, 100, 100, '%'),
  ],
  draw(pen, v, p) {
    const id = v.s('cut'), solid = v.on('solid'), t = solid ? pen.unit : v.n('thick') * pen.unit, tilt = (TAU * v.n('tilt')) / 360, turned = frac(v.n('turns') * p);
    // Length and thickness are each a share of the crystal at its largest, so that neither one changes the other.
    const most = crystalSize(id, tilt, pen.w - t, pen.h - t), solids = crystalSolids(id, (most.long * v.n('long')) / 100, (most.thick * v.n('across')) / 100);
    drawCrystal(pen, solids, tilt, TAU * (v.n('facing') / 360 + (v.s('move') === 'still' ? 0 : v.s('move') === 'back' ? -turned : turned)), solid, t);
  },
};

const shape: ElementKind = {
  id: 'shape', name: 'Shape', about: 'A plain box, circle, diamond or triangle', group: 'Shapes', box: [37, 0, 26, 100],
  settings: [
    choice('form', 'Form', 'disc', ['rect', 'Box'], ['disc', 'Circle'], ['diamond', 'Diamond'], ['triangle', 'Triangle'], ['right', 'Right-angle triangle']),
    range('turn', 'Rotate', 0, 355, 0, '°', 5), toggle('flipx', 'Flip side to side', false), toggle('flipy', 'Flip top to bottom', false), toggle('solid', 'Filled', true), range('thick', 'Outline', 1, 8, 2),
    range('light', 'Light', 10, 100, 100, '%'), range('pulse', 'Beats', 0, 8, 1, 'per loop'), range('amount', 'How far it beats', 0, 100, 35, '%'),
  ],
  draw(pen, v, p) {
    const cx = (pen.w - 1) / 2, cy = (pen.h - 1) / 2, form = v.s('form'), beat = v.n('pulse') ? 0.5 - 0.5 * Math.cos(TAU * v.n('pulse') * p) : 1;
    // A box and a right-angle triangle are as wide as the element, and the others keep their proportions.
    const wide = form === 'rect' || form === 'right' ? cx : Math.min(cx, form === 'triangle' ? cy * 1.15 : cy);
    // Rounded, so that a quarter turn is an exact one.
    const a = (TAU * v.n('turn')) / 360, cos = Math.round(Math.cos(a) * 1e12) / 1e12, sin = Math.round(Math.sin(a) * 1e12) / 1e12;
    const size = (1 - (v.n('amount') / 100) * (1 - beat)) * turnedFit(form, wide, cy, cos, sin, cx), hx = wide * size, hy = cy * size, t = v.n('thick') * pen.unit;
    // How far a point is inside the upright shape's edge, in pixels. Both count from the middle.
    const inside = (x: number, y: number) => {
      const dx = Math.abs(x), dy = Math.abs(y);
      if (form === 'rect') return Math.min(hx - dx, hy - dy);
      if (form === 'disc') return Math.min(hx, hy) - Math.hypot(dx, dy);
      if (form === 'diamond') return (hx - dx - dy * (hx / Math.max(1, hy))) * 0.7;
      // The right angle is at the bottom left.
      if (form === 'right') return Math.min(x + hx, hy - y, (y * hx - x * hy) / Math.max(1, Math.hypot(hx, hy)));
      return Math.min((hx * ((y + hy) / Math.max(1, 2 * hy)) - dx) * 0.87, hy - y);
    };
    // Each pixel is taken back to where it was before the shape was turned and then flipped.
    const fx = v.on('flipx') ? -1 : 1, fy = v.on('flipy') ? -1 : 1;
    pen.each((px, py) => { const x = (px - cx) * fx, y = (py - cy) * fy, d = inside(x * cos + y * sin, y * cos - x * sin); return d >= -0.5 && (v.on('solid') || d < t - 0.5) ? v.n('light') / 100 : 0; });
  },
};
/** How much smaller a shape has to be for its corners to stay in the element's box when it is turned about the middle. It is never made larger. */
function turnedFit(form: string, hx: number, hy: number, cos: number, sin: number, cx: number): number {
  if (form === 'disc' || !sin) return 1;
  const corners = form === 'diamond' ? [[hx, 0], [0, hy]] : form === 'triangle' ? [[0, -hy], [hx, hy], [-hx, hy]] : form === 'right' ? [[-hx, -hy], [-hx, hy], [hx, hy]] : [[hx, hy], [-hx, hy]];
  const far = (at: (x: number, y: number) => number) => Math.max(1e-9, ...corners.map(([x, y]) => Math.abs(at(x, y))));
  return Math.min(1, cx / far((x, y) => x * cos - y * sin), hy / far((x, y) => x * sin + y * cos));
}

const frame: ElementKind = {
  id: 'frame', name: 'Frame', about: 'An edge around the box', group: 'Shapes', box: [0, 0, 100, 100],
  settings: [choice('style', 'Style', 'corners', ['box', 'Box'], ['corners', 'Corners'], ['brackets', 'Brackets'], ['rails', 'Top and bottom'], ['ticks', 'Ruler']), range('thick', 'Thickness', 1, 4, 1)],
  draw(pen, v) {
    const t = v.n('thick') * pen.unit, { w, h } = pen, leg = Math.max(3 * t, Math.round(Math.min(w, h) * 0.22)), style = v.s('style');
    if (style === 'box') pen.box(0, 0, w, h, t);
    else if (style === 'rails') { pen.fill(0, 0, w, t); pen.fill(0, h - t, w, t); }
    else if (style === 'ticks') { const gap = 4 * pen.unit; for (let i = 0, x = 0; x < w; i++, x += gap) { const l = (i % 4 === 0 ? 4 : 2) * pen.unit; pen.fill(x, 0, t, l); pen.fill(x, h - l, t, l); } }
    else {
      for (const x of [0, w - leg]) for (const y of [0, h - t]) pen.fill(x, y, leg, t);
      const side = style === 'brackets' ? h : leg;
      for (const x of [0, w - t]) for (const y of style === 'brackets' ? [0] : [0, h - side]) pen.fill(x, y, t, side);
    }
  },
};

const flash: ElementKind = {
  id: 'flash', name: 'Flash', about: 'The whole box lights up and fades', group: 'Shapes', box: [0, 0, 100, 100],
  settings: [range('times', 'Flashes', 1, 12, 1, 'per loop'), range('light', 'Light', 10, 100, 100, '%'), range('hold', 'Lit for', 5, 95, 45, '%'), toggle('fade', 'Fade out', true)],
  draw(pen, v, p) {
    const q = frac(v.n('times') * p) / (v.n('hold') / 100);
    if (q >= 1) return;
    pen.px.fill((v.n('light') / 100) * (v.on('fade') ? 1 - q : 1));
  },
};

const SIZE = choice('size', 'Size', 'fit', ['fit', 'As big as fits'], ['1', 'Small'], ['1.5', 'Medium'], ['2', 'Large'], ['3', 'Extra large'], ['4', 'Huge']);
const WEIGHT = choice('weight', 'Weight', 'regular', ['light', 'Light'], ['regular', 'Regular'], ['bold', 'Bold']);
/** The scale for a size, of letters as tall as `l`. `wide` says how wide they come out, unless that does not matter. */
function letterScale(pen: Pen, size: string, l: Letter, weight: Weight, wide?: (scale: number) => number): number {
  if (size !== 'fit') return Number(size) * pen.unit;
  const fits = (scale: number) => letterHeight(l, scale, weight) <= pen.h && (!wide || wide(scale) <= pen.w);
  for (let scale = Math.ceil(pen.h / l.rows.length); scale >= 2; scale--) if (fits(scale)) return scale;
  return fits(1.5) ? 1.5 : 1;
}
const ALIGN = choice('align', 'Side', 'centre', ['left', 'Left'], ['centre', 'Centre'], ['right', 'Right']);
const text: ElementKind = {
  id: 'text', name: 'Text', about: 'Words in plain letters, Aurebesh, Tengwar and more', group: 'Words and signs', box: [0, 25, 100, 50],
  settings: [
    { kind: 'text', id: 'text', name: 'Words', max: 40, def: 'READY' },
    choice('letters', 'Letters', 'latin', ['latin', 'Plain'], ['aurebesh', 'Aurebesh'], ['pairs', 'Aurebesh, SH and TH as one'], ['pixel', 'Aurebesh Pixel'], ['foil', 'S-Foil'], ['rim', 'Outer Rim'],
      ['umbaran', 'Umbaran'], ['boonta', 'Boonta, ten signs only'], ['yautja', 'Yautja'], ['tengwar', 'Tengwar']), SIZE, WEIGHT, ALIGN,
    choice('move', 'Movement', 'still', ['still', 'Still'], ['left', 'Runs left'], ['right', 'Runs right'], ['blink', 'Blinks'], ['type', 'Types itself']), range('times', 'How often', 1, 8, 1, 'per loop'),
  ],
  oneWay: (v) => v.s('move') === 'type',
  draw(pen, v, p) {
    const words = spell(v.s('text'), v.s('letters') as Alphabet), move = v.s('move'), runs = move === 'left' || move === 'right', times = v.n('times');
    if (!words.length || (move === 'blink' && frac(times * p) >= 0.5)) return;
    const weight = v.s('weight') as Weight, scale = letterScale(pen, v.s('size'), words[0], weight, runs ? undefined : (s) => spelledWidth(words, s, weight));
    const w = spelledWidth(words, scale, weight), h = letterHeight(words[0], scale, weight), y = Math.round((pen.h - h) / 2);
    const still = v.s('align') === 'left' ? 0 : v.s('align') === 'right' ? pen.w - w : Math.round((pen.w - w) / 2);
    const gone = frac(times * p) * (pen.w + w);
    const shown = move === 'type' ? words.slice(0, Math.ceil(clamp(p * 1.4, 0, 1) * words.length)) : words;
    pen.text(shown, Math.round(move === 'left' ? pen.w - gone : move === 'right' ? gone - w : still), y, scale, weight);
    if (move === 'type' && shown.length < words.length) pen.fill(still + spelledWidth(shown, scale, weight) + gapAt(scale), y, Math.round(scale * 3), h);
  },
};

const signs: ElementKind = {
  id: 'signs', name: 'Strange signs', about: 'Letters of no known language that keep changing', group: 'Words and signs', box: [0, 15, 100, 70],
  settings: [range('count', 'Signs', 1, 21, 10), range('changes', 'Changes', 0, 12, 4, 'per loop'), SIZE, VARIATION],
  draw(pen, v, p) {
    const n = v.n('count'), changes = v.n('changes'), seed = v.n('seed');
    const scale = letterScale(pen, v.s('size'), { w: GLYPH_W, rows: sign(seed, 0, 0) }, 'regular', (s) => n * grown(GLYPH_W, s) + (n - 1) * gapAt(s));
    const w = grown(GLYPH_W, scale), step = n > 1 ? (pen.w - w) / (n - 1) : 0, y = Math.round((pen.h - grown(GLYPH_H, scale)) / 2);
    for (let i = 0; i < n; i++) {
      const turn = changes ? Math.floor(changes * p + chance(seed, i, 8) + 1e-9) % changes : 0;
      pen.letter({ w: GLYPH_W, rows: sign(seed, i, turn) }, Math.round(n > 1 ? i * step : (pen.w - w) / 2), y, scale);
    }
  },
};
/** A made-up letter: a few strokes on a 5 x 7 grid. */
function sign(seed: number, i: number, turn: number): number[] {
  const rows = [0, 0, 0, 0, 0, 0, 0];
  const r = (k: number) => chance(seed, i, turn, k);
  const across = (y: number, a: number, b: number) => { for (let x = a; x <= b; x++) rows[y] |= 16 >> x; };
  const down = (x: number, a: number, b: number) => { for (let y = a; y <= b; y++) rows[y] |= 16 >> x; };
  down(r(1) < 0.5 ? 0 : 4, r(2) < 0.35 ? 3 : 0, r(3) < 0.35 ? 3 : 6);
  across([0, 3, 6][Math.floor(r(4) * 3)], 0, r(5) < 0.5 ? 2 : 4);
  across([0, 3, 6][Math.floor(r(6) * 3)], r(7) < 0.5 ? 2 : 0, 4);
  if (r(8) < 0.6) down([0, 2, 4][Math.floor(r(9) * 3)], r(10) < 0.5 ? 0 : 3, r(11) < 0.5 ? 3 : 6);
  if (r(12) < 0.4) for (let k = 0; k < 4; k++) rows[k + 2] |= 16 >> (r(13) < 0.5 ? k : 4 - k);
  return rows;
}

/** Finished frames from a file. An import makes one; the editor's library has none to offer, as it is nothing without its file. */
const picture: ElementKind = {
  id: 'picture', name: 'Picture', about: 'Finished frames from a BMP or PBM file', group: 'Scenes', box: [0, 0, 100, 100],
  settings: [{ kind: 'frames', id: 'frames', name: 'Frames', def: '' }, toggle('swap', 'Swap lit and dark', false)],
  draw(pen, v, p) {
    const f = unpackFrames(v.s('frames'));
    if (!f) return;
    const row = f.w / 8, from = Math.min(f.n - 1, Math.floor(p * f.n + 1e-6)) * row * f.h, on = v.on('swap') ? 0 : 1;
    pen.each((x, y) => { const fx = Math.floor(((x + 0.5) * f.w) / pen.w), fy = Math.floor(((y + 0.5) * f.h) / pen.h); return ((f.bits[from + fy * row + (fx >> 3)] >> (7 - (fx & 7))) & 1) === on ? 1 : 0; });
  },
};

/** Every element the editor offers, in its order. */
export const ELEMENTS: readonly ElementKind[] = [wave, bars, progress, battery, stars, horizon, rain, flames, mist, bolts, rings, spinner, scanner, radar, reticle, blade, crystal, shape, frame, flash, text, signs];
const BY_ID = new Map([...ELEMENTS, picture].map((k) => [k.id, k]));
export const elementKind = (id: string): ElementKind | undefined => BY_ID.get(id);
