// What the Display page, the Visualizers page and the editor share: a visualizer's card in a grid, and the words for one.

import { DISPLAY_MOMENTS, STARTER_PREFIX, displayMoment, displayOf, frameCount, showsPresetName, withPresetName, type DisplayMomentId, type SaberConfigModel, type ScreenSize, type Visualizer } from '@hiltwright/core';
import type { SaberRecord } from '../../shared/api';
import { DisplayScreen } from './DisplayScreen';

/** One of the owner's own, not one that comes with Hiltwright. */
export const isOwn = (v: Pick<Visualizer, 'id'>): boolean => !v.id.startsWith(STARTER_PREFIX);

/** A new id for one of the owner's own, from its name. */
export function newVisualizerId(name: string, now = Date.now()): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
  return `viz_${slug || 'mine'}_${now.toString(36)}`;
}

/** A preset's name on one line, or its place when it has none. */
export const presetWords = (p: { name: string }, i: number): string => p.name.replace(/\s+/g, ' ').trim() || `Preset ${i + 1}`;

const named = new WeakMap<Visualizer, Map<string, Visualizer>>();
/** A visualizer as it shows for a preset: with its name in it, when it shows one. The same object each time, so its frames are worked out once. */
export function forPreset(v: Visualizer, name: string | undefined): Visualizer {
  if (!name?.trim() || !showsPresetName(v)) return v;
  let all = named.get(v);
  if (!all) { all = new Map(); named.set(v, all); }
  let n = all.get(name);
  if (!n) { n = withPresetName(v, name); all.set(name, n); }
  return n;
}

/** "Loops, 4 s" */
export const playWords = (v: Pick<Visualizer, 'play' | 'seconds'>): string => `${v.play === 'loop' ? 'Loops' : 'Plays once'}, ${v.seconds} s`;

/** About how much room its file takes on the card. */
export const fileBytes = (v: Pick<Visualizer, 'seconds'>, screen: ScreenSize, fps: number): number => frameCount(v, fps) * Math.ceil(screen.w / 8) * screen.h;
export const sizeWords = (bytes: number): string => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1e6).toFixed(1)} MB`);

/** The visualizers to offer for a moment: the ones made for it, the owner's own, then the rest. For Preset change, the ones that show its name lead. */
export function offeredFor(moment: DisplayMomentId, all: readonly Visualizer[]): { name: string; list: Visualizer[] }[] {
  const made = all.filter((v) => v.for.includes(moment)), fits = moment === 'font' ? [...made.filter(showsPresetName), ...made.filter((v) => !showsPresetName(v))] : made, rest = all.filter((v) => !v.for.includes(moment));
  const name = DISPLAY_MOMENTS.find((m) => m.id === moment)!.name;
  return [{ name: `Made for ${name}`, list: fits }, { name: 'Yours', list: rest.filter(isOwn) }, { name: 'The rest', list: rest.filter((v) => !isOwn(v)) }].filter((g) => g.list.length);
}

/** The sabers whose display uses a visualizer, by name, with the moments it is picked for. */
export function sabersUsing(id: string, sabers: readonly SaberRecord[]): { name: string; moments: string[] }[] {
  return sabers.map((s) => ({ name: s.name, moments: momentsOf(s.model, id) })).filter((s) => s.moments.length);
}
/** What a visualizer is picked for on a saber: moments by name, and the presets that have it as their own. */
export function momentsOf(m: SaberConfigModel | null | undefined, id: string): string[] {
  const d = m ? displayOf(m) : null;
  if (!m || !d) return [];
  return [...DISPLAY_MOMENTS.filter((x) => d.shows?.[x.id] === id).map((x) => x.name), ...m.presets.flatMap((p, i) => (p.picture === id ? [`${displayMoment('font').name} on ${presetWords(p, i)}`] : []))];
}

export function VizCard({ v, on, sub, fps, onPick }: { v: Visualizer; on: boolean; /** The line under its name. */ sub?: string; fps?: number; onPick: () => void }) {
  return (
    <button type="button" className={`lookcard vizcard${on ? ' on' : ''}`} aria-pressed={on} title={v.about || undefined} onClick={onPick}>
      <DisplayScreen v={v} fps={fps} />
      <span className="cap"><b className="ellip" style={{ fontWeight: 600, fontSize: 13.5 }}>{v.name}</b><span className="hint ellip">{sub ?? playWords(v)}</span></span>
    </button>
  );
}
