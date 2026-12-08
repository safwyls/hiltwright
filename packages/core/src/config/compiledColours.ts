// The colours a build compiles in: what the saber runs each preset slot with now, so a saber whose presets file is
// gone (staged presets put on, a new card) still shows them. Its presets file overrides them, argument by argument.

import { formatStyleArgs, lookAtSlot, parseStyleArgs, styleArgsOnSaber, type FirmwareManifest } from '../looks';
import { parseBuiltin, type PresetRecord } from '../protocol/presets';
import { lookForSlot, type SaberConfigModel } from './generate';

/** What the saber was last read with, and the firmware it runs (what that firmware compiled in). */
export interface SaberColours { presets?: PresetRecord[] | null; firmware?: FirmwareManifest | null }

const same = (a: { name: string; font: string }, b: { name: string; font: string }) => a.name.trim() === b.name.trim() && a.font.trim() === b.font.trim();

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
  const presets = model.presets.map((p, pi) => {
    const own = list[pi] && same(list[pi], p) ? list[pi] : list.find((x) => same(x, p));
    if (!own) return p;
    const args = model.blades.map((_b, bi) => {
      const style = own.styles[bi];
      const b = style ? parseBuiltin(style) : null;
      if (!b || lookAtSlot(firmware, b.preset, b.blade)?.id !== lookForSlot(model, pi, bi).id) return null;
      const onSaber = styleArgsOnSaber(style, firmware);
      // A base colour the last build took from the main blade is not this slot's own: drop it, so the next build takes
      // the main blade's colour again. One set on the saber since then is kept.
      if (!firmware.presets[b.preset]?.fromBlade?.includes(b.blade - 1) || parseStyleArgs(b.args).has(1)) return onSaber;
      const map = parseStyleArgs(onSaber);
      map.delete(1);
      return formatStyleArgs(map) || null;
    });
    return args.some(Boolean) ? { ...p, compiledArgs: args } : p;
  });
  return { ...model, presets };
}
