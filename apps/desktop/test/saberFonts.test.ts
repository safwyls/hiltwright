import { describe, expect, it } from 'vitest';
import { chosenFonts, fontsWithoutPreset, isCardFont, presetFolders, presetForFont, presetsLosing, presetsUsing, withFontAndPresetsDropped, withFontChosen, withFontDropped, withPresetFonts, withPresetPerFont } from '../src/renderer/src/saberFonts';

const model = (fonts: string[] | undefined, presetFonts: string[]) => ({ ...(fonts ? { fonts } : {}), presets: presetFonts.map((font, i) => ({ font, track: '', name: `P${i}` })) });

describe('the fonts a saber will carry', () => {
  it('reads every folder of a preset\'s font, never common', () => {
    expect(presetFolders('Kylo;Extra;common')).toEqual(['Kylo', 'Extra']);
    expect(presetFolders('common')).toEqual([]);
  });

  it('lists the chosen fonts in order, then any a preset names, once each whatever the case', () => {
    expect(chosenFonts(model(['Vader', 'Rey'], ['Kylo;common', 'vader;common', 'Rey']))).toEqual(['Vader', 'Rey', 'Kylo']);
  });

  it('works for a saber with no list yet, from its presets alone', () => {
    expect(chosenFonts(model(undefined, ['Kylo;common', 'Kylo;common', 'Ahsoka']))).toEqual(['Kylo', 'Ahsoka']);
    expect(chosenFonts(null)).toEqual([]);
  });

  it('says which presets use a font', () => {
    expect(presetsUsing(model([], ['Kylo;common', 'Rey', 'kylo']), 'KYLO')).toEqual([0, 2]);
  });

  it('adds a font at the end, once', () => {
    expect(withFontChosen(model(['Vader'], ['Kylo']), 'Rey').fonts).toEqual(['Vader', 'Rey', 'Kylo']);
    expect(withFontChosen(model(['Vader'], []), 'vader').fonts).toEqual(['Vader']);
  });

  it('drops a font no preset uses, and refuses one a preset still names', () => {
    expect(withFontDropped(model(['Vader', 'Rey'], ['Kylo']), 'rey')?.fonts).toEqual(['Vader', 'Kylo']);
    expect(withFontDropped(model(['Vader'], ['Vader;common']), 'Vader')).toBeNull();
  });

  it('writes down every font the presets name', () => {
    expect(withPresetFonts(model(['Vader'], ['Kylo;common'])).fonts).toEqual(['Vader', 'Kylo']);
  });
});

describe('taking a font off the list with its presets', () => {
  const m = model(['Vader', 'Rey'], ['Kylo;common', 'Vader;Kylo;common', 'kylo', 'Rey;common']);

  it('tells the presets that play the font from those that only take some sounds from it', () => {
    expect(presetsLosing(m, 'KYLO')).toEqual({ own: [0, 2], extra: [1] });
    expect(presetsLosing(m, 'Luke')).toEqual({ own: [], extra: [] });
  });

  it('drops the presets that play it, and only its folder from the others', () => {
    const next = withFontAndPresetsDropped(m, 'Kylo');
    expect(next.presets.map((p) => [p.name, p.font])).toEqual([['P1', 'Vader;common'], ['P3', 'Rey;common']]);
    expect(next.fonts).toEqual(['Vader', 'Rey']);
    expect(chosenFonts(next)).toEqual(['Vader', 'Rey']);
    // The model it came from is not changed.
    expect(m.presets).toHaveLength(4);
    expect(m.presets[1].font).toBe('Vader;Kylo;common');
  });

  it('can leave no preset at all: a saber set up again from nothing', () => {
    expect(withFontAndPresetsDropped(model(undefined, ['Kylo;common']), 'Kylo')).toEqual({ fonts: [], presets: [] });
  });
});

it('knows a font on the card from the shared sounds, the tracks and system folders', () => {
  expect(['Kylo', 'Common_Kylo', 'tracks2'].every(isCardFont)).toBe(true);
  expect(['common', 'Common', 'tracks', 'config', '.Trashes', '$RECYCLE.BIN', 'System Volume Information', ''].some(isCardFont)).toBe(false);
});

describe('one preset for each new font', () => {
  it('lists the chosen fonts no preset is on yet, in order, whatever the case', () => {
    expect(fontsWithoutPreset(model(['Vader', 'Rey', 'Kylo', 'Ahsoka'], ['kylo;common', 'Luke']))).toEqual(['Vader', 'Rey', 'Ahsoka']);
    expect(fontsWithoutPreset(model(['Vader'], ['Vader']))).toEqual([]);
    expect(fontsWithoutPreset(null)).toEqual([]);
  });

  it('counts only a preset\'s main font as having a preset', () => {
    expect(fontsWithoutPreset(model(['Vader', 'Extra'], ['Vader;Extra;common']))).toEqual(['Extra']);
  });

  it('names a new preset after its font, with common', () => {
    expect(presetForFont('Dark_Mode_Kylo')).toEqual({ name: 'Dark Mode Kylo', font: 'Dark_Mode_Kylo;common', track: '' });
  });

  it('adds the new presets at the end and leaves the others as they were', () => {
    const next = withPresetPerFont(model(['Vader', 'Rey', 'Kylo'], ['Rey;common']));
    expect(next.presets.map((p) => p.name)).toEqual(['P0', 'Vader', 'Kylo']);
    expect(next.presets[2].font).toBe('Kylo;common');
    expect(withPresetPerFont(next).presets).toHaveLength(3);
  });
});
