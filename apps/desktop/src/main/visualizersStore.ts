// The owner's own display visualizers, shared across sabers: one JSON file in userData, kept by the safe store
// (jsonStore.ts) like their styles. Core's cleanVisualizer checks both what is saved and what is read back.

import { join } from 'node:path';
import { STARTER_PREFIX, cleanVisualizer, placeImportedVisualizers, type Visualizer } from '@hiltwright/core';
import { JsonStore } from './jsonStore';

interface VisualizersFile { version: 1; visualizers: Visualizer[] }

/** A visualizer as it may be stored: in form, and not under one of our own ids. */
export function cleanOwnVisualizer(raw: unknown): Visualizer | null {
  const v = cleanVisualizer(raw);
  return v && !v.id.startsWith(STARTER_PREFIX) ? v : null;
}

/** The visualizers in form, and how many were not. Null when the file is not a visualizers file. */
export function cleanVisualizers(raw: unknown): { value: VisualizersFile; dropped: number } | null {
  const f = raw as Partial<VisualizersFile> | null;
  if (!f || typeof f !== 'object' || !Array.isArray(f.visualizers)) return null;
  const visualizers = f.visualizers.map(cleanOwnVisualizer).filter((v): v is Visualizer => !!v);
  return { value: { version: 1, visualizers }, dropped: f.visualizers.length - visualizers.length };
}

export class VisualizersStore {
  private store: JsonStore<VisualizersFile>;
  constructor(file: string) {
    this.store = new JsonStore(file, { name: 'display visualizers', place: 'data', empty: () => ({ version: 1, visualizers: [] }), clean: cleanVisualizers });
  }
  async list(): Promise<Visualizer[]> { return [...(await this.store.read()).visualizers]; }
  /** Add or replace by id, keeping the list's order for a replacement. */
  save(v: Visualizer): Promise<Visualizer[]> {
    return this.store.update((f) => {
      const i = f.visualizers.findIndex((x) => x.id === v.id);
      if (i >= 0) f.visualizers[i] = v; else f.visualizers.push(v);
      return [...f.visualizers];
    });
  }
  /** Add the ones from a file that are not here yet (core's placeImportedVisualizers). `added` are their ids. */
  import(incoming: readonly Visualizer[]): Promise<{ added: string[]; same: number }> {
    return this.store.update((f) => {
      const { add, same } = placeImportedVisualizers(incoming, f.visualizers);
      f.visualizers.push(...add);
      return { added: add.map((v) => v.id), same };
    });
  }
  remove(id: string): Promise<Visualizer[]> {
    return this.store.update((f) => { f.visualizers = f.visualizers.filter((v) => v.id !== id); return [...f.visualizers]; });
  }
}

export const visualizersPath = (userData: string): string => join(userData, 'visualizers.json');
