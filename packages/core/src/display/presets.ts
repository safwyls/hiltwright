// Pictures that belong to one preset (docs/display-plan.md): one picked for that preset, or one that shows its name.
//
// ProffieOS looks for an image in each folder a preset's font names, in order, and takes the first folder that has one.
// So a preset with pictures of its own names a small folder of ours before its font: `common/hw-kylo-ren;Kylo;common`.
// The folder is in `common`, where it is no font of its own, and ProffieOS does not look into it from there. It holds
// only pictures, so every sound still comes from the font.
//
// A font path that names a folder the card does not have makes the saber say "font directory not found", so once a
// preset names one of ours it stays on the card, empty or not. And a path is part of the preset list, which takes a
// flash to change: the first time any preset needs a folder, every preset is given one, and after that the pictures in
// them change with the card alone.

import { displayOf, findVisualizer, type DisplaySetup } from './setup';
import type { DisplayMomentId, Visualizer } from './visualizer';

/** Starts the name of every folder of ours, which none of ProffieOS's own effects do. */
const FOLDER = /^common\/(hw-[a-z0-9](?:[a-z0-9-]{0,22}[a-z0-9])?)$/i;
/** ProffieOS keeps a preset's whole font path in 128 bytes, two of them its end. */
const MAX_FONT_PATH = 126;

const byteLength = (s: string): number => [...s].reduce((n, c) => { const code = c.codePointAt(0)!; return n + (code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4); }, 0);

/** What this needs of a preset. `picture`: the visualizer for Preset change on this one; absent, it is the one for every preset. */
export interface PicturePreset { name: string; font: string; picture?: string }

const parts = (font: string): string[] => font.split(';');
/** The name of our folder that a preset's font names, or null. */
export function pictureFolder(font: string): string | null {
  for (const p of parts(font)) { const m = FOLDER.exec(p.trim()); if (m) return m[1].toLowerCase(); }
  return null;
}
/** A preset's font as its owner knows it: without our folder. */
export const withoutPictureFolder = (font: string): string => (pictureFolder(font) ? parts(font).filter((p) => !FOLDER.test(p.trim())).join(';') : font);
/** A font with our folder before everything else, so that its pictures win; with null, without it. */
export const withPictureFolder = (font: string, folder: string | null): string => (folder ? `common/${folder};${withoutPictureFolder(font)}` : withoutPictureFolder(font));
export const isPictureFolder = (name: string): boolean => FOLDER.test(`common/${name}`);

/** Whether a visualizer shows the preset's name, and so is another picture for each preset. */
export const showsPresetName = (v: Pick<Visualizer, 'elements'>): boolean => v.elements.some((e) => !e.hidden && e.kind === 'text' && e.set?.from === 'name');
/** The visualizer with a preset's name in place of the words that stand in for it. */
export function withPresetName<V extends Pick<Visualizer, 'elements'>>(v: V, name: string): V {
  const text = name.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
  return { ...v, elements: v.elements.map((e) => (e.kind === 'text' && e.set?.from === 'name' ? { ...e, set: { ...e.set, text } } : e)) };
}

/** The pictures in a preset's folder. `giveWay`: picked for every preset, so the font's own picture for that moment comes first. */
export interface PresetShow { moment: DisplayMomentId; visualizer: Visualizer; giveWay?: true }
/** What a preset shows that the others do not, with its name put in: the picture picked for it, and those that show its name. */
export function presetShows(d: DisplaySetup, preset: PicturePreset, library: readonly Visualizer[]): PresetShow[] {
  const out: PresetShow[] = [], own = preset.picture ? findVisualizer(preset.picture, library, d.own) : null;
  for (const [moment, id] of Object.entries(d.shows ?? {}) as [DisplayMomentId, string][]) {
    if (moment === 'font' && own) continue;
    const v = findVisualizer(id, library, d.own);
    if (v && showsPresetName(v)) out.push({ moment, visualizer: withPresetName(v, preset.name), giveWay: true });
  }
  if (own) out.push({ moment: 'font', visualizer: withPresetName(own, preset.name) });
  return out.sort((a, b) => (a.moment < b.moment ? -1 : 1));
}

interface WithPresets { presets: PicturePreset[]; display?: DisplaySetup; boardDefines?: string[] }
/** The places (from 0) of the presets that have a picture of their own to show and no folder of their own to show it from. */
export function presetsWithoutFolder(m: WithPresets, library: readonly Visualizer[] = []): number[] {
  const d = displayOf(m), seen = new Set<string>();
  return m.presets.flatMap((p, i) => {
    const folder = pictureFolder(p.font), shared = !!folder && seen.has(folder);
    if (folder) seen.add(folder);
    return d && (!folder || shared) && presetShows(d, p, library).length ? [i] : [];
  });
}

/** A folder name for a preset, from its name: readable on the card, and not one in `taken`. */
function folderFor(name: string, taken: ReadonlySet<string>): string {
  const slug = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 16).replace(/-+$/, '') || 'preset';
  for (let n = 1; ; n++) { const f = n === 1 ? `hw-${slug}` : `hw-${slug}-${n}`; if (!taken.has(f)) return f; }
}
/**
 * The model with a folder of its own for every preset, once any of them has a picture to show from one. A preset keeps
 * the folder it has, unless one before it has the same (a copy of a preset). Without a display no preset names one. A
 * font path with no room left for one stays as it is. The same object comes back when nothing changes.
 */
export function withPictureFolders<M extends WithPresets>(m: M, library: readonly Visualizer[] = []): M {
  const had = m.presets.some((p) => pictureFolder(p.font)), d = displayOf(m);
  if (!d) return had ? { ...m, presets: m.presets.map((p) => ({ ...p, font: withoutPictureFolder(p.font) })) } : m;
  if (!had && !presetsWithoutFolder(m, library).length) return m;
  const all = new Set(m.presets.map((p) => pictureFolder(p.font)).filter((f): f is string => !!f)), seen = new Set<string>();
  let changed = false;
  const presets = m.presets.map((p) => {
    const has = pictureFolder(p.font);
    if (has && !seen.has(has)) { seen.add(has); return p; }
    const folder = folderFor(p.name, new Set([...all, ...seen])), font = withPictureFolder(p.font, folder);
    const fits = byteLength(font) <= MAX_FONT_PATH;
    if (fits) seen.add(folder);
    const next = fits ? font : withoutPictureFolder(p.font);
    if (next === p.font) return p;
    changed = true;
    return { ...p, font: next };
  });
  return changed ? { ...m, presets } : m;
}
