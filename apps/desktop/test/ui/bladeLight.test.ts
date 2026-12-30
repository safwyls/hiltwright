// @vitest-environment jsdom
// (jsdom, not plain Node: three.js looks for a window.)
// The demo room's blade light (bladeLight.ts): the numbers around the shaders. How they look is checked by eye, with
// scripts/shots.mjs.
import { describe, expect, it } from 'vitest';
import { FILM } from '@hiltwright/core';
import { ON_FILM, TIP_LENGTH, glsl } from '../../src/renderer/src/bladeFilm';
import { lampColour, lightMaterial, lightOf, setLight, stripByte, tipGeometry } from '../../src/renderer/src/bladeLight';
import { BLADE_DRAWINGS, DEFAULT_SCENE, cleanScene } from '../../src/shared/demoSettings';

describe('the light sliders', () => {
  it('give the look the owner picked where they start, so a scene saved before it has the look too', () => {
    const l = lightOf(cleanScene(DEFAULT_SCENE));
    expect(l.power).toBeCloseTo(9, 5); expect(l.halo).toBeCloseTo(0.36, 5); expect(l.spread).toBeCloseTo(0.85, 2);
    expect(l.lamps).toBeCloseTo(12.6, 5); expect(l.room).toBeCloseTo(0.55, 5);
  });

  it('each do more the further they are pushed, and nothing at 0', () => {
    for (const [key, part] of [['glow', 'halo'], ['glowSpread', 'spread'], ['bladeBrightness', 'power'], ['bladeLight', 'lamps'], ['roomLight', 'room']] as const) {
      const at = (v: number) => lightOf({ ...DEFAULT_SCENE, [key]: v })[part];
      expect(at(0), key).toBe(0); expect(at(0.5), key).toBeGreaterThan(at(0.25)); expect(at(1), key).toBeGreaterThan(at(0.5));
    }
    // The bloom pass blends its blurs by the radius: past 1 it would take light away.
    expect(lightOf({ ...DEFAULT_SCENE, glowSpread: 1 }).spread).toBe(1);
  });
});

describe('the LEDs on the way to the shaders', () => {
  it('go into the strip as sRGB bytes, which keep the steps of a dim LED apart', () => {
    expect([stripByte(0), stripByte(1), stripByte(-1), stripByte(2)]).toEqual([0, 255, 0, 255]);
    expect(stripByte(0.01) - stripByte(0.005)).toBeGreaterThan(5);
    let last = -1; for (let v = 0; v <= 1; v += 0.01) { expect(stripByte(v)).toBeGreaterThanOrEqual(last); last = stripByte(v); }
  });

  it('light the room in their own colour, and leave white white on a wide screen', () => {
    expect(lampColour(1, 0.2, 0, false)).toEqual([1, 0.2, 0]);
    for (const v of lampColour(1, 1, 1, true)) expect(v).toBeCloseTo(1, 2);
    const [r, g] = lampColour(1, 0, 0, true); expect(r).toBeGreaterThan(1); expect(g).toBeLessThan(0);
  });
});

describe('the ways to draw a blade', () => {
  it('each keep their own look with the sliders where they start, and every slider still moves them', () => {
    for (const drawing of BLADE_DRAWINGS) {
      const at = (s: Partial<typeof DEFAULT_SCENE>) => lightOf({ ...DEFAULT_SCENE, drawing, ...s });
      expect(at({ glowSpread: 0 }).spread).toBe(0); expect(at({ glowSpread: 1 }).spread).toBe(1);
      expect(at({ glow: 0 }).halo).toBe(0); expect(at({ roomLight: 0 }).room).toBe(0); expect(at({ bladeLight: 0 }).lamps).toBe(0);
      expect(at({ bladeBrightness: 2.4 }).power).toBeCloseTo(2 * at({}).power, 5);
    }
    const [film, core, hand] = BLADE_DRAWINGS.map((drawing) => lightOf({ ...DEFAULT_SCENE, drawing }));
    expect(film.spread).toBeCloseTo(0.85, 5); expect(core.spread).toBeCloseTo(0.55, 5); expect(hand.spread).toBeCloseTo(0.45, 5);
    expect(film.power).toBeGreaterThan(core.power); expect(core.power).toBeGreaterThan(hand.power);
    expect(film.pale).toEqual([FILM.pale, FILM.from, FILM.to]);
  });

  it('start on film for a scene saved before there was a choice, or with one there is not', () => {
    const { drawing: _none, ...older } = DEFAULT_SCENE;
    expect(cleanScene(older).drawing).toBe('film'); expect(cleanScene({ ...older, drawing: 'sepia' }).drawing).toBe('film');
    expect(cleanScene({ ...older, drawing: 'hand' }).drawing).toBe('hand');
  });

  it('reach the blade and its tip', () => {
    const m = lightMaterial(null); setLight(m, lightOf({ ...DEFAULT_SCENE, drawing: 'hand' }));
    expect([m.uniforms.power.value, m.uniforms.edge.value, m.uniforms.narrow.value]).toEqual([2.2, 0.45, 0.8]);
  });
});

describe('the tip', () => {
  it('is parabolic: as wide as the tube where they meet, longer than it is wide, and full until near the end', () => {
    const at = tipGeometry(0.0127).getAttribute('position'); const points = Array.from({ length: at.count }, (_v, i) => ({ y: at.getY(i) / 0.0127, r: Math.hypot(at.getX(i), at.getZ(i)) / 0.0127 }));
    const wide = (share: number) => Math.max(...points.filter((p) => p.y >= share * TIP_LENGTH - 1e-6).map((p) => p.r));
    expect(Math.min(...points.map((p) => p.y))).toBeCloseTo(0, 6); expect(Math.max(...points.map((p) => p.y))).toBeCloseTo(TIP_LENGTH, 5);
    expect(TIP_LENGTH).toBeGreaterThan(2); expect(wide(0)).toBeCloseTo(1, 5); expect(wide(0.5)).toBeGreaterThan(0.8); expect(wide(0.95)).toBeLessThan(0.4);
  });
});

describe('the shader for a blade on film', () => {
  it('uses the numbers core has, as GLSL can read them', () => {
    expect([glsl(3), glsl(0.05), glsl(7.5)]).toEqual(['3.0', '0.05', '7.5']);
    for (const n of Object.values(FILM)) expect(ON_FILM).toContain(glsl(n));
  });
});
