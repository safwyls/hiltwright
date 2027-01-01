// What the Visualizer editor does to a visualizer (visualizerEdit.ts): elements added, moved and timed, and undo.
// The pages themselves are in ui/displayScreens.test.tsx.

import { describe, expect, it } from 'vitest';
import { ELEMENTS, MAX_ELEMENTS, boxPixels, cleanVisualizer, drawVisualizer, type VizElement, type Visualizer } from '@hiltwright/core';
import {
  SPOTS, addElement, around, change, changeBoxes, changeElement, changeSetting, copyElements, dragBox, dragBoxes, dragSpan, dragSpans, groupElements, groupOf, leaveGroup, middleOf, moveElements, movedBoxes, movedWith, putAt, redo, removeElements, sizeTurned,
  startHistory, turnElements, turnedBox, turnedBy, undo, ungroupElements,
} from '../src/renderer/src/visualizerEdit';

const blank: Visualizer = { id: 'viz_a', name: 'A', by: '', about: '', play: 'loop', seconds: 2, for: [], elements: [] };
const ids = (v: Visualizer) => v.elements.map((e) => e.id);
const three = () => ['wave', 'text', 'wave'].reduce((v, k) => addElement(v, k)!.v, blank);

describe('elements', () => {
  it('adds each kind on top, with an id of its own and its usual box, in a form that can be saved', () => {
    const v = three();
    expect(ids(v)).toEqual(['wave1', 'text1', 'wave2']);
    for (const k of ELEMENTS) expect(cleanVisualizer(addElement(blank, k.id)!.v)?.elements[0], k.id).toEqual({ id: `${k.id}1`, kind: k.id, box: k.box });
    expect(addElement(blank, 'nothing like it')).toBeNull();
  });

  it('never gives an id twice, and stops at the most a visualizer holds', () => {
    let v = removeElements(three(), ['wave1']);
    v = addElement(v, 'wave')!.v;
    expect(new Set(ids(v)).size).toBe(3);
    while (v.elements.length < MAX_ELEMENTS) v = addElement(v, 'rings')!.v;
    expect(addElement(v, 'rings')).toBeNull();
    expect(copyElements(v, [v.elements[0].id])).toBeNull();
    expect(cleanVisualizer(v)).not.toBeNull();
  });

  it('copies one just above itself, and changes only the one asked for', () => {
    const c = copyElements(three(), ['text1'])!;
    expect(ids(c.v)).toEqual(['wave1', 'text1', 'text2', 'wave2']);
    const v = changeSetting(c.v, 'text2', 'text', 'HELLO');
    expect(v.elements.map((e) => e.set?.text)).toEqual([undefined, undefined, 'HELLO', undefined]);
    expect(changeElement(v, 'text2', { hidden: true }).elements[2].hidden).toBe(true);
    expect('hidden' in changeElement(changeElement(v, 'text2', { hidden: true }), 'text2', { hidden: undefined }).elements[2]).toBe(false);
  });

  it('moves one up or down, and no further than the ends', () => {
    expect(ids(moveElements(three(), ['wave1'], 1))).toEqual(['text1', 'wave1', 'wave2']);
    const v = three();
    expect(moveElements(v, ['wave1'], -1)).toBe(v);
    expect(moveElements(v, ['wave2'], 1)).toBe(v);
  });

  it('copies several in their order above the topmost of them, or none when they do not all fit', () => {
    const c = copyElements(addElement(three(), 'rings')!.v, ['wave2', 'wave1'])!;
    expect(ids(c.v)).toEqual(['wave1', 'text1', 'wave2', 'wave3', 'wave4', 'rings1']);
    expect(c.ids).toEqual(['wave3', 'wave4']);
    let v = three();
    while (v.elements.length < MAX_ELEMENTS - 1) v = addElement(v, 'rings')!.v;
    expect(copyElements(v, ['wave1', 'wave2'])).toBeNull();
    expect(copyElements(v, ['wave1'])).not.toBeNull();
  });

  it('moves several one place and keeps them as far apart as they were', () => {
    const v = addElement(addElement(three(), 'rings')!.v, 'bars')!.v;
    expect(ids(v)).toEqual(['wave1', 'text1', 'wave2', 'rings1', 'bars1']);
    expect(ids(moveElements(v, ['wave1', 'wave2'], 1))).toEqual(['text1', 'wave1', 'rings1', 'wave2', 'bars1']);
    expect(ids(moveElements(v, ['text1', 'wave2'], 1))).toEqual(['wave1', 'rings1', 'text1', 'wave2', 'bars1']);
    expect(ids(moveElements(v, ['text1', 'wave2'], -1))).toEqual(['text1', 'wave2', 'wave1', 'rings1', 'bars1']);
    // One at the end holds the rest.
    expect(moveElements(v, ['wave1', 'rings1'], -1)).toBe(v);
    expect(moveElements(v, ['text1', 'bars1'], 1)).toBe(v);
  });
});

describe('undo', () => {
  const named = (name: string): Visualizer => ({ ...blank, name });
  it('takes a slider or a field back in one step, and two separate changes in two', () => {
    let h = startHistory(blank);
    h = change(h, named('B'), 'name', 0); h = change(h, named('Bo'), 'name', 300); h = change(h, named('Bob'), 'name', 600);
    h = change(h, { ...h.now, seconds: 5 }, 'seconds', 700);
    h = change(h, { ...h.now, seconds: 6 }, 'seconds', 5000);
    expect(h.past).toHaveLength(3);
    h = undo(undo(h));
    expect(h.now).toMatchObject({ name: 'Bob', seconds: 2 });
    expect(undo(h).now).toBe(blank);
    expect(undo(undo(h)).now).toBe(blank);
    expect(redo(redo(h)).now).toMatchObject({ name: 'Bob', seconds: 6 });
  });

  it('takes a whole drag back in one step however long it lasted, and the next drag in another', () => {
    let h = startHistory(blank);
    for (let i = 1; i <= 5; i++) h = change(h, named(`first ${i}`), 'drag1', i * 3000);
    h = change(h, named('second'), 'drag2', 15500);
    expect(undo(h).now.name).toBe('first 5');
    expect(undo(undo(h)).now).toBe(blank);
  });

  it('drops what was undone once something else is changed', () => {
    const h = change(undo(change(startHistory(blank), named('B'))), named('C'));
    expect(redo(h)).toBe(h);
    expect(h.now.name).toBe('C');
  });
});

describe('dragging a box', () => {
  it('moves without changing size, and always leaves some on the screen to take hold of', () => {
    expect(dragBox([10, 20, 30, 40], 'move', 5, -5)).toEqual([15, 15, 30, 40]);
    expect(dragBox([10, 20, 30, 40], 'move', 500, 500)).toEqual([97, 90, 30, 40]);
    expect(dragBox([10, 20, 30, 40], 'move', -500, -500)).toEqual([-27, -30, 30, 40]);
  });

  it('moves only the edge that is held, and never turns a box inside out', () => {
    expect(dragBox([10, 20, 30, 40], 'e', 10, 99)).toEqual([10, 20, 40, 40]);
    expect(dragBox([10, 20, 30, 40], 'n', 99, 10)).toEqual([10, 30, 30, 30]);
    expect(dragBox([10, 20, 30, 40], 'nw', -10, -10)).toEqual([0, 10, 40, 50]);
    expect(dragBox([10, 20, 30, 40], 'w', 500, 0)).toEqual([37, 20, 3, 40]);
    expect(dragBox([10, 20, 30, 40], 's', 0, -500)).toEqual([10, 20, 30, 10]);
  });

  it('catches on the edges and the middle of the screen', () => {
    expect(dragBox([10, 20, 30, 40], 'move', -9, 9, [2, 2])).toEqual([0, 30, 30, 40]);
    expect(dragBox([10, 20, 30, 40], 'move', 24, 0, [2, 2])).toEqual([35, 20, 30, 40]);
    expect(dragBox([10, 20, 30, 40], 'e', 59, 0, [2, 2])).toEqual([10, 20, 90, 40]);
    expect(dragBox([10, 20, 30, 40], 'e', 59, 0)).toEqual([10, 20, 89, 40]);
  });

  it('keeps a pixel a pixel over a hundred small steps', () => {
    let box: [number, number, number, number] = [0, 0, 20, 20];
    for (let i = 0; i < 60; i++) box = dragBox(box, 'move', 100 / 128, 0);
    expect(Math.round((box[0] / 100) * 128)).toBe(60);
  });
});

describe('dragging several boxes', () => {
  type Box = [number, number, number, number];
  const S = { w: 128, h: 32 }, DOT = [100 / S.w, 100 / S.h] as const;
  /** The dots they are seen on. Nought is added because -0, which rounding can give, is the same dot. */
  const at = (boxes: Box[]) => boxes.map((b) => { const p = boxPixels(b, S); return { ...p, x: p.x + 0, y: p.y + 0 }; });

  it('moves them all by the same whole number of dots, whatever part of a dot each of them is on', () => {
    // Typed, dragged and centred boxes: these round to their dots in different places.
    const boxes: Box[] = [[10.16, 20.3, 30, 40], [37.109375, 1.5625, 26, 50], [33.3333, 47.77, 11.1, 9.9]], from = at(boxes);
    for (let i = 0; i < 400; i++) {
      const dx = Math.sin(i) * 25, dy = Math.cos(i * 1.7) * 30, to = at(dragBoxes(boxes, dx, dy, DOT)), x = to[0].x - from[0].x, y = to[0].y - from[0].y;
      expect(to, `${dx} ${dy}`).toEqual(from.map((b) => ({ ...b, x: b.x + x, y: b.y + y })));
      expect(Math.abs(x * DOT[0] - dx)).toBeLessThanOrEqual(DOT[0] / 2 + 1e-9);
    }
    let walked = boxes;
    for (let i = 0; i < 20; i++) walked = dragBoxes(walked, DOT[0], DOT[1] * (i % 2 ? 1 : -1), DOT);
    expect(at(walked)).toEqual(from.map((b) => ({ ...b, x: b.x + 20 })));
  });

  it('catches on the screen with the box around them all', () => {
    const boxes: Box[] = [[12.5, 25, 12.5, 25], [50, 50, 25, 25]];
    expect(around(boxes)).toEqual([12.5, 25, 62.5, 50]);
    // Near the left edge, and with its middle near the screen's.
    expect(dragBoxes(boxes, -11.7, 0, DOT, [2, 2])[0][0]).toBe(0);
    expect(dragBoxes(boxes, -11.7, 0, DOT)[0][0]).toBeCloseTo(0.78125, 6);
    expect(around(dragBoxes(boxes, 5.5, 0, DOT, [2, 2]))[0]).toBe(18.75);
  });

  it('stops them all where the first would be lost off the screen, and lets one that is off it come back', () => {
    const boxes: Box[] = [[0, 0, 10, 50], [70, 0, 20, 50]];
    const right = dragBoxes(boxes, 500, 0, DOT), left = dragBoxes(boxes, -500, 0, DOT);
    expect(right[1][0] - right[0][0]).toBe(70); expect(left[1][0] - left[0][0]).toBe(70);
    expect(right[1][0]).toBeLessThanOrEqual(97); expect(right[1][0]).toBeGreaterThan(95);
    expect(left[0][0]).toBeGreaterThanOrEqual(-7); expect(left[0][0]).toBeLessThan(-5);
    const off: Box[] = [[120, 0, 10, 50], [10, 0, 10, 50]];
    expect(dragBoxes(off, 20, 0, DOT)).toEqual(off);
    expect(dragBoxes(off, -12.5, 0, DOT).map((b) => b[0])).toEqual([107.5, -2.5]);
  });

  it('puts one, or several as one, against each edge of the screen and in its middle', () => {
    const one: Box = [10.16, 20.3, 30, 40];
    expect(SPOTS.map((s) => putAt([one], s.id, DOT)[0])).toEqual([[35, 20.3, 30, 40], [10.16, 30, 30, 40], [0, 20.3, 30, 40], [70, 20.3, 30, 40], [10.16, 0, 30, 40], [10.16, 60, 30, 40]]);
    // The first box starts halfway between two dots, where a shift that is only rounded comes out a dot short.
    const boxes: Box[] = [[8.203125, 20.3125, 25, 25], [37.109375, 32.9, 30.3, 31.7]], from = at(boxes);
    const edges = (b: { x: number; y: number; w: number; h: number }[]) => ({ left: Math.min(...b.map((p) => p.x)), right: S.w - Math.max(...b.map((p) => p.x + p.w)), top: Math.min(...b.map((p) => p.y)), bottom: S.h - Math.max(...b.map((p) => p.y + p.h)) });
    for (const { id } of SPOTS) {
      const to = at(putAt(boxes, id, DOT)), e = edges(to), x = to[0].x - from[0].x, y = to[0].y - from[0].y;
      expect(to, id).toEqual(from.map((b) => ({ ...b, x: b.x + x, y: b.y + y })));
      if (id === 'across') expect(Math.abs(e.left - e.right)).toBeLessThanOrEqual(1);
      else if (id === 'down') expect(Math.abs(e.top - e.bottom)).toBeLessThanOrEqual(1);
      else expect(e[id], id).toBe(0);
      // Never both ways at once.
      expect(id === 'across' || id === 'left' || id === 'right' ? y : x, id).toBe(0);
    }
  });

  it('changes only the boxes it is given', () => {
    const v = three(), next = changeBoxes(v, new Map([['text1', [1, 2, 30, 40] as Box]]));
    expect(next.elements[1].box).toEqual([1, 2, 30, 40]);
    expect([next.elements[0], next.elements[2]]).toEqual([v.elements[0], v.elements[2]]);
  });
});

describe('turning', () => {
  type Box = VizElement['box'];
  const DOT = [100 / 128, 100 / 32] as const;
  const el = (id: string, box: Box, turn?: number): VizElement => ({ id, kind: 'shape', box, ...(turn ? { turn } : {}) });
  /** Where a corner of a turned box is, in dots: -1 or 1 across and down, as the box is upright. */
  const corner = ({ box: [x, y, w, h], turn = 0 }: VizElement, sx: number, sy: number) => {
    const a = (turn * Math.PI) / 180, dx = (sx * w) / 2 / DOT[0], dy = (sy * h) / 2 / DOT[1];
    return [(x + w / 2) / DOT[0] + dx * Math.cos(a) - dy * Math.sin(a), (y + h / 2) / DOT[1] + dx * Math.sin(a) + dy * Math.cos(a)];
  };
  const near = (a: number[], b: number[], what: string) => a.forEach((n, i) => expect(Math.abs(n - b[i]), what).toBeLessThan(0.05));

  it('knows what a turned box takes up on the screen', () => {
    const box: Box = [25, 25, 50, 50]; // 64 x 16 dots
    expect(turnedBox(box, undefined, DOT)).toEqual(box);
    expect(turnedBox(box, 180, DOT)).toEqual(box);
    expect(turnedBox(box, 90, DOT)).toEqual([43.75, -50, 12.5, 200]);
    const slant = turnedBox(box, 45, DOT);
    expect([slant[2] / DOT[0], slant[3] / DOT[1]].map((n) => Math.round(n * 100) / 100)).toEqual([56.57, 56.57]);
  });

  it('places one by what is seen of it, and leaves its size alone', () => {
    const e = el('a', [10, 25, 50, 50], 90);
    const to = movedBoxes([e], DOT, (seen) => putAt(seen, 'left', DOT)).get('a')!;
    expect(turnedBox(to, 90, DOT)[0]).toBeCloseTo(0, 6);
    expect(to.slice(2)).toEqual([50, 50]);
  });

  it('sizes a turned one along its own sides, and the side across from the grip stays where it is', () => {
    for (let turn = 5; turn < 360; turn += 35) {
      const from = el('a', [30, 20, 40, 60], turn), a = (turn * Math.PI) / 180;
      // Pulled ten dots straight out of its right side, as it is turned.
      const wide = { ...from, box: sizeTurned(from.box, turn, 'e', 10 * Math.cos(a) * DOT[0], 10 * Math.sin(a) * DOT[1], DOT) };
      expect(wide.box[2] / DOT[0]).toBeCloseTo(40 / DOT[0] + 10, 1);
      expect(wide.box[3]).toBeCloseTo(60, 1);
      for (const y of [-1, 1]) near(corner(wide, -1, y), corner(from, -1, y), `${turn}`);
      const both = { ...from, box: sizeTurned(from.box, turn, 'nw', -7, 11, DOT) };
      near(corner(both, 1, 1), corner(from, 1, 1), `${turn}`);
    }
  });

  it('turns several round the middle of them all, as if they were one picture, and back again', () => {
    const v: Visualizer = { ...blank, elements: [el('a', [10, 10, 20, 50], 20), el('b', [60, 40, 30, 30]), el('c', [0, 0, 5, 5])] }, from = v.elements.slice(0, 2);
    const to = turnElements(v, from, 65, DOT), middle = middleOf(from), apart = (e: readonly VizElement[]) => Math.hypot(...[0, 1].map((i) => corner(e[0], 0, 0)[i] - corner(e[1], 0, 0)[i]));
    expect(to.elements.map((e) => e.turn)).toEqual([85, 65, undefined]);
    expect(to.elements[2]).toBe(v.elements[2]);
    near([...middleOf(to.elements.slice(0, 2))], [...middle], 'the middle');
    expect(apart(to.elements)).toBeCloseTo(apart(v.elements), 2);
    const back = turnElements(to, to.elements.slice(0, 2), -65, DOT);
    expect(back.elements.map((e) => e.turn)).toEqual([20, undefined, undefined]);
    back.elements.forEach((e, i) => near(e.box, v.elements[i].box, e.id));
    // One alone turns in its place.
    expect(turnElements(v, [v.elements[0]], -20, DOT).elements[0]).toEqual({ ...v.elements[0], turn: undefined });
  });

  it('can be saved as it is, however far a turn puts a part of it from the screen', () => {
    const ends: Visualizer = { ...blank, elements: [el('a', [0, 0, 5, 20]), el('b', [95, 0, 5, 20])] };
    for (let by = 0; by < 360; by += 5) { const v = turnElements(ends, ends.elements, by, DOT); expect(cleanVisualizer(JSON.parse(JSON.stringify(v)))?.elements, `${by}`).toEqual(JSON.parse(JSON.stringify(v.elements))); }
  });

  it('follows a pointer round the middle in steps', () => {
    expect(turnedBy([0, 0], [0, -10], [10, 0])).toBe(90);
    // The other way may come out as the long way round, which ends at the same place.
    expect((turnedBy([0, 0], [0, -10], [-10, 0]) + 360) % 360).toBe(270);
    expect(turnedBy([5, 5], [5, 0], [5.5, 0])).toBe(5);
    expect(turnedBy([5, 5], [5, 0], [5.1, 0])).toBe(0);
  });

  it('flips a turned one as it is seen', () => {
    const v: Visualizer = { ...blank, elements: [{ ...el('a', [25, 0, 50, 100], 35), set: { form: 'right', pulse: 0 } }] }, S = { w: 128, h: 32 };
    const px = drawVisualizer(v, S, 0), across = drawVisualizer(changeSetting(v, 'a', 'flipx', true), S, 0), down = drawVisualizer(changeSetting(v, 'a', 'flipy', true), S, 0);
    let wrong = 0;
    for (let y = 0; y < 32; y++) for (let x = 0; x < 128; x++) wrong += Number(px[y * 128 + x] > 0 !== across[y * 128 + 127 - x] > 0) + Number(px[y * 128 + x] > 0 !== down[(31 - y) * 128 + x] > 0);
    // A dot whose middle is right on the edge may go either way.
    expect(wrong).toBeLessThanOrEqual(4);
    expect(changeSetting(v, 'a', 'solid', false).elements[0].turn).toBe(35);
  });
});

describe('groups', () => {
  const letters = (v: Visualizer) => v.elements.map((e) => e.group ?? '-').join('');
  const five = () => ['wave', 'text', 'rings', 'bars', 'shape'].reduce((v, k) => addElement(v, k)!.v, blank);

  it('joins what is chosen, which then always moves together, and takes it apart again', () => {
    const v = groupElements(five(), ['wave1', 'rings1']);
    expect(letters(v)).toBe('a-a--');
    expect(movedWith(v, ['rings1', 'bars1']).map((e) => e.id)).toEqual(['wave1', 'rings1', 'bars1']);
    expect([groupOf(v, ['rings1', 'wave1']), groupOf(v, ['wave1']), groupOf(v, ['wave1', 'rings1', 'bars1']), groupOf(v, []), groupOf(v, ['bars1'])]).toEqual(['a', null, null, null, null]);
    expect(letters(ungroupElements(v, ['rings1']))).toBe('-----');
    expect(ungroupElements(v, ['bars1'])).toBe(v);
    expect(groupElements(v, ['wave1', 'rings1'])).toBe(v);
    expect(groupElements(v, ['bars1'])).toBe(v);
    expect(cleanVisualizer(v)?.elements).toEqual(v.elements);
  });

  it('takes one out of its old group when it joins another, and never leaves a group of one', () => {
    const v = groupElements(groupElements(five(), ['wave1', 'text1', 'rings1']), ['bars1', 'shape1']);
    expect(letters(v)).toBe('aaabb');
    expect(letters(groupElements(v, ['rings1', 'bars1']))).toBe('aacc-');
    expect(letters(leaveGroup(v, 'text1'))).toBe('a-abb');
    expect(letters(leaveGroup(v, 'bars1'))).toBe('aaa--');
    expect(letters(removeElements(v, ['shape1']))).toBe('aaa-');
    expect(letters(removeElements(v, ['shape1', 'bars1']))).toBe('aaa');
  });

  it('copies a whole group as a group of its own, and a part of one on its own', () => {
    const v = groupElements(five(), ['wave1', 'text1', 'rings1']);
    expect(letters(copyElements(v, ['wave1', 'text1', 'rings1', 'shape1'])!.v)).toBe('aaa--bbb-');
    expect(letters(copyElements(v, ['wave1', 'text1'])!.v)).toBe('aa--a--');
  });
});

describe('dragging when an element shows', () => {
  it('moves it, or one end of it, inside the whole time', () => {
    expect(dragSpan([0.2, 0.5], 'move', 0.1)).toEqual([0.3, 0.6]);
    expect(dragSpan([0.2, 0.5], 'move', 9)).toEqual([0.7, 1]);
    expect(dragSpan([0.2, 0.5], 'from', -9)).toEqual([0, 0.5]);
    expect(dragSpan([0.2, 0.5], 'from', 9)).toEqual([0.48, 0.5]);
    expect(dragSpan([0.2, 0.5], 'to', -9)).toEqual([0.2, 0.22]);
  });
  it('says nothing for the whole time, which is how it is saved', () => {
    expect(dragSpan([0.2, 1], 'from', -1)).toBeUndefined();
  });
  it('moves several by the same time, until one meets an end, past any that show all the time', () => {
    expect(dragSpans([[0.1, 0.3], undefined, [0.5, 0.8]], 0.1)).toEqual([[0.2, 0.4], undefined, [0.6, 0.9]]);
    expect(dragSpans([[0.1, 0.3], [0.5, 0.8]], 9)).toEqual([[0.3, 0.5], [0.7, 1]]);
    expect(dragSpans([[0.1, 0.3], [0.5, 0.8]], -9)).toEqual([[0, 0.2], [0.4, 0.7]]);
    expect(dragSpans([undefined, undefined], 0.4)).toEqual([undefined, undefined]);
    // A time typed in seconds need not be a whole hundredth: it is never pushed past the end.
    for (const s of dragSpans([[1 / 3, 2 / 3], [0.5, 0.996]], 1)) expect(s![1]).toBeLessThanOrEqual(1);
  });
});
