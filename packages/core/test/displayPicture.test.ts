import { describe, expect, it } from 'vitest';
import { STARTER_VISUALIZERS, bmpFile, cleanVisualizer, drawVisualizer, frameCount, isPictureFile, monoFrame, pbmFile, pictureVisualizer, placeImportedVisualizers, type Visualizer } from '../src';
import { MAX_FRAMES, packFrames, readPicture, unpackFrames } from '../src/display/picture';
import { chance } from '../src/display/pen';

const OLED = { w: 128, h: 32 };
const ours = (id: string) => STARTER_VISUALIZERS.find((v) => v.id === `hwv_${id}`)!;
const frames = (v: Visualizer, fps: number) => Array.from({ length: frameCount(v, fps) }, (_, i) => Buffer.from(monoFrame(v, OLED, fps, i)).toString('hex'));
const join = (...parts: (string | Uint8Array)[]) => Uint8Array.from(parts.flatMap((p) => [...(typeof p === 'string' ? Buffer.from(p, 'latin1') : p)]));

/** A dot of a test picture: a diagonal that moves along by a dot with each frame. */
const dot = (x: number, y: number) => (x + (y % 32) + Math.floor(y / 32)) % 7 === 0;
/** A BMP of that picture in any depth. `paint` gives a dot's value; the palette or the masks follow the header. */
function bmp(depth: number, h: number, paint: (lit: boolean) => number, { extra = [] as number[], packing = 0, down = false, w = 128 } = {}): Uint8Array {
  const row = Math.ceil((w * depth) / 32) * 4, start = 54 + extra.length * 4, out = new Uint8Array(start + row * h), d = new DataView(out.buffer);
  out.set([66, 77]); d.setUint32(2, out.length, true); d.setUint32(10, start, true); d.setUint32(14, 40, true); d.setInt32(18, w, true); d.setInt32(22, down ? -h : h, true);
  d.setUint16(26, 1, true); d.setUint16(28, depth, true); d.setUint32(30, packing, true); if (depth <= 8) d.setUint32(46, extra.length, true);
  extra.forEach((v, i) => d.setUint32(54 + i * 4, v, true));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = paint(dot(x, y)), at = start + (down ? y : h - 1 - y) * row;
    if (depth < 8) out[at + Math.floor((x * depth) / 8)] |= v << (8 - depth - ((x * depth) % 8));
    else for (let k = 0; k < depth / 8; k++) out[at + (x * depth) / 8 + k] = (v >>> (8 * k)) & 255;
  }
  return out;
}
/** How many dots of what was read are not the picture's. */
const wrong = (f: Uint8Array, n: number) => {
  const got = readPicture(f, OLED).frames;
  expect([got.w, got.h, got.n]).toEqual([128, 32, n]);
  let bad = 0;
  for (let y = 0; y < 32 * n; y++) for (let x = 0; x < 128; x++) if (!!((got.bits[y * 16 + (x >> 3)] >> (7 - (x & 7))) & 1) !== dot(x, y)) bad++;
  return bad;
};
const BLACK = 0, WHITE = 0xffffff;

describe('frames kept as text', () => {
  it('come back exactly: none lit, all lit, noise, and a long run', () => {
    for (const [n, fill] of [[1, () => 0], [3, () => 255], [MAX_FRAMES, (i: number) => Math.floor(chance(5, i) * 256)], [40, (i: number) => (i % 512 < 20 ? i % 251 : 0)], [2, (i: number) => (i % 5 < 2 ? 7 : i % 256)]] as const) {
      const f = { w: 128, h: 32, n, bits: Uint8Array.from({ length: 512 * n }, (_, i) => fill(i)) };
      expect(unpackFrames(packFrames(f))).toEqual(f);
    }
  });

  it('are refused when damaged, rather than shown in part', () => {
    const good = packFrames({ w: 128, h: 32, n: 2, bits: Uint8Array.from({ length: 1024 }, (_, i) => i % 256) });
    expect(unpackFrames(good)).not.toBeNull();
    for (const bad of ['', 'x', good.slice(0, -4), `${good}AAAA`, good.replace('x2:', 'x3:'), good.replace('128x', '127x'), good.replace('x2:', 'x999:'), good.replace('x2:', 'x0:'), good.slice(0, -1) + '!']) expect(unpackFrames(bad), bad.slice(0, 20)).toBeNull();
  });
});

describe('a BMP or a PBM read back', () => {
  it('is the picture we exported, dot for dot', () => {
    for (const id of ['hum', 'embers', 'ignite', 'shuffle']) for (const fps of [8, 15, 24]) {
      const v = ours(id), want = frames(v, fps);
      const fromPbm = pictureVisualizer(pbmFile(v, OLED, fps), `${v.name}.pbm`, OLED, fps), fromBmp = pictureVisualizer(bmpFile(v, OLED, fps), `${v.name}.bmp`, OLED, fps);
      expect([fromPbm.visualizer.play, fromBmp.visualizer.play]).toEqual([v.play, 'loop']);
      for (const got of [fromPbm, fromBmp]) {
        expect(frames(got.visualizer, fps)).toEqual(want);
        expect(got).toMatchObject({ frames: want.length, shown: want.length });
        expect(cleanVisualizer(got.visualizer)).toEqual(got.visualizer);
      }
    }
  });

  it('takes a 0 for lit in a 1-bit BMP whatever its colors say, as ProffieOS does', () => {
    for (const extra of [[BLACK, WHITE], [WHITE, BLACK]]) expect(wrong(bmp(1, 96, (lit) => (lit ? 0 : 1), { extra }), 3)).toBe(0);
  });

  it('takes a light color for lit in the kinds a saber cannot play', () => {
    expect(wrong(bmp(4, 64, (lit) => (lit ? 2 : 1), { extra: [WHITE, 0x202020, 0xffff00] }), 2)).toBe(0);
    expect(wrong(bmp(8, 64, (lit) => (lit ? 0 : 1), { extra: [0x00ff00, 0x0000ff] }), 2)).toBe(0);
    expect(wrong(bmp(24, 64, (lit) => (lit ? 0xf0f0f0 : 0x300000)), 2)).toBe(0);
    expect(wrong(bmp(32, 64, (lit) => (lit ? WHITE : BLACK)), 2)).toBe(0);
    expect(wrong(bmp(16, 64, (lit) => (lit ? 0xffff : 0x0010), { extra: [0xf800, 0x7e0, 0x1f], packing: 3 }), 2)).toBe(0);
    expect(wrong(bmp(32, 64, (lit) => (lit ? 0xffffff00 : 0x000000ff), { extra: [0xff000000, 0xff0000, 0xff00], packing: 3 }), 2)).toBe(0);
  });

  it('reads one stored from the top down, and a PBM written as text or with a comment', () => {
    expect(wrong(bmp(24, 64, (lit) => (lit ? WHITE : BLACK), { down: true }), 2)).toBe(0);
    const bits = Uint8Array.from({ length: 1024 }, (_, i) => { let b = 0; for (let k = 0; k < 8; k++) if (!dot((i % 16) * 8 + k, i >> 4)) b |= 128 >> k; return b; });
    expect(wrong(join('P4\n# Made by hand\n128 64\n', bits), 2)).toBe(0);
    expect(wrong(join('P1\n# as text\n128 64\n', Array.from({ length: 64 }, (_, y) => Array.from({ length: 128 }, (_, x) => (dot(x, y) ? '0' : '1')).join('')).join('\n')), 2)).toBe(0);
  });

  it('plays a run of whole images once, a BMP’s too, and leaves out rows that are not a whole frame', () => {
    const one = bmp(1, 32, (lit) => (lit ? 0 : 1), { extra: [BLACK, WHITE] });
    expect(readPicture(join(one, one, one), OLED)).toMatchObject({ play: 'once', frames: { n: 3 } });
    expect(readPicture(one, OLED)).toMatchObject({ play: 'loop', frames: { n: 1 } });
    expect(wrong(bmp(1, 75, (lit) => (lit ? 0 : 1), { extra: [BLACK, WHITE] }), 2)).toBe(0);
  });

  it('says what is wrong with one it cannot use', () => {
    const why = (b: Uint8Array) => { try { readPicture(b, OLED); return ''; } catch (e) { return (e as Error).message; } };
    const fine = bmp(1, 64, () => 1, { extra: [BLACK, WHITE] });
    expect(why(bmp(1, 64, () => 1, { extra: [BLACK, WHITE], w: 64 }))).toContain('is 64 × 64. A picture for this display is 128 wide and 32 tall');
    expect(why(bmp(1, 16, () => 1, { extra: [BLACK, WHITE] }))).toContain('is 128 × 16');
    expect(why(fine.slice(0, -1))).toBe('is cut short.');
    expect(why(join('P4\n128 32\n', new Uint8Array(511)))).toBe('is cut short.');
    expect(why(join('P4\nwide'))).toBe('is a damaged PBM.');
    expect(why(bmp(8, 32, () => 0, { extra: [BLACK], packing: 1 }))).toContain('compressed');
    expect(why(join('BM'))).toContain('can’t read');
    expect(why(join('P4\n128 9248\n', new Uint8Array(16 * 9248)))).toContain(`more than ${MAX_FRAMES} frames`);
    for (let cut = 2; cut < 62; cut++) expect(why(fine.slice(0, cut)), `${cut}`).not.toBe('');
    expect([fine, join('P1'), join('P4'), join('{"format"'), join('P6\n'), join('')].map(isPictureFile)).toEqual([true, true, true, false, false, false]);
  });
});

describe('a picture as a visualizer', () => {
  const file = (n: number) => bmp(1, 32 * n, (lit) => (lit ? 0 : 1), { extra: [BLACK, WHITE] });
  const named = (path: string) => { const { name, id, for: f } = pictureVisualizer(file(2), path, OLED, 15).visualizer; return [name, id, f]; };

  it('is named after its file, or after the moment and the font for one of ProffieOS’s own names', () => {
    expect(named('C:\\Users\\me\\Downloads\\oled.bmp')).toEqual(['Oled', 'viz_oled', []]);
    expect(named('/home/me/my__reactor v2.pbm')).toEqual(['My reactor v2', 'viz_my_reactor_v2', []]);
    expect(named('D:\\Slave1\\font.bmp')).toEqual(['Preset change, Slave1', 'viz_font', ['font']]);
    expect(named('on2.bmp')).toEqual(['Blade on', 'viz_on2', ['on']]);
    expect(named('❤.bmp')).toEqual(['❤', 'viz_picture', []]);
    for (const p of ['.bmp', `${'long name '.repeat(20)}.bmp`, '___.bmp']) { const v = pictureVisualizer(file(2), p, OLED, 15).visualizer; expect(cleanVisualizer(v), p).toEqual(v); }
  });

  it('plays faster and says so when there are more frames than it has time for', () => {
    expect(pictureVisualizer(file(176), 'a.bmp', OLED, 15)).toMatchObject({ frames: 176, shown: 176, visualizer: { seconds: 11.73 } });
    expect(pictureVisualizer(file(176), 'a.bmp', OLED, 8)).toMatchObject({ frames: 176, shown: 96, visualizer: { seconds: 12 } });
  });

  it('is skipped when it is here already, and kept beside a different one of the same name', () => {
    const a = pictureVisualizer(file(2), 'on.bmp', OLED, 15).visualizer, b = pictureVisualizer(file(3), 'on.bmp', OLED, 15).visualizer;
    expect(placeImportedVisualizers([a], [a])).toEqual({ add: [], same: 1 });
    expect(placeImportedVisualizers([b], [a]).add).toEqual([{ ...b, id: 'viz_on_2', name: 'Blade on (2)' }]);
  });

  it('can swap lit and dark, take any box, and have elements over it', () => {
    const v = pictureVisualizer(file(2), 'a.bmp', OLED, 15).visualizer, e = v.elements[0];
    const plain = drawVisualizer(v, OLED, 0), swapped = drawVisualizer({ elements: [{ ...e, set: { ...e.set, swap: true } }] }, OLED, 0);
    expect(plain.every((b, i) => b + swapped[i] === 1)).toBe(true);
    const half = drawVisualizer({ elements: [{ ...e, box: [50, 0, 50, 50] }] }, OLED, 0);
    expect(half.some((b, i) => b > 0 && (i % 128 < 64 || i >= 16 * 128))).toBe(false);
    expect(half.some((b) => b > 0)).toBe(true);
    expect(drawVisualizer({ elements: [e, { id: 'b', kind: 'shape', box: [0, 0, 100, 100], blend: 'invert' }] }, OLED, 0)).not.toEqual(plain);
  });

  it('is damaged without its frames', () => {
    const v = pictureVisualizer(file(2), 'a.bmp', OLED, 15).visualizer;
    for (const set of [undefined, {}, { frames: 'nonsense' }, { frames: 5 }]) expect(cleanVisualizer({ ...v, elements: [{ ...v.elements[0], set }] })).toBeNull();
  });
});
