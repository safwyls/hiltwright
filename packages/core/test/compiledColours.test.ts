// Colours compiled into the firmware as each preset slot's defaults (HW 2026-12-07, Darksaber 2): a saber whose
// presets file is gone (staged presets put on) must still show its colours, not every look's placeholder.

import { describe, expect, it } from 'vitest';
import { compiledColours, defaultArgs, generateConfig, parseConfig, presetArrays, styleArgsOnSaber, type FirmwareManifest, type PresetRecord, type SaberConfigModel } from '../src';

const model: SaberConfigModel = {
  name: 'hiltwright_darksaber_2', board: 'V2', boardFrom: 'owner', buttons: 1, prop: 'fett263',
  blades: [
    { id: 'main', role: 'main', type: 'pixel', pixels: 132, order: 'GRB', extra: [], leds: [], parallel: 1, wiring: { kind: 'own', dataPin: 'bladePin', powerPins: ['bladePowerPin2', 'bladePowerPin3'] } },
    { id: 'accent', role: 'accent', type: 'pixel', pixels: 2, order: 'GRB', extra: [], leds: [], parallel: 1, wiring: { kind: 'own', dataPin: 'blade2Pin', powerPins: ['bladePowerPin4'] } },
  ],
  presets: [
    { font: 'Darth;common', track: '', name: 'Darth', looks: ['hw_hum', null] },
    { font: 'Portal;common', track: '', name: 'Portal', looks: ['hw_fire', null] },
  ],
};
const withArgs = (args: [(string | null)[] | undefined, (string | null)[] | undefined], key: 'compiledArgs' | 'lookArgs' = 'compiledArgs'): SaberConfigModel =>
  ({ ...model, presets: model.presets.map((p, i) => (args[i] ? { ...p, [key]: args[i] } : p)) });

describe('generateConfig with colours compiled in', () => {
  it("each slot's colours become its style's defaults; a slot with none stays as it was", () => {
    const g = generateConfig(withArgs([['65535,0,0 30069,0,0', null], undefined]));
    expect(g.text).toContain('StylePtr<HwHum>("65535,0,0 30069,0,0")');
    expect(g.text).toContain('StylePtr<HwFire>(),');
    expect(g.text.match(/StylePtr<HwAccent>\(\)/g)).toHaveLength(2);
    expect(g.manifest.presets).toEqual([
      { name: 'Darth', looks: ['hw_hum', 'hw_accent'], args: ['65535,0,0 30069,0,0', null] },
      { name: 'Portal', looks: ['hw_fire', 'hw_accent'] },
    ]);
  });

  it("Hiltwright's own config reader still reads such a config: the same presets and styles", () => {
    const [arr] = presetArrays(parseConfig(generateConfig(withArgs([['65535,0,0 30069,0,0', null], undefined])).text));
    expect(arr.presets.map((p) => p.name)).toEqual(['Darth', 'Portal']);
    expect(arr.presets[0].styles[0]).toEqual({ kind: 'styleptr', factory: 'StylePtr', style: 'HwHum', args: '65535,0,0 30069,0,0' });
  });

  it('colours still waiting to be written (lookArgs) win over the ones the saber runs now', () => {
    const both = { ...model, presets: [{ ...model.presets[0], lookArgs: ['0,0,65535', null], compiledArgs: ['65535,0,0', null] }, model.presets[1]] };
    expect(generateConfig(both).text).toContain('StylePtr<HwHum>("0,0,65535")');
  });

  it('colours leave the hash alone, so a colour change never makes a build out of date; the cache key sees them', () => {
    const plain = generateConfig(model);
    const coloured = generateConfig(withArgs([['65535,0,0', null], ['~ 65535,65535,0', null]]));
    expect(coloured.hash).toBe(plain.hash);
    expect(coloured.textHash).not.toBe(plain.textHash);
    // With no colours, the cache key is the hash builds already had, so no existing build is made anew.
    expect(plain.textHash).toBe(plain.hash);
    expect(generateConfig(withArgs([['0,65535,0', null], undefined])).textHash).not.toBe(coloured.textHash);
  });

  it('the line numbers that name a failing preset slot are unchanged by the colours', () => {
    expect(generateConfig(withArgs([['65535,0,0', null], undefined])).slotLines).toEqual(generateConfig(model).slotLines);
  });

  it('only numbers, r,g,b colours and ~ are compiled in; anything else is left out', () => {
    expect(defaultArgs(' 65535,0,0   ~ 300 -2 ')).toBe('65535,0,0 ~ 300 -2');
    expect(defaultArgs('~ ~')).toBeNull();
    expect(defaultArgs('')).toBeNull();
    expect(defaultArgs('65535,0,0 ")(); evil')).toBeNull();
    expect(defaultArgs('red')).toBeNull();
    expect(generateConfig(withArgs([['");', null], undefined])).text).toContain('StylePtr<HwHum>(),');
  });
});

const firmware: FirmwareManifest = {
  hash: 'abc', os: 'v8.10', at: '2026-12-07T22:07:17.666Z',
  looks: [
    { id: 'hw_hum', name: 'Humming', args: [1, 2] }, { id: 'hw_fire', name: 'Fire', args: [1, 2] },
    { id: 'hw_film', name: 'Film flicker', args: [1] }, { id: 'hw_accent', name: 'Follow the blade', args: [1] },
  ],
  presets: [
    { name: 'Darth', looks: ['hw_hum', 'hw_accent'], args: ['65535,0,0 30069,0,0', null] },
    { name: 'Portal', looks: ['hw_film', 'hw_accent'] },
  ],
};
const read = (name: string, font: string, ...styles: string[]): PresetRecord => ({ name, font, track: '', styles, variation: 0 });

describe('styleArgsOnSaber: the colours a slot runs with', () => {
  it("the saber's own arguments over the ones compiled into that slot, one by one", () => {
    expect(styleArgsOnSaber('builtin 0 1', firmware)).toBe('65535,0,0 30069,0,0');
    expect(styleArgsOnSaber('builtin 0 1 ~ 100,0,0', firmware)).toBe('65535,0,0 100,0,0');
    expect(styleArgsOnSaber('builtin 0 1 0,0,65535', firmware)).toBe('0,0,65535 30069,0,0');
  });

  it('nothing compiled there: what the saber says; not a builtin style or no firmware known: as the saber says, or none', () => {
    expect(styleArgsOnSaber('builtin 1 1 0,65535,0', firmware)).toBe('0,65535,0');
    expect(styleArgsOnSaber('builtin 1 1', firmware)).toBeNull();
    expect(styleArgsOnSaber('builtin 0 1 1,2,3', null)).toBe('1,2,3');
    expect(styleArgsOnSaber('rainbow', firmware)).toBeNull();
    expect(styleArgsOnSaber(undefined, firmware)).toBeNull();
  });
});

describe('compiledColours: what a build compiles in, from the saber', () => {
  it('each preset takes the colours its namesake on the saber runs, when that runs the same style there', () => {
    const saber = { firmware, presets: [read('Darth', 'Darth;common', 'builtin 0 1 ~ 100,0,0', 'builtin 0 2'), read('Portal', 'Portal;common', 'builtin 1 1 0,65535,0', 'builtin 1 2')] };
    const out = compiledColours(model, saber);
    // Darth runs Humming there, as the build does: its own second colour over the compiled first.
    expect(out.presets[0].compiledArgs).toEqual(['65535,0,0 100,0,0', null]);
    // Portal runs Film flicker on the saber and gets Fire in this build: another style's colours mean other things.
    expect(out.presets[1].compiledArgs).toBeUndefined();
  });

  it('found by name and font when the list moved; nothing for a preset the saber does not have', () => {
    const saber = { firmware, presets: [read('Other', 'Other;common', 'builtin 1 1'), read('Darth', 'Darth;common', 'builtin 0 1', 'builtin 0 2')] };
    const out = compiledColours(model, saber);
    expect(out.presets[0].compiledArgs).toEqual(['65535,0,0 30069,0,0', null]);
    expect(out.presets[1].compiledArgs).toBeUndefined();
  });

  it('no firmware record (vendor firmware) or no reading: the model as it is', () => {
    expect(compiledColours(model, { presets: [read('Darth', 'Darth;common', 'builtin 0 1 1,2,3')] })).toBe(model);
    expect(compiledColours(model, { firmware, presets: [] })).toBe(model);
    expect(compiledColours(model, null)).toBe(model);
  });

  it('the colours reach the config: a saber with no presets file shows what it showed before', () => {
    const saber = { firmware, presets: [read('Darth', 'Darth;common', 'builtin 0 1 ~ 100,0,0', 'builtin 0 2'), read('Portal', 'Portal;common', 'builtin 1 1', 'builtin 1 2')] };
    expect(generateConfig(compiledColours(model, saber)).text).toContain('StylePtr<HwHum>("65535,0,0 100,0,0")');
  });
});
