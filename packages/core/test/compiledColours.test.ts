// Colours compiled into the firmware as each preset slot's defaults (HW 2026-12-07, Darksaber 2): a saber whose
// presets file is gone (staged presets put on) must still show its colours, not every look's placeholder.

import { describe, expect, it } from 'vitest';
import { baseColourOnSaber, compiledColours, defaultArgs, followerStyles, followingBlades, generateConfig, parseConfig, presetArrays, slotForLook, styleArgsOnSaber, type FirmwareManifest, type PresetRecord, type SaberConfigModel } from '../src';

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
    const g = generateConfig(withArgs([['0,0,65535 30069,0,0', null], undefined]));
    expect(g.text).toContain('StylePtr<HwHum>("0,0,65535 30069,0,0")');
    expect(g.text).toContain('StylePtr<HwFire>(),');
    expect(g.manifest.presets).toEqual([
      { name: 'Darth', looks: ['hw_hum', 'hw_accent'], args: ['0,0,65535 30069,0,0', '0,0,65535'], fromBlade: [1] },
      { name: 'Portal', looks: ['hw_fire', 'hw_accent'], args: [null, '65535,0,0'], fromBlade: [1] },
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
    // With no colours (and no accent to take the blade's), the cache key is the hash builds already had.
    const solo: SaberConfigModel = { ...model, blades: [model.blades[0]], presets: model.presets.map((p) => ({ ...p, looks: [p.looks![0]] })) };
    expect(generateConfig(solo).textHash).toBe(generateConfig(solo).hash);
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

// "Follow the blade" on an accent was blue on every preset (HW 2026-12-07, Darksaber): it took only its own default.
describe('"Follow the blade" takes the main blade\'s colour', () => {
  it("each preset's accent gets that preset's main blade base colour: the blade's own, else its style's default", () => {
    const g = generateConfig(withArgs([['0,65535,0 30069,0,0', null], undefined]));
    expect(g.text).toContain('StylePtr<HwAccent>("0,65535,0")');
    // Fire's own base colour is Rgb<255,0,0>.
    expect(g.text).toContain('StylePtr<HwAccent>("65535,0,0")');
  });

  it('colours waiting to be written to the main blade are the ones taken', () => {
    expect(generateConfig(withArgs([['10000,0,20000', null], undefined], 'lookArgs')).text).toContain('StylePtr<HwAccent>("10000,0,20000")');
  });

  it('an accent given a base colour of its own keeps it; one given only other arguments still takes the blade colour', () => {
    const own = generateConfig(withArgs([[null, '0,65535,65535'], [null, '~ ~ ~ ~ 800']], 'lookArgs'));
    expect(own.text).toContain('StylePtr<HwAccent>("0,65535,65535")');
    expect(own.text).toContain('StylePtr<HwAccent>("65535,0,0 ~ ~ ~ 800")');
    expect(own.manifest.presets.map((p) => p.fromBlade)).toEqual([undefined, [1]]);
  });

  it('a main blade style with no base colour leaves the accent as it is', () => {
    const spark = { ...model, presets: [{ ...model.presets[0], looks: ['hw_spark', null] }] };
    expect(generateConfig(spark).text).toContain('StylePtr<HwAccent>()');
  });

  it('a saber with no main blade, or another accent style, is left alone', () => {
    const noMain = { ...model, blades: model.blades.map((b) => ({ ...b, role: 'accent' as const })), presets: model.presets.map((p) => ({ ...p, looks: ['hw_accent', 'hw_accent'] })) };
    expect(generateConfig(noMain).text).not.toMatch(/StylePtr<HwAccent>\("/);
    const crystal = { ...model, presets: [{ ...model.presets[0], looks: ['hw_hum', 'hw_crystal'] }] };
    expect(generateConfig(crystal).text).toContain('StylePtr<HwCrystal>()');
  });

  it('the next build takes the blade colour anew, not the one the last build took; one set on the saber since stays', () => {
    const first = generateConfig(withArgs([['65535,0,0', null], undefined], 'lookArgs'));
    const fw: FirmwareManifest = { ...first.manifest, os: 'v8.10', at: '' };
    // The owner turned the blade green; the saber's presets file holds that, and nothing for the accent.
    const saber = { firmware: fw, presets: [read('Darth', 'Darth;common', 'builtin 0 1 0,65535,0', 'builtin 0 2'), read('Portal', 'Portal;common', 'builtin 1 1', 'builtin 1 2')] };
    const next = compiledColours(model, saber);
    expect(next.presets[0].compiledArgs).toEqual(['0,65535,0', null]);
    expect(generateConfig(next).text).toContain('StylePtr<HwAccent>("0,65535,0")');
    // An accent colour set on the saber is the owner's choice and is kept.
    const chosen = { ...saber, presets: [read('Darth', 'Darth;common', 'builtin 0 1 0,65535,0', 'builtin 0 2 65535,65535,0'), saber.presets[1]] };
    expect(compiledColours(model, chosen).presets[0].compiledArgs).toEqual(['0,65535,0', '65535,65535,0']);
    // One the app wrote to keep it in step (the blade's own colour) is still following.
    const synced = { ...saber, presets: [read('Darth', 'Darth;common', 'builtin 0 1 0,65535,0', 'builtin 0 2 0,65535,0'), saber.presets[1]] };
    expect(compiledColours(model, synced).presets[0].compiledArgs).toEqual(['0,65535,0', null]);
  });
});

describe('keeping following accents in step with a live colour change', () => {
  // As the last build left it: Darth's blade red, its accent red from the blade; Portal's accent Fire's own red.
  const built = generateConfig(withArgs([['65535,0,0', null], undefined], 'lookArgs'));
  const fw: FirmwareManifest = { ...built.manifest, os: 'v8.10', at: '' };
  const darth = (...styles: string[]) => read('Darth', 'Darth;common', ...styles);

  it('the accent takes the blade\'s new colour in the same write', () => {
    expect(followerStyles(fw, darth('builtin 0 1', 'builtin 0 2'), 0, 'builtin 0 1 0,65535,0')).toEqual({ 2: 'builtin 0 2 0,65535,0' });
    // Other arguments of the accent's own stay.
    expect(followerStyles(fw, darth('builtin 0 1', 'builtin 0 2 ~ ~ ~ ~ 800'), 0, 'builtin 0 1 0,65535,0')).toEqual({ 2: 'builtin 0 2 0,65535,0 ~ ~ ~ 800' });
  });

  it('back to the colour built in: the accent drops its own; already right: nothing written', () => {
    expect(followerStyles(fw, darth('builtin 0 1 0,65535,0', 'builtin 0 2 0,65535,0'), 0, 'builtin 0 1')).toEqual({ 2: 'builtin 0 2' });
    expect(followerStyles(fw, darth('builtin 0 1', 'builtin 0 2'), 0, 'builtin 0 1')).toEqual({});
  });

  it('a style with its own default on the blade: the accent takes that default', () => {
    // Portal's Fire slot runs its own red, the colour Darth's accent was built with: nothing to change.
    expect(followerStyles(fw, darth('builtin 0 1', 'builtin 0 2'), 0, 'builtin 1 1')).toEqual({});
    // The same style given blue turns Darth's accent blue.
    expect(followerStyles(fw, darth('builtin 0 1', 'builtin 0 2'), 0, 'builtin 1 1 0,0,65535')).toEqual({ 2: 'builtin 0 2 0,0,65535' });
  });

  it('an accent given another colour of its own, or one not built to follow, is left alone', () => {
    expect(followingBlades(fw, darth('builtin 0 1', 'builtin 0 2 65535,65535,0'), 0)).toEqual([]);
    expect(followerStyles(fw, darth('builtin 0 1', 'builtin 0 2 65535,65535,0'), 0, 'builtin 0 1 0,65535,0')).toEqual({});
    const unbuilt: FirmwareManifest = { ...fw, presets: fw.presets.map(({ fromBlade: _f, ...p }) => p) };
    expect(followerStyles(unbuilt, darth('builtin 0 1', 'builtin 0 2'), 0, 'builtin 0 1 0,65535,0')).toEqual({});
  });

  it("the slot a preset's blade is pointed at for a style: its own, so its colours built in come along", () => {
    // Both presets carry Humming and the accent on the same blades; Fire is in Portal's only.
    const two = generateConfig({ ...model, presets: [model.presets[0], { ...model.presets[1], looks: ['hw_hum', null] }] }).manifest;
    const fw2: FirmwareManifest = { ...two, os: 'v8.10', at: '' };
    expect(slotForLook(fw2, 'hw_hum', 1, { style: 'builtin 1 1 1,2,3', name: 'Darth' })).toEqual({ preset: 1, blade: 1 });
    expect(slotForLook(fw2, 'hw_hum', 1, { style: 'rainbow', name: 'Portal' })).toEqual({ preset: 1, blade: 1 });
    expect(slotForLook(fw2, 'hw_hum', 1, { name: 'Someone else' })).toEqual({ preset: 0, blade: 1 });
    expect(slotForLook(fw2, 'hw_accent', 1)).toEqual({ preset: 0, blade: 2 });
    expect(slotForLook(fw2, 'hw_fire', 1)).toBeNull();
  });

  it("a slot's base colour as it runs: the saber's, the one built in, or the style's own", () => {
    expect(baseColourOnSaber('builtin 0 1 0,65535,0', fw)).toBe('0,65535,0');
    expect(baseColourOnSaber('builtin 0 1', fw)).toBe('65535,0,0');
    expect(baseColourOnSaber('builtin 1 1', fw)).toBe('65535,0,0');
    expect(baseColourOnSaber('rainbow', fw)).toBeNull();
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
