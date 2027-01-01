// The little saber of the Saber element: the hilts, made by hand, and the blade that comes out of them.
//
// A screen this small shows a shape and not much else, so a hilt is a row of plain lit blocks with dark lines cut into
// them. Sizes are in dots of a hilt at its own size, and are rounded to the screen's dots block by block, which keeps
// every edge straight at any size.

import { Pen, chance, clamp, easeOut } from './pen';

/** How a block is filled: all of it, with one dark line along it, strips along it, rings round it, only its edge, or cut off at an angle at the end. */
type Look = 'solid' | 'line' | 'strips' | 'rings' | 'edge' | 'slant';
interface Hilt {
  id: string; name: string;
  /** How tall a box it takes at its own size, with what sticks out of it. */
  room: number;
  /** From the pommel to the emitter. One without a height is a dark line round the hilt. Ribbed has none: it is one block, as wide and tall as its box says. */
  blocks: readonly (readonly [length: number, tall: number, look?: Look])[];
  /** Something on top, by where it starts, its length and how far it stands out. */
  top?: readonly [from: number, length: number, out: number];
  /** A button or a light in the middle of one of the blocks: dark on a lit block, or lit in an empty one. */
  button?: readonly [block: number, length: number, tall: number];
  /** How far the pommel end hangs below the blade's line. */
  bend?: number;
  /** A guard across the hilt with a small blade out of each end: where, how long, and how far out it reaches. */
  guard?: readonly [from: number, length: number, out: number];
}
export const HILTS: readonly Hilt[] = [
  { id: 'classic', name: 'Classic', room: 14, top: [17, 4, 2], button: [4, 2, 2], blocks: [[2, 8], [1, 0], [12, 10, 'strips'], [1, 0], [6, 10], [1, 6], [6, 8, 'line'], [1, 6], [3, 11], [1, 9]] },
  { id: 'neck', name: 'Thin neck', room: 14, top: [18, 2, 1.5], button: [5, 2, 1], blocks: [[1, 7], [2, 9], [1, 5], [12, 9, 'rings'], [1, 5], [5, 9], [1, 6], [6, 3], [1, 6], [2, 11], [2, 8]] },
  { id: 'heavy', name: 'Heavy', room: 14, top: [16, 6, 1.5], button: [4, 3, 3], blocks: [[2, 10], [1, 8], [12, 11, 'strips'], [1, 0], [8, 11, 'edge'], [1, 0], [4, 9], [1, 0], [4, 11, 'slant']] },
  { id: 'curved', name: 'Curved', room: 16, top: [20, 2, 2], bend: 5, blocks: [[3, 7], [1, 0], [14, 8, 'line'], [1, 0], [5, 8], [1, 5], [4, 10], [1, 8]] },
  { id: 'cross', name: 'Crossguard', room: 29, button: [4, 3, 3], guard: [25, 5, 8], blocks: [[2, 10], [1, 7], [13, 9, 'rings'], [1, 0], [7, 9, 'edge'], [1, 0], [5, 9], [2, 7]] },
  // The element's first hilt. People had put it to other uses, as a coil or a clamp, so it stays as it was.
  { id: 'ribbed', name: 'Ribbed', room: 14, blocks: [] },
];

export interface SaberLook {
  /** Which of HILTS, or null for the blade alone. */
  hilt: string | null;
  /** The hilt is at the right, and the blade goes left. */
  flip: boolean;
  /** How much of the blade is out, 0 to 1. */
  out: number;
  /** The blade's width, as a part of the room it has. */
  width: number;
  glow: boolean;
  /** How far the glow has swelled, 0 to 1. */
  swell: number;
  /** The blade's edge jumps about, in a new way for each step; null for a steady one. */
  crackle: { seed: number; step: number } | null;
}

/** Draw a saber along the middle of the box. */
export function drawSaber(pen: Pen, { hilt: id, flip, out, width, glow, swell, crackle }: SaberLook): void {
  const h = HILTS.find((x) => x.id === id), u = pen.unit, { w } = pen, cy = (pen.h - 1) / 2;
  const all = h ? h.blocks.reduce((n, [length]) => n + length, 0) : 0, ribbed = h && !all;
  // As large as its box has room for, and no more than a third of the length.
  const k = h && all ? Math.min(pen.h / h.room, (w * 0.34) / all) : 0, end = ribbed ? Math.round(w * 0.2) : Math.round(all * k), line = Math.max(u, Math.round(k * 0.75));
  /** Half of a height, in a whole number of dots that sit evenly about the middle. */
  const halfOf = (tall: number) => { const odd = pen.h % 2; return Math.max(odd || 2, 2 * Math.round((tall - odd) / 2) + odd) / 2; };
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= pen.h ? -1 : y * w + (flip ? w - 1 - x : x));
  const put = (x: number, y: number, lit: boolean) => { const i = at(x, y); if (i >= 0) pen.px[i] = lit ? 1 : 0; };

  /**
   * What is lit this far from a blade's edge. The glow is set out in dots here, the same on both sides of the blade: left to
   * the screen's own way of showing a shade, one side would come out with twice as many as the other. A dark line keeps the
   * blade's edge sharp.
   */
  const shines = (off: number, x: number, y: number, reach: number): boolean => {
    if (off <= 0) return true;
    if (!glow || off <= u || off > reach) return false;
    const across = Math.floor(x / u), down = Math.floor(Math.abs(y - cy) / u);
    return off <= reach - u ? (across + down) % 2 === 0 : (across + 2 * (down % 2)) % 4 === 0;
  };
  const half = halfOf((k ? Math.min(pen.h, k * 21) : pen.h) * width), reach = glow ? Math.min(half * 0.35 + u * (2.4 + swell), pen.h / 2 - half + u) : 0;
  const last = h?.blocks.at(-1), from = end - (last?.[2] === 'slant' ? Math.round(last[0] * k) : 0);
  const long = (w - from - reach) * out;
  if (long >= 1) for (let x = 0; x < Math.min(w - from, long + reach + u); x++) {
    const rough = crackle ? (chance(crackle.seed, Math.floor(x / u / 2), crackle.step) - 0.5) * 2.4 * u : 0;
    for (let y = 0; y < pen.h; y++) if (shines(Math.hypot(Math.max(0, x + 0.5 - (long - half)), y - cy) - half + rough, x, y, reach)) put(from + x, y, true);
  }
  if (!h) return;

  const bend = (x: number) => Math.round((h.bend ?? 0) * k * (1 - Math.min(1, x / end)) ** 2);
  /** Everything of the hilt's own columns is dark first, or the blade's glow would show through it. */
  for (let x = 0; x < from; x++) for (let y = 0; y < pen.h; y++) put(x, y, false);
  if (ribbed) {
    const tall = Math.max(3 * u, Math.round(pen.h * 0.42)), top = Math.round(cy - tall / 2 + 0.5), ring = Math.round(end * 0.78);
    for (let x = 0; x < end; x++) for (let y = 0; y < tall; y++) put(x, top + y, !((x >= ring && x < ring + u) || (x % (3 * u) >= 2 * u && x - (x % u) < end * 0.6 && y >= u && y < tall - u)));
  }
  let along = 0;
  h.blocks.forEach(([length, tall, look = 'solid'], i) => {
    const x0 = Math.round(along * k), x1 = Math.max(x0 + 1, Math.round((along += length) * k));
    if (!tall) return;
    const r = halfOf(tall * k);
    for (let x = x0; x < x1; x++) for (let y = Math.round(cy - r + 0.5); y <= cy + r; y++) {
      const edge = Math.abs(y - cy) > r - line, low = (y - cy) / r;
      if (look === 'slant' && x - x0 >= (x1 - x0) * (1 - 0.45 * (1 + low))) continue;
      put(x, y + bend(x), look === 'strips' ? Math.floor(Math.abs(y - cy) / line + (pen.h % 2) / 2) % 2 === 0
        : look === 'rings' ? Math.floor((x - x0) / line) % 2 === 0
          : look === 'edge' ? edge || x < x0 + line || x >= x1 - line
            : look === 'line' ? edge || y - cy <= r * 0.15 || y - cy > r * 0.15 + line
              : true);
    }
    if (h.button?.[0] === i) {
      // As many dots as leave the same on each side of it.
      const wide = clamp(x1 - x0 - 2 * Math.round((x1 - x0 - h.button[1] * k) / 2), 1, x1 - x0), high = halfOf(h.button[2] * k), from = x0 + (x1 - x0 - wide) / 2;
      // Left out where it would touch the edge around it.
      if (from - x0 > line && r - high > line) for (let x = from; x < from + wide; x++) for (let y = Math.round(cy - high + 0.5); y <= cy + high; y++) put(x, y + bend(x), look === 'edge');
    }
    if (h.top && h.top[0] >= along - length && h.top[0] < along) {
      const a = Math.round(h.top[0] * k), low = Math.round(cy - r + 0.5);
      for (let x = a; x < Math.max(a + 1, Math.round((h.top[0] + h.top[1]) * k)); x++) for (let y = low - Math.max(1, Math.round(h.top[2] * k)); y < low; y++) put(x, y + bend(x), true);
    }
  });
  if (h.guard) {
    const [x, length, far] = h.guard, r = halfOf(2 * far * k), x0 = Math.round(x * k), x1 = Math.max(x0 + 1, Math.round((x + length) * k)), mid = (x0 + x1 - 1) / 2;
    // Its blades come out once the long one is well on its way.
    const thin = Math.max((x1 - x0) % 2 || 2, 2 * Math.round((half * 0.9 - ((x1 - x0) % 2)) / 2) + ((x1 - x0) % 2)) / 2, side = (pen.h / 2 - r) * clamp((out - 0.35) / 0.5, 0, 1);
    for (let i = x0; i < x1; i++) for (let y = Math.round(cy - r + 0.5); y <= cy + r; y++) put(i, y, Math.abs(Math.abs(y - cy) - (r - 1.5 * line)) >= line / 2);
    if (side >= 1) for (let i = x0 - 3 * u; i < x1 + 3 * u; i++) for (let n = 0; n < pen.h / 2 - r; n++) {
      const off = Math.hypot(Math.max(0, n + 0.5 - (side - thin)), i - mid) - thin;
      if (off <= 0 || (glow && off > u && off <= 2 * u && (Math.floor(i / u) + Math.floor(n / u)) % 2 === 0 && n < side)) for (const y of [cy - r - 0.5 - n, cy + r + 0.5 + n]) put(i, Math.round(y), true);
    }
  }
}

/** How much of the blade is out this far into the visualizer's time, when it lights or goes out. */
export const bladeOut = (does: string, p: number): number => (does === 'light' ? easeOut(p * 1.25) : does === 'out' ? 1 - clamp(p * 1.25, 0, 1) ** 1.6 : 1);
