// A change to a saber's display as its model keeps it (docs/display-plan.md): the setup, a picture for a single preset,
// and the folders those pictures need.
//
// A preset finds its own pictures through its font, which names a folder for them, and fonts are part of the preset
// list: that takes a flash. So the first picture that needs a folder starts a list for the next install, with a folder
// for every preset. After that flash, pictures change with the card alone.

import { DISPLAY_MOMENTS, displayOf, pictureFolder, presetsWithoutFolder, withDisplay, withPictureFolders, withShows, type DisplayCard, type DisplaySetup, type SaberConfigModel, type Visualizer } from '@hiltwright/core';
import type { BoardInfo } from './board';
import { list } from './padGuess';
import { startedList } from './saberModel';

type Presets = SaberConfigModel['presets'];
/** Said when a change started a list for the next install. */
export const FOLDERS_STAGED = 'The next flash gives every preset a picture folder. After that flash, new pictures need only the card.';

/** The model with its display set up like this, or with none. `staged`: the presets are now a list for the next install, for their folders. */
export function withDisplaySetup(model: SaberConfigModel, info: BoardInfo | null, next: DisplaySetup | null, library: readonly Visualizer[], presets: Presets = model.presets): { model: SaberConfigModel; staged: boolean } {
  const own = presets.flatMap((p) => (p.picture ? [p.picture] : []));
  // Without a display, the pictures picked for single presets are forgotten with the rest.
  const kept = next ? presets : presets.map(({ picture: _gone, ...p }) => p);
  const draft: SaberConfigModel = { ...model, presets: kept, ...withDisplay(model, next && withShows(next, next.shows ?? {}, library, own)) };
  // Only for what this change brings: a preset that lacked its folder before is the owner's to put right (foldersNeeded).
  const lacked = new Set(presetsWithoutFolder(model, library));
  const needs = displayOf(draft) ? presetsWithoutFolder(draft, library).some((i) => !lacked.has(i)) : kept.some((p) => pictureFolder(p.font));
  return needs || draft.presetsFrom ? withFolders(draft, info, library) : { model: draft, staged: false };
}

/** The model with every folder its presets' pictures need, in a list for the next install. */
export function withFolders(model: SaberConfigModel, info: BoardInfo | null, library: readonly Visualizer[]): { model: SaberConfigModel; staged: boolean } {
  const next = withPictureFolders(model, library);
  if (next === model || model.presetsFrom) return { model: next, staged: false };
  return { model: { ...next, presetsFrom: startedList(info, 'picture folders for the display') }, staged: true };
}

/** The places of the presets whose own picture has no folder to be shown from: `fixable` by another flash, or `full`, with no room left in the font. */
export function foldersNeeded(model: SaberConfigModel, library: readonly Visualizer[]): { fixable: number[]; full: number[] } {
  const lacking = presetsWithoutFolder(model, library);
  const full = lacking.length ? presetsWithoutFolder(withPictureFolders(model, library), library) : [];
  return { fixable: lacking.filter((i) => !full.includes(i)), full };
}

/** Pictures in folders that the saber's own presets do not name yet. On the card or not, they show only after the next flash. */
export interface WaitingPictures { folders: ReadonlySet<string>; /** "Preset change and Blade put in", or '' when none wait. */ moments: string }

/** What waits for a flash: the list for the next install names folders that the presets on the saber do not. */
export function waitingPictures(model: SaberConfigModel | null, info: BoardInfo | null, card: DisplayCard | null): WaitingPictures {
  const has = new Set((info?.presets ?? []).map((p) => pictureFolder(p.font)));
  const wait = model?.presetsFrom ? (card?.presets ?? []).filter((p) => p.shows.length && !has.has(p.folder)) : [];
  return { folders: new Set(wait.map((p) => p.folder)), moments: list(DISPLAY_MOMENTS.filter((m) => wait.some((p) => p.shows.some((s) => s.moment === m.id))).map((m) => m.name)) };
}
