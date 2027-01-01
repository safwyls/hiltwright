// What a saber's card holds for its display (docs/display-plan.md): the pictures every preset finds in `common`, and a
// folder of pictures for each preset that names one (presets.ts). Made from the setup in the app, checked again and
// turned into files in the main process.

import { pbmFile, DEFAULT_FPS, DISPLAY_TYPES, FRAME_RATES, displayType, findVisualizer, type DisplaySetup, type DisplayTypeId } from './setup';
import { isPictureFolder, pictureFolder, presetShows, showsPresetName, withoutPictureFolder, type PicturePreset, type PresetShow } from './presets';
import { cleanVisualizer, isMomentId, type DisplayMomentId, type Visualizer } from './visualizer';

/** One preset's own pictures. The folder is there even with none in it, as the preset's font names it. */
export interface PresetPictures {
  /** The folder's name in `common`. */
  folder: string;
  /** The preset's name, to tell them apart. */
  name: string;
  /** The font folders the preset plays from: a picture that gives way is left out where one of these brings its own. */
  fonts: string[];
  shows: PresetShow[];
}
/** Everything needed to make a card's display files, and nothing else about the saber. */
export interface DisplayCard { type: DisplayTypeId; fps: number; shows: { moment: DisplayMomentId; visualizer: Visualizer }[]; presets?: PresetPictures[] }

/**
 * What the saber's card should hold, or null when its display shows nothing of ours. `missing` are picks that are gone.
 * A visualizer that shows the preset's name is in no preset's common pictures, only in the folders.
 */
export function displayCard(d: DisplaySetup | null, library: readonly Visualizer[], presets: readonly PicturePreset[] = []): { card: DisplayCard | null; missing: DisplayMomentId[] } {
  if (!d) return { card: null, missing: [] };
  const missing: DisplayMomentId[] = [], shows: DisplayCard['shows'] = [], folders: PresetPictures[] = [];
  for (const [moment, id] of Object.entries(d.shows ?? {}) as [DisplayMomentId, string][]) {
    const v = findVisualizer(id, library, d.own);
    if (!v) missing.push(moment); else if (!showsPresetName(v)) shows.push({ moment, visualizer: v });
  }
  shows.sort((a, b) => (a.moment < b.moment ? -1 : 1));
  for (const p of presets) {
    const folder = pictureFolder(p.font);
    if (!folder || folders.some((f) => f.folder === folder)) continue;
    const fonts = withoutPictureFolder(p.font).split(';').map((f) => f.trim()).filter((f) => f && f.toLowerCase() !== 'common');
    folders.push({ folder, name: p.name.replace(/\s+/g, ' ').trim(), fonts, shows: presetShows(d, p, library) });
  }
  return { card: shows.length || folders.length ? { type: d.type, fps: d.fps ?? DEFAULT_FPS, shows, ...(folders.length ? { presets: folders } : {}) } : null, missing };
}
/** Every picture a card holds, common's first. */
export const cardPictures = (c: DisplayCard): { moment: DisplayMomentId; visualizer: Visualizer }[] => [...c.shows, ...(c.presets ?? []).flatMap((p) => p.shows)];

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** Pictures checked and rebuilt, one a moment, or null. */
function cleanShows(raw: unknown): PresetShow[] | null {
  if (!Array.isArray(raw)) return null;
  const shows: PresetShow[] = [];
  for (const s of raw) {
    const visualizer = isObj(s) ? cleanVisualizer(s.visualizer) : null;
    if (!isObj(s) || !visualizer || !isMomentId(s.moment) || shows.some((x) => x.moment === s.moment)) return null;
    shows.push({ moment: s.moment, visualizer, ...(s.giveWay === true ? { giveWay: true as const } : {}) });
  }
  return shows;
}
/** A card's display files as they may be made in the main process: checked and rebuilt. Null when they are not in form. */
export function cleanDisplayCard(raw: unknown): DisplayCard | null {
  if (!isObj(raw) || !DISPLAY_TYPES.some((t) => t.id === raw.type) || !(FRAME_RATES as readonly unknown[]).includes(raw.fps)) return null;
  const shows = cleanShows(raw.shows), presets: PresetPictures[] = [];
  if (!shows || (raw.presets !== undefined && (!Array.isArray(raw.presets) || raw.presets.length > 200))) return null;
  for (const p of (raw.presets ?? []) as unknown[]) {
    const own = isObj(p) ? cleanShows(p.shows) : null;
    if (!isObj(p) || !own || typeof p.folder !== 'string' || p.folder !== p.folder.toLowerCase() || !isPictureFolder(p.folder) || presets.some((x) => x.folder === p.folder)) return null;
    // A font is a folder at the top of the card: nothing that could lead anywhere else is looked at.
    const fonts = (Array.isArray(p.fonts) ? p.fonts : []).filter((f): f is string => typeof f === 'string' && !!f && f.length <= 255 && !/[\\/:]|^\.+$/.test(f)).slice(0, 10);
    presets.push({ folder: p.folder, name: typeof p.name === 'string' ? p.name.slice(0, 200) : '', fonts, shows: own });
  }
  return shows.length || presets.length ? { type: raw.type as DisplayTypeId, fps: raw.fps as number, shows: shows.map(({ moment, visualizer }) => ({ moment, visualizer })), ...(presets.length ? { presets } : {}) } : null;
}

/** Raised when the same visualizer starts coming out as other dots, so cards made before are made again. */
const DRAWN_BY = 3;
const showMark = ({ moment, visualizer: v }: { moment: DisplayMomentId; visualizer: Visualizer }) => [moment, v.play, v.seconds, v.elements.filter((e) => !e.hidden).map((e) => [e.kind, e.box, e.blend ?? 'light', Object.entries(e.set ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)), e.span ?? null, e.turn ?? 0])];
/** A short mark of what a card holds: two cards with the same mark show the same thing. */
export function displayMark(c: DisplayCard | null, hash: (text: string) => string): string | null {
  if (!c) return null;
  const presets = (c.presets ?? []).map((p) => [p.folder, p.shows.some((s) => s.giveWay) ? p.fonts : [], p.shows.map((s) => [...showMark(s), !!s.giveWay])]);
  return hash(JSON.stringify([DRAWN_BY, c.type, c.fps, c.shows.map(showMark), ...(presets.length ? [presets] : [])]));
}

export const displayFileName = (m: DisplayMomentId): string => `${m}.pbm`;
/** The image files for a card's `common` folder. */
export function displayFiles(c: DisplayCard): { moment: DisplayMomentId; name: string; bytes: Uint8Array }[] {
  return c.shows.map(({ moment, visualizer }) => ({ moment, name: displayFileName(moment), bytes: pbmFile(visualizer, displayType(c.type), c.fps) }));
}
/** The image files for one preset's folder, without those that give way to a picture its fonts bring themselves (`theirs`). */
export function presetFiles(c: DisplayCard, p: PresetPictures, theirs: ReadonlySet<DisplayMomentId>): { moment: DisplayMomentId; name: string; bytes: Uint8Array }[] {
  return p.shows.filter((s) => !s.giveWay || !theirs.has(s.moment)).map(({ moment, visualizer }) => ({ moment, name: displayFileName(moment), bytes: pbmFile(visualizer, displayType(c.type), c.fps) }));
}

/** The config.ini settings that pictures for these moments need beside them to play right. */
export function displayIni(fps: number, moments: readonly DisplayMomentId[]): Record<string, number> {
  if (!moments.length) return {};
  return {
    ProffieOSAnimationFrameRate: fps,
    // ProffieOS starts the Blade on picture over after this long, five seconds unless told otherwise. An hour is how long it gives Blade off.
    ...(moments.includes('on') ? { ProffieOSOnImageDuration: 3600000 } : {}),
  };
}
