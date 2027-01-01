import { describe, expect, it } from 'vitest';
import { CRYSTALS, crystalSize, crystalSolids } from '../src/display/crystals';
import {
  DISPLAY_MOMENTS, ELEMENTS, FRAME_RATES, STARTER_VISUALIZERS, SUGGESTED_SHOWS, builtBoardDefines, cleanDisplayCard, cleanVisualizer, contentHash, displayCard, displayFiles, displayIni, displayMark, displayNotes, displayOf,
  drawVisualizer, findVisualizer, frameCount, generateConfig, iniValue, isDisplaySetup, mergeIni, modelFormProblems, momentOfImage, monoFrame, monoLit, pbmFile, settingValue, shareableModel, toMono, visualizerNotes, withDisplay, withShow,
  type DisplaySetup, type SaberConfigModel, type SettingValue, type VizElement, type Visualizer,
} from '../src';
import { letterHeight, letterWidth, spell, spelledWidth, type Alphabet, type Letter, type Weight } from '../src/display/letters';
import { Pen } from '../src/display/pen';

const OLED = { w: 128, h: 32 };
const starter = (id: string) => STARTER_VISUALIZERS.find((v) => v.id === `hwv_${id}`)!;
const mine = (over: Partial<Visualizer> = {}): Visualizer => ({ id: 'viz_mine', name: 'Mine', by: 'Me', about: '', play: 'loop', seconds: 1, for: ['on'], elements: [{ id: 'a', kind: 'wave', box: [0, 0, 100, 100] }], ...over });
const model = (over: Partial<SaberConfigModel> = {}): SaberConfigModel => ({
  name: 'hiltwright_test', board: 'V3', boardFrom: 'owner', buttons: 2, prop: 'fett263',
  blades: [{ id: 'b1', role: 'main', type: 'pixel', pixels: 144, order: 'GRB', extra: [], leds: [], parallel: 1, wiring: { kind: 'own', dataPin: 'bladePin', powerPins: ['bladePowerPin2', 'bladePowerPin3'] } }],
  presets: [{ font: 'Kylo;common', track: 'tracks/kylo.wav', name: 'Kylo' }], looks: [], ...over,
} as unknown as SaberConfigModel);

describe('the elements of a visualizer', () => {
  it('join up where a loop begins again, at any settings, unless they say they run one way', () => {
    for (const kind of ELEMENTS) for (let n = 0; n < 12; n++) {
      // Each setting at its default, then at a spread of values across what it allows.
      const set: Record<string, SettingValue> = {};
      if (n) kind.settings.forEach((s, i) => {
        if (s.kind === 'range') set[s.id] = s.min + Math.round((((n * 7 + i * 5) % 12) / 11) * ((s.max - s.min) / s.step)) * s.step;
        else if (s.kind === 'choice') set[s.id] = s.options[(n + i) % s.options.length].id;
        else if (s.kind === 'switch') set[s.id] = (n + i) % 2 === 0;
      });
      const values = { n: (id: string) => settingValue(kind, set, id) as number, s: (id: string) => settingValue(kind, set, id) as string, on: (id: string) => settingValue(kind, set, id) as boolean };
      // A flash begins at once wherever it is, so its end is dark and its start is not. A loop shows no frame at 1, and what a play-once one shows there has a test of its own.
      if (kind.id === 'flash' || kind.oneWay?.(values)) continue;
      const v = { elements: [{ id: 'a', kind: kind.id, box: [0, 0, 100, 100] as [number, number, number, number], set }] };
      const first = drawVisualizer(v, OLED, 0), last = drawVisualizer(v, OLED, 1);
      // Float error apart, as the two come from different sums.
      const off = first.reduce((most, b, i) => Math.max(most, Math.abs(b - last[i])), 0);
      expect(off, `${kind.name} ${JSON.stringify(set)}`).toBeLessThan(0.02);
    }
  });

  it('draw something in range on a small screen, a larger one and a box of one dot', () => {
    for (const kind of ELEMENTS) for (const screen of [OLED, { w: 160, h: 80 }]) for (const box of [kind.box, [0, 0, 1, 1], [-50, -50, 400, 400]] as const) {
      let lit = 0, wrong = 0;
      for (const t of [0, 0.5, 0.9]) for (const b of drawVisualizer({ elements: [{ id: 'a', kind: kind.id, box: [...box] as [number, number, number, number] }] }, screen, t)) {
        if (!(b >= 0 && b <= 1)) wrong++;
        lit += b;
      }
      expect(wrong, kind.name).toBe(0);
      if (box === kind.box) expect(lit, kind.name).toBeGreaterThan(0);
    }
  });

  it('have lightning that runs unbroken from side to side, and is not a line of noise', () => {
    const bolt = (does: string, seed: number, t: number) => drawVisualizer({ elements: [{ id: 'a', kind: 'bolts', box: [0, 0, 100, 100], set: { does, seed, count: 1, forks: false } }] }, OLED, t);
    for (const does of ['strike', 'hold']) for (let seed = 1; seed <= 20; seed++) {
      // At the start of its time a strike is at its flash.
      const light = bolt(does, seed, 0), seen = new Set<number>(), next: number[] = [];
      const visit = (x: number, y: number) => { const i = y * OLED.w + x; if (x >= 0 && y >= 0 && x < OLED.w && y < OLED.h && light[i] && !seen.has(i)) { seen.add(i); next.push(i); } };
      for (let y = 0; y < OLED.h; y++) visit(0, y);
      while (next.length) { const i = next.pop()!, x = i % OLED.w, y = (i - x) / OLED.w; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) visit(x + dx, y + dy); }
      const right = [...seen].some((i) => i % OLED.w === OLED.w - 1);
      expect(right, `${does} ${seed}`).toBe(true);
      // How many dots the line climbs and falls in all. Drawn as a random height every few dots, as it once was, it is 87 at the very least.
      const mid = Array.from({ length: OLED.w }, (_, x) => { const ys = Array.from({ length: OLED.h }, (_, y) => y).filter((y) => light[y * OLED.w + x]); return ys.reduce((a, b) => a + b, 0) / ys.length; });
      expect(mid.slice(1).reduce((sum, y, x) => sum + Math.abs(y - mid[x]), 0), `${does} ${seed}`).toBeLessThan(75);
    }
    // The next jump's flash is another bolt.
    expect(bolt('strike', 1, 0)).not.toEqual(bolt('strike', 1, 0.2));
  });

  it('have scanners that can start anywhere in their sweep, so that two can move against each other', () => {
    // Where the bar's first lit dot is, which goes from 0 to `room` and back.
    const bar = (set: Record<string, SettingValue>, t: number) => {
      const across = set.way !== 'down', px = drawVisualizer({ elements: [{ id: 'a', kind: 'scanner', box: [0, 0, 100, 100], set: { tail: 0, thick: 4, ...set } }] }, OLED, t);
      return Array.from({ length: across ? OLED.w : OLED.h }, (_, i) => px[across ? i : i * OLED.w]).findIndex(Boolean);
    };
    for (const [way, room] of [['across', 124], ['down', 28]] as const) for (const passes of [1, 3]) {
      const at = (phase: number, t: number) => bar({ way, passes, phase }, t);
      expect([0, 90, 180, 270].map((phase) => at(phase, 0)), way).toEqual([0, room / 2, room, room / 2]);
      // From the middle, 90° goes on to the far end and 270° comes back to the near one.
      expect(at(90, 0.1 / passes)).toBeGreaterThan(room / 2);
      expect(at(270, 0.1 / passes)).toBeLessThan(room / 2);
      for (let i = 0; i < 24; i++) expect(Math.abs(at(0, i / 24) + at(180, i / 24) - room), `${way} ${passes} ${i}`).toBeLessThanOrEqual(1);
    }
  });

  it('have one id each, and settings whose defaults they allow', () => {
    expect(new Set(ELEMENTS.map((k) => k.id)).size).toBe(ELEMENTS.length);
    for (const k of ELEMENTS) for (const s of k.settings) expect(settingValue(k, { [s.id]: s.def }, s.id), `${k.id}.${s.id}`).toBe(s.def);
  });
});

describe('a shape', () => {
  const W = 40, H = 30, FORMS = ['rect', 'disc', 'diamond', 'triangle', 'right'];
  /** A shape that fills a small screen, as rows of lit and dark. */
  const draw = (set: Record<string, SettingValue>, turn = 0, w = W, h = H, box: VizElement['box'] = [0, 0, 100, 100]) => { const px = drawVisualizer({ elements: [{ id: 'a', kind: 'shape', box, turn, set: { pulse: 0, ...set } }] }, { w, h }, 0); return Array.from({ length: h }, (_, y) => Array.from(px.slice(y * w, (y + 1) * w), (b) => b > 0)); };
  const mirrored = (px: boolean[][]) => px.map((r) => [...r].reverse()), upsideDown = (px: boolean[][]) => [...px].reverse();
  const lit = (px: boolean[][]) => px.flat().filter(Boolean).length;

  it('can be a right-angle triangle, with the right angle at the bottom left and the legs as long as the box', () => {
    const px = draw({ form: 'right' });
    expect([px[0][0], px[H - 1][0], px[H - 1][W - 1], px[0][W - 1]]).toEqual([true, true, true, false]);
    expect(px.every((r) => r[0]) && px[H - 1].every(Boolean)).toBe(true);
    expect(lit(px) / (W * H)).toBeCloseTo(0.5, 1);
  });

  it('flips to its own mirror image', () => {
    for (const form of FORMS) {
      const px = draw({ form });
      expect(draw({ form, flipx: true }), form).toEqual(mirrored(px));
      expect(draw({ form, flipy: true }), form).toEqual(upsideDown(px));
      expect(draw({ form, flipx: true, flipy: true }), form).toEqual(upsideDown(mirrored(px)));
    }
  });

  it('keeps its size and a whole outline at every angle', () => {
    // In a box of 48 x 32 dots, with room around it for its corners.
    const S = 80, box: VizElement['box'] = [20, 30, 60, 40];
    for (const form of FORMS) {
      const full = lit(draw({ form }, 0, S, S, box));
      for (let turn = 0; turn < 360; turn += 5) {
        const at = `${form} ${turn}`;
        // Give or take half a dot along its edge.
        expect(Math.abs(lit(draw({ form }, turn, S, S, box)) / full - 1), at).toBeLessThan(0.1);
        const dark = draw({ form, solid: false, thick: 1 }, turn, S, S, box).map((r) => r.map((b) => !b));
        // Dark that reaches the screen's edge is outside. Were there a gap in the line, the inside would be open to the edge too.
        const todo: [number, number][] = [[0, 0]];
        while (todo.length) { const [x, y] = todo.pop()!; if (!dark[y]?.[x]) continue; dark[y][x] = false; todo.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]); }
        expect(dark.flat().filter(Boolean).length, at).toBeGreaterThan(20);
      }
    }
  });
});

describe('a saber', () => {
  const HILTS = ['classic', 'neck', 'heavy', 'curved', 'cross', 'ribbed'];
  const draw = (set: Record<string, SettingValue>, p = 0.25, w = 128, h = 24) => { const px = drawVisualizer({ elements: [{ id: 'a', kind: 'blade', box: [0, 0, 100, 100], set: { does: 'burn', ...set } }] }, { w, h }, p); return Array.from({ length: h }, (_, y) => Array.from(px.slice(y * w, (y + 1) * w))); };
  const lit = (px: number[][]) => px.flat().filter(Boolean).length;

  it('has a hilt to choose, each unlike the others, at the left or as its mirror image at the right', () => {
    expect(ELEMENTS.find((k) => k.id === 'blade')!.settings.find((s) => s.id === 'make')).toMatchObject({ def: HILTS[0], options: HILTS.map((id) => ({ id })) });
    const all = HILTS.map((make) => draw({ make }));
    expect(new Set(all.map((px) => JSON.stringify(px))).size).toBe(HILTS.length);
    HILTS.forEach((make, i) => expect(draw({ make, hilt: 'right' }), make).toEqual(all[i].map((r) => [...r].reverse())));
  });

  it('has the same glow above and below, apart from the blade by a dark line, whatever its size', () => {
    for (const h of [9, 16, 23, 24, 32]) for (const thick of [10, 30, 55]) for (const p of [0, 0.25]) {
      const px = draw({ hilt: 'none', thick }, p, 128, h), at = `${h} ${thick} ${p}`, column = px.map((r) => r.slice(20, 24).filter(Boolean).length);
      expect([...px].reverse(), at).toEqual(px);
      const top = column.indexOf(4);
      expect(column[Math.floor(h / 2)], at).toBe(4);
      if (top > 0) expect(column[top - 1], at).toBe(0);
      if (top > 1) expect(column[top - 2], at).toBe(2);
    }
  });

  it('lights from the hilt to the end and goes out again, with the hilt there all the time', () => {
    for (const make of HILTS) {
      const times = [0, 0.1, 0.25, 0.5, 1], on = times.map((p) => lit(draw({ make, does: 'light' }, p))), off = times.map((p) => lit(draw({ make, does: 'out' }, p)));
      for (let i = 1; i < times.length; i++) { expect(on[i], `${make} ${times[i]}`).toBeGreaterThan(on[i - 1]); expect(off[i], `${make} ${times[i]}`).toBeLessThan(off[i - 1]); }
      expect(on[0]).toBeGreaterThan(20); expect(off[4]).toBe(on[0]);
      // The end of the blade is round, with its glow, and not cut off by the box.
      const px = draw({ make }), last = px.map((r) => r[127]).filter(Boolean).length;
      expect(last, make).toBeLessThan(6);
    }
  });

  it('burns steadily, or crackles in a way of its own for each variation', () => {
    const blade = (set: Record<string, SettingValue>, p: number) => JSON.stringify(draw({ glow: false, ...set }, p));
    expect(blade({}, 0.1)).toBe(blade({}, 0.7));
    expect(blade({ edge: 'crackle' }, 0.1)).not.toBe(blade({ edge: 'crackle' }, 0.7));
    expect(blade({ edge: 'crackle' }, 0.1)).not.toBe(blade({ edge: 'crackle', seed: 2 }, 0.1));
  });

  it('can be drawn in a box of any size', () => {
    for (const make of HILTS) for (const [w, h] of [[1, 1], [2, 40], [9, 3], [40, 7], [300, 5], [128, 96]]) for (const p of [0, 0.3, 1]) expect(draw({ make, does: 'light' }, p, w, h).flat().every((b) => b >= 0 && b <= 1), `${make} ${w} x ${h}`).toBe(true);
  });
});

describe('a turned element', () => {
  const S = 64, box: VizElement['box'] = [25, 34.375, 50, 31.25];
  const draw = (kind: string, turn?: number) => drawVisualizer({ elements: [{ id: 'a', kind, box, turn }] }, { w: S, h: S }, 0.37);

  it('is the same picture on its side after a quarter turn clockwise, whatever it draws', () => {
    for (const k of ELEMENTS) {
      const up = draw(k.id), on = { 90: draw(k.id, 90), 180: draw(k.id, 180), 270: draw(k.id, 270) };
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const l = up[y * S + x], X = S - 1 - x, Y = S - 1 - y;
        if (on[90][x * S + Y] !== l || on[180][Y * S + X] !== l || on[270][X * S + y] !== l) throw new Error(`${k.id} is not the same at ${x}, ${y}`);
      }
    }
  });

  it('is kept in whole steps, and a group of two or more by its letter', () => {
    const wave = (id: string, more: object) => ({ id, kind: 'wave', box: [0, 0, 100, 100], ...more });
    const kept = cleanVisualizer({ ...mine(), elements: [wave('a', { turn: 37, group: 'b' }), wave('b', { turn: -90, group: 'b' }), wave('c', { turn: 360, group: 'c' }), wave('d', { turn: 'x', group: 'B' }), wave('e', { turn: Infinity, group: 7 })] })!;
    expect(kept.elements).toEqual([wave('a', { turn: 35, group: 'b' }), wave('b', { turn: 270, group: 'b' }), wave('c', {}), wave('d', {}), wave('e', {})]);
    // What is left out is left out, and not there as nothing.
    expect(Object.keys(kept.elements[2])).toEqual(['id', 'kind', 'box']);
  });
});

describe('a kyber crystal', () => {
  const CUTS = CRYSTALS.map((c) => c.id);
  const draw = (set: Record<string, SettingValue> = {}, t = 0, { w, h } = OLED) => { const px = drawVisualizer({ elements: [{ id: 'a', kind: 'crystal', box: [0, 0, 100, 100], set }] }, { w, h }, t); return Array.from({ length: h }, (_, y) => Array.from(px.slice(y * w, (y + 1) * w))); };
  /** The first and last column and row that are lit. */
  const reach = (px: number[][]) => { const xs = px.flatMap((r) => r.flatMap((b, x) => (b ? [x] : []))), ys = px.flatMap((r, y) => (r.some(Boolean) ? [y] : [])); return { left: Math.min(...xs), right: Math.max(...xs), top: ys[0], low: ys[ys.length - 1] }; };
  const long = (px: number[][]) => { const r = reach(px); return r.right - r.left + 1; };
  /** How tall the crystal gets at most on its way round. */
  const thick = (set: Record<string, SettingValue>) => { let most = 0; for (let facing = 0; facing < 360; facing += 30) { const r = reach(draw({ ...set, facing, move: 'still' })), mid = (OLED.h - 1) / 2; most = Math.max(most, 2 * Math.max(mid - r.top, r.low - mid) + 1); } return most; };
  /** The crystal with everything the outside cannot reach lit: its silhouette. */
  const whole = (px: number[][]) => {
    const out = px.map((r) => r.map(() => true)), todo: [number, number][] = [], visit = (x: number, y: number) => { if (out[y]?.[x] && !px[y][x]) { out[y][x] = false; todo.push([x, y]); } };
    for (let x = 0; x < px[0].length; x++) { visit(x, 0); visit(x, px.length - 1); } for (let y = 0; y < px.length; y++) { visit(0, y); visit(px[0].length - 1, y); }
    while (todo.length) { const [x, y] = todo.pop()!; visit(x + 1, y); visit(x - 1, y); visit(x, y + 1); visit(x, y - 1); }
    return out;
  };
  const count = (px: unknown[][]) => px.flat().filter(Boolean).length;

  it('is made of solids with no side missing, exactly as long and as thick as asked', () => {
    for (const id of CUTS) for (const [l, t] of [[100, 30], [60, 30], [100, 8], [20, 30]]) {
      const solids = crystalSolids(id, l, t), at = `${id} ${l} x ${t}`, all = solids.flat().flatMap((s) => s.corners.map((c) => c.at));
      expect(Math.max(...all.map((p) => p[0])) - Math.min(...all.map((p) => p[0])), at).toBeCloseTo(l, 6);
      expect(2 * Math.max(...all.map((p) => Math.hypot(p[1], p[2]))), at).toBeCloseTo(t, 6);
      for (const sides of solids) {
        // No corner sticks out of another side, and none is as far off as where the cutting began.
        for (const { corners } of sides) for (const { at: [x, y, z] } of corners) expect(sides.every(({ n, d }) => n[0] * x + n[1] * y + n[2] * z <= d + 1e-5 * l), at).toBe(true);
        expect(sides.filter((s) => s.corners.length > 2).length, at).toBeGreaterThanOrEqual(6);
      }
    }
  });

  it('gets shorter without getting thinner, and thinner without getting shorter', () => {
    for (const cut of CUTS) {
      const full = { long: long(draw({ cut, move: 'still' })), thick: thick({ cut }) };
      for (const share of [75, 50, 30]) {
        const shorter = { cut, long: share }, thinner = { cut, across: share }, at = `${cut} at ${share}%`;
        expect(Math.abs(long(draw({ ...thinner, move: 'still' })) - full.long), at).toBeLessThanOrEqual(2);
        expect(Math.abs(thick(shorter) - full.thick), at).toBeLessThanOrEqual(3);
        expect(Math.abs(long(draw({ ...shorter, move: 'still' })) - (full.long * share) / 100), at).toBeLessThanOrEqual(2);
        expect(Math.abs(thick(thinner) - (full.thick * share) / 100), at).toBeLessThanOrEqual(3);
      }
    }
  });

  it('comes in shapes that are told apart at a glance', () => {
    const seen = CUTS.map((cut) => [0, 45, 90, 135].map((facing) => whole(draw({ cut, facing, move: 'still' })).flat()));
    seen.forEach((a, i) => seen.slice(i + 1).forEach((b, j) => {
      const apart = a.map((px, k) => px.filter((lit, d) => lit !== b[k][d]).length / px.filter((lit, d) => lit || b[k][d]).length);
      // A cracked one has nearly the outline of a whole one: what tells it is that it is in two pieces.
      if (CUTS[i] !== 'classic' || CUTS[i + 1 + j] !== 'cracked') expect(Math.max(...apart), `${CUTS[i]} and ${CUTS[i + 1 + j]}`).toBeGreaterThan(0.2);
    }));
    /** The pieces of a picture that do not touch, by how many dots each has. */
    const pieces = (px: boolean[][]) => {
      const left = px.map((r) => r.slice()), sizes: number[] = [];
      left.forEach((r, y0) => r.forEach((_, x0) => {
        const todo = [[x0, y0]]; let n = 0;
        while (todo.length) { const [x, y] = todo.pop()!; if (!left[y]?.[x]) continue; left[y][x] = false; n++; for (const dy of [-1, 0, 1]) for (const dx of [-1, 0, 1]) todo.push([x + dx, y + dy]); }
        if (n) sizes.push(n);
      }));
      return sizes;
    };
    const turns = Array.from({ length: 12 }, (_, i) => i * 30 + 20), apart = (cut: string) => turns.filter((facing) => pieces(whole(draw({ cut, facing, move: 'still', solid: false }))).filter((n) => n > 300).length === 2);
    expect(apart('cracked').length).toBeGreaterThan(0);
    for (const cut of CUTS) if (cut !== 'cracked') expect(apart(cut), cut).toEqual([]);
  });

  it('stands still when told to, and otherwise turns about its length without growing or moving off', () => {
    for (const cut of CUTS) {
      const still = draw({ cut, move: 'still' }), ends = (px: number[][]) => [reach(px).left, reach(px).right];
      for (let i = 0; i <= 12; i++) {
        const t = i / 12, px = draw({ cut }, t), at = `${cut} ${t}`;
        expect(draw({ cut, move: 'still' }, t), at).toEqual(still);
        ends(px).forEach((x, e) => expect(Math.abs(x - ends(still)[e]), at).toBeLessThanOrEqual(1));
        // Turned by so much is the same as facing that much further round, and the other way is the way back.
        expect(draw({ cut, move: 'still', facing: (20 + i * 30) % 360 }), at).toEqual(px);
        expect(draw({ cut, move: 'back' }, 1 - t), at).toEqual(px);
      }
      expect(new Set(Array.from({ length: 12 }, (_, i) => String(draw({ cut }, i / 12)))).size, cut).toBe(12);
      expect(draw({ cut, turns: 3 }, 1 / 12), cut).toEqual(draw({ cut }, 3 / 12));
    }
  });

  it('is filled in several shades with the sides kept apart, or only its edges', () => {
    for (const cut of CUTS) for (const facing of [0, 20, 45, 110]) {
      const solid = draw({ cut, facing, move: 'still' }), lines = draw({ cut, facing, move: 'still', solid: false }), at = `${cut} ${facing}`;
      expect(new Set(solid.flat()).size, at).toBeGreaterThanOrEqual(4);
      expect(new Set(lines.flat()), at).toEqual(new Set([0, 1]));
      // Both are the same crystal, and the edges alone leave much of it dark. Filled, the dark line between two parts runs out to the edge.
      const inside = whole(lines);
      expect(solid.every((r, y) => r.every((b, x) => !b || inside[y][x])), at).toBe(true);
      if (CRYSTALS.find((c) => c.id === cut)!.parts.length === 1) expect(whole(solid), at).toEqual(inside);
      expect(count(lines), at).toBeLessThan(count(solid));
      expect(count(lines) / count(whole(lines)), at).toBeLessThan(0.62);
    }
  });

  it('stays whole in its box at every tilt and turn', () => {
    for (const size of [OLED, { w: 40, h: 30 }, { w: 20, h: 64 }]) for (const cut of CUTS) for (let tilt = -90; tilt <= 90; tilt += 30) for (const facing of [0, 75, 200]) {
      const px = draw({ cut, tilt, facing, move: 'still' }, 0, size), { left, right, top, low } = reach(px), at = `${cut} ${tilt} ${facing} in ${size.w} x ${size.h}`;
      // No corner passes the edge at any point of the way round, so nothing is cut off.
      const radians = (tilt * Math.PI) / 180, fit = crystalSize(cut, radians, size.w - 1, size.h - 1), corners = crystalSolids(cut, fit.long, fit.thick).flat().flatMap((s) => s.corners.map((c) => c.at));
      for (const [x, y, z] of corners) { const r = Math.hypot(y, z), c = Math.abs(Math.cos(radians)), s = Math.abs(Math.sin(radians)); expect(Math.abs(x) * c + r * s, at).toBeLessThanOrEqual((size.w - 1) / 2 + 1e-6); expect(Math.abs(x) * s + r * c, at).toBeLessThanOrEqual((size.h - 1) / 2 + 1e-6); }
      // And as large as fits: one way or the other it comes close to both edges on its way round.
      expect(Math.min(size.w - (right - left + 1), size.h - (low - top + 1)), at).toBeLessThanOrEqual(Math.min(size.w, size.h) * 0.62);
    }
  });
});

describe('words on the screen', () => {
  const art = (l: Letter) => l.rows.map((r) => r.toString(2).padStart(l.w, '0').replaceAll('1', '#').replaceAll('0', '.'));
  const AZ09 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

  it('can be in Aurebesh: a sign of its own for each letter and number, as wide as it needs', () => {
    expect(art(spell('H', 'aurebesh')[0])).toEqual(['#######', '.......', '.......', '.#####.', '.......', '.......', '#######']);
    expect(art(spell('i', 'aurebesh')[0])).toEqual(['..#', '.##', '#.#', '..#', '..#', '..#', '..#']);
    const signs = spell(AZ09, 'aurebesh').map(art);
    expect(new Set(signs.map(String)).size).toBe(AZ09.length);
    for (const [i, rows] of signs.entries()) {
      expect(rows.length, AZ09[i]).toBe(7);
      expect(rows[0].length, AZ09[i]).toBeLessThanOrEqual(7);
      // A dot in the first and the last column, or the letters would stand unevenly apart.
      expect(rows.some((r) => r[0] === '#') && rows.some((r) => r.endsWith('#')), AZ09[i]).toBe(true);
      expect(rows, AZ09[i]).not.toEqual(art(spell(AZ09[i])[0]));
    }
  });

  it('use one sign for two letters only when asked to, and our own sign where Aurebesh has none', () => {
    expect(spell('Shadow', 'aurebesh')).toHaveLength(6);
    expect(spell('Shadow', 'pairs')).toHaveLength(5);
    expect(spell('the king', 'pairs')).toHaveLength(6);
    expect(new Set(['ch', 'ae', 'eo', 'kh', 'ng', 'oo', 'sh', 'th'].map((p) => String(art(spell(p, 'pairs')[0])))).size).toBe(8);
    expect(spell('s', 'pairs')).toEqual(spell('s', 'aurebesh'));
    expect(spell('%', 'aurebesh')).toEqual(spell('%'));
    expect(spell('力', 'aurebesh')).toEqual(spell('力'));
  });

  it('can be in the other alphabets: a sign for each letter and number, or for as many as there are', () => {
    const tall = { pixel: 5, foil: 7, rim: 9, umbaran: 9, boonta: 7, yautja: 14 };
    for (const [a, rows] of Object.entries(tall) as [Alphabet, number][]) {
      const signs = spell(AZ09, a).map(art), az = signs.slice(0, 26).map(String), digits = signs.slice(26).map(String);
      expect(signs.every((r) => r.length === rows && r.some((l) => l.includes('#'))), a).toBe(true);
      expect(new Set(az).size, a).toBe(a === 'boonta' ? 10 : 26);
      expect(new Set(digits).size, a).toBe(10);
      if (a !== 'boonta') expect(az.some((l) => digits.includes(l)), a).toBe(false);
    }
    expect(art(spell('a', 'pixel')[0])).toEqual(['#..#', '###.', '....', '###.', '#..#']);
    expect(spell('AKU', 'boonta').map(art)).toEqual(Array(3).fill(art(spell('1', 'boonta')[0])));
    // Each Umbaran sign is in the same ring.
    for (const l of spell(AZ09, 'umbaran').map(art)) expect([l[0], l[8], l[4][0], l[4][8]]).toEqual(['..#####..', '..#####..', '#', '#']);
  });

  it('stand on one line where an alphabet has to borrow a sign of ours', () => {
    const line = (text: string, a: Alphabet) => spell(text, a).map(art);
    for (const a of ['pixel', 'rim', 'umbaran', 'yautja', 'tengwar'] as const) expect(new Set(line('A (7%)', a).map((r) => r.length)).size, a).toBe(1);
    // Five dots tall with nothing borrowed, seven with.
    expect(line('AB', 'pixel')[0]).toHaveLength(5);
    expect(line('A%', 'pixel')[0].slice(0, 3)).toEqual(['....', '....', '#..#']);
    expect(line('7', 'tengwar')[0].slice(1, 8)).toEqual(art(spell('7')[0]));
  });

  describe('in Tengwar', () => {
    const spelled = (text: string) => spell(text, 'tengwar').map((l) => art(l).join('|'));
    /** The signs of a text without what is above and below the bodies, to tell the same consonant under another vowel. */
    const n = (text: string) => spell(text, 'tengwar').length;

    it('write a vowel over the consonant after it, or on a stem when there is none', () => {
      expect(n('AN')).toBe(1);
      expect(n('NA')).toBe(2);
      expect(art(spell('IN', 'tengwar')[0]).slice(0, 4)).toEqual(['.......', '...#...', '.......', '###.##.']);
      expect(new Set(['AN', 'EN', 'IN', 'ON', 'UN', 'N'].map((t) => spelled(t)[0])).size).toBe(6);
      // One long stem for a doubled vowel, and one sign for AI and OU.
      expect(n('MOON')).toBe(3);
      expect(n('RAIN')).toBe(3);
      expect(n('FOUR')).toBe(3);
      // But "being" is be-ing.
      expect(n('BEING')).toBe(3);
    });

    it('use one sign for a pair, and tell the TH of "the" and "father" from that of "three"', () => {
      for (const pair of ['SH', 'CH', 'TH', 'PH', 'GH', 'WH', 'NG', 'CK', 'LL', 'SS']) expect(n(pair), pair).toBe(1);
      expect(n('QU')).toBe(2);
      expect(spelled('THE')[0]).not.toBe(spelled('THREE')[0]);
      expect(spelled('BOTHER')[1].endsWith(spelled('THE')[0].slice(-4))).toBe(true);
      expect(spelled('LL')[0]).not.toBe(spelled('L')[0]);
    });

    it('have a silent E as a dot, a soft C as an S, and an R for before a vowel', () => {
      expect(n('BLADE')).toBe(3);
      expect(n('ME')).toBe(2);
      expect(n('THE')).toBe(2);
      expect(n('BLUE')).toBe(3);
      expect(spelled('ICE')[0]).not.toBe(spelled('IK')[0]);
      expect(spelled('RA')[0]).not.toBe(spelled('AR')[0]);
      expect(spelled('RA')[0]).not.toBe(spelled('RT')[0]);
      expect(spelled("DON'T")).toEqual(spelled('DONT'));
      expect(spelled('Ring')).toEqual(spelled('RING'));
    });

    it('draw every letter, and any word of them', () => {
      const words = ['', ' ', 'E', 'EE', 'EEE', 'AEIOU', 'YEYE', 'QUEUE', 'SQUEEZE', 'RHYTHM', 'AARDVARK', 'XYLOPHONE', 'JAZZ', 'OOZE', 'HH', 'QQ', 'THTHTH', '’', '力 a', ...AZ09];
      for (const w of words) for (const l of spell(w, 'tengwar')) { expect(l.rows.length, w).toBe(11); expect(l.w, w).toBeGreaterThan(0); expect(l.w, w).toBeLessThanOrEqual(10); expect(l.rows.every((r) => Number.isInteger(r) && r >= 0 && r < 1 << l.w), w).toBe(true); }
      expect(new Set([...'BDFGHJKLMNPRSTVWYZ'].map((c) => spelled(c)[0])).size).toBe(18);
    });
  });

  it('stay in our letters unless the visualizer says otherwise, and fit the box in either', () => {
    const show = (set: Record<string, SettingValue>) => drawVisualizer({ elements: [{ id: 'a', kind: 'text', box: [0, 0, 100, 100], set: { text: 'WAMPA WATCH', ...set } }] }, OLED, 0);
    expect(show({})).toEqual(show({ letters: 'latin' }));
    expect(show({})).not.toEqual(show({ letters: 'aurebesh' }));
    for (const letters of ['latin', 'aurebesh', 'pairs', 'pixel', 'foil', 'rim', 'boonta', 'yautja', 'tengwar']) {
      expect(spelledWidth(spell('WAMPA WATCH', letters as Alphabet), 1)).toBeLessThan(OLED.w);
      const lit = show({ letters }), edge = (x: number) => Array.from({ length: OLED.h }, (_, y) => lit[y * OLED.w + x]).some(Boolean);
      expect(edge(0) || edge(OLED.w - 1), letters).toBe(false);
    }
  });

  const SCALES = [1, 1.5, 2, 3, 4], WEIGHTS: Weight[] = ['light', 'regular', 'bold'];
  /** A letter alone on a screen with room around it, as rows of 0 and 1. */
  const drawn = (l: Letter, scale: number, weight: Weight) => {
    const w = letterWidth(l, scale, weight) + 2, h = letterHeight(l, scale, weight) + 2, pen = new Pen(w, h, OLED);
    pen.letter(l, 1, 1, scale, weight);
    return Array.from({ length: h }, (_, y) => [...pen.px.slice(y * w, (y + 1) * w)]);
  };
  /** How many separate dark areas there are, the one around the letter included. */
  const darkAreas = (px: number[][]) => {
    const seen = px.map((r) => r.map((v) => v > 0)); let n = 0;
    for (let y = 0; y < px.length; y++) for (let x = 0; x < px[0].length; x++) {
      if (seen[y][x]) continue;
      n++; const todo = [[x, y]]; seen[y][x] = true;
      while (todo.length) { const [cx, cy] = todo.pop()!; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (seen[cy + dy]?.[cx + dx] === false) { seen[cy + dy][cx + dx] = true; todo.push([cx + dx, cy + dy]); } }
    }
    return n;
  };
  const ALPHABETS = ['latin', 'aurebesh', 'pixel', 'foil', 'rim', 'umbaran', 'boonta', 'yautja', 'tengwar'] as const;
  const everyLetter = (['latin', 'aurebesh'] as const).flatMap((a) => spell(AZ09, a).map((l, i) => ({ l, name: `${a} ${AZ09[i]}` })));

  it('grow in steps, with one between small and twice as large', () => {
    const heights = (a: Alphabet) => SCALES.map((s) => letterHeight(spell('A', a)[0], s));
    expect(heights('latin')).toEqual([7, 11, 14, 21, 28]);
    expect(heights('aurebesh')).toEqual([7, 11, 14, 21, 28]);
    expect(heights('pixel')).toEqual([5, 7, 10, 15, 20]);
    expect(heights('tengwar')).toEqual([11, 17, 22, 33, 44]);
    for (const { l, name } of everyLetter) {
      const widths = SCALES.map((s) => letterWidth(l, s));
      for (let i = 1; i < widths.length; i++) expect(widths[i], name).toBeGreaterThan(widths[i - 1]);
    }
  });

  it('fill the width and height they say they have at every size and weight, and stay apart from each other', () => {
    for (const scale of SCALES) for (const weight of WEIGHTS) for (const a of ALPHABETS) {
      const all = spell(AZ09, a).map((l, i) => {
        const px = drawn(l, scale, weight), at = `${a} ${AZ09[i]} ${scale} ${weight}`, h = px.length, w = px[0].length;
        expect([...px[0], ...px[h - 1], ...px.flatMap((r) => [r[0], r[w - 1]])].some(Boolean), `${at} goes outside`).toBe(false);
        if (a === 'aurebesh') expect([px[1].some(Boolean), px[h - 2].some(Boolean), px.some((r) => r[1]), px.some((r) => r[w - 2])], at).toEqual([true, true, true, true]);
        return String(px);
      });
      expect(new Set(all).size, `${a} ${scale} ${weight}`).toBe(new Set(spell(AZ09, a).map((l) => String(art(l)))).size);
    }
  });

  it('get heavier from light to bold without closing a hole', () => {
    const lit = (px: number[][]) => px.flat().filter(Boolean).length;
    for (const scale of SCALES) for (const { l, name } of everyLetter) {
      const [light, regular, bold] = WEIGHTS.map((w) => drawn(l, scale, w)), at = `${name} ${scale}`;
      if (scale < 2) expect(light, at).toEqual(regular); else expect(lit(light), at).toBeLessThan(lit(regular));
      expect(lit(bold), at).toBeGreaterThan(lit(regular));
      expect(darkAreas(light), at).toBe(darkAreas(regular));
      // Bold may pinch a gap in two at a corner, but fills none. The one in the Aurebesh J is a single dot, and does fill.
      if (name !== 'aurebesh J') expect(darkAreas(bold), at).toBeGreaterThanOrEqual(darkAreas(regular));
    }
  });

  it('take the largest size that fits the box in their weight', () => {
    const tall = (box: [number, number, number, number], set: Record<string, SettingValue>) => {
      const px = drawVisualizer({ elements: [{ id: 'a', kind: 'text', box, set: { text: 'HI', ...set } }] }, OLED, 0);
      return Array.from({ length: OLED.h }, (_, y) => px.slice(y * OLED.w, (y + 1) * OLED.w).some(Boolean)).filter(Boolean).length;
    };
    expect(tall([0, 0, 100, 100], {})).toBe(28);
    expect(tall([0, 0, 100, 100], { weight: 'bold' })).toBe(30);
    // 14 dots of box: twice as large in regular, but one size down in bold, which is a dot taller.
    expect(tall([0, 0, 100, 43.75], {})).toBe(14);
    expect(tall([0, 0, 100, 43.75], { weight: 'bold' })).toBe(12);
    expect(tall([0, 0, 100, 37.5], {})).toBe(11);
    expect(tall([0, 0, 100, 25], {})).toBe(7);
  });
});

describe('the visualizers that come with Hiltwright', () => {
  it('are in the form the editor saves, with nothing to put right', () => {
    for (const v of STARTER_VISUALIZERS) {
      expect(cleanVisualizer(JSON.parse(JSON.stringify(v))), v.name).toEqual(v);
      expect(visualizerNotes(v), v.name).toEqual([]);
    }
    expect(new Set(STARTER_VISUALIZERS.map((v) => v.id)).size).toBe(STARTER_VISUALIZERS.length);
  });

  it('go round without a jump when they loop, and do not flash once more as they end when they play once', () => {
    const apart = (a: Uint8Array, b: Uint8Array) => a.reduce((n, byte, i) => n + (byte ^ b[i]).toString(2).replaceAll('0', '').length, 0);
    for (const v of STARTER_VISUALIZERS) {
      const n = frameCount(v, 15), frames = Array.from({ length: n }, (_, i) => monoFrame(v, OLED, 15, i));
      const steps = frames.map((f, i) => apart(f, frames[(i + 1) % n])), join = steps.pop()!;
      if (v.play === 'loop') expect(join, v.name).toBeLessThanOrEqual(Math.max(...steps) * 1.1);
    }
    const flash = (times: number) => drawVisualizer({ elements: [{ id: 'a', kind: 'flash', box: [0, 0, 100, 100], set: { times, hold: 60 } }] }, OLED, 1);
    for (const times of [1, 2, 5]) expect(flash(times).every((b) => b === 0), `${times}`).toBe(true);
  });

  it('have a choice for every moment, one at least for the less used, and a suggested set that needs no warning', () => {
    for (const m of DISPLAY_MOMENTS) expect(STARTER_VISUALIZERS.filter((v) => v.for.includes(m.id)).length, m.name).toBeGreaterThanOrEqual(m.more ? 1 : 2);
    for (const [m, id] of Object.entries(SUGGESTED_SHOWS)) expect(findVisualizer(id, [])?.for, m).toContain(m);
    expect(displayNotes({ type: 'oled-128x32', shows: { ...SUGGESTED_SHOWS } }, [])).toEqual([]);
  });
});

describe('a visualizer from a file', () => {
  it('is rebuilt from what it may hold, and refused when it is not one', () => {
    expect(cleanVisualizer({ ...mine(), junk: 1, elements: [{ id: 'a', kind: 'wave', box: [0, 0, 100, 100], set: { cycles: 99, height: 70, nope: 3, shape: 'weird' }, blend: 'burn', span: [0.9, 0.1] }] })).toEqual(mine({ elements: [{ id: 'a', kind: 'wave', box: [0, 0, 100, 100], set: { cycles: 12 } }] }));
    expect(cleanVisualizer({ ...mine(), name: 'Two\nlines' })?.name).toBe('Two lines');
    for (const bad of [null, [], 'x', { ...mine(), id: '../up' }, { ...mine(), name: '  ' }, { ...mine(), play: 'twice' }, { ...mine(), seconds: NaN }, { ...mine(), elements: 'x' },
      { ...mine(), elements: [{ id: 'a', kind: 'laser', box: [0, 0, 1, 1] }] }, { ...mine(), elements: [{ id: 'a', kind: 'wave', box: [0, 0, 1] }] },
      { ...mine(), elements: [{ id: 'a', kind: 'wave', box: [0, 0, 9, 9] }, { id: 'a', kind: 'wave', box: [0, 0, 9, 9] }] }, { ...mine(), elements: Array.from({ length: 25 }, (_, i) => ({ id: `e${i}`, kind: 'wave', box: [0, 0, 9, 9] })) }]) expect(cleanVisualizer(bad)).toBeNull();
  });

  it('gets told what would look wrong', () => {
    expect(visualizerNotes(mine({ elements: [] }))[0].text).toMatch(/Nothing is on the screen/);
    expect(visualizerNotes(mine({ elements: [{ id: 'a', kind: 'blade', box: [0, 0, 100, 100] }] }))[0]).toMatchObject({ element: 'a', text: expect.stringMatching(/jumps each time/) });
    expect(visualizerNotes(mine({ elements: [{ id: 'a', kind: 'text', box: [0, 0, 100, 100], set: { text: 'Ok 力' } }] }))[0].text).toContain('力');
  });
});

describe('the image files', () => {
  const head = (b: Uint8Array) => String.fromCharCode(...b.slice(0, 16));
  it('are one tall image for a loop and a run of whole ones for a visualizer that plays once', () => {
    const loop = pbmFile(starter('hum'), OLED, 15);
    expect(head(loop).startsWith('P4\n128 1440\n')).toBe(true);
    expect(loop.length).toBe('P4\n128 1440\n'.length + 45 * 512);
    const once = pbmFile(starter('ignite'), OLED, 15), each = 'P4\n128 32\n'.length + 512;
    expect(once.length).toBe(15 * each);
    for (let i = 0; i < 15; i++) expect(head(once.slice(i * each)).startsWith('P4\n128 32\n')).toBe(true);
  });

  it('hold each frame as the preview draws it, with a 0 for a lit dot', () => {
    const v = starter('scanner'), file = pbmFile(v, OLED, 10), body = file.slice(file.length - frameCount(v, 10) * 512);
    for (const i of [0, 7, 23]) expect([...body.slice(i * 512, (i + 1) * 512)]).toEqual([...monoFrame(v, OLED, 10, i)].map((b) => ~b & 255));
  });

  it('never have a loop of one frame, which ProffieOS takes for a still picture', () => {
    for (const fps of FRAME_RATES) expect(frameCount({ seconds: 0.2 }, fps)).toBeGreaterThanOrEqual(2);
  });

  it('turn light into dots: none for dark, all for full, about half for half', () => {
    const share = (b: number) => { const bits = toMono(new Float32Array(128 * 32).fill(b), OLED); let n = 0; for (let y = 0; y < 32; y++) for (let x = 0; x < 128; x++) if (monoLit(bits, 128, x, y)) n++; return n / 4096; };
    expect(share(0)).toBe(0);
    expect(share(1)).toBe(1);
    expect(share(0.5)).toBeCloseTo(0.5, 1);
  });
});

describe('what a card gets', () => {
  const setup = (over: Partial<DisplaySetup> = {}): DisplaySetup => ({ type: 'oled-128x32', shows: { on: 'hwv_hum', clsh: 'hwv_shock' }, ...over });
  it('is one file a moment, and the settings they play by', () => {
    const { card, missing } = displayCard(setup(), []);
    expect(missing).toEqual([]);
    expect(displayFiles(card!).map((f) => f.name)).toEqual(['clsh.pbm', 'on.pbm']);
    expect(displayIni(card!)).toEqual({ ProffieOSAnimationFrameRate: 15, ProffieOSOnImageDuration: 3600000 });
    expect(displayIni(displayCard(setup({ shows: { clsh: 'hwv_shock' } }), []).card!)).toEqual({ ProffieOSAnimationFrameRate: 15 });
    expect(displayCard(setup({ shows: {} }), []).card).toBeNull();
    expect(displayCard(null, []).card).toBeNull();
    expect(displayCard(setup({ shows: { on: 'viz_gone' } }), [])).toEqual({ card: null, missing: ['on'] });
  });

  it('has a mark that changes with the picture and not with a name or an id', () => {
    const mark = (d: DisplaySetup, lib: Visualizer[] = []) => displayMark(displayCard(d, lib).card, contentHash);
    const pick = setup({ shows: { on: 'viz_mine' } });
    const first = mark(pick, [mine()]);
    expect(mark(pick, [mine({ name: 'Renamed', about: 'x' })])).toBe(first);
    expect(mark(pick, [mine({ elements: [{ id: 'zz', kind: 'wave', box: [0, 0, 100, 100] }, { id: 'b', kind: 'frame', box: [0, 0, 100, 100], hidden: true }] })])).toBe(first);
    expect(mark(pick, [mine({ seconds: 2 })])).not.toBe(first);
    // A turn is in the picture, and a group is only for the editor.
    const two = (more: object) => mark(pick, [mine({ elements: [{ id: 'a', kind: 'wave', box: [0, 0, 100, 100], ...more }, { id: 'b', kind: 'frame', box: [0, 0, 100, 100], ...more }] })]);
    expect(two({ turn: 90 })).not.toBe(two({}));
    expect(two({ group: 'a' })).toBe(two({}));
    expect(mark(setup({ shows: { idle: 'viz_mine' } }), [mine()])).not.toBe(first);
    expect(mark(setup({ shows: { on: 'viz_mine' }, fps: 20 }), [mine()])).not.toBe(first);
    expect(mark(setup({ shows: {} }))).toBeNull();
  });

  it('is checked again before any file is made', () => {
    const { card } = displayCard(setup(), []);
    expect(cleanDisplayCard(JSON.parse(JSON.stringify(card)))).toEqual(card);
    for (const bad of [null, { ...card, type: 'tv' }, { ...card, fps: 1000 }, { ...card, shows: [] }, { ...card, shows: [{ moment: '../x', visualizer: mine() }] }, { ...card, shows: [{ moment: 'on', visualizer: { ...mine(), seconds: 'x' } }] }, { ...card, shows: [{ moment: 'on', visualizer: mine() }, { moment: 'on', visualizer: mine() }] }]) expect(cleanDisplayCard(bad)).toBeNull();
  });
});

describe('common/config.ini', () => {
  it('has our settings put in and every other line left alone', () => {
    const theirs = '# My settings\r\nvolume=1800\r\nproffieosanimationframerate = 4\r\n\r\n';
    const merged = mergeIni(theirs, { ProffieOSAnimationFrameRate: 15, ProffieOSOnImageDuration: 3600000 });
    expect(merged).toBe('# My settings\r\nvolume=1800\r\nProffieOSAnimationFrameRate=15\r\nProffieOSOnImageDuration=3600000\r\n');
    expect(iniValue(theirs, 'ProffieOSAnimationFrameRate')).toBe('4');
    expect(mergeIni(merged, { ProffieOSAnimationFrameRate: '4', ProffieOSOnImageDuration: null })).toBe('# My settings\r\nvolume=1800\r\nProffieOSAnimationFrameRate=4\r\n');
  });
  it('gets them ahead of an end line, where ProffieOS stops reading', () => {
    expect(mergeIni('volume=1\nend\nx=2\n', { ProffieOSAnimationFrameRate: 15 })).toBe('volume=1\nProffieOSAnimationFrameRate=15\nend\nx=2\n');
    expect(iniValue('a=1\nend\na=2\n', 'a')).toBe('1');
  });
  it('can be started from nothing, and ends as nothing', () => {
    expect(mergeIni('', { A: 1 })).toBe('A=1\n');
    expect(mergeIni('A=1\n', { a: null })).toBe('');
  });
});

describe('which images on a card are for which moment', () => {
  it('goes by ProffieOS’s names, in a folder of their own or numbered', () => {
    expect(['on.bmp', 'ON2.PBM', 'on/3.bmp', 'on\\on4.bmp', 'lowbatt.bmp'].map(momentOfImage)).toEqual(['on', 'on', 'on', 'on', 'lowbatt']);
    expect(['on.wav', 'font.wav', 'only.bmp', 'picture.bmp', 'tracks/on.bmp', 'config.ini'].map(momentOfImage)).toEqual([null, null, null, null, null, null]);
  });
});

describe('the display in a saber’s plan', () => {
  const oled: DisplaySetup = { type: 'oled-128x32' };
  it('comes from the Display page, else from the installer’s config', () => {
    expect(displayOf({})).toBeNull();
    expect(displayOf({ boardDefines: ['ENABLE_SSD1306', 'OLED_FLIP_180'] })).toEqual({ type: 'oled-128x32', flip: true });
    expect(displayOf({ display: oled, boardDefines: ['ENABLE_SSD1306', 'OLED_FLIP_180'] })).toEqual(oled);
  });

  it('takes the place of the installer’s display lines and leaves the rest', () => {
    const theirs = ['VOLUME 1000', 'ENABLE_SSD1306', 'OLED_FLIP_180'];
    expect(builtBoardDefines({ boardDefines: theirs })).toBe(theirs);
    expect(builtBoardDefines({ boardDefines: theirs, display: { ...oled, flip: true } })).toEqual(theirs);
    expect(builtBoardDefines({ boardDefines: theirs, display: { ...oled, mirror: true, darkAfter: 5 } })).toEqual(['VOLUME 1000', 'ENABLE_SSD1306', 'OLED_MIRRORED', 'IDLE_OFF_TIME 300000']);
    expect({ ...model({ boardDefines: theirs, display: oled }), ...withDisplay({ boardDefines: theirs, display: oled }, null) }).toMatchObject({ display: undefined, boardDefines: ['VOLUME 1000'] });
  });

  it('is compiled in, and the pictures picked are not: they ask for no new build', () => {
    const plain = generateConfig(model()), on = generateConfig(model({ display: oled })), picked = generateConfig(model({ display: { ...oled, shows: { on: 'hwv_hum' }, fps: 20 } }));
    expect(plain.text).not.toContain('SSD1306');
    expect(on.text).toMatch(/^#define ENABLE_SSD1306$/m);
    expect(on.hash).not.toBe(plain.hash);
    expect(picked.hash).toBe(on.hash);
    expect(generateConfig(model({ display: { ...oled, flip: true, darkAfter: 2 } })).text).toMatch(/^#define OLED_FLIP_180$[\s\S]*^#define IDLE_OFF_TIME 120000$/m);
    // A saber whose installer's config already had the display keeps its build when a picture is picked for it.
    expect(generateConfig(model({ boardDefines: ['ENABLE_SSD1306'], display: { ...oled, shows: { on: 'hwv_hum' } } })).hash).toBe(generateConfig(model({ boardDefines: ['ENABLE_SSD1306'] })).hash);
  });

  it('is held to what the Display page can set', () => {
    const own = mine();
    expect(modelFormProblems(model({ display: { ...oled, flip: true, fps: 20, darkAfter: 5, shows: { on: 'viz_mine' }, own: [own] } }))).toEqual([]);
    for (const bad of [{ type: 'tv' }, { ...oled, flip: 1 }, { ...oled, fps: 99 }, { ...oled, darkAfter: 3 }, { ...oled, shows: { on: '../x' } }, { ...oled, shows: { nope: 'viz_mine' } }, { ...oled, own: [{ ...own, id: 'hwv_hum' }] }, { ...oled, extra: '\n#define X' }, 'oled'])
      expect(modelFormProblems(model({ display: bad as unknown as DisplaySetup })), JSON.stringify(bad)).toEqual(['The display is not in the expected form.']);
    expect(isDisplaySetup(oled)).toBe(true);
  });

  it('keeps a copy of the owner’s own visualizers it uses, and no others, and goes along in a shared saber', () => {
    const d = withShow(withShow(oled, 'on', 'viz_mine', [mine()]), 'clsh', 'hwv_shock', [mine()]);
    expect(d).toEqual({ ...oled, shows: { on: 'viz_mine', clsh: 'hwv_shock' }, own: [mine()] });
    expect(shareableModel(model({ display: d })).display).toEqual(d);
    // On another computer the library does not have it: the saber's copy is used.
    expect(displayCard(d, []).missing).toEqual([]);
    expect(withShow(d, 'on', null, [])).toEqual({ ...oled, shows: { clsh: 'hwv_shock' } });
    expect(withShow({ ...oled, shows: { on: 'hwv_hum' } }, 'on', null, [])).toEqual(oled);
  });

  it('comes with a warning for what would not show as picked', () => {
    expect(displayNotes({ ...oled, shows: { on: 'hwv_hum', font: 'hwv_shuffle' } }, [])[0]).toMatch(/will not start the Blade on picture/);
    expect(displayNotes({ ...oled, shows: { on: 'hwv_hum', font: 'hwv_shuffle', idle: 'hwv_embers' } }, [])).toEqual([]);
    expect(displayNotes({ ...oled, shows: { on: 'hwv_ignite' } }, [])[0]).toMatch(/plays once/);
    expect(displayNotes({ ...oled, shows: { on: 'viz_gone' } }, [])[0]).toMatch(/not in your library/);
  });
});
