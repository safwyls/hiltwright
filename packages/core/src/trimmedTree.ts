// Hiltwright's Trimmed tree: a green blade with ornaments that keep their places and shimmer, and small gold bulbs between
// them that go off now and then, as old ones do when they get warm, and come back a moment later. Three layers: the tree,
// the ornaments and the bulbs. Places are shares of the blade, so the two sets stay clear of each other on any length.
//
// The numbers are written once here and built twice, as ProffieOS C++ and as a simulation (sim.ts), so the two cannot drift.

export type Led = readonly [number, number, number];

/** The colours of the tree and of the bulbs before the owner picks their own, as LED values. */
export const TREE_GREEN: Led = [0, 85, 2];
export const BULB_GOLD: Led = [255, 88, 0];

/** Where each ornament hangs (0 at the hilt, 32768 at the tip), its colour, and how fast it shimmers. */
export const ORNAMENTS: readonly { at: number; colour: Led; pace: number }[] = [
  { at: 2730, colour: [255, 0, 0], pace: 800 },
  { at: 8190, colour: [255, 105, 0], pace: 600 },
  { at: 13650, colour: [0, 20, 255], pace: 900 },
  { at: 19110, colour: [255, 150, 50], pace: 700 },
  { at: 24570, colour: [255, 0, 0], pace: 850 },
  { at: 30030, colour: [0, 20, 255], pace: 650 },
];
/** An ornament: how wide its light is, how wide the dark ring around it, and how dim the shimmer gets. */
export const ORNAMENT = { light: 2850, ring: 2700, low: 12000 } as const;

/** Where the gold bulbs sit: between the ornaments, a little off the middle, as on a real string. */
export const BULBS: readonly number[] = [5270, 11110, 16230, 21980, 27180];
/**
 * A bulb: how wide its light is and how wide it is with the dark around it, how long it stays on and goes off for (a new
 * time between the two every time), and how it fades, in ms. The dark is there because gold beside green reads as yellow.
 */
export const BULB = { light: 750, ring: 1500, on: [1300, 5200], off: [250, 900], warm: 160, cool: 90 } as const;

const rgb = (c: Led) => `Rgb<${c.join(',')}>`;
const section = (at: number, width: number) => `LinearSectionF<Int<${at}>, Int<${width}>>`;
const between = ([lo, hi]: readonly [number, number]) => `Scale<RandomF, Int<${lo}>, Int<${hi}>>`;

const share = (v: number, percent: number) => Math.round((v * percent) / 100);

const ornament = (at: number, colour: string, pace: number, size = 100): string =>
  `AlphaL<Mix<Mult<Bump<Int<${at}>, Int<${share(ORNAMENT.light, size)}>>, Scale<SlowNoise<Int<${pace}>>, Int<${ORNAMENT.low}>, Int<32768>>>, Black, ${colour}>, ${section(at, share(ORNAMENT.ring, size))}>`;
const bulb = (at: number, colour: string, pace = 100): string => {
  const stays = ([lo, hi]: readonly [number, number]) => between([share(lo, 10000 / pace), share(hi, 10000 / pace)]);
  return `TransitionLoopL<TrConcat<TrExtendX<${stays(BULB.on)}, TrFade<${BULB.warm}>>, AlphaL<Mix<${section(at, BULB.light)}, Black, ${colour}>, ${section(at, BULB.ring)}>, TrExtendX<${stays(BULB.off)}, TrFade<${BULB.cool}>>>>`;
};

/** The bulbs by themselves, as one layer for any blade. `pace` in percent: how often they go off and come back. */
export const bulbsCpp = (gold: string, pace = 100): string => `Layers<${BULBS.map((at) => bulb(at, gold, pace)).join(',\n    ')}>`;
/** The ornaments by themselves, as one layer for any blade, a colour for each. `pace` and `size` in percent. */
export const ornamentsCpp = (colours: readonly string[], { pace = 100, size = 100 } = {}): string =>
  `Layers<${ORNAMENTS.map((o, i) => ornament(o.at, colours[i], share(o.pace, pace), size)).join(',\n    ')}>`;

/** The whole of it as ProffieOS C++, over a blade of `tree` with bulbs of `gold`. */
export const trimmedTreeCpp = (tree: string, gold: string): string =>
  `Layers<${tree},
  ${ornamentsCpp(ORNAMENTS.map((o) => rgb(o.colour)))},
  ${bulbsCpp(gold)}>`;
