// Hiltwright's Unstable: a solid blade with dark cracks racing from the hilt to the tip, each swelling and fading in
// strength. There are two sets at two speeds, big ones with fast fine ones running between them. Only the blade's own
// colour is used, darker: a hot second colour is what used to turn a red blade orange.
//
// The recipe is written once here and built twice, as ProffieOS C++ and as a simulation, so the two cannot drift.

/** What the recipe is built from. `T` is a colour: C++ text, or the simulator's colour function. */
export interface CrackKit<T> {
  /** The blade's own colour. */
  blade: () => T;
  /** The blade's colour at a brightness that wanders at random between `lo` and `hi` of 32768, `pace` setting how fast. */
  crack: (pace: number, lo: number, hi: number) => T;
  /** Bands of these colours sliding along the blade, at a speed that wanders between `slow` and `fast`. Below 0 runs to the tip. */
  bands: (width: number, slow: number, fast: number, colours: T[]) => T;
}

const FULL = 32768;

/** `speed` and `depth` in percent: how fast the cracks race, and how dark they get (0 is no cracks at all). */
export function crackedBlade<T>(kit: CrackKit<T>, speed = 100, depth = 100): T {
  const { blade } = kit;
  const at = (v: number) => FULL - Math.round(((FULL - v) * depth) / 100);
  const pace = (v: number) => Math.round((v * speed) / 100);
  const crack = (p: number, lo: number, hi: number) => kit.crack(p, at(lo), at(hi));
  const bands = (width: number, slow: number, fast: number, colours: T[]) => kit.bands(width, pace(slow), pace(fast), colours);
  const fine = () => bands(1000, -7000, -9500, [blade(), blade(), crack(1500, 3000, 24000), blade(), blade(), blade(), crack(1800, 3000, 26000)]);
  return bands(1500, -3500, -5500, [fine(), crack(1500, 0, 9000), fine(), fine(), crack(1300, 0, 12000), fine(), fine()]);
}

/** Unstable as ProffieOS C++, over `colour`. */
export function crackedCpp(colour: string, speed = 100, depth = 100): string {
  return crackedBlade<string>({
    blade: () => colour,
    crack: (pace, lo, hi) => `Mix<Scale<SlowNoise<Int<${pace}>>, Int<${lo}>, Int<${hi}>>, Black, ${colour}>`,
    bands: (width, slow, fast, colours) => `StripesX<Int<${width}>, Scale<SlowNoise<Int<2500>>, Int<${slow}>, Int<${fast}>>, ${colours.join(', ')}>`,
  }, speed, depth);
}
