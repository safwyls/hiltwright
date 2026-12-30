// A light for before ignition or after retraction is timed by the font's preon or postoff sound, and does not play with a
// font that has no such sound. Said wherever a style and a font come together, as nothing on the blade would explain it.
// ProffieOS raises EFFECT_PREON with or without the sound, so a preon light with a time of its own does play, late:
// over the blade as it lights. EFFECT_POSTOFF is only ever raised for a font with the sound.

import type { OffEffect } from '@hiltwright/core';

export interface OffSounds { preon: boolean; postoff: boolean }

/** What this style has to show that this font has no sound for, or null when nothing is missing. */
export function missingOffSounds(look: { id: string; name: string }, font: string, has: OffSounds, shows: (lookId: string, effect: OffEffect, sound?: number) => boolean): string | null {
  const early = !has.preon && shows(look.id, 'EFFECT_PREON'); const postoff = !has.postoff && shows(look.id, 'EFFECT_POSTOFF');
  if (early && shows(look.id, 'EFFECT_PREON', 0)) {
    return `${font} has no preon sound, so the blade lights at once and the light ${look.name} has for before ignition plays over the blade.${postoff ? ` ${font} has no postoff sound either, so the light for after retraction does not play.` : ''}`;
  }
  const preon = early;
  if (!preon && !postoff) return null;
  const sounds = preon && postoff ? 'preon or postoff sound' : preon ? 'preon sound' : 'postoff sound';
  const when = preon && postoff ? 'before ignition and after retraction' : preon ? 'before ignition' : 'after retraction';
  return `${font} has no ${sounds}, so the light ${look.name} has for ${when} does not play.`;
}
