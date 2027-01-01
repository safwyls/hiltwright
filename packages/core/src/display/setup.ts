// A saber's display: which one it has, which way up it sits, and what it shows at each moment (docs/display-plan.md).
//
// The first two are compiled in, as defines. What it shows is image files in the card's `common` folder, which every
// preset finds there. ProffieOS looks in the preset's own font folder first, so a font's own image still wins.
// File names, formats, timing and config.ini settings are ProffieOS v8.10's: display/ssd1306.h, common/config_file.h.

import type { ScreenSize } from './pen';
import { STARTER_VISUALIZERS } from './starters';
import { STARTER_PREFIX, cleanVisualizer, displayMoment, frameCount, isMomentId, monoFrame, type DisplayMomentId, type Visualizer } from './visualizer';

export type DisplayTypeId = 'oled-128x32';
export interface DisplayType extends ScreenSize { id: DisplayTypeId; name: string; about: string; /** What goes to which pad. */ wires: readonly { display: string; board: string }[] }
export const DISPLAY_TYPES: readonly DisplayType[] = [
  {
    id: 'oled-128x32', name: 'Small OLED, 128 × 32', w: 128, h: 32,
    about: 'One colour, four wires (I2C), with an SSD1306 chip. The usual one in sabers.',
    wires: [{ display: 'SDA', board: 'SDA' }, { display: 'SCL', board: 'SCL' }, { display: 'VCC', board: '3.3V' }, { display: 'GND', board: 'GND' }],
  },
];
export const displayType = (id: DisplayTypeId): DisplayType => DISPLAY_TYPES.find((t) => t.id === id)!;

export const FRAME_RATES = [8, 10, 12, 15, 20, 24] as const;
/** Smooth enough, and light on the bus the display shares with the motion sensor. */
export const DEFAULT_FPS = 15;
/** The minutes a dark display can be set to come after. */
export const DARK_AFTER = [1, 2, 5, 10, 15, 30] as const;

export interface DisplaySetup {
  type: DisplayTypeId;
  /** The display sits upside down. */
  flip?: boolean;
  /** The display is seen in a mirror, or through its back. */
  mirror?: boolean;
  /**
   * Minutes with the blade off until the display goes dark (IDLE_OFF_TIME). Absent: a Blade off picture stays on, and
   * keeps the board awake. The lights that show while the blade is off go out at the same time.
   */
  darkAfter?: number;
  /** Frames a second. Absent: DEFAULT_FPS. */
  fps?: number;
  /** A visualizer's id for each moment that has one. The rest do what ProffieOS does by itself. */
  shows?: Partial<Record<DisplayMomentId, string>>;
  /** The owner's own visualizers among those, as they were when picked, so a shared saber brings them along. */
  own?: Visualizer[];
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Whether a display setup holds only what the Display page could have set. modelCheck holds `display` to it. */
export function isDisplaySetup(v: unknown): v is DisplaySetup {
  if (!isObj(v) || !DISPLAY_TYPES.some((t) => t.id === v.type)) return false;
  if (!Object.keys(v).every((k) => ['type', 'flip', 'mirror', 'darkAfter', 'fps', 'shows', 'own'].includes(k))) return false;
  if ([v.flip, v.mirror].some((b) => b !== undefined && typeof b !== 'boolean')) return false;
  if (v.darkAfter !== undefined && !(DARK_AFTER as readonly unknown[]).includes(v.darkAfter)) return false;
  if (v.fps !== undefined && !(FRAME_RATES as readonly unknown[]).includes(v.fps)) return false;
  if (v.shows !== undefined && (!isObj(v.shows) || !Object.entries(v.shows).every(([k, id]) => isMomentId(k) && typeof id === 'string' && /^[a-z][a-z0-9_]{0,60}$/.test(id)))) return false;
  return v.own === undefined || (Array.isArray(v.own) && v.own.length <= 40 && v.own.every((x) => { const c = cleanVisualizer(x); return !!c && !c.id.startsWith(STARTER_PREFIX); }));
}

interface WithDisplay { display?: DisplaySetup; boardDefines?: string[] }
/** The defines that say a saber has the OLED and how it sits. INCLUDE_ is for a config with display code of its own, which builds do not carry. */
const DISPLAY_DEFINES = ['ENABLE_SSD1306', 'INCLUDE_SSD1306', 'OLED_FLIP_180', 'OLED_MIRRORED'];
const isDisplayDefine = (d: string) => DISPLAY_DEFINES.includes(d);

/** The saber's display: the one set on the Display page, else the one its installer's config turned on. Null for none. */
export function displayOf(m: WithDisplay): DisplaySetup | null {
  if (m.display) return m.display;
  const d = m.boardDefines ?? [];
  return d.includes('ENABLE_SSD1306') ? { type: 'oled-128x32', ...(d.includes('OLED_FLIP_180') ? { flip: true } : {}), ...(d.includes('OLED_MIRRORED') ? { mirror: true } : {}) } : null;
}

/** The board settings a build has: the installer's, with the display as it is set here. */
export function builtBoardDefines(m: WithDisplay): string[] {
  const theirs = m.boardDefines ?? [];
  if (!m.display) return theirs;
  const ours = ['ENABLE_SSD1306', ...(m.display.flip ? ['OLED_FLIP_180'] : []), ...(m.display.mirror ? ['OLED_MIRRORED'] : [])];
  // The same display as the installer's config says: its own order stays, so picking pictures asks for no new build.
  const had = theirs.filter(isDisplayDefine), dark = m.display.darkAfter ? [`IDLE_OFF_TIME ${m.display.darkAfter * 60000}`] : [];
  if (had.length === ours.length && ours.every((d) => had.includes(d))) return [...theirs, ...dark];
  return [...theirs.filter((d) => !isDisplayDefine(d)), ...ours, ...dark];
}

/** The installer's settings as they still count: without the display ones, once the Display page has set that. */
export const installerDefines = (m: WithDisplay): string[] => (m.boardDefines ?? []).filter((d) => !m.display || !isDisplayDefine(d));

/** The model's fields for a display, or for none: then the installer's display settings go too. */
export function withDisplay(m: WithDisplay, display: DisplaySetup | null): WithDisplay {
  if (display) return { display };
  const rest = (m.boardDefines ?? []).filter((d) => !isDisplayDefine(d));
  return { display: undefined, boardDefines: rest.length ? rest : undefined };
}

/** The visualizer with an id: ours, else the owner's as the library has it now, else the copy the saber carries. */
export function findVisualizer(id: string, library: readonly Visualizer[], own: readonly Visualizer[] = []): Visualizer | null {
  return STARTER_VISUALIZERS.find((v) => v.id === id) ?? library.find((v) => v.id === id) ?? own.find((v) => v.id === id) ?? null;
}

/** The setup with a visualizer for a moment, or none, and a copy of each of the owner's own that it still uses. */
export function withShow(d: DisplaySetup, moment: DisplayMomentId, id: string | null, library: readonly Visualizer[]): DisplaySetup {
  const shows = { ...d.shows };
  if (id) shows[moment] = id; else delete shows[moment];
  return withShows(d, shows, library);
}
export function withShows(d: DisplaySetup, shows: NonNullable<DisplaySetup['shows']>, library: readonly Visualizer[]): DisplaySetup {
  const { shows: _shows, own: _own, ...rest } = d;
  const own = [...new Set(Object.values(shows))].filter((id) => !id.startsWith(STARTER_PREFIX)).map((id) => findVisualizer(id, library, d.own)).filter((v): v is Visualizer => !!v);
  return { ...rest, ...(Object.keys(shows).length ? { shows } : {}), ...(own.length ? { own } : {}) };
}

/** What the card should hold for a display: everything needed to make its files, and nothing about the saber. */
export interface DisplayCard { type: DisplayTypeId; fps: number; shows: { moment: DisplayMomentId; visualizer: Visualizer }[] }

/** What the saber's card should hold, or null when its display shows nothing of ours. `missing` are picks that are gone. */
export function displayCard(d: DisplaySetup | null, library: readonly Visualizer[]): { card: DisplayCard | null; missing: DisplayMomentId[] } {
  const missing: DisplayMomentId[] = [];
  const shows: DisplayCard['shows'] = [];
  for (const [moment, id] of Object.entries(d?.shows ?? {}) as [DisplayMomentId, string][]) {
    const v = findVisualizer(id, library, d?.own);
    if (v) shows.push({ moment, visualizer: v }); else missing.push(moment);
  }
  shows.sort((a, b) => (a.moment < b.moment ? -1 : 1));
  return { card: d && shows.length ? { type: d.type, fps: d.fps ?? DEFAULT_FPS, shows } : null, missing };
}

/** A card's display files as they may be made in the main process: checked and rebuilt. Null when they are not in form. */
export function cleanDisplayCard(raw: unknown): DisplayCard | null {
  if (!isObj(raw) || !DISPLAY_TYPES.some((t) => t.id === raw.type) || !(FRAME_RATES as readonly unknown[]).includes(raw.fps) || !Array.isArray(raw.shows)) return null;
  const shows: DisplayCard['shows'] = [];
  for (const s of raw.shows) {
    const visualizer = isObj(s) ? cleanVisualizer(s.visualizer) : null;
    if (!isObj(s) || !visualizer || !isMomentId(s.moment) || shows.some((x) => x.moment === s.moment)) return null;
    shows.push({ moment: s.moment, visualizer });
  }
  return shows.length ? { type: raw.type as DisplayTypeId, fps: raw.fps as number, shows } : null;
}

/** Raised when the same visualizer starts coming out as other dots, so cards made before are made again. */
const DRAWN_BY = 3;
/** A short mark of what a card holds: two cards with the same mark show the same thing. */
export function displayMark(c: DisplayCard | null, hash: (text: string) => string): string | null {
  if (!c) return null;
  return hash(JSON.stringify([DRAWN_BY, c.type, c.fps, c.shows.map(({ moment, visualizer: v }) => [moment, v.play, v.seconds, v.elements.filter((e) => !e.hidden).map((e) => [e.kind, e.box, e.blend ?? 'light', Object.entries(e.set ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)), e.span ?? null, e.turn ?? 0])])]));
}

/**
 * A visualizer as the image file ProffieOS plays: PBM, where a 0 is a lit pixel. A loop is one image as tall as all
 * its frames; a play-once one is a run of whole images, which ends after the last.
 */
export function pbmFile(v: Visualizer, screen: ScreenSize, fps: number): Uint8Array {
  const n = frameCount(v, fps), size = Math.ceil(screen.w / 8) * screen.h;
  const head = Uint8Array.from(`P4\n${screen.w} ${v.play === 'loop' ? screen.h * n : screen.h}\n`, (c) => c.charCodeAt(0));
  const heads = v.play === 'loop' ? 1 : n;
  const out = new Uint8Array(head.length * heads + size * n);
  let at = 0;
  for (let i = 0; i < n; i++) {
    if (i < heads) { out.set(head, at); at += head.length; }
    const bits = monoFrame(v, screen, fps, i);
    for (let k = 0; k < size; k++) out[at++] = ~bits[k] & 255;
  }
  return out;
}

/**
 * A visualizer as one tall BMP, its frames stacked with the first on top. ProffieOS plays this too, always as a loop: it
 * takes a 0 for a lit pixel whatever the colors say, so 0 is white here and an image viewer shows what the screen does.
 */
export function bmpFile(v: Visualizer, screen: ScreenSize, fps: number): Uint8Array {
  const n = frameCount(v, fps), from = Math.ceil(screen.w / 8), row = Math.ceil(from / 4) * 4, rows = screen.h * n, start = 14 + 40 + 8;
  const out = new Uint8Array(start + row * rows), head = new DataView(out.buffer);
  out.set([0x42, 0x4d]); head.setUint32(2, out.length, true); head.setUint32(10, start, true);
  head.setUint32(14, 40, true); head.setInt32(18, screen.w, true); head.setInt32(22, rows, true); head.setUint16(26, 1, true); head.setUint16(28, 1, true);
  head.setUint32(34, row * rows, true); head.setInt32(38, 2835, true); head.setInt32(42, 2835, true); head.setUint32(46, 2, true);
  out.set([255, 255, 255, 0, 0, 0, 0, 0], start - 8);
  // The rows of a BMP go from the bottom up.
  for (let i = 0; i < n; i++) {
    const bits = monoFrame(v, screen, fps, i);
    for (let y = 0; y < screen.h; y++) for (let x = 0; x < from; x++) out[start + (rows - 1 - i * screen.h - y) * row + x] = ~bits[y * from + x] & 255;
  }
  return out;
}

export const displayFileName = (m: DisplayMomentId): string => `${m}.pbm`;
/** The image files for a card's `common` folder. */
export function displayFiles(c: DisplayCard): { moment: DisplayMomentId; name: string; bytes: Uint8Array }[] {
  const screen = displayType(c.type);
  return c.shows.map(({ moment, visualizer }) => ({ moment, name: displayFileName(moment), bytes: pbmFile(visualizer, screen, c.fps) }));
}

/** The `common/config.ini` settings the files need to play right. */
export function displayIni(c: DisplayCard): Record<string, number> {
  return {
    ProffieOSAnimationFrameRate: c.fps,
    // ProffieOS starts the Blade on picture over after this long, five seconds unless told otherwise. An hour is how long it gives Blade off.
    ...(c.shows.some((s) => s.moment === 'on') ? { ProffieOSOnImageDuration: 3600000 } : {}),
  };
}

const iniKey = (line: string) => /^\s*([A-Za-z0-9_]+)\s*=/.exec(line)?.[1] ?? null;
const sameKey = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
/** A setting's value in a config.ini, as written. The last line that sets it counts, and nothing after `end`. */
export function iniValue(text: string, key: string): string | null {
  let out: string | null = null;
  for (const l of text.split(/\r?\n/)) {
    if (/^\s*end\b/.test(l)) break;
    const k = iniKey(l);
    if (k && sameKey(k, key)) out = l.slice(l.indexOf('=') + 1).trim();
  }
  return out;
}
/** A config.ini with some settings changed, added (a value) or taken out (null). Every other line stays as it is. */
export function mergeIni(text: string, set: Record<string, string | number | null>): string {
  const eol = /\r\n/.test(text) ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  const stop = lines.findIndex((l) => /^\s*end\b/.test(l));
  const body = stop < 0 ? lines : lines.slice(0, stop), rest = stop < 0 ? [] : lines.slice(stop);
  for (const [key, value] of Object.entries(set)) {
    const at = body.findIndex((l) => { const k = iniKey(l); return !!k && sameKey(k, key); });
    for (let i = body.length - 1; i >= 0; i--) { const k = iniKey(body[i]); if (k && sameKey(k, key) && (i !== at || value === null)) body.splice(i, 1); }
    if (value === null) continue;
    if (at >= 0) body[at] = `${key}=${value}`; else body.push(`${key}=${value}`);
  }
  const all = [...body, ...rest];
  return all.length ? all.join(eol) + eol : '';
}

/** Which moment an image in a font folder is for, by ProffieOS's naming: `on.bmp`, `on2.pbm`, `on/3.bmp`. Null for any other file. */
export function momentOfImage(path: string): DisplayMomentId | null {
  const parts = path.toLowerCase().split(/[\\/]/);
  const m = /^([a-z]*)\d*\.(bmp|pbm)$/.exec(parts[parts.length - 1]);
  if (!m) return null;
  const name = parts.length > 1 ? parts[0] : m[1];
  return isMomentId(name) ? name : null;
}

/** What an owner should know about the pictures picked, in plain words. */
export function displayNotes(d: DisplaySetup, library: readonly Visualizer[]): string[] {
  const shows = d.shows ?? {}, out: string[] = [];
  // ProffieOS holds the Blade on picture back while its last picture was the preset's or the start-up one (SB_On).
  if (shows.on && !shows.idle && !shows.out && (shows.font || shows.boot)) out.push(`ProffieOS will not start the Blade on picture after a ${shows.font ? 'Preset change' : 'Start-up'} one unless Blade off or Igniting has a picture too. Pick one for either.`);
  for (const [moment, id] of Object.entries(shows) as [DisplayMomentId, string][]) {
    const m = displayMoment(moment), v = findVisualizer(id, library, d.own);
    if (!v) out.push(`The visualizer picked for ${m.name} is not in your library any more. Pick another.`);
    else if (m.stays && v.play === 'once') out.push(`${v.name} plays once, and ${m.name} goes on for longer. Pick a visualizer that loops.`);
  }
  return out;
}
