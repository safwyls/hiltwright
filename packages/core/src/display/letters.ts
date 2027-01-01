// How a text becomes letters to draw, and how large and heavy those come out. The letters themselves are in alphabets.ts.

import { AUREBESH, BOONTA, FOIL, LATIN, PAIRS, PIXEL, RIM, UMBARAN, UNKNOWN, YAUTJA, type Letter } from './alphabets';
import { spellTengwar, TENGWAR_H } from './tengwar';

export { GLYPH_H, GLYPH_W, type Letter } from './alphabets';
/** What a text is written in. With `pairs`, two letters that Aurebesh has one sign for become that sign. */
export type Alphabet = 'latin' | 'aurebesh' | 'pairs' | 'pixel' | 'foil' | 'rim' | 'umbaran' | 'boonta' | 'yautja' | 'tengwar';
const SIGNS: Record<Exclude<Alphabet, 'tengwar'>, ReadonlyMap<string, Letter>> = { latin: LATIN, aurebesh: AUREBESH, pairs: AUREBESH, pixel: PIXEL, foil: FOIL, rim: RIM, umbaran: UMBARAN, boonta: BOONTA, yautja: YAUTJA };

/** Whether there is a letter for a character, in any alphabet, for the editor to say which one cannot be shown. */
export const hasGlyph = (c: string): boolean => LATIN.has(c.toUpperCase());
const plain = (c: string): Letter => LATIN.get(c) ?? UNKNOWN;
/** The sign of Boonta's ten that a letter shares. */
const shared = (c: string): string => (/^[A-Z]$/.test(c) ? '1234567890'[(c.charCodeAt(0) - 65) % 10] : c);
/** A text as the letters to draw, all with the same number of rows and standing on the same line. Lower case is drawn as capitals. */
export function spell(text: string, alphabet: Alphabet = 'latin'): Letter[] {
  let out: Letter[] = [];
  if (alphabet === 'tengwar') out = spellTengwar(text, plain);
  else {
    const chars = [...text].map((c) => c.toUpperCase()), signs = SIGNS[alphabet];
    for (let i = 0; i < chars.length; i++) {
      const pair = alphabet === 'pairs' ? PAIRS.get(chars[i] + chars[i + 1]) : undefined;
      if (pair) i++;
      out.push(pair ?? signs.get(alphabet === 'boonta' ? shared(chars[i]) : chars[i]) ?? plain(chars[i]));
    }
  }
  // An alphabet's letters are all as tall as its A. A sign borrowed from ours can be taller, and then the line is.
  const tall = Math.max(alphabet === 'tengwar' ? TENGWAR_H : SIGNS[alphabet].get(alphabet === 'boonta' ? '1' : 'A')!.rows.length, ...out.map((l) => l.rows.length));
  return out.map((l) => (l.rows.length === tall ? l : { w: l.w, rows: [...Array<number>(tall - l.rows.length).fill(0), ...l.rows] }));
}
/**
 * How many dots `n` dots of a letter come to at a scale. At a half scale, such as the 1.5 between small and double, the
 * strokes keep the thickness of the whole scale below and the letter is stretched between them: blocks of one and a half
 * dots cannot be drawn. An odd length stays one that has a middle, so that what was even on both sides still is.
 */
export function grown(n: number, scale: number): number {
  const low = Math.floor(n * scale);
  return Number.isInteger(n * scale) || (low - Math.floor(scale)) % 2 === 0 ? low : low + 1;
}
/** Where dot `i` of `n` begins at a scale. */
export function grownAt(i: number, n: number, scale: number): number {
  if (Number.isInteger(scale)) return i * scale;
  const last = grown(n, scale) - Math.floor(scale);
  return i * 2 < n ? Math.round((i * last) / Math.max(1, n - 1)) : last - Math.round(((n - 1 - i) * last) / Math.max(1, n - 1));
}
/** How heavy letters are. The dots they are made of stay where they are, and only the strokes between those change. */
export type Weight = 'light' | 'regular' | 'bold';
/** How thick the strokes are at a scale: the upright ones, then the level ones. One dot is the least there is, so small and medium letters are no thinner in light. */
export function strokes(scale: number, weight: Weight = 'regular'): [number, number] {
  const t = Math.floor(scale);
  if (weight === 'light') return [Math.ceil(t / 2), Math.ceil(t / 2)];
  if (weight === 'regular') return [t, t];
  const thick = Math.max(t + 1, Math.floor(t * 1.5));
  // The smallest letters have single dark dots between their level strokes, which thicker ones would fill.
  return [thick, scale > 1 ? thick : t];
}
/** The gap between two letters. */
export const gapAt = (scale: number): number => Math.round(scale);
export const letterWidth = (l: Letter, scale: number, weight?: Weight): number => grown(l.w, scale) - Math.floor(scale) + strokes(scale, weight)[0];
export const letterHeight = (l: Letter, scale: number, weight?: Weight): number => grown(l.rows.length, scale) - Math.floor(scale) + strokes(scale, weight)[1];
/** How wide a line of letters is, with a gap between each two. */
export const spelledWidth = (letters: readonly Letter[], scale: number, weight?: Weight): number => letters.reduce((w, l, i) => w + letterWidth(l, scale, weight) + (i ? gapAt(scale) : 0), 0);
