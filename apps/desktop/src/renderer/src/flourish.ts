// How the saber in the demo room moves by itself to show a style off: a blade that answers a swing shows nothing while it
// hangs still. Only the moves are here, as times and places; demoScene.ts carries them out through the same wrist that
// follows the owner's drag, so the blade turns at a speed a real swing would have.

import type { LookDef } from '@hiltwright/core';

/** One place to go to, `at` milliseconds from the start. */
export type Move = { at: number } & (
  /** A swing: where the hand goes when the hilt is held (across and up, metres), and where the blade points when it is steered (turn and tilt, degrees). */
  | { hand: [number, number]; aim: [number, number] }
  | { tilt: number } | { twist: number }
  /** Back to how the owner had it. */
  | { back: true });

const LEFT = { hand: [-0.75, 1.15] as [number, number], aim: [-40, 15] as [number, number] };
const RIGHT = { hand: [0.8, 1.55] as [number, number], aim: [75, 32] as [number, number] };
/** An easy pair of swings, then fast ones, so a style that grows with speed is seen growing. */
export const SWINGS: readonly Move[] = [
  { at: 0, ...LEFT }, { at: 850, ...RIGHT }, { at: 1600, ...LEFT }, { at: 2050, ...RIGHT }, { at: 2500, ...LEFT }, { at: 2950, ...RIGHT }, { at: 3700, back: true },
];
/** The tip up, down past level, and back. */
export const TILTS: readonly Move[] = [{ at: 0, tilt: 80 }, { at: 1700, tilt: -55 }, { at: 3700, back: true }];
/** The hilt rolled one way and the other. */
export const TWISTS: readonly Move[] = [{ at: 0, twist: 150 }, { at: 1300, twist: -150 }, { at: 2900, back: true }];

const after = (first: readonly Move[], next: readonly Move[]): Move[] => { const end = (first[first.length - 1]?.at ?? -900) + 900; return [...first, ...next.map((m) => ({ ...m, at: m.at + end }))]; };

/** The moves that show what a style answers to: none for one that only changes by itself or when it is hit. */
export function movesFor(look: Pick<LookDef, 'code' | 'define'>): readonly Move[] {
  const code = look.define ?? look.code;
  let moves: readonly Move[] = [];
  if (/SwingSpeed|SwingAcceleration/.test(code)) moves = after(moves, SWINGS);
  if (/BladeAngle/.test(code)) moves = after(moves, TILTS);
  if (/TwistAngle/.test(code)) moves = after(moves, TWISTS);
  return moves;
}
