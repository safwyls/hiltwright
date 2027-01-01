import { describe, expect, it } from 'vitest';
import {
  STARTER_VISUALIZERS, VISUALIZER_SHARE_FORMAT, bmpFile, cleanVisualizer, frameCount, makeVisualizerShare, monoFrame, monoLit, placeImportedVisualizers, readVisualizerShare,
  type Visualizer,
} from '../src';

const OLED = { w: 128, h: 32 };
const mine: Visualizer = {
  id: 'viz_watch', name: 'Night watch', by: 'Me', about: 'Two scanners.', play: 'loop', seconds: 2, for: ['on', 'idle'],
  elements: [
    { id: 'a', kind: 'scanner', box: [0, 0, 100, 100], set: { phase: 180 }, span: [0, 0.5] },
    { id: 'b', kind: 'text', box: [10, 20, 80, 60], set: { text: 'The Force' }, hidden: true },
  ],
};
const file = (...v: Visualizer[]): unknown => JSON.parse(JSON.stringify(makeVisualizerShare(v, '0.3.0', new Date('2026-12-31T00:00:00Z'))));

describe('a visualizers file (.hwviz)', () => {
  it('brings back all that the editor works with, ours and the owner’s', () => {
    const all = [mine, ...STARTER_VISUALIZERS], back = readVisualizerShare(file(...all));
    expect(back).toMatchObject({ from: '0.3.0', refused: 0 });
    expect(back.visualizers).toEqual(all.map((v) => cleanVisualizer(v)));
    expect(back.visualizers[0].elements).toEqual(mine.elements);
  });

  it('refuses what is not one, one from a newer Hiltwright, and an empty one', () => {
    for (const raw of [null, [], 'x', { format: 'hiltwright-styles', version: 1, visualizers: [mine] }]) expect(() => readVisualizerShare(raw)).toThrow('not a visualizers file');
    expect(() => readVisualizerShare({ format: VISUALIZER_SHARE_FORMAT, version: 2, visualizers: [mine] })).toThrow('newer Hiltwright');
    expect(() => readVisualizerShare({ format: VISUALIZER_SHARE_FORMAT, version: 1, visualizers: [] })).toThrow('holds no visualizers');
  });

  it('leaves out one that is damaged or has an element this Hiltwright lacks, and counts it', () => {
    const later = { ...mine, id: 'viz_later', elements: [{ id: 'a', kind: 'hologram', box: [0, 0, 100, 100] }] };
    const back = readVisualizerShare({ format: VISUALIZER_SHARE_FORMAT, version: 1, visualizers: [later, mine, { id: 1 }] });
    expect(back.visualizers.map((v) => v.id)).toEqual(['viz_watch']);
    expect(back.refused).toBe(2);
  });
});

describe('an imported visualizer', () => {
  it('is skipped when it is here already, under any id', () => {
    expect(placeImportedVisualizers([mine, { ...mine, id: 'viz_other' }], [mine])).toEqual({ add: [], same: 2 });
    expect(placeImportedVisualizers([mine, mine], [])).toEqual({ add: [mine], same: 1 });
    expect(placeImportedVisualizers(STARTER_VISUALIZERS, [])).toEqual({ add: [], same: STARTER_VISUALIZERS.length });
  });

  it('never replaces a different one with its id or its name, and is known again the next time', () => {
    const theirs = { ...mine, seconds: 3 };
    const { add, same } = placeImportedVisualizers([theirs], [mine]);
    expect(same).toBe(0);
    expect(add).toEqual([{ ...theirs, id: 'viz_watch_2', name: 'Night watch (2)' }]);
    expect(placeImportedVisualizers([theirs], [mine, ...add])).toEqual({ add: [], same: 1 });
  });

  it('comes in as the owner’s when it is one of ours from another version', () => {
    const [ours] = STARTER_VISUALIZERS, { add } = placeImportedVisualizers([{ ...ours, seconds: ours.seconds + 1 }], []);
    expect(add).toHaveLength(1);
    expect(add[0].id).toBe(ours.id.replace('hwv_', 'viz_'));
    expect(add[0].name).toBe(`${ours.name} (2)`);
  });

  it('keeps an id and a name in form however long they were', () => {
    const long = { ...mine, id: `viz_${'a'.repeat(57)}`, name: 'N'.repeat(80) };
    const { add } = placeImportedVisualizers([{ ...long, seconds: 3 }, { ...long, seconds: 4 }], [long]);
    expect(add.map((v) => cleanVisualizer(v))).toEqual(add);
    expect(new Set([long, ...add].map((v) => v.id)).size).toBe(3);
    expect(new Set([long, ...add].map((v) => v.name)).size).toBe(3);
  });
});

describe('a stacked BMP', () => {
  it('holds every frame as the preview draws it, the first on top, lit dots white', () => {
    const v = STARTER_VISUALIZERS.find((x) => x.id === 'hwv_scanner')!, fps = 10, n = frameCount(v, fps), b = bmpFile(v, OLED, fps), head = new DataView(b.buffer);
    expect(String.fromCharCode(b[0], b[1])).toBe('BM');
    expect(head.getUint32(2, true)).toBe(b.length);
    const start = head.getUint32(10, true), w = head.getInt32(18, true), h = head.getInt32(22, true);
    expect([w, h, head.getUint16(28, true), b.length - start]).toEqual([128, 32 * n, 1, 16 * 32 * n]);
    const white = (x: number, y: number) => { const at = start - 8 + 4 * ((b[start + (h - 1 - y) * 16 + (x >> 3)] >> (7 - (x & 7))) & 1); return b[at] === 255; };
    for (const i of [0, 1, n - 1]) {
      const bits = monoFrame(v, OLED, fps, i);
      let wrong = 0;
      for (let y = 0; y < 32; y++) for (let x = 0; x < 128; x++) if (white(x, i * 32 + y) !== monoLit(bits, 128, x, y)) wrong++;
      expect(wrong).toBe(0);
    }
  });
});
