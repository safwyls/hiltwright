// A colour as it should look and the LED values that give it (bladeColour.ts). How LED values look lit is tested with the
// app's preview (apps/desktop/test/ui/litColour.test.ts).

import { describe, expect, it } from 'vitest';
import { FILM, PREVIEW_POWER, anotherColour, assistantColour, ledColour, litColour, litHex, onFilm, rgbTemplate, swatchHex, swatchToLed } from '../src/bladeColour';
import { CATALOGUE } from '../src/styleTree';

const parts = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** How far a colour has faded towards white, 0 for a pure one. */
const pale = (hex: string) => Math.min(...parts(hex)) / Math.max(...parts(hex));

describe('a blade on film', () => {
  it('keeps a colour the same colour at every strength, and pales only past the strength where it starts to', () => {
    for (const led of [[1, 0, 0], [0.01, 0.1, 1], [0.4, 0, 1], [1, 0.02, 0.02]]) for (const power of [0.05, 0.5, 1, 2, FILM.from]) {
      const seen = onFilm(led.map((v) => v * power)); const top = Math.max(...seen);
      led.forEach((v, i) => expect(seen[i] / top, `${led} at ${power}`).toBeCloseTo(v, 6));
    }
    // A pure red's core is white where the light is strongest, and never quite: it has some red left in it.
    const [r, g, b] = onFilm([FILM.to, 0, 0]);
    expect(g).toBe(b); expect(g).toBeGreaterThan(0.9); expect(g).toBeLessThan(r);
  });

  it('gets brighter the more light there is, and stays within what a screen can show', () => {
    let last = -1;
    for (let power = 0; power <= 20; power += 0.1) { const v = onFilm([power, power * 0.2, 0]); expect(v[0]).toBeGreaterThanOrEqual(last); for (const c of v) { expect(c).toBeGreaterThanOrEqual(0); expect(c).toBeLessThanOrEqual(1); } last = v[0]; }
    expect(onFilm([0, 0, 0])).toEqual([0, 0, 0]);
  });

  it('shows a style in its own colours in the small previews', () => {
    expect(PREVIEW_POWER).toBeLessThanOrEqual(FILM.from);
    // Red was drawn as #fc3f3f, a pink, and 5 in the other channels made it paler still.
    expect(parts(litHex('#ff0000')).slice(1)).toEqual([0, 0]); expect(pale(litHex('#ff0505'))).toBeLessThan(0.2);
  });
});

describe('the LED values for a colour', () => {
  it('keep a pure colour pure, and give what is dark enough light to be a blade', () => {
    expect(ledColour('#ff0000')).toEqual([255, 0, 0]); expect(ledColour('#ffffff')).toEqual([255, 255, 255]); expect(ledColour('#000000')).toEqual([0, 0, 0]);
    expect(Math.max(...ledColour('#200000')!)).toBe(Math.round(255 * 0.35));
    expect(Math.max(...ledColour('#c00000')!)).toBeLessThan(255);
    for (const bad of ['', 'red', '#fff', '#gg0000', 'Rgb<1,2,3>']) expect(ledColour(bad), bad).toBeNull();
  });

  it('look like the colour asked for once lit, whatever its brightness', () => {
    for (const hex of ['#c1121f', '#2f80ff', '#0033cc', '#8a2be2', '#0a7d2c', '#ff8c00', '#2a6bff', '#9a30ff', '#ff4fa8', '#22ff3c']) {
      const seen = parts(litColour(ledColour(hex)!.map((v) => v / 255))); const asked = parts(hex);
      // As shares of the strongest channel, since a blade is brighter than the swatch. Near 0 a single LED step is worth a tenth.
      asked.forEach((v, i) => { const share = v / Math.max(...asked); expect(Math.abs(seen[i] / Math.max(...seen) - share), `${hex}: ${seen}`).toBeLessThan(share < 0.2 ? 0.12 : 0.03); });
    }
  });

  it('come out nearer the colour asked for than the same numbers sent straight to the LEDs', () => {
    for (const hex of ['#c1121f', '#dc143c', '#2f80ff', '#0033cc', '#8a2be2', '#0a7d2c', '#ff8c00']) {
      const led = litColour(ledColour(hex)!.map((v) => v / 255));
      const off = (seen: string) => { const a = parts(seen); const b = parts(hex); const [m, n] = [Math.max(...a), Math.max(...b)]; return a.reduce((s, v, i) => s + Math.abs(v / m - b[i] / n), 0); };
      expect(off(led), `${hex}: ${led} against ${litHex(hex)}`).toBeLessThan(off(litHex(hex)));
      // One with a channel at 0 is as pure as it can be already.
      if (Math.min(...parts(hex)) > 0) expect(pale(led), hex).toBeLessThan(pale(litHex(hex))); else expect(pale(led), hex).toBeCloseTo(pale(litHex(hex)), 1);
    }
  });

  it('keep a white white, and draw a colour further from it the more of a colour it is', () => {
    const channels = (hex: string) => ledColour(hex)!; const tint = (hex: string) => 1 - Math.min(...channels(hex)) / Math.max(...channels(hex));
    // Off-whites, which every colour is drawn away from: #fff4e6 would come out as Rgb<255,231,203>, a peach.
    expect(channels('#fff4e6')).toEqual([255, 244, 230]); expect(channels('#f0f8ff')).toEqual([240, 248, 255]);
    for (const hex of ['#fffaf0', '#f5f5f5', '#f8f4ff', '#fff4e6']) expect(tint(hex), hex).toBeLessThan(0.11);
    // No step where white ends: a little more tint asked for is a little more tint, and never less.
    let last = 0;
    for (let v = 255; v >= 0; v--) { const t = tint(`#ffff${v.toString(16).padStart(2, '0')}`); expect(t, String(v)).toBeGreaterThanOrEqual(last); expect(t - last, String(v)).toBeLessThan(0.035); last = t; }
    // An ice blue is still one, and what is a colour to begin with is drawn as far as ever.
    expect(tint('#bfe6ff')).toBeGreaterThan(0.45); expect(channels('#ff8080')).toEqual([255, 56, 56]);
  });

  it('tell two colours from one colour and its shades', () => {
    for (const [a, b] of [['#ffffff', '#ffa000'], ['#0000ff', '#ff0000'], ['#ffffff', '#000080'], ['#00ff00', '#8c00ff'], ['#ff0000', '#ffa000']]) expect(anotherColour(a, b), `${a} ${b}`).toBe(true);
    for (const [a, b] of [['#ffffff', '#ffffff'], ['#0000ff', '#ffffff'], ['#0000ff', '#000080'], ['#ff0000', '#ff1e00'], ['#ff0010', '#ff1000'], ['#ff0000', '#000000']]) expect(anotherColour(a, b), `${a} ${b}`).toBe(false);
  });

  it('stay near the ones ProffieOS has for its own colour names', () => {
    // The names are the web's, so the colour on a screen is known.
    const web: Record<string, string> = { DeepSkyBlue: '#00bfff', DodgerBlue: '#1e90ff', DarkOrange: '#ff8c00', OrangeRed: '#ff4500', DeepPink: '#ff1493', SpringGreen: '#00ff7f' };
    for (const [name, hex] of Object.entries(web)) {
      const own = /rgb\((\d+),(\d+),(\d+)\)/i.exec(CATALOGUE[name].doc)!.slice(1).map(Number);
      ledColour(hex)!.forEach((v, i) => { expect(v, name).toBeLessThanOrEqual(own[i] + 1); expect(own[i] - v, name).toBeLessThanOrEqual(30); });
    }
  });
});

describe('a colour in a swatch', () => {
  const STEPS = [0, 17, 34, 68, 102, 136, 170, 204, 238, 255];
  const grid = STEPS.flatMap((r) => STEPS.flatMap((g) => STEPS.map((b) => '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join(''))));
  const apart = (a: string, b: string) => Math.max(...parts(a).map((v, i) => Math.abs(v - parts(b)[i])));
  /** An LED has 256 steps, all of them in the light it gives, so the faint channels of a dark colour have few to choose from. */
  const near = (hex: string) => (Math.max(...parts(hex)) >= 238 ? 8 : 17);

  it('is what the blade shows once it is picked', () => {
    // The blade's glow never quite reaches a screen's full, so it is drawn against its own brightest.
    for (const hex of grid) { const lit = litHex(swatchToLed(hex)); expect(apart(lit, hex), `${hex} is lit as ${lit}`).toBeLessThanOrEqual(near(hex)); }
    for (const pure of ['#000000', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#00ffff', '#ff00ff', '#ffffff']) { expect(swatchToLed(pure)).toBe(pure); expect(swatchHex(pure)).toBe(pure); }
    expect(swatchToLed('#ff7800')).toBe('#ff3000'); expect(swatchHex('#ff7800')).toBe('#ffb600');
  });

  it('comes back as it was picked, near enough that nobody would see it, and never moves again', () => {
    for (const hex of grid) {
      const shown = swatchHex(swatchToLed(hex));
      expect(apart(shown, hex), `${hex} came back as ${shown}`).toBeLessThanOrEqual(near(hex));
      expect(swatchHex(swatchToLed(shown)), `${hex}, picked again`).toBe(shown);
    }
  });

  it('is brighter the more light there is, and a lit one never shows as off', () => {
    let last = -1; for (let v = 0; v < 256; v++) { const s = parts(swatchHex(`#${v.toString(16).padStart(2, '0')}0000`)); expect(s[0]).toBeGreaterThanOrEqual(last); expect(s.slice(1)).toEqual([0, 0]); last = s[0]; }
    for (const hex of ['#1a0000', '#001a00', '#00001a']) expect(swatchToLed(hex)).not.toBe('#000000');
  });

  it('takes what is not a colour as it is', () => { for (const bad of ['', 'red', '#fff']) { expect(swatchHex(bad)).toBe(bad); expect(swatchToLed(bad)).toBe(bad); } });
});

describe('a colour from an assistant', () => {
  it('is worked out when it is written as it should look, and kept when it is LED values', () => {
    expect(assistantColour('#c1121f')).toBe('#8a0102'); expect(assistantColour(' C1121F ')).toBe('#8a0102');
    expect(assistantColour('Rgb<193,18,31>')).toBe('#c1121f'); expect(assistantColour('rgb< 0, 24 ,255 >')).toBe('#0018ff');
    for (const bad of ['', 'red', '#fff', 'Rgb<256,0,0>', 'Rgb<1,2>', 'Rgb<1,2,3> or so', 'Rgb16<1,2,3>']) expect(assistantColour(bad), bad).toBeNull();
  });

  it('does not drift when what the app says is handed back', () => {
    for (const hex of ['#2f80ff', '#010203', '#c1121f']) expect(assistantColour(rgbTemplate(hex))).toBe(hex);
  });
});
