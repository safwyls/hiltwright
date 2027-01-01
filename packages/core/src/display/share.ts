// Visualizers as a file to pass on (.hwviz): what the Visualizers page exports and imports. The file holds how each one
// is made, not its pictures, so an imported one opens in the editor like any other. The app checks each as it checks one
// it saves itself, so a file can bring no more than the editor could make.

import { STARTER_VISUALIZERS } from './starters';
import { STARTER_PREFIX, cleanVisualizer, type Visualizer } from './visualizer';

export const VISUALIZER_SHARE_FORMAT = 'hiltwright-visualizers';
export const VISUALIZER_SHARE_VERSION = 1;
/** The file visualizers are shared in. */
export const VISUALIZER_SHARE_EXTENSION = 'hwviz';
/** Far more than a file of real ones needs (one with every layer in use is about 6 KB). */
export const VISUALIZER_SHARE_MAX_BYTES = 4 * 1024 * 1024;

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
