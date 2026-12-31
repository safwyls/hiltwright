// @vitest-environment jsdom
// The board drawing on the Wiring page (BoardPads.tsx) and the dialog where the soldered pads are marked (PadPicker.tsx),
// over the real page and workspace. What is guessed for which pads is padGuess.test.ts's; here it is that the drawing
// follows the page, that the marks are kept and compared with the wiring, and that a guess is only ever offered as one.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { wiringConfirmed, withWiringConfirmation, type SaberConfigModel } from '@hiltwright/core';
import type { SaberRecord } from '../../src/shared/api';
import { pageText as readAloud } from '../../src/renderer/src/pageText';
import { Wiring } from '../../src/renderer/src/Wiring';
import { CRYSTAL, MAIN, installApi, makeApi, model, mount, pageText, saber, type BoardOpts } from './installScreens.harness';

beforeEach(() => {
  localStorage.clear();
  HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as never;
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

const rec = (m: Partial<SaberConfigModel> = {}, over: Partial<SaberRecord> = {}) => saber({ model: model({ blades: [MAIN], ...m }), ...over });

async function setup(r: SaberRecord, o: BoardOpts = {}) {
  await installApi(makeApi());
  const m = mount(r, (ws, board) => <Wiring ws={ws} board={board} go={vi.fn()} />, o);
  await act(async () => { await new Promise((res) => setTimeout(res, 30)); });
  return { ...m, user: userEvent.setup() };
}

const settle = () => act(async () => { await new Promise((res) => setTimeout(res, 340)); });
const btn = (name: string | RegExp) => screen.getByRole('button', { name });
const cardEl = () => screen.getByTestId('board-pads');
const drawing = () => within(cardEl()).getByRole('img').getAttribute('aria-label')!;
/** A pad of the drawing on the page, by its pin. */
const pad = (pin: string) => cardEl().querySelector(`[data-pad="${pin}"]`)!;
const dialog = () => screen.getByRole('dialog', { name: 'Which pads have solder?' });
const box = (label: string) => within(dialog()).getByRole('checkbox', { name: label });
const result = () => within(dialog()).getByTestId('pick-result');
/** What is said under the board: the marks against the guess, or against the wiring here. */
const under = () => within(dialog()).getByTestId('pick-gaps').textContent;
const use = () => within(dialog()).queryByRole('button', { name: 'Use this guess' }) as HTMLButtonElement | null;
const done = () => within(dialog()).getByRole('button', { name: 'Done' });
const openDialog = (user: ReturnType<typeof userEvent.setup>) => user.click(btn(/^(Mark|Change) the soldered pads…$/));
const mark = async (user: ReturnType<typeof userEvent.setup>, ...labels: string[]) => { for (const l of labels) await user.click(box(l)); };
const confirmSwitch = () => screen.getByRole('switch', { name: 'I checked the wiring' });
const boardButton = (b: string) => within(screen.getByRole('radiogroup', { name: 'Proffieboard model' })).getAllByRole('radio').find((r) => r.textContent === `Proffieboard ${b}`)!;
const GUESS = 'The wiring here is a guess from the pads you marked.';

describe('the drawing', () => {
  it('says what is on each pad', async () => {
    await setup(rec({ blades: [MAIN, CRYSTAL] }));
    const words = drawing();
    expect(words).toContain('Proffieboard V2 pads');
    for (const w of ['Data 1: Blade 1', 'LED 2: Blade 1', 'LED 3: Blade 1', 'Data 2: Blade 2', 'LED 1: Blade 2', 'Button 1: Power', 'Button 2: Aux']) expect(words).toContain(w);
    expect(words).not.toContain('Data 3');
  });

  it('draws nothing until the board is known, then the board chosen', async () => {
    const s = await setup(rec({ boardFrom: undefined }));
    expect(within(cardEl()).queryByRole('img')).toBeNull();
    expect(cardEl().textContent).toContain('Choose the board, and its pads are drawn here.');
    expect(screen.queryByRole('button', { name: /the soldered pads…$/ })).toBeNull();
    await s.user.click(boardButton('V3'));
    expect(drawing()).toContain('Proffieboard V3 pads');
    await s.user.click(boardButton('V2'));
    expect(drawing()).toContain('Proffieboard V2 pads');
  });

  it('follows the page as it changes, before anything is saved', async () => {
    const s = await setup(rec());
    expect(pad('aux2Pin').classList.contains('on')).toBe(false);
    await s.user.click(within(screen.getByRole('radiogroup', { name: 'How many buttons' })).getAllByRole('radio').find((r) => r.textContent === '3')!);
    expect(pad('aux2Pin').classList.contains('on')).toBe(true);
    await s.user.click(btn('More blades'));
    expect(drawing()).toContain('Data 2: Blade 2');
    await s.user.click(btn('Fewer blades'));
    expect(drawing()).not.toContain('Data 2: Blade 2');
  });

  it('marks a pad two things are on as a problem, in words too', async () => {
    await setup(rec({ buttonPins: ['powerButtonPin', 'bladePin', 'aux2Pin'] }));
    expect(pad('bladePin').classList.contains('bad')).toBe(true);
    expect(drawing()).toContain('Data 1: Blade 1 + Aux button (problem)');
    // Both would run out of the margin beside the pad, so the drawing counts them; the tooltip names them.
    expect(pad('bladePin').querySelector('text')!.textContent).toBe('2 uses Data 1');
    expect(pad('bladePin').querySelector('title')!.textContent).toBe('Data 1 · bladePin · Blade 1 + Aux button');
  });

  it('points out the pads of the blade whose card is open', async () => {
    const s = await setup(rec({ blades: [MAIN, CRYSTAL] }));
    const quiet = (pin: string) => pad(pin).classList.contains('quiet');
    const cards = [...document.querySelectorAll<HTMLElement>('button.bcard.sum')];
    // Whichever is open when the page opens, opening the second one points out its pads and not the first's.
    await s.user.click(cards[cards.length - 1]);
    expect([quiet('blade2Pin'), quiet('bladePowerPin1')]).toEqual([false, false]);
    expect([quiet('bladePin'), quiet('bladePowerPin2')]).toEqual([true, true]);
  });
});

describe('the soldered pads', () => {
  it('are saved with the saber as they are marked, and change nothing else', async () => {
    const s = await setup(rec(withWiringConfirmation(model({ blades: [MAIN] }), true)));
    await openDialog(s.user);
    expect(under()).toContain('Nothing marked yet.');
    await mark(s.user, 'Data 1', 'LED 2', 'LED 3', 'Button 1', 'Button 2');
    expect(under()).toContain('The pads you marked fit the wiring entered here.');
    await s.user.click(done());
    expect(screen.queryByRole('dialog')).toBeNull();
    await settle();
    const m = s.lastSave();
    expect(m.solderedPads).toEqual({ board: 'V2', pads: ['bladePin', 'bladePowerPin2', 'bladePowerPin3', 'powerButtonPin', 'auxPin'] });
    expect(m.blades).toEqual([MAIN]);
    expect(wiringConfirmed(m)).toBe(true);
    expect(confirmSwitch().getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByTestId('pad-gaps')).toBeNull();
    expect(pageText()).not.toContain(GUESS);
  });

  it('point out on the page a pad the wiring does not account for, and one it uses with no solder', async () => {
    const s = await setup(rec({ solderedPads: { board: 'V2', pads: ['bladePin', 'blade2Pin', 'bladePowerPin2', 'powerButtonPin', 'auxPin', 'BATT +'] } }));
    const words = () => screen.getByTestId('pad-gaps').textContent;
    expect(words()).toContain('Data 2 has solder, but nothing in the wiring uses it.');
    expect(words()).toContain('LED 3 is in the wiring (Blade 1), but no solder is marked there.');
    expect(words()).toContain('Is the solder left from an earlier build?');
    const has = (id: string, c: string) => pad(id).classList.contains(c);
    expect([has('blade2Pin', 'gap'), has('bladePowerPin3', 'gap'), has('bladePin', 'gap'), has('BATT +', 'gap'), has('blade3Pin', 'gap')]).toEqual([true, true, false, false, false]);
    expect([has('blade2Pin', 'solder'), has('bladePowerPin3', 'solder'), has('BATT +', 'solder')]).toEqual([true, false, true]);
    expect(pad('blade2Pin').querySelector('text:last-child')!.textContent).toContain('not used');
    expect(pad('blade2Pin').querySelector('title')!.textContent).toBe('Data 2 · blade2Pin · not in the wiring · has solder');
    // In words too, for a screen reader, and so for the assistant when it reads the page.
    expect(drawing()).toContain('Marked as soldered: ');
    expect(drawing()).toMatch(/With a question mark: .*LED 3 \(in the wiring, no solder marked\).*Data 2 \(has solder, not in the wiring\)/);
    const read = readAloud(document.body);
    expect(read).toContain(`[Drawing "${drawing()}"]`);
    expect(read).toMatch(/Warning: Data 2 has solder, but nothing in the wiring uses it\./);
    // Pointing out one blade's pads does not hide a disagreement.
    await s.user.click(document.querySelector<HTMLElement>('button.bcard.sum') ?? document.body);
    expect([has('blade3Pin', 'quiet'), has('blade2Pin', 'quiet')]).toEqual([true, false]);
    // A blade put on the pad settles it.
    await s.user.click(btn('More blades'));
    expect(words()).not.toContain('Data 2 has solder');
    expect(has('blade2Pin', 'gap')).toBe(false);
  });

  it('can be any pad on the board, each with a name of its own', async () => {
    const s = await setup(rec());
    await openDialog(s.user);
    const names = within(dialog()).getAllByRole('checkbox').map((c) => c.getAttribute('aria-label'));
    expect(names).toHaveLength(30);
    expect(new Set(names).size).toBe(30);
    expect(names).toEqual(expect.arrayContaining(['BATT +', 'BATT − next to LED 1', 'BATT − next to LED 6', 'GND next to BATT +', 'Speaker +', 'RESET', 'Data 1']));
    await mark(s.user, 'Data 1', 'LED 2', 'LED 3', 'Button 1', 'Button 2', 'BATT +', 'GND next to 3.3V', 'Speaker −');
    // Power and speaker wires say nothing about the blades.
    expect(box('BATT +').getAttribute('aria-checked')).toBe('true');
    expect(box('GND next to BATT +').getAttribute('aria-checked')).toBe('false');
    expect(under()).toContain('The pads you marked fit the wiring entered here.');
  });

  it('count however fast they are clicked', async () => {
    const s = await setup(rec());
    await openDialog(s.user);
    // Both before the dialog is drawn again.
    act(() => { for (const l of ['Data 1', 'LED 2']) box(l).dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect([box('Data 1'), box('LED 2')].map((b) => b.getAttribute('aria-checked'))).toEqual(['true', 'true']);
  });

  it('mark and clear with the keyboard, and Escape closes', async () => {
    const s = await setup(rec());
    await openDialog(s.user);
    act(() => box('Data 1').focus());
    await s.user.keyboard(' ');
    expect(box('Data 1').getAttribute('aria-checked')).toBe('true');
    await s.user.keyboard('{Enter}');
    expect(box('Data 1').getAttribute('aria-checked')).toBe('false');
    await s.user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    await settle();
    expect(s.lastSave().solderedPads).toBeUndefined();
  });

  it('stay when the dialog is closed, go with Clear, and are one board’s only', async () => {
    const s = await setup(rec());
    await openDialog(s.user);
    await mark(s.user, 'Data 1', 'LED 2');
    await s.user.keyboard('{Escape}');
    await openDialog(s.user);
    expect(box('LED 2').getAttribute('aria-checked')).toBe('true');
    await s.user.click(within(dialog()).getByRole('button', { name: 'Clear' }));
    expect(box('LED 2').getAttribute('aria-checked')).toBe('false');
    await mark(s.user, 'Data 1');
    await s.user.keyboard('{Escape}');
    await s.user.click(boardButton('V3'));
    expect(screen.queryByTestId('pad-gaps')).toBeNull();
    await openDialog(s.user);
    expect(box('Data 1').getAttribute('aria-checked')).toBe('false');
    await s.user.keyboard('{Escape}');
    await s.user.click(boardButton('V2'));
    await openDialog(s.user);
    expect(box('Data 1').getAttribute('aria-checked')).toBe('true');
  });

  it('keep their marks when the board is turned over, with left and right swapped', async () => {
    const s = await setup(rec());
    await openDialog(s.user);
    await mark(s.user, 'Data 1');
    // The plate's place is what the owner matches with the board in hand.
    const x = (label: string) => Number(box(label).querySelector('.plate')!.getAttribute('x'));
    const front = { data: x('Data 1'), button: x('Button 2') };
    expect(front.data).toBeLessThan(front.button);
    // The parts drawn say which side it is: the buttons and connector on one, the card in its slot on the other.
    const parts = () => [...dialog().querySelectorAll('.bpads > text, .bpads > g:not(.bpad) > text')].map((t) => t.textContent);
    expect(parts()).toEqual(['FET', 'FET', 'FET', 'BOOT', 'RESET', 'USB']);
    await s.user.click(within(dialog()).getByRole('radio', { name: 'SD card side' }));
    expect(parts()).toEqual(['FET', 'FET', 'FET', 'by Fredrik Hubinette', 'SD CARD']);
    expect(x('Data 1')).toBe(front.button);
    expect(x('Button 2')).toBe(front.data);
    expect(box('Data 1').getAttribute('aria-checked')).toBe('true');
  });
});

describe('the guess', () => {
  const PADS = ['Data 1', 'LED 2', 'LED 3', 'Data 2', 'LED 1', 'Button 1'];

  it('is offered as a guess, only when it differs from the wiring here', async () => {
    const s = await setup(rec());
    await openDialog(s.user);
    expect(use()).toBeNull();
    await mark(s.user, 'Data 1');
    expect(result().textContent).toContain('no LED pad is free to power it');
    expect(use()).toBeNull();
    await mark(s.user, ...PADS.slice(1));
    // Pads by the names printed on the board, not by their names in a config.
    expect(result().textContent).toContain('Wiring that would fitGuess');
    expect(result().textContent).toContain('Main blade132 px · Data 1 · LED 2 + LED 3');
    expect(result().textContent).toContain('Accent1 px · Data 2 · LED 1');
    expect(result().textContent).toContain('ButtonsPower on Button 1');
    expect(result().textContent).toContain('This wiring is a guess from where the solder is; nothing was read from the saber.');
    expect(result().textContent).toContain('A wrong pin can damage the board, so check every pin with your installer if you can.');
    expect(use()!.disabled).toBe(false);
    // The page keeps its own wiring until the guess is used.
    await s.user.click(within(dialog()).getByRole('button', { name: 'Keep my wiring' }));
    await settle();
    expect(s.lastSave().blades).toEqual([MAIN]);
    expect(drawing()).not.toContain('Data 2: ');
    expect(pageText()).not.toContain(GUESS);
  });

  it('settles what is said under the board, except for pads the guess leaves out too', async () => {
    const s = await setup(rec());
    await openDialog(s.user);
    // Not enough for a guess yet, so the marks are compared with the wiring here.
    await mark(s.user, 'Data 2');
    expect(under()).toContain('Data 2 has solder, but nothing in the wiring uses it.');
    await mark(s.user, 'Data 1', 'Data 3', 'LED 1', 'LED 2', 'LED 3', 'LED 4', 'Button 1', 'BATT +');
    expect(under()).toBe('The guess accounts for every pad you marked.Not in the wiring entered here: Data 2, Data 3, LED 1 and LED 4.In the wiring entered here, with no solder marked: Button 2.');
    await mark(s.user, 'RX');
    expect(under()).toContain('RX has solder, but nothing in the guess uses it.');
    expect(under()).not.toContain('accounts for every pad');
    expect(under()).not.toContain('Data 2 has solder');
    // The wiring itself is still without them, and the page says so.
    await s.user.click(within(dialog()).getByRole('button', { name: 'Keep my wiring' }));
    expect(screen.getByTestId('pad-gaps').textContent).toContain('Data 2 and Data 3 have solder, but nothing in the wiring uses them.');
    await openDialog(s.user);
    await s.user.click(use()!);
    expect(screen.getByTestId('pad-gaps').textContent).not.toContain('Data 2');
  });

  it('asks about what the pads cannot show, and follows the answers', async () => {
    const s = await setup(rec());
    await openDialog(s.user);
    await mark(s.user, ...PADS);
    const asked = within(dialog()).getByRole('group', { name: 'What the pads cannot show' });
    await s.user.click(within(asked).getByRole('combobox', { name: 'The strip on Data 2 is' }));
    await s.user.click(screen.getByRole('option', { name: 'Side blade' }));
    expect(result().textContent).toContain('Side blade40 px · Data 2 · LED 1');
    await s.user.click(within(asked).getByRole('combobox', { name: 'Chained on the Data 1 wire' }));
    await s.user.click(screen.getByRole('option', { name: 'Crystal chamber' }));
    expect(result().textContent).toContain('Crystal chamber1 px · continues Blade 1\'s wire');
    // Kept while the page is open.
    await s.user.keyboard('{Escape}');
    await openDialog(s.user);
    expect(result().textContent).toContain('Side blade40 px');
    await s.user.click(use()!);
    await settle();
    expect(s.lastSave().blades.map((b) => b.role)).toEqual(['main', 'side', 'crystal']);
  });

  it('is saved unconfirmed, and called a guess on the page, also later, until the owner has checked it', async () => {
    const s = await setup(rec(withWiringConfirmation(model({ blades: [MAIN] }), true)));
    expect(confirmSwitch().getAttribute('aria-checked')).toBe('true');
    await openDialog(s.user);
    await mark(s.user, ...PADS);
    await s.user.click(use()!);
    expect(screen.queryByRole('dialog')).toBeNull();
    await settle();
    const m = s.lastSave();
    expect(m.buttons).toBe(1);
    expect(m.blades).toHaveLength(2);
    expect(m.blades[0]).toEqual(MAIN);
    expect(m.blades[1]).toMatchObject({ role: 'accent', type: 'pixel', wiring: { kind: 'own', dataPin: 'blade2Pin', powerPins: ['bladePowerPin1'] } });
    expect(m.solderedPads?.guessed).toBe(true);
    expect(wiringConfirmed(m)).toBe(false);
    expect(confirmSwitch().getAttribute('aria-checked')).toBe('false');
    expect(pageText()).toContain(GUESS);
    expect(screen.queryByTestId('pad-gaps')).toBeNull();
    expect(drawing()).toContain('Data 2: Blade 2');
    cleanup();
    const later = await setup(rec(m));
    expect(pageText()).toContain(GUESS);
    await later.user.click(confirmSwitch());
    await settle();
    expect(wiringConfirmed(later.lastSave())).toBe(true);
    expect(later.lastSave().solderedPads).toEqual({ board: 'V2', pads: m.solderedPads!.pads });
    expect(pageText()).not.toContain(GUESS);
  });

  it('cannot be used while the saber is busy', async () => {
    const s = await setup(rec(), { plugged: true, busy: true });
    await openDialog(s.user);
    await mark(s.user, 'Data 2', 'LED 1');
    await waitFor(() => expect(result().textContent).toContain('Main blade'));
    expect(use()!.disabled).toBe(true);
  });
});
