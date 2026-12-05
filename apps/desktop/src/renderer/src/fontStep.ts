// The demo room's previous and next font buttons: which font one press goes to, in the order the font list shows.

/**
 * The font before (`step` -1) or after (+1) `current` in `names`, going round from the last to the first and back.
 * With no font chosen yet, next is the first font and previous the last. Null when there is no font to go to.
 */
export function stepFont(names: readonly string[], current: string, step: 1 | -1): string | null {
  if (!names.length) return null;
  const i = names.indexOf(current);
  if (i < 0) return step > 0 ? names[0] : names[names.length - 1];
  const next = names[(i + step + names.length) % names.length];
  return next === current ? null : next;
}
