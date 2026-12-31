// Where each pad sits on the board, for the pad diagram on the Wiring page. A wrong entry here sends a soldering iron to
// the wrong pad, so both layouts were checked against two sources each: the pinouts by the board's designer
// (fredrik.hubbe.net/lightsaber/v5 and /v6) and the photos of Artekit's own V2.2 and V3.9 boards
// (artekit.eu/doc/guides). The pin names are ProffieOS v8.10's proffieboard_v2_config.h and v3_config.h.
//
// Every list is the board seen from the side with the USB connector, the connector at the bottom. The two boards are
// not alike: buttons 1 and 2 swap sides, and below 5 V almost every pad is somewhere else.

import type { BoardModel } from './generate';

export interface BoardPad {
  /** What a saber's soldered pads are kept by: the pin, or for a pad without one a name no other pad of the board has. */
  id: string;
  /** The pad's name, as the board's makers write it. */
  label: string;
  /** Which one it is, where a board has two pads of the same name. */
  where?: string;
  /** The ProffieOS pin a config names for this pad. Absent: a power, speaker or debug pad, which no config names. */
  pin?: string;
}

export interface BoardPadLayout {
  /** The left and right edges, top to bottom, corners included. */
  left: BoardPad[];
  right: BoardPad[];
  /** The top edge between the corners, left to right: two pads, a gap, two pads. */
  top: BoardPad[];
}

const pad = (label: string, pin: string): BoardPad => ({ id: pin, label, pin });
const led = (n: number) => pad(`LED ${n}`, `bladePowerPin${n}`);
const data = (n: number) => pad(`Data ${n}`, n === 1 ? 'bladePin' : `blade${n}Pin`);
const BUTTON_1 = pad('Button 1', 'powerButtonPin');
const BUTTON_2 = pad('Button 2', 'auxPin');
const BUTTON_3 = pad('Button 3', 'aux2Pin');
const SDA = pad('SDA', 'i2cDataPin');
const SCL = pad('SCL', 'i2cClockPin');
const plain = (label: string, beside?: string): BoardPad => ({ id: beside ? `${label} by ${beside}` : label, label, ...(beside ? { where: `next to ${beside}` } : {}) });
/** The pads both boards have down each edge, under the corner and its LED pad. */
const POWER_IN = [plain('BATT −', 'LED 1'), plain('GND', 'BATT +'), plain('BATT +'), plain('5V')];
const SPEAKER = [plain('BATT −', 'LED 6'), plain('Speaker +'), plain('Speaker −')];
const GND_LOW = plain('GND', '3.3V');
const TOP = [led(2), led(3), led(4), led(5)];

export const BOARD_PADS: Record<BoardModel, BoardPadLayout> = {
  V2: {
    left: [BUTTON_1, led(1), ...POWER_IN, SDA, plain('RESET'), GND_LOW, plain('3.3V'), data(1), pad('TX', 'blade6Pin'), data(4)],
    right: [BUTTON_2, led(6), ...SPEAKER, BUTTON_3, data(3), pad('RX', 'blade5Pin'), plain('SWDCLK'), plain('SWDIO'), SCL, data(2), plain('SD Power')],
    top: TOP,
  },
  V3: {
    left: [BUTTON_2, led(1), ...POWER_IN, pad('TX', 'blade9Pin'), pad('RX', 'blade8Pin'), data(4), data(1), pad('Free 3', 'blade7Pin'), pad('Free 2', 'blade6Pin'), BUTTON_3],
    right: [BUTTON_1, led(6), ...SPEAKER, SDA, SCL, data(2), pad('Free 1', 'blade5Pin'), data(3), GND_LOW, plain('3.3V'), plain('SD Power')],
    top: TOP,
  },
};

/** Every pad of a board: down the left edge, along the top, down the right. */
export const boardPads = (board: BoardModel): BoardPad[] => { const p = BOARD_PADS[board]; return [...p.left, ...p.top, ...p.right]; };
