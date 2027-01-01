// English in Tengwar, the Elvish letters of J.R.R. Tolkien. Tengwar is not one sign for one letter: consonants have signs,
// vowels are marks above the consonant that follows them, and pairs such as TH and SH have a sign together. This is the
// common way to write English by its spelling. N and M before a consonant are written out, which is the simplest form.
//
// The signs are drawn by hand in dots after the shapes of Alcarin Tengwar (see THIRD-PARTY-NOTICES.md).

import { blank, type Letter } from './alphabets';

/** Three rows for the vowel marks and the rising stems, five for the bodies, three for the falling stems and the marks below. */
export const TENGWAR_H = 11;
/** The row a mark below is on, unless the sign itself reaches that far. */
const LOW = 9;
/** Each sign: its rows, where the three dots of a mark above it begin, where those of a mark below begin, and that mark's row if it is not LOW. */
const SIGNS = {
  tinco: ['000000E0909090A0808080', 1, 2], parma: ['000000E0909090F8808080', 1, 2], calma: ['0000005090909070101010', 0, -1],
  quesse: ['000000F848484838080808', 1, 0], ando: ['000000EC929292A4808080', 2, 3], umbar: ['000000EC929292FF808080', 2, 3],
  anga: ['0000004A9292926E020202', 1, 1], ungwe: ['000000FF49494937010101', 3, 2], thule: ['808080E0909090A0000000', 2, 0],
  formen: ['808080E0909090F8000000', 2, 1], harma: ['1010105090909070000000', -1, 0], hwesta: ['080808F848484838000000', 0, 1],
  anto: ['808080EC929292A4000000', 3, 2], ampa: ['808080EC929292FF000000', 3, 3], unque: ['010101FF49494937000000', 2, 3],
  numen: ['000000EC929292A4000000', 2, 2], malta: ['000000EC929292FF000000', 2, 2], nwalme: ['000000FF49494937000000', 3, 3],
  ore: ['000000E0909090A0000000', 1, 0], vala: ['000000E0909090F8000000', 1, 1], anna: ['0000005090909070000000', 0, 0],
  romen: ['0000009050502040600000', 1, 1, 10], lambe: ['000000F840808888700000', 1, 1, 10], silme: ['10204080A0D09060000000', 0, 0],
  silmeTurned: ['0000006090907020400000', 0, 0, 10], esse: ['1020406080A09060000000', 0, 0], esseTurned: ['0000006090201090600000', 0, 0, 10],
  hyarmen: ['8040402020509088000000', 3, 1], hwestaSindarinwa: ['1010105090909078000000', -1, 1], short: ['0000008080808080000000', -1, -1],
  long: ['0000008080808080808080', -1, -1], comma: ['0000000000800000000000', 0, 0], stop: ['0000000080008000000000', 0, 0],
  colon: ['0000008000800080000000', 0, 0], exclaim: ['0040808040404080000000', 0, 0], question: ['00609090A09090E0808000', 0, 0],
} as const satisfies Record<string, readonly [hex: string, over: number, under: number, low?: number]>;
type Sign = keyof typeof SIGNS;

/** The vowel marks: two rows of three dots. */
const VOWELS: Record<string, readonly [number, number]> = { A: [2, 5], E: [1, 2], I: [0, 2], O: [3, 4], U: [6, 1] };
const BELOW = { none: 0, dot: 2, bar: 7 };
/** A sign with the vowel over it and the mark below it. */
interface Placed { id: Sign; over: string; below: keyof typeof BELOW }

/** A mark that reaches past the side of its sign makes the letter wider. */
function drawn({ id, over, below }: Placed): Letter {
  const [hex, overAt, underAt, low = LOW] = SIGNS[id] as readonly [string, number, number, number?];
  // Four dots of room at the right, and the rest of the number at the left, for a mark that starts before the sign.
  const rows = Array.from({ length: TENGWAR_H }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16) << 4);
  VOWELS[over]?.forEach((dots, row) => { rows[row] |= dots << (9 - overAt); });
  rows[low] |= BELOW[below] << (9 - underAt);
  const all = rows.reduce((a, b) => a | b, 0), spare = 31 - Math.clz32(all & -all);
  return { w: 32 - Math.clz32(all) - spare, rows: rows.map((r) => r >> spare) };
}

const PAIRS: Record<string, Sign> = { SH: 'harma', CH: 'calma', PH: 'formen', GH: 'unque', WH: 'hwestaSindarinwa', NG: 'nwalme', KH: 'hwesta', CK: 'quesse' };
const ONES: Record<string, Sign> = { T: 'tinco', P: 'parma', K: 'quesse', C: 'quesse', Q: 'quesse', D: 'ando', B: 'umbar', J: 'anga', G: 'ungwe', F: 'formen', V: 'ampa', N: 'numen', M: 'malta', W: 'vala', Y: 'anna', L: 'lambe', H: 'hyarmen' };
const STOPS: Record<string, Sign> = { ',': 'comma', '.': 'stop', ':': 'colon', ';': 'colon', '!': 'exclaim', '?': 'question' };
/** The words that start with the TH of "the". The TH of "three" has another sign. */
const SOFT_TH = /^(THE|THEE|THEIRS?|THEM|THEN|THENCE|THERE|THEREFORE|THESE|THEY|THINE|THIS|THOSE|THOU|THOUGH|THUS|THY|THAT|THAN)$/;
const isVowel = (c: string) => c in VOWELS;

/** One word, in capitals. */
function word(w: string): Placed[] {
  const out: Placed[] = [], soft = SOFT_TH.test(w);
  let vowel = '';
  const put = (id: Sign, below: Placed['below'] = 'none') => { out.push({ id, over: vowel, below }); vowel = ''; };
  /** A vowel with no consonant after it stands on a short stem. */
  const carry = () => { if (vowel) put('short'); };
  for (let i = 0; i < w.length;) {
    const c = w[i], next = w[i + 1] ?? '', two = c + next, last = out.at(-1);
    if (isVowel(c)) {
      if (c === 'E' && !next && vowel) { put('short', 'dot'); i++; }
      // A silent E at the end is a dot below the consonant before. In "the" and "me" there is no other vowel, and the E is heard.
      else if (c === 'E' && !next && last?.below === 'none' && !isVowel(w[i - 1]) && /[AEIOUY]/.test(w.slice(0, -1))) { last.below = 'dot'; i++; }
      else if (c === next) { carry(); vowel = c; put('long'); i += 2; }
      else if (next === 'I' && !w.startsWith('NG', i + 2)) { carry(); vowel = c; put('anna'); i += 2; }
      else if (next === 'U') { carry(); vowel = c; put('vala'); i += 2; }
      else { carry(); vowel = c; i++; }
      continue;
    }
    if (two === 'TH') { put(soft || (i > 0 && w.startsWith('ER', i + 2)) ? 'anto' : 'thule'); i += 2; continue; }
    if (two === 'QU') { put('quesse'); put('vala'); i += 2; continue; }
    if (PAIRS[two]) { put(PAIRS[two]); i += 2; continue; }
    const twice = c === next, below = twice ? 'bar' : 'none', after = w[i + (twice ? 2 : 1)] ?? '';
    // S and Z reach up to where a vowel mark goes, so under one they are turned over. A soft C is the turned S.
    if (c === 'S') put(vowel ? 'silmeTurned' : 'silme', below);
    else if (c === 'C' && /[EIY]/.test(next)) put('silmeTurned');
    else if (c === 'Z') put(vowel ? 'esseTurned' : 'esse', below);
    else if (c === 'R') put(/[AEIOUY]/.test(after) ? 'romen' : 'ore', below);
    else if (c === 'X') { put('quesse'); put('silme'); }
    else put(ONES[c], below);
    i += twice ? 2 : 1;
  }
  carry();
  return out;
}

/** A text in Tengwar. Numbers, and the signs it has none for, come from `other` and stand on the same line. */
export function spellTengwar(text: string, other: (c: string) => Letter): Letter[] {
  const out: Letter[] = [];
  for (const [part] of text.toUpperCase().replace(/(?<=[A-Z])['’](?=[A-Z])/g, '').matchAll(/[A-Z]+|[^A-Z]/gu)) {
    if (/[A-Z]/.test(part)) out.push(...word(part).map(drawn));
    else if (part === ' ') out.push(blank(3));
    else if (STOPS[part]) out.push(drawn({ id: STOPS[part], over: '', below: 'none' }));
    else { const l = other(part); out.push({ w: l.w, rows: [...l.rows, 0, 0, 0] }); }
  }
  return out;
}
