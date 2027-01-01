// Generate a complete config.h from the product model. This is the file Hiltwright compiles: golden baseline
// defines, the blade table from the wizard model, starter looks with runtime-editable colours, and one preset per
// existing preset so an adopted saber keeps its fonts, tracks and names.

import type { BladeSpec, PresetSource } from '../model';
import { emitBladeExpr, emitPresetArray } from './emit';
import { bladesToExprs, sharedPowerPins, stripLength } from './blades';
import { quote } from './cpp';
import { STARTER_LOOKS, formatStyleArgs, hexToColorWord, parseStyleArgs, starterLookFor, type FirmwareManifest, type LookDef } from '../looks';
import { BUTTON_KINDS, DEFAULT_BUTTON_PINS, buttonPinProblems, buttonPins, buttonSwitches, buttonWarnings, wiringProblems, type ButtonSwitch } from './pinRules';
import { modelFormProblems } from './modelCheck';
import { defineName } from './boardDefines';
import { builtBoardDefines, type DisplaySetup } from '../display';
import { gestureDefines, tidyGestures, type GestureSettings } from './gestures';
import { LIBRARY_LOOKS, LOOK_FX } from '../lookLibrary';

export type Prop = 'fett263' | 'sa22c' | 'bc' | 'sf24' | 'default' | 'custom';
/** The props Hiltwright knows the options and checks of: those that come with ProffieOS, and those in BUNDLED_PROPS. */
export type StockProp = Exclude<Prop, 'custom'>;

/**
 * The stock props that come with Hiltwright, as ProffieOS does not have them. The app holds their text
 * (apps/desktop/resources/props) and the build puts it beside ProffieOS's own props. `sha256` is of that text: the
 * config names it, so a saber built with an older version of the prop shows as needing a build.
 */
export const BUNDLED_PROPS: Partial<Record<StockProp, { name: string; file: string; sha256: string }>> = {
  sf24: { name: 'Shadowfoil SF24', file: 'saber_SF24_buttons.h', sha256: '16c153a63f4c4416078d74bd58b85e9d507ace20681e4fdd60eb436824830b24' },
};

/**
 * A prop file the owner loaded (`prop: 'custom'`). The app keeps its text under its SHA-256, and the build puts it in
 * the saber's own ProffieOS copy beside the stock props, under a name of its own, so a stock prop is never replaced.
 */
export interface CustomProp {
  /** The file name the owner chose, e.g. `saber_fett263_buttons.h`. */
  file: string;
  /** SHA-256 of its text (hex). The config names it, so loading a new version of the file makes the build stale. */
  sha256: string;
  /** The class its `#define PROP_TYPE` names, e.g. `SaberFett263Buttons`. */
  propType: string | null;
  /** The stock prop it is a version of, by its PROP_TYPE: that prop's options and checks then apply to it. */
  like: StockProp | null;
}

/** Each stock prop's class, as its `#define PROP_TYPE` names it. */
export const STOCK_PROP_TYPES: Record<string, StockProp> = { SaberFett263Buttons: 'fett263', SaberSA22CButtons: 'sa22c', SaberBCButtons: 'bc', SaberSF24Buttons: 'sf24', Saber: 'default' };

/** What a prop file's text says about itself: the class it defines as PROP_TYPE, and the stock prop that class is. */
export function inspectPropText(text: string): { propType: string | null; like: StockProp | null } {
  const m = /^[ \t]*#define[ \t]+PROP_TYPE[ \t]+([A-Za-z_][A-Za-z0-9_]*(?:<[^>\r\n]*>)?)/m.exec(text);
  const propType = m ? m[1].trim() : null;
  return { propType, like: propType ? STOCK_PROP_TYPES[propType] ?? null : null };
}

/** The stock prop whose options and checks apply: the chosen one, or the one a custom prop file is a version of. */
export function propFamily(m: Pick<SaberConfigModel, 'prop' | 'customProp'>): StockProp | null {
  return m.prop === 'custom' ? m.customProp?.like ?? null : m.prop;
}

/** The name a custom prop file gets in the saber's ProffieOS props folder: its own name, marked as Hiltwright's. */
export function customPropFileName(cp: Pick<CustomProp, 'file'>): string {
  const stem = cp.file.replace(/\.h$/i, '').replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'prop';
  return `hiltwright_custom_${stem}.h`;
}
export type BoardModel = 'V2' | 'V3';
export type BladeRole = 'main' | 'crystal' | 'accent' | 'side' | 'motor';

export interface ModelBlade extends BladeSpec {
  role: BladeRole;
}

/**
 * One blade the owner plugs into the main emitter. `ohms` is what the saber measured for it (never typed by hand);
 * null means not measured yet, and such a variant is left out of the build. `noBlade` is the empty emitter.
 */
export interface BladeVariant { id: string; name: string; pixels: number; ohms: number | null; noBlade?: boolean }

/** Two ID readings closer than this (relative) cannot be told apart reliably. */
export const BLADE_ID_MIN_SEPARATION = 0.15;

export interface SaberConfigModel {
  /** Config file stem, e.g. `hiltwright_hote2`. Letters, digits and underscores. */
  name: string;
  board: BoardModel;
  /**
   * How the board is known: from the saber's bootloader (its flash size), from the firmware Hiltwright installed on it,
   * or chosen by the owner. Absent: nobody knows yet, `board` only keeps the pin lists showing, and nothing is built.
   */
  boardFrom?: 'bootloader' | 'firmware' | 'owner';
  buttons: 1 | 2 | 3;
  /**
   * The pin each button is soldered to, power first (pinRules.ts BUTTON_PIN_OPTIONS). Absent, or an empty entry: the
   * board's own button pad. Entries past `buttons` are kept for when the count goes back up, and not built.
   */
  buttonPins?: string[];
  /**
   * What kind of switch each button is, power first (pinRules.ts BUTTON_KINDS). Absent, or a null entry: momentary.
   * Like `buttonPins`, entries past `buttons` are kept and not built.
   */
  buttonKinds?: (ButtonSwitch | null)[];
  /**
   * The pads with solder on them, as the owner saw them on the board (boardPads.ts BoardPad.id), for the Wiring page to
   * point out where the wiring disagrees. They are for one board model and say nothing about the other. `guessed`: the
   * blades were filled in from these pads and nobody has confirmed them since. The generator ignores it.
   */
  solderedPads?: { board: BoardModel; pads: string[]; guessed?: boolean };
  prop: Prop;
  /** The prop file loaded by the owner, when `prop` is 'custom'. */
  customProp?: CustomProp;
  /**
   * The gesture controls the owner turned on (gestures.ts), in plain terms: the generator writes them for the prop in
   * use, and leaves out what that prop does not have. Absent: none.
   */
  gestures?: GestureSettings;
  blades: ModelBlade[];
  /**
   * Presets to carry over. `looks` names the look compiled into each blade slot (index 0 = blade 1); a missing or
   * null entry gets the starter look for that blade's role.
   */
  /**
   * `looks`: the look compiled into each blade slot of this preset. `lookArgs`: style arguments (colours, timings)
   * chosen with a look before it was installed, per blade; the app writes them to the saber after the install and
   * then drops them. `compiledArgs`: the arguments the saber runs that slot with now, filled in for a build only
   * (compiledColours) and never saved. Either is compiled in as the slot's defaults, `lookArgs` first, so a saber
   * without its presets file still shows its colours; its presets file still overrides them, argument by argument.
   * `picture`: the visualizer a display shows when this preset is chosen. Absent: the one for every
   * preset (display/presets.ts).
   */
  presets: { font: string; track: string; name: string; picture?: string; looks?: (string | null)[]; lookArgs?: (string | null)[]; compiledArgs?: (string | null)[] }[];
  /** Set when the presets came from a bank rather than the saber: the draft keeps them, and the install replaces the saber's own. */
  presetsFrom?: {
    bank?: string; name: string; at: string;
    /** The saber's own presets (name and font) when this list was started, to tell later whether the saber changed since. */
    base?: { name: string; font: string }[];
  };
  /**
   * The owner's "I checked the wiring": when, and for which board and blade layout (a fingerprint). It counts only
   * while the layout still matches; see `wiringConfirmed` in ./wiring.
   */
  wiringConfirmation?: { at: string; layout: string };
  /** @deprecated Timestamp-only confirmation from before 2026-09-24. It never said what it confirmed and no longer counts. */
  wiringConfirmedAt?: string;
  /** Looks beyond the starters that presets may reference (pasted library styles). */
  looks?: LookDef[];
  /**
   * The sound fonts (folder names) chosen for this saber on Install › Fonts, copied onto its card at install. Every
   * font a preset names counts as chosen too. The generator ignores it: fonts live on the card, not in firmware.
   */
  fonts?: string[];
  /**
   * The voice pack (a catalogue id, voicePackCatalogue.ts) chosen on Install › Fonts for the Fett263 controls to speak
   * their menus in, put in the card's common folder at install. Absent: the one that comes with Hiltwright, put on only
   * when the card lacks a working pack. The generator ignores it.
   */
  voicePack?: string;
  /** Swappable main blades told apart by their ID resistor. Absent or empty: one blade, no Blade ID. */
  bladeId?: { variants: BladeVariant[] };
  /**
   * The installer's config file this saber's wiring is checked against (configWiring.ts): what it said about the
   * board, buttons and blades when the owner imported or compared it. Build & Flash warns when the wiring differs.
   * The generator ignores it.
   */
  wiringReference?: {
    file: string; from: 'card' | 'file'; at: string; board: BoardModel | null; buttons: number | null; blades: BladeSpec[]; unreadable: { blade: number; text: string }[];
    /** Its CONFIG_TOP defines (ConfigWiring.defines), for Build & Flash to name each one a build drops. Absent on references kept before issue #14. */
    defines?: string[];
    /** Its button pins (ConfigWiring.buttonPins). Absent on references kept before button pins could be chosen. */
    buttonPins?: (string | null)[];
    /** Its buttons' switch kinds (ConfigWiring.buttonKinds). Absent on references kept before switch kinds could be chosen. */
    buttonKinds?: ({ className: string; kind: ButtonSwitch['kind'] | null; threshold?: number } | null)[];
  };
  /**
   * Board settings carried from the installer's config (issue #14): its orientation, blade detect, display, serial,
   * volume and clash threshold, as `NAME` or `NAME value`, only from the list in boardDefines.ts. Each replaces
   * Hiltwright's own define of that name.
   */
  boardDefines?: string[];
  /**
   * The saber's display (Install › Display, docs/display-plan.md). The config holds which one it is and how it sits,
   * in place of any display defines in `boardDefines`; what it shows is files on the card, which the generator ignores.
   */
  display?: DisplaySetup;
  /** Extra `#define` lines the caller wants, verbatim without the `#define`. */
  extraDefines?: string[];
  /** Hiltwright version, written into the header. */
  generator?: string;
}

const BOARD_INCLUDE: Record<BoardModel, string> = { V2: 'proffieboard_v2_config.h', V3: 'proffieboard_v3_config.h' };
const PROP_INCLUDE: Record<StockProp, string> = {
  fett263: '../props/saber_fett263_buttons.h',
  sa22c: '../props/saber_sa22c_buttons.h',
  bc: '../props/saber_BC_buttons.h',
  sf24: '../props/saber_SF24_buttons.h',
  default: '../props/saber.h',
};

/** Every Hiltwright look's C++, for reference and tests. A build only gets the ones it uses. */
export const STARTER_STYLES = [LOOK_FX, ...LIBRARY_LOOKS.map((l) => l.define)].join('\n');

/** Every look the model can reference, starters first. */
export function modelLooks(m: SaberConfigModel): LookDef[] {
  return [...STARTER_LOOKS, ...(m.looks ?? []).filter((l) => !STARTER_LOOKS.some((s) => s.id === l.id))];
}

/** The look compiled into preset `pi`, blade `bi` (0-based): the chosen one, else the starter for the role. */
export function lookForSlot(m: SaberConfigModel, pi: number, bi: number): LookDef {
  const id = m.presets[pi]?.looks?.[bi];
  const chosen = id ? modelLooks(m).find((l) => l.id === id) : null;
  return chosen ?? starterLookFor(m.blades[bi]?.role ?? 'main');
}

/**
 * What a look compiles to, as a short hash: its code and its alias define. Kept per look in the firmware record, so a
 * look edited since the install shows as needing a build. Names, authors and previews do not change it.
 */
export function lookFingerprint(look: Pick<LookDef, 'code' | 'define'>): string {
  return contentHash(`${look.code}\n${look.define ?? ''}`);
}

/**
 * A name made safe for a comment in the config (build-correctness FW15): no line break, no trailing backslash (which
 * would carry a line comment onto the next line), and in a block comment no `*` + `/` that would end it early.
 */
export function commentSafe(s: string, kind: 'line' | 'block'): string {
  let out = s.replace(/[\r\n]+/g, ' ').replace(/\\+\s*$/, '');
  if (kind === 'block') out = out.replace(/\*\//g, '* /');
  return out;
}

const ROLE_WORD: Record<BladeRole, string> = { main: 'main blade', crystal: 'crystal', accent: 'accent', side: 'side blade', motor: 'motor' };

/**
 * Each preset slot's style against its blade (wiring-validation FW27). A motor only takes a motor style: anything else
 * is an error. Any other mismatch, and a slot with no style chosen (filled with the role's default), is a warning.
 * Unchosen slots are grouped per blade, since presets read from a saber often choose nothing for the crystal or accent.
 */
export function slotChecks(m: SaberConfigModel): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const looks = modelLooks(m);
  const presetName = (pi: number) => (m.presets[pi]?.name ?? `${pi + 1}`).replace(/[\r\n]+/g, ' ');
  m.blades.forEach((b, bi) => {
    const unchosen: number[] = [];
    m.presets.forEach((p, pi) => {
      const id = p.looks?.[bi];
      if (!id) { unchosen.push(pi); return; }
      const look = looks.find((l) => l.id === id);
      if (!look || look.roles.includes(b.role)) return;
      if (b.role === 'motor') errors.push(`Preset ${presetName(pi)}: the motor needs a motor style, not "${look.name}".`);
      else warnings.push(`Preset ${presetName(pi)}, ${ROLE_WORD[b.role]}: "${look.name}" is not made for this blade.`);
    });
    if (unchosen.length) {
      const names = unchosen.slice(0, 4).map(presetName).join(', ') + (unchosen.length > 4 ? ` and ${unchosen.length - 4} more` : '');
      const which = unchosen.length === 1 ? `Preset ${names}` : `${unchosen.length} presets (${names})`;
      warnings.push(`${which}, ${ROLE_WORD[b.role]} (blade ${bi + 1}): no style chosen, using "${starterLookFor(b.role).name}".`);
    }
  });
  return { errors, warnings };
}

/** Small stable hash for identity headers. Not cryptographic. */
export function contentHash(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 + c, 0x9e3779b1) >>> 0;
  }
  return (h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')).slice(0, 12);
}

/** Said when nobody has told Hiltwright which board a saber has (the running firmware never says). */
export const BOARD_NOT_CHOSEN = 'Choose the board (Proffieboard V2 or V3) on the Wiring page.';

/**
 * The board a config file name mentions (`proffieboard_v3_config.h`, `my_v2_saber.h`), as a suggestion only: a name is
 * whatever the installer called the file. Null when it names neither, or both.
 */
export function boardHint(configName: string | null | undefined): BoardModel | null {
  const found = new Set([...(configName ?? '').matchAll(/(?:^|[^a-z0-9])v([23])(?![0-9])/gi)].map((m) => `V${m[1]}` as BoardModel));
  return found.size === 1 ? [...found][0] : null;
}

export function validateModel(m: SaberConfigModel): string[] {
  // Every field the config prints must hold what a page could have set, before anything else is read (issue #5).
  const form = modelFormProblems(m);
  if (form.length) return form;
  const errors: string[] = [];
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(m.name)) errors.push('Config name must be letters, digits and underscores.');
  if (!m.boardFrom) errors.push(BOARD_NOT_CHOSEN);
  if (!m.blades.length) errors.push('At least one blade is needed.');
  if (!m.presets.length) errors.push('At least one preset is needed.');
  if (m.prop === 'custom') {
    const cp = m.customProp;
    if (!cp) errors.push('Choose the custom prop file on the Wiring page.');
    else if (!/^[0-9a-f]{64}$/.test(cp.sha256) || !/\.h$/i.test(cp.file) || /[\\/]/.test(cp.file)) errors.push('The custom prop file is not recorded properly. Choose it again on the Wiring page.');
  }
  // The same wiring rules, and words, as the Wiring page (pinRules.ts).
  for (const p of wiringProblems(m.blades, m.board)) errors.push(p.message);
  for (const p of buttonPinProblems(m)) errors.push(p.message);
  const known = new Set(modelLooks(m).map((l) => l.id));
  m.presets.forEach((p, pi) => (p.looks ?? []).forEach((id, bi) => { if (id && !known.has(id)) errors.push(`Preset ${pi + 1}, blade ${bi + 1}: unknown style "${id}".`); }));
  for (const l of m.looks ?? []) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(l.id)) errors.push(`Style id "${l.id}" must be letters, digits and underscores.`);
    if (!l.code.trim()) errors.push(`Style "${l.name}" has no style code.`);
  }
  errors.push(...slotChecks(m).errors);
  const variants = m.bladeId?.variants ?? [];
  if (variants.length) {
    const main = m.blades.find((b) => b.role === 'main');
    if (!main || main.type !== 'pixel') errors.push('Blade swapping needs a pixel strip as the main blade.');
    for (const v of variants) {
      if (!v.name.trim()) errors.push('Every swappable blade needs a name.');
      if (!v.noBlade && v.pixels < 1) errors.push(`${v.name || 'A blade'}: pixel count must be at least 1.`);
    }
    const measured = variants.filter((v) => !v.noBlade && v.ohms != null).sort((a, b) => a.ohms! - b.ohms!);
    for (let i = 1; i < measured.length; i++) {
      const lo = measured[i - 1]; const hi = measured[i];
      if ((hi.ohms! - lo.ohms!) / Math.max(hi.ohms!, 1) < BLADE_ID_MIN_SEPARATION) errors.push(`"${lo.name}" and "${hi.name}" measure too close together (${Math.round(lo.ohms!)} and ${Math.round(hi.ohms!)}) for the saber to tell them apart. One of them needs a different ID resistor.`);
    }
  }
  return errors;
}

/** The BladeConfig rows a model produces: one per measured variant, or a single row with ID 0. */
export function bladeRowsFor(m: SaberConfigModel): { id: string; name: string; blades: ModelBlade[] }[] {
  const usable = (m.bladeId?.variants ?? []).filter((v) => v.noBlade || v.ohms != null);
  if (!usable.length) return [{ id: '0', name: 'blade', blades: m.blades }];
  return usable.map((v) => ({
    id: v.noBlade ? 'NO_BLADE' : String(Math.round(v.ohms!)),
    name: v.name,
    blades: m.blades.map((b) => (b.role === 'main' && b.type === 'pixel' && !v.noBlade ? { ...b, pixels: v.pixels } : b)),
  }));
}

/** The config lines (1-based, inclusive) holding one preset slot's style, and which look it is. */
export interface SlotLines { line: number; endLine: number; preset: number; blade: number; lookId: string; lookName: string }
/**
 * `hash`: the config without the colours compiled in (which firmware this is; a build is out of date when it changes).
 * `textHash`: the whole text, colours included (the build cache).
 */
export interface GeneratedConfig { text: string; hash: string; textHash: string; sharedPower: string[]; warnings: string[]; manifest: Omit<FirmwareManifest, 'os' | 'at'>; slotLines: SlotLines[] }

export function generateConfig(m: SaberConfigModel): GeneratedConfig {
  // The last line of defence (issue #5): nothing in the wrong form is ever printed as C++, whoever calls this.
  const form = modelFormProblems(m);
  if (form.length) throw new Error(`The config was not written: ${form[0]}`);
  const warnings: string[] = [];
  const shared = sharedPowerPins(m.blades);
  const rows = bladeRowsFor(m);
  const swapping = (m.bladeId?.variants.length ?? 0) > 0;
  const maxLeds = Math.max(144, ...rows.flatMap((r) => r.blades.filter((b) => b.type === 'pixel').map((b) => (b.wiring.kind === 'own' ? stripLength(r.blades, b.id) : b.pixels))));
  const defines: string[] = [
    `NUM_BLADES ${m.blades.length}`,
    `NUM_BUTTONS ${m.buttons}`,
    'VOLUME 1800',
    'CLASH_THRESHOLD_G 3.5',
    'ENABLE_AUDIO',
    'ENABLE_MOTION',
    'ENABLE_WS2811',
    'ENABLE_SD',
    'SAVE_STATE',
    // MOUNT_SD_SETTING is not listed, but ENABLE_ALL_EDIT_OPTIONS (below) defines it inside ProffieOS.ino, and the
    // Fett263 edit menu refuses to compile without ENABLE_ALL_EDIT_OPTIONS. So a Fett263 build always uses the v2
    // sound library and needs the version 2 voice pack on the card; see the warning generateConfig returns.
    'COLOR_CHANGE_DIRECT',
    'ENABLE_ALL_EDIT_OPTIONS',
  ];
  // A custom prop file gets the options of the stock prop it is a version of, and none when it is none of them.
  const family = propFamily(m);
  const bundled = m.prop === 'custom' ? undefined : BUNDLED_PROPS[m.prop];
  const propName = m.prop === 'custom' ? `custom ${m.customProp?.file ?? ''}`.trim() : bundled?.name ?? m.prop;
  if (family === 'fett263') defines.push('FETT263_EDIT_MODE_MENU', 'FETT263_SAY_BATTERY_PERCENT', 'FETT263_SAY_COLOR_LIST', 'FETT263_SAY_COLOR_LIST_CC');
  const gestures = gestureDefines(family, m.gestures);
  defines.push(...gestures);
  if (swapping) {
    // Blade ID on a pixel blade only reads right with the blade powered, and rescanning makes a swap take effect
    // without a restart. These go in as soon as swapping is on, so readings taken before the rows exist still match.
    const main = m.blades.find((b) => b.role === 'main');
    if (main?.wiring.kind === 'own' && main.wiring.powerPins.length) defines.push(`ENABLE_POWER_FOR_ID PowerPINS<${main.wiring.powerPins.join(', ')}>`);
    defines.push('BLADE_ID_SCAN_MILLIS 1000', 'BLADE_ID_TIMES 15', 'BLADE_ID_STOP_SCAN_WHILE_IGNITED');
  }
  if (shared.length || swapping) defines.push('SHARED_POWER_PINS');
  // The installer's board settings (issue #14). One with the name of a define already listed takes its place, so the
  // installer's VOLUME or CLASH_THRESHOLD_G replaces Hiltwright's and nothing is defined twice. The display is the one
  // set on the Display page, when it was.
  for (const d of builtBoardDefines(m)) {
    const at = defines.findIndex((x) => defineName(x) === defineName(d));
    if (at >= 0) defines[at] = d; else defines.push(d);
  }
  if (m.extraDefines) defines.push(...m.extraDefines);

  const slotLooks = m.presets.map((_p, pi) => m.blades.map((_b, bi) => lookForSlot(m, pi, bi)));
  // Each slot's colours, compiled in as its style's defaults where the style takes them (StylePtr<…>("…")).
  const ownArgs = m.presets.map((p, pi) => slotLooks[pi].map((l, bi) => (takesDefaults(l.code) ? defaultArgs(p.lookArgs?.[bi] ?? p.compiledArgs?.[bi]) : null)));
  // "Follow the blade" with no base colour of its own takes the main blade's, so an accent matches each preset's blade.
  const mainBlade = m.blades.findIndex((b) => b.role === 'main');
  const fromBlade = slotLooks.map((row, pi) => row.map((l, bi) => {
    if (mainBlade < 0 || bi === mainBlade || l.id !== FOLLOW_LOOK || !takesDefaults(l.code) || parseStyleArgs(ownArgs[pi][bi]).has(1)) return null;
    return baseColourOf(row[mainBlade], ownArgs[pi][mainBlade]);
  }));
  const slotArgs = ownArgs.map((row, pi) => row.map((args, bi) => {
    const base = fromBlade[pi][bi];
    if (!base) return args;
    const merged = parseStyleArgs(args);
    merged.set(1, base);
    return formatStyleArgs(merged);
  }));
  const presetsWith = (withArgs: boolean) => m.presets.map((p, pi): PresetSource => ({
    font: p.font, track: p.track, name: p.name,
    styles: slotLooks[pi].map((l, bi) => {
      const args = withArgs ? slotArgs[pi][bi] : null;
      const code = args ? l.code.replace(/\(\s*\)\s*$/, `(${quote(args)})`) : l.code;
      return { kind: 'raw', code: l.source === 'starter' ? code : `/* ${commentSafe(l.name, 'block')} */ ${code}` };
    }),
  }));
  const presets = presetsWith(true);
  const usedLooks = modelLooks(m).filter((l) => slotLooks.some((row) => row.some((x) => x.id === l.id)));
  const pastedHeaders = usedLooks.filter((l) => l.source !== 'starter' && l.header).map((l) => `// Look "${commentSafe(l.name, 'line')}" (${commentSafe(l.by, 'line')}):\n${l.header}`);
  // Special abilities (EFFECT_USER1..4) are gestures the prop raises: Fett263 needs a define for them, sa22c and SF24 have none.
  const abilityLooks = usedLooks.filter((l) => /EFFECT_USER[1-8]\b/.test(`${l.define ?? ''} ${l.code}`));
  if (abilityLooks.length) {
    const names = abilityLooks.map((l) => `"${l.name}"`).join(', ');
    if (family === 'fett263') { defines.push('FETT263_SPECIAL_ABILITIES'); warnings.push(`${names} use${abilityLooks.length > 1 ? '' : 's'} special abilities: FETT263_SPECIAL_ABILITIES added, so hold Power and turn the hilt to use them.`); }
    else if (family === null) warnings.push(`${names} use${abilityLooks.length > 1 ? '' : 's'} special abilities. Whether the ${propName} prop has a gesture for them depends on the prop; if it has none, that part of the style will not trigger.`);
    else if (family !== 'bc') warnings.push(`${names} use${abilityLooks.length > 1 ? '' : 's'} special abilities, which the ${propName} prop has no gesture for; that part of the style will not trigger on this saber.`);
  }
  const manifest: GeneratedConfig['manifest'] = {
    hash: '',
    bladeId: swapping,
    looks: usedLooks.map((l) => ({ id: l.id, name: l.name, args: l.args, ...(l.defaults ? { defaults: l.defaults } : {}), hash: lookFingerprint(l) })),
    presets: slotLooks.map((row, pi) => {
      const follows = fromBlade[pi].flatMap((c, bi) => (c ? [bi] : []));
      return {
        name: m.presets[pi].name, looks: row.map((l) => l.id),
        ...(slotArgs[pi].some(Boolean) ? { args: slotArgs[pi] } : {}),
        ...(follows.length ? { fromBlade: follows } : {}),
      };
    }),
    wiring: { board: m.board, blades: m.blades },
  };

  const presetText = emitPresetArray({ name: 'presets', presets }).trimEnd();
  const rowText = rows.map((r) => `  { ${r.id}, ${bladesToExprs(r.blades).map(emitBladeExpr).join(',\n    ')},\n    CONFIGARRAY(presets) },${swapping ? ` // ${commentSafe(r.name, 'line')}` : ''}`);
  const pins = buttonPins(m);
  const switches = buttonSwitches(m);
  // Each button as ProffieOS declares it. A momentary button on its own pad is written exactly as it always was.
  const buttonLine = (i: number, type: string, variable: string, name: string) => {
    const s = switches[i];
    const cls = BUTTON_KINDS.find((k) => k.kind === s.kind)!.className;
    return `${cls} ${variable}(${type}, ${pins[i]}, ${s.kind === 'touch' ? `${s.threshold}, ` : ''}${quote(name)});`;
  };
  const summary = {
    generator: m.generator ?? 'hiltwright',
    name: m.name, board: m.board, buttons: m.buttons,
    // Only when a button is off its own pad, or not a momentary switch, so every other saber's header reads as before.
    ...(pins.some((p, i) => p !== DEFAULT_BUTTON_PINS[i]) ? { buttonPins: pins } : {}),
    ...(switches.some((s) => s.kind !== 'momentary') ? { buttonKinds: switches } : {}),
    prop: m.prop,
    ...(m.prop === 'custom' && m.customProp ? { customProp: { file: m.customProp.file, sha256: m.customProp.sha256 } } : {}),
    ...(gestures.length ? { gestures: tidyGestures(m.gestures) } : {}),
    blades: m.blades.map((b) => ({ role: b.role, type: b.type, pixels: b.pixels, wiring: b.wiring })),
    presets: m.presets.length,
    looks: manifest.looks.map((l) => l.id),
  };
  const body = [
    '#ifdef CONFIG_TOP',
    `#include "${BOARD_INCLUDE[m.board]}"`,
    ...defines.map((d) => `#define ${d}`),
    `const unsigned int maxLedsPerStrip = ${maxLeds};`,
    '#endif',
    '',
    '#ifdef CONFIG_PROP',
    ...(m.prop === 'custom' && m.customProp
      // The text's hash is in the config, so a new version of the file makes a new build.
      ? [`#include "../props/${customPropFileName(m.customProp)}"`, `// Custom prop file ${commentSafe(m.customProp.file, 'line')}, sha256 ${m.customProp.sha256}`]
      : [`#include "${PROP_INCLUDE[m.prop === 'custom' ? 'fett263' : m.prop]}"`, ...(bundled ? [`// ${bundled.name}, which comes with Hiltwright, sha256 ${bundled.sha256}`] : [])]),
    '#endif',
    '',
    '#ifdef CONFIG_STYLES',
    '// Hiltwright looks used by this saber. Every colour is a runtime argument (edit it from the app, no rebuild).',
    ...(usedLooks.some((l) => l.usesFx) ? [LOOK_FX] : []),
    ...usedLooks.filter((l) => l.define).map((l) => l.define as string),
    ...(pastedHeaders.length ? ['', '// Library looks compiled into this saber. Their headers stay with them.', ...pastedHeaders] : []),
    '#endif',
    '',
    '#ifdef CONFIG_PRESETS',
    presetText,
    '',
    'BladeConfig blades[] = {',
    ...rowText,
    '};',
    '#endif',
    '',
    '#ifdef CONFIG_BUTTONS',
    buttonLine(0, 'BUTTON_POWER', 'PowerButton', 'pow'),
    ...(m.buttons >= 2 ? [buttonLine(1, 'BUTTON_AUX', 'AuxButton', 'aux')] : []),
    ...(m.buttons >= 3 ? [buttonLine(2, 'BUTTON_AUX2', 'Aux2Button', 'aux2')] : []),
    '#endif',
    '',
  ].join('\n');
  // `hash` says which firmware this is, and whether a build is out of date: the colours compiled in are left out of it,
  // as they only stand in for a missing presets file and every one of them can be changed live. The build cache uses
  // `textHash`, over the whole text, so a build is never reused with other colours compiled in.
  const plainPresets = emitPresetArray({ name: 'presets', presets: presetsWith(false) }).trimEnd();
  const hash = contentHash(body.replace(presetText, () => plainPresets));
  const textHash = contentHash(body);
  const header = [
    '/*',
    ` * ${m.name}.h · generated by Hiltwright. Do not edit by hand; edit the saber in Hiltwright and rebuild.`,
    // JSON does not escape '/': a comment end inside a value is written with an escaped slash, which JSON reads the same.
    ` * hiltwright: ${JSON.stringify({ ...summary, hash }).replace(/\*\//g, '*\\/')}`,
    ' */',
    '',
  ].join('\n');
  if (shared.length) warnings.push(`Power ${shared.length > 1 ? 'pins' : 'pin'} ${shared.join(', ')} shared between blades: SHARED_POWER_PINS added.`);
  warnings.push(...slotChecks(m).warnings);
  warnings.push(...buttonWarnings(m));
  manifest.hash = hash;
  // Which config lines hold which preset slot's style, so a compiler error can name the preset, blade and style.
  // Counted from the emitted text: the array opens on one line, then each preset is `{ font, track,`, one entry per
  // style (as many lines as its code), and the name.
  const slotLines: SlotLines[] = [];
  let line = (header.match(/\n/g) ?? []).length + (body.slice(0, body.indexOf(presetText)).match(/\n/g) ?? []).length + 2;
  presets.forEach((p, pi) => {
    line++; // `  { font, track,`
    p.styles.forEach((st, bi) => {
      const n = (st.kind === 'raw' ? st.code : '').split('\n').length;
      const look = slotLooks[pi][bi];
      slotLines.push({ line, endLine: line + n - 1, preset: pi, blade: bi, lookId: look.id, lookName: look.name });
      line += n;
    });
    line++; // the name
  });
  return { text: header + body, hash, textHash, sharedPower: shared, warnings, manifest, slotLines };
}

/** The style whose base colour follows the main blade's when it has none of its own. */
export const FOLLOW_LOOK = 'hw_accent';

/** A slot's base colour (argument 1) as a presets-file word: its own, else its style's compiled default. */
function baseColourOf(look: LookDef, args: string | null): string | null {
  const own = parseStyleArgs(args).get(1);
  if (own) return /^\d+,\d+,\d+$/.test(own) ? own : null;
  const d = look.args.includes(1) ? look.defaults?.[1] : undefined;
  return d ? hexToColorWord(d) : null;
}

/** A style expression that can carry default arguments: `StylePtr<…>()`, which becomes `StylePtr<…>("…")`. */
const takesDefaults = (code: string) => /^\s*StylePtr<[\s\S]*>\s*\(\s*\)\s*$/.test(code);

/**
 * Style arguments fit to compile in: numbers, colours (`r,g,b`) and `~` (the style's own), as a presets file holds
 * them. Anything else, or nothing but `~`, compiles no defaults.
 */
export function defaultArgs(args: string | null | undefined): string | null {
  const words = (args ?? '').trim().split(/\s+/).filter(Boolean);
  if (!words.length || words.every((w) => w === '~')) return null;
  return words.every((w) => /^(~|-?\d+(,-?\d+)*)$/.test(w)) ? words.join(' ') : null;
}

/** Recover the summary a generated config carries in its header. */
export function readGeneratedHeader(text: string): Record<string, unknown> | null {
  const m = /\* hiltwright: (\{.*\})$/m.exec(text);
  if (!m) return null;
  try { return JSON.parse(m[1]) as Record<string, unknown>; } catch { return null; }
}
