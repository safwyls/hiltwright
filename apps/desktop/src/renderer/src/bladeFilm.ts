// How a blade's light becomes a picture, as shader code: the same steps as onFilm in packages/core/src/bladeColour.ts,
// for the demo room (bladeLight.ts, three.js) and the small previews (bladeRender.ts, PixiJS). Its numbers come from
// there, so a change to one is a change to all three. No three.js or PixiJS in here: the previews must not load the room.

import { FILM } from '@hiltwright/core';

/**
 * How long the blade's tip is, in radii. Most sabers have a parabolic one, a little longer than it is wide: its sides
 * leave the tube almost straight and round over near the end. (1 would be a round one.)
 */
export const TIP_LENGTH = 2.2;

/** A number the way GLSL wants one: with a decimal point. */
export const glsl = (n: number): string => (Number.isInteger(n) ? n.toFixed(1) : String(n));

/**
 * `vec3 onFilm(vec3 light)`: light of any strength in, what a screen can show out, both linear. With a second argument it
 * pales by other numbers than core's: how white it gets, and the strengths it does so between. `vec3 screen(vec3)` encodes it.
 */
export const ON_FILM = `
vec3 onFilm(vec3 light, vec3 pale) {
  float peak = max(light.r, max(light.g, light.b));
  float shown = 1.0 - exp(-peak * ${glsl(FILM.exposure)});
  return shown * mix(light / max(peak, 1e-5), vec3(1.0), pale.x * smoothstep(pale.y, pale.z, peak));
}
vec3 onFilm(vec3 light) { return onFilm(light, vec3(${glsl(FILM.pale)}, ${glsl(FILM.from)}, ${glsl(FILM.to)})); }
vec3 screen(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
`;
