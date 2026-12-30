// A style run through a short scripted scene on a virtual blade and drawn as one still picture: time runs left to
// right, and each column of pixels is the whole blade at that moment, hilt at the bottom. A helper that cannot watch
// the live preview (the assistant, styleAssist.ts) sees the style move by reading it across. What a picture shows
// badly is measured and put in words: how a pattern flickers, what a slow swing does against a fast one, how long a
// clash lasts. There is a scene for each kind of movement, so a quick one fills the picture. Pure: the pixels are plain
// RGB bytes, and whoever wants a file encodes them.

import { litColour } from './bladeColour';
import { BladeSim, OFF_SOUND_SECONDS, registerStyleSim, unregisterStyleSim, type ColorFn, type LockupType } from './sim';

export type SceneName = 'fight' | 'idle' | 'swing' | 'tilt' | 'hits' | 'holds' | 'force' | 'power' | 'preon';

export interface BladePicture { width: number; height: number; /** 8-bit RGB, rows from the top. */ rgb: Uint8Array }

export interface BladeMoment { /** Milliseconds into the scene. */ at: number; /** Column in the picture. */ x: number; what: string }

export interface BladeRun {
  picture: BladePicture;
  moments: BladeMoment[];
  /** The average colour of the blade while it is on and nothing is happening to it, as the picture shows it. */
  rest: string;
  /** The same at the brightness of a lit blade, which the picture leaves out. */
  glow: string;
  /** How the blade moves while nothing is happening to it, in words. */
  pattern: string;
  /** What was measured in this scene, a line each. */
  readings: string[];
  /** Nothing ever lit up. */
  dark: boolean;
  /** The style was too slow to run to the end: the scene stops at this many milliseconds. */
  stoppedAt: number | null;
}

/** What to measure, in milliseconds into the scene. */
type Read =
  /** The blade's colours, averaged over a stretch. */
  | { kind: 'sample'; from: number; to: number; what: string }
  /** Something short, against the blade just before it: how strong, where, and how long. */
  | { kind: 'hit'; from: number; to: number; what: string }
  /** How long the blade takes to light or go dark. */
  | { kind: 'on' | 'off'; from: number; to: number };

interface Scene {
  about: string; ms: number; step: number;
  /** The blade has been on this long when the picture starts. Without it the scene ignites the blade itself. */
  lead?: number;
  /** When nothing is happening to the blade. */
  rest: [number, number];
  script: { at: number; what: string; run?: (sim: BladeSim) => void }[];
  /** What moves smoothly, set before every frame. */
  drive?: (sim: BladeSim, t: number) => void;
  reads: Read[];
  /** Ways to hold the saber steady while the speed of whatever travels along the blade is measured, and what changes. */
  held?: { by: string; poses: { what: string; set: (sim: BladeSim) => void }[] };
}

const lock = (type: LockupType | null, pos = 0.6) => (sim: BladeSim) => sim.setLockup(type, pos);
/** From `a` to `b` while t runs over [from, to], and held on either side. */
const ramp = (t: number, from: number, to: number, a: number, b: number) => a + (b - a) * Math.min(1, Math.max(0, (t - from) / (to - from)));
/** One swing as an arm makes it: from still up to `peak` and back in `ms`. */
const swing = (t: number, from: number, ms: number, peak: number) => (t <= from || t >= from + ms ? 0 : peak * Math.sin((Math.PI * (t - from)) / ms));

/** In the swing scene the speed climbs from still to 600 degrees a second over three seconds: when it reaches `speed`. */
const RISE = { from: 500, to: 3500, top: 600 };
const atSpeed = (speed: number): Read => { const t = RISE.from + (speed / RISE.top) * (RISE.to - RISE.from); return { kind: 'sample', from: t - 60, to: Math.min(t + 60, RISE.to), what: `${speed} degrees a second` }; };
/** In the tilt scene the blade goes from straight down to straight up over three seconds. */
const atAngle = (degrees: number, what: string): Read => { const t = 700 + ((degrees + 90) / 180) * 3000; return { kind: 'sample', from: t - 60, to: t + 60, what }; };

export const SCENES: Record<SceneName, Scene> = {
  fight: {
    about: 'a bit of everything: ignition, one hard swing, a clash, a blaster shot, a lockup, retraction',
    ms: 7000, step: 14, rest: [900, 1450],
    drive: (s, t) => s.setSwing(swing(t, 1500, 1000, 450)),
    script: [
      { at: 200, what: 'ignition', run: (s) => s.setOn(true) },
      { at: 1500, what: 'a hard swing (450 degrees a second at its fastest)' },
      { at: 2500, what: 'the swing ends, and the blade points up from here on', run: (s) => s.setAngle(80) },
      { at: 3200, what: 'a clash 60% of the way up', run: (s) => s.trigger('clash', 0.6) },
      { at: 4000, what: 'a blaster shot halfway up', run: (s) => s.trigger('blast', 0.5) },
      { at: 4600, what: 'lockup starts', run: lock('normal') },
      { at: 5400, what: 'lockup ends', run: lock(null) },
      { at: 5900, what: 'retraction', run: (s) => s.setOn(false) },
    ],
    reads: [
      { kind: 'sample', from: 900, to: 1450, what: 'at rest' },
      { kind: 'sample', from: 1920, to: 2080, what: 'at the fastest of the swing' },
      { kind: 'sample', from: 4900, to: 5400, what: 'in lockup' },
      { kind: 'hit', from: 3200, to: 4000, what: 'clash' },
      { kind: 'hit', from: 4000, to: 4600, what: 'blaster shot' },
    ],
  },
  idle: {
    about: 'ten seconds held level and still, for the pattern the blade always has',
    ms: 10000, step: 20, lead: 1200, rest: [0, 10000],
    script: [],
    reads: [{ kind: 'sample', from: 0, to: 10000, what: 'over the ten seconds' }],
  },
  swing: {
    about: 'the swing building up slowly from still to 600 degrees a second, then a light, a medium and a hard swing at real speed, for anything that answers a swing',
    ms: 7000, step: 14, lead: 1200, rest: [0, 500],
    drive: (s, t) => s.setSwing(t < 4500 ? Math.min(ramp(t, RISE.from, RISE.to, 0, RISE.top), ramp(t, RISE.to, 4100, RISE.top, 0)) : swing(t, 4500, 500, 200) + swing(t, 5300, 500, 400) + swing(t, 6100, 500, 600)),
    script: [
      { at: RISE.from, what: 'the swing starts to build up' },
      { at: RISE.to, what: 'the fastest, then slowing down' },
      { at: 4500, what: 'a light swing (200 degrees a second)' },
      { at: 5300, what: 'a medium swing (400)' },
      { at: 6100, what: 'a hard swing (600)' },
    ],
    reads: [{ kind: 'sample', from: 0, to: 500, what: 'still' }, ...[100, 200, 300, 450, 600].map(atSpeed), { kind: 'hit', from: 4500, to: 5300, what: 'light swing' }, { kind: 'hit', from: 6100, to: 7000, what: 'hard swing' }],
    held: { by: 'the swing', poses: [0, 300, 600].map((v) => ({ what: v ? `${v} degrees a second` : 'still', set: (s) => s.setSwing(v) })) },
  },
  tilt: {
    about: 'the blade turned slowly from pointing down to pointing up, then the hilt twisted half a turn, for anything that answers angle or twist',
    ms: 6400, step: 14, lead: 1200, rest: [0, 500],
    drive: (s, t) => { s.setAngle(t < 700 ? ramp(t, 500, 700, 0, -90) : t < 3700 ? ramp(t, 700, 3700, -90, 90) : ramp(t, 3700, 3900, 90, 0)); s.setTwist(ramp(t, 4300, 6300, 0, 180)); },
    script: [
      { at: 700, what: 'the blade points straight down and starts to rise' },
      { at: 3700, what: 'straight up, then back to level' },
      { at: 4300, what: 'the hilt starts to twist' },
      { at: 6300, what: 'half a turn' },
    ],
    reads: [
      { kind: 'sample', from: 0, to: 500, what: 'level' }, atAngle(-85, 'pointing down'), atAngle(-45, 'halfway down'), atAngle(45, 'halfway up'), atAngle(85, 'pointing up'),
      { kind: 'sample', from: 5240, to: 5360, what: 'twisted a quarter turn' }, { kind: 'sample', from: 6300, to: 6400, what: 'twisted half a turn' },
    ],
    held: { by: 'the angle', poses: ([['pointing down', -85], ['level', 0], ['pointing up', 85]] as const).map(([what, v]) => ({ what, set: (s) => s.setAngle(v) })) },
  },
  hits: {
    about: 'close-ups of a clash, a clash with the blade raised, a blaster shot and a stab',
    ms: 3600, step: 7, lead: 1200, rest: [0, 400],
    script: [
      { at: 400, what: 'a clash 60% of the way up', run: (s) => s.trigger('clash', 0.6) },
      { at: 1050, what: 'the blade is raised', run: (s) => s.setAngle(70) },
      { at: 1200, what: 'a clash with the blade raised', run: (s) => s.trigger('clash', 0.3) },
      { at: 1850, what: 'the blade is level again', run: (s) => s.setAngle(0) },
      { at: 2000, what: 'a blaster shot halfway up', run: (s) => s.trigger('blast', 0.5) },
      { at: 2800, what: 'a stab', run: (s) => s.trigger('stab', 1) },
    ],
    reads: [
      { kind: 'sample', from: 0, to: 400, what: 'at rest' }, { kind: 'hit', from: 400, to: 1050, what: 'clash' }, { kind: 'hit', from: 1200, to: 1850, what: 'clash, blade raised' },
      { kind: 'hit', from: 2000, to: 2800, what: 'blaster shot' }, { kind: 'hit', from: 2800, to: 3600, what: 'stab' },
    ],
  },
  holds: {
    about: 'what is held for a while: a lockup, the tip dragged, a melt and lightning block',
    ms: 7000, step: 14, lead: 1200, rest: [0, 400],
    script: [
      { at: 400, what: 'lockup starts', run: lock('normal') },
      { at: 1900, what: 'lockup ends', run: lock(null) },
      { at: 2300, what: 'the tip drags, blade pointing down', run: (s) => { s.setAngle(-50); s.setLockup('drag', 1); } },
      { at: 3300, what: 'the drag ends, blade level again', run: (s) => { s.setLockup(null); s.setAngle(0); } },
      { at: 3700, what: 'melt starts', run: lock('melt', 1) },
      { at: 4900, what: 'melt ends', run: lock(null) },
      { at: 5300, what: 'lightning block starts', run: lock('lb', 0.5) },
      { at: 6500, what: 'lightning block ends', run: lock(null) },
    ],
    reads: [
      { kind: 'sample', from: 0, to: 400, what: 'at rest' }, { kind: 'sample', from: 1200, to: 1900, what: 'in lockup' }, { kind: 'sample', from: 2800, to: 3300, what: 'dragging' },
      { kind: 'sample', from: 4300, to: 4900, what: 'in melt' }, { kind: 'sample', from: 5800, to: 6500, what: 'in lightning block' },
    ],
  },
  force: {
    about: 'close-up of a push of the Force button, for a style that answers one',
    ms: 2400, step: 7, lead: 1200, rest: [0, 300],
    script: [{ at: 300, what: 'a Force push', run: (s) => s.raise('EFFECT_FORCE') }],
    reads: [{ kind: 'sample', from: 0, to: 300, what: 'at rest' }, { kind: 'hit', from: 300, to: 2400, what: 'Force push' }],
  },
  power: {
    about: 'close-ups of ignition and retraction',
    ms: 3000, step: 6, rest: [1100, 1580],
    script: [{ at: 100, what: 'ignition', run: (s) => s.setOn(true) }, { at: 1600, what: 'retraction', run: (s) => s.setOn(false) }],
    reads: [{ kind: 'on', from: 100, to: 1600 }, { kind: 'off', from: 1600, to: 3000 }],
  },
  preon: {
    about: 'what a dark blade shows while the font\'s preon sound plays before ignition, and its postoff sound after retraction',
    ms: 4500, step: 10, rest: [1700, 2200],
    script: [
      { at: 200, what: 'the preon sound starts, blade still off', run: (s) => s.doEffect('EFFECT_PREON', 0, -1, OFF_SOUND_SECONDS) },
      { at: 1200, what: 'the preon sound ends: ignition', run: (s) => s.setOn(true) },
      { at: 2200, what: 'retraction', run: (s) => s.setOn(false) },
      { at: 3200, what: 'blade off, and the postoff sound starts', run: (s) => s.doEffect('EFFECT_POSTOFF', 0, -1, OFF_SOUND_SECONDS) },
      { at: 4200, what: 'the postoff sound ends' },
    ],
    reads: [
      { kind: 'sample', from: 400, to: 500, what: 'early in the preon sound' }, { kind: 'sample', from: 900, to: 1000, what: 'late in the preon sound' },
      { kind: 'sample', from: 3300, to: 3400, what: 'early in the postoff sound' }, { kind: 'sample', from: 3900, to: 4000, what: 'late in the postoff sound' },
      { kind: 'hit', from: 200, to: 1200, what: 'before ignition' }, { kind: 'hit', from: 3200, to: 4500, what: 'after retraction' },
    ],
  },
};

/** Longest a run may take. A style is the owner's or an assistant's text, so one that would hang is cut short. */
const BUDGET_MS = 1500;
/** Every LED and every moment is drawn this many pixels wide and tall. */
const DOT = 2;
const MAX_LEDS = 144;
/** How long a pose is held while the speed of what travels is measured, after a moment to light up. */
const HELD = { lead: 800, cols: 60, step: 14 };
let runs = 0;

/** A linear LED value as a screen shows it. */
const shown = (v: number) => Math.round(255 * Math.pow(v < 0 ? 0 : v > 1 ? 1 : v, 1 / 2.2));
const hex = (c: ArrayLike<number>) => `#${[c[0], c[1], c[2]].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

// ---------------- measuring ----------------

/** A run as it looks lit: column by column, LED by LED from the hilt, three channels each. */
class Film {
  readonly cells: Uint8Array;
  /** Columns that were run: fewer than `cols` when the style was too slow. */
  done = 0;
  constructor(readonly cols: number, readonly leds: number, readonly step: number) { this.cells = new Uint8Array(cols * leds * 3); }
  at(col: number, led: number, k: number): number { return this.cells[(col * this.leds + led) * 3 + k]; }
  /** The columns drawn between two moments, or null when the run did not get through them. */
  span(from: number, to: number): [number, number] | null {
    const a = Math.max(0, Math.ceil(from / this.step)); const b = Math.min(this.cols, Math.ceil(to / this.step));
    return b > a && b <= this.done ? [a, b] : null;
  }
  /** The blade averaged over a stretch of columns. */
  mean([a, b]: [number, number]): Float64Array {
    const out = new Float64Array(this.leds * 3);
    for (let c = a; c < b; c++) for (let i = 0; i < out.length; i++) out[i] += this.cells[c * out.length + i];
    return out.map((v) => v / (b - a));
  }
  /** How far each LED of a column is from a still blade: its most changed channel, 0 to 255. */
  change(col: number, from: ArrayLike<number>): number[] {
    return Array.from({ length: this.leds }, (_, i) => Math.max(...[0, 1, 2].map((k) => Math.abs(this.at(col, i, k) - from[i * 3 + k]))));
  }
  lit(col: number): number { let n = 0; for (let i = 0; i < this.leds; i++) if (this.isLit(col, i)) n++; return n / this.leds; }
  isLit(col: number, led: number): boolean { return Math.max(this.at(col, led, 0), this.at(col, led, 1), this.at(col, led, 2)) > 24; }
}

const percent = (v: number) => `${Math.round(v * 100)}%`;
const SPOTS: [string, number][] = [['hilt', 0.05], ['1/4', 0.25], ['middle', 0.5], ['3/4', 0.75], ['tip', 0.95]];

/** The blade's colour at five places, each averaged over a tenth of the blade. */
function spots(blade: ArrayLike<number>, leds: number): string {
  const seen = SPOTS.map(([, at]) => {
    const a = Math.max(0, Math.round((at - 0.05) * leds)); const b = Math.min(leds, Math.max(a + 1, Math.round((at + 0.05) * leds)));
    const c = [0, 0, 0];
    for (let i = a; i < b; i++) for (let k = 0; k < 3; k++) c[k] += blade[i * 3 + k] / (b - a);
    return hex(c);
  });
  return seen.every((c) => c === seen[0]) ? `${seen[0]} all along` : seen.join(' ');
}

/** How the blade moves by itself: as one, in patches, or LED by LED, how fast, and between which colours. */
function patternOf(film: Film, span: [number, number]): string {
  const { leds, cells } = film; const width = leds * 3; const [a, b] = span; const n = b - a;
  const mean = film.mean(span);
  // Sums of squares: of every LED about its own average, and of the whole blade about its average.
  let own = 0; let whole = 0; let near = 0; let nearOwn = 0; let crossings = 0;
  const NEAR = 2; // LEDs apart that still move alike when the pattern is patches rather than single LEDs
  const last = new Float64Array(leds);
  for (let c = a; c < b; c++) {
    const blade = [0, 0, 0];
    for (let i = 0; i < leds; i++) {
      let sum = 0;
      for (let k = 0; k < 3; k++) {
        const d = cells[c * width + i * 3 + k] - mean[i * 3 + k];
        own += d * d; blade[k] += d / leds; sum += d;
        if (i >= NEAR) { const e = cells[c * width + (i - NEAR) * 3 + k] - mean[(i - NEAR) * 3 + k]; near += d * e; nearOwn += (d * d + e * e) / 2; }
      }
      if (last[i] !== 0 && sum !== 0 && Math.sign(sum) !== Math.sign(last[i])) crossings++;
      if (sum !== 0) last[i] = sum;
    }
    whole += (blade[0] ** 2 + blade[1] ** 2 + blade[2] ** 2) * leds;
  }
  const depth = Math.sqrt(own / (n * leds));
  if (depth < 3) return 'The blade holds still.';
  const together = whole / own; const alike = nearOwn ? near / nearOwn : 0;
  const how = together > 0.8 ? 'The whole blade changes at once, the same from hilt to tip'
    : together > 0.35 ? 'The blade changes mostly at once, with some places on their own'
    : alike > 0.5 ? 'Patches or bands along the blade change on their own, so the blade is uneven from hilt to tip'
    : 'Single LEDs change on their own, so the blade is grainy from hilt to tip';
  // Noise drawn afresh for every frame has no speed of its own: the count would only say how often we looked.
  const perFrame = crossings / leds / n; const perSecond = perFrame / 2 / (film.step / 1000);
  const speed = perFrame > 0.3 ? 'as fast as the blade can draw' : perSecond < 1 ? 'slower than once a second' : `about ${Math.round(perSecond)} times a second`;
  // Its darker and its brighter moments, as the colours one LED in ten is below and above.
  const all: [number, number][] = [];
  for (let c = a; c < b; c++) for (let i = 0; i < leds; i += 3) { const o = (c * leds + i) * 3; all.push([cells[o] + cells[o + 1] + cells[o + 2], o]); }
  all.sort((x, y) => x[0] - y[0]);
  const around = (q: number) => { const from = Math.floor(all.length * (q - 0.05)); const to = Math.max(from + 1, Math.floor(all.length * (q + 0.05))); const c = [0, 0, 0]; for (let j = from; j < to; j++) for (let k = 0; k < 3; k++) c[k] += cells[all[j][1] + k] / (to - from); return hex(c); };
  return `${how}: ${speed}, mostly between ${around(0.1)} and ${around(0.9)}.`;
}

/** A cell no brighter than this, as shown, reads as a gap beside lit ones. */
const GAP = 70;
/** Where on the colour wheel each word ends, in degrees. */
const HUES: [number, string][] = [[15, 'red'], [35, 'orange'], [52, 'gold'], [70, 'yellow'], [100, 'yellow-green'], [165, 'green'], [200, 'cyan'], [255, 'blue'], [290, 'purple'], [345, 'pink'], [360, 'red']];
const UNLIT = 'dark';
/** One cell's colour in a word, as shown. */
function colourWord(r: number, g: number, b: number): string {
  const top = Math.max(r, g, b); const span = top - Math.min(r, g, b);
  if (top < GAP) return UNLIT;
  if (span < top * 0.3) return 'white';
  const at = top === r ? ((g - b) / span + 6) % 6 : top === g ? (b - r) / span + 2 : (r - g) / span + 4;
  return HUES.find(([end]) => at * 60 <= end)![1];
}
const tally = (into: Map<string, number>, word: string, n = 1) => into.set(word, (into.get(word) ?? 0) + n);
const ranked = (of: Map<string, number>): [string, number][] => [...of].sort((a, b) => b[1] - a[1]);

/**
 * Which colours are on the blade and how much of it each one has, and the lights on it: whether they keep their places,
 * and their colours in order. `moves`: something travels along the blade, so nothing on it has a place to keep.
 * An average hides all of this: red sparks fading over green are mostly yellow, and average to a green.
 */
function coloursOf(film: Film, [a, b]: [number, number], moves: boolean): string[] {
  const { leds } = film; const n = b - a;
  const word = Array.from({ length: n * leds }, (_, i) => { const c = a + Math.floor(i / leds); const led = i % leds; return colourWord(film.at(c, led, 0), film.at(c, led, 1), film.at(c, led, 2)); });
  const share = new Map<string, number>(); for (const w of word) tally(share, w, 1 / word.length);
  const seen = ranked(share).filter(([, s]) => s >= 0.01);
  if (seen.length < 2) return [];
  const out = [`Colours on the blade: ${seen.map(([w, s]) => `${w} ${percent(s)}`).join(', ')}.`];
  if (moves) return out;
  // What the lights are on: the colour that has much more of the blade than any other, or nothing but the dark.
  const lit = seen.filter(([w]) => w !== UNLIT);
  const main = lit.length && lit[0][1] >= 0.2 && lit[0][1] >= 2 * (lit[1]?.[1] ?? 0) ? lit[0][0] : null;
  const least = Math.max(2, Math.round(leds / 66)); const most = leds / 3;
  const on = new Float64Array(leds); const colours = Array.from({ length: leds }, () => new Map<string, number>()); const all = new Map<string, number>();
  const since = new Int32Array(leds).fill(-1); const lasted: number[] = []; let lights = 0;
  for (let c = 0; c <= n; c++) {
    const now = new Uint8Array(leds);
    if (c < n) for (let i = 0; i < leds; i++) {
      let end = i; while (end < leds && word[c * leds + end] !== UNLIT && word[c * leds + end] !== main) end++;
      if (end - i >= least && end - i <= most) { lights++; now.fill(1, i, end); }
      i = Math.max(i, end);
    }
    for (let i = 0; i < leds; i++) {
      if (now[i]) { on[i]++; const w = word[c * leds + i]; tally(colours[i], w); tally(all, w); if (since[i] < 0) since[i] = c; }
      else if (since[i] >= 0) { lasted.push(c - since[i]); since[i] = -1; }
    }
  }
  const total = on.reduce((x, y) => x + y, 0);
  if (!total) return out;
  // Lights that keep their places are lit much of the time, with stretches between them that hardly ever are.
  const places: { words: Map<string, number>; on: number }[] = []; let open = false;
  for (let i = 0; i < leds; i++) {
    if (!open && on[i] >= n * 0.25) { places.push({ words: new Map(), on: 0 }); open = true; }
    if (on[i] < n * 0.1) open = false;
    if (open) { const p = places[places.length - 1]; p.on += on[i]; for (const [w, k] of colours[i]) tally(p.words, w, k); }
  }
  if (places.length > 1 && places.reduce((x, p) => x + p.on, 0) >= total * 0.8) {
    const names = places.map((p) => ranked(p.words)[0][0]);
    out.push(`There are ${places.length} separate lights, and they stay in their places. From the hilt: ${names.slice(0, 16).join(', ')}${names.length > 16 ? ' and so on' : ''}.`);
  } else if (lights >= n * 1.5) {
    // Two or more at once, coming and going. One patch by itself is a tip, an emitter or a blob, and no light.
    const long = lasted.sort((x, y) => x - y)[lasted.length >> 1];
    if (long < n / 2) out.push(`There are about ${Math.round(lights / n)} spots at a time, mostly ${ranked(all).slice(0, 3).map(([w]) => w).join(', ')}. They do NOT stay in one place: each is there for about ${long * film.step} ms.`);
  }
  return out;
}

/**
 * How fast light travels along the blade, in blade lengths a second, above 0 toward the tip. Each moment is laid over a
 * later one and slid along the blade until the two match best. Null when they never do: noise, or a blade all one colour.
 */
function travelOf(film: Film, [a, b]: [number, number]): number | null {
  const { leds } = film; const MOST = 90;
  const from = a + Math.max(0, (b - a - MOST) >> 1); const n = Math.min(b - a, MOST);
  // Colours about the moment's own average, so a blade that only changes as one has nothing to match.
  const rows: Float64Array[] = []; let energy = 0;
  for (let c = 0; c < n; c++) {
    const row = new Float64Array(leds * 3); const mean = [0, 0, 0];
    for (let i = 0; i < leds * 3; i++) { row[i] = film.at(from + c, 0, i); mean[i % 3] += row[i] / leds; }
    for (let i = 0; i < leds * 3; i++) { row[i] -= mean[i % 3]; energy += row[i] ** 2; }
    rows.push(row);
  }
  if (n < 6 || Math.sqrt(energy / (n * leds)) < 4) return null;
  const match = (lag: number, shift: number): number => {
    let both = 0; let p = 0; let q = 0; const by = shift * 3;
    for (let c = 0; c + lag < n; c++) {
      const x = rows[c]; const y = rows[c + lag];
      for (let i = Math.max(0, -by); i < Math.min(leds, leds - shift) * 3; i++) { both += x[i] * y[i + by]; p += x[i] ** 2; q += y[i + by] ** 2; }
    }
    return p && q ? both / Math.sqrt(p * q) : 0;
  };
  const best = (lag: number, middle: number, reach: number): number => {
    const score = Array.from({ length: reach * 2 + 1 }, (_, j) => match(lag, middle - reach + j));
    const top = Math.max(...score);
    // Evenly spaced bands match again a whole band further on: of peaks as good as each other, the nearest is the step taken.
    const peaks = score.map((m, j) => ({ m, j })).filter(({ m, j }) => m >= top - 0.01 && m >= (score[j - 1] ?? -1) && m >= (score[j + 1] ?? -1));
    return middle - reach + peaks.sort((x, y) => Math.abs(x.j - reach) - Math.abs(y.j - reach))[0].j;
  };
  // One frame apart finds the step without mistaking one band for the next; further apart measures it finely. Bands that
  // change as they go, or run at two speeds, no longer match far apart: then closer moments have to do.
  const step = best(1, 0, Math.floor(leds / 3));
  for (let lag = Math.max(1, Math.min(8, n >> 1, step ? Math.floor(leds / 4 / Math.abs(step)) : 8)); lag >= 1; lag >>= 1) {
    const shift = best(lag, step * lag, lag > 1 ? lag : 0);
    const [before, here, after] = [match(lag, shift - 1), match(lag, shift), match(lag, shift + 1)];
    if (here < 0.6) continue;
    const bend = before - 2 * here + after;
    const exact = shift + (bend < 0 ? Math.max(-0.5, Math.min(0.5, (before - after) / (2 * bend))) : 0);
    return (exact / leds) * (1000 / (lag * film.step));
  }
  return null;
}

/** Slower than this along the blade is standing still: a tenth of the blade in two seconds. */
const STILL = 0.05;
const pace = (v: number) => (Math.abs(v) < STILL ? 'not moving' : `${Math.abs(v).toFixed(1)} toward the ${v > 0 ? 'tip' : 'hilt'}`);

/** What travels along the blade in each pose, and whether the pose makes a difference. Null when nothing travels. */
function travelWords(by: string, seen: { what: string; speed: number | null }[]): string | null {
  const known = seen.filter((s): s is { what: string; speed: number } => s.speed !== null);
  if (known.length < 2 || known.every((s) => Math.abs(s.speed) < STILL)) return null;
  const speeds = known.map((s) => s.speed); const spread = Math.max(...speeds) - Math.min(...speeds);
  const same = spread < Math.max(0.1, 0.15 * Math.max(...speeds.map(Math.abs)));
  return `how fast light travels along the blade, in blade lengths a second: ${known.map((s) => `${s.what} ${pace(s.speed)}`).join(', ')}.${same ? ` The speed does NOT change with ${by}.` : ''}`;
}

/** What a short effect did, against the blade in the moment before it. */
function hitWords(film: Film, r: { from: number; to: number; what: string }): string | null {
  const span = film.span(r.from, r.to); const before = film.span(r.from - 140, r.from);
  if (!span || !before) return null;
  const still = film.mean(before);
  // The change of the most changed twentieth of the blade, so one spark does not pass for a clash.
  const few = Math.max(1, Math.round(film.leds / 20));
  const strength = (col: number) => { const d = film.change(col, still).sort((x, y) => y - x); return d.slice(0, few).reduce((x, y) => x + y, 0) / few; };
  let noise = 0; for (let c = before[0]; c < before[1]; c++) noise = Math.max(noise, strength(c));
  const run = Array.from({ length: span[1] - span[0] }, (_, i) => strength(span[0] + i));
  const peak = Math.max(...run); const at = run.indexOf(peak);
  if (peak < noise + 20) return `${r.what}: no change to see`;
  const d = film.change(span[0] + at, still);
  const strong = d.map((v, i) => (v > peak / 2 ? i : -1)).filter((i) => i >= 0);
  const c = [0, 0, 0]; const top = d.map((v, i) => [v, i]).sort((x, y) => y[0] - x[0]).slice(0, few);
  for (const [, i] of top) for (let k = 0; k < 3; k++) c[k] += film.at(span[0] + at, i, k) / few;
  let end = run.length - 1; while (end > at && run[end] < noise + (peak - noise) * 0.15) end--;
  const wide = strong.length / film.leds; const middle = strong[strong.length >> 1] / film.leds;
  return `${r.what}: strongest ${hex(c)} after ${at * film.step} ms, over ${wide > 0.9 ? 'the whole blade' : `${percent(wide)} of the blade around ${percent(middle)} up`}, ${end >= run.length - 2 ? `still there after ${run.length * film.step} ms` : `gone after ${(end + 1) * film.step} ms`}`;
}

function powerWords(film: Film, r: { kind: 'on' | 'off'; from: number; to: number }, rest: [number, number] | null): string | null {
  const span = film.span(r.from, r.to); if (!span || !rest) return null;
  const full = film.lit(rest[0]); if (!full) return null;
  const cols = Array.from({ length: span[1] - span[0] }, (_, i) => span[0] + i);
  const on = r.kind === 'on'; const name = on ? 'ignition' : 'retraction';
  const done = cols.find((c) => (on ? film.lit(c) >= full * 0.95 : film.lit(c) <= 0.02));
  if (done === undefined) return `${name}: ${on ? 'not fully lit' : 'not dark'} after ${r.to - r.from} ms`;
  const half = cols.find((c) => (on ? film.lit(c) >= full / 2 : film.lit(c) <= full / 2))!;
  const [hilt, middle, tip] = [0.05, 0.5, 0.95].map((p) => film.isLit(half, Math.floor(p * film.leds)) === on);
  const how = hilt && tip ? 'all at once' : hilt ? 'from the hilt' : tip ? 'from the tip' : middle ? 'from the middle' : 'in places';
  return `${name}: ${on ? 'fully lit' : 'dark'} after ${done * film.step - r.from} ms, ${how}`;
}

const ledsOf = (pixels: number) => Math.min(MAX_LEDS, Math.max(10, Math.round(pixels) || 132));

/** How fast light travels along a style's blade in each of the scene's poses. `id`: what the style is registered as. */
function travelIn(id: string, s: Scene, leds: number, late: () => boolean): { what: string; speed: number | null }[] {
  const out: { what: string; speed: number | null }[] = [];
  // Held steady on a blade of its own: while the pose is changing, an edge that follows the pose would pass for travel.
  for (const pose of s.held?.poses ?? []) {
    if (late()) break;
    const still = new BladeSim(id, leds); still.setAngle(0); pose.set(still); still.setOn(true);
    const seen = new Film(HELD.cols, leds, HELD.step);
    for (let t = 0; t < HELD.lead; t += 16) still.frame(t);
    for (let c = 0; c < HELD.cols; c++) { const frame = still.frame(HELD.lead + c * HELD.step); for (let i = 0; i < leds * 3; i++) seen.cells[c * leds * 3 + i] = shown(frame[i]); }
    out.push({ what: pose.what, speed: travelOf(seen, [0, HELD.cols]) });
  }
  return out;
}

/** Just that, in words, for a layer on its own: on the whole blade the strongest thing that moves hides the others. */
export function travelAlone(make: () => ColorFn, scene: SceneName, pixels: number, now: () => number = Date.now): string | null {
  const s = SCENES[scene]; if (!s.held) return null;
  const id = `blade_picture_${++runs}`; const from = now();
  registerStyleSim(id, make);
  try { return travelWords(s.held.by, travelIn(id, s, ledsOf(pixels), () => now() - from > BUDGET_MS)); } finally { unregisterStyleSim(id); }
}

/** Run `make` (evaluateStyle's) through a scene, draw it and measure it. `pixels`: how many LEDs long the blade is. */
export function drawBlade(make: () => ColorFn, scene: SceneName, pixels: number, now: () => number = Date.now): BladeRun {
  const s = SCENES[scene];
  const leds = ledsOf(pixels);
  const cols = Math.floor(s.ms / s.step); const width = cols * DOT; const height = leds * DOT;
  const rgb = new Uint8Array(width * height * 3);
  const film = new Film(cols, leds, s.step);
  const id = `blade_picture_${++runs}`;
  const total = [0, 0, 0]; let restLeds = 0; let dark = true; let stoppedAt: number | null = null;
  let poses: { what: string; speed: number | null }[] = [];
  registerStyleSim(id, make);
  try {
    const sim = new BladeSim(id, leds);
    sim.setAngle(0);
    const from = now(); let next = 0; const lead = s.lead ?? 0;
    if (lead) { sim.setOn(true); for (let t = 0; t < lead && now() - from <= BUDGET_MS; t += 16) sim.frame(t); }
    for (let c = 0; c < cols; c++) {
      const t = c * s.step;
      if (now() - from > BUDGET_MS) { stoppedAt = t; break; }
      s.drive?.(sim, t);
      while (next < s.script.length && s.script[next].at <= t) s.script[next++].run?.(sim);
      const frame = sim.frame(lead + t);
      const resting = t >= s.rest[0] && t < s.rest[1];
      for (let i = 0; i < leds; i++) {
        for (let k = 0; k < 3; k++) {
          const v = shown(frame[i * 3 + k]);
          film.cells[(c * leds + i) * 3 + k] = v;
          if (v > 24) dark = false;
          if (resting) total[k] += frame[i * 3 + k];
          for (let dy = 0; dy < DOT; dy++) for (let dx = 0; dx < DOT; dx++) rgb[((height - 1 - (i * DOT + dy)) * width + c * DOT + dx) * 3 + k] = v;
        }
        if (resting) restLeds++;
      }
      film.done = c + 1;
    }
    poses = travelIn(id, s, leds, () => now() - from > BUDGET_MS);
  } finally { unregisterStyleSim(id); }
  const rest = film.span(...s.rest);
  const samples = s.reads.filter((r) => r.kind === 'sample').map((r) => { const at = film.span(r.from, r.to); return at ? `${r.what}: ${spots(film.mean(at), leds)}` : null; }).filter((l) => l !== null);
  const others = s.reads.map((r) => (r.kind === 'hit' ? hitWords(film, r) : r.kind === 'sample' ? null : powerWords(film, r, rest))).filter((l) => l !== null);
  const travels = s.held && travelWords(s.held.by, poses);
  if (travels) others.push(travels);
  const drift = scene === 'idle' && rest ? travelOf(film, rest) : null;
  const moves = drift !== null && Math.abs(drift) >= STILL;
  return {
    picture: { width, height, rgb }, dark, stoppedAt,
    rest: hex(total.map((v) => shown(restLeds ? v / restLeds : 0))),
    glow: litColour(total.map((v) => (restLeds ? v / restLeds : 0))),
    pattern: rest ? [patternOf(film, rest), ...(moves ? [`Light travels toward the ${drift > 0 ? 'tip' : 'hilt'} at ${Math.abs(drift).toFixed(1)} blade lengths a second.`] : []), ...(scene === 'idle' ? coloursOf(film, rest, moves) : [])].join(' ') : '',
    readings: [...(samples.length ? [`Colours as lit, at the ${SPOTS.map(([n]) => n).join(', ')}:`, ...samples.map((l) => `- ${l}`)] : []), ...others.map((l) => `- ${l}`)],
    moments: s.script.map((m) => ({ at: m.at, x: Math.ceil(m.at / s.step) * DOT, what: m.what })),
  };
}
