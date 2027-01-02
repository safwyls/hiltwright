// Display visualizers as files: what Export writes and Import reads. The app asks where and keeps the list on disk
// (main/ipc.ts, main/visualizersStore.ts); the workshop on the website downloads, and keeps the list for the visit
// (renderer/web/webApi.ts). What goes into a file and what comes out of one is the same for both, so it is here.

import {
  DEFAULT_FPS, DISPLAY_TYPES, FRAME_RATES, STARTER_PREFIX, STARTER_VISUALIZERS, VISUALIZER_SHARE_EXTENSION, VISUALIZER_SHARE_MAX_BYTES,
  bmpFile, cleanVisualizer, isPictureFile, makeVisualizerShare, pbmFile, pictureVisualizer, readVisualizerShare, type Visualizer,
} from '@hiltwright/core';
import type { VisualizerFileKind } from './api';

/** The pictures Import takes beside a .hwviz file. */
export const PICTURE_EXTENSIONS = ['bmp', 'pbm'];

/** A visualizer as it may be stored: in form, and not under one of our own ids. */
export function cleanOwnVisualizer(raw: unknown): Visualizer | null {
  const v = cleanVisualizer(raw);
  return v && !v.id.startsWith(STARTER_PREFIX) ? v : null;
}

const rateOf = (fps: unknown): number => FRAME_RATES.find((r) => r === fps) ?? DEFAULT_FPS;
const nameOf = (path: string): string => path.split(/[\\/]/).pop() ?? path;

/**
 * These visualizers as one file, by id: ours or the owner's. A Hiltwright file (core's display/share.ts) holds any
 * number, with all that the editor needs. A BMP or a PBM is one visualizer's finished frames. `stem` is a name for the
 * file, without its ending; `from` is the app's version that writes it. The ids, the kind and the rate come from a page.
 */
export function makeVisualizersFile(ids: unknown, as: unknown, fps: unknown, own: readonly Visualizer[], from: string, now = new Date()): { stem: string; as: VisualizerFileKind; data: string | Uint8Array; count: number; fps: number } {
  if (!Array.isArray(ids) || !ids.length || ids.length > 1000) throw new Error('Expected the visualizers to export');
  if (as !== VISUALIZER_SHARE_EXTENSION && as !== 'bmp' && as !== 'pbm') throw new Error('Expected a kind of file');
  const all = new Map([...STARTER_VISUALIZERS, ...own].map((v) => [v.id, v]));
  const chosen = [...new Set(ids as unknown[])].map((id) => { const v = typeof id === 'string' ? all.get(id) : undefined; if (!v) throw new Error('That visualizer is not here any more.'); return v; });
  if (as !== VISUALIZER_SHARE_EXTENSION && chosen.length !== 1) throw new Error('An image file holds one visualizer.');
  const rate = rateOf(fps);
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return {
    stem: chosen.length === 1 ? chosen[0].name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').trim() || 'Visualizer' : `Hiltwright visualizers ${day}`,
    as,
    data: as === 'bmp' ? bmpFile(chosen[0], DISPLAY_TYPES[0], rate) : as === 'pbm' ? pbmFile(chosen[0], DISPLAY_TYPES[0], rate) : JSON.stringify(makeVisualizerShare(chosen, from, now), null, 2),
    count: chosen.length,
    fps: rate,
  };
}

/** Refuse a file far too big to be one of these, before reading it. */
export function checkVisualizersSize(bytes: number, path: string): void {
  if (bytes > VISUALIZER_SHARE_MAX_BYTES) throw new Error(`${nameOf(path)} is far bigger than a visualizers file should be.`);
}

/**
 * What a picked file holds, by what is in it and not its name. A BMP or a PBM becomes one visualizer that plays the
 * file's frames (core's picture.ts). Throws with a plain reason when the file is none of the three.
 */
export function readVisualizersFile(bytes: Uint8Array, path: string, fps: unknown): { visualizers: Visualizer[]; refused: number; /** What wrote it. */ from: string; picture?: { frames: number; shown: number; fps: number } } {
  const name = nameOf(path);
  if (isPictureFile(bytes)) {
    const rate = rateOf(fps);
    try {
      const { visualizer, frames, shown } = pictureVisualizer(bytes, path, DISPLAY_TYPES[0], rate);
      return { visualizers: [visualizer], refused: 0, from: 'a picture', picture: { frames, shown, fps: rate } };
    } catch (err) { throw new Error(`${name} ${err instanceof Error ? err.message : String(err)}`); }
  }
  let raw: unknown;
  try { raw = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new Error(`${name} is not a visualizers file from Hiltwright, a BMP or a PBM.`); }
  return readVisualizerShare(raw);
}
