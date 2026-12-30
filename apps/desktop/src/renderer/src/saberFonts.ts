// The fonts a saber will carry (Install › Fonts, docs/install-live-plan.md): the ones chosen for it, and every font
// its presets name. Folder names are compared without regard to case, as on a FAT card.

import type { SaberConfigModel } from '@hiltwright/core';
import { joinFont, splitFont } from './presetFields';

type FontModel = Pick<SaberConfigModel, 'presets' | 'fonts'>;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Every folder a preset's font names: its main folder and any extra ones, never `common`. */
export function presetFolders(font: string): string[] {
  const f = splitFont(font);
  return [f.folder, ...f.extra].filter((x) => x && x !== 'common');
}

/** The fonts the saber will carry, in the order chosen, then any a preset names that were not chosen yet. */
export function chosenFonts(model: FontModel | null | undefined): string[] {
  if (!model) return [];
  const out: string[] = [];
  const add = (x: string) => { const t = x.trim(); if (t && t !== 'common' && !out.some((o) => same(o, t))) out.push(t); };
  for (const x of model.fonts ?? []) add(x);
  for (const p of model.presets) for (const x of presetFolders(p.font)) add(x);
  return out;
}

/** The presets (by place, from 0) that name this font. */
export function presetsUsing(model: FontModel, folder: string): number[] {
  return model.presets.flatMap((p, i) => (presetFolders(p.font).some((x) => same(x, folder)) ? [i] : []));
}

/** The chosen fonts, in order, that are no preset's main font yet: the ones a new preset is made for. */
export function fontsWithoutPreset(model: FontModel | null | undefined): string[] {
  if (!model) return [];
  const used = model.presets.map((p) => splitFont(p.font).folder);
  return chosenFonts(model).filter((f) => !used.some((u) => same(u, f)));
}

/** A new preset on this font, named after the font, with common and the default style. */
export function presetForFont(folder: string): { name: string; font: string; track: string } {
  return { name: folder.replace(/_/g, ' '), font: joinFont({ folder, extra: [], common: true }), track: '' };
}

/** The model with a preset at the end for every chosen font that has none yet, in the order the fonts were chosen. */
export function withPresetPerFont<M extends FontModel>(model: M): M {
  return { ...model, presets: [...model.presets, ...fontsWithoutPreset(model).map(presetForFont)] };
}

/** The model with this font chosen too (at the end), and every font its presets name written down. */
export function withFontChosen<M extends FontModel>(model: M, folder: string): M {
  return { ...model, fonts: chosenFonts({ ...model, fonts: [...(model.fonts ?? []), folder] }) };
}

/** The model without this font, or null while a preset still names it: change that preset's font first. */
export function withFontDropped<M extends FontModel>(model: M, folder: string): M | null {
  if (presetsUsing(model, folder).length) return null;
  return { ...model, fonts: chosenFonts(model).filter((x) => !same(x, folder)) };
}

/**
 * The presets that name this font, told apart: those that play it (`own`), which go with the font when it is taken off
 * the list, and those that only take some sounds from it (`extra`), which carry on without them.
 */
export function presetsLosing(model: FontModel, folder: string): { own: number[]; extra: number[] } {
  const users = presetsUsing(model, folder);
  const own = users.filter((i) => same(splitFont(model.presets[i].font).folder, folder));
  return { own, extra: users.filter((i) => !own.includes(i)) };
}

/** The model without this font and without the presets that play it; a preset that only takes sounds from it stays. */
export function withFontAndPresetsDropped<M extends FontModel>(model: M, folder: string): M {
  const { own, extra } = presetsLosing(model, folder);
  const presets = model.presets
    .map((p, i) => (extra.includes(i) ? { ...p, font: joinFont({ ...splitFont(p.font), extra: splitFont(p.font).extra.filter((x) => !same(x, folder)) }) } : p))
    .filter((_p, i) => !own.includes(i));
  return { ...model, presets, fonts: chosenFonts(model).filter((x) => !same(x, folder)) };
}

/** Whether a folder on the card is a font to choose or remove: not the shared sounds or the tracks. */
export function isCardFont(name: string): boolean {
  return !!name && !/^(common|tracks|config|system volume information|[.$].*)$/i.test(name);
}

/** The model with every font its presets name on its list, so the list and the presets never disagree. */
export function withPresetFonts<M extends FontModel>(model: M): M {
  return { ...model, fonts: chosenFonts(model) };
}
