// @vitest-environment jsdom
// The Wiring screen (Wiring.tsx), Install's step 1: the board, buttons, prop file and every blade, checked against the
// installer's config and confirmed by the owner, saved by itself a moment after each change. Written from the help
// page (wiring.md) over the real workspace and a plain Board.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { compareWiring, differenceText, wiringConfirmed, wiringFromConfig, withWiringConfirmation, type CustomProp, type SaberConfigModel } from '@hiltwright/core';
import type { SaberRecord } from '../../src/shared/api';
import { Wiring } from '../../src/renderer/src/Wiring';
import { bladeWords, importedBlades } from '../../src/renderer/src/wiringImport';
import { card } from './cardTestFakes';
import { CRYSTAL, MAIN, installApi, makeApi, model, mount, pageText, saber, type ApiOpts, type BoardOpts } from './installScreens.harness';

beforeEach(() => {
  localStorage.clear();
  HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as never;
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => { vi.useRealTimers(); cleanup(); });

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
const WITH_SETTINGS = CONFIG.replace('#define NUM_BUTTONS 2\n', '#define NUM_BUTTONS 2\n#define ORIENTATION ORIENTATION_USB_TOWARDS_BLADE\n');
const CFG = wiringFromConfig(CONFIG)!;
/** The config's own blades, as the page would take them over a one-blade saber. */
const CFG_BLADES = importedBlades(CFG, [MAIN, CRYSTAL]);

const READER = card({ root: 'E:\\', volumeSerial: '5A1C3F0E', volumeId: '5A1C3F0E', presets: null });
/** A saber whose own card (linked by its volume serial) is in the card reader. */
const withCard = (over: Partial<SaberRecord> = {}) => ({ cards: [{ serial: '5A1C3F0E', label: 'NIHILUS', at: '2026-11-01T10:00:00.000Z' }], ...over });

function rec(over: Partial<SaberRecord> = {}, m: Partial<SaberConfigModel> = {}): SaberRecord {
  return saber({ model: model({ blades: [MAIN], ...m }), ...over });
}

async function setup(r: SaberRecord, o: BoardOpts & ApiOpts & { noSaber?: boolean } = {}) {
  const api = makeApi(o);
  await installApi(api);
  const go = vi.fn();
  const m = mount(r, (ws, board) => <Wiring ws={ws} board={board} go={go} />, o);
  const user = userEvent.setup();
  await act(async () => { await new Promise((res) => setTimeout(res, 30)); });
  return { ...m, api, go, user };
}

/**
 * A choice in a radio group. Found by its text, not its accessible name: the first choice of each group is named after
 * the group's label instead (see 'names each choice in full', which checks the names).
 */
const radio = (group: string, name: string) => within(screen.getByRole('radiogroup', { name: group })).getAllByRole('radio').find((r) => r.textContent?.trim() === name) as HTMLInputElement;
const checked = (el: HTMLElement) => (el as HTMLInputElement).checked || el.getAttribute('aria-checked') === 'true';
const isDisabled = (el: HTMLElement) => (el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true';
const btn = (name: string | RegExp) => screen.getByRole('button', { name });
const qbtn = (name: string | RegExp) => screen.queryByRole('button', { name });
const confirmSwitch = () => screen.getByRole('switch', { name: 'I checked the wiring' });
const fontsNext = () => btn(/^Fonts/);
const ap = "[’']";
/** Wait out the save delay. */
const settle = () => act(async () => { await new Promise((res) => setTimeout(res, 340)); });

// ---------------------------------------------------------------------------------------------------------------------

describe('with no saber', () => {
  it('says the sabers are being read while the list loads', async () => {
    await setup(rec(), { noSaber: true, libraryLoaded: false });
    expect(pageText()).toContain('Reading your sabers…');
  });

  it('says there is no saber to wire yet and offers the Armory', async () => {
    const s = await setup(rec(), { noSaber: true });
    expect(pageText()).toContain('No saber to wire yet');
    await s.user.click(btn('Go to the Armory'));
    expect(s.go).toHaveBeenCalledWith('armory');
  });
});

describe('the heading', () => {
  it('names the saber', async () => {
    await setup(rec());
    expect(screen.getByRole('heading', { name: /Wiring of Nihilus/ })).toBeTruthy();
  });

  it('has the board and the config file button beside the name', async () => {
    await setup(rec());
    const head = within(screen.getByRole('heading', { name: /Wiring of Nihilus/ }).parentElement!);
    expect(head.getByRole('radiogroup', { name: 'Proffieboard model' })).toBeTruthy();
    expect(head.getByRole('button', { name: 'Compare with a config file…' })).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------------------------------------------------

describe('saving', () => {
  it('saves a change 0.3 s after it is made', async () => {
    const s = await setup(rec());
    vi.useFakeTimers();
    fireEvent.click(radio('How many buttons', '1'));
    await act(async () => { vi.advanceTimersByTime(250); });
    expect(s.saves()).toHaveLength(0);
    await act(async () => { vi.advanceTimersByTime(100); });
    await act(async () => {});
    expect(s.saves()).toHaveLength(1);
    expect(s.lastSave().buttons).toBe(1);
  });

  it('makes several quick changes one save of the final model', async () => {
    const s = await setup(rec());
    vi.useFakeTimers();
    fireEvent.click(radio('How many buttons', '1'));
    await act(async () => { vi.advanceTimersByTime(100); });
    fireEvent.click(radio('How many buttons', '3'));
    await act(async () => { vi.advanceTimersByTime(100); });
    fireEvent.click(btn('More blades'));
    await act(async () => { vi.advanceTimersByTime(400); });
    await act(async () => {});
    expect(s.saves()).toHaveLength(1);
    expect(s.lastSave().buttons).toBe(3);
    expect(s.lastSave().blades).toHaveLength(2);
  });

  it('saves a change still waiting when the page closes', async () => {
    const s = await setup(rec());
    vi.useFakeTimers();
    fireEvent.click(radio('How many buttons', '3'));
    await act(async () => { vi.advanceTimersByTime(100); });
    s.unmount();
    await act(async () => {});
    expect(s.saves()).toHaveLength(1);
    expect(s.lastSave().buttons).toBe(3);
  });

  it('drops a waiting change when the model changed elsewhere, shows the new model and says so', async () => {
    const s = await setup(rec());
    vi.useFakeTimers();
    fireEvent.click(radio('How many buttons', '1'));
    await act(async () => { vi.advanceTimersByTime(100); });
    act(() => s.setRecord((r) => ({ ...r, model: { ...r.model!, buttons: 3 } })));
    await act(async () => { vi.advanceTimersByTime(1000); });
    await act(async () => {});
    expect(s.saves()).toHaveLength(0);
    expect(checked(radio('How many buttons', '3'))).toBe(true);
    expect(pageText()).toMatch(new RegExp(`This saber${ap}s wiring was changed elsewhere; your last change was not applied\\.`));
  });
});

// ---------------------------------------------------------------------------------------------------------------------

describe('the board', () => {
  it('names each choice in full, though the button says only V2 or V3', async () => {
    await setup(rec());
    expect(within(screen.getByRole('radiogroup', { name: 'Proffieboard model' })).getByRole('radio', { name: 'Proffieboard V2' })).toBeTruthy();
    expect(within(screen.getByRole('radiogroup', { name: 'How many buttons' })).getByRole('radio', { name: '1' })).toBeTruthy();
  });

  it('checks neither board while it is not known, and asks which it is', async () => {
    await setup(rec({}, { boardFrom: undefined }));
    expect(checked(radio('Proffieboard model', 'V2'))).toBe(false);
    expect(checked(radio('Proffieboard model', 'V3'))).toBe(false);
    expect(pageText()).toContain('Which Proffieboard is this?');
    expect(pageText()).not.toContain('Its config name suggests');
  });

  it('passes on what the saber\'s config name suggests', async () => {
    await setup(rec({ identity: { usbSerial: 'U1', configName: 'nihilus_v3_config', version: 'v8.10', prop: null, buttons: 2, installed: null, pixelBlades: [], bladeConfig: null } }, { boardFrom: undefined }));
    expect(pageText()).toContain('Which Proffieboard is this?');
    expect(pageText()).toContain(' Its config name suggests a V3.');
  });

  it('saves the board the owner chooses, as the owner\'s choice', async () => {
    const s = await setup(rec({}, { boardFrom: undefined }));
    await s.user.click(radio('Proffieboard model', 'V3'));
    await settle();
    expect(s.lastSave()).toMatchObject({ board: 'V3', boardFrom: 'owner' });
    expect(checked(radio('Proffieboard model', 'V3'))).toBe(true);
    expect(pageText()).not.toContain('Which Proffieboard is this?');
  });

  it('fixes a board read from the bootloader', async () => {
    await setup(rec({ bootloader: { serial: 'B1', flashBytes: 262144, board: 'V2', at: '2026-11-10T10:00:00.000Z' } }, { boardFrom: undefined }));
    expect(checked(radio('Proffieboard model', 'V2'))).toBe(true);
    const v3 = radio('Proffieboard model', 'V3');
    expect(isDisabled(v3)).toBe(true);
    expect((v3.getAttribute('title') ?? '') + (v3.closest('label')?.getAttribute('title') ?? '') + pageText()).toMatch(new RegExp(`The saber${ap}s bootloader showed a Proffieboard V2`));
    expect(pageText()).toMatch(new RegExp(`Hiltwright read which board this is from the saber at its last install, so the other one can${ap}t be chosen\\.`));
  });

  it('offers Check the board while the board is unknown and the saber is plugged in', async () => {
    await setup(rec({}, { boardFrom: undefined }), { plugged: true });
    expect(btn('Check the board')).toBeTruthy();
  });

  it('does not offer Check the board for a planned saber, an unplugged one, or a known board', async () => {
    await setup(rec({}, { boardFrom: undefined }));
    expect(qbtn('Check the board')).toBeNull();
    cleanup();
    await setup(rec({ planned: true }, { boardFrom: undefined }), { plugged: true });
    expect(qbtn('Check the board')).toBeNull();
    cleanup();
    await setup(rec(), { plugged: true });
    expect(qbtn('Check the board')).toBeNull();
  });

  it('says what Check the board found, and is off while it runs', async () => {
    const s = await setup(rec({}, { boardFrom: undefined }), { plugged: true });
    let release!: (v: boolean) => void;
    s.fns.rebootToBootloader.mockImplementation(() => new Promise<boolean>((r) => { release = r; }));
    await s.user.click(btn('Check the board'));
    await waitFor(() => expect(btn(/Checking the board…/)).toBeTruthy());
    expect(isDisabled(btn(/Checking the board…/))).toBe(true);
    await act(async () => { release(false); });
    await waitFor(() => expect(pageText()).toContain('Could not reboot the saber into bootloader mode, so the board was not checked. Nothing was changed.'));
    expect(isDisabled(btn('Check the board'))).toBe(false);
  });

  it('turns Check the board off while the board is busy', async () => {
    await setup(rec({}, { boardFrom: undefined }), { plugged: true, busy: true });
    expect(isDisabled(btn('Check the board'))).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------------

async function chooseProp(user: ReturnType<typeof userEvent.setup>, option: string | RegExp) {
  await user.click(screen.getByRole('combobox', { name: 'Prop file' }));
  const list = screen.getByRole('listbox', { name: 'Prop file' });
  await user.click(within(list).getByRole('option', { name: option }));
}

describe('buttons and prop file', () => {
  const PROP: CustomProp = { file: 'saber_my_buttons.h', sha256: 'ab'.repeat(32), propType: 'SaberMyButtons', like: null };

  it('saves the number of buttons', async () => {
    const s = await setup(rec());
    await s.user.click(radio('How many buttons', '3'));
    await settle();
    expect(s.lastSave().buttons).toBe(3);
  });

  it('offers the stock props and a custom one, and saves the choice', async () => {
    const s = await setup(rec());
    await s.user.click(screen.getByRole('combobox', { name: 'Prop file' }));
    const opts = within(screen.getByRole('listbox', { name: 'Prop file' })).getAllByRole('option').map((o) => o.textContent);
    for (const p of ['Fett263 · edit mode, gestures', 'SA22C', 'BC', 'Shadowfoil SF24', 'ProffieOS default', 'Custom prop file…']) expect(opts).toContain(p);
    await s.user.click(screen.getByRole('option', { name: 'SA22C' }));
    await settle();
    expect(s.lastSave().prop).toBe('sa22c');
    await chooseProp(s.user, 'Shadowfoil SF24');
    await settle();
    expect(s.lastSave().prop).toBe('sf24');
  });

  it('changes nothing when choosing a custom prop file is cancelled', async () => {
    const s = await setup(rec());
    await chooseProp(s.user, 'Custom prop file…');
    expect(s.api.fn.pickProp).toHaveBeenCalledTimes(1);
    await settle();
    expect(s.saves()).toHaveLength(0);
  });

  it('keeps a chosen custom prop file and names it', async () => {
    const s = await setup(rec());
    s.api.fn.pickProp.mockResolvedValueOnce(PROP);
    await chooseProp(s.user, 'Custom prop file…');
    await settle();
    expect(s.lastSave()).toMatchObject({ prop: 'custom', customProp: PROP });
    expect(screen.getByRole('combobox', { name: 'Prop file' }).textContent).toContain('Custom · saber_my_buttons.h');
    expect(pageText()).toMatch(/saber_my_buttons\.h/);
    expect(btn('Choose another file…')).toBeTruthy();
  });

  it('shows why a prop file was refused, without Electron\'s prefix', async () => {
    const s = await setup(rec());
    s.api.fn.pickProp.mockRejectedValueOnce(new Error("Error invoking remote method 'build:pickProp': Error: That file has no #define PROP_TYPE."));
    await chooseProp(s.user, 'Custom prop file…');
    await waitFor(() => expect(pageText()).toContain('That file has no #define PROP_TYPE.'));
    expect(pageText()).not.toContain('Error invoking remote method');
    await settle();
    expect(s.saves()).toHaveLength(0);
  });

  it('reuses the custom prop file chosen before without asking again', async () => {
    const s = await setup(rec({}, { prop: 'fett263', customProp: PROP }));
    await chooseProp(s.user, /^Custom/);
    await settle();
    expect(s.api.fn.pickProp).not.toHaveBeenCalled();
    expect(s.lastSave()).toMatchObject({ prop: 'custom', customProp: PROP });
  });
});

// ---------------------------------------------------------------------------------------------------------------------

describe('gestures', () => {
  const section = () => screen.getByRole('region', { name: 'Gestures' });
  const opener = () => within(section()).getByRole('button', { name: /^Force push and more/ });
  const open = (user: ReturnType<typeof userEvent.setup>) => user.click(opener());
  const sw = (name: string) => screen.getByRole('switch', { name });

  it('shows the movements at once, and the rest when opened', async () => {
    const s = await setup(rec({}, { gestures: { on: ['swing', 'twist'], twistOff: true } }));
    expect(checked(sw('Swing to turn on'))).toBe(true);
    expect(checked(sw('Stab to turn on'))).toBe(false);
    expect(checked(sw('Twist to turn off'))).toBe(true);
    // What a movement is shows on hover until the rest is open.
    expect(sw('Stab to turn on').title).toBe('Jab forward until the tip taps something.');
    expect(section().textContent).not.toContain('Jab forward');
    expect(screen.queryByRole('switch', { name: 'Force push any time' })).toBeNull();
    expect(opener().getAttribute('aria-expanded')).toBe('false');
    await open(s.user);
    expect(opener().getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById(opener().getAttribute('aria-controls')!)!.textContent).toContain('Jab forward until the tip taps something.');
    expect(checked(sw('Force push any time'))).toBe(false);
    await open(s.user);
    expect(screen.queryByRole('switch', { name: 'Force push any time' })).toBeNull();
  });

  it('says how much is on under the closed button', async () => {
    const s = await setup(rec({}, { gestures: { on: ['swing'], push: true, battleMode: true } }));
    expect(opener().textContent).toBe('Force push and more2 on');
    // With no gesture to turn the blade on, Battle Mode has nothing to start with, so it does not count.
    await s.user.click(sw('Swing to turn on'));
    expect(opener().textContent).toBe('Force push and more1 on');
    await open(s.user);
    expect(opener().textContent).toBe('Force push and more');
  });

  it('saves each gesture turned on, and leaves nothing behind when all are off again', async () => {
    const s = await setup(rec());
    await open(s.user);
    // What belongs to turning on by gesture is offered once there is one.
    expect(screen.queryByRole('switch', { name: 'Start Battle Mode too' })).toBeNull();
    await s.user.click(sw('Thrust to turn on'));
    expect(screen.queryByRole('radiogroup', { name: 'How hard to swing' })).toBeNull();
    await s.user.click(sw('Swing to turn on'));
    await s.user.click(sw('Start Battle Mode too'));
    await s.user.click(radio('How hard to swing', 'Hard'));
    await s.user.click(sw('Twist to turn off'));
    await s.user.click(sw('Force push any time'));
    await s.user.click(radio('How long to push', 'Short'));
    await settle();
    expect(s.lastSave().gestures).toEqual({ on: ['swing', 'thrust'], twistOff: true, push: true, battleMode: true, swingSpeed: 500, pushLength: 2 });
    // The wiring confirmation covers the board and blades, so it is not asked again for a gesture.
    for (const name of ['Thrust to turn on', 'Swing to turn on', 'Twist to turn off', 'Force push any time']) await s.user.click(sw(name));
    await s.user.click(radio('How long to push', 'Normal'));
    await settle();
    expect(within(section()).getAllByRole('switch').some(checked)).toBe(false);
    expect(s.lastSave().gestures?.on).toBeUndefined();
  });

  it('puts each setting with the movement it belongs to, and says what the choice made means', async () => {
    const s = await setup(rec({}, { gestures: { on: ['swing'] } }));
    await open(s.user);
    const line = (name: string) => sw(name).closest('.gline') as HTMLElement;
    expect(within(line('Swing to turn on')).getByRole('radiogroup', { name: 'How hard to swing' })).toBeTruthy();
    const push = within(line('Force push any time')); expect(push.getByRole('radiogroup', { name: 'How long to push' })).toBeTruthy();
    expect(push.getByText(/has to last a moment to count/)).toBeTruthy();
    await s.user.click(push.getByRole('radio', { name: 'Short' }));
    expect(push.getByText(/A light shove is enough/)).toBeTruthy();
    // Both of Twist's switches are on its one line; the words of a line with a single switch press that switch.
    expect(line('Twist to turn on')).toBe(line('Twist to turn off'));
    await s.user.click(within(line('Stab to turn on')).getByText('Stab')); expect(checked(sw('Stab to turn on'))).toBe(true);
    await s.user.click(within(line('Twist to turn on')).getByText('Twist')); expect(checked(sw('Twist to turn on')) || checked(sw('Twist to turn off'))).toBe(false);
  });

  it('keeps the wiring confirmed', async () => {
    const s = await setup(rec({}, withWiringConfirmation(model({ blades: [MAIN], boardFrom: 'owner' }), true)));
    expect(checked(confirmSwitch())).toBe(true);
    await s.user.click(sw('Twist to turn on'));
    await settle();
    expect(checked(confirmSwitch())).toBe(true);
    expect(wiringConfirmed(s.lastSave())).toBe(true);
  });

  it('offers what the prop file has, keeps the rest for another prop, and says when there is none', async () => {
    const g = { on: ['swing', 'stab'] as ('swing' | 'stab')[], push: true };
    const bc = await setup(rec({}, { prop: 'bc', gestures: g }));
    await open(bc.user);
    expect(checked(sw('Swing to turn on'))).toBe(true);
    expect(screen.queryByRole('switch', { name: 'Stab to turn on' })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Play the preon first' })).toBeNull();
    await bc.user.click(sw('Twist to turn on'));
    await settle();
    expect(bc.lastSave().gestures).toEqual({ on: ['swing', 'twist', 'stab'], push: true });
    cleanup();
    await setup(rec({}, { prop: 'default', gestures: g }));
    expect(section().textContent).toContain('Choose Fett263, SA22C, BC or Shadowfoil SF24 as the prop file to use them.');
    expect(within(section()).queryAllByRole('switch')).toHaveLength(0);
    expect(within(section()).queryAllByRole('button')).toHaveLength(0);
  });

  it('shows a number from a config file that is none of the choices', async () => {
    await setup(rec({}, { gestures: { on: ['swing'], swingSpeed: 300 } }));
    expect(section().textContent).toContain('Set to 300 degrees a second by the config file.');
  });
});

// ---------------------------------------------------------------------------------------------------------------------

describe('the installer\'s config', () => {
  const fromCard = (r: SaberRecord, text = CONFIG, name = 'SF_nihilus.h') => setup(r, { cards: [READER], configFiles: { 'E:\\': [{ name, text }] } });

  it('reads the config on the saber\'s own card in a reader and describes it', async () => {
    const s = await fromCard(rec(withCard()));
    await waitFor(() => expect(pageText()).toMatch(new RegExp(`SF_nihilus\\.h on Nihilus${ap}s card in the card reader \\(E:\\\\\\) describes a Proffieboard V2, 2 buttons, 2 blades:`)));
    expect(s.api.fn.configFiles).toHaveBeenCalledWith('E:\\');
    expect(pageText()).toContain(`Blade 1: ${bladeWords(CFG.blades[0])}`);
    expect(pageText()).toContain(`Blade 2: ${bladeWords(CFG.blades[1])}`);
  });

  it('names the prop the config uses while another is chosen here', async () => {
    const using = (file: string) => CONFIG.replace('#ifdef CONFIG_PRESETS', `#ifdef CONFIG_PROP\n#include "../props/${file}"\n#endif\n#ifdef CONFIG_PRESETS`);
    const s = await fromCard(rec(withCard(), { prop: 'fett263' }), using('saber_SF24_buttons.h'));
    await waitFor(() => expect(pageText()).toContain('The config file uses the Shadowfoil SF24 prop.'));
    await chooseProp(s.user, 'Shadowfoil SF24');
    await waitFor(() => expect(pageText()).not.toContain('The config file uses the'));
    cleanup();
    await fromCard(rec(withCard(), { prop: 'sf24' }), using('saber_fett263_buttons.h'));
    await waitFor(() => expect(pageText()).toContain('The config file uses the Fett263 prop.'));
    cleanup();
    await fromCard(rec(withCard()), using('my_buttons.h'));
    await waitFor(() => expect(pageText()).toContain('The config file uses the prop my_buttons.h. If you have that file, choose it above as a custom prop file.'));
  });

  it('reads no card that is not the saber\'s', async () => {
    const s = await fromCard(rec());
    expect(s.api.fn.configFiles).not.toHaveBeenCalled();
    expect(pageText()).not.toContain('describes a Proffieboard');
  });

  it('lists each difference, warning that a wrong pin can damage the board', async () => {
    await fromCard(rec(withCard()));
    await waitFor(() => expect(pageText()).toContain('The wiring here differs from it'));
    expect(pageText()).toContain('A wrong pin can damage the board:');
    for (const d of compareWiring(model({ blades: [MAIN] }), CFG)) expect(pageText()).toContain(differenceText(d));
  });

  it('says when the wiring here matches', async () => {
    await fromCard(rec(withCard(), { blades: CFG_BLADES }));
    await waitFor(() => expect(pageText()).toContain('The wiring here matches it.'));
    expect(qbtn('Use its wiring')).toBeNull();
  });

  it('takes the config\'s blades, buttons, board and reference with Use its wiring', async () => {
    const s = await fromCard(rec(withCard(), { buttons: 1 }));
    await s.user.click(await screen.findByRole('button', { name: 'Use its wiring' }));
    await settle();
    const m = s.lastSave();
    expect(m.blades.map((b) => b.wiring)).toEqual(CFG.blades.map((b) => b.wiring));
    expect(m.buttons).toBe(2);
    expect(m.board).toBe('V2');
    expect(m.wiringReference).toMatchObject({ file: 'SF_nihilus.h', from: 'card', board: 'V2', buttons: 2 });
  });

  it('keeps a board read from the bootloader when using the config\'s wiring, and says so', async () => {
    const s = await fromCard(rec(withCard({ bootloader: { serial: 'B1', flashBytes: 524288, board: 'V3', at: '2026-11-10T10:00:00.000Z' } }), { board: 'V3' }));
    await s.user.click(await screen.findByRole('button', { name: 'Use its wiring' }));
    await settle();
    expect(s.lastSave().board).toBe('V3');
    expect(pageText()).toContain('The board stays a Proffieboard V3: that was read from the saber itself, and the config says V2.');
  });

  it('takes only the board settings when the wiring matches and the settings differ', async () => {
    const s = await fromCard(rec(withCard(), { blades: CFG_BLADES }), WITH_SETTINGS);
    await s.user.click(await screen.findByRole('button', { name: 'Use its board settings' }));
    await settle();
    const m = s.lastSave();
    expect(m.boardDefines).toEqual(['ORIENTATION ORIENTATION_USB_TOWARDS_BLADE']);
    expect(m.blades).toEqual(CFG_BLADES);
  });

  it('takes the config\'s gestures with its wiring, or on their own when the wiring matches', async () => {
    const text = CONFIG.replace('#define NUM_BUTTONS 2\n', '#define NUM_BUTTONS 2\n#define FETT263_TWIST_ON\n#define FETT263_TWIST_ON_NO_BM\n#define FETT263_TWIST_OFF\n#define FETT263_SPIN_MODE\n');
    const wired = await fromCard(rec(withCard()), text);
    await wired.user.click(await screen.findByRole('button', { name: 'Use its wiring' }));
    await settle();
    expect(wired.lastSave().gestures).toEqual({ on: ['twist'], twistOff: true });
    expect(pageText()).toContain('gestures, which builds take over with its wiring: twist to turn on, twist to turn off.');
    // Only what builds really leave out is listed as left out.
    expect(pageText()).toContain('so builds leave them out: FETT263_SPIN_MODE.');
    cleanup();
    const matching = await fromCard(rec(withCard(), { blades: CFG_BLADES }), text);
    await matching.user.click(await screen.findByRole('button', { name: 'Use its gestures' }));
    await settle();
    expect(matching.lastSave().gestures).toEqual({ on: ['twist'], twistOff: true });
    await waitFor(() => expect(qbtn('Use its gestures')).toBeNull());
  });

  it('keeps the gestures chosen here when the config turns on none', async () => {
    const s = await fromCard(rec(withCard(), { gestures: { on: ['swing'] } }));
    await s.user.click(await screen.findByRole('button', { name: 'Use its wiring' }));
    await settle();
    expect(s.lastSave().gestures).toEqual({ on: ['swing'] });
  });

  it('keeps the config as the reference with Check builds against it', async () => {
    const s = await fromCard(rec(withCard()));
    await s.user.click(await screen.findByRole('button', { name: 'Check builds against it' }));
    await settle();
    expect(s.lastSave().wiringReference).toMatchObject({ file: 'SF_nihilus.h', from: 'card' });
    expect(s.lastSave().blades).toEqual([MAIN]);
    await waitFor(() => expect(pageText()).toContain('Builds are checked against it.'));
  });

  it('compares with a config file chosen on this computer', async () => {
    const s = await setup(rec());
    s.api.fn.pickConfig.mockResolvedValueOnce({ name: 'mine.h', text: CONFIG });
    await s.user.click(btn('Compare with a config file…'));
    await waitFor(() => expect(pageText()).toMatch(/mine\.h from this computer .*describes a Proffieboard V2, 2 buttons, 2 blades:/));
    expect(pageText()).toContain('The wiring here differs from it');
  });

  it('says a file without a BladeConfig says nothing about the wiring', async () => {
    const s = await setup(rec());
    s.api.fn.pickConfig.mockResolvedValueOnce({ name: 'empty.h', text: '#ifdef CONFIG_TOP\n#endif\n' });
    await s.user.click(btn('Compare with a config file…'));
    await waitFor(() => expect(pageText()).toContain('empty.h has no BladeConfig table, so it says nothing about the wiring.'));
  });

  it('lists the board settings builds take, and leaves them out on request', async () => {
    const s = await setup(rec({}, { boardDefines: ['ORIENTATION ORIENTATION_USB_TOWARDS_BLADE'], wiringReference: { file: 'SF_nihilus.h', from: 'card', at: '2026-11-10T10:00:00.000Z', board: 'V2', buttons: 2, blades: CFG.blades, unreadable: [], defines: ['ORIENTATION ORIENTATION_USB_TOWARDS_BLADE'] } }));
    expect(pageText()).toContain('Builds include these settings from SF_nihilus.h');
    await s.user.click(btn('Leave them out'));
    await settle();
    expect(s.lastSave().boardDefines ?? []).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------

describe('confirming the wiring', () => {
  it('keeps Fonts off until the wiring is confirmed, then goes to Fonts', async () => {
    const s = await setup(rec());
    expect(isDisabled(fontsNext())).toBe(true);
    expect(checked(confirmSwitch())).toBe(false);
    await s.user.click(confirmSwitch());
    await settle();
    expect(wiringConfirmed(s.lastSave())).toBe(true);
    expect(checked(confirmSwitch())).toBe(true);
    expect(isDisabled(fontsNext())).toBe(false);
    await s.user.click(fontsNext());
    expect(s.go).toHaveBeenCalledWith('fonts');
  });

  it('withdraws the confirmation when the board changes, and brings it back when it changes back', async () => {
    const s = await setup(rec({}, withWiringConfirmation(model({ blades: [MAIN] }), true)));
    expect(checked(confirmSwitch())).toBe(true);
    await s.user.click(radio('Proffieboard model', 'V3'));
    expect(checked(confirmSwitch())).toBe(false);
    expect(isDisabled(fontsNext())).toBe(true);
    await s.user.click(radio('Proffieboard model', 'V2'));
    expect(checked(confirmSwitch())).toBe(true);
    expect(isDisabled(fontsNext())).toBe(false);
  });

  it('withdraws the confirmation when a blade changes', async () => {
    const s = await setup(rec({}, withWiringConfirmation(model({ blades: [MAIN] }), true)));
    await s.user.click(btn('More blades'));
    expect(checked(confirmSwitch())).toBe(false);
    expect(isDisabled(fontsNext())).toBe(true);
    await settle();
    expect(wiringConfirmed(s.lastSave())).toBe(false);
  });

  it('asks once more for a saber confirmed before the layout was recorded', async () => {
    await setup(rec({}, { wiringConfirmedAt: '2026-09-01T10:00:00.000Z' }));
    expect(pageText()).toContain('Hiltwright now records which wiring you checked. Check it once more to go on.');
    expect(checked(confirmSwitch())).toBe(false);
  });

  it('calls the pixel blades the saber reported a starting point', async () => {
    const r = rec({ identity: { usbSerial: 'U1', configName: null, version: 'v8.10', prop: null, buttons: 2, installed: null, pixelBlades: [140, 2], bladeConfig: 0 } });
    await setup(r);
    expect(pageText()).toContain('The saber reported 2 pixel blades (140, 2 px). That is a starting point, not the wiring:');
  });

  it('does not call them a starting point once the wiring is confirmed', async () => {
    const r = rec({ identity: { usbSerial: 'U1', configName: null, version: 'v8.10', prop: null, buttons: 2, installed: null, pixelBlades: [140, 2], bladeConfig: 0 } }, withWiringConfirmation(model({ blades: [MAIN] }), true));
    await setup(r);
    expect(pageText()).not.toContain('That is a starting point, not the wiring');
  });

  it('locks the blade editor while the board is busy', async () => {
    await setup(rec(), { busy: true });
    expect(isDisabled(btn('More blades'))).toBe(true);
  });
});
