// The crystals the Kyber crystal element can draw. Each is made by hand out of one or more solids, and a solid is what a
// few flat cuts leave, as in a real quartz: its sides run along the length and its points are cut across them.
//
// Places are [along the length, down, towards the viewer]. Angles go round the length, in degrees, from the front.

import { Pen } from './pen';

type Place = readonly [number, number, number];
/** One flat side: everything of the solid has n · place <= d. Each corner says which side lies across the edge that leaves it. */
interface Side { n: Place; d: number; corners: { at: Place; over: number }[] }
type Solid = readonly Side[];

/** A cut across an end: where round the length it faces, how steeply it climbs to the tip, and how far short of the tip it stays. */
type Cut = readonly [angle: number, steep: number, short?: number];
/** A solid by its cuts. Sizes across are in half thicknesses of the whole crystal, and `from` and `to` in half lengths of it. */
interface Part {
  from: number; to: number;
  /** Its sides: where each faces, and how far out it is. */
  sides: readonly (readonly [angle: number, out: number])[];
  low: readonly Cut[]; high: readonly Cut[];
  /** How much thinner it gets towards the high end: 0.5 is half as thick there and half as thick again at the low end. */
  taper?: number;
  /** Off the middle: how far, and which way round. */
  off?: readonly [out: number, angle: number];
  /** Growing outward instead of along: how far it leans and which way round. Its length then goes by `size`, as it is no part of the crystal's own. */
  lean?: readonly [degrees: number, angle: number, size: number];
}
interface Crystal { id: string; name: string; /** How thick it is for its length. */ wide: number; parts: readonly Part[] }

const six = (...outs: number[]) => outs.map((out, i) => [60 * i, out] as const);
/** Six cuts over the six sides. */
const point = (steep: number, ...shorts: number[]): Cut[] => Array.from({ length: 6 }, (_, i) => [60 * i, steep, shorts[i] ?? 0]);
/** Six small ones over the edges between them. */
const between = (steep: number, ...shorts: number[]): Cut[] => point(steep, ...shorts).map(([angle, ...rest]) => [angle + 30, ...rest] as const);

export const CRYSTALS: readonly Crystal[] = [
  { id: 'classic', name: 'Classic', wide: 0.32, parts: [{ from: -1, to: 1, sides: six(0.9, 0.8, 0.86, 0.78, 0.9, 0.82), low: point(1.35, 0, 0.16, 0, 0.1, 0.04, 0.2), high: point(1.25, 0.18, 0, 0.1, 0, 0.22, 0) }] },
  { id: 'needle', name: 'Needle', wide: 0.13, parts: [{ from: -1, to: 1, sides: six(0.9, 0.8, 0.84, 0.9, 0.8, 0.84), low: point(3.4, 0, 0.5, 0, 0.3, 0, 0.5), high: point(4.6, 0.4, 0, 0.6, 0, 0.3, 0) }] },
  { id: 'stubby', name: 'Stubby', wide: 0.66, parts: [{ from: -1, to: 1, sides: six(0.9, 0.76, 0.84, 0.8, 0.88, 0.74), low: [...point(0.95, 0, 0.12, 0.04, 0.16, 0, 0.1), ...between(2.3, -0.95, -0.8, -1, -0.85, -0.95, -0.75)], high: [...point(0.95, 0.14, 0, 0.1, 0, 0.18, 0.04), ...between(2.3, -0.8, -0.95, -0.75, -1, -0.85, -0.95)] }] },
  { id: 'tapered', name: 'Tapered', wide: 0.34, parts: [{ from: -1, to: 1, sides: six(0.6, 0.56, 0.6, 0.54, 0.6, 0.57), low: point(0.8, 0, 0.1, 0, 0.12, 0, 0), high: point(2.2, 0, 0.2, 0, 0, 0.3, 0), taper: 0.56 }] },
  { id: 'flat', name: 'Flat', wide: 0.36, parts: [{ from: -1, to: 1, sides: [[0, 0.24], [180, 0.24], [62, 0.62], [118, 0.62], [242, 0.62], [298, 0.62]], low: [[90, 1.1], [270, 0.7, 0.2], [0, 3.2], [180, 3.2]], high: [[90, 0.7, 0.2], [270, 1.3], [0, 3.2], [180, 3.2]] }] },
  { id: 'shard', name: 'Shard', wide: 0.3, parts: [{ from: -1, to: 1, sides: six(0.84, 0.8, 0.86, 0.84, 0.8, 0.86), low: [[90, 1.5, 1.3], [30, 2.4, 0.9], [150, 2.4, 0.9], [270, 1]], high: [[270, 1.5, 1.3], [210, 2.4, 0.9], [330, 2.4, 0.9], [90, 1]] }] },
  // One crystal broken across the middle, its halves a little apart and no longer in line.
  { id: 'cracked', name: 'Cracked', wide: 0.32, parts: [
    { from: -1, to: -0.05, off: [0.07, 80], sides: six(0.84, 0.76, 0.82, 0.8, 0.84, 0.78), low: point(1.35, 0, 0.16, 0, 0.1, 0.04, 0.2), high: [[75, 0.75]] },
    { from: 0.1, to: 1, off: [0.07, 260], sides: six(0.84, 0.76, 0.82, 0.8, 0.84, 0.78), low: [[255, 0.75]], high: point(1.25, 0.18, 0, 0.1, 0, 0.22, 0) },
  ] },
  { id: 'sceptre', name: 'Sceptre', wide: 0.31, parts: [
    { from: -1, to: 0.4, sides: six(0.42, 0.38, 0.4, 0.42, 0.38, 0.4), low: point(1.5, 0, 0.1, 0, 0, 0.1, 0), high: point(1.3) },
    { from: -0.16, to: 1, sides: six(0.88, 0.82, 0.86, 0.88, 0.8, 0.86), low: point(0.6), high: point(1.2, 0, 0.15, 0, 0.2, 0, 0.1) },
  ] },
  { id: 'twin', name: 'Twin', wide: 0.33, parts: [
    { from: -1, to: 0.72, off: [0.42, 90], sides: six(0.5, 0.46, 0.5, 0.48, 0.46, 0.5), low: point(1.4, 0, 0.1, 0, 0.1), high: point(1.3, 0.1, 0, 0.1, 0) },
    { from: -0.66, to: 1, off: [0.46, 270], sides: six(0.44, 0.46, 0.42, 0.44, 0.46, 0.44), low: point(1.3, 0, 0.1, 0, 0.1), high: point(1.5, 0.1, 0, 0.1, 0) },
  ] },
  { id: 'cluster', name: 'Cluster', wide: 0.5, parts: [
    { from: -1, to: 1, sides: six(0.44, 0.4, 0.42, 0.44, 0.4, 0.42), low: point(1), high: point(1.5, 0.1, 0, 0.1, 0) },
    { from: -0.72, to: -0.72, lean: [36, 75, 0.95], sides: six(0.34, 0.3, 0.34, 0.3, 0.34, 0.3), low: point(1), high: point(1.9, 0, 0.1) },
    { from: -0.5, to: -0.5, lean: [30, 250, 1.1], sides: six(0.32, 0.29, 0.32, 0.3, 0.32, 0.29), low: point(1), high: point(1.9, 0.1, 0, 0.1) },
  ] },
];

const dot = (a: Place, b: Place) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const rad = (degrees: number) => (degrees * Math.PI) / 180;

/** The solid that is left inside these cuts: each side's own corners are what the others leave of it. */
function solid(cuts: readonly { n: Place; d: number }[]): Side[] {
  return cuts.map(({ n, d }, i) => {
    // A square on the cut, larger than any crystal, trimmed by the other cuts one after the other.
    const a: Place = Math.abs(n[0]) < 0.9 ? [0, n[2], -n[1]] : [n[2], 0, -n[0]], size = Math.hypot(...a), u = a.map((x) => x / size) as unknown as Place;
    const w: Place = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    let corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([p, q]) => ({ at: [0, 1, 2].map((k) => n[k] * d + 1e4 * (p * u[k] + q * w[k])) as unknown as Place, over: -1 }));
    cuts.forEach((cut, j) => {
      if (j === i) return;
      const left = corners.map((c) => cut.d - dot(cut.n, c.at)), kept: typeof corners = [];
      corners.forEach((c, k) => {
        const m = (k + 1) % corners.length, t = left[k] / (left[k] - left[m]), cross = () => c.at.map((x, q) => x + (corners[m].at[q] - x) * t) as unknown as Place;
        if (left[k] >= 0) { kept.push(c); if (left[m] < 0) kept.push({ at: cross(), over: j }); } else if (left[m] >= 0) kept.push({ at: cross(), over: c.over });
      });
      corners = kept;
    });
    return { n, d, corners };
  });
}

function cutsOf(part: Part, half: number): { n: Place; d: number }[] {
  const mid = ((part.from + part.to) / 2) * half, long = part.lean ? part.lean[2] : ((part.to - part.from) / 2) * half, out: { n: Place; d: number }[] = [];
  const add = (along: number, angle: number, round: number, d: number) => { const size = Math.hypot(along, round); out.push({ n: [along / size, (Math.sin(rad(angle)) * round) / size, (Math.cos(rad(angle)) * round) / size], d: d / size }); };
  for (const [angle, far] of part.sides) add((far * (part.taper ?? 0)) / long, angle, 1, far);
  for (const [cuts, way] of [[part.low, -1], [part.high, 1]] as const) for (const [angle, steep, short = 0] of cuts) add(way, angle, steep, long - Math.min(short, long / 2));
  const [lean, way] = part.lean ?? [0, 0], [far, round] = part.off ?? [0, 0], c = Math.cos(rad(lean)), s = Math.sin(rad(lean)), up = Math.sin(rad(way)), fore = Math.cos(rad(way));
  const moved: Place = [mid + long * (lean ? c : 0), far * Math.sin(rad(round)) + (lean ? long * s * up : 0), far * Math.cos(rad(round)) + (lean ? long * s * fore : 0)];
  return out.map(({ n, d }) => {
    const toward = n[1] * up + n[2] * fore, more = n[0] * s + toward * (c - 1), turned: Place = [n[0] * c - toward * s, n[1] + more * up, n[2] + more * fore];
    return { n: turned, d: d + dot(turned, moved) };
  });
}

/** A crystal exactly so long and so thick, as its solids about its middle. The thickness is that of all it sweeps as it turns. */
export function crystalSolids(id: string, long: number, thick: number): Solid[] {
  const { parts } = CRYSTALS.find((c) => c.id === id) ?? CRYSTALS[0];
  const solids = parts.map((part) => solid(cutsOf(part, long / thick))), all = solids.flat().flatMap((s) => s.corners.map((c) => c.at));
  const low = Math.min(...all.map((p) => p[0])), high = Math.max(...all.map((p) => p[0])), mid = (low + high) / 2, along = long / (high - low), across = thick / 2 / Math.max(...all.map((p) => Math.hypot(p[1], p[2])));
  return solids.map((sides) => sides.map(({ n, d, corners }) => {
    const m: Place = [n[0] / along, n[1] / across, n[2] / across], size = Math.hypot(...m);
    return { n: [m[0] / size, m[1] / size, m[2] / size], d: (d - n[0] * mid) / size, corners: corners.map((c) => ({ at: [(c.at[0] - mid) * along, c.at[1] * across, c.at[2] * across], over: c.over })) };
  }));
}
/** How long and how thick a crystal is at its largest in a space of w by h, leaned by `tilt`: in its own proportions, and with room to turn all the way round. */
export function crystalSize(id: string, tilt: number, w: number, h: number): { long: number; thick: number } {
  const { wide } = CRYSTALS.find((c) => c.id === id) ?? CRYSTALS[0], cos = Math.abs(Math.cos(tilt)), sin = Math.abs(Math.sin(tilt));
  const corners = crystalSolids(id, 1, wide).flat().flatMap((s) => s.corners.map(({ at }) => [Math.abs(at[0]), Math.hypot(at[1], at[2])]));
  const reach = (along: number, out: number) => 2 * Math.max(...corners.map(([a, r]) => a * along + r * out)), long = Math.max(0.01, Math.min(w / reach(cos, sin), h / reach(sin, cos)));
  return { long, thick: long * wide };
}

/** Draw solids about the middle of the pen's box, leaned by `tilt` and turned about the length by `spin`, both in radians. */
export function drawCrystal(pen: Pen, solids: readonly Solid[], tilt: number, spin: number, filled: boolean, t: number): void {
  const cx = (pen.w - 1) / 2, cy = (pen.h - 1) / 2, c = Math.cos(tilt), s = Math.sin(tilt), cs = Math.cos(spin), sn = Math.sin(spin);
  const place = ([a, y, z]: Place): Place => { const down = y * cs + z * sn; return [a * c - down * s, a * s + down * c, z * cs - y * sn]; };
  const parts = solids.map((sides) => sides.map(({ n, d, corners }) => ({ n: place(n), d, corners: corners.map(({ at, over }) => ({ at: place(at), over })) })));
  /** How near a part is at a place on the screen, and which of its sides is seen there. */
  let side = -1;
  const near = (part: (typeof parts)[number], x: number, y: number): number => {
    let top = Infinity, under = -Infinity; side = -1;
    for (let i = 0; i < part.length; i++) {
      const { n, d } = part[i], left = d - n[0] * x - n[1] * y;
      if (n[2] > 1e-9) { if (left / n[2] < top) { top = left / n[2]; side = i; } } else if (n[2] < -1e-9) under = Math.max(under, left / n[2]); else if (left < 0) return -Infinity;
    }
    return top >= under ? top : -Infinity;
  };

  // What is in front at each dot: the part, lit by the side it shows.
  const front = new Int8Array(pen.w * pen.h).fill(-1);
  for (let y = 0; y < pen.h; y++) for (let x = 0; x < pen.w; x++) {
    let best = -Infinity, seen = -1;
    parts.forEach((part, i) => { const z = near(part, x - cx, y - cy); if (z > best) { best = z; seen = side; front[y * pen.w + x] = i; } });
    if (!filled || seen < 0) continue;
    // Lit from the upper left, in a few even shades: more would run together as dots.
    const { n } = parts[front[y * pen.w + x]][seen], lit = Math.max(0, -0.42 * n[0] - 0.62 * n[1] + 0.66 * n[2]);
    pen.dot(x, y, Math.max(0.06, Math.min(4, Math.floor(lit * 5.2)) / 4));
  }
  const put = (x: number, y: number, b: number) => {
    const x0 = Math.round(x - (t - 1) / 2), y0 = Math.round(y - (t - 1) / 2);
    for (let yy = Math.max(0, y0); yy < Math.min(pen.h, y0 + t); yy++) for (let xx = Math.max(0, x0); xx < Math.min(pen.w, x0 + t); xx++) pen.px[yy * pen.w + xx] = b;
  };
  /** Every dot of the edges that are seen: the inner ones, between two sides, or the ones round the outside. */
  const edges = (inner: boolean, b: number) => parts.forEach((part, i) => part.forEach(({ n, corners }, j) => {
    if (n[2] <= 1e-6) return;
    corners.forEach(({ at: from, over }, k) => {
      const to = corners[(k + 1) % corners.length].at, between = over >= 0 && part[over].n[2] > 1e-6;
      if (between !== inner || (between && over < j) || Math.hypot(to[0] - from[0], to[1] - from[1]) < 1e-6) return;
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1]))));
      for (let q = 0; q <= steps; q++) {
        const [x, y, z] = [0, 1, 2].map((m) => from[m] + ((to[m] - from[m]) * q) / steps);
        // Behind another part it is hidden. In front of one, a filled part is set off by the dark line where the two meet.
        if (parts.some((other, o) => o !== i && near(other, x, y) > (filled && !inner ? -Infinity : z + 0.5))) continue;
        put(cx + x, cy + y, b);
      }
    });
  }));
  if (filled) edges(true, 0); else { edges(true, 1); edges(false, 1); }
  // Where two parts meet is no edge of either, so it gets a line of its own. An outline may have drawn one there already.
  const drawn = pen.px.slice(), at = (from: Int8Array | Float32Array, x: number, y: number) => (x >= 0 && y >= 0 && x < pen.w && y < pen.h ? from[y * pen.w + x] : -1);
  if (parts.length > 1) for (let y = 0; y < pen.h; y++) for (let x = 0; x < pen.w; x++) for (const [dx, dy] of [[1, 0], [0, 1]]) {
    const a = at(front, x, y), b = at(front, x + dx, y + dy);
    if (a >= 0 && b >= 0 && a !== b && (filled || ![-1, 0, 1, 2].some((k) => at(drawn, x + k * dx, y + k * dy) > 0))) put(x, y, filled ? 0 : 1);
  }
  if (filled) edges(false, 1);
}
