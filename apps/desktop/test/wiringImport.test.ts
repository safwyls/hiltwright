import { describe, expect, it } from 'vitest';
import { wiringFromConfig, type ModelBlade } from '@hiltwright/core';
import { bladeWords, boardDefinesDiffer, buttonPinUsers, buttonWords, importedBlades, importedBoardDefines, importedButtonKinds, importedButtonPins, referenceFrom, withButtonKind, withButtonPin } from '../src/renderer/src/wiringImport';

const CONFIG = `#ifdef CONFIG_TOP
#include "proffieboard_v2_config.h"
#define NUM_BLADES 2
#define NUM_BUTTONS 2
#endif
#ifdef CONFIG_PRESETS
Preset presets[] = { { "A;common", "", StylePtr<Red>(), StylePtr<Blue>(), "a" } };
BladeConfig blades[] = {
  { 0, WS281XBladePtr<132, bladePin, Color8::GRB, PowerPINS<bladePowerPin2, bladePowerPin3>>(),
       SimpleBladePtr<CreeXPE2RedTemplate<1000>, NoLED, NoLED, NoLED, bladePowerPin5, -1, -1, -1>(),
       CONFIGARRAY(presets) },
};
#endif
`;

const blade = (role: ModelBlade['role']): ModelBlade => ({ id: role, role, type: 'pixel', pixels: 1, order: 'GRB', extra: [], leds: [], parallel: 1, wiring: { kind: 'own', dataPin: 'blade2Pin', powerPins: ['bladePowerPin4'] } });

describe('importing wiring from a config', () => {
  const w = wiringFromConfig(CONFIG)!;

  it('takes the pins from the config, and keeps the roles set here when the blade count is the same', () => {
    const same = importedBlades(w, [blade('main'), blade('crystal')]);
    expect(same.map((b) => b.role)).toEqual(['main', 'crystal']);
    expect(same[0].wiring).toEqual({ kind: 'own', dataPin: 'bladePin', powerPins: ['bladePowerPin2', 'bladePowerPin3'] });
    expect(same[1].wiring).toEqual({ kind: 'power', pins: ['bladePowerPin5'] });
    expect(importedBlades(w, [blade('main')]).map((b) => b.role)).toEqual(['main', 'accent']);
  });

  it('remembers what the config said, and puts each blade in words', () => {
    expect(referenceFrom('SF_nihilus.h', 'card', w)).toMatchObject({ file: 'SF_nihilus.h', from: 'card', board: 'V2', buttons: 2, unreadable: [] });
    expect(bladeWords(w.blades[0])).toBe('132-pixel strip on bladePin, power bladePowerPin2 + bladePowerPin3 (GRB)');
    expect(bladeWords(w.blades[1])).toBe('LED on bladePowerPin5');
  });

  it("#14 takes the config's board settings, remembers all its defines, and a config without settings leaves none", () => {
    const set = wiringFromConfig(CONFIG.replace('#define NUM_BUTTONS 2\n', '#define NUM_BUTTONS 2\n#define ORIENTATION ORIENTATION_USB_TOWARDS_BLADE\n#define FETT263_TWIST_ON\n'))!;
    expect(importedBoardDefines(set)).toEqual({ boardDefines: ['ORIENTATION ORIENTATION_USB_TOWARDS_BLADE'] });
    expect(referenceFrom('a.h', 'file', set).defines).toEqual(['ORIENTATION ORIENTATION_USB_TOWARDS_BLADE', 'FETT263_TWIST_ON']);
    expect(boardDefinesDiffer({}, set)).toBe(true);
    expect(boardDefinesDiffer({ boardDefines: ['ORIENTATION ORIENTATION_USB_TOWARDS_BLADE'] }, set)).toBe(false);
    expect(importedBoardDefines(w)).toEqual({ boardDefines: undefined });
    expect(boardDefinesDiffer({}, w)).toBe(false);
  });

  it('#16 puts a brightness limit in words', () => {
    expect(bladeWords({ ...w.blades[0], dim: 20 })).toBe('132-pixel strip on bladePin, power bladePowerPin2 + bladePowerPin3 (GRB), limited to 20% brightness');
  });
});

describe('button pins', () => {
  const BUTTONS = `${CONFIG}#ifdef CONFIG_BUTTONS
Button PowerButton(BUTTON_POWER, powerButtonPin, "pow");
Button AuxButton(BUTTON_AUX, blade4Pin, "aux");
Button Aux2Button(BUTTON_AUX2, 17, "aux2");
#endif
`;
  const cfg = wiringFromConfig(BUTTONS)!;
  const w = wiringFromConfig(CONFIG)!;

  it("takes the config's button pins a button can use on the board, keeps the rest, and remembers what it said", () => {
    // 17 is a pin number, not a name: that button stays on the pin it has here.
    expect(importedButtonPins(cfg, 'V2', undefined)).toEqual({ buttonPins: ['powerButtonPin', 'blade4Pin', 'aux2Pin'] });
    expect(importedButtonPins(cfg, 'V2', ['', '', 'blade3Pin'])).toEqual({ buttonPins: ['powerButtonPin', 'blade4Pin', 'blade3Pin'] });
    expect(referenceFrom('a.h', 'file', cfg).buttonPins).toEqual(['powerButtonPin', 'blade4Pin', '17']);
    expect(buttonWords(cfg)).toBe('power on powerButtonPin, aux on blade4Pin, aux 2 on 17');
    // Its own pads, or no CONFIG_BUTTONS at all: the field stays out, or nothing changes.
    expect(importedButtonPins(wiringFromConfig(BUTTONS.replace('blade4Pin', 'auxPin'))!, 'V2', ['blade2Pin'])).toEqual({ buttonPins: undefined });
    expect(importedButtonPins(w, 'V2', ['blade4Pin'])).toEqual({});
    expect(referenceFrom('a.h', 'file', w)).not.toHaveProperty('buttonPins');
  });

  it("takes the config's switch kinds Hiltwright knows, keeps the switch here for one it does not, and says them in words", () => {
    const kinds = wiringFromConfig(BUTTONS.replace('Button PowerButton', 'LatchingButton PowerButton').replace('Button AuxButton(BUTTON_AUX, blade4Pin,', 'TouchButton AuxButton(BUTTON_AUX, blade4Pin, 1500,').replace('Button Aux2Button', 'MyButton Aux2Button'))!;
    expect(importedButtonKinds(kinds, undefined)).toEqual({ buttonKinds: [{ kind: 'latching' }, { kind: 'touch', threshold: 1500 }, null] });
    expect(importedButtonKinds(kinds, [null, null, { kind: 'pulldown' }])).toEqual({ buttonKinds: [{ kind: 'latching' }, { kind: 'touch', threshold: 1500 }, { kind: 'pulldown' }] });
    expect(buttonWords(kinds)).toBe('power on powerButtonPin (latching), aux on blade4Pin (touch, threshold 1500), aux 2 on 17 (MyButton)');
    expect(referenceFrom('a.h', 'file', kinds).buttonKinds?.[0]).toEqual({ className: 'LatchingButton', kind: 'latching' });
    // All momentary: the field stays out. No CONFIG_BUTTONS: nothing changes.
    expect(importedButtonKinds(cfg, [{ kind: 'latching' }])).toEqual({ buttonKinds: undefined });
    expect(importedButtonKinds(w, [{ kind: 'latching' }])).toEqual({});
  });

  it('changes one switch and keeps the others; every switch momentary leaves the field out', () => {
    expect(withButtonKind(undefined, 0, { kind: 'latching' })).toEqual([{ kind: 'latching' }, null, null]);
    expect(withButtonKind([{ kind: 'latching' }, { kind: 'touch', threshold: 1700 }], 1, { kind: 'touch', threshold: 1800 })).toEqual([{ kind: 'latching' }, { kind: 'touch', threshold: 1800 }, null]);
    expect(withButtonKind([{ kind: 'latching' }], 0, { kind: 'momentary' })).toBeUndefined();
  });

  it('moves one button and keeps the others; every button back on its pad leaves the field out', () => {
    expect(withButtonPin(undefined, 1, 'blade4Pin')).toEqual(['powerButtonPin', 'blade4Pin', 'aux2Pin']);
    expect(withButtonPin(['powerButtonPin', 'blade4Pin', 'aux2Pin'], 1, 'auxPin')).toBeUndefined();
  });

  it('names the blade holding each pin a button could go on', () => {
    const users = buttonPinUsers(importedBlades(w, []));
    expect(users.get('bladePin')).toBe('Blade 1');
    expect(users.get('bladePowerPin5')).toBe('Blade 2');
    expect(users.has('blade4Pin')).toBe(false);
  });
});
