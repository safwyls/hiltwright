// Pictures for a single preset (display/presets.ts, display/card.ts): the folder a preset's font names for them, the
// preset's name in a visualizer, and what of it all goes on the card.
import { describe, expect, it } from 'vitest';
import {
  STARTER_VISUALIZERS, cardPictures, cleanDisplayCard, cleanVisualizer, contentHash, displayCard, displayIni, displayMark, displayNotes, frameCount, generateConfig, isPictureFolder, modelFormProblems, monoFrame, monoLit, pictureFolder, presetFiles,
  presetsWithoutFolder, shareableModel, showsPresetName, visualizerNotes, withPictureFolder, withPictureFolders, withPresetName, withoutPictureFolder,
  type DisplaySetup, type SaberConfigModel, type Visualizer,
} from '../src/index';
import { bankFromSaber } from '../src/banks';
import { importedModel, makeSaberShare, shareFonts } from '../src/saberShare';

const OLED = { w: 128, h: 32 };
const NAMED = STARTER_VISUALIZERS.filter(showsPresetName);
const starter = (id: string) => STARTER_VISUALIZERS.find((v) => v.id === `hwv_${id}`)!;
const mine: Visualizer = { id: 'viz_mine', name: 'Mine', by: '', about: '', play: 'loop', seconds: 1, for: [], elements: [{ id: 'a', kind: 'text', box: [0, 0, 100, 100], set: { from: 'name', text: 'X' } }] };
const preset = (name: string, font = `${name.split(/\s/)[0]};common`, picture?: string) => ({ name, font, track: '', ...(picture ? { picture } : {}) });
const model = (presets: SaberConfigModel['presets'], shows: DisplaySetup['shows'] = {}, own?: Visualizer[]): SaberConfigModel => ({
  name: 'hiltwright_test', board: 'V2', boardFrom: 'owner', buttons: 2, prop: 'sa22c', looks: [], presets, display: { type: 'oled-128x32', shows, ...(own ? { own } : {}) },
  blades: [{ id: 'b1', role: 'main', type: 'pixel', pixels: 132, order: 'GRB', extra: [], leds: [], parallel: 1, wiring: { kind: 'own', dataPin: 'bladePin', powerPins: ['bladePowerPin2', 'bladePowerPin3'] } }],
} as unknown as SaberConfigModel);
const fonts = (m: SaberConfigModel) => m.presets.map((p) => p.font);
const lit = (v: Visualizer, i: number) => { const f = monoFrame(v, OLED, 15, i); let n = 0; for (let y = 0; y < 32; y++) for (let x = 0; x < 128; x++) if (monoLit(f, 128, x, y)) n++; return n; };

describe('the folder for a preset’s own pictures', () => {
  it('comes first in its font, and the font is the same without it', () => {
    const f = withPictureFolder('Kylo;common', 'hw-kylo');
    expect(f).toBe('common/hw-kylo;Kylo;common');
    expect(pictureFolder(f)).toBe('hw-kylo');
    expect(withoutPictureFolder(f)).toBe('Kylo;common');
    expect(withPictureFolder(f, 'hw-ren')).toBe('common/hw-ren;Kylo;common');
    expect(withPictureFolder(f, null)).toBe('Kylo;common');
    for (const plain of ['Kylo;common', ' Kylo ; common', '', 'common', 'hw-kylo;common', 'common/hum']) { expect(pictureFolder(plain)).toBeNull(); expect(withoutPictureFolder(plain)).toBe(plain); }
  });

  it('is only ever a plain name inside common', () => {
    expect(['hw-kylo', 'hw-kylo-ren-2', 'hw-1'].every(isPictureFolder)).toBe(true);
    expect(['hw-', 'hw-../x', 'hw-a/b', 'hw-a-', 'kylo', 'hw-a b', `hw-${'a'.repeat(40)}`, 'hw-a\n'].some(isPictureFolder)).toBe(false);
  });

  it('is given to every preset once any of them needs one, each its own, and to none before', () => {
    const plain = model([preset('Kylo'), preset('Rey')], { font: 'hwv_shuffle', on: 'hwv_hum' });
    expect(withPictureFolders(plain)).toBe(plain);
    const one = withPictureFolders(model([preset('Kylo Ren'), preset('Kylo Ren', 'Kylo;common', 'hwv_jump'), preset('レイ', 'Rey;common')]));
    expect(fonts(one)).toEqual(['common/hw-kylo-ren;Kylo;common', 'common/hw-kylo-ren-2;Kylo;common', 'common/hw-preset;Rey;common']);
    expect(withPictureFolders(one)).toBe(one);
    // One that shows the preset's name needs them too, whatever moment it is picked for.
    expect(presetsWithoutFolder(model([preset('Kylo'), preset('Rey')], { bladein: 'hwv_namelock' }))).toEqual([0, 1]);
  });

  it('stays through a rename, and a copy of a preset gets another', () => {
    const had = 'common/hw-kylo;Kylo;common';
    const m = model([preset('Ben', had), preset('Ben copy', had), preset('New')], { font: 'hwv_namelock' });
    expect(presetsWithoutFolder(m)).toEqual([1, 2]);
    expect(fonts(withPictureFolders(m))).toEqual([had, 'common/hw-ben-copy;Kylo;common', 'common/hw-new;New;common']);
  });

  it('goes with the display, and is left out where ProffieOS has no room for a longer font', () => {
    const { display: _off, ...bare } = model([preset('Kylo', 'common/hw-kylo;Kylo;common')]);
    expect(fonts(withPictureFolders(bare as SaberConfigModel))).toEqual(['Kylo;common']);
    const long = `${'A'.repeat(60)};${'é'.repeat(25)};common`, m = withPictureFolders(model([preset('Kylo', long), preset('Rey')], { font: 'hwv_namelock' }));
    expect(fonts(m)).toEqual([long, 'common/hw-rey;Rey;common']);
    expect(presetsWithoutFolder(m)).toEqual([0]);
  });

  it('is built into the config with the preset, and a picture picked later is not', () => {
    const m = withPictureFolders(model([preset('Kylo', 'Kylo;common', 'hwv_jump')])), before = generateConfig(m);
    expect(before.text).toContain('{ "common/hw-kylo;Kylo;common", ""');
    expect(generateConfig({ ...m, presets: m.presets.map((p) => ({ ...p, picture: 'hwv_namelock' })) }).hash).toBe(before.hash);
    expect(generateConfig({ ...m, presets: m.presets.map(({ picture: _p, ...p }) => p) }).hash).toBe(before.hash);
  });

  it('is nobody else’s: a set and a shared saber leave it out, and the one who imports the saber gets their own', () => {
    const m = withPictureFolders(model([preset('Kylo', 'Kylo;common', 'viz_mine')], {}, [mine]));
    expect(bankFromSaber('Set', m.presets.map((p) => ({ ...p, styles: [], variation: 0 })), m.blades, null).presets[0].font).toBe('Kylo;common');
    expect(shareableModel(m).presets[0]).toMatchObject({ font: 'Kylo;common', picture: 'viz_mine' });
    expect(shareFonts(m)).toEqual(['Kylo']);
    const there = importedModel(makeSaberShare('Mine', m, '1'), [], 'x.hwsaber');
    expect(there.presets[0]).toMatchObject({ font: 'common/hw-kylo;Kylo;common', picture: 'viz_mine' });
    expect(there.display?.own).toEqual([mine]);
  });

  it('a preset’s picture in a model is a visualizer’s id or nothing', () => {
    expect(modelFormProblems(model([preset('Kylo', 'Kylo;common', 'viz_mine')]))).toEqual([]);
    for (const bad of [1, null, '../x', 'Viz', '']) expect(modelFormProblems(model([{ ...preset('Kylo'), picture: bad as string }])), String(bad)).not.toEqual([]);
  });
});

describe('a visualizer that shows the preset’s name', () => {
  it('has the name in place of the words that stand in for it, and nothing else changes', () => {
    const v = withPresetName(mine, '  Kylo \r\n  Ren ');
    expect(v.elements[0].set).toEqual({ from: 'name', text: 'Kylo\nRen' });
    expect(withPresetName(starter('shuffle'), 'Kylo')).toEqual(starter('shuffle'));
    expect(showsPresetName({ elements: [{ ...mine.elements[0], hidden: true }] })).toBe(false);
  });

  it('keeps the name as the preset has it through the check before a file is made, its line break too', () => {
    const v = withPresetName(mine, 'Kylo\nRen');
    expect(cleanVisualizer(JSON.parse(JSON.stringify(v)))).toEqual(v);
    expect(visualizerNotes(v)).toEqual([]);
  });

  it.each(NAMED.map((v) => [v.name, v] as const))('%s is another picture for another name, and ends on the name', (_n, v) => {
    const a = withPresetName(v, 'Kylo'), b = withPresetName(v, 'Obi-Wan Kenobi'), last = frameCount(v, 15) - 1;
    expect(monoFrame(a, OLED, 15, last)).not.toEqual(monoFrame(b, OLED, 15, last));
    for (const x of [a, b]) expect(lit(x, last)).toBeGreaterThan(60);
    // Nothing is still on its way: the last frames are the same but for what keeps moving beside the name.
    if (!['hwv_namemessage', 'hwv_nameignite', 'hwv_namekyber'].includes(v.id)) expect(monoFrame(a, OLED, 15, last)).toEqual(monoFrame(a, OLED, 15, last - 3));
  });

  it('there are eight, made for Preset change', () => {
    expect(NAMED).toHaveLength(8);
    expect(NAMED.every((v) => v.for.includes('font'))).toBe(true);
  });
});

describe('what a card gets for single presets', () => {
  const given = (m: SaberConfigModel, lib: Visualizer[] = []) => displayCard(m.display!, lib, m.presets).card!;
  const shown = (m: SaberConfigModel) => given(m).presets?.map((p) => [p.folder, p.shows.map((s) => `${s.moment}:${s.visualizer.id}${s.giveWay ? ' gives way' : ''}`)]);

  it('the one for every preset goes in common, and a preset’s own in its folder', () => {
    const m = withPictureFolders(model([preset('Kylo', 'Kylo;common', 'hwv_jump'), preset('Rey')], { font: 'hwv_shuffle' }));
    expect(given(m).shows.map((s) => s.visualizer.id)).toEqual(['hwv_shuffle']);
    // The other's folder is there too, empty: its font names it.
    expect(shown(m)).toEqual([['hw-kylo', ['font:hwv_jump']], ['hw-rey', []]]);
    expect(given(m).presets![0]).toMatchObject({ name: 'Kylo', fonts: ['Kylo'] });
  });

  it('one that shows the name is in every preset’s folder and not in common, and gives way to a font’s own', () => {
    const m = withPictureFolders(model([preset('Kylo', 'Kylo;common', 'hwv_jump'), preset('Rey')], { font: 'hwv_nameshuffle', bladein: 'hwv_nameshuffle', on: 'hwv_hum' })), card = given(m);
    expect(card.shows.map((s) => s.moment)).toEqual(['on']);
    expect(shown(m)).toEqual([['hw-kylo', ['bladein:hwv_nameshuffle gives way', 'font:hwv_jump']], ['hw-rey', ['bladein:hwv_nameshuffle gives way', 'font:hwv_nameshuffle gives way']]]);
    expect(cardPictures(card)).toHaveLength(5);
    const rey = card.presets![1];
    expect(presetFiles(card, rey, new Set()).map((f) => f.name)).toEqual(['bladein.pbm', 'font.pbm']);
    expect(presetFiles(card, rey, new Set(['font'])).map((f) => f.name)).toEqual(['bladein.pbm']);
    expect(presetFiles(card, card.presets![0], new Set(['font'])).map((f) => f.name)).toEqual(['bladein.pbm', 'font.pbm']);
    // Each with its own name in it.
    const [kylo] = presetFiles(card, { ...rey, shows: [{ moment: 'font', visualizer: withPresetName(starter('nameshuffle'), 'Kylo') }] }, new Set());
    expect(presetFiles(card, rey, new Set())[1].bytes).not.toEqual(kylo.bytes);
  });

  it('a pick that is gone leaves the preset with the rest, and is said', () => {
    const m = withPictureFolders(model([preset('Kylo', 'common/hw-kylo;Kylo;common', 'viz_gone')], { font: 'hwv_namelock' }));
    expect(shown(m)).toEqual([['hw-kylo', ['font:hwv_namelock gives way']]]);
    expect(displayNotes(m.display!, [], m.presets)).toEqual([expect.stringContaining('picked for Kylo is not in your library')]);
  });

  it('with no picture picked at all there are still the folders, and nothing for a saber without them', () => {
    const m = model([preset('Kylo', 'common/hw-kylo;Kylo;common')]);
    expect(given(m)).toMatchObject({ shows: [], presets: [{ folder: 'hw-kylo', shows: [] }] });
    expect(displayCard(m.display!, [], [preset('Kylo')]).card).toBeNull();
  });

  it('the mark changes with a name that shows, and a card without folders keeps the mark it had', () => {
    const mark = (m: SaberConfigModel) => displayMark(given(m), contentHash);
    const named = (name: string, font = 'common/hw-kylo;Kylo;common') => model([preset(name, font)], { font: 'hwv_namelock' });
    expect(mark(named('Kylo'))).toBe(mark(named('Kylo')));
    expect(mark(named('Ben'))).not.toBe(mark(named('Kylo')));
    // Another font may bring a picture that this one gives way to.
    expect(mark(named('Kylo', 'common/hw-kylo;Ren;common'))).not.toBe(mark(named('Kylo')));
    const d = model([], { on: 'hwv_hum' }).display!;
    expect(displayMark(displayCard(d, [], [preset('Kylo')]).card, contentHash)).toBe(displayMark(displayCard(d, []).card, contentHash));
  });

  it('is checked again before any file is made: a folder or a font is a name, and leads nowhere else', () => {
    const card = given(withPictureFolders(model([preset('Kylo', 'Kylo;common', 'hwv_jump'), preset('Rey')], { bladein: 'hwv_namelock' }))), sent = JSON.parse(JSON.stringify(card));
    expect(cleanDisplayCard(sent)).toEqual(card);
    for (const folder of ['../x', 'hw-../x', 'kylo', '', 'HW-KYLO', 1]) expect(cleanDisplayCard({ ...sent, presets: [{ ...sent.presets[0], folder }] }), String(folder)).toBeNull();
    expect(cleanDisplayCard({ ...sent, presets: [sent.presets[0], sent.presets[0]] })).toBeNull();
    expect(cleanDisplayCard({ ...sent, presets: 'all' })).toBeNull();
    expect(cleanDisplayCard({ ...sent, presets: [{ ...sent.presets[0], fonts: ['Kylo', '..', '../x', 'C:', 'a\\b', 5] }] })!.presets![0].fonts).toEqual(['Kylo']);
  });

  it('plays at our speed: a font may set another for its own pictures', () => {
    expect(displayIni(20, ['font'])).toEqual({ ProffieOSAnimationFrameRate: 20 });
    expect(displayIni(15, [])).toEqual({});
  });
});
