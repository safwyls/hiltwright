// @vitest-environment jsdom
// (jsdom, not plain Node: importing bladeRender or demoScene needs a window, as pixi.js and three look for one.)
// How a blade colour looks lit (litColour, litHex in bladeRender.ts) and how many LEDs a blade holds (ledsFor in
// demoScene.ts): small pure helpers behind the Style editor's swatches and the demo room's blade length.
import { describe, expect, it } from 'vitest';
import { litColour, litHex } from '../../src/renderer/src/bladeRender';
import { ledsFor } from '../../src/renderer/src/demoScene';

const channels = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

describe('litColour', () => {
  it('shows black as black', () => {
    expect(litColour([0, 0, 0])).toBe('#000000');
  });

  it('shows full white as a very light colour', () => {
    for (const c of channels(litColour([1, 1, 1]))) expect(c).toBeGreaterThanOrEqual(0xf0);
  });

  it('always gives a lowercase #rrggbb', () => {
    for (const v of [[0, 0, 0], [1, 1, 1], [0.5, 0.2, 0.9], [2, -1, 0.3], [0.001, 0.999, 0.5]] as [number, number, number][]) {
      expect(litColour(v)).toMatch(/^#[0-9a-f]{6}$/);
      expect(litColour(v)).toHaveLength(7);
    }
  });

  it('never makes a channel darker when its input gets brighter', () => {
    for (let ch = 0; ch < 3; ch++) {
      let last = -1;
      for (let i = 0; i <= 20; i++) {
        const v: [number, number, number] = [0.3, 0.6, 0.1];
        v[ch] = i / 20;
        const out = channels(litColour(v))[ch];
        expect(out).toBeGreaterThanOrEqual(last);
        last = out;
      }
    }
  });

  it('clamps values above 1 to 1', () => {
    expect(litColour([5, 1.5, 1])).toBe(litColour([1, 1, 1]));
    expect(litColour([2, 0.4, 0])).toBe(litColour([1, 0.4, 0]));
  });

  it('counts negative values as 0', () => {
    expect(litColour([-1, -0.5, 0.4])).toBe(litColour([0, 0, 0.4]));
    expect(litColour([-3, -3, -3])).toBe('#000000');
  });

  it('keeps a pure primary in its own channel', () => {
    const [r, g, b] = channels(litColour([1, 0, 0]));
    expect(r).toBeGreaterThan(g);
    expect(r).toBeGreaterThan(b);
  });
});

describe('litHex', () => {
  it('is litColour of the colour with each channel over 255', () => {
    expect(litHex('#ff8000')).toBe(litColour([1, 128 / 255, 0]));
    expect(litHex('#0a141e')).toBe(litColour([10 / 255, 20 / 255, 30 / 255]));
  });

  it('does not need the #, and ignores case', () => {
    expect(litHex('ff8000')).toBe(litHex('#ff8000'));
    expect(litHex('#FF8000')).toBe(litHex('#ff8000'));
    expect(litHex('AbCdEf')).toBe(litHex('#abcdef'));
  });

  it('treats anything that is not six hex digits as white', () => {
    const white = litColour([1, 1, 1]);
    for (const bad of ['', '#fff', '#ff80', '#ff80000', 'zzzzzz', '#gg0000', 'red', '#ff 000']) expect(litHex(bad)).toBe(white);
  });

  it('shows black as black', () => {
    expect(litHex('#000000')).toBe('#000000');
  });
});

describe('ledsFor', () => {
  it('multiplies the length by the density, rounded to the nearest LED', () => {
    expect(ledsFor(1, 144)).toBe(144);
    expect(ledsFor(0.9, 144)).toBe(130);
    expect(ledsFor(0.5, 60)).toBe(30);
    expect(ledsFor(0.1, 144)).toBe(14);
    expect(ledsFor(0.1, 150)).toBe(15);
  });

  it('rounds up from a half', () => {
    expect(ledsFor(0.5, 3)).toBe(2);
    expect(ledsFor(0.4, 3)).toBe(1);
  });

  it('never gives fewer than one LED', () => {
    expect(ledsFor(0, 144)).toBe(1);
    expect(ledsFor(-1, 144)).toBe(1);
    expect(ledsFor(1, 0)).toBe(1);
    expect(ledsFor(0.001, 10)).toBe(1);
  });
});
