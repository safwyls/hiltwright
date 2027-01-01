// What the Display page, the Visualizers page and the editor share: a visualizer's card in a grid, and the words for one.

import { DISPLAY_MOMENTS, STARTER_PREFIX, frameCount, type DisplaySetup, type DisplayMomentId, type ScreenSize, type Visualizer } from '@hiltwright/core';
import type { SaberRecord } from '../../shared/api';
import { DisplayScreen } from './DisplayScreen';

/** One of the owner's own, not one that comes with Hiltwright. */
export const isOwn = (v: Pick<Visualizer, 'id'>): boolean => !v.id.startsWith(STARTER_PREFIX);

/** A new id for one of the owner's own, from its name. */
export function newVisualizerId(name: string, now = Date.now()): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
  return `viz_${slug || 'mine'}_${now.toString(36)}`;
}

/** "Loops, 4 s" */
export const playWords = (v: Pick<Visualizer, 'play' | 'seconds'>): string => `${v.play === 'loop' ? 'Loops' : 'Plays once'}, ${v.seconds} s`;

/** About how much room its file takes on the card. */
export const fileBytes = (v: Pick<Visualizer, 'seconds'>, screen: ScreenSize, fps: number): number => frameCount(v, fps) * Math.ceil(screen.w / 8) * screen.h;
export const sizeWords = (bytes: number): string => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1e6).toFixed(1)} MB`);

/** The visualizers to offer for a moment: the ones made for it, the owner's own, then the rest. */
export function offeredFor(moment: DisplayMomentId, all: readonly Visualizer[]): { name: string; list: Visualizer[] }[] {
  const fits = all.filter((v) => v.for.includes(moment)), rest = all.filter((v) => !v.for.includes(moment));
  const name = DISPLAY_MOMENTS.find((m) => m.id === moment)!.name;
  return [{ name: `Made for ${name}`, list: fits }, { name: 'Yours', list: rest.filter(isOwn) }, { name: 'The rest', list: rest.filter((v) => !isOwn(v)) }].filter((g) => g.list.length);
}

/** The sabers whose display uses a visualizer, by name, with the moments it is picked for. */
export function sabersUsing(id: string, sabers: readonly SaberRecord[]): { name: string; moments: string[] }[] {
  return sabers.map((s) => ({ name: s.name, moments: momentsOf(s.model?.display, id) })).filter((s) => s.moments.length);
}
export const momentsOf = (d: DisplaySetup | null | undefined, id: string): string[] => DISPLAY_MOMENTS.filter((m) => d?.shows?.[m.id] === id).map((m) => m.name);

export function VizCard({ v, on, sub, fps, onPick }: { v: Visualizer; on: boolean; /** The line under its name. */ sub?: string; fps?: number; onPick: () => void }) {
  return (
    <button type="button" className={`lookcard vizcard${on ? ' on' : ''}`} aria-pressed={on} title={v.about || undefined} onClick={onPick}>
      <DisplayScreen v={v} fps={fps} />
      <span className="cap"><b className="ellip" style={{ fontWeight: 600, fontSize: 13.5 }}>{v.name}</b><span className="hint ellip">{sub ?? playWords(v)}</span></span>
    </button>
  );
}
