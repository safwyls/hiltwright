// What a visualizer's elements draw with: a small surface of light, 0 (dark) to 1 (fully lit), for a screen of any size.
// An element gets a Pen for its own box and never sees the rest of the screen. Shades become dots only at the end
// (toMono), so the same element can go on a colour screen later.

import { gapAt, grownAt, letterWidth, strokes, type Letter, type Weight } from './letters';

/** A screen's size in pixels. */
export interface ScreenSize { w: number; h: number }

/** A number from 0 up to 1 that is always the same for the same seed and place. */
export function chance(seed: number, ...at: number[]): number {
  // MurmurHash3's mixing, one round for each number.
  let h = seed | 0;
  for (const n of at) {
    let k = Math.imul(n | 0, 0xcc9e2d51);
    k = Math.imul((k << 15) | (k >>> 17), 0x1b873593);
    h ^= k;
    h = (Math.imul((h << 13) | (h >>> 19), 5) + 0xe6546b64) | 0;
  }
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** The part after the point, also right for negative numbers. A hair under a whole number, from float error, counts as that number: else a loop's end shows a turn's far side. */
export const frac = (x: number): number => { const f = x - Math.floor(x); return f > 1 - 1e-9 ? 0 : f; };
export const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);
/** The cosine and sine of a turn in degrees. Rounded, so that a quarter turn is an exact one. */
export const turnOf = (degrees: number): [cos: number, sin: number] => [Math.cos, Math.sin].map((f) => Math.round(f((degrees * Math.PI) / 180) * 1e12) / 1e12) as [number, number];
/** Starts quick and settles. */
export const easeOut = (x: number): number => 1 - (1 - clamp(x, 0, 1)) ** 3;

/** The surface one element draws on: its box, in the screen's own pixels. Drawing outside the box is left out. */
export class Pen {
  readonly px: Float32Array;
  /** One unit of line: 1 pixel on a 32 pixel tall screen, and in step with taller ones. */
  readonly unit: number;
  constructor(readonly w: number, readonly h: number, screen: ScreenSize) {
    this.px = new Float32Array(w * h);
    this.unit = Math.max(1, Math.round(Math.min(screen.w, screen.h) / 32));
  }

  /** Another surface like this one, for something that is drawn before it is laid on here. */
  another(): Pen { return new Pen(this.w, this.h, { w: 32 * this.unit, h: 32 * this.unit }); }

  /** Light one pixel to at least `b`. */
  dot(x: number, y: number, b = 1): void {
    const xi = Math.round(x), yi = Math.round(y);
    if (xi < 0 || yi < 0 || xi >= this.w || yi >= this.h) return;
    const i = yi * this.w + xi;
    if (b > this.px[i]) this.px[i] = b;
  }
  /** Every pixel from a rule. */
  each(light: (x: number, y: number) => number): void {
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) { const b = light(x, y); const i = y * this.w + x; if (b > this.px[i]) this.px[i] = b; }
  }
  /** A filled box. */
  fill(x: number, y: number, w: number, h: number, b = 1): void {
    const x0 = Math.round(x), y0 = Math.round(y), x1 = Math.round(x + w), y1 = Math.round(y + h);
    for (let yy = Math.max(0, y0); yy < Math.min(this.h, y1); yy++) for (let xx = Math.max(0, x0); xx < Math.min(this.w, x1); xx++) this.dot(xx, yy, b);
  }
  /** The edge of a box, `t` pixels thick, drawn inward. */
  box(x: number, y: number, w: number, h: number, t = 1, b = 1): void {
    this.fill(x, y, w, t, b); this.fill(x, y + h - t, w, t, b); this.fill(x, y, t, h, b); this.fill(x + w - t, y, t, h, b);
  }
  line(x0: number, y0: number, x1: number, y1: number, b = 1, t = 1): void {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    const o = (t - 1) / 2;
    for (let i = 0; i <= n; i++) {
      const x = x0 + ((x1 - x0) * i) / n, y = y0 + ((y1 - y0) * i) / n;
      if (t <= 1) this.dot(x, y, b); else this.fill(Math.round(x - o), Math.round(y - o), t, t, b);
    }
  }
  /** A circle's edge, `t` pixels thick about its radius. */
  ring(cx: number, cy: number, r: number, t = 1, b = 1): void {
    if (r < 0) return;
    const reach = r + t / 2 + 1;
    for (let y = Math.max(0, Math.floor(cy - reach)); y <= Math.min(this.h - 1, Math.ceil(cy + reach)); y++) {
      for (let x = Math.max(0, Math.floor(cx - reach)); x <= Math.min(this.w - 1, Math.ceil(cx + reach)); x++) if (Math.abs(Math.hypot(x - cx, y - cy) - r) <= t / 2) this.dot(x, y, b);
    }
  }
  disc(cx: number, cy: number, r: number, b = 1): void {
    for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(this.h - 1, Math.ceil(cy + r)); y++) {
      for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(this.w - 1, Math.ceil(cx + r)); x++) if (Math.hypot(x - cx, y - cy) <= r) this.dot(x, y, b);
    }
  }
  /** A line of pixel letters with its top left corner at x, y. */
  text(letters: readonly Letter[], x: number, y: number, scale = 1, weight: Weight = 'regular', b = 1): void {
    for (const l of letters) { this.letter(l, x, y, scale, weight, b); x += letterWidth(l, scale, weight) + gapAt(scale); }
  }
  letter({ w, rows }: Letter, x: number, y: number, scale = 1, weight: Weight = 'regular', b = 1): void {
    const [tx, ty] = strokes(scale, weight), lit = (c: number, r: number) => c >= 0 && c < w && r < rows.length && !!(rows[r] & (1 << (w - 1 - c)));
    const at = (c: number) => x + grownAt(c, w, scale), down = (r: number) => y + grownAt(r, rows.length, scale);
    // Each dot is a block. Where those do not meet edge to edge by themselves, a stroke is drawn from each to the next.
    const join = scale > 1 && (weight !== 'regular' || !Number.isInteger(scale)), mid = (tx - 1) / 2;
    for (let r = 0; r < rows.length; r++) for (let c = 0; c < w; c++) {
      if (!lit(c, r)) continue;
      const x0 = at(c), y0 = down(r), side = join && lit(c + 1, r), under = join && lit(c, r + 1);
      // A small bold stroke stays one dot wide where the second dot would close a gap in the letter.
      const t = scale === 1 && !lit(c + 1, r) && lit(c + 2, r) ? 1 : tx;
      const wide = side ? at(c + 1) - x0 + t : t, tall = under ? down(r + 1) - y0 + ty : ty;
      if (side && under && lit(c + 1, r + 1)) this.fill(x0, y0, wide, tall, b);
      else { this.fill(x0, y0, wide, ty, b); this.fill(x0, y0, t, tall, b); }
      if (join && !under) for (const to of [c - 1, c + 1]) if (!lit(to, r) && lit(to, r + 1)) this.line(x0 + mid, y0 + mid, at(to) + mid, down(r + 1) + mid, b, tx);
    }
  }
}

/** A 4 x 4 ordered dither, as the light a pixel needs to come on. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((n) => (n + 0.5) / 16);

/** A frame of light as a mono screen shows it: one bit a pixel, eight to a byte from the left, 1 for a lit pixel. */
export function toMono(light: Float32Array, { w, h }: ScreenSize): Uint8Array {
  const stride = Math.ceil(w / 8);
  const out = new Uint8Array(stride * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (light[y * w + x] > BAYER[(y & 3) * 4 + (x & 3)]) out[y * stride + (x >> 3)] |= 128 >> (x & 7);
  return out;
}
/** Whether a pixel of a mono frame is lit. */
export const monoLit = (bits: Uint8Array, w: number, x: number, y: number): boolean => !!(bits[y * Math.ceil(w / 8) + (x >> 3)] & (128 >> (x & 7)));
