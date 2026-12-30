// The line that says a style's light for a dark blade has no sound to play with (offSounds.ts).
import { describe, expect, it } from 'vitest';
import type { OffEffect } from '@hiltwright/core';
import { missingOffSounds } from '../src/renderer/src/offSounds';

const look = { id: 'x', name: 'Forge' };
/** A style whose lights go by the sound: nothing to see when that sound has no length. */
const shows = (...effects: OffEffect[]) => (_: string, e: OffEffect, sound = 1) => sound > 0 && effects.includes(e);

describe('a light with no sound to play with', () => {
  it('is named with the font and what the font lacks', () => {
    const both = shows('EFFECT_PREON', 'EFFECT_POSTOFF');
    expect(missingOffSounds(look, 'Alpha', { preon: false, postoff: true }, both)).toBe('Alpha has no preon sound, so the light Forge has for before ignition does not play.');
    expect(missingOffSounds(look, 'Alpha', { preon: true, postoff: false }, both)).toBe('Alpha has no postoff sound, so the light Forge has for after retraction does not play.');
    expect(missingOffSounds(look, 'Alpha', { preon: false, postoff: false }, both)).toBe('Alpha has no preon or postoff sound, so the light Forge has for before ignition and after retraction does not play.');
  });

  it('plays over the blade all the same when a preon light has a time of its own', () => {
    const set = (_: string, e: OffEffect, sound = 1) => e === 'EFFECT_PREON' || sound > 0;
    const over = 'Alpha has no preon sound, so the blade lights at once and the light Forge has for before ignition plays over the blade.';
    expect(missingOffSounds(look, 'Alpha', { preon: false, postoff: true }, set)).toBe(over);
    expect(missingOffSounds(look, 'Alpha', { preon: false, postoff: false }, set)).toBe(`${over} Alpha has no postoff sound either, so the light for after retraction does not play.`);
    expect(missingOffSounds(look, 'Alpha', { preon: true, postoff: true }, set)).toBeNull();
  });

  it('is nothing when the font has the sound, or the style shows nothing then', () => {
    expect(missingOffSounds(look, 'Alpha', { preon: true, postoff: true }, shows('EFFECT_PREON', 'EFFECT_POSTOFF'))).toBeNull();
    expect(missingOffSounds(look, 'Alpha', { preon: false, postoff: false }, shows())).toBeNull();
    expect(missingOffSounds(look, 'Alpha', { preon: true, postoff: false }, shows('EFFECT_PREON'))).toBeNull();
  });
});
