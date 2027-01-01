// The visualizers that come with Hiltwright. Each is written as the editor would save it, so an owner can open any of
// them, change it and keep the result as their own.

import type { DisplayMomentId, VizElement, Visualizer } from './visualizer';
import { STARTER_PREFIX } from './visualizer';

type Part = Omit<VizElement, 'id'>;
const viz = (id: string, name: string, about: string, play: Visualizer['play'], seconds: number, moments: DisplayMomentId[], parts: Part[]): Visualizer => ({
  id: `${STARTER_PREFIX}${id}`, name, by: 'Hiltwright', about, play, seconds, for: moments, elements: parts.map((p, i) => ({ id: `e${i + 1}`, ...p })),
});
type Box = VizElement['box'];
const ALL: Box = [0, 0, 100, 100];
/** A box given in the pixels of a 128 x 32 screen, for parts whose edges have to meet. */
const px = (x: number, y: number, w: number, h: number): Box => [x / 1.28, y / 0.32, w / 1.28, h / 0.32];
const round = (cx: number, cy: number, r: number): Box => px(cx - r, cy - r, r * 2, r * 2);
/** A plain box that keeps still. */
const block = (box: Box, blend?: 'cut'): Part => ({ kind: 'shape', box, ...(blend ? { blend } : {}), set: { form: 'rect', pulse: 0 } });
/** The name of the preset it is shown for, on two lines where that makes it larger. */
const presetName = (box: Box, span?: [number, number], set?: Part['set']): Part => ({ kind: 'text', box, set: { from: 'name', text: 'PRESET NAME', two: true, ...set }, ...(span ? { span } : {}) });
/** A gear in the middle of the screen's height. Two that touch turn opposite ways, and every one after the first needs an odd number of teeth, or teeth meet teeth. */
const gear = (group: string, cx: number, r: number, teeth: number, speed: number): Part[] => [
  { kind: 'spinner', box: round(cx, 16, r), group, set: { segments: teeth, speed, fill: 45, core: false } },
  { kind: 'shape', box: round(cx, 16, r - 2), group, set: { solid: false, pulse: 0 } },
  { kind: 'shape', box: round(cx, 16, 2), group, set: { pulse: 0 } },
];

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
  viz('kyber', 'Kyber heart', 'A crystal that turns between two arcs of lightning.', 'loop', 4, ['on', 'idle'], [
    { kind: 'bolts', box: [0, 15, 30, 70], set: { does: 'hold', count: 1, changes: 6 } },
    { kind: 'bolts', box: [70, 15, 30, 70], set: { does: 'hold', count: 1, changes: 6, seed: 7 } },
    { kind: 'crystal', box: [20, 3, 60, 94], blend: 'cut' },
    { kind: 'crystal', box: [20, 3, 60, 94] },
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
  viz('heartbeat', 'Heartbeat', 'A pulse on a monitor, and a heart that beats with it.', 'loop', 2, ['idle', 'on'], [
    { kind: 'wave', box: [0, 4, 86, 92], set: { shape: 'pulse', cycles: 2, height: 100, rough: 0, beats: 0, thick: 2 } },
    block([75, 0, 25, 100], 'cut'),
    { kind: 'shape', box: [77, 5, 22, 90], set: { pulse: 2, amount: 45 } },
  ]),
  viz('clockwork', 'Clockwork', 'Five gears that turn each other.', 'loop', 4, ['on', 'idle'], [
    ...gear('a', 16, 16, 12, 3), ...gear('b', 40, 11, 9, -3), ...gear('c', 62, 14, 11, 3), ...gear('d', 84, 11, 9, -3), ...gear('e', 110, 18, 13, 3),
  ]),
  viz('suns', 'Twin suns', 'Two suns that shimmer in the heat over the dunes.', 'loop', 4, ['idle'], [
    { kind: 'shape', box: round(56, 17, 14), set: { pulse: 0 } },
    { kind: 'shape', box: round(84, 19, 7), set: { pulse: 0 } },
    { kind: 'wave', box: px(40, 11, 56, 5), blend: 'cut', set: { cycles: 4, height: 100, travel: -3, rough: 0, beats: 0 } },
    { kind: 'wave', box: px(40, 15, 56, 5), blend: 'cut', set: { cycles: 4, height: 100, travel: 4, rough: 0, beats: 0 } },
    { kind: 'wave', box: px(40, 19, 56, 5), blend: 'cut', set: { cycles: 4, height: 100, travel: -5, rough: 0, beats: 0 } },
    block([0, 78, 100, 22], 'cut'),
    { kind: 'wave', box: [0, 72, 100, 14], set: { cycles: 1, height: 100, travel: 0, rough: 0, beats: 0 } },
    { kind: 'wave', box: [-30, 84, 140, 16], set: { cycles: 2, height: 100, travel: 0, rough: 0, beats: 0 } },
  ]),
  viz('message', 'Transmission', 'A message in Aurebesh over the voice that reads it.', 'loop', 6, ['idle', 'font'], [
    { kind: 'text', box: [0, 0, 100, 50], set: { text: 'INCOMING TRANSMISSION', letters: 'aurebesh', size: '1.5', move: 'left' } },
    { kind: 'wave', box: [0, 50, 100, 50], set: { cycles: 7, height: 100, travel: 4, rough: 100, beats: 5 } },
  ]),
  viz('startup', 'Start-up check', 'Signs run past while a bar fills, then the saber is ready.', 'once', 3, ['boot'], [
    { kind: 'signs', box: [8, 12, 84, 24], set: { count: 14, changes: 12 }, span: [0, 0.72] },
    { kind: 'progress', box: [8, 54, 84, 30], set: { blocks: 14 }, span: [0, 0.72] },
    { kind: 'text', box: [0, 0, 100, 100], set: { size: '3' }, span: [0.72, 1] },
    { kind: 'frame', box: ALL, set: { style: 'brackets' }, span: [0.72, 1] },
  ]),
  viz('decoded', 'Decoded', 'Aurebesh that types itself, scrambles and comes out in plain letters.', 'once', 2.4, ['boot', 'bladein'], [
    { kind: 'text', box: ALL, set: { text: 'SABER READY', letters: 'pixel', move: 'type' }, span: [0, 0.45] },
    { kind: 'signs', box: [6, 0, 88, 100], set: { count: 11, changes: 6, size: '1.5' }, span: [0.45, 0.62] },
    { kind: 'text', box: ALL, set: { text: 'SABER READY', size: '1.5', weight: 'bold' }, span: [0.62, 1] },
    { kind: 'frame', box: ALL, set: { style: 'rails' } },
  ]),
  viz('shuffle', 'Shuffle', 'Signs that tumble and settle.', 'once', 1.6, ['font', 'preon', 'bladein', 'bladeout'], [
    { kind: 'signs', box: [3, 12, 94, 76], set: { count: 7, changes: 12 }, span: [0, 0.6] },
    { kind: 'signs', box: [3, 12, 94, 76], set: { count: 7, changes: 0, seed: 7 }, span: [0.6, 1] },
    { kind: 'flash', box: ALL, set: { hold: 60 }, blend: 'invert', span: [0.6, 1] },
  ]),
  viz('nameshuffle', 'Shuffled name', 'The preset’s name, tumbling out of strange signs.', 'once', 2.6, ['font', 'bladein', 'bladeout'], [
    presetName(ALL, [0, 0.6], { move: 'scramble' }), presetName(ALL, [0.6, 1]),
    { kind: 'flash', box: ALL, blend: 'invert', set: { hold: 90 }, span: [0.46, 0.58] },
  ]),
  viz('namemessage', 'Incoming name', 'The preset’s name in Aurebesh, then in plain letters, over the voice that reads it.', 'once', 4, ['font'], [
    presetName([0, 0, 100, 75], [0, 0.6], { move: 'translate' }), presetName([0, 0, 100, 75], [0.6, 1]),
    { kind: 'wave', box: [0, 75, 100, 25], set: { cycles: 9, height: 100, travel: 4, rough: 100, beats: 5 } },
  ]),
  viz('namejump', 'Out of lightspeed', 'Stars stretch into lines, and the preset’s name comes out of the flash.', 'once', 3, ['font', 'boot'], [
    { kind: 'stars', box: ALL, set: { count: 60, streak: 0 }, span: [0, 0.16] },
    { kind: 'stars', box: ALL, set: { count: 60, streak: 100 }, span: [0.16, 0.3] },
    { kind: 'stars', box: ALL, set: { count: 120, speed: 2, streak: 100 }, span: [0.3, 0.42] },
    presetName(ALL, [0.42, 1], { move: 'grow' }),
    { kind: 'flash', box: ALL, blend: 'invert', set: { hold: 95 }, span: [0.42, 0.52] },
  ]),
  viz('namedecoded', 'Decoded name', 'The preset’s name types itself in Aurebesh, scrambles and comes out plain.', 'once', 3, ['font', 'bladein'], [
    presetName([0, 12, 100, 76], [0, 0.35], { letters: 'pixel', move: 'type' }), presetName([0, 12, 100, 76], [0.35, 0.7], { move: 'scramble' }), presetName([0, 12, 100, 76], [0.7, 1]),
    { kind: 'frame', box: ALL, set: { style: 'rails' } },
  ]),
  viz('namelock', 'Name lock', 'Corners close in and lock on the preset’s name.', 'once', 2.2, ['font'], [
    { kind: 'reticle', box: ALL, set: { size: 70 }, span: [0, 0.42] },
    presetName([8, 10, 84, 80], [0.42, 1]),
    { kind: 'frame', box: ALL, set: { thick: 2 }, span: [0.42, 1] },
    { kind: 'flash', box: ALL, blend: 'invert', set: { hold: 60, times: 2, fade: false }, span: [0.42, 0.6] },
  ]),
  viz('namedoors', 'Behind the doors', 'Two heavy doors that open on the preset’s name.', 'once', 2.6, ['font', 'bladein'], [
    // The right door is taken away from its left by a dark bar that fills.
    { ...block([50, 0, 50, 100]), span: [0, 0.5] },
    { kind: 'progress', box: [50, 0, 50, 100], blend: 'cut', set: { edge: false }, span: [0.22, 0.5] },
    { ...block([0, 0, 50, 100]), span: [0, 0.22] },
    { kind: 'progress', box: [0, 0, 50, 100], set: { from: 100, to: 0, edge: false }, span: [0.22, 0.5] },
    ...[px(0, 8, 128, 2), px(0, 22, 128, 2), px(63, 0, 2, 32)].map((seam): Part => ({ ...block(seam, 'cut'), span: [0, 0.22] })),
    presetName(ALL, [0.22, 1]),
  ]),
  viz('nameignite', 'Ignited name', 'A little saber lights, and the preset’s name above it.', 'once', 2.6, ['font'], [
    { kind: 'blade', box: [0, 64, 100, 36], span: [0, 0.3] },
    { kind: 'blade', box: [0, 64, 100, 36], set: { does: 'burn' }, span: [0.3, 1] },
    presetName([0, 0, 100, 62], [0.3, 1]),
    { kind: 'flash', box: [0, 0, 100, 62], blend: 'invert', set: { hold: 90 }, span: [0.3, 0.42] },
  ]),
  viz('namekyber', 'Kyber nameplate', 'A turning crystal beside the preset’s name.', 'loop', 4, ['font', 'idle', 'on'], [
    { kind: 'crystal', box: px(0, 0, 32, 32), turn: 270 },
    presetName(px(30, 0, 98, 32)),
  ]),
  viz('ignite', 'Ignite', 'A little saber lights from the hilt.', 'once', 1, ['out', 'preon'], [
    { kind: 'blade', box: [2, 12, 96, 76] },
  ]),
  viz('jump', 'Lightspeed', 'Stars that stretch into lines, then a flash.', 'once', 1.6, ['out', 'preon', 'font'], [
    { kind: 'stars', box: ALL, set: { count: 60, streak: 0 }, span: [0, 0.35] },
    { kind: 'stars', box: ALL, set: { count: 60, streak: 100 }, span: [0.35, 0.6] },
    { kind: 'stars', box: ALL, set: { count: 120, speed: 2, streak: 100 }, span: [0.6, 0.8] },
    { kind: 'flash', box: ALL, set: { hold: 95 }, span: [0.8, 1] },
  ]),
  viz('retract', 'Retract', 'The little saber goes out.', 'once', 1.2, ['in', 'pstoff'], [
    { kind: 'blade', box: [2, 12, 96, 76], set: { does: 'out' } },
  ]),
  viz('doors', 'Blast doors', 'Two heavy doors that shut on the stars.', 'once', 1.2, ['in', 'pstoff', 'bladeout'], [
    // A bar only fills from the left, so the right door is there from the start, under a dark bar that empties.
    block([50, 0, 50, 100]),
    { kind: 'progress', box: [50, 0, 50, 100], blend: 'cut', set: { from: 100, to: 0, edge: false } },
    { kind: 'progress', box: [0, 0, 50, 100], set: { edge: false } },
    { kind: 'stars', box: ALL, set: { count: 90, streak: 0 } },
    block(px(0, 8, 128, 2), 'cut'), block(px(0, 22, 128, 2), 'cut'), block(px(63, 0, 2, 32), 'cut'),
  ]),
  viz('shock', 'Shockwave', 'A flash, then two rings that run off the screen.', 'once', 0.6, ['clsh'], [
    { kind: 'flash', box: ALL, set: { hold: 95 }, span: [0, 0.35] },
    { kind: 'rings', box: ALL, set: { count: 1, thick: 6 }, span: [0, 0.7] },
    { kind: 'rings', box: ALL, set: { count: 1, thick: 3 }, span: [0.25, 0.98] },
  ]),
  viz('strike', 'Strike', 'Forked lightning across the whole screen.', 'once', 0.6, ['clsh'], [
    { kind: 'bolts', box: ALL, set: { changes: 2, jag: 80 }, span: [0, 0.98] },
    { kind: 'flash', box: ALL, blend: 'invert', set: { hold: 90, fade: false }, span: [0.2, 0.45] },
  ]),
  viz('target', 'Target lock', 'Corners close in on the bolt and lock.', 'once', 0.9, ['blst'], [
    { kind: 'reticle', box: ALL, set: { size: 70 } },
    { kind: 'flash', box: ALL, set: { hold: 60 }, blend: 'invert', span: [0.55, 0.7] },
  ]),
  viz('deflect', 'Deflect', 'A bolt that meets a blade and goes back where it came from.', 'once', 0.8, ['blst'], [
    { kind: 'scanner', box: [-25, 40.625, 83, 18.75], set: { thick: 10, tail: 20 } },
    block(px(75, 0, 6, 32)),
    { kind: 'rings', box: px(38, -16, 80, 64), set: { count: 1, thick: 3, fade: false }, span: [0.48, 0.95] },
    { kind: 'flash', box: ALL, blend: 'invert', set: { hold: 95, fade: false }, span: [0.46, 0.58] },
  ]),
  viz('arc', 'Arc', 'Lightning that will not let go.', 'loop', 1, ['lock', 'force'], [
    { kind: 'bolts', box: ALL, set: { does: 'hold', changes: 4 } },
    { kind: 'flash', box: ALL, set: { times: 2, hold: 10, fade: false }, blend: 'invert' },
  ]),
  viz('saberlock', 'Saber lock', 'Two little sabers pressed together, and the sparks between them.', 'loop', 1, ['lock'], [
    { kind: 'blade', box: [0, 15, 53, 70], set: { does: 'burn' } },
    { kind: 'blade', box: [47, 15, 53, 70], set: { does: 'burn', make: 'cross', hilt: 'right', edge: 'crackle', seed: 9 } },
    { kind: 'shape', box: [39, 0, 22, 100], set: { pulse: 5, amount: 60 } },
    { kind: 'stars', box: [25, -50, 50, 200], set: { speed: 4, streak: 80 } },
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
  viz('lowpower', 'Low power', 'A warning sign, and a bar with little left in it.', 'loop', 2, ['lowbatt'], [
    { kind: 'shape', box: [1, 3, 26, 94], set: { form: 'triangle', solid: false, thick: 3, pulse: 0 } },
    { kind: 'text', box: [1, 30, 26, 60], set: { text: '!', weight: 'bold', move: 'blink', times: 2 } },
    { kind: 'text', box: [30, 4, 70, 44], set: { text: 'LOW POWER', size: '1.5' } },
    { kind: 'progress', box: [32, 60, 66, 31.25], set: { from: 15, to: 15, blocks: 10 } },
  ]),
];

export const STARTER_VISUALIZER_IDS: ReadonlySet<string> = new Set(STARTER_VISUALIZERS.map((v) => v.id));

/** A set that goes together, for an owner who wants a working display without choosing each one. Preset change is left alone, so the preset's name still shows. */
export const SUGGESTED_SHOWS: Readonly<Partial<Record<DisplayMomentId, string>>> = {
  boot: 'hwv_startup', idle: 'hwv_starfield', out: 'hwv_ignite', on: 'hwv_hum', clsh: 'hwv_shock', blst: 'hwv_target', lock: 'hwv_arc', force: 'hwv_surge', in: 'hwv_retract', lowbatt: 'hwv_recharge',
};
