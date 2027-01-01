// The visualizers that come with Hiltwright. Each is written as the editor would save it, so an owner can open any of
// them, change it and keep the result as their own.

import type { DisplayMomentId, VizElement, Visualizer } from './visualizer';
import { STARTER_PREFIX } from './visualizer';

type Part = Omit<VizElement, 'id'>;
const viz = (id: string, name: string, about: string, play: Visualizer['play'], seconds: number, moments: DisplayMomentId[], parts: Part[]): Visualizer => ({
  id: `${STARTER_PREFIX}${id}`, name, by: 'Hiltwright', about, play, seconds, for: moments, elements: parts.map((p, i) => ({ id: `e${i + 1}`, ...p })),
});
const ALL: [number, number, number, number] = [0, 0, 100, 100];

export const STARTER_VISUALIZERS: readonly Visualizer[] = [
  viz('hum', 'Hum', 'A steady wave that swells and settles, like the blade’s hum.', 'loop', 3, ['on', 'idle'], [
    { kind: 'wave', box: [6, 8, 88, 84], set: { cycles: 4, height: 85, travel: 3, rough: 35, beats: 2 } },
    { kind: 'frame', box: ALL },
  ]),
  viz('levels', 'Levels', 'Bars that bounce out from the middle.', 'loop', 3, ['on'], [
    { kind: 'bars', box: [0, 3, 100, 94], set: { count: 21, gap: 2, from: 'middle', height: 100, moves: 4, dome: true } },
  ]),
  viz('reactor', 'Reactor', 'A turning ring around a beating core, with a signal on each side.', 'loop', 3, ['on', 'idle'], [
    { kind: 'spinner', box: [37.5, 0, 25, 100], set: { segments: 6, speed: 3, pulse: 3 } },
    { kind: 'wave', box: [0, 20, 35, 60], set: { travel: -3, rough: 20, beats: 3 } },
    { kind: 'wave', box: [65, 20, 35, 60], set: { travel: 3, rough: 20, beats: 3 } },
  ]),
  viz('embers', 'Embers', 'A low fire along the bottom of the screen.', 'loop', 4, ['on', 'idle'], [
    { kind: 'flames', box: ALL, set: { height: 58, size: 4 } },
  ]),
  viz('starfield', 'Starfield', 'Stars that drift past.', 'loop', 5, ['idle', 'on', 'font'], [
    { kind: 'stars', box: ALL, set: { count: 55, streak: 20 } },
  ]),
  viz('horizon', 'Horizon', 'A grid that rolls away to a low sun.', 'loop', 3, ['idle', 'on'], [
    { kind: 'horizon', box: ALL, set: { speed: 3, sky: 45 } },
  ]),
  viz('watch', 'Long watch', 'A radar sweep beside lines of signs nobody can read.', 'loop', 5, ['idle'], [
    { kind: 'radar', box: [0, 0, 25, 100], set: { blips: 5, tail: 35 } },
    { kind: 'signs', box: [31, 6, 69, 25], set: { count: 12, seed: 3 } },
    { kind: 'signs', box: [31, 38, 50, 25], set: { count: 9, changes: 2, seed: 8 } },
    { kind: 'bars', box: [31, 72, 69, 28], set: { count: 24, seed: 5 } },
  ]),
  viz('scanner', 'Scanner', 'A bar of light that looks from side to side.', 'loop', 2.4, ['idle', 'on'], [
    { kind: 'scanner', box: [2, 34, 96, 32], set: { thick: 8, tail: 55 } },
    { kind: 'frame', box: ALL, set: { style: 'ticks' } },
  ]),
  viz('startup', 'Start-up check', 'Signs run past while a bar fills, then the saber is ready.', 'once', 3, ['boot'], [
    { kind: 'signs', box: [8, 12, 84, 24], set: { count: 14, changes: 12 }, span: [0, 0.72] },
    { kind: 'progress', box: [8, 54, 84, 30], set: { blocks: 14 }, span: [0, 0.72] },
    { kind: 'text', box: [0, 0, 100, 100], set: { size: '3' }, span: [0.72, 1] },
    { kind: 'frame', box: ALL, set: { style: 'brackets' }, span: [0.72, 1] },
  ]),
  viz('shuffle', 'Shuffle', 'Signs that tumble and settle.', 'once', 1.6, ['font', 'preon', 'bladein', 'bladeout'], [
    { kind: 'signs', box: [3, 12, 94, 76], set: { count: 7, changes: 12 }, span: [0, 0.6] },
    { kind: 'signs', box: [3, 12, 94, 76], set: { count: 7, changes: 0, seed: 7 }, span: [0.6, 1] },
    { kind: 'flash', box: ALL, set: { hold: 60 }, blend: 'invert', span: [0.6, 1] },
  ]),
  viz('ignite', 'Ignite', 'A little saber lights from the hilt.', 'once', 1, ['out', 'preon'], [
    { kind: 'blade', box: [2, 12, 96, 76] },
  ]),
  viz('retract', 'Retract', 'The little saber goes out.', 'once', 1.2, ['in', 'pstoff'], [
    { kind: 'blade', box: [2, 12, 96, 76], set: { does: 'out' } },
  ]),
  viz('shock', 'Shockwave', 'A flash, then two rings that run off the screen.', 'once', 0.6, ['clsh'], [
    { kind: 'flash', box: ALL, set: { hold: 95 }, span: [0, 0.35] },
    { kind: 'rings', box: ALL, set: { count: 1, thick: 6 }, span: [0, 0.7] },
    { kind: 'rings', box: ALL, set: { count: 1, thick: 3 }, span: [0.25, 0.98] },
  ]),
  viz('target', 'Target lock', 'Corners close in on the bolt and lock.', 'once', 0.9, ['blst'], [
    { kind: 'reticle', box: ALL, set: { size: 70 } },
    { kind: 'flash', box: ALL, set: { hold: 60 }, blend: 'invert', span: [0.55, 0.7] },
  ]),
  viz('arc', 'Arc', 'Lightning that will not let go.', 'loop', 1, ['lock', 'force'], [
    { kind: 'bolts', box: ALL, set: { does: 'hold', changes: 4 } },
    { kind: 'flash', box: ALL, set: { times: 2, hold: 10, fade: false }, blend: 'invert' },
  ]),
  viz('surge', 'Surge', 'Rings that roll out through a mist.', 'loop', 2, ['force'], [
    { kind: 'mist', box: ALL, set: { light: 22, speed: 2 } },
    { kind: 'rings', box: ALL, set: { speed: 3, thick: 3, fade: false } },
  ]),
  viz('recharge', 'Recharge', 'A battery that blinks its last cell.', 'loop', 2, ['lowbatt'], [
    { kind: 'battery', box: [4, 18, 36, 64], set: { level: 25 } },
    { kind: 'text', box: [46, 8, 54, 46], set: { text: 'LOW' } },
    { kind: 'text', box: [46, 66, 54, 24], set: { text: 'BATTERY' } },
  ]),
];

export const STARTER_VISUALIZER_IDS: ReadonlySet<string> = new Set(STARTER_VISUALIZERS.map((v) => v.id));

/** A set that goes together, for an owner who wants a working display without choosing each one. Preset change is left alone, so the preset's name still shows. */
export const SUGGESTED_SHOWS: Readonly<Partial<Record<DisplayMomentId, string>>> = {
  boot: 'hwv_startup', idle: 'hwv_starfield', out: 'hwv_ignite', on: 'hwv_hum', clsh: 'hwv_shock', blst: 'hwv_target', lock: 'hwv_arc', force: 'hwv_surge', in: 'hwv_retract', lowbatt: 'hwv_recharge',
};
