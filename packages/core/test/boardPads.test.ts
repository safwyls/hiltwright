import { describe, expect, it } from 'vitest';
import { BOARD_PADS, BOARD_PINS, BUTTON_PIN_OPTIONS, boardPads, generateConfig, modelFormProblems, wiringConfirmed, withWiringConfirmation, type BoardModel, type SaberConfigModel } from '../src';

const all = boardPads;
const at = (b: BoardModel, pin: string) => all(b).find((p) => p.pin === pin)?.label;

describe('board pads', () => {
  it.each(['V2', 'V3'] as const)('draws every pin a %s saber can use, once each', (board) => {
    const pins = all(board).flatMap((p) => (p.pin ? [p.pin] : []));
    expect(new Set(pins).size).toBe(pins.length);
    const usable = new Set([...BOARD_PINS[board].data, ...BOARD_PINS[board].power.map((o) => o.pin), ...BUTTON_PIN_OPTIONS[board].map((o) => o.pin)]);
    expect([...usable].filter((p) => !pins.includes(p))).toEqual([]);
    // And no pin the board does not have: only the motion sensor's two lines are drawn beyond those.
    expect(pins.filter((p) => !usable.has(p)).sort()).toEqual(['i2cClockPin', 'i2cDataPin']);
  });

  it.each(['V2', 'V3'] as const)('has the 30 edge pads of a %s: 13 a side and four along the top', (board) => {
    expect([BOARD_PADS[board].left.length, BOARD_PADS[board].top.length, BOARD_PADS[board].right.length]).toEqual([13, 4, 13]);
  });

  it.each(['V2', 'V3'] as const)('calls each pad on a %s what the pin lists call it', (board) => {
    for (const o of BOARD_PINS[board].power) expect(at(board, o.pin)).toBe(o.label);
    for (const o of BUTTON_PIN_OPTIONS[board]) if (o.kind === 'data') expect(at(board, o.pin)).toBe(o.label);
    expect([at(board, 'powerButtonPin'), at(board, 'auxPin'), at(board, 'aux2Pin')]).toEqual(['Button 1', 'Button 2', 'Button 3']);
  });

  it.each(['V2', 'V3'] as const)('tells the pads of a %s apart, also two with the same name', (board) => {
    expect(new Set(all(board).map((p) => p.id)).size).toBe(30);
    expect(new Set(all(board).map((p) => `${p.label} ${p.where ?? ''}`)).size).toBe(30);
    for (const p of all(board)) if (p.pin) expect(p.id).toBe(p.pin);
    // Each "next to" names a pad that is next to it.
    for (const edge of [BOARD_PADS[board].left, BOARD_PADS[board].right]) edge.forEach((p, i) => { if (p.where) expect([edge[i - 1]?.label, edge[i + 1]?.label].map((l) => `next to ${l}`)).toContain(p.where); });
  });

  // The orders themselves, as the designer's pinouts have them. The two boards must never share a drawing.
  it('keeps the V2.2 and V3 layouts apart', () => {
    const names = (pads: { label: string }[]) => pads.map((p) => p.label).join(' | ');
    expect(names(BOARD_PADS.V2.left)).toBe('Button 1 | LED 1 | BATT − | GND | BATT + | 5V | SDA | RESET | GND | 3.3V | Data 1 | TX | Data 4');
    expect(names(BOARD_PADS.V2.right)).toBe('Button 2 | LED 6 | BATT − | Speaker + | Speaker − | Button 3 | Data 3 | RX | SWDCLK | SWDIO | SCL | Data 2 | SD Power');
    expect(names(BOARD_PADS.V3.left)).toBe('Button 2 | LED 1 | BATT − | GND | BATT + | 5V | TX | RX | Data 4 | Data 1 | Free 3 | Free 2 | Button 3');
    expect(names(BOARD_PADS.V3.right)).toBe('Button 1 | LED 6 | BATT − | Speaker + | Speaker − | SDA | SCL | Data 2 | Free 1 | Data 3 | GND | 3.3V | SD Power');
    expect(names(BOARD_PADS.V3.top)).toBe('LED 2 | LED 3 | LED 4 | LED 5');
  });
});

describe('the soldered pads kept with a saber', () => {
  const base: SaberConfigModel = {
    name: 'hiltwright_pads', board: 'V3', boardFrom: 'owner', buttons: 1, prop: 'fett263', presets: [{ font: 'A', track: '', name: 'One' }],
    blades: [{ id: 'b1', role: 'main', type: 'pixel', pixels: 132, order: 'GRB', extra: [], leds: [], parallel: 1, wiring: { kind: 'own', dataPin: 'bladePin', powerPins: ['bladePowerPin2', 'bladePowerPin3'] } }],
  };
  const with_ = (solderedPads: unknown) => ({ ...base, solderedPads }) as SaberConfigModel;

  it('may be any pad of the board they are for, each once', () => {
    expect(modelFormProblems(with_({ board: 'V3', pads: boardPads('V3').map((p) => p.id), guessed: true }))).toEqual([]);
    // For the other board's model they are kept, so changing the board back brings them back.
    expect(modelFormProblems(with_({ board: 'V2', pads: ['RESET'] }))).toEqual([]);
    for (const bad of [null, [], { board: 'V3', pads: ['RESET'] }, { board: 'V4', pads: [] }, { board: 'V3', pads: ['bladePin', 'bladePin'] }, { board: 'V3', pads: 'bladePin' }, { board: 'V3', pads: [], guessed: 'yes' }]) {
      expect(modelFormProblems(with_(bad))).toEqual(['The soldered pads are not in the expected form.']);
    }
  });

  it('change neither the build nor a wiring confirmation', () => {
    const marked = with_({ board: 'V3', pads: ['bladePin', 'blade2Pin'] });
    expect(generateConfig(marked).hash).toBe(generateConfig(base).hash);
    expect(wiringConfirmed({ ...withWiringConfirmation(base, true), solderedPads: marked.solderedPads })).toBe(true);
  });
});
