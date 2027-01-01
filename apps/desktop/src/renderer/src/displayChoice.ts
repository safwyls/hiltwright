// What a saber's card needs for its display (docs/display-plan.md): its pictures put on, put on again after a change, or
// taken off. Picked on Install › Display, and done on Install › Card with the fonts and the voice pack.
//
// A card in a reader says which set it has (the mark in the note Hiltwright leaves there). With the card in the saber
// that cannot be read, so the set last put on is remembered per saber on this computer.

import { cardPictures, contentHash, displayMark, type DisplayCard } from '@hiltwright/core';
import type { DisplayOnCard } from '../../shared/api';

export type DisplayNeed = 'put' | 'change' | 'remove';

/**
 * Whether the card needs its display pictures changed. `want` is what the saber's display should show (null: nothing of
 * ours); `onCard` what a card in a reader has, or null when it is not read that way; `last` the mark last put on.
 * A saber without a display needs nothing: pictures left on its card are never shown. With no picture picked there may
 * still be presets whose fonts name a folder for one, and the card has to have those ('put', displayNeedText's 'folders').
 */
export function displayWork(o: { hasDisplay: boolean; want: DisplayCard | null; onCard: Pick<DisplayOnCard, 'mark' | 'ours'> | null; last: string | null }): DisplayNeed | null {
  if (!o.hasDisplay) return null;
  const had = o.onCard ? o.onCard.ours : o.last !== null;
  if (!o.want) return had ? 'remove' : null;
  if (displayMark(o.want, contentHash) === (o.onCard ? o.onCard.mark : o.last)) return null;
  return !had ? 'put' : cardPictures(o.want).length ? 'change' : 'remove';
}

/** One line on what the card needs, for the Card step. `what` is how many pictures there are and their size; empty for folders alone. */
export function displayNeedText(why: DisplayNeed, what: string): string {
  switch (why) {
    case 'put': return what ? `Copy the display’s pictures (${what}).` : 'Make the folders the presets look for their own display pictures in.';
    case 'change': return `Copy the display’s pictures again (${what}): they have changed since.`;
    case 'remove': return 'Take the display’s pictures off: none are picked now.';
  }
}

interface KeyStore { getItem(k: string): string | null; setItem(k: string, v: string): void }
const KEY = 'hiltwright.displayOn';
const store = (): KeyStore | null => (globalThis as { localStorage?: KeyStore }).localStorage ?? null;
const readAll = (): Record<string, string> => {
  try { const t = JSON.parse(store()?.getItem(KEY) ?? '{}') as unknown; return t && typeof t === 'object' ? (t as Record<string, string>) : {}; } catch { return {}; }
};

/** The mark of the pictures last put on this saber's card, or null when there are none of ours on it as far as is known. */
export function displayLastOn(saberId: string): string | null {
  const v = readAll()[saberId];
  return typeof v === 'string' ? v : null;
}

export function rememberDisplayOn(saberId: string, mark: string | null): void {
  const { [saberId]: _was, ...rest } = readAll();
  try { store()?.setItem(KEY, JSON.stringify(mark ? { ...rest, [saberId]: mark } : rest)); } catch { /* not kept: asked again next time */ }
}
