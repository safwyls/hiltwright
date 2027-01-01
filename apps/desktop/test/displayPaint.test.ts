// The display previews at every size (displayPaint.ts). A preview is drawn for the pixels it has, so a shade is as bright
// at one end of the screen as at the other: gaps between dots once beat against the pixels and showed as dark bands.
import { describe, expect, it } from 'vitest';
import { monoLit } from '@hiltwright/core';
import { colourOf, fitScreen, screenPainter } from '../src/renderer/src/displayPaint';

const S = { w: 128, h: 32 };
/** A frame as monoFrame makes it, one bit a dot, with these dots lit. */
function frame(lit: (x: number, y: number) => boolean): Uint8Array {
  const bits = new Uint8Array((S.w * S.h) / 8);
  for (let y = 0; y < S.h; y++) for (let x = 0; x < S.w; x++) if (lit(x, y)) bits[(y * S.w + x) >> 3] |= 0x80 >> (x & 7);
  for (let y = 0; y < S.h; y++) for (let x = 0; x < S.w; x++) if (monoLit(bits, S.w, x, y) !== lit(x, y)) throw new Error('not in the form monoLit reads');
  return bits;
}
const light = (c: number) => { const v = ((c >> 8) & 255) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
function painted(bits: Uint8Array | null, w: number, h: number) { const p = screenPainter(S, w, h), px = new Uint32Array(w * h); p.paint(bits, px); return { ...p.fit, px }; }

const HEIGHT = (w: number) => Math.round(w / 4);
const WIDTHS = Array.from({ length: 560 - 90 }, (_, i) => i + 90);

describe('a preview of the display', () => {
  it('keeps a shade even from one end to the other, at every width', () => {
    const checked = frame((x, y) => (x + y) % 2 === 0), uneven: string[] = [];
    for (const w of WIDTHS) {
      const { px, x, y, w: pw, h: ph } = painted(checked, w, HEIGHT(w)), each = pw / S.w;
      // The light of each stretch of eight dots, which is what the eye takes in of a shade.
      const parts = Array.from({ length: 16 }, (_, k) => {
        const from = Math.round(k * 8 * each), to = Math.round((k + 1) * 8 * each);
        let sum = 0;
        for (let q = 0; q < ph; q++) for (let p = from; p < to; p++) sum += light(px[(y + q) * w + x + p]);
        return sum / ((to - from) * ph);
      });
      const off = (Math.max(...parts) - Math.min(...parts)) / Math.max(...parts);
      if (off > 0.03) uneven.push(`${w}: ${(off * 100).toFixed(1)}%`);
    }
    expect(uneven).toEqual([]);
  });

  it('shows a lit screen as one even light where the dots are too small to tell apart', () => {
    for (const w of WIDTHS.filter((x) => x < 384)) {
      const { px, x, y, w: pw, h: ph } = painted(frame(() => true), w, HEIGHT(w));
      for (let q = 0; q < ph; q++) for (let p = 0; p < pw; p++) if (px[(y + q) * w + x + p] !== colourOf(1)) throw new Error(`${w} wide: ${p},${q} is not fully lit`);
    }
  });

  it('draws whole dots where they nearly fill the width, in the middle, and blends the rest', () => {
    expect(fitScreen(S, 130, 32)).toEqual({ x: 1, y: 0, w: 128, h: 32, dot: 1 });
    expect(fitScreen(S, 256, 64)).toEqual({ x: 0, y: 0, w: 256, h: 64, dot: 2 });
    expect(fitScreen(S, 400, 100)).toEqual({ x: 8, y: 2, w: 384, h: 96, dot: 3 });
    expect(fitScreen(S, 190, 47).dot).toBeNull();
    expect(fitScreen(S, 108, 27).dot).toBeNull();
    for (const w of WIDTHS) { const f = fitScreen(S, w, HEIGHT(w)); expect(f.x >= 0 && f.y >= 0 && f.x + f.w <= w && f.y + f.h <= HEIGHT(w), String(w)).toBe(true); }
  });

  it('puts each dot where the display has it', () => {
    const bits = frame((x, y) => x === 5 && y === 7), { px } = painted(bits, 512, 128);
    const at = (x: number, y: number) => px[y * 512 + x];
    expect(at(5 * 4, 7 * 4)).toBe(colourOf(1));
    expect([at(5 * 4 - 1, 7 * 4), at(6 * 4, 7 * 4), at(5 * 4, 7 * 4 - 1), at(5 * 4, 8 * 4)]).toEqual(Array(4).fill(colourOf(0)));
    // The edge that tells two lit dots apart is dimmer than the dot, and not dark.
    expect(light(at(5 * 4 + 3, 7 * 4))).toBeGreaterThan(0.3);
    expect(light(at(5 * 4 + 3, 7 * 4))).toBeLessThan(0.6);
  });

  it('is dark glass when nothing shows', () => {
    expect(new Set(painted(null, 190, 47).px)).toEqual(new Set([colourOf(0)]));
    expect(new Set(painted(null, 400, 100).px)).toEqual(new Set([colourOf(0)]));
  });
});
