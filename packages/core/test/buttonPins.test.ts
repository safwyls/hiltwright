import { describe, expect, it } from 'vitest';
import { BUTTON_PIN_OPTIONS, buttonPinProblems, buttonPins, buttonWarnings, compareWiring, differenceText, emitConfig, generateConfig, modelFormProblems, parseConfig, readGeneratedHeader, validateModel, wiringFromConfig, type ModelBlade, type SaberConfigModel } from '../src';

const strip = (id: string, dataPin: string, powerPins: string[]): ModelBlade => ({ id, role: id === 'main' ? 'main' : 'crystal', type: 'pixel', pixels: id === 'main' ? 132 : 2, order: 'GRB', extra: [], leds: [], parallel: 1, wiring: { kind: 'own', dataPin, powerPins } });

const base: SaberConfigModel = {
  name: 'hiltwright_buttons', board: 'V3', boardFrom: 'owner', buttons: 2, prop: 'fett263',
  blades: [strip('main', 'bladePin', ['bladePowerPin2', 'bladePowerPin3']), strip('crystal', 'blade2Pin', ['bladePowerPin1'])],
  presets: [{ font: 'A;common', track: '', name: 'A' }],
};

/** The CONFIG_BUTTONS lines of a generated config. */
const buttonLines = (m: SaberConfigModel) => {
  const doc = parseConfig(generateConfig(m).text);
  return (doc.buttons?.lines ?? []).flatMap((l) => (l.kind === 'button' ? [[l.type, l.pin]] : []));
};

describe('button pins', () => {
  it('default to the board’s button pads, and a saber that never chose pins builds exactly as before', () => {
    expect(buttonPins(base)).toEqual(['powerButtonPin', 'auxPin']);
    expect(buttonLines(base)).toEqual([['BUTTON_POWER', 'powerButtonPin'], ['BUTTON_AUX', 'auxPin']]);
    // Choosing the pads by name is the same build, hash and header as choosing nothing.
    const named = generateConfig({ ...base, buttonPins: ['powerButtonPin', 'auxPin', 'aux2Pin'] });
    expect(named.hash).toBe(generateConfig(base).hash);
    expect(readGeneratedHeader(named.text)).not.toHaveProperty('buttonPins');
  });

  it('builds each button on the pin chosen for it; empty entries and entries past the count are its own pad / ignored', () => {
    const m: SaberConfigModel = { ...base, buttons: 3, buttonPins: ['', 'blade4Pin', 'blade5Pin'] };
    expect(buttonLines(m)).toEqual([['BUTTON_POWER', 'powerButtonPin'], ['BUTTON_AUX', 'blade4Pin'], ['BUTTON_AUX2', 'blade5Pin']]);
    expect(readGeneratedHeader(generateConfig(m).text)).toMatchObject({ buttonPins: ['powerButtonPin', 'blade4Pin', 'blade5Pin'] });
    expect(buttonLines({ ...m, buttons: 1 })).toEqual([['BUTTON_POWER', 'powerButtonPin']]);
    expect(validateModel(m)).toEqual([]);
  });

  it('refuses a pin a blade uses, two buttons on one pin, and a pin this board does not have', () => {
    const onData = validateModel({ ...base, buttonPins: ['powerButtonPin', 'blade2Pin'] });
    expect(onData).toEqual(['The aux button is on Data 2 (blade2Pin), which Blade 2 uses as its data pin.']);
    const twice = validateModel({ ...base, buttonPins: ['blade4Pin', 'blade4Pin'] });
    expect(twice).toEqual(['The power button and the aux button are both on Data 4 (blade4Pin). Each button needs a pin of its own.']);
    // Free 1 on a V3 can be a low-current power pin: a blade lighting an LED from it holds it.
    const pwm: SaberConfigModel = { ...base, blades: [...base.blades, { id: 'acc', role: 'accent', type: 'simple', pixels: 1, order: '', extra: [], leds: ['CreeXPE2WhiteTemplate<550>', 'NoLED', 'NoLED', 'NoLED'], parallel: 1, wiring: { kind: 'power', pins: ['blade5Pin', '-1', '-1', '-1'] } }], buttonPins: ['powerButtonPin', 'blade5Pin'] };
    expect(validateModel(pwm)).toEqual(['The aux button is on Free 1 (blade5Pin), which Blade 3 uses as a power pin.']);
    // Free 3 is a V3 pad: on a V2 the build refuses it rather than name a pin ProffieOS does not define there.
    expect(validateModel({ ...base, board: 'V2', buttonPins: ['powerButtonPin', 'blade7Pin'] })).toEqual(['The aux button is on blade7Pin, which the Proffieboard V2 does not have for a button.']);
  });

  it('refuses a pin a board setting uses: the blade detect pin, and the serial pads with ENABLE_SERIAL', () => {
    expect(buttonPinProblems({ ...base, buttonPins: ['powerButtonPin', 'blade4Pin'], boardDefines: ['BLADE_DETECT_PIN blade4Pin'] }).map((p) => p.message))
      .toEqual(['The aux button is on Data 4 (blade4Pin), which the blade detect setting (BLADE_DETECT_PIN) uses.']);
    expect(buttonPinProblems({ ...base, buttonPins: ['powerButtonPin', 'blade8Pin'], boardDefines: ['ENABLE_SERIAL'] }).map((p) => p.message))
      .toEqual(['The aux button is on Serial pad PC0 (blade8Pin), which ENABLE_SERIAL uses for the serial port.']);
    expect(buttonPinProblems({ ...base, buttonPins: ['powerButtonPin', 'blade8Pin'] })).toEqual([]);
  });

  it('never offers a FET: those are outputs', () => {
    for (const board of ['V2', 'V3'] as const) expect(BUTTON_PIN_OPTIONS[board].some((o) => /bladePowerPin/.test(o.pin))).toBe(false);
  });

  it('only a pin name some board offers reaches the config (issue #5)', () => {
    expect(modelFormProblems({ ...base, buttonPins: ['powerButtonPin', 'auxPin);\n#define X'] })).toEqual(['A button pin is not one Proffieboards have.']);
    expect(modelFormProblems({ ...base, buttonPins: ['bladePowerPin1'] })).toEqual(['A button pin is not one Proffieboards have.']);
    expect(modelFormProblems({ ...base, buttonPins: ['', 'auxPin', 'aux2Pin', 'auxPin'] })).toEqual(['A button pin is not one Proffieboards have.']);
    expect(() => generateConfig({ ...base, buttonPins: ['13'] })).toThrow(/button pin/);
  });
});

/** Each declared button's class, pin and (for touch) threshold, as a generated config writes them. */
const declared = (m: SaberConfigModel) => (parseConfig(generateConfig(m).text).buttons?.lines ?? []).flatMap((l) => (l.kind === 'button' ? [[l.className, l.pin, l.threshold ?? null]] : []));

describe('switch kinds', () => {
  it('build each button as its ProffieOS class; all momentary builds exactly as before', () => {
    expect(generateConfig({ ...base, buttonKinds: [null, { kind: 'momentary' }] }).hash).toBe(generateConfig(base).hash);
    const m: SaberConfigModel = { ...base, buttons: 3, buttonKinds: [{ kind: 'latching' }, { kind: 'touch', threshold: 1500 }, { kind: 'pulldown' }] };
    expect(declared(m)).toEqual([['LatchingButton', 'powerButtonPin', null], ['TouchButton', 'auxPin', '1500'], ['PullDownButton', 'aux2Pin', null]]);
    expect(generateConfig(m).text).toContain('TouchButton AuxButton(BUTTON_AUX, auxPin, 1500, "aux");');
    expect(declared({ ...base, buttonKinds: [{ kind: 'latching-inverted' }, { kind: 'touch' }] })).toEqual([['InvertedLatchingButton', 'powerButtonPin', null], ['TouchButton', 'auxPin', '1700']]);
    expect(readGeneratedHeader(generateConfig(m).text)).toMatchObject({ buttonKinds: [{ kind: 'latching' }, { kind: 'touch', threshold: 1500 }, { kind: 'pulldown' }] });
    expect(validateModel(m)).toEqual([]);
  });

  it('refuse touch off the button pads, which are the only pins ProffieOS reads touch on', () => {
    expect(validateModel({ ...base, buttonPins: ['powerButtonPin', 'blade4Pin'], buttonKinds: [null, { kind: 'touch' }] }))
      .toEqual(['The aux button is a touch switch on Data 4 (blade4Pin). ProffieOS reads touch on the three button pads only.']);
  });

  it('refuse a latching switch with a prop that never turns the saber on or off with one', () => {
    const latching: SaberConfigModel = { ...base, buttonKinds: [{ kind: 'latching' }] };
    expect(validateModel({ ...latching, prop: 'default' })).toEqual([]);
    expect(validateModel({ ...latching, prop: 'sa22c' })).toEqual(['The power button is a latching switch, which the SA22C prop never turns the saber on or off with. Choose the Fett263 or ProffieOS default prop, or a momentary switch.']);
    expect(validateModel({ ...latching, prop: 'bc', buttonKinds: [{ kind: 'latching' }, { kind: 'latching-inverted' }] })[0]).toMatch(/^The power button and the aux button are latching switches, which the BC prop/);
    expect(validateModel({ ...latching, prop: 'sf24' })[0]).toMatch(/^The power button is a latching switch, which the Shadowfoil SF24 prop never/);
    // A custom prop that is a version of a stock one follows its rules; one Hiltwright does not know is a warning.
    const sha256 = 'a'.repeat(64);
    expect(validateModel({ ...latching, prop: 'custom', customProp: { file: 'mine.h', sha256, propType: 'SaberSA22CButtons', like: 'sa22c' } })).toHaveLength(1);
    const unknown = { ...latching, prop: 'custom' as const, customProp: { file: 'mine.h', sha256, propType: 'Mine', like: null } };
    expect(validateModel(unknown)).toEqual([]);
    expect(generateConfig(unknown).warnings).toContain('Whether mine.h turns the saber on and off with a latching switch depends on the prop. If it does not, the blade will not light from that switch.');
  });

  it('warn about a switch wired to the battery on Data 4', () => {
    const m: SaberConfigModel = { ...base, buttonPins: ['powerButtonPin', 'blade4Pin'], buttonKinds: [null, { kind: 'pulldown' }] };
    expect(validateModel(m)).toEqual([]);
    expect(buttonWarnings(m)).toEqual(['The aux button is wired to 3.3 V or the battery on Data 4. Data 4 cannot take battery voltage: wire that switch to 3.3 V, or use another pin.']);
    expect(generateConfig(m).warnings).toContain(buttonWarnings(m)[0]);
  });

  it('only a known kind and a whole-number threshold in range reach the config (issue #5)', () => {
    const bad = 'A button’s switch kind is not one Hiltwright knows.';
    expect(modelFormProblems({ ...base, buttonKinds: [{ kind: 'Button X; //' }] })).toEqual([bad]);
    expect(modelFormProblems({ ...base, buttonKinds: [{ kind: 'touch', threshold: '1700, "x"' }] })).toEqual([bad]);
    expect(modelFormProblems({ ...base, buttonKinds: [{ kind: 'touch', threshold: 9000 }] })).toEqual([bad]);
    expect(modelFormProblems({ ...base, buttonKinds: [{ kind: 'latching', threshold: 1700 }] })).toEqual([bad]);
    expect(modelFormProblems({ ...base, buttonKinds: [{ kind: 'touch', threshold: 1700, extra: 1 }] })).toEqual([bad]);
    expect(modelFormProblems({ ...base, buttonKinds: [null, { kind: 'touch', threshold: 8191 }] })).toEqual([]);
  });

  it('reads a TouchButton line, threshold and all, and writes it back unchanged', () => {
    const text = '#ifdef CONFIG_BUTTONS\nTouchButton PowerButton(BUTTON_POWER, powerButtonPin, 1700, "pow");\n#endif\n';
    const [line] = parseConfig(text).buttons!.lines;
    expect(line).toMatchObject({ kind: 'button', className: 'TouchButton', pin: 'powerButtonPin', threshold: '1700', name: 'pow' });
    expect(emitConfig(parseConfig(text))).toBe(text);
  });
});

const INSTALLER = `#ifdef CONFIG_TOP
#include "proffieboard_v3_config.h"
#define NUM_BLADES 1
#define NUM_BUTTONS 2
#endif
#ifdef CONFIG_PRESETS
Preset presets[] = { { "A;common", "", StylePtr<Red>(), "a" } };
BladeConfig blades[] = {
  { 0, WS281XBladePtr<132, bladePin, Color8::GRB, PowerPINS<bladePowerPin2, bladePowerPin3>>(), CONFIGARRAY(presets) },
};
#endif
#ifdef CONFIG_BUTTONS
Button PowerButton(BUTTON_POWER, powerButtonPin, "pow");
Button AuxButton(BUTTON_AUX, blade4Pin, "aux");
#endif
`;

describe("button pins in an installer's config", () => {
  it('are read from CONFIG_BUTTONS, power first; a config without that section says nothing about them', () => {
    expect(wiringFromConfig(INSTALLER)!.buttonPins).toEqual(['powerButtonPin', 'blade4Pin', null]);
    expect(wiringFromConfig(INSTALLER.replace(/#ifdef CONFIG_BUTTONS[\s\S]*$/, ''))!.buttonPins).toEqual([]);
  });

  it('differ from the pins here as a difference that is not dangerous: a button never drives its pin', () => {
    const cfg = wiringFromConfig(INSTALLER)!;
    const m = { board: 'V3' as const, buttons: 2 as const, blades: [strip('main', 'bladePin', ['bladePowerPin2', 'bladePowerPin3'])] };
    const diffs = compareWiring(m, cfg);
    expect(diffs.map((d) => [differenceText(d), d.danger])).toEqual([['aux button pin: auxPin here, blade4Pin in the config', false]]);
    expect(compareWiring({ ...m, buttonPins: ['powerButtonPin', 'blade4Pin'] }, cfg)).toEqual([]);
    // A reference kept before button pins were read has none, and compares as it did.
    expect(compareWiring(m, { ...cfg, buttonPins: undefined, buttonKinds: undefined })).toEqual([]);
  });

  it("are read with each button's switch kind, which differs from the switch here as a difference that is not dangerous", () => {
    const text = INSTALLER.replace('Button PowerButton', 'LatchingButton PowerButton').replace('Button AuxButton(BUTTON_AUX, blade4Pin, "aux")', 'MyButton AuxButton(BUTTON_AUX, blade4Pin, "aux")');
    const cfg = wiringFromConfig(text)!;
    expect(cfg.buttonKinds).toEqual([{ className: 'LatchingButton', kind: 'latching' }, { className: 'MyButton', kind: null }, null]);
    const m = { board: 'V3' as const, buttons: 2 as const, buttonPins: ['powerButtonPin', 'blade4Pin'], blades: [strip('main', 'bladePin', ['bladePowerPin2', 'bladePowerPin3'])] };
    expect(compareWiring(m, cfg).map((d) => [differenceText(d), d.danger])).toEqual([['power switch: momentary here, latching in the config', false], ['aux switch: momentary here, MyButton in the config', false]]);
    expect(compareWiring({ ...m, buttonKinds: [{ kind: 'latching' }] }, cfg).map((d) => d.what)).toEqual(['aux switch']);
    const touch = wiringFromConfig(INSTALLER.replace('Button PowerButton(BUTTON_POWER, powerButtonPin,', 'TouchButton PowerButton(BUTTON_POWER, powerButtonPin, 1500,'))!;
    expect(touch.buttonKinds[0]).toEqual({ className: 'TouchButton', kind: 'touch', threshold: 1500 });
    expect(compareWiring({ ...m, buttonKinds: [{ kind: 'touch' }] }, touch).map(differenceText)).toEqual(['power switch: touch, threshold 1700 here, touch, threshold 1500 in the config']);
  });
});
