// What makes wiring invalid, decided once (wiring-validation): the Wiring page lists these problems and the build refuses
// them, in the same words. Also the pins each board has, and what a blade is built from.

import type { BoardModel, ModelBlade } from './generate';
import type { DisplaySetup } from '../display';
import { bladePowerPins, chainRoots } from './blades';

export type BladeKind = 'pixel' | 'single' | 'star' | 'motor';
export interface PowerOption { pin: string; label: string; kind: 'fet' | 'pwm' }

const FETS: PowerOption[] = [1, 2, 3, 4, 5, 6].map((n) => ({ pin: `bladePowerPin${n}`, label: `LED ${n}`, kind: 'fet' as const }));

/** The pins each Proffieboard has. V3 adds Free 1–3 (`blade5Pin`–`blade7Pin`): data lines, or low-current PWM for a small LED. */
export const BOARD_PINS: Record<BoardModel, { data: string[]; power: PowerOption[]; freeData: string[] }> = {
  V2: { data: ['bladePin', 'blade2Pin', 'blade3Pin', 'blade4Pin'], power: FETS, freeData: [] },
  V3: {
    data: ['bladePin', 'blade2Pin', 'blade3Pin', 'blade4Pin', 'blade5Pin', 'blade6Pin', 'blade7Pin'],
    power: [...FETS, { pin: 'blade5Pin', label: 'Free 1', kind: 'pwm' }, { pin: 'blade6Pin', label: 'Free 2', kind: 'pwm' }, { pin: 'blade7Pin', label: 'Free 3', kind: 'pwm' }],
    freeData: ['blade5Pin', 'blade6Pin', 'blade7Pin'],
  },
};

/** The buttons ProffieOS knows, in order: index 0 is the power button, 1 aux, 2 aux2 (NUM_BUTTONS counts from the first). */
export const BUTTON_NAMES = ['Power', 'Aux', 'Aux 2'] as const;
/** The pad each button is on unless the owner says otherwise: the board's own button pads. */
export const DEFAULT_BUTTON_PINS = ['powerButtonPin', 'auxPin', 'aux2Pin'] as const;

/**
 * A pin a button can be soldered to. A button reads its pin with the pull-up on and connects it to ground, so any
 * input pad works: the three button pads, a data pad no blade uses, and the serial pads. Never a FET (bladePowerPinN),
 * which is an output driving a MOSFET. Names and pads are ProffieOS v8.10's proffieboard_v2_config.h and v3_config.h.
 */
export interface ButtonPinOption { pin: string; label: string; kind: 'button' | 'data' | 'serial' }

const BUTTON_PADS: ButtonPinOption[] = [
  { pin: 'powerButtonPin', label: 'Button 1 pad', kind: 'button' },
  { pin: 'auxPin', label: 'Button 2 pad', kind: 'button' },
  { pin: 'aux2Pin', label: 'Button 3 pad', kind: 'button' },
];
const DATA_PADS: ButtonPinOption[] = [1, 2, 3, 4].map((n) => ({ pin: n === 1 ? 'bladePin' : `blade${n}Pin`, label: `Data ${n}`, kind: 'data' as const }));

/** Every pin a button can use on each board, button pads first. */
export const BUTTON_PIN_OPTIONS: Record<BoardModel, ButtonPinOption[]> = {
  V2: [...BUTTON_PADS, ...DATA_PADS, { pin: 'blade5Pin', label: 'Serial pad PA15', kind: 'serial' }, { pin: 'blade6Pin', label: 'Serial pad PA2', kind: 'serial' }],
  V3: [...BUTTON_PADS, ...DATA_PADS, { pin: 'blade5Pin', label: 'Free 1', kind: 'data' }, { pin: 'blade6Pin', label: 'Free 2', kind: 'data' }, { pin: 'blade7Pin', label: 'Free 3', kind: 'data' },
    { pin: 'blade8Pin', label: 'Serial pad PC0', kind: 'serial' }, { pin: 'blade9Pin', label: 'Serial pad PC1', kind: 'serial' }],
};

/**
 * What kind of switch a button is, as ProffieOS v8.10 has them (buttons/button.h, latching_button.h,
 * stm32l4_touchbutton.h). `momentary` is the usual push button to ground; `pulldown` is a push button to 3.3 V or the
 * battery; `latching` stays down while on (ignition follows it); `latching-inverted` is on while open; `touch` reacts to
 * a touch on a bare contact, with a threshold.
 */
export type ButtonKind = 'momentary' | 'pulldown' | 'latching' | 'latching-inverted' | 'touch';
export interface ButtonSwitch { kind: ButtonKind; /** Touch only: how far the reading must change. Absent: TOUCH_DEFAULT_THRESHOLD. */ threshold?: number }

/** Each kind's ProffieOS class, and what the pages call it. */
export const BUTTON_KINDS: { kind: ButtonKind; className: string; label: string }[] = [
  { kind: 'momentary', className: 'Button', label: 'Momentary' },
  { kind: 'pulldown', className: 'PullDownButton', label: 'Momentary, wired to 3.3 V or battery' },
  { kind: 'latching', className: 'LatchingButton', label: 'Latching' },
  { kind: 'latching-inverted', className: 'InvertedLatchingButton', label: 'Latching, on when open' },
  { kind: 'touch', className: 'TouchButton', label: 'Touch' },
];
/** The threshold ProffieOS's own touch configs use (graflex_v1_config.h). */
export const TOUCH_DEFAULT_THRESHOLD = 1700;
/** ProffieOS reads touch up to TOUCH_MAX (8192). */
export const TOUCH_MAX_THRESHOLD = 8191;

/** The kind of switch each of the saber's buttons is: the one the owner chose, else momentary. One per button. */
export function buttonSwitches(m: { buttons: number; buttonKinds?: (ButtonSwitch | null)[] }): ButtonSwitch[] {
  return DEFAULT_BUTTON_PINS.slice(0, m.buttons).map((_d, i) => {
    const s = m.buttonKinds?.[i];
    if (!s || s.kind === 'momentary') return { kind: 'momentary' };
    return s.kind === 'touch' ? { kind: 'touch', threshold: s.threshold ?? TOUCH_DEFAULT_THRESHOLD } : { kind: s.kind };
  });
}

/** A switch in words, lower case: "latching", "touch, threshold 1700". */
export function switchWords(s: ButtonSwitch): string {
  const label = (BUTTON_KINDS.find((k) => k.kind === s.kind)?.label ?? s.kind).toLowerCase();
  return s.kind === 'touch' ? `${label}, threshold ${s.threshold ?? TOUCH_DEFAULT_THRESHOLD}` : label;
}

/** The pin each of the saber's buttons is on: the one the owner chose, else the board's button pad. One per button. */
export function buttonPins(m: { buttons: number; buttonPins?: string[] }): string[] {
  return DEFAULT_BUTTON_PINS.slice(0, m.buttons).map((d, i) => m.buttonPins?.[i] || d);
}

/** A button pin in words: "Data 4 (blade4Pin)". A pin the board does not have is just its name. */
export function buttonPinLabel(board: BoardModel, pin: string): string {
  const o = BUTTON_PIN_OPTIONS[board].find((x) => x.pin === pin);
  return o ? `${o.label} (${pin})` : pin;
}

/**
 * Every problem with where the buttons are soldered: a pin this board lacks, two buttons on one pin, and a pin a blade
 * or a board setting already uses. Empty when they are fine. A button on a blade's pin would leave both broken.
 */
export function buttonPinProblems(m: ButtonModel): WiringProblem[] {
  const out: WiringProblem[] = [];
  const pins = buttonPins(m);
  const kinds = buttonSwitches(m);
  const options = BUTTON_PIN_OPTIONS[m.board];
  const name = (i: number) => `The ${BUTTON_NAMES[i].toLowerCase()} button`;
  const bladeName = (id: string) => `Blade ${m.blades.findIndex((b) => b.id === id) + 1}`;
  const defineValue = (n: string) => (m.boardDefines ?? []).map((d) => d.split(' ')).find(([k]) => k === n);
  const detect = defineValue('BLADE_DETECT_PIN')?.[1] ?? null;
  const serial = !!defineValue('ENABLE_SERIAL');
  pins.forEach((pin, i) => {
    const opt = options.find((o) => o.pin === pin);
    if (!opt) { out.push({ message: `${name(i)} is on ${pin}, which the Proffieboard ${m.board} does not have for a button.`, pins: [pin], blades: [] }); return; }
    const first = pins.indexOf(pin);
    if (first < i) out.push({ message: `${name(first)} and ${name(i).toLowerCase()} are both on ${buttonPinLabel(m.board, pin)}. Each button needs a pin of its own.`, pins: [pin], blades: [] });
    for (const b of m.blades) {
      const w = b.wiring;
      if (w.kind === 'own' && w.dataPin === pin) out.push({ message: `${name(i)} is on ${buttonPinLabel(m.board, pin)}, which ${bladeName(b.id)} uses as its data pin.`, pins: [pin], blades: [b.id] });
      else if (bladePowerPins(b).includes(pin)) out.push({ message: `${name(i)} is on ${buttonPinLabel(m.board, pin)}, which ${bladeName(b.id)} uses as a power pin.`, pins: [pin], blades: [b.id] });
    }
    // ProffieOS measures touch on the three button pads only (stm32l4_touchbutton.h); on any other pin it reads nothing.
    if (kinds[i].kind === 'touch' && opt.kind !== 'button') out.push({ message: `${name(i)} is a touch switch on ${buttonPinLabel(m.board, pin)}. ProffieOS reads touch on the three button pads only.`, pins: [pin], blades: [] });
    if (detect === pin) out.push({ message: `${name(i)} is on ${buttonPinLabel(m.board, pin)}, which the blade detect setting (BLADE_DETECT_PIN) uses.`, pins: [pin], blades: [] });
    if (serial && opt.kind === 'serial') out.push({ message: `${name(i)} is on ${buttonPinLabel(m.board, pin)}, which ENABLE_SERIAL uses for the serial port.`, pins: [pin], blades: [] });
  });
  // A latching switch only lights the blade with a prop that turns the saber on and off from one (EVENT_LATCH_ON).
  const latching = kinds.flatMap((k, i) => (k.kind === 'latching' || k.kind === 'latching-inverted' ? [i] : []));
  const family = latchFamily(m);
  if (latching.length && family && !LATCH_PROPS.includes(family)) {
    out.push({ message: `${latching.map((i, k) => (k ? name(i).toLowerCase() : name(i))).join(' and ')} ${latching.length > 1 ? 'are latching switches' : 'is a latching switch'}, which the ${PROP_WORD[family]} prop never turns the saber on or off with. Choose the Fett263 or ProffieOS default prop, or a momentary switch.`, pins: latching.map((i) => pins[i]), blades: [] });
  }
  return out;
}

/** What buttonPinProblems and buttonWarnings read from a saber's model. */
export interface ButtonModel {
  board: BoardModel; buttons: number; buttonPins?: string[]; buttonKinds?: (ButtonSwitch | null)[]; blades: ModelBlade[]; boardDefines?: string[]; display?: DisplaySetup;
  prop?: string; customProp?: { file: string; like: string | null };
}

/** The stock props whose code turns the saber on and off from a latching switch (props/saber.h, saber_fett263_buttons.h). */
const LATCH_PROPS = ['default', 'fett263'];
const PROP_WORD: Record<string, string> = { fett263: 'Fett263', sa22c: 'SA22C', bc: 'BC', sf24: 'Shadowfoil SF24', default: 'ProffieOS default' };
/** The stock prop whose rules apply (propFamily in generate.ts, which this file cannot import): null when none does. */
const latchFamily = (m: ButtonModel): string | null => (m.prop === 'custom' ? m.customProp?.like ?? null : m.prop ?? null);

/**
 * What may be wrong with the switches without the build being wrong: a switch wired to the battery on Data 4, and a
 * latching switch with a prop Hiltwright does not know. Build & Flash and the Wiring page show these; nothing is refused.
 */
export function buttonWarnings(m: ButtonModel): string[] {
  const out: string[] = [];
  const pins = buttonPins(m);
  const kinds = buttonSwitches(m);
  const name = (i: number) => `The ${BUTTON_NAMES[i].toLowerCase()} button`;
  // buttons/button.h: every V2 input takes battery voltage except Data 4. That is PA4, the same pin as Data 4 on a V3.
  kinds.forEach((k, i) => { if (k.kind === 'pulldown' && pins[i] === 'blade4Pin') out.push(`${name(i)} is wired to 3.3 V or the battery on Data 4. Data 4 cannot take battery voltage: wire that switch to 3.3 V, or use another pin.`); });
  const latching = kinds.some((k) => k.kind === 'latching' || k.kind === 'latching-inverted');
  if (latching && m.prop === 'custom' && !latchFamily(m)) out.push(`Whether ${m.customProp?.file ?? 'the custom prop file'} turns the saber on and off with a latching switch depends on the prop. If it does not, the blade will not light from that switch.`);
  return out;
}

/** What a blade is built from. */
export function bladeKind(b: ModelBlade): BladeKind {
  if (b.type === 'pixel') return 'pixel';
  if (b.role === 'motor') return 'motor';
  return b.leds.filter((l) => l !== 'NoLED').length >= 3 ? 'star' : 'single';
}

/** A wiring problem, in owner words, with the pins and blades it concerns (for marking the pin table). */
export interface WiringProblem { message: string; pins: string[]; blades: string[] }

const powerLabel = (board: BoardModel, pin: string) => BOARD_PINS[board].power.find((o) => o.pin === pin)?.label ?? pin;

/** Every problem with this wiring on this board. Empty when the wiring is valid. */
export function wiringProblems(blades: ModelBlade[], board: BoardModel): WiringProblem[] {
  const out: WiringProblem[] = [];
  const pins = BOARD_PINS[board];
  const index = (id: string) => blades.findIndex((b) => b.id === id);
  const name = (id: string) => `Blade ${index(id) + 1}`;
  const add = (message: string, pinList: string[], bladeList: string[]) => out.push({ message, pins: pinList, blades: bladeList });

  if (!blades.some((b) => b.role === 'main')) add('One blade must be the main blade.', [], []);
  const dataUsers = new Map<string, string[]>();
  const pwmUsers = new Map<string, string[]>();
  const roots = chainRoots(blades);
  /** Strips other blades continue: each is written as a SubBlade with a strip of its own, which starts a new chain. */
  const sharedStrips = new Set(roots.values());
  for (const b of blades) {
    const w = b.wiring;
    if (b.type === 'pixel' && b.pixels < 1) add(`${name(b.id)} needs a pixel count.`, [], [b.id]);
    if (w.kind === 'own') {
      dataUsers.set(w.dataPin, [...(dataUsers.get(w.dataPin) ?? []), b.id]);
      if (!w.powerPins.length) add(`${name(b.id)} needs at least one power pin.`, [], [b.id]);
      if (!pins.data.includes(w.dataPin)) add(`${name(b.id)} uses ${w.dataPin}, which the Proffieboard ${board} does not have.`, [w.dataPin], [b.id]);
    } else if (w.kind === 'chain') {
      const parent = blades.find((x) => x.id === w.after);
      // The strip that owns the data line, found the same way as strip length and LED ranges are (issue #17).
      if (!parent || !roots.has(b.id)) add(`${name(b.id)} continues a blade that is not a pixel strip on its own data line.`, [], [b.id]);
      else if (index(parent.id) > index(b.id)) add(`${name(b.id)} continues ${name(parent.id)}, which comes after it. Move it below ${name(parent.id)}.`, [], [b.id, parent.id]);
      else {
        // ProffieOS joins a continuation to the most recent strip written with a SubBlade of its own, in blade order
        // (blades/sub_blade.h), not to the one it names (issue #35). Blade numbers are fixed in every preset, so the
        // config cannot reorder them: another shared strip starting in between is refused instead.
        const root = roots.get(b.id)!;
        const between = blades.slice(index(root) + 1, index(b.id)).find((x) => x.id !== root && sharedStrips.has(x.id));
        if (between) add(`${name(b.id)} continues ${name(root)}, but ${name(between.id)} starts another shared strip between them. Move ${name(b.id)} above ${name(between.id)}, so it comes before that strip starts.`, [], [b.id, between.id]);
      }
    }
    // A simple blade's `-1` placeholders keep its pins in their LED slots (issue #15); they are not pins.
    const power = bladePowerPins(b);
    if (w.kind === 'power' && !power.length) add(`${name(b.id)} needs a power pin.`, [], [b.id]);
    for (const p of power) {
      const opt = pins.power.find((o) => o.pin === p);
      if (!opt) { add(`${name(b.id)} uses ${p}, which the Proffieboard ${board} does not have.`, [p], [b.id]); continue; }
      if (opt.kind === 'pwm') {
        pwmUsers.set(p, [...(pwmUsers.get(p) ?? []), b.id]);
        const kind = bladeKind(b);
        if (kind !== 'single') add(`${opt.label} is a low-current PWM pin: it cannot drive a ${kind === 'motor' ? 'motor' : kind === 'star' ? 'star LED' : 'pixel strip'}.`, [p], [b.id]);
      }
    }
    const repeated = [...new Set(power.filter((p, i) => power.indexOf(p) !== i))];
    for (const p of repeated) add(`${name(b.id)} uses ${powerLabel(board, p)} more than once.`, [p], [b.id]);
  }
  for (const [pin, users] of dataUsers) {
    if (users.length > 1) add(`${pin} has ${users.length} separate strips on it (${users.map(name).join(', ')}). Chain them, or use different data pins.`, [pin], users);
    const pwm = pwmUsers.get(pin);
    if (pwm) add(`${pin} is used as a data line by ${users.map(name).join(', ')} and as a low-current power pin by ${pwm.map(name).join(', ')}.`, [pin], [...users, ...pwm]);
  }
  return out;
}
