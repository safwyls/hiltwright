// The demo room's blade as a source of light, drawn the way a film camera takes one in.
//
// The LEDs' light is kept at its real strength, many times what a screen calls white, through the blur that makes the
// glow. Only the finished picture is brought down to what a screen can show, and each colour is brought down as a whole,
// so a red glow is as deep a red as the LED. Where the light is strongest it pales by a set amount: the white core.
// (Clipping each channel by itself, as the room once did, turned red to pink and blue to cyan.)

import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { FILM } from '@hiltwright/core';
import { DEFAULT_SCENE, type BladeDrawing, type SceneSettings } from '../../shared/demoSettings';
import { ON_FILM, TIP_LENGTH } from './bladeFilm';

/** One way to draw a lit blade, with the light sliders where they start. */
interface Drawing {
  /** How bright the LEDs are, against 1 for a screen's white. */
  power: number;
  /** The bloom pass's strength and radius (0 to 1). */
  halo: number; spread: number;
  /** The lamps along the blade that light the floor and the hilt. */
  lamps: number;
  /** The room's own lamps, turned down to let the blade light it. */
  room: number;
  /** How white the light gets where it is strongest, and between which strengths. */
  pale: readonly [number, number, number];
  /** How bright the tube's edge is against its middle, and how fast it gets there. */
  edge: number; narrow: number;
}
const DRAWINGS: Record<BladeDrawing, Drawing> = {
  // The owner picked this one from drawings beside a frame of Rogue One: a little punchier than a real blade, on purpose.
  // The small previews and the colours an assistant picks go by it too (core's bladeColour.ts), whatever the room is set to.
  film: { power: 9, halo: 0.36, spread: 0.85, lamps: 12.6, room: 0.55, pale: [FILM.pale, FILM.from, FILM.to], edge: 0.05, narrow: 2 },
  core: { power: 4.5, halo: 0.42, spread: 0.55, lamps: 7, room: 1, pale: [0.86, 3, 7.5], edge: 0.16, narrow: 1.6 },
  hand: { power: 2.2, halo: 0.55, spread: 0.45, lamps: 7, room: 1, pale: [0.3, 1.6, 4.2], edge: 0.45, narrow: 0.8 },
};

/** What the scene's settings mean to the shaders: each slider scales the drawing's own number, and its default leaves it alone. */
export function lightOf(s: SceneSettings): Drawing {
  const d = DRAWINGS[s.drawing]; const start = DEFAULT_SCENE;
  return {
    ...d,
    power: d.power * (s.bladeBrightness / start.bladeBrightness),
    halo: d.halo * (s.glow / start.glow),
    // From 0 at the slider's start, through the drawing's own spread at the default, to 1 at the end.
    spread: s.glowSpread ** (Math.log(d.spread) / Math.log(start.glowSpread)),
    lamps: d.lamps * (s.bladeLight / start.bladeLight),
    room: d.room * (s.roomLight / start.roomLight),
  };
}

/** The blade's tip, for a tube of that radius: its base at 0, where it meets the tube, and pointing up. */
export const tipGeometry = (radius: number): THREE.BufferGeometry =>
  new THREE.SphereGeometry(radius, 20, 20, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, TIP_LENGTH, 1);

/** An LED's duty as an sRGB byte: the strip's texture is one, which spends its steps where the eye needs them. */
export const stripByte = (v: number): number => Math.round(255 * (v <= 0.0031308 ? Math.max(0, v) * 12.92 : 1.055 * Math.min(1, v) ** (1 / 2.4) - 0.055));

/** The light of a blade's tube (`map`, the strip's texture) or of its tip (one LED's colour, `led`). */
export function lightMaterial(map: THREE.Texture | null): THREE.ShaderMaterial {
  const start = lightOf(DEFAULT_SCENE);
  return new THREE.ShaderMaterial({
    // `reach`: how much of the strip the tube shows, which during an ignition is only the lit part.
    uniforms: { map: { value: map }, led: { value: new THREE.Color(0, 0, 0) }, reach: { value: 1 }, power: { value: start.power }, edge: { value: start.edge }, narrow: { value: start.narrow } },
    vertexShader: `
      uniform float reach;
      varying float vAlong; varying vec3 vNormal; varying vec3 vAt; varying vec3 vAxis;
      void main() {
        vAlong = uv.y * reach; vNormal = normalMatrix * normal; vAxis = normalMatrix * vec3(0.0, 1.0, 0.0);
        vec4 at = modelViewMatrix * vec4(position, 1.0); vAt = at.xyz; gl_Position = projectionMatrix * at;
      }`,
    fragmentShader: `
      uniform sampler2D map; uniform vec3 led; uniform float power; uniform float edge; uniform float narrow;
      varying float vAlong; varying vec3 vNormal; varying vec3 vAt; varying vec3 vAxis;
      void main() {
        vec3 n = normalize(vNormal); vec3 eye = normalize(-vAt); vec3 axis = normalize(vAxis);
        // How squarely this spot faces the eye. On the tube, across it only: a blade leaned away must not dim. On the tip
        // that gives way to the plain angle toward the end, so there is no seam and the end fades out as the sides do.
        float along = dot(axis, eye); float up = clamp(dot(n, axis), 0.0, 1.0);
        float facing = clamp(dot(n, eye) / sqrt(max(1e-6, mix(1.0 - along * along, 1.0, up))), 0.0, 1.0);
        vec3 light = ${map ? 'texture2D(map, vec2(0.5, vAlong)).rgb' : 'led'};
        gl_FragColor = vec4(light * power * mix(edge, 1.0, pow(facing, narrow)), 1.0);
      }`,
  });
}

/** Draw a blade's light material as the settings now ask. */
export function setLight(m: THREE.ShaderMaterial, l: Drawing): void { m.uniforms.power.value = l.power; m.uniforms.edge.value = l.edge; m.uniforms.narrow.value = l.narrow; }

/** The last pass: the room with the blade's light and glow over it, for the screen. */
export function filmPass(glow: THREE.Texture): ShaderPass {
  const pass = new ShaderPass(new THREE.ShaderMaterial({
    uniforms: { roomTexture: { value: null }, glowTexture: { value: glow }, wide: { value: false }, pale: { value: new THREE.Vector3(...lightOf(DEFAULT_SCENE).pale) } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform sampler2D roomTexture; uniform sampler2D glowTexture; uniform bool wide; uniform vec3 pale; varying vec2 vUv;
      ${ON_FILM}
      // The room's colours are the web's. On a wide-colour canvas the same numbers would be stronger ones.
      const mat3 WEB_TO_WIDE = mat3(0.8225, 0.0332, 0.0171, 0.1774, 0.9669, 0.0724, 0.0, 0.0, 0.9108);
      float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453) - 0.5; }
      void main() {
        vec3 room = max(texture2D(roomTexture, vUv).rgb, 0.0);
        if (wide) room = WEB_TO_WIDE * room;
        vec3 light = onFilm(max(texture2D(glowTexture, vUv).rgb, 0.0), pale);
        // The more light there is, the less of the room behind it shows, in every channel alike: added on top instead,
        // the grey of the tube and the floor turns a red blade's darker spots pink.
        vec3 c = min(room, 1.0) * (1.0 - max(light.r, max(light.g, light.b))) + light;
        // Half a step of noise: a wide dark glow shows its steps as rings without it.
        gl_FragColor = vec4(screen(c) + grain(gl_FragCoord.xy) / 255.0, 1.0);
      }`,
  }), 'roomTexture');
  pass.needsSwap = true;
  return pass;
}

/**
 * An LED's colour as the room's lamps take it. An LED's red is purer than the web's reddest red, so on a screen that can
 * show more (Display P3) the blade is drawn in that screen's own colours. The room is not, so its lamps need the LED's
 * colour in the web's numbers, where a pure one has channels below 0.
 */
export const lampColour = (r: number, g: number, b: number, wide: boolean): [number, number, number] => (wide
  ? [1.2249 * r - 0.2247 * g, -0.042 * r + 1.0419 * g, -0.0196 * r - 0.0786 * g + 1.0979 * b]
  : [r, g, b]);
