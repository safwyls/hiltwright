// The pads with solder on them, for an owner who can see the board. Two things come from them. `padGaps` compares them
// with the wiring entered here, which is certain: a pad with solder that nothing uses, or a pad in use with no solder.
// `guessWiring` works out a wiring that fits them, which is not: strips can be chained on one data wire, and an LED pad
// can run several things. What it had to assume is therefore handed back as questions, each with its assumption as the
// answer until the owner gives another. Pads that could as well be an input are never guessed: an output driven into a
// button is the one mistake here that could hurt the board.
// No React here, so it is tested directly (apps/desktop/test/padGuess.test.ts).

import { DEFAULT_BUTTON_PINS, bladePowerPins, boardPads, buttonPins, chainRoots, wiringProblems, type BladeRole, type BoardPad, type ButtonModel, type ModelBlade, type SaberConfigModel } from '@hiltwright/core';
import { ROLE_META, isButtonPad, newBlade, padLabel, padUses, settingPads, withKind, type PadUse } from './hardwareModel';

const DATA = ['bladePin', 'blade2Pin', 'blade3Pin', 'blade4Pin'];
const fet = (n: number) => `bladePowerPin${n}`;
const FETS = [1, 2, 3, 4, 5, 6].map(fet);
/** The LED pads that power a main blade, in the pairs installers bridge with one wire. The first pair is ProffieOS's own default. */
const PAIRS = [[fet(2), fet(3)], [fet(4), fet(5)]];
/** The LED pads out on the corners, which are usually an accent's. */
const CORNERS = [fet(1), fet(6)];
export const list = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** The pads marked for this board. Marks made for the other model say nothing about this one. */
export function solderedOn(m: Pick<SaberConfigModel, 'board' | 'solderedPads'>): ReadonlySet<string> {
  return new Set(m.solderedPads?.board === m.board ? m.solderedPads.pads : []);
}

/** Pads by their names, in the order they stand on the board, with which one it is where a name is there twice. */
export const padNames = (board: SaberConfigModel['board'], ids: ReadonlySet<string>): string[] => boardPads(board).filter((p) => ids.has(p.id)).map((p) => [p.label, p.where].filter(Boolean).join(' '));

export interface PadGaps {
  /** Pads with solder that nothing in the wiring uses. */
  unused: BoardPad[];
  /** Pads the wiring uses that have no solder marked, and what is on each. */
  bare: { pad: BoardPad; use: PadUse }[];
}

/** Where the soldered pads and the wiring disagree. Power, speaker and debug pads are in no config, so they never do. Null: no pads marked. */
export function padGaps(m: ButtonModel, soldered: ReadonlySet<string>): PadGaps | null {
  if (!soldered.size) return null;
  const uses = padUses(m);
  const pads = boardPads(m.board).filter((p) => p.pin);
  return {
    unused: pads.filter((p) => soldered.has(p.id) && !uses.has(p.pin!)),
    bare: pads.flatMap((pad) => { const use = uses.get(pad.pin!); return use && !soldered.has(pad.id) ? [{ pad, use }] : []; }),
  };
}

/** The gaps in words, one line each, pads that usually do the same thing together. `within` is what the marks were compared with. */
export function gapWords(g: PadGaps, within: 'wiring' | 'guess' = 'wiring'): string[] {
  const out: string[] = [];
  const usually = (test: (p: BoardPad) => boolean, one: string, many: string) => {
    const on = g.unused.filter(test).map((p) => p.label).sort();
    if (on.length) out.push(`${list(on)} ${on.length > 1 ? 'have' : 'has'} solder, but nothing in the ${within} uses ${on.length > 1 ? `them. ${many}` : `it. ${one}`}`);
  };
  usually((p) => DATA.includes(p.id), 'A data pad is usually another pixel strip.', 'Data pads are usually a pixel strip each.');
  usually((p) => PAIRS.flat().includes(p.id), 'That is usually more power for the main blade.', 'Those are usually more power for the main blade.');
  usually((p) => CORNERS.includes(p.id), 'That is usually an accent.', 'Those are usually accents.');
  usually((p) => isButtonPad(p.id), 'That is usually another button.', 'Those are usually buttons.');
  usually((p) => p.label.startsWith('Free'), 'A Free pad can be a button, a small LED or another pixel strip.', 'Free pads can be buttons, small LEDs or more pixel strips.');
  usually((p) => /^[RT]X$/.test(p.label), 'That is usually a Bluetooth or serial module, and its setting comes from the installer’s config file.', 'Those usually go to a Bluetooth or serial module, and its setting comes from the installer’s config file.');
  usually((p) => p.id.startsWith('i2c'), 'That is usually a small display, and its setting comes from the installer’s config file.', 'Those usually go to a small display, and its setting comes from the installer’s config file.');
  const byUse = new Map<string, string[]>();
  for (const b of g.bare) byUse.set(b.use.words, [...(byUse.get(b.use.words) ?? []), b.pad.label]);
  for (const [words, on] of byUse) out.push(`${list(on)} ${on.length > 1 ? 'are' : 'is'} in the ${within} (${words}), but no solder is marked there.`);
  return out;
}

/** The same gaps in short, for beside a guess that settles them: which pads the wiring entered here leaves out, and which it uses with no solder. */
export function gapShort(g: PadGaps): string[] {
  const names = (pads: BoardPad[]) => list(pads.map((p) => p.label).sort());
  return [
    ...(g.unused.length ? [`Not in the wiring entered here: ${names(g.unused)}.`] : []),
    ...(g.bare.length ? [`In the wiring entered here, with no solder marked: ${names(g.bare.map((b) => b.pad))}.`] : []),
  ];
}

/** Something the pads cannot tell, with what was assumed until the owner says otherwise. */
export interface PadQuestion { id: string; ask: string; options: { value: string; label: string }[]; value: string }

export interface PadGuess {
  /** The blades the pads suggest, or null when they do not say enough for any. */
  blades: ModelBlade[] | null;
  buttons: 1 | 2 | 3;
  buttonPins: SaberConfigModel['buttonPins'];
  /** The guess is the wiring the saber already has here. */
  same: boolean;
  questions: PadQuestion[];
  /** What else was assumed. */
  notes: string[];
}

const NEW_ROLES: BladeRole[] = ['crystal', 'accent', 'side'];
const CHAINS: { value: string; label: string; adds: BladeRole[] }[] = [
  { value: 'none', label: 'Nothing else', adds: [] },
  { value: 'crystal', label: 'Crystal chamber', adds: ['crystal'] },
  { value: 'accent', label: 'Accent', adds: ['accent'] },
  { value: 'both', label: 'Crystal chamber and accent', adds: ['crystal', 'accent'] },
];

/** The blades with each chained one right after its strip, when their order would otherwise join it to another strip. */
function inChainOrder(blades: ModelBlade[], board: ButtonModel['board']): ModelBlade[] {
  if (!wiringProblems(blades, board).length) return blades;
  const roots = chainRoots(blades);
  return blades.filter((b) => !roots.has(b.id)).flatMap((b) => [b, ...blades.filter((x) => roots.get(x.id) === b.id)]);
}

/**
 * The wiring that fits the pads in `soldered`, starting from the wiring the saber has here: a blade or button whose pads
 * all have solder stays as it is and in its place, since presets keep their styles by blade number. What has lost its
 * pads goes, and pads nothing explains become new blades at the end. `answers` are the owner's, by question id.
 */
export function guessWiring(soldered: ReadonlySet<string>, m: ButtonModel, answers: Readonly<Record<string, string>> = {}): PadGuess {
  const { board } = m;
  const wired = new Set(boardPads(board).flatMap((p) => (p.pin && soldered.has(p.id) ? [p.pin] : [])));
  const notes: string[] = [];
  const questions: PadQuestion[] = [];
  const label = (pin: string) => padLabel(board, pin);
  /** Ask, and go on with the owner's answer or, until there is one, with `assume`. */
  const ask = (id: string, words: string, options: PadQuestion['options'], assume: string): string => {
    const value = options.some((o) => o.value === answers[id]) ? answers[id] : assume;
    questions.push({ id, ask: words, options, value });
    return value;
  };

  // Buttons: the ones here whose pad has solder, then the other soldered button pads.
  const kept = buttonPins(m).filter((p) => wired.has(p));
  const pressed = [...new Set([...kept, ...DEFAULT_BUTTON_PINS.filter((p) => wired.has(p))])].slice(0, 3);
  const pins = pressed.length ? pressed : buttonPins(m);
  if (!pressed.length) notes.push('No button pad is marked, so the buttons stay as they were.');
  const padded = [...pins, ...DEFAULT_BUTTON_PINS.filter((p) => !pins.includes(p))].slice(0, 3);
  const buttons = pins.length as 1 | 2 | 3;
  const nextPins = padded.every((p, i) => p === DEFAULT_BUTTON_PINS[i]) ? undefined : padded;
  const nothing = (): PadGuess => ({ blades: null, buttons, buttonPins: nextPins, same: false, questions: [], notes });

  // Pads a button off its own pad or the installer's settings already explain are not blades.
  const settings = settingPads(m);
  const taken = new Set([...pins.filter((p) => !isButtonPad(p)), ...settings.keys()]);
  const free = (p: string) => wired.has(p) && !taken.has(p);

  const dataPin = (b: ModelBlade) => (b.wiring.kind === 'own' ? b.wiring.dataPin : null);
  // A main blade whose data pad has no solder moves to a data pad no blade here uses, keeping its place and its pixels.
  const lost = m.blades.find((b) => b.role === 'main' && b.wiring.kind === 'own' && !free(b.wiring.dataPin));
  const moveTo = lost && DATA.find((p) => free(p) && !m.blades.some((b) => dataPin(b) === p));
  const from = moveTo ? m.blades.map((b) => (b.id === lost.id && b.wiring.kind === 'own' ? { ...b, wiring: { ...b.wiring, dataPin: moveTo } } : b)) : m.blades;
  const roots = chainRoots(from);
  const stays = (b: ModelBlade): boolean => {
    if (b.wiring.kind === 'power') { const p = bladePowerPins(b); return p.length > 0 && p.every(free); }
    const root = b.wiring.kind === 'chain' ? from.find((x) => x.id === roots.get(b.id)) : b;
    const pin = root ? dataPin(root) : null;
    return pin !== null && free(pin);
  };
  let blades = from.filter(stays);
  const room = () => blades.length < 8;
  const id = () => { let n = 1; while (blades.some((b) => b.id === `b${n}`) || m.blades.some((b) => b.id === `b${n}`)) n++; return `b${n}`; };
  const put = (b: ModelBlade) => { blades = blades.map((x) => (x.id === b.id ? b : x)); };
  const known = new Set(blades.map(dataPin));
  const fresh: string[] = [];
  for (const pin of DATA.filter((p) => free(p) && !known.has(p))) {
    const b = withKind(newBlade(id(), blades.some((x) => x.role === 'main') ? 'accent' : 'main', board, { data: [], power: [] }), 'pixel', board);
    blades.push({ ...b, wiring: { kind: 'own', dataPin: pin, powerPins: [] } });
    fresh.push(b.id);
  }

  // Power. A strip whose own LED pads all have solder keeps them. The main blade gets a bridged pair, whole; another
  // strip gets a corner pad, then a pair the main blade left. With none left a strip shares the main blade's: if the
  // pads are in fact separate, both simply switch on together.
  const strips = () => blades.filter((b) => b.wiring.kind === 'own');
  const powered = (b: ModelBlade) => bladePowerPins(b).length > 0 && bladePowerPins(b).every((p) => wired.has(p));
  const held = new Set(blades.filter((b) => b.wiring.kind === 'power' || (b.wiring.kind === 'own' && powered(b))).flatMap(bladePowerPins));
  let pool = FETS.filter((p) => wired.has(p) && !held.has(p));
  const need = strips().filter((b) => !powered(b)).sort((a, b) => Number(b.role === 'main') - Number(a.role === 'main'));
  if (need.length && !pool.length && !strips().some(powered)) {
    notes.push(`${list(strips().map((b) => label(dataPin(b)!)))} ${strips().length > 1 ? 'are' : 'is'} marked, but no LED pad is free to power ${strips().length > 1 ? 'them' : 'it'}. A pixel blade’s negative wire goes to an LED pad, so look for one more.`);
    return nothing();
  }
  for (const b of need) {
    const groups = [...PAIRS, ...CORNERS.map((p) => [p])].map((g) => g.filter((p) => pool.includes(p))).filter((g) => g.length);
    const own = b.role === 'main' ? groups : [...groups.filter((g) => CORNERS.includes(g[0])), ...groups.filter((g) => !CORNERS.includes(g[0]))];
    const giver = own.length ? null : strips().find((x) => powered(x))!;
    if (giver) notes.push(`No LED pad is left for the strip on ${label(dataPin(b)!)}, so that strip shares the power of the one on ${label(dataPin(giver)!)}.`);
    const powerPins = giver ? bladePowerPins(giver) : own[0];
    pool = pool.filter((p) => !powerPins.includes(p));
    put({ ...b, wiring: { kind: 'own', dataPin: dataPin(b)!, powerPins } });
  }

  // What each new strip lights. A corner LED pad is usually an accent's.
  for (const b of strips().filter((x) => fresh.includes(x.id) && x.role !== 'main')) {
    const corner = bladePowerPins(b).every((p) => CORNERS.includes(p));
    const assume = corner || blades.some((x) => x.role === 'crystal') ? 'accent' : 'crystal';
    const role = ask(`role:${dataPin(b)}`, `The strip on ${label(dataPin(b)!)} is`, NEW_ROLES.map((r) => ({ value: r, label: ROLE_META[r].label })), assume) as BladeRole;
    put({ ...b, role, pixels: newBlade('x', role, board, { data: [], power: [] }).pixels });
  }

  // LED pads with no data pad: a hilt with LEDs instead of a pixel blade.
  const simple = (role: BladeRole, on: string[]) => {
    const b = withKind(newBlade(id(), role, board, { data: [], power: [] }), role === 'motor' ? 'motor' : on.length > 1 ? 'star' : 'single', board);
    blades.push({ ...b, wiring: { kind: 'power', pins: on } });
  };
  if (!blades.some((b) => b.role === 'main')) {
    const first = strips()[0] ?? blades[0];
    if (first) put({ ...first, role: 'main' });
    else if (pool.length) {
      const on = pool.length >= 3 ? pool.slice(0, 3) : pool.slice(0, 1);
      pool = pool.filter((p) => !on.includes(p));
      simple('main', on);
      notes.push(on.length > 1
        ? `No data pad is marked, so ${list(on.map(label))} are taken as a tri-colour LED: red, green and blue, in that order. The colours may be on other pads.`
        : `No data pad is marked, so ${label(on[0])} is taken as a single-colour LED.`);
    }
  }

  // The strip the main blade is on: what else is chained there, and LED pads left over that may power it.
  const mainStrip = (): ModelBlade | undefined => { const b = blades.find((x) => x.role === 'main'); const r = b && (b.wiring.kind === 'chain' ? blades.find((x) => x.id === chainRoots(blades).get(b.id)) : b); return r?.wiring.kind === 'own' ? r : undefined; };
  const chain = (role: BladeRole, after: ModelBlade) => { if (room()) blades.push({ ...withKind(newBlade(id(), role, board, { data: [], power: [] }), 'pixel', board), order: '', wiring: { kind: 'chain', after: after.id } }); };
  for (const group of [...CORNERS.map((p) => [p]), ...PAIRS].map((g) => g.filter((p) => pool.includes(p))).filter((g) => g.length && blades.length)) {
    const strip = mainStrip();
    const wire = strip && label(dataPin(strip)!);
    const answer = ask(`led:${group[0]}`, `${group.map(label).join(' + ')} ${group.length > 1 ? 'run' : 'runs'}`, [
      ...(strip && room() ? [{ value: 'pixel', label: `A pixel accent, chained on ${wire}` }] : []),
      ...(strip ? [{ value: 'power', label: 'More power for the main blade' }] : []),
      ...(blades.length + group.length <= 8 ? [{ value: 'led', label: group.length > 1 ? 'Two-wire LEDs, one each' : 'A two-wire LED' }] : []),
      ...(group.length === 1 && room() ? [{ value: 'motor', label: 'A motor' }] : []),
      { value: 'skip', label: 'Nothing, or not sure' },
    ], !strip ? (room() ? 'led' : 'skip') : CORNERS.includes(group[0]) && room() ? 'pixel' : 'power');
    // A chained accent's own LED pad has to be on whenever its strip is, so it joins the strip's power.
    if (strip && (answer === 'pixel' || answer === 'power')) put({ ...strip, wiring: { kind: 'own', dataPin: dataPin(strip)!, powerPins: [...bladePowerPins(strip), ...group].sort() } });
    if (strip && answer === 'pixel') chain('accent', strip);
    if (answer === 'led') for (const p of group) simple('accent', [p]);
    if (answer === 'motor') simple('motor', group);
  }
  for (const b of strips()) {
    const wire = label(dataPin(b)!);
    const here = blades.filter((x) => chainRoots(blades).get(x.id) === b.id).length;
    const options = CHAINS.filter((c) => blades.length + c.adds.length <= 8 && !(c.adds.includes('crystal') && blades.some((x) => x.role === 'crystal')));
    if (options.length < 2) continue;
    const answer = ask(`chain:${dataPin(b)}`, `${here ? 'Also chained' : 'Chained'} on the ${wire} wire`, options.map(({ value, label: l }) => ({ value, label: l })), 'none');
    for (const role of CHAINS.find((c) => c.value === answer)!.adds) chain(role, b);
  }

  if (!blades.length) return nothing();
  blades = inChainOrder(blades, board);
  const same = JSON.stringify([blades, pins]) === JSON.stringify([m.blades, buttonPins(m)]);
  if (!same && blades.some((b) => b.wiring.kind === 'chain' && !m.blades.some((x) => x.id === b.id))) notes.push('A chained strip is taken to come after the first one on its wire. If the wire reaches the smaller strip first, change the order on the blades.');
  if (!same && blades.some((b) => b.type === 'pixel')) notes.push('Pads do not show how many pixels a strip has or its colour order. Set those on each blade.');
  return { blades, buttons, buttonPins: nextPins, same, questions, notes };
}
