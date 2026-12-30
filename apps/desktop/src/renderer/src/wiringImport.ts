// Turning a config file's wiring (core configWiring.ts) into the Wiring page's blades, and describing it in words.
// Kept apart from React so it can be tested under node.

import { BUTTON_NAMES, BUTTON_PIN_OPTIONS, DEFAULT_BUTTON_PINS, TOUCH_MAX_THRESHOLD, bladePowerPins, carriedDefines, gestureWords, gesturesFromDefines, propFamily, switchWords, tidyGestures, type BladeRole, type BoardModel, type ButtonSwitch, type ConfigWiring, type ModelBlade, type SaberConfigModel } from '@hiltwright/core';

/**
 * The config's blades as the Wiring page keeps them. Roles are not in a config: with the same number of blades the
 * current roles are kept, else the first blade is the main one and the rest are accents (the owner can change them).
 */
export function importedBlades(cfg: Pick<ConfigWiring, 'blades'>, current: ModelBlade[]): ModelBlade[] {
  const keep = current.length === cfg.blades.length;
  return cfg.blades.map((b, i) => ({ ...b, role: keep ? current[i].role : (i === 0 ? 'main' : 'accent') as BladeRole }));
}

/** What the model remembers of the config, for Build & Flash to check against later. */
export function referenceFrom(name: string, from: 'card' | 'file', cfg: ConfigWiring): NonNullable<SaberConfigModel['wiringReference']> {
  return { file: name, from, at: new Date().toISOString(), board: cfg.board, buttons: cfg.buttons, blades: cfg.blades, unreadable: cfg.unreadable, defines: cfg.defines, ...(cfg.buttonPins.length ? { buttonPins: cfg.buttonPins, buttonKinds: cfg.buttonKinds } : {}) };
}

/**
 * The config's switch kinds as a model patch. A class Hiltwright does not know leaves that button as it is here; a
 * config without CONFIG_BUTTONS says nothing, so nothing changes. All momentary leaves the field out.
 */
export function importedButtonKinds(cfg: Pick<ConfigWiring, 'buttonKinds'>, current: SaberConfigModel['buttonKinds']): Partial<Pick<SaberConfigModel, 'buttonKinds'>> {
  if (!cfg.buttonKinds.length) return {};
  const next: (ButtonSwitch | null)[] = DEFAULT_BUTTON_PINS.map((_d, i) => {
    const c = cfg.buttonKinds[i];
    if (!c?.kind) return current?.[i] ?? null;
    return c.kind === 'momentary' ? null : c.kind === 'touch' ? { kind: 'touch', ...(c.threshold !== undefined && c.threshold >= 1 && c.threshold <= TOUCH_MAX_THRESHOLD ? { threshold: c.threshold } : {}) } : { kind: c.kind };
  });
  return { buttonKinds: next.every((s) => !s || s.kind === 'momentary') ? undefined : next };
}

/** The model's switch kinds after button `i` (0 = power) becomes `s`. All momentary leaves the field out. */
export function withButtonKind(current: SaberConfigModel['buttonKinds'], i: number, s: ButtonSwitch): SaberConfigModel['buttonKinds'] {
  const next = DEFAULT_BUTTON_PINS.map((_d, k) => (k === i ? (s.kind === 'momentary' ? null : s) : current?.[k] ?? null));
  return next.every((x) => !x) ? undefined : next;
}

/**
 * The config's button pins as a model patch, for the board the saber will have. Only pins a button can use on that
 * board are taken; any other (a number, a pin this board lacks) leaves that button on the pin it has here. A config
 * without CONFIG_BUTTONS says nothing, so nothing changes.
 */
export function importedButtonPins(cfg: Pick<ConfigWiring, 'buttonPins'>, board: BoardModel, current: string[] | undefined): Partial<Pick<SaberConfigModel, 'buttonPins'>> {
  if (!cfg.buttonPins.length) return {};
  const ok = new Set(BUTTON_PIN_OPTIONS[board].map((o) => o.pin));
  const next = DEFAULT_BUTTON_PINS.map((d, i) => { const p = cfg.buttonPins[i]; return p && ok.has(p) ? p : current?.[i] || d; });
  // All on their own pads: leave the field out, as a saber that never chose pins has it.
  return { buttonPins: next.every((p, i) => p === DEFAULT_BUTTON_PINS[i]) ? undefined : next };
}

/**
 * The board settings a build takes from the config (issue #14), as a model patch: its orientation, display, volume
 * and the like. None: the field goes, so a config without them leaves Hiltwright's defaults.
 */
export function importedBoardDefines(cfg: Pick<ConfigWiring, 'defines'>): Pick<SaberConfigModel, 'boardDefines'> {
  const carried = carriedDefines(cfg.defines);
  return { boardDefines: carried.length ? carried : undefined };
}

/** True when the model's board settings are not the ones a build would take from this config. */
export function boardDefinesDiffer(m: Pick<SaberConfigModel, 'boardDefines'>, cfg: Pick<ConfigWiring, 'defines'>): boolean {
  return (m.boardDefines ?? []).join('\n') !== carriedDefines(cfg.defines).join('\n');
}

type GestureModel = Pick<SaberConfigModel, 'gestures' | 'prop' | 'customProp'>;
/**
 * The gestures the config turns on that the prop chosen here has too: in words, and the defines that say so. Null when
 * the config turns on none, or the prop here has no gestures to turn on.
 */
export function configGestures(m: GestureModel, cfg: Pick<ConfigWiring, 'defines'>): { gestures: NonNullable<SaberConfigModel['gestures']>; words: string; from: string[] } | null {
  const { gestures, from } = gesturesFromDefines(cfg.defines);
  const words = gestureWords(propFamily(m), gestures);
  return gestures && words ? { gestures, words, from } : null;
}

/** The config's gestures as a model patch. A config with none says nothing about them, so the ones chosen here stay. */
export function importedGestures(m: GestureModel, cfg: Pick<ConfigWiring, 'defines'>): Pick<SaberConfigModel, 'gestures'> {
  const c = configGestures(m, cfg);
  return c ? { gestures: c.gestures } : {};
}

/** True when the config turns on gestures and the ones chosen here are not the same. */
export function gesturesDiffer(m: GestureModel, cfg: Pick<ConfigWiring, 'defines'>): boolean {
  const c = configGestures(m, cfg);
  return !!c && JSON.stringify(tidyGestures(m.gestures)) !== JSON.stringify(c.gestures);
}

/**
 * The model's button pins after button `i` (0 = power) moves to `pin`. The others keep theirs; all on their own pads
 * leaves the field out, as a saber that never chose pins has it.
 */
export function withButtonPin(current: string[] | undefined, i: number, pin: string): string[] | undefined {
  const next = DEFAULT_BUTTON_PINS.map((d, k) => (k === i ? pin : current?.[k] || d));
  return next.every((p, k) => p === DEFAULT_BUTTON_PINS[k]) ? undefined : next;
}

/** Which blade uses each pin a button could go on, as "Blade 2": for marking those pins in the button pin lists. */
export function buttonPinUsers(blades: ModelBlade[]): Map<string, string> {
  const out = new Map<string, string>();
  blades.forEach((b, i) => {
    const pins = [...(b.wiring.kind === 'own' ? [b.wiring.dataPin] : []), ...bladePowerPins(b)];
    for (const p of pins) if (!out.has(p)) out.set(p, `Blade ${i + 1}`);
  });
  return out;
}

/**
 * A config's buttons in words: "power on powerButtonPin (latching), aux on blade4Pin". A momentary switch goes without
 * saying; a class Hiltwright does not know is named. Empty when it declares none.
 */
export function buttonWords(cfg: Pick<ConfigWiring, 'buttonPins' | 'buttonKinds'>): string {
  return cfg.buttonPins.flatMap((p, i) => {
    if (!p) return [];
    const k = cfg.buttonKinds[i];
    const kind = !k || k.kind === 'momentary' ? '' : ` (${k.kind ? switchWords({ kind: k.kind, threshold: k.threshold }) : k.className})`;
    return [`${BUTTON_NAMES[i].toLowerCase()} on ${p}${kind}`];
  }).join(', ');
}

/** One blade in words: "144-pixel strip on bladePin, power bladePowerPin2 + bladePowerPin3 (GRB)". */
export function bladeWords(b: ConfigWiring['blades'][number]): string {
  return b.dim !== undefined ? `${plainWords(b)}, limited to ${b.dim}% brightness` : plainWords(b);
}

function plainWords(b: ConfigWiring['blades'][number]): string {
  if (b.type === 'simple') { const pins = bladePowerPins(b); return `LED on ${pins.length ? pins.join(' + ') : 'no pins'}`; }
  if (b.wiring.kind === 'chain') return `${b.pixels} pixels further along the strip before it`;
  if (b.wiring.kind === 'own') return `${b.pixels}-pixel strip on ${b.wiring.dataPin}, power ${b.wiring.powerPins.join(' + ') || 'none'}${b.order ? ` (${b.order})` : ''}`;
  return `${b.pixels} pixels`;
}
