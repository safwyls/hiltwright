// How a small display's dots become pixels on the owner's screen (DisplayScreen.tsx), at any size.
//
// A dot seldom comes to a whole number of pixels: 128 dots in 130 pixels is 1.02 each. Scaling a finished picture to
// that turns the gaps between dots, and the checked dots that stand for a shade, into dark bands the display does not
// have. So each size is drawn for itself, one of two ways:
//
// - Whole: every dot the same whole number of pixels, with a little glass left over around the picture.
// - Blended, where whole dots would leave too much glass: each pixel takes as much light as the dots under it give. The
//   light is added up as light and turned into a colour last, so a shade comes out equally bright all along the screen.

import { monoLit, type ScreenSize } from '@hiltwright/core';

/** Where the picture sits in the pixels it has, and how many pixels a dot takes: null when they are blended. */
export interface Fit { x: number; y: number; w: number; h: number; dot: number | null }

/** The least of the width that whole dots must fill. Larger dots are always whole: what is left over looks like a frame. */
const FILLS = 0.85;
const ALWAYS_WHOLE = 3;

export function fitScreen(screen: ScreenSize, w: number, h: number): Fit {
  const scale = Math.min(w / screen.w, h / screen.h), dot = Math.floor(scale);
  const whole = dot >= ALWAYS_WHOLE || (dot >= 1 && dot / scale >= FILLS);
  const pw = whole ? dot * screen.w : Math.round(scale * screen.w), ph = whole ? dot * screen.h : Math.round(scale * screen.h);
  return { x: Math.floor((w - pw) / 2), y: Math.floor((h - ph) / 2), w: pw, h: ph, dot: whole ? dot : null };
}

const LIT = [0xe6, 0xf4, 0xff], DARK = [0x06, 0x08, 0x0b]; // A cool white, and glass that is off.
const toLight = (c: number) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const toByte = (l: number) => Math.round(255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055));
const STEPS = 255;
/** The colour for each amount of light from none to all of it, as the canvas keeps them (ABGR). */
const COLOURS = Uint32Array.from({ length: STEPS + 1 }, (_, i) => {
  const [r, g, b] = LIT.map((c, k) => toByte(toLight(DARK[k]) + (toLight(c) - toLight(DARK[k])) * (i / STEPS)));
  return ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
});
export const colourOf = (light: number): number => COLOURS[Math.round(Math.min(1, Math.max(0, light)) * STEPS)];
/** The edge between two lit dots, where dots are large enough to have one: enough to tell them apart, not a dark mesh. */
const EDGE = 0.45;

/** For each of `pixels`, the dots under it and how much of the pixel each covers. */
function cover(dots: number, pixels: number): { from: Int32Array; share: number[][] } {
  const per = dots / pixels, from = new Int32Array(pixels), share: number[][] = [];
  for (let p = 0; p < pixels; p++) {
    const a = p * per, b = Math.min(dots, a + per), first = Math.min(dots - 1, Math.floor(a + 1e-9)), parts: number[] = [];
    for (let d = first; d < dots && d < b - 1e-9; d++) parts.push((Math.min(b, d + 1) - Math.max(a, d)) / (b - a));
    from[p] = first; share.push(parts);
  }
  return { from, share };
}

/** Draws frames of `screen` into pixels `w` by `h`; null draws the glass with nothing on it. */
export function screenPainter(screen: ScreenSize, w: number, h: number): { fit: Fit; paint: (bits: Uint8Array | null, px: Uint32Array) => void } {
  const fit = fitScreen(screen, w, h), { dot } = fit, off = colourOf(0), on = colourOf(1);
  if (dot !== null) {
    const core = dot >= ALWAYS_WHOLE ? dot - 1 : dot, edge = colourOf(EDGE);
    return { fit, paint(bits, px) {
      px.fill(off);
      if (!bits) return;
      for (let y = 0; y < screen.h; y++) for (let x = 0; x < screen.w; x++) {
        if (!monoLit(bits, screen.w, x, y)) continue;
        for (let dy = 0; dy < dot; dy++) {
          const from = (fit.y + y * dot + dy) * w + fit.x + x * dot;
          if (dy < core) { px.fill(on, from, from + core); if (core < dot) px[from + core] = edge; } else px.fill(edge, from, from + dot);
        }
      }
    } };
  }
  const cols = cover(screen.w, fit.w), rows = cover(screen.h, fit.h);
  // Each row of dots spread over the pixels across first, then those rows over the pixels down.
  const across = new Float32Array(screen.h * fit.w);
  return { fit, paint(bits, px) {
    px.fill(off);
    if (!bits) return;
    for (let y = 0; y < screen.h; y++) for (let p = 0; p < fit.w; p++) {
      const parts = cols.share[p], first = cols.from[p];
      let light = 0;
      for (let i = 0; i < parts.length; i++) if (monoLit(bits, screen.w, first + i, y)) light += parts[i];
      across[y * fit.w + p] = light;
    }
    for (let q = 0; q < fit.h; q++) {
      const parts = rows.share[q], first = rows.from[q], to = (fit.y + q) * w + fit.x;
      for (let p = 0; p < fit.w; p++) {
        let light = 0;
        for (let i = 0; i < parts.length; i++) light += parts[i] * across[(first + i) * fit.w + p];
        px[to + p] = colourOf(light);
      }
    }
  } };
}
