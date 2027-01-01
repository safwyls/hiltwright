// What the Visualizer editor does to a visualizer: adding, moving and timing its elements, and undoing it. No React and
// no page here; VisualizerEditor.tsx draws it.

import { MAX_ELEMENTS, elementKind, type SettingValue, type VizElement, type Visualizer } from '@hiltwright/core';

// ---- undo ----

export interface History { past: Visualizer[]; now: Visualizer; future: Visualizer[]; last: { key: string; at: number } | null }
export const startHistory = (v: Visualizer): History => ({ past: [], now: v, future: [], last: null });
const KEEP = 100;
/** Changes of one thing this close together are one step back. */
const SAME_STEP_MS = 900;

/**
 * The next state. `key` names what is being changed (one slider, one field): more of the same soon after joins the last
 * step. A key that starts with "drag" is one drag, and joins however long it takes.
 */
export function change(h: History, next: Visualizer, key = '', at = Date.now()): History {
  if (next === h.now) return h;
  const joins = !!key && h.last?.key === key && (key.startsWith('drag') || at - h.last.at < SAME_STEP_MS);
  return { past: joins ? h.past : [...h.past, h.now].slice(-KEEP), now: next, future: [], last: key ? { key, at } : null };
}
export const undo = (h: History): History => (h.past.length ? { past: h.past.slice(0, -1), now: h.past[h.past.length - 1], future: [h.now, ...h.future], last: null } : h);
export const redo = (h: History): History => (h.future.length ? { past: [...h.past, h.now], now: h.future[0], future: h.future.slice(1), last: null } : h);

// ---- elements ----

const freeId = (v: Visualizer, kind: string): string => { for (let n = 1; ; n++) if (!v.elements.some((e) => e.id === `${kind}${n}`)) return `${kind}${n}`; };

/** The visualizer with one more element, on top of the rest; null when it is full. */
export function addElement(v: Visualizer, kindId: string): { v: Visualizer; id: string } | null {
  const kind = elementKind(kindId);
  if (!kind || v.elements.length >= MAX_ELEMENTS) return null;
  const id = freeId(v, kind.id);
  return { v: { ...v, elements: [...v.elements, { id, kind: kind.id, box: [...kind.box] as VizElement['box'] }] }, id };
}
/** Copies of these, in the same order, just above the topmost of them; null when there is no room for them all. */
export function copyElements(v: Visualizer, ids: readonly string[]): { v: Visualizer; ids: string[] } | null {
  const these = v.elements.filter((e) => ids.includes(e.id));
  if (!these.length || v.elements.length + these.length > MAX_ELEMENTS) return null;
  const above = v.elements.indexOf(these[these.length - 1]) + 1, made: string[] = [];
  const next = these.reduce((x, e, n) => {
    const id = freeId(x, e.kind);
    made.push(id);
    return { ...x, elements: [...x.elements.slice(0, above + n), { ...e, id }, ...x.elements.slice(above + n)] };
  }, v);
  return { v: next, ids: made };
}
export const removeElements = (v: Visualizer, ids: readonly string[]): Visualizer => ({ ...v, elements: v.elements.filter((e) => !ids.includes(e.id)) });
export const changeElement = (v: Visualizer, id: string, patch: Partial<VizElement>): Visualizer => ({
  ...v, elements: v.elements.map((e) => (e.id === id ? (Object.fromEntries(Object.entries({ ...e, ...patch }).filter(([, x]) => x !== undefined)) as unknown as VizElement) : e)),
});
export const changeSetting = (v: Visualizer, id: string, setting: string, value: SettingValue): Visualizer => changeElement(v, id, { set: { ...v.elements.find((e) => e.id === id)?.set, [setting]: value } });
/** All of these one place up (towards the top, drawn over the rest) or down. None of them moves once one is at the end. */
export function moveElements(v: Visualizer, ids: readonly string[], by: 1 | -1): Visualizer {
  const elements = [...v.elements], these = (i: number) => ids.includes(elements[i].id);
  if (!elements.some((_, i) => these(i)) || these(by > 0 ? elements.length - 1 : 0)) return v;
  // From the end they go towards, so that none steps over another of them.
  for (let n = 1; n < elements.length; n++) {
    const i = by > 0 ? elements.length - 1 - n : n;
    if (these(i)) [elements[i], elements[i + by]] = [elements[i + by], elements[i]];
  }
  return { ...v, elements };
}
/** New boxes for the elements named. */
export const changeBoxes = (v: Visualizer, boxes: ReadonlyMap<string, VizElement['box']>): Visualizer => ({ ...v, elements: v.elements.map((e) => { const box = boxes.get(e.id); return box ? { ...e, box } : e; }) });

// ---- boxes, in percent of the screen ----

/** Which part of a box is held: all of it, or the edges named. */
export type Grip = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
type Box = VizElement['box'];
const round = (n: number) => Math.round(n * 100) / 100;
const near = (n: number, to: readonly number[], within: number): number => to.find((t) => Math.abs(t - n) <= within) ?? n;
/** What the screen catches on, across and down: its edges and its middle. */
const MARKS = [0, 50, 100];
/** How much further something goes to have an edge or its middle on the nearest mark within `s`; 0 when none is. */
const catches = (at: number, size: number, s: number): number => [0, size, size / 2].map((part) => near(at + part, MARKS, s) - (at + part)).filter((n) => n !== 0).sort((a, b) => Math.abs(a) - Math.abs(b))[0] ?? 0;
/** How much of a box always stays on the screen to take hold of, in percent across and down. */
const LEAST = [3, 10] as const;

/**
 * A box dragged by `dx`, `dy` percent of the screen. Edges, and a moved box's middle, catch on the screen's edges and
 * middle when they come within `snap` (in percent, across and down); 0 for none.
 */
export function dragBox([x, y, w, h]: Box, grip: Grip, dx: number, dy: number, snap: readonly [number, number] = [0, 0]): Box {
  const axis = (at: number, size: number, d: number, low: boolean, high: boolean, s: number, min: number): [number, number] => {
    if (!low && !high) return [Math.min(100 - min, Math.max(min - size, at + d + catches(at + d, size, s))), size];
    if (low) { const end = at + size, to = Math.min(end - min, near(at + d, MARKS, s)); return [to, end - to]; }
    return [at, Math.max(min, near(at + size + d, MARKS, s) - at)];
  };
  const [nx, nw] = axis(x, w, dx, grip !== 'move' && grip.includes('w'), grip !== 'move' && grip.includes('e'), snap[0], LEAST[0]);
  const [ny, nh] = axis(y, h, dy, grip !== 'move' && grip.includes('n'), grip !== 'move' && grip.includes('s'), snap[1], LEAST[1]);
  // An edge that is not held stays where it was.
  return [grip === 'n' || grip === 's' ? x : round(nx), grip === 'e' || grip === 'w' ? y : round(ny), grip === 'n' || grip === 's' ? w : round(nw), grip === 'e' || grip === 'w' ? h : round(nh)];
}
/** The least box that holds all of these. */
export function around(boxes: readonly Box[]): Box {
  const x = Math.min(...boxes.map((b) => b[0])), y = Math.min(...boxes.map((b) => b[1]));
  return [x, y, Math.max(...boxes.map((b) => b[0] + b[2])) - x, Math.max(...boxes.map((b) => b[1] + b[3])) - y];
}
/**
 * Several boxes moved as one, by `dx`, `dy` percent of the screen. They catch on the screen with the box around them
 * all, and all stop where the first of them would be lost off the screen. `dot` is one of the screen's dots in percent,
 * across and down: they go by whole dots, or each would round to a dot of its own and they would shift among themselves.
 */
export function dragBoxes(boxes: readonly Box[], dx: number, dy: number, dot: readonly [number, number], snap: readonly [number, number] = [0, 0]): Box[] {
  const all = around(boxes);
  const by = ([0, 1] as const).map((i) => {
    const d = i ? dy : dx, size = all[i + 2];
    // One that was typed off the screen may stay there, and come back.
    const least = Math.min(0, Math.max(...boxes.map((b) => LEAST[i] - b[i + 2] - b[i]))), most = Math.max(0, Math.min(...boxes.map((b) => 100 - LEAST[i] - b[i])));
    const dots = Math.round((d + catches(all[i] + d, size, snap[i])) / dot[i]);
    return Math.min(Math.floor(most / dot[i] + 1e-9), Math.max(Math.ceil(least / dot[i] - 1e-9), dots)) * dot[i];
  });
  return boxes.map(([x, y, w, h]) => [x + by[0], y + by[1], w, h]);
}
/** Where a press of a button puts what is chosen: against an edge of the screen, or in the middle of it. */
export const SPOTS = [
  { id: 'across', name: 'Centre across' }, { id: 'down', name: 'Centre down' },
  { id: 'left', name: 'Snap left' }, { id: 'right', name: 'Snap right' }, { id: 'top', name: 'Snap top' }, { id: 'bottom', name: 'Snap bottom' },
] as const;
export type Spot = (typeof SPOTS)[number]['id'];
/** Boxes put at a spot: one exactly, and several as one, by the box around them all and in whole dots (see dragBoxes). */
export function putAt(boxes: readonly Box[], spot: Spot, dot: readonly [number, number]): Box[] {
  const i = spot === 'down' || spot === 'top' || spot === 'bottom' ? 1 : 0, all = around(boxes);
  // How much of the room that is left goes before them.
  const part = spot === 'left' || spot === 'top' ? 0 : spot === 'right' || spot === 'bottom' ? 1 : 0.5;
  if (boxes.length === 1) { const box = [...boxes[0]] as Box; box[i] = (100 - box[i + 2]) * part; return [box]; }
  // From the dots they are seen on, which is where they have to come out.
  const from = Math.round(all[i] / dot[i]), to = Math.round((all[i] + all[i + 2]) / dot[i]), by = Math.round((Math.round(100 / dot[i]) - (to - from)) * part - from) * dot[i];
  return dragBoxes(boxes, i ? 0 : by, i ? by : 0, dot);
}

// ---- time ----

/** An element's time dragged by `by` of the visualizer's whole length: all of it, or one end. Undefined for all of the time. */
export function dragSpan(span: readonly [number, number], end: 'move' | 'from' | 'to', by: number): [number, number] | undefined {
  const two = (n: number) => Math.round(n * 100) / 100;
  let [from, to] = span;
  const least = 0.02;
  if (end === 'move') { const d = Math.min(1 - to, Math.max(-from, by)); from += d; to += d; }
  else if (end === 'from') from = Math.min(to - least, Math.max(0, from + by));
  else to = Math.max(from + least, Math.min(1, to + by));
  from = two(from); to = two(to);
  return from <= 0 && to >= 1 ? undefined : [from, to];
}
/** The times of several elements moved as one. One that shows all of the time has nowhere to go: it stays, and holds none of the others back. */
export function dragSpans(spans: readonly (readonly [number, number] | undefined)[], by: number): ([number, number] | undefined)[] {
  const some = spans.filter((s) => s !== undefined), plain = (n: number) => Math.round(n * 1e6) / 1e6;
  // In whole hundredths, as one on its own goes.
  const d = Math.min(...some.map((s) => Math.floor((1 - s[1]) * 100 + 1e-6)), Math.max(...some.map((s) => Math.ceil(-s[0] * 100 - 1e-6)), Math.round(by * 100))) / 100;
  return spans.map((s) => s && [plain(s[0] + d), plain(s[1] + d)]);
}
