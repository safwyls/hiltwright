// Finished frames from a BMP or a PBM, for the Picture element: reading the two kinds of file ProffieOS plays, and
// keeping the frames in a visualizer as text.
//
// Both kinds hold either one image as tall as all its frames, the first on top, which loops, or a run of whole images
// one after another, which plays once (ReadImage in ProffieOS's display/ssd1306.h).

import type { ScreenSize } from './pen';

/** Frames of lit and dark dots: one bit a dot, eight to a byte from the left, 1 for lit, frame after frame. */
export interface Frames { w: number; h: number; n: number; bits: Uint8Array }

/** As many as the longest visualizer shows at the fastest rate. */
export const MAX_FRAMES = 288;

// ---- As text ----

const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const DIGIT = new Map([...ABC].map((c, i) => [c.charCodeAt(0), i]));
function toBase64(b: readonly number[]): string {
  const out: string[] = [];
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    out.push(ABC[n >> 18] + ABC[(n >> 12) & 63] + (i + 1 < b.length ? ABC[(n >> 6) & 63] : '') + (i + 2 < b.length ? ABC[n & 63] : ''));
  }
  return out.join('');
}
function fromBase64(s: string): Uint8Array | null {
  const out = new Uint8Array(Math.floor((s.length * 3) / 4));
  let held = 0, bits = 0, at = 0;
  for (let i = 0; i < s.length; i++) {
    const d = DIGIT.get(s.charCodeAt(i));
    if (d === undefined) return null;
    held = ((held << 6) | d) & 0xffff; bits += 6;
    if (bits >= 8) { bits -= 8; out[at++] = (held >> bits) & 255; }
  }
  return out;
}

/** Frames as a setting keeps them. Each is stored as what changed since the last, with runs of a byte counted, so a picture that moves a little stays small. */
export function packFrames({ w, h, n, bits }: Frames): string {
  const size = (w / 8) * h, diff = bits.map((b, i) => (i < size ? b : b ^ bits[i - size])), out: number[] = [];
  const runAt = (i: number) => { let k = 1; while (k < 130 && i + k < diff.length && diff[i + k] === diff[i]) k++; return k; };
  for (let i = 0; i < diff.length;) {
    const run = runAt(i);
    if (run >= 3) { out.push(run + 125, diff[i]); i += run; continue; }
    const from = i;
    while (i < diff.length && i - from < 128 && runAt(i) < 3) i++;
    out.push(i - from - 1, ...diff.subarray(from, i));
  }
  return `${w}x${h}x${n}:${toBase64(out)}`;
}

function unpack(text: string): Frames | null {
  const m = /^(\d{1,3})x(\d{1,3})x(\d{1,3}):/.exec(text);
  if (!m) return null;
  const w = Number(m[1]), h = Number(m[2]), n = Number(m[3]);
  if (!w || w % 8 || w > 256 || !h || h > 256 || !n || n > MAX_FRAMES) return null;
  const size = (w / 8) * h, packed = fromBase64(text.slice(m[0].length)), bits = new Uint8Array(size * n);
  if (!packed) return null;
  let at = 0;
  for (let i = 0; i < packed.length;) {
    const c = packed[i++], run = c > 127, len = run ? c - 125 : c + 1;
    if (at + len > bits.length || i + (run ? 1 : len) > packed.length) return null;
    if (run) bits.fill(packed[i++], at, at + len); else { bits.set(packed.subarray(i, i + len), at); i += len; }
    at += len;
  }
  if (at !== bits.length) return null;
  for (let i = size; i < bits.length; i++) bits[i] ^= bits[i - size];
  return { w, h, n, bits };
}
const KEEP = 32;
const unpacked = new Map<string, Frames | null>();
/** The frames a setting holds, or null when it holds none. The last few are remembered: a preview asks for them again with every frame. */
export function unpackFrames(text: string): Frames | null {
  let f = unpacked.get(text);
  if (f === undefined) {
    f = unpack(text);
    if (unpacked.size >= KEEP) unpacked.delete(unpacked.keys().next().value!);
    unpacked.set(text, f);
  }
  return f;
}

// ---- From a file ----

const tag = (b: Uint8Array, at = 0): string => String.fromCharCode(b[at] ?? 0, b[at + 1] ?? 0);
/** Whether a file is a picture this can try to read, by how it begins. */
export const isPictureFile = (b: Uint8Array): boolean => tag(b) === 'BM' || tag(b) === 'P4' || tag(b) === 'P1';

/** One image in a file: its size, whether a dot is lit, and where the next one would begin. */
interface Image { w: number; h: number; lit: (x: number, y: number) => boolean; end: number }

function bmpAt(b: Uint8Array, at: number): Image {
  const d = new DataView(b.buffer, b.byteOffset + at, b.length - at);
  if (d.byteLength < 54 || d.getUint32(14, true) < 40) throw new Error('is a kind of BMP Hiltwright can’t read. Save it again as a 1-bit or 24-bit BMP.');
  const start = d.getUint32(10, true), head = d.getUint32(14, true), w = d.getInt32(18, true), tall = d.getInt32(22, true), h = Math.abs(tall), depth = d.getUint16(28, true), packing = d.getUint32(30, true);
  const masked = (packing === 3 || packing === 6) && (depth === 16 || depth === 32);
  if (packing && !masked) throw new Error('is a compressed BMP. Save it again without compression.');
  if (![1, 4, 8, 16, 24, 32].includes(depth) || w < 1) throw new Error('is a kind of BMP Hiltwright can’t read. Save it again as a 1-bit or 24-bit BMP.');
  const row = Math.ceil((w * depth) / 32) * 4, need = start + row * h;
  if (need > d.byteLength || (masked && d.byteLength < 66)) throw new Error('is cut short.');
  const byte = (x: number, y: number) => start + (tall > 0 ? h - 1 - y : y) * row + Math.floor((x * depth) / 8);
  const bright = (red: number, green: number, blue: number) => 0.299 * red + 0.587 * green + 0.114 * blue >= 128;
  let lit: Image['lit'];
  // ProffieOS plays only these, and takes a 0 for a lit dot whatever the colors say. Most are drawn black on white.
  if (depth === 1) lit = (x, y) => !((d.getUint8(byte(x, y)) >> (7 - (x & 7))) & 1);
  else if (depth <= 8) {
    const colors = 14 + head, used = Math.min(d.getUint32(46, true) || 2 ** depth, Math.floor((start - colors) / 4));
    const light = Array.from({ length: Math.max(0, used) }, (_, i) => bright(d.getUint8(colors + i * 4 + 2), d.getUint8(colors + i * 4 + 1), d.getUint8(colors + i * 4)));
    lit = (x, y) => { const v = d.getUint8(byte(x, y)); return !!light[depth === 8 ? v : x & 1 ? v & 15 : v >> 4]; };
  } else if (depth === 24) lit = (x, y) => { const i = byte(x, y); return bright(d.getUint8(i + 2), d.getUint8(i + 1), d.getUint8(i)); };
  else {
    const masks = masked ? [54, 58, 62].map((i) => d.getUint32(i, true)) : depth === 16 ? [0x7c00, 0x3e0, 0x1f] : [0xff0000, 0xff00, 0xff];
    const part = (v: number, mask: number) => { const low = (mask & -mask) >>> 0; return mask ? ((((v & mask) >>> 0) / low) * 255) / (mask / low) : 0; };
    lit = (x, y) => { const i = byte(x, y), v = depth === 16 ? d.getUint16(i, true) : d.getUint32(i, true); return bright(part(v, masks[0]), part(v, masks[1]), part(v, masks[2])); };
  }
  return { w, h, lit, end: at + Math.max(need, d.getUint32(2, true)) };
}

function pbmAt(b: Uint8Array, at: number): Image {
  let i = at + 2;
  const space = (c: number) => c === 32 || (c >= 9 && c <= 13);
  const skip = () => { while (i < b.length && (space(b[i]) || b[i] === 35)) { if (b[i] === 35) while (i < b.length && b[i] !== 10) i++; else i++; } };
  const number = () => { skip(); let n = 0, any = false; while (b[i] >= 48 && b[i] <= 57 && n < 1e6) { n = n * 10 + b[i++] - 48; any = true; } if (!any) throw new Error('is a damaged PBM.'); return n; };
  const w = number(), h = number(), row = Math.ceil(w / 8);
  if (tag(b, at) === 'P4') {
    const start = i + 1;
    if (start + row * h > b.length) throw new Error('is cut short.');
    return { w, h, lit: (x, y) => !((b[start + y * row + (x >> 3)] >> (7 - (x & 7))) & 1), end: start + row * h };
  }
  // P1 is the same as text: a 0 or a 1 for each dot.
  if (w * h > b.length) throw new Error('is cut short.');
  const dots = new Uint8Array(w * h);
  for (let k = 0; k < dots.length; k++) { skip(); if (b[i] !== 48 && b[i] !== 49) throw new Error('is cut short.'); dots[k] = b[i++] - 48; }
  skip();
  return { w, h, lit: (x, y) => !dots[y * w + x], end: i };
}

/** The frames in a BMP or a PBM made for a screen, and whether it loops. Throws with the end of a sentence that opens with the file's name. */
export function readPicture(b: Uint8Array, screen: ScreenSize): { frames: Frames; play: 'loop' | 'once' } {
  const kind = tag(b), read = kind === 'BM' ? bmpAt : pbmAt, size = (screen.w / 8) * screen.h;
  const found: Uint8Array[] = [];
  let tall = false;
  for (let at = 0; !tall && at < b.length && tag(b, at) === kind;) {
    const image = read(b, at), n = Math.floor(image.h / screen.h);
    if (image.w !== screen.w || !n) throw new Error(`is ${image.w} × ${image.h}. A picture for this display is ${screen.w} wide and ${screen.h} tall, or taller with its frames one below another.`);
    if (found.length + n > MAX_FRAMES) throw new Error(`has more than ${MAX_FRAMES} frames, which is the most a visualizer can show.`);
    for (let f = 0; f < n; f++) {
      const bits = new Uint8Array(size);
      for (let y = 0; y < screen.h; y++) for (let x = 0; x < screen.w; x++) if (image.lit(x, f * screen.h + y)) bits[(y * screen.w) / 8 + (x >> 3)] |= 128 >> (x & 7);
      found.push(bits);
    }
    tall = n > 1; at = image.end;
  }
  const bits = new Uint8Array(size * found.length);
  found.forEach((f, i) => bits.set(f, i * size));
  return { frames: { w: screen.w, h: screen.h, n: found.length, bits }, play: !tall && found.length > 1 ? 'once' : 'loop' };
}
