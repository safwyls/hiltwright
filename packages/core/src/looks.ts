// Looks: compiled blade styles and their runtime arguments.
//
// ProffieOS compiles styles into preset slots; at runtime a preset refers to one as `builtin P B [args]`, where
// the args are space-separated words in the Fett263 edit-mode numbering (1 = base colour, 9 = blast colour, ...)
// and `~` means "keep the compiled default". Colours are 16-bit `r,g,b`. Hiltwright knows which arguments a look
// uses because it either wrote the look (starters) or analysed the pasted code, and records that per build.

import type { BladeRole, BoardModel, ModelBlade } from './config/generate';
import { LIBRARY_LOOKS, LOOK_FX } from './lookLibrary';
import { parseBuiltin } from './protocol/presets';

export type ArgKind = 'color' | 'option' | 'time' | 'size';
export interface StyleArgInfo { n: number; name: string; kind: ArgKind }

/** The `builtin` argument template ProffieOS 8.10 documents, which is also the edit-mode enum in styles/edit_mode.h. */
export const STANDARD_ARGS: readonly StyleArgInfo[] = [
  { n: 1, name: 'Base colour', kind: 'color' }, { n: 2, name: 'Alt colour', kind: 'color' }, { n: 3, name: 'Style option', kind: 'option' },
  { n: 4, name: 'Ignition option', kind: 'option' }, { n: 5, name: 'Ignition time', kind: 'time' }, { n: 6, name: 'Ignition delay', kind: 'time' },
  { n: 7, name: 'Ignition colour', kind: 'color' }, { n: 8, name: 'Ignition power-up', kind: 'option' }, { n: 9, name: 'Blast colour', kind: 'color' },
  { n: 10, name: 'Clash colour', kind: 'color' }, { n: 11, name: 'Lockup colour', kind: 'color' }, { n: 12, name: 'Lockup position', kind: 'option' },
  { n: 13, name: 'Drag colour', kind: 'color' }, { n: 14, name: 'Drag size', kind: 'size' }, { n: 15, name: 'Lightning block colour', kind: 'color' },
  { n: 16, name: 'Stab colour', kind: 'color' }, { n: 17, name: 'Melt size', kind: 'size' }, { n: 18, name: 'Swing colour', kind: 'color' },
  { n: 19, name: 'Swing option', kind: 'option' }, { n: 20, name: 'Emitter colour', kind: 'color' }, { n: 21, name: 'Emitter size', kind: 'size' },
  { n: 22, name: 'Pre-on colour', kind: 'color' }, { n: 23, name: 'Pre-on option', kind: 'option' }, { n: 24, name: 'Pre-on size', kind: 'size' },
  { n: 25, name: 'Retraction option', kind: 'option' }, { n: 26, name: 'Retraction time', kind: 'time' }, { n: 27, name: 'Retraction delay', kind: 'time' },
  { n: 28, name: 'Retraction colour', kind: 'color' }, { n: 29, name: 'Retraction cool-down', kind: 'option' }, { n: 30, name: 'Post-off colour', kind: 'color' },
  { n: 31, name: 'Off colour', kind: 'color' }, { n: 32, name: 'Off option', kind: 'option' }, { n: 33, name: '2nd alt colour', kind: 'color' },
  { n: 34, name: '3rd alt colour', kind: 'color' }, { n: 35, name: '2nd style option', kind: 'option' }, { n: 36, name: '3rd style option', kind: 'option' },
  { n: 37, name: 'Ignition bend', kind: 'option' }, { n: 38, name: 'Retraction bend', kind: 'option' },
];

/** Names the enum in styles/edit_mode.h gives each argument number. */
const ARG_NAMES: Record<string, number> = {
  BASE_COLOR_ARG: 1, ALT_COLOR_ARG: 2, STYLE_OPTION_ARG: 3, IGNITION_OPTION_ARG: 4, IGNITION_TIME_ARG: 5, IGNITION_DELAY_ARG: 6,
  IGNITION_COLOR_ARG: 7, IGNITION_POWER_UP_ARG: 8, BLAST_COLOR_ARG: 9, CLASH_COLOR_ARG: 10, LOCKUP_COLOR_ARG: 11, LOCKUP_POSITION_ARG: 12,
  DRAG_COLOR_ARG: 13, DRAG_SIZE_ARG: 14, LB_COLOR_ARG: 15, STAB_COLOR_ARG: 16, MELT_SIZE_ARG: 17, SWING_COLOR_ARG: 18, SWING_OPTION_ARG: 19,
  EMITTER_COLOR_ARG: 20, EMITTER_SIZE_ARG: 21, PREON_COLOR_ARG: 22, PREON_OPTION_ARG: 23, PREON_SIZE_ARG: 24, RETRACTION_OPTION_ARG: 25,
  RETRACTION_TIME_ARG: 26, RETRACTION_DELAY_ARG: 27, RETRACTION_COLOR_ARG: 28, RETRACTION_COOL_DOWN_ARG: 29, POSTOFF_COLOR_ARG: 30,
  OFF_COLOR_ARG: 31, OFF_OPTION_ARG: 32, ALT_COLOR2_ARG: 33, ALT_COLOR3_ARG: 34, STYLE_OPTION2_ARG: 35, STYLE_OPTION3_ARG: 36,
  IGNITION_OPTION2_ARG: 37, RETRACTION_OPTION2_ARG: 38,
};

export function argInfo(n: number): StyleArgInfo {
  return STANDARD_ARGS[n - 1] ?? { n, name: `Argument ${n}`, kind: 'option' };
}

/** A look as Hiltwright stores it: something it can compile into a preset slot. */
export interface LookDef {
  /** Stable id, letters/digits/underscore. Starter ids begin with `hw_`. */
  id: string;
  name: string;
  source: 'starter' | 'pasted' | 'built';
  /** Attribution shown in the gallery: a name ("Fett263"), "you" for the owner's own work, or "unknown" (see creditOf). */
  by: string;
  /** Set when the owner changed someone else's style in the style editor ("you"): shown as "edited by". */
  editedBy?: string;
  /** Set when an AI assistant wrote or changed the style ("ChatGPT"): the credit says so. */
  madeWith?: string;
  /** The `StylePtr<...>()` expression (or any expression yielding a StyleFactory*) placed in the preset slot. */
  code: string;
  /** Copyright / library header kept verbatim above the style, as the library's licence asks. */
  header: string | null;
  /** Blade roles the look suits. */
  roles: BladeRole[];
  /** Argument numbers the look reads at runtime, ascending. */
  args: number[];
  /** Hex colour used for the gallery preview; the compiled default when known. */
  preview: string;
  description: string;
  /** Compiled default per colour argument, as hex, where the code makes it plain. */
  defaults?: Record<number, string>;
  /** Second preview colour for looks that blend two. */
  preview2?: string;
  /** Hiltwright looks: the C++ alias the slot expression refers to, emitted only when the look is used. */
  define?: string;
  /** The alias builds on the shared HwFx wrapper. */
  usesFx?: boolean;
  /** Measured flash cost in KB on a V2, when known. */
  kb?: number;
  /** A look built in the style editor keeps its layers, so it can be edited again and simulated. */
  style?: unknown;
}

// ---------------- who made a style ----------------

/** What `by` says. "unknown" is a style whose maker nobody knows: never the owner's own work. */
export type Credit = { kind: 'own' } | { kind: 'unknown' } | { kind: 'named'; name: string };
export const UNKNOWN_AUTHOR = 'unknown';

export function creditOf(by: string | null | undefined): Credit {
  const t = (by ?? '').trim();
  if (!t || /^(you|me)$/i.test(t)) return { kind: 'own' };
  if (/^unknown$/i.test(t)) return { kind: 'unknown' };
  return { kind: 'named', name: t };
}

/**
 * The author a pasted style is saved with: the name typed, or "unknown" when the owner said so. Null until one of them
 * is given: a paste is never credited to anyone by default (ST13).
 */
export function pastedAuthor(typed: string, markedUnknown: boolean): string | null {
  if (markedUnknown) return UNKNOWN_AUTHOR;
  const t = typed.trim();
  return t ? t : null;
}

/** A style's credit in the owner's words: "Fett263", "Fett263, edited by you", "Yours, made with ChatGPT", "Unknown author". */
export function creditWords(look: Pick<LookDef, 'by' | 'editedBy' | 'madeWith'>): string {
  const c = creditOf(look.by);
  if (c.kind === 'own') return look.madeWith ? `Yours, made with ${look.madeWith}` : 'Yours';
  const name = c.kind === 'unknown' ? 'Unknown author' : c.name;
  if (look.editedBy) return `${name}, edited by you${look.madeWith ? ` with ${look.madeWith}` : ''}`;
  return look.madeWith ? `${name}, made with ${look.madeWith}` : name;
}

/** Where a style opened in the editor came from, so saving keeps its credit and header. */
export interface StyleOrigin { by: string; header: string | null; editedBy?: string }

/**
 * A style built in the editor, credited to where it started. Someone else's style (or an unknown maker's) that the
 * owner changed stays credited to them, with "edited by" the owner and its header kept (ST16); the owner's own
 * stays theirs. With no origin it is the owner's own.
 */
export function withOrigin(built: LookDef, origin: StyleOrigin | null): LookDef {
  if (!origin) return built;
  const own = creditOf(origin.by).kind === 'own';
  const { editedBy: _drop, ...rest } = built;
  return { ...rest, by: origin.by || 'you', header: origin.header, ...(own ? {} : { editedBy: origin.editedBy ?? 'you' }) };
}

/** Runtime arguments and compiled default colours found in a piece of style C++. */
export function scanStyleArgs(text: string): { args: number[]; defaults: Record<number, string> } {
  const args = new Set<number>();
  const re = /\b(?:RgbArg|IntArg|Int32Arg|PercentArg|TimeArg|ColorArg|OptionArg|StyleOption)\s*<\s*([A-Z0-9_]+|\d+)\s*,/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const n = /^\d+$/.test(m[1]) ? Number(m[1]) : ARG_NAMES[m[1]];
    if (n) args.add(n);
  }
  // Edit-mode aliases that hide the argument inside a helper.
  if (/\bIgnitionTime\b/.test(text)) args.add(5);
  if (/\bRetractionTime\b/.test(text)) args.add(26);
  const defaults: Record<number, string> = {};
  const dre = /\bRgbArg\s*<\s*([A-Z0-9_]+|\d+)\s*,\s*(?:Rgb\s*<\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*>|([A-Za-z]\w*))\s*>/g;
  for (let m = dre.exec(text); m; m = dre.exec(text)) {
    const n = /^\d+$/.test(m[1]) ? Number(m[1]) : ARG_NAMES[m[1]];
    if (!n || defaults[n]) continue;
    if (m[2] !== undefined) defaults[n] = rgb8ToHex(Number(m[2]), Number(m[3]), Number(m[4]));
    else if (m[5] && NAMED_COLORS[m[5]]) defaults[n] = NAMED_COLORS[m[5]];
  }
  return { args: [...args].sort((a, b) => a - b), defaults };
}

/** Hiltwright's own looks as LookDefs. The first look listed for a role is that role's default. */
export const STARTER_LOOKS: readonly LookDef[] = LIBRARY_LOOKS.map((l): LookDef => {
  // The base's own colours win over the shared effects' defaults, so scan the look before the wrapper.
  const scanned = scanStyleArgs(l.define + (l.usesFx ? '\n' + LOOK_FX : ''));
  return {
    id: l.id, name: l.name, source: 'starter', by: 'Hiltwright', code: `StylePtr<${l.alias}>()`, header: null, roles: l.roles,
    args: scanned.args, preview: l.preview, ...(l.preview2 ? { preview2: l.preview2 } : {}), description: l.description, defaults: scanned.defaults,
    define: l.define, usesFx: l.usesFx, ...(l.kb != null ? { kb: l.kb } : {}),
  };
});

export function starterLookFor(role: BladeRole): LookDef {
  return STARTER_LOOKS.find((l) => l.roles.includes(role)) ?? STARTER_LOOKS[0];
}

export interface StyleAnalysis {
  ok: boolean;
  problems: string[];
  /** The expression with the header comment removed. */
  expression: string;
  header: string | null;
  args: number[];
  /** Best guess at the base colour for previews, from `RgbArg<1, Rgb<r,g,b>>` or the first Rgb<> seen. */
  preview: string;
  /** Compiled default per colour argument where the code spells it out. */
  defaults: Record<number, string>;
}

const NAMED_COLORS: Record<string, string> = {
  RED: '#ff0000', GREEN: '#00ff00', BLUE: '#0000ff', YELLOW: '#ffff00', CYAN: '#00ffff', MAGENTA: '#ff00ff', WHITE: '#ffffff', BLACK: '#000000',
  Red: '#ff0000', Green: '#00ff00', Blue: '#0000ff', Yellow: '#ffff00', Cyan: '#00ffff', Magenta: '#ff00ff', White: '#ffffff', Black: '#000000',
  Orange: '#ff8000', DeepSkyBlue: '#00bfff', DodgerBlue: '#1e90ff', Azure: '#0080ff', Purple: '#800080', Pink: '#ffc0cb', LightSkyBlue: '#87cefa',
  ORANGE: '#ff8000', PURPLE: '#800080', PINK: '#ffc0cb', Amber: '#ffbf00', Gold: '#ffd700', Ivory: '#fffff0', Rgb16: '#ffffff', Tomato: '#ff6347',
  SteelBlue: '#4682b4', Crimson: '#dc143c', DarkOrange: '#ff8c00', Lime: '#00ff00', Coral: '#ff7f50', Turquoise: '#40e0d0', Violet: '#ee82ee',
  Indigo: '#4b0082', ElectricPurple: '#bf00ff', Moccasin: '#ffe4b5', NavajoWhite: '#ffdead', LemonChiffon: '#fffacd', Sienna: '#a0522d',
};

/**
 * Style code laid out for reading: one template argument per line, indented by depth, where a line would be long.
 * Only whitespace is added; every other character is kept as written (StylePtr<...>() and all), so the result is the
 * same C++. Code that already has its own line breaks, holds comments, or does not balance is returned as it is.
 */
export function layoutStyleCode(code: string): string {
  const text = code.trim();
  if (/\n/.test(text) || /\/[/*]/.test(text)) return text;
  let i = 0;
  interface Part { head: string; args: Part[] | null; tail: string }
  const upTo = (stops: string) => { const from = i; while (i < text.length && !stops.includes(text[i])) i++; return text.slice(from, i).trim(); };
  const part = (): Part => {
    const head = upTo('<,>');
    if (text[i] !== '<') return { head, args: null, tail: '' };
    i++;
    const args: Part[] = [];
    if (text[i] === '>') i++;
    else for (;;) {
      args.push(part());
      if (text[i] === ',') { i++; continue; }
      if (text[i] === '>') { i++; break; }
      throw new Error('unbalanced');
    }
    return { head, args, tail: upTo(',>') }; // what follows the closing >, such as StylePtr's ()
  };
  const print = (p: Part, depth: number): string => {
    if (!p.args) return p.head;
    const inner = p.args.map((a) => print(a, depth + 1));
    const one = `${p.head}<${inner.join(',')}>${p.tail}`;
    if (one.length < 70 && !inner.some((s) => s.includes('\n'))) return one;
    const pad = '  '.repeat(depth + 1);
    return `${p.head}<\n${inner.map((s) => pad + s).join(',\n')}>${p.tail}`;
  };
  try {
    const root = part();
    if (i < text.length) return text;
    return print(root, 0);
  } catch { return text; }
}

/**
 * The text with every C and C++ comment replaced by spaces of the same length (line breaks kept), so positions in the
 * result match the original. A string literal is copied as it is: `"a // b"` holds no comment.
 */
function maskComments(s: string): string {
  let out = '';
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '"') {
      let j = i + 1;
      while (j < s.length && s[j] !== '"' && s[j] !== '\n') j += s[j] === '\\' ? 2 : 1;
      j = Math.min(j + 1, s.length);
      out += s.slice(i, j); i = j;
    } else if (s.startsWith('//', i)) {
      let j = s.indexOf('\n', i); if (j < 0) j = s.length;
      out += ' '.repeat(j - i); i = j;
    } else if (s.startsWith('/*', i)) {
      let j = s.indexOf('*/', i + 2); j = j < 0 ? s.length : j + 2;
      out += s.slice(i, j).replace(/[^\n]/g, ' '); i = j;
    } else { out += c; i++; }
  }
  return out;
}

/**
 * Analyse pasted style code (typically from the Fett263 style library). Splits off the leading comment header,
 * finds the runtime arguments the style reads, and checks the shape is something a preset slot can hold.
 */
export function analyzeStyleCode(input: string): StyleAnalysis {
  const problems: string[] = [];
  let text = input.replace(/\r\n?/g, '\n').trim();
  // Leading comments (block or line) are the library's attribution header; keep them, but out of the expression.
  const headerLines: string[] = [];
  for (;;) {
    const block = /^\/\*[\s\S]*?\*\/\s*/.exec(text);
    if (block) { headerLines.push(block[0].trim()); text = text.slice(block[0].length); continue; }
    const line = /^\/\/[^\n]*\n?/.exec(text);
    if (line) { headerLines.push(line[0].trim()); text = text.slice(line[0].length); continue; }
    break;
  }
  // A comment after the code (`...>() // my favourite`, `...>() /* end */`, either side of a trailing comma) is cut off
  // the stored expression (#32): the config writes a `,` straight after it on the same line, which a stored `//` would
  // swallow. Comments inside the code stay, as each ends before the code goes on.
  for (;;) {
    text = text.trim();
    const masked = maskComments(text);
    const end = masked.trimEnd().length;
    text = text.slice(0, end);
    if (!text.endsWith(',')) break;
    text = text.slice(0, -1);
  }
  // The checks read the code with its comments blanked out, so a `>` or `()` inside a comment does not count (#32).
  const code = maskComments(text);
  if (!text) problems.push('No style code found.');
  else if (!/^(StylePtr|StyleNormalPtr|StyleFirePtr|StyleRainbowPtr|StyleStrobePtr|StyleNormalPtrX|StyleRainbowPtrX|StyleFirePtrX|StyleStrobePtrX|Style\w+Ptr\w*)\s*</.test(code) && !/^&\w+/.test(code)) {
    problems.push('Expected a style expression such as StylePtr<...>() as the Fett263 library produces.');
  }
  if (/^StylePtr</.test(code) && !/\)\s*$/.test(code)) problems.push('The expression should end with () after the closing >.');
  const depth = (code.match(/</g) ?? []).length - (code.match(/>/g) ?? []).length;
  if (depth !== 0) problems.push(`Unbalanced angle brackets (${depth > 0 ? 'missing >' : 'extra >'}).`);
  if (/^\s*(#include|#define|#ifdef|using\s)/m.test(code)) problems.push('Only the style expression belongs here, not preprocessor lines or type aliases.');

  const { args: argList, defaults } = scanStyleArgs(code);
  let preview = '#ffffff';
  const base = /RgbArg\s*<\s*(?:BASE_COLOR_ARG|1)\s*,\s*([A-Za-z0-9_]+)(?:\s*<\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*>)?/.exec(code) ?? /\bRgb\s*<\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*>/.exec(code);
  if (base) {
    if (base.length === 5 && base[2] !== undefined) preview = rgb8ToHex(Number(base[2]), Number(base[3]), Number(base[4]));
    else if (base.length === 5 && NAMED_COLORS[base[1]]) preview = NAMED_COLORS[base[1]];
    else if (base.length === 4) preview = rgb8ToHex(Number(base[1]), Number(base[2]), Number(base[3]));
  }
  return { ok: problems.length === 0, problems, expression: text, header: headerLines.length ? headerLines.join('\n') : null, args: argList, preview: defaults[1] ?? preview, defaults };
}

function rgb8ToHex(r: number, g: number, b: number): string {
  const h = (v: number) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

/** Runtime arguments of a `builtin P B args...` string as a map of argument number → word. `~` and missing = default. */
export function parseStyleArgs(args: string | null | undefined): Map<number, string> {
  const out = new Map<number, string>();
  if (!args) return out;
  args.trim().split(/\s+/).forEach((w, i) => { if (w && w !== '~') out.set(i + 1, w); });
  return out;
}

/** Inverse of parseStyleArgs: words up to the highest set argument, `~` for gaps. Empty when nothing is set. */
export function formatStyleArgs(map: Map<number, string>): string {
  let max = 0;
  for (const [n, v] of map) if (v && v !== '~' && n > max) max = n;
  if (!max) return '';
  const words: string[] = [];
  for (let n = 1; n <= max; n++) { const v = map.get(n); words.push(v && v !== '~' ? v : '~'); }
  return words.join(' ');
}

/** "65535,0,0" (16-bit per channel as ProffieOS prints) → "#ff0000". 8-bit triples are accepted too. */
export function colorWordToHex(word: string): string | null {
  const m = /^(\d+),(\d+),(\d+)$/.exec(word.trim());
  if (!m) return null;
  const vals = [Number(m[1]), Number(m[2]), Number(m[3])];
  const wide = vals.some((v) => v > 255);
  return rgb8ToHex(...(vals.map((v) => (wide ? Math.round(v / 257) : v)) as [number, number, number]));
}

/** "#ff0000" → "65535,0,0". */
export function hexToColorWord(hex: string): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!m) return '0,0,0';
  return [m[1], m[2], m[3]].map((h) => parseInt(h, 16) * 257).join(',');
}

/** What a build compiled: which look sits in which preset slot. Stored per saber after a successful install. */
export interface FirmwareManifest {
  hash: string;
  os: string;
  at: string;
  /** `hash`: the look's fingerprint (`lookFingerprint`) when built; absent on records from before 2026-09-26. */
  looks: { id: string; name: string; args: number[]; defaults?: Record<number, string>; hash?: string }[];
  /** Built with Blade ID scanning on, so `scanid` readings from this firmware are the ones the rows must use. */
  bladeId?: boolean;
  /**
   * Per preset, the look id compiled into each blade slot (index 0 = blade 1), and the style arguments (colours)
   * compiled in as that slot's defaults, where there are any. Absent `args` on records from before 2026-12-07.
   * `fromBlade`: the slots (0-based blades) whose base colour in `args` was taken from the main blade, not chosen.
   */
  presets: { name: string; looks: string[]; args?: (string | null)[]; fromBlade?: number[] }[];
  /** The board and blade layout this firmware was built for. Absent on records from before 2026-09-24. */
  wiring?: { board: BoardModel; blades: ModelBlade[] };
}

/** Where a look is compiled: every (preset, blade) slot holding it, as 0-based preset and 1-based blade. */
export function lookSlots(manifest: FirmwareManifest, lookId: string): { preset: number; blade: number }[] {
  const out: { preset: number; blade: number }[] = [];
  manifest.presets.forEach((p, pi) => p.looks.forEach((id, bi) => { if (id === lookId) out.push({ preset: pi, blade: bi + 1 }); }));
  return out;
}

/**
 * The `builtin P B` slot to point a saber preset's blade at for a look. Colours are compiled into each slot, so another
 * preset's slot would bring that preset's colours along: the slot the blade points at now when it holds the look, else
 * the one built for a preset of the same name on that blade, else any on that blade, else any.
 */
export function slotForLook(manifest: FirmwareManifest, lookId: string, blade: number, at: { style?: string | null; name?: string | null } = {}): { preset: number; blade: number } | null {
  const now = at.style ? parseBuiltin(at.style) : null;
  if (now && manifest.presets[now.preset]?.looks[now.blade - 1] === lookId) return { preset: now.preset, blade: now.blade };
  const slots = lookSlots(manifest, lookId);
  const name = at.name?.trim();
  return (name ? slots.find((s) => s.blade === blade && manifest.presets[s.preset].name.trim() === name) : undefined)
    ?? slots.find((s) => s.blade === blade) ?? slots[0] ?? null;
}

/**
 * The arguments (colours) a saber's `builtin P B …` style runs with: each one its presets file gives, else the one
 * compiled into that slot as its default. ProffieOS reads every argument in that order, one by one. Null: none known.
 */
export function styleArgsOnSaber(style: string | null | undefined, manifest: FirmwareManifest | null | undefined): string | null {
  const b = style ? parseBuiltin(style) : null;
  if (!b) return null;
  const compiled = manifest?.presets[b.preset]?.args?.[b.blade - 1];
  if (!compiled) return b.args;
  const merged = parseStyleArgs(compiled);
  for (const [n, v] of parseStyleArgs(b.args)) merged.set(n, v);
  return formatStyleArgs(merged) || null;
}

/** The look compiled into a `builtin P B` slot, if the manifest knows it. */
export function lookAtSlot(manifest: FirmwareManifest, preset: number, blade: number): FirmwareManifest['looks'][number] | null {
  const id = manifest.presets[preset]?.looks[blade - 1];
  return id ? manifest.looks.find((l) => l.id === id) ?? null : null;
}
