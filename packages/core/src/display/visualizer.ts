// A visualizer: elements stacked on a screen, with a length, that loops or plays once. This file checks one that came
// from a file, draws any frame of it, and says what would look wrong.

import { hasGlyph } from './letters';
import { Pen, clamp, toMono, turnOf, type ScreenSize } from './pen';
import { elementKind, type ElementKind, type SettingValue, type Values } from './elements';
import { unpackFrames } from './picture';

/** The moments a display has a picture for, by ProffieOS's own file names (display/ssd1306.h). */
export type DisplayMomentId = 'boot' | 'font' | 'idle' | 'preon' | 'out' | 'on' | 'blst' | 'clsh' | 'force' | 'lock' | 'in' | 'pstoff' | 'lowbatt' | 'bladein' | 'bladeout';
export interface DisplayMoment {
  id: DisplayMomentId;
  name: string;
  /** When it shows. */
  when: string;
  /** What ProffieOS does by itself when nothing is picked. */
  stock: string;
  /** It shows for as long as the moment goes on, so a visualizer that plays once would end too soon. */
  stays?: true;
  /** Less used: shown after the rest. */
  more?: true;
}
export const DISPLAY_MOMENTS: readonly DisplayMoment[] = [
  { id: 'boot', name: 'Start-up', when: 'The saber is switched on', stock: 'The ProffieOS name and version' },
  { id: 'font', name: 'Preset change', when: 'Another preset is chosen', stock: 'The preset’s name' },
  { id: 'idle', name: 'Blade off', when: 'The saber is on and the blade is not', stock: 'The battery level for a few seconds, then a dark display', stays: true },
  { id: 'out', name: 'Igniting', when: 'The blade lights', stock: 'The Blade on picture at once' },
  { id: 'on', name: 'Blade on', when: 'The blade is lit', stock: 'The battery level', stays: true },
  { id: 'clsh', name: 'Clash', when: 'The blade hits something', stock: 'No change' },
  { id: 'blst', name: 'Blaster block', when: 'A bolt is blocked', stock: 'No change' },
  { id: 'lock', name: 'Lockup', when: 'A lockup, drag, melt or lightning block is held', stock: 'No change', stays: true },
  { id: 'force', name: 'Force', when: 'The force effect plays', stock: 'No change' },
  { id: 'in', name: 'Retracting', when: 'The blade goes out', stock: 'The Blade off picture at once' },
  { id: 'lowbatt', name: 'Low battery', when: 'The battery is nearly empty', stock: 'The words “low battery”' },
  { id: 'preon', name: 'Before igniting', when: 'A font’s pre-on sound plays', stock: 'No change', more: true },
  { id: 'pstoff', name: 'After retracting', when: 'A font’s post-off sound plays', stock: 'No change', more: true },
  { id: 'bladein', name: 'Blade put in', when: 'Blade detect sees a blade go in', stock: 'The preset’s name', more: true },
  { id: 'bladeout', name: 'Blade taken out', when: 'Blade detect sees a blade come out', stock: 'The preset’s name', more: true },
];
const MOMENT_IDS = new Set<string>(DISPLAY_MOMENTS.map((m) => m.id));
export const isMomentId = (v: unknown): v is DisplayMomentId => typeof v === 'string' && MOMENT_IDS.has(v);
export const displayMoment = (id: DisplayMomentId): DisplayMoment => DISPLAY_MOMENTS.find((m) => m.id === id)!;

/** How an element meets what is under it: added, taken away, or swapping lit for dark. */
export type Blend = 'light' | 'cut' | 'invert';
export const BLENDS: readonly { id: Blend; name: string }[] = [{ id: 'light', name: 'Adds light' }, { id: 'cut', name: 'Cuts out' }, { id: 'invert', name: 'Inverts' }];

export interface VizElement {
  id: string;
  /** An element kind's id (elements.ts). */
  kind: string;
  /** Left, top, width and height in percent of the screen. It may reach past the edges. */
  box: [number, number, number, number];
  /** How far it is turned clockwise about the middle of its box, in degrees. The box turns with it. Absent when it is upright. */
  turn?: number;
  /** A letter. Elements that share one always move as one in the editor; the picture does not depend on it. */
  group?: string;
  blend?: Blend;
  /** Only the settings that are not at their defaults need be here. */
  set?: Record<string, SettingValue>;
  /** When it shows, as parts of the visualizer's time, 0 to 1. Absent: all of it. */
  span?: [number, number];
  /** Left out of the picture without being removed. */
  hidden?: true;
}
export interface Visualizer {
  id: string;
  name: string;
  /** Who made it; 'Hiltwright' on the ones that come with the app. */
  by: string;
  about: string;
  play: 'loop' | 'once';
  seconds: number;
  /** The moments it was made for. Any moment may use it. */
  for: DisplayMomentId[];
  elements: VizElement[];
}

export const MAX_ELEMENTS = 24;
/** An element turns in steps of this many degrees. */
export const TURN_STEP = 5;
export const MIN_SECONDS = 0.2;
export const MAX_SECONDS = 12;
/** Ids of the visualizers that come with Hiltwright start with this; an owner's never does. */
export const STARTER_PREFIX = 'hwv_';

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const line = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length <= max ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ') : null);
const num = (v: unknown, lo: number, hi: number): number | null => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : null);

/** One setting's value, held to what the setting allows; its default when it is missing or wrong. */
export function settingValue(kind: ElementKind, set: Record<string, SettingValue> | undefined, id: string): SettingValue {
  const s = kind.settings.find((x) => x.id === id);
  if (!s) throw new Error(`${kind.name} has no setting ${id}`);
  const v = set && Object.hasOwn(set, id) ? set[id] : undefined;
  switch (s.kind) {
    case 'range': return typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v / s.step) * s.step, s.min, s.max) : s.def;
    case 'choice': return s.options.some((o) => o.id === v) ? (v as string) : s.def;
    case 'switch': return typeof v === 'boolean' ? v : s.def;
    case 'text': return typeof v === 'string' ? [...v].slice(0, s.max).join('') : s.def;
    case 'frames': return typeof v === 'string' && unpackFrames(v) ? v : s.def;
  }
}
/** An element's settings for its drawing. */
export function valuesOf(kind: ElementKind, set: Record<string, SettingValue> | undefined): Values {
  const seen = new Map<string, SettingValue>();
  const get = (id: string) => { let v = seen.get(id); if (v === undefined) { v = settingValue(kind, set, id); seen.set(id, v); } return v; };
  return { n: (id) => get(id) as number, s: (id) => get(id) as string, on: (id) => get(id) as boolean };
}

/** A turn in whole steps, from 0 up to a full one. */
export const heldTurn = (degrees: number): number => ((Math.round(degrees / TURN_STEP) * TURN_STEP) % 360 + 360) % 360;
/** The elements with nothing alone in a group: one that has lost its others is in none. */
export function withoutLoneGroups(elements: readonly VizElement[]): VizElement[] {
  return elements.map((e) => { if (!e.group || elements.some((x) => x !== e && x.group === e.group)) return e; const { group: _, ...rest } = e; return rest; });
}

/**
 * A visualizer as it may be kept: every field checked and rebuilt, nothing else kept, settings at their defaults left
 * out. Null when it is not one, or has an element this Hiltwright does not know.
 */
export function cleanVisualizer(raw: unknown): Visualizer | null {
  if (!isObj(raw) || typeof raw.id !== 'string' || !/^[a-z][a-z0-9_]{0,60}$/.test(raw.id)) return null;
  const name = line(raw.name, 80), by = line(raw.by ?? '', 80), about = line(raw.about ?? '', 400), seconds = num(raw.seconds, MIN_SECONDS, MAX_SECONDS);
  if (!name?.trim() || by === null || about === null || seconds === null || (raw.play !== 'loop' && raw.play !== 'once')) return null;
  if (!Array.isArray(raw.elements) || raw.elements.length > MAX_ELEMENTS) return null;
  const elements: VizElement[] = [];
  const ids = new Set<string>();
  for (const e of raw.elements) {
    const kind = isObj(e) && typeof e.kind === 'string' ? elementKind(e.kind) : undefined;
    if (!isObj(e) || !kind || typeof e.id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(e.id) || ids.has(e.id)) return null;
    ids.add(e.id);
    const box = Array.isArray(e.box) && e.box.length === 4 ? [num(e.box[0], -500, 500), num(e.box[1], -500, 500), num(e.box[2], 1, 400), num(e.box[3], 1, 400)] : [];
    if (box.length !== 4 || box.some((n) => n === null)) return null;
    const set: Record<string, SettingValue> = {};
    const given = isObj(e.set) ? (e.set as Record<string, SettingValue>) : undefined;
    for (const s of kind.settings) {
      const v = settingValue(kind, given, s.id);
      if (v !== s.def) set[s.id] = v; else if (s.kind === 'frames') return null;
    }
    const turn = typeof e.turn === 'number' && Number.isFinite(e.turn) ? heldTurn(e.turn) : 0;
    const from = Array.isArray(e.span) ? num(e.span[0], 0, 1) : null, to = Array.isArray(e.span) ? num(e.span[1], 0, 1) : null;
    elements.push({
      id: e.id, kind: kind.id, box: box as [number, number, number, number],
      ...(turn ? { turn } : {}),
      ...(typeof e.group === 'string' && /^[a-z]$/.test(e.group) ? { group: e.group } : {}),
      ...(e.blend === 'cut' || e.blend === 'invert' ? { blend: e.blend } : {}),
      ...(Object.keys(set).length ? { set } : {}),
      ...(from !== null && to !== null && to > from && (from > 0 || to < 1) ? { span: [from, to] as [number, number] } : {}),
      ...(e.hidden === true ? { hidden: true as const } : {}),
    });
  }
  return { id: raw.id, name: name.trim(), by: by.trim(), about: about.trim(), play: raw.play, seconds: Math.round(seconds * 100) / 100, for: Array.isArray(raw.for) ? [...new Set(raw.for.filter(isMomentId))] : [], elements: withoutLoneGroups(elements) };
}

/** An element's box in a screen's pixels. */
export function boxPixels(box: readonly number[], s: ScreenSize): { x: number; y: number; w: number; h: number } {
  const x = Math.round((box[0] / 100) * s.w), y = Math.round((box[1] / 100) * s.h);
  return { x, y, w: Math.max(1, Math.round(((box[0] + box[2]) / 100) * s.w) - x), h: Math.max(1, Math.round(((box[1] + box[3]) / 100) * s.h) - y) };
}

/** The light on a screen at a moment `t` of a visualizer's time, 0 to 1. */
export function drawVisualizer(v: Pick<Visualizer, 'elements'>, screen: ScreenSize, t: number): Float32Array {
  const out = new Float32Array(screen.w * screen.h);
  for (const e of v.elements) {
    const kind = elementKind(e.kind);
    if (!kind || e.hidden) continue;
    const [from, to] = e.span ?? [0, 1];
    if (t < from || (t >= to && to < 1)) continue;
    const values = valuesOf(kind, e.set), p = clamp((t - from) / (to - from), 0, 1);
    const put = (x: number, y: number, light: number) => {
      const b = Math.min(1, light);
      if (b <= 0) return;
      const i = y * screen.w + x;
      out[i] = e.blend === 'cut' ? out[i] * (1 - b) : e.blend === 'invert' ? out[i] + b - 2 * out[i] * b : Math.max(out[i], b);
    };
    if (e.turn) { putTurned(kind, values, p, e.box, e.turn, screen, put); continue; }
    const at = boxPixels(e.box, screen), pen = new Pen(at.w, at.h, screen);
    kind.draw(pen, values, p);
    for (let y = Math.max(0, -at.y); y < Math.min(at.h, screen.h - at.y); y++) for (let x = Math.max(0, -at.x); x < Math.min(at.w, screen.w - at.x); x++) put(x + at.x, y + at.y, pen.px[y * at.w + x]);
  }
  return out;
}
/** How many times as large a slanted element is drawn, across and down, before its dots are picked. */
const FINE = 3;
/**
 * An element laid on the screen turned with its box. Each of the screen's dots takes what its middle falls on. At a slant
 * the element is drawn large first, or a thin line comes out as dashes; a quarter turn is the upright one's dots exactly.
 */
function putTurned(kind: ElementKind, v: Values, p: number, box: readonly number[], turn: number, screen: ScreenSize, put: (x: number, y: number, light: number) => void): void {
  const [cos, sin] = turnOf(turn), cx = ((box[0] + box[2] / 2) / 100) * screen.w, cy = ((box[1] + box[3] / 2) / 100) * screen.h;
  const w = Math.max(1, Math.round((box[2] / 100) * screen.w)), h = Math.max(1, Math.round((box[3] / 100) * screen.h)), k = turn % 90 === 0 || kind.coarse ? 1 : FINE;
  const pen = new Pen(w * k, h * k, { w: screen.w * k, h: screen.h * k });
  kind.draw(pen, v, p);
  const rx = (Math.abs(w * cos) + Math.abs(h * sin)) / 2, ry = (Math.abs(w * sin) + Math.abs(h * cos)) / 2;
  for (let y = Math.max(0, Math.floor(cy - ry)); y < Math.min(screen.h, Math.ceil(cy + ry)); y++) for (let x = Math.max(0, Math.floor(cx - rx)); x < Math.min(screen.w, Math.ceil(cx + rx)); x++) {
    const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
    // A hair over, so that a middle right between two dots goes to the same side all along a line.
    const px = Math.floor((dx * cos + dy * sin + w / 2) * k + 1e-6), py = Math.floor((dy * cos - dx * sin + h / 2) * k + 1e-6);
    if (px >= 0 && py >= 0 && px < pen.w && py < pen.h) put(x, y, pen.px[py * pen.w + px]);
  }
}

/** How many frames a visualizer has at a frame rate. A loop needs two, or ProffieOS takes it for a still picture. */
export const frameCount = (v: Pick<Visualizer, 'seconds'>, fps: number): number => Math.max(2, Math.round(v.seconds * fps));
/** Where in the visualizer's time frame `i` of `n` is. A loop stops one short of its start; a play-once one reaches its end. */
export const frameTime = (v: Pick<Visualizer, 'play'>, i: number, n: number): number => (v.play === 'loop' ? i / n : i / (n - 1));
/** One frame as a mono screen shows it. */
export const monoFrame = (v: Pick<Visualizer, 'elements' | 'play' | 'seconds'>, screen: ScreenSize, fps: number, i: number): Uint8Array => toMono(drawVisualizer(v, screen, frameTime(v, i, frameCount(v, fps))), screen);

/** What would look wrong in a visualizer, in plain words, with the element it is about. */
export function visualizerNotes(v: Pick<Visualizer, 'elements' | 'play'>): { element: string | null; text: string }[] {
  const out: { element: string | null; text: string }[] = [];
  if (!v.elements.some((e) => !e.hidden)) out.push({ element: null, text: 'Nothing is on the screen yet. Add an element.' });
  for (const e of v.elements) {
    const kind = elementKind(e.kind);
    if (!kind || e.hidden) continue;
    const values = valuesOf(kind, e.set);
    if (v.play === 'loop' && kind.oneWay?.(values)) out.push({ element: e.id, text: `${kind.name} runs from a start to an end, so the picture jumps each time the loop begins again. Set the visualizer to play once, or pick another setting.` });
    if (kind.id === 'text') { const bad = [...new Set([...values.s('text')].filter((c) => c !== '\n' && !hasGlyph(c)))]; if (bad.length) out.push({ element: e.id, text: `The pixel letters have no ${bad.join(' ')}, so an empty box shows there.` }); }
  }
  return out;
}
