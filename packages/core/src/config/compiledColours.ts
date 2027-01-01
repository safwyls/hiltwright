// The colours a build compiles in: what the saber runs each preset slot with now, so a saber whose presets file is
// gone (staged presets put on, a new card) still shows them. Its presets file overrides them, argument by argument.

import { formatStyleArgs, hexToColorWord, lookAtSlot, parseStyleArgs, styleArgsOnSaber, type FirmwareManifest } from '../looks';
import { formatBuiltin, parseBuiltin, type PresetRecord } from '../protocol/presets';
import { withoutPictureFolder } from '../display';
import { lookForSlot, type SaberConfigModel } from './generate';

/** The base colour (argument 1) a `builtin` slot runs with: the saber's, else the one compiled in, else the style's own. */
export function baseColourOnSaber(style: string | null | undefined, firmware: FirmwareManifest): string | null {
  const b = style ? parseBuiltin(style) : null;
  if (!b) return null;
  const run = parseStyleArgs(styleArgsOnSaber(style, firmware)).get(1);
  if (run) return run;
  const d = lookAtSlot(firmware, b.preset, b.blade)?.defaults?.[1];
  return d ? hexToColorWord(d) : null;
}

/**
 * The blades of a saber preset (0-based) that follow the main blade's colour: built to take it (`fromBlade`), and
 * showing it still, with no base colour of their own or the main blade's.
 */
export function followingBlades(firmware: FirmwareManifest, preset: PresetRecord, mainBlade: number): number[] {
  const main = baseColourOnSaber(preset.styles[mainBlade], firmware);
  return preset.styles.flatMap((style, k) => {
    const b = k === mainBlade ? null : parseBuiltin(style);
    if (!b || !firmware.presets[b.preset]?.fromBlade?.includes(b.blade - 1)) return [];
    const own = parseStyleArgs(b.args).get(1);
    return !own || own === main ? [k] : [];
  });
}

/**
 * When the main blade of a saber preset is given `mainStyle`, the styles (by 1-based blade) that keep its following
 * blades in step: each takes the main blade's new base colour, or none of its own where the colour built in is that.
 * Blades already right are left out.
 */
export function followerStyles(firmware: FirmwareManifest, preset: PresetRecord, mainBlade: number, mainStyle: string): Record<number, string> {
  const base = baseColourOnSaber(mainStyle, firmware);
  const out: Record<number, string> = {};
  for (const k of followingBlades(firmware, preset, mainBlade)) {
    const b = parseBuiltin(preset.styles[k])!;
    const args = parseStyleArgs(b.args);
    const built = parseStyleArgs(firmware.presets[b.preset]?.args?.[b.blade - 1]).get(1);
    if (!base || base === built) args.delete(1); else args.set(1, base);
    const style = formatBuiltin({ preset: b.preset, blade: b.blade, args: formatStyleArgs(args) || null });
    if (style !== preset.styles[k].trim()) out[k + 1] = style;
  }
  return out;
}

/** What the saber was last read with, and the firmware it runs (what that firmware compiled in). */
export interface SaberColours { presets?: PresetRecord[] | null; firmware?: FirmwareManifest | null }

// A folder for the preset's own pictures, added to its font since, makes it no other preset.
const same = (a: { name: string; font: string }, b: { name: string; font: string }) => a.name.trim() === b.name.trim() && withoutPictureFolder(a.font).trim() === withoutPictureFolder(b.font).trim();

/**
 * The model with each preset's `compiledArgs` filled in from the saber: for each blade slot, the arguments the saber's
 * preset of the same name and font runs, when that preset runs the same look there (another look's arguments mean
 * other things). The preset at the same position is preferred. Colours still waiting in `lookArgs` win over these in
 * the generator. For a build only: the result is never saved.
 */
export function compiledColours(model: SaberConfigModel, saber: SaberColours | null | undefined): SaberConfigModel {
  const list = saber?.presets ?? [];
  const firmware = saber?.firmware ?? null;
  if (!firmware || !list.length) return model;
  const mainBlade = model.blades.findIndex((b) => b.role === 'main');
  const presets = model.presets.map((p, pi) => {
    const own = list[pi] && same(list[pi], p) ? list[pi] : list.find((x) => same(x, p));
    if (!own) return p;
    const following = mainBlade >= 0 ? followingBlades(firmware, own, mainBlade) : [];
    const args = model.blades.map((_b, bi) => {
      const style = own.styles[bi];
      const b = style ? parseBuiltin(style) : null;
      if (!b || lookAtSlot(firmware, b.preset, b.blade)?.id !== lookForSlot(model, pi, bi).id) return null;
      const onSaber = styleArgsOnSaber(style, firmware);
      // A slot following the main blade's colour has none of its own: drop it, so the next build takes the main blade's
      // colour again. Another colour set on the saber since then is the owner's choice, and is kept.
      if (!following.includes(bi)) return onSaber;
      const map = parseStyleArgs(onSaber);
      map.delete(1);
      return formatStyleArgs(map) || null;
    });
    return args.some(Boolean) ? { ...p, compiledArgs: args } : p;
  });
  return { ...model, presets };
}
