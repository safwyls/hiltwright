// Visualizers as a file to pass on (.hwviz): what the Visualizers page exports and imports. The file holds how each one
// is made, not its pictures, so an imported one opens in the editor like any other. The app checks each as it checks one
// it saves itself, so a file can bring no more than the editor could make.
//
// A BMP or a PBM comes in too, as a visualizer with the file's frames for its only layer.

import { clamp, type ScreenSize } from './pen';
import { packFrames, readPicture } from './picture';
import { momentOfImage } from './setup';
import { STARTER_VISUALIZERS } from './starters';
import { MAX_SECONDS, MIN_SECONDS, STARTER_PREFIX, cleanVisualizer, displayMoment, frameCount, type Visualizer } from './visualizer';

export const VISUALIZER_SHARE_FORMAT = 'hiltwright-visualizers';
export const VISUALIZER_SHARE_VERSION = 1;
/** The file visualizers are shared in. */
export const VISUALIZER_SHARE_EXTENSION = 'hwviz';
/** Far more than a file of real ones needs: one built from elements is a few KB, and one with a long, busy picture up to 200 KB. */
export const VISUALIZER_SHARE_MAX_BYTES = 32 * 1024 * 1024;

export interface VisualizerShare {
  format: typeof VISUALIZER_SHARE_FORMAT;
  version: typeof VISUALIZER_SHARE_VERSION;
  /** The app's version that wrote it. */
  from: string;
  exportedAt: string;
  visualizers: Visualizer[];
}

export function makeVisualizerShare(visualizers: readonly Visualizer[], from: string, now = new Date()): VisualizerShare {
  return { format: VISUALIZER_SHARE_FORMAT, version: VISUALIZER_SHARE_VERSION, from, exportedAt: now.toISOString(), visualizers: [...visualizers] };
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * A visualizers file read back: the ones in form, and how many were not (damaged, or with an element only a newer
 * Hiltwright has). Throws with a plain reason when it is not a visualizers file.
 */
export function readVisualizerShare(raw: unknown): { from: string; visualizers: Visualizer[]; refused: number } {
  if (!isObj(raw) || raw.format !== VISUALIZER_SHARE_FORMAT) throw new Error('This is not a visualizers file from Hiltwright.');
  if (typeof raw.version !== 'number' || raw.version > VISUALIZER_SHARE_VERSION) throw new Error('These visualizers were saved by a newer Hiltwright. Update Hiltwright to import them.');
  if (!Array.isArray(raw.visualizers) || !raw.visualizers.length) throw new Error('This visualizers file holds no visualizers.');
  const visualizers = raw.visualizers.map(cleanVisualizer).filter((v): v is Visualizer => !!v);
  return { from: typeof raw.from === 'string' ? raw.from.slice(0, 60) : 'unknown', visualizers, refused: raw.visualizers.length - visualizers.length };
}

/**
 * A BMP or a PBM as a visualizer: one Picture that fills the screen and shows a frame of the file with each of its own,
 * at this rate. Longer than a visualizer can last, it goes by faster and some frames are left out (`shown` is how many
 * there are room for). `path` names it, and says which moment it is for when the file has one of ProffieOS's names.
 */
export function pictureVisualizer(file: Uint8Array, path: string, screen: ScreenSize, fps: number): { visualizer: Visualizer; frames: number; shown: number } {
  const { frames, play } = readPicture(file, screen), parts = path.split(/[\\/]/), stem = parts[parts.length - 1].replace(/\.[^.]*$/, ''), moment = momentOfImage(parts[parts.length - 1]);
  // Every font's own picture has the same name, so its folder tells them apart.
  const words = (moment ? [displayMoment(moment).name, parts[parts.length - 2]].filter(Boolean).join(', ') : stem).replace(/[\u0000-\u001f\u007f_\s]+/g, ' ').trim().slice(0, 80).trim() || 'Picture';
  const slug = stem.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
  const seconds = frames.n === 1 ? 2 : clamp(Math.round((frames.n / fps) * 100) / 100, MIN_SECONDS, MAX_SECONDS);
  const visualizer: Visualizer = {
    id: `viz_${slug || 'picture'}`, name: words[0].toUpperCase() + words.slice(1), by: '', about: '', play, seconds, for: moment ? [moment] : [],
    elements: [{ id: 'picture1', kind: 'picture', box: [0, 0, 100, 100], set: { frames: packFrames(frames) } }],
  };
  return { visualizer, frames: frames.n, shown: Math.min(frames.n, frameCount(visualizer, fps)) };
}

/** All that a visualizer shows and says, whatever its id and name. */
const content = (v: Visualizer): string => { const { id: _id, name: _name, ...rest } = cleanVisualizer(v) ?? v; return JSON.stringify(rest); };
/** A name without the number an import gave it. */
const plainName = (name: string): string => name.replace(/ \(\d+\)$/, '').toLowerCase();

/**
 * The imported visualizers to add to the ones the owner has. One that is already there, or comes with Hiltwright, is
 * skipped. A different one under an id or a name already taken gets one of its own, so neither replaces the other.
 */
export function placeImportedVisualizers(incoming: readonly Visualizer[], have: readonly Visualizer[]): { add: Visualizer[]; same: number } {
  const add: Visualizer[] = [], all = [...STARTER_VISUALIZERS, ...have];
  const ids = new Set(all.map((v) => v.id)), names = new Set(all.map((v) => v.name.toLowerCase())), known = new Set(all.map((v) => `${plainName(v.name)}\n${content(v)}`));
  let same = 0;
  for (const v of incoming) {
    const key = `${plainName(v.name)}\n${content(v)}`;
    if (known.has(key)) { same++; continue; }
    // One of ours that is not the same here is from another version of Hiltwright. It comes in as the owner's.
    const base = v.id.startsWith(STARTER_PREFIX) ? `viz_${v.id.slice(STARTER_PREFIX.length)}` : v.id;
    let id = base, name = v.name;
    for (let n = 2; ids.has(id); n++) id = `${base.slice(0, 55)}_${n}`;
    for (let n = 2; names.has(name.toLowerCase()); n++) name = `${v.name.replace(/ \(\d+\)$/, '').slice(0, 74)} (${n})`;
    ids.add(id); names.add(name.toLowerCase()); known.add(key);
    add.push({ ...v, id, name });
  }
  return { add, same };
}
