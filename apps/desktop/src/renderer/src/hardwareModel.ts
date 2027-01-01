// Pure model behind the hardware editor: pins per board, blade kinds, the pin table and its conflicts.
// No React and no DOM here, so it is unit-tested directly (apps/desktop/test/hardware.test.ts).

import { BOARD_PADS, BOARD_PINS, BUTTON_NAMES, DEFAULT_BUTTON_PINS, bladeKind, bladePowerPins, buttonPinProblems, buttonPins, chainRanges, chainRoots, displayOf, sharedPowerPins, wiringProblems, type BladeKind, type BladeRole, type BoardModel, type ButtonModel, type ModelBlade, type PowerOption } from '@hiltwright/core';

export type Kind = BladeKind;

export const ROLE_META: Record<BladeRole, { label: string; hint: string; kind: Kind }> = {
  main: { label: 'Main blade', hint: 'The blade in the emitter', kind: 'pixel' },
  crystal: { label: 'Crystal chamber', hint: 'Pixels or an LED around the crystal', kind: 'pixel' },
  accent: { label: 'Accent', hint: 'A lit switch, ring or window', kind: 'single' },
  side: { label: 'Side blade', hint: 'A quillon or second emitter', kind: 'pixel' },
  motor: { label: 'Motor', hint: 'Spins a crystal chamber component', kind: 'motor' },
};
export const ROLES: BladeRole[] = ['main', 'crystal', 'accent', 'side', 'motor'];
export const KIND_LABEL: Record<Kind, string> = { pixel: 'Pixel strip', single: 'Single LED', star: 'Star LED', motor: 'Motor' };
/** What each kind is, for the Built from buttons' tooltips: addressable or not is the difference owners mix up. */
export const KIND_TITLE: Record<Kind, string> = {
  pixel: 'Addressable LEDs on a data pin, such as a NeoPixel strip (WS2812B or SK6812)',
  single: 'One single-colour LED that isn’t addressable, on one power pin',
  star: 'A tri-colour star LED that isn’t addressable, on three power pins',
  motor: 'A motor on one power pin',
};

/** Data pins per board (core's BOARD_PINS). V3 adds Free 1–3, which can also drive small LEDs by PWM. */
export function dataPins(board: BoardModel): string[] {
  return BOARD_PINS[board].data;
}
export type { PowerOption };
export function powerOptions(board: BoardModel): PowerOption[] {
  return BOARD_PINS[board].power;
}
/** The V3-only data pins, labelled "(Free)" in the data pin list. */
export const freeDataPins = (board: BoardModel): string[] => BOARD_PINS[board].freeData;
export const pinLabel = (board: BoardModel, pin: string) => powerOptions(board).find((o) => o.pin === pin)?.label ?? pin;

/** LED templates for simple blades: what ProffieOS's own configs use. Resistor values are the stock examples. */
const SINGLE_LEDS = ['CreeXPE2WhiteTemplate<550>', 'NoLED', 'NoLED', 'NoLED'];
const STAR_LEDS = ['CreeXPE2RedTemplate<1000>', 'CreeXPE2GreenTemplate<0>', 'CreeXPE2BlueTemplate<240>', 'NoLED'];
const MOTOR_LEDS = ['CreeXPE2WhiteTemplate<550>', 'NoLED', 'NoLED', 'NoLED'];

export const kindOf = (b: ModelBlade): Kind => bladeKind(b);

/** The pins a blade uses, without the `-1` placeholders that keep a simple blade's pins in their LED slots (issue #15). */
export function powerPinsOf(b: ModelBlade): string[] {
  return bladePowerPins(b);
}

/** A fresh blade of a role, on the first free-looking pins. */
export function newBlade(id: string, role: BladeRole, board: BoardModel, taken: { data: string[]; power: string[] }): ModelBlade {
  const kind = ROLE_META[role].kind;
  const freeData = dataPins(board).find((p) => !taken.data.includes(p)) ?? dataPins(board)[0];
  const freePower = powerOptions(board).filter((o) => o.kind === 'fet').map((o) => o.pin).find((p) => !taken.power.includes(p)) ?? 'bladePowerPin1';
  return withKind({ id, role, type: 'pixel', pixels: role === 'main' ? 132 : role === 'side' ? 40 : 1, order: 'GRB', extra: [], leds: [], parallel: 1, wiring: { kind: 'own', dataPin: freeData, powerPins: [freePower] } }, kind, board);
}

/**
 * The blades after the owner sets the count to `n` (1 to 8), or null when `n` is out of range. Fewer drops blades from
 * the end; more adds each with the next role (main, then crystal, then accents) on the first free data and power pins.
 */
export function withBladeCount(blades: ModelBlade[], n: number, board: BoardModel): ModelBlade[] | null {
  if (n < 1 || n > 8) return null;
  if (n < blades.length) return blades.slice(0, n);
  const next = [...blades];
  while (next.length < n) {
    const taken = { data: next.flatMap((b) => (b.wiring.kind === 'own' ? [b.wiring.dataPin] : [])), power: next.flatMap(powerPinsOf) };
    const role: BladeRole = next.some((b) => b.role === 'main') ? (next.some((b) => b.role === 'crystal') ? 'accent' : 'crystal') : 'main';
    next.push(newBlade(`b${next.length + 1}`, role, board, taken));
  }
  return next;
}

/**
 * Change what a blade is built from, keeping whatever wiring still makes sense. Pins it needs beyond those go on FETs
 * no other blade (`taken`) and no other channel of it uses, while any are free (FST-3).
 */
export function withKind(b: ModelBlade, kind: Kind, board: BoardModel, taken: string[] = []): ModelBlade {
  const power = powerPinsOf(b);
  const fets = powerOptions(board).filter((o) => o.kind === 'fet').map((o) => o.pin);
  const firstFet = fets[0];
  if (kind === 'pixel') {
    return { ...b, type: 'pixel', leds: [], pixels: b.type === 'pixel' ? b.pixels : 1, order: b.order || 'GRB', wiring: b.wiring.kind === 'chain' || b.wiring.kind === 'own' ? b.wiring : { kind: 'own', dataPin: dataPins(board)[0], powerPins: power.length ? power : [firstFet] } };
  }
  const leds = kind === 'star' ? STAR_LEDS : kind === 'motor' ? MOTOR_LEDS : SINGLE_LEDS;
  const need = kind === 'star' ? 3 : 1;
  const pins = power.slice(0, need);
  while (pins.length < need) pins.push(fets.find((p) => !pins.includes(p) && !taken.includes(p)) ?? fets.find((p) => !pins.includes(p)) ?? firstFet);
  return { ...b, type: 'simple', leds, pixels: need, order: '', wiring: { kind: 'power', pins } };
}

/**
 * The blades after blade `id` becomes a continuation of `after`'s wire. Blades that continued `id` are pointed at the
 * strip it now joins, so no chain is left continuing a chained blade (issue #17): the editor never makes one.
 */
export function withContinuation(blades: ModelBlade[], id: string, after: string): ModelBlade[] {
  const next = blades.map((b) => (b.id === id ? { ...b, wiring: { kind: 'chain' as const, after }, order: '' } : b));
  const roots = chainRoots(next);
  return next.map((b) => {
    const root = roots.get(b.id);
    return b.wiring.kind === 'chain' && root && root !== b.wiring.after ? { ...b, wiring: { ...b.wiring, after: root } } : b;
  });
}

export interface PinRow { pin: string; label: string; users: string[]; conflict: boolean; shared?: boolean; kind?: 'fet' | 'pwm' }
export interface PinReport { data: PinRow[]; power: PinRow[]; problems: string[]; shared: string[] }

/** Who uses which pin, what conflicts, and what is merely shared. The problems are core's wiringProblems: the build's own. */
export function pinTable(blades: ModelBlade[], board: BoardModel): PinReport {
  const data: PinRow[] = dataPins(board).map((p) => ({ pin: p, label: p, users: [], conflict: false }));
  const power: PinRow[] = powerOptions(board).map((o) => ({ pin: o.pin, label: o.label, users: [], conflict: false, kind: o.kind }));
  // Each chained blade's physical strip, as the build lays it out (issue #17).
  const roots = chainRoots(blades);
  const rootOf = (b: ModelBlade): ModelBlade | null => blades.find((x) => x.id === roots.get(b.id)) ?? null;
  for (const b of blades) {
    if (b.wiring.kind === 'own') {
      data.find((r) => r.pin === (b.wiring as { dataPin: string }).dataPin)?.users.push(b.id);
      for (const p of b.wiring.powerPins) power.find((r) => r.pin === p)?.users.push(b.id);
    } else if (b.wiring.kind === 'chain') {
      const root = rootOf(b);
      if (root && root.wiring.kind === 'own' && root.type === 'pixel') data.find((r) => r.pin === (root.wiring as { dataPin: string }).dataPin)?.users.push(b.id);
    } else {
      for (const p of powerPinsOf(b)) power.find((r) => r.pin === p)?.users.push(b.id);
    }
  }
  // The problems are exactly the ones the build refuses, in the same words; their pins are marked in the table.
  const found = wiringProblems(blades, board);
  const bad = new Set(found.flatMap((f) => f.pins));
  for (const r of [...data, ...power]) if (bad.has(r.pin)) r.conflict = true;
  const problems = found.map((f) => f.message);
  const shared = sharedPowerPins(blades);
  for (const r of power) if (shared.includes(r.pin)) r.shared = true;
  return { data, power, problems, shared: shared.map((p) => pinLabel(board, p)) };
}

/**
 * The pins nothing is on, in words, such as "blade3Pin, blade4Pin, LED 4 to 6, Free 1 to 3". `others` are the pins
 * something other than a blade holds. A V3's Free pads are in both lists, so they are named once, as the board prints them.
 */
export function unusedPins(table: PinReport, others: Iterable<string> = []): string {
  const taken = new Set([...[...table.data, ...table.power].filter((r) => r.users.length > 0).map((r) => r.pin), ...others]);
  const power = new Set(table.power.map((r) => r.pin));
  const names: string[] = [];
  let run: { word: string; first: number; last: number } | null = null;
  const end = () => { if (run) names.push(`${run.word} ${run.first}${run.last === run.first ? '' : `${run.last === run.first + 1 ? ' and' : ' to'} ${run.last}`}`); run = null; };
  for (const r of [...table.data.filter((d) => !power.has(d.pin)), ...table.power]) {
    if (taken.has(r.pin)) continue;
    const [, word, n] = /^(\w+) (\d+)$/.exec(r.label) ?? [];
    if (!word) { end(); names.push(r.label); continue; }
    if (run && run.word === word && run.last + 1 === Number(n)) { run.last = Number(n); continue; }
    end();
    run = { word, first: Number(n), last: Number(n) };
  }
  end();
  return names.join(', ');
}

/**
 * What a saber has on one pad, the blades among it, and whether that is a fault. `short` is what fits beside the pad's
 * name in the margin of the drawing (87 units: "Blades 1, 2 Data 1" is about the longest).
 */
export interface PadUse { words: string; short: string; blades: string[]; bad: boolean }

/** A pad's name as printed on the board, by its pin. */
export function padLabel(board: BoardModel, pin: string): string {
  const p = BOARD_PADS[board];
  return [...p.left, ...p.top, ...p.right].find((x) => x.pin === pin)?.label ?? pinLabel(board, pin);
}

/** The pads taken by something that is neither a blade nor a button: the installer's blade-detect switch or serial module (boardDefines), and the display. */
export function settingPads(m: Pick<ButtonModel, 'board' | 'boardDefines' | 'display'>): Map<string, string> {
  const out = new Map<string, string>();
  for (const d of m.boardDefines ?? []) {
    const [name, value] = d.split(' ');
    if (name === 'BLADE_DETECT_PIN' && value) out.set(value, 'Blade detect');
    if (name === 'ENABLE_SERIAL') for (const pin of m.board === 'V3' ? ['blade8Pin', 'blade9Pin'] : ['blade5Pin', 'blade6Pin']) out.set(pin, 'Serial');
  }
  if (displayOf(m) || m.boardDefines?.includes('INCLUDE_SSD1306')) for (const pin of ['i2cDataPin', 'i2cClockPin']) out.set(pin, 'Display');
  return out;
}

/**
 * What this saber has on each pad, by pin: its blades, its buttons, and the installer's settings that take a pad (a
 * blade-detect switch, a serial module, a display). Pins nothing uses are left out. The faults are the ones the build
 * refuses, as in the pin table.
 */
export function padUses(m: ButtonModel): Map<string, PadUse> {
  const on = new Map<string, { words: string; short: string }[]>();
  const add = (pin: string, words: string, short = words) => on.set(pin, [...(on.get(pin) ?? []), { words, short }]);
  const table = pinTable(m.blades, m.board);
  // A V3's Free pads are in both lists, so each pin's blades are gathered before they are put in words.
  const blades = new Map<string, Set<string>>();
  for (const r of [...table.data, ...table.power]) for (const id of r.users) blades.set(r.pin, (blades.get(r.pin) ?? new Set()).add(id));
  for (const [pin, ids] of blades) { const n = m.blades.flatMap((b, i) => (ids.has(b.id) ? [i + 1] : [])); add(pin, n.length > 2 ? `${n.length} blades` : `Blade${n.length > 1 ? 's' : ''} ${n.join(', ')}`); }
  // On a button pad the pad's own name already says it is a button.
  buttonPins(m).forEach((pin, i) => (isButtonPad(pin) ? add(pin, BUTTON_NAMES[i]) : add(pin, `${BUTTON_NAMES[i]} button`, `${BUTTON_NAMES[i]} btn`)));
  for (const [pin, words] of settingPads(m)) add(pin, words, words === 'Blade detect' ? 'Detect' : words);
  const bad = new Set([...wiringProblems(m.blades, m.board), ...buttonPinProblems(m)].flatMap((p) => p.pins));
  return new Map([...on].map(([pin, u]) => [pin, { words: u.map((x) => x.words).join(' + '), short: u.length > 1 ? `${u.length} uses` : u[0].short, blades: [...(blades.get(pin) ?? [])], bad: bad.has(pin) }]));
}
/** One of the three pads made for buttons, rather than a data or Free pad a button was moved to. */
export const isButtonPad = (pin: string): boolean => (DEFAULT_BUTTON_PINS as readonly string[]).includes(pin);

/** `dataName` names the data pin: by its name in a config unless told otherwise (the pad dialog uses the board's print). */
export function bladeSummary(blades: ModelBlade[], b: ModelBlade, board: BoardModel, dataName = (pin: string) => pin): string {
  // A brightness limit from the installer's config (issue #16) is part of what the blade is.
  const plain = plainSummary(blades, b, board, dataName);
  return b.dim !== undefined ? `${plain} · ${b.dim}% brightness` : plain;
}

function plainSummary(blades: ModelBlade[], b: ModelBlade, board: BoardModel, dataName: (pin: string) => string): string {
  const kind = kindOf(b);
  if (kind === 'pixel') {
    if (b.wiring.kind === 'chain') {
      const r = chainRanges(blades).get(b.id);
      const after = blades.findIndex((x) => x.id === (b.wiring as { after: string }).after) + 1;
      return `${b.pixels} px · continues Blade ${after}'s wire${r ? ` · pixels ${r.first}–${r.last}` : ''}`;
    }
    const w = b.wiring as { dataPin: string; powerPins: string[] };
    return `${b.pixels} px${b.parallel > 1 ? ` × ${b.parallel} strips` : ''} · ${dataName(w.dataPin)} · ${w.powerPins.map((p) => pinLabel(board, p)).join(' + ')}`;
  }
  const pins = powerPinsOf(b).map((p) => pinLabel(board, p)).join(' + ');
  return `${KIND_LABEL[kind]} · ${pins}`;
}
