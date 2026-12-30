// The glow at the tip for a stab and a drag, shaped so that the tip is the colour that was picked.
//
// ProffieOS draws both with a SmoothStep<LOCATION, SIZE>: nothing before LOCATION - SIZE/2, all of the colour from
// LOCATION + SIZE/2, and half of it at LOCATION. Its own LOCATION is 32000 of 32768, with a SIZE of up to 14000, so the
// blade ends half way up the slope: a stab only ever shows 57% of its colour on a level blade and a drag 85%, with the
// blade showing through. Here the slope always ends at the tip or before, by keeping SIZE to twice the glow's reach.

const BLADE = 32768;

export type TipKind = 'stab' | 'drag';
/** ProffieOS's own SIZE for each: at one end of the blade's angle (stab) or twist (drag), and at the other. */
const SIZES: Record<TipKind, readonly [number, number]> = { stab: [14000, 8000], drag: [2000, 10000] };
/** How far down from the tip the glow is at half strength, as a percentage of the blade, unless a style says otherwise. */
export const TIP_REACH: Record<TipKind, number> = { stab: 12, drag: 5 };

export interface TipGlow { from: number; to: number; at: number }
/** SIZE1, SIZE2 and LOCATION for a glow that is half its colour `reach` blade units from the tip, and all of it at the tip. */
export function tipGlow(kind: TipKind, reach: number): TipGlow {
  const [from, to] = SIZES[kind].map((s) => Math.min(s, 2 * reach));
  return { from, to, at: BLADE - reach };
}
export const reachOf = (percent: number): number => Math.round((percent * BLADE) / 100);

/** The layer, for a colour written as style code. `inMs` and `outMs` are a stab's: how fast it runs in from the tip and back out. */
export function tipGlowCpp(kind: TipKind, colour: string, reach = reachOf(TIP_REACH[kind]), inMs = 600, outMs = 600): string {
  const { from, to, at } = tipGlow(kind, reach);
  const [way, name] = kind === 'stab' ? [`TrWipeIn<${inMs}>, TrWipe<${outMs}>`, 'ResponsiveStabL'] : ['TrInstant, TrInstant', 'ResponsiveDragL'];
  return `${name}<${colour}, ${way}, Int<${from}>, Int<${to}>, Int<${at}>>`;
}
