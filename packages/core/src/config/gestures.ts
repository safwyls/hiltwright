// Gesture controls: turning the blade on with a swing, twist, stab or thrust, off with a twist, and force push.
//
// ProffieOS has them as compile-time options of the prop file, each prop under names of its own, so the model keeps
// what the owner wants in plain terms (`gestures`) and this file writes it for the prop the saber uses. A saber that
// sets none gets exactly the config it always did. Names and rules are ProffieOS v8.10's, read from
// props/saber_fett263_buttons.h, saber_sa22c_buttons.h and saber_BC_buttons.h. The default prop has no such options.
// SF24 is the Shadowfoil prop that comes with Hiltwright (generate.ts BUNDLED_PROPS), with SA22C's gestures.

import type { StockProp } from './generate';

/** A movement that turns the blade on. */
export type OnGesture = 'swing' | 'twist' | 'stab' | 'thrust';
/** Every one, in the order the pages list them and builds define them. */
export const ON_GESTURES: readonly OnGesture[] = ['swing', 'twist', 'stab', 'thrust'];

/** The gestures the owner turned on. A field left out is off, or at ProffieOS's own value. */
export interface GestureSettings {
  /** The movements that turn the blade on. One the chosen prop does not have is kept, and not built. */
  on?: OnGesture[];
  /** Twist the hilt back and forth to turn the blade off. */
  twistOff?: boolean;
  /** Force push. With Fett263, any time the blade is on: that prop always has it in Battle Mode. */
  push?: boolean;
  /** Play the font's preon before a blade turned on by gesture (Fett263 only; the other props always skip it). */
  preon?: boolean;
  /** Turning on by gesture also starts Battle Mode. */
  battleMode?: boolean;
  /** How fast a swing must be to turn the blade on, in degrees a second. */
  swingSpeed?: number;
  /** How long a push must last to count, 1 (easiest) to 10. */
  pushLength?: number;
}

export const SWING_SPEED = { default: 250, min: 100, max: 1000 } as const;
export const PUSH_LENGTH = { default: 5, min: 1, max: 10 } as const;

/** What a prop can do by gesture. `push`: when force push works once it is turned on, and `pushWithout` when it is not. */
export interface GestureSupport {
  on: readonly OnGesture[];
  push: 'any time' | 'battle mode';
  pushWithout: 'never' | 'battle mode';
  preon: boolean;
}
type GestureProp = Exclude<StockProp, 'default'>;
const SUPPORT: Record<GestureProp, GestureSupport> = {
  fett263: { on: ON_GESTURES, push: 'any time', pushWithout: 'battle mode', preon: true },
  sa22c: { on: ON_GESTURES, push: 'battle mode', pushWithout: 'never', preon: false },
  bc: { on: ['swing', 'twist', 'thrust'], push: 'any time', pushWithout: 'never', preon: false },
  sf24: { on: ON_GESTURES, push: 'battle mode', pushWithout: 'never', preon: false },
};
/** What each prop's gesture defines start with. */
const PREFIX: Record<GestureProp, string> = { fett263: 'FETT263', sa22c: 'SA22C', bc: 'BC', sf24: 'SF24' };

/** What a prop family can do by gesture, or null when it has no gesture options Hiltwright knows. */
export function gestureSupport(family: StockProp | null): GestureSupport | null {
  return family === null || family === 'default' ? null : SUPPORT[family];
}

/** The settings without what is off or at its default, and in one order; undefined when nothing is left. */
export function tidyGestures(g: GestureSettings | undefined): GestureSettings | undefined {
  if (!g) return undefined;
  const on = ON_GESTURES.filter((x) => g.on?.includes(x));
  const out: GestureSettings = {
    ...(on.length ? { on } : {}),
    ...(g.twistOff ? { twistOff: true } : {}),
    ...(g.push ? { push: true } : {}),
    ...(g.preon ? { preon: true } : {}),
    ...(g.battleMode ? { battleMode: true } : {}),
    ...(g.swingSpeed !== undefined && g.swingSpeed !== SWING_SPEED.default ? { swingSpeed: g.swingSpeed } : {}),
    ...(g.pushLength !== undefined && g.pushLength !== PUSH_LENGTH.default ? { pushLength: g.pushLength } : {}),
  };
  return Object.keys(out).length ? out : undefined;
}

/**
 * The defines that turn the settings on in a prop, as `NAME` or `NAME value`. A setting that would change nothing (a
 * swing speed with no swing) is left out, so it cannot make a build out of date.
 *
 * Fett263 has two forms of each on gesture, with and without the preon, and they exclude each other. Its own checks
 * for twist and stab test misspelled names, so the compiler would not catch both: only one is ever written here.
 */
export function gestureDefines(family: StockProp | null, settings: GestureSettings | undefined): string[] {
  const can = gestureSupport(family);
  const g = tidyGestures(settings);
  if (!can || !g) return [];
  const on = can.on.filter((x) => g.on?.includes(x));
  const out: string[] = [];
  const pre = PREFIX[family as GestureProp];
  for (const x of on) {
    const name = `${pre}_${x.toUpperCase()}_ON`;
    out.push(can.preon && g.preon ? `${name}_PREON` : name);
    if (family === 'fett263' && !g.battleMode) out.push(`${name}_NO_BM`);
  }
  if (on.length && g.battleMode && (family === 'sa22c' || family === 'sf24')) out.push('GESTURE_AUTO_BATTLE_MODE');
  if (on.length && g.battleMode && family === 'bc') out.push('BC_GESTURE_AUTO_BATTLE_MODE');
  if (on.includes('swing') && g.swingSpeed !== undefined) out.push(`${pre}_SWING_ON_SPEED ${g.swingSpeed}`);
  if (g.twistOff) out.push(`${pre}_TWIST_OFF`);
  if (g.push) out.push(family === 'fett263' ? 'FETT263_FORCE_PUSH_ALWAYS_ON' : `${pre}_FORCE_PUSH`);
  if (g.pushLength !== undefined && (g.push || can.pushWithout !== 'never')) out.push(`${pre}_FORCE_PUSH_LENGTH ${g.pushLength}`);
  return out;
}

/** A gesture define's parts, whichever prop's it is. */
const ON = /^(?:FETT263|SA22C|BC|SF24)_(SWING|TWIST|STAB|THRUST)_ON(_PREON)?$/;
const NO_BM = /^FETT263_(SWING|TWIST|STAB|THRUST)_ON_NO_BM$/;
const TWIST_OFF = /^(?:FETT263|SA22C|BC|SF24)_TWIST_OFF$/;
const PUSH = /^(?:FETT263_FORCE_PUSH_ALWAYS_ON|SA22C_FORCE_PUSH|BC_FORCE_PUSH|SF24_FORCE_PUSH)$/;
const AUTO_BM = /^(?:BC_)?GESTURE_AUTO_BATTLE_MODE$/;
const SPEED = /^(?:FETT263|SA22C|BC|SF24)_SWING_ON_SPEED (\d{1,4})$/;
const LENGTH = /^(?:FETT263|SA22C|BC|SF24)_FORCE_PUSH_LENGTH (\d{1,4})$/;
/** Force push in Battle Mode, which the Fett263 prop has with or without it (8.10): the define changes nothing. */
const NO_EFFECT = 'FETT263_FORCE_PUSH';

/** True for a define a build loses nothing by leaving out: it says what the prop does anyway. */
export function saysNothing(d: string): boolean {
  return d === NO_EFFECT || SPEED.exec(d)?.[1] === String(SWING_SPEED.default) || LENGTH.exec(d)?.[1] === String(PUSH_LENGTH.default);
}

const within = (text: string | undefined, r: { min: number; max: number }): number | undefined => {
  const n = text === undefined ? NaN : Number(text);
  return n >= r.min && n <= r.max ? n : undefined;
};

/**
 * The gestures an installer's config turns on, from its defines, and which defines those were. Fett263 can treat each
 * on gesture differently and these settings cannot, so with a mix the preon plays, or Battle Mode starts, for all.
 */
export function gesturesFromDefines(defines: readonly string[]): { gestures: GestureSettings | undefined; from: string[] } {
  const on: OnGesture[] = []; const noBm = new Set<string>(); const from: string[] = [];
  const g: GestureSettings = {};
  let fett = false;
  for (const d of defines) {
    let m: RegExpExecArray | null;
    if ((m = ON.exec(d))) {
      on.push(m[1].toLowerCase() as OnGesture);
      if (d.startsWith('FETT263_')) fett = true;
      if (m[2]) g.preon = true;
    } else if ((m = NO_BM.exec(d))) noBm.add(m[1].toLowerCase());
    else if (TWIST_OFF.test(d)) g.twistOff = true;
    else if (PUSH.test(d)) g.push = true;
    else if (AUTO_BM.test(d)) g.battleMode = true;
    else if ((m = SPEED.exec(d)) && within(m[1], SWING_SPEED)) g.swingSpeed = within(m[1], SWING_SPEED);
    else if ((m = LENGTH.exec(d)) && within(m[1], PUSH_LENGTH)) g.pushLength = within(m[1], PUSH_LENGTH);
    else if (d !== NO_EFFECT) continue;
    from.push(d);
  }
  if (on.length) g.on = on;
  // Fett263 starts Battle Mode with every on gesture that does not say otherwise.
  if (fett && on.some((x) => !noBm.has(x))) g.battleMode = true;
  return { gestures: tidyGestures(g), from };
}

const list = (words: string[]) => (words.length < 3 ? words.join(' or ') : `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}`);
/** What the settings do with a prop, in plain words: "swing or twist to turn on, twist to turn off, force push". Empty when nothing is on. */
export function gestureWords(family: StockProp | null, settings: GestureSettings | undefined): string {
  const can = gestureSupport(family);
  if (!can || !settings) return '';
  const on = can.on.filter((x) => settings.on?.includes(x));
  return [
    ...(on.length ? [`${list(on)} to turn on`] : []),
    ...(settings.twistOff ? ['twist to turn off'] : []),
    ...(settings.push ? [can.push === 'any time' ? 'force push' : 'force push in Battle Mode'] : []),
  ].join(', ');
}

const KEYS = ['on', 'twistOff', 'push', 'preon', 'battleMode', 'swingSpeed', 'pushLength'];
/** True when a value is gesture settings Hiltwright could have written: these are printed into the config. */
export function isGestureSettings(v: unknown): v is GestureSettings {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const g = v as Record<string, unknown>;
  const int = (x: unknown, r: { min: number; max: number }) => x === undefined || (typeof x === 'number' && Number.isInteger(x) && x >= r.min && x <= r.max);
  return Object.keys(g).every((k) => KEYS.includes(k))
    && (g.on === undefined || (Array.isArray(g.on) && g.on.every((x) => ON_GESTURES.includes(x as OnGesture)) && new Set(g.on).size === g.on.length))
    && ['twistOff', 'push', 'preon', 'battleMode'].every((k) => g[k] === undefined || typeof g[k] === 'boolean')
    && int(g.swingSpeed, SWING_SPEED) && int(g.pushLength, PUSH_LENGTH);
}
