// @vitest-environment jsdom
// The hardware editor (HardwareEditor in Hardware.tsx), Wiring's blade cards and pin table: how many blades, what each
// is and is built from, its pins, the pin table's verdict, and blade swapping. Rendered on its own in a wrapper that
// keeps the blades in state. Written from the help page (wiring.md) and hardwareModel.ts.
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { BladeVariant, BoardModel, ModelBlade } from '@hiltwright/core';
import { HardwareEditor } from '../../src/renderer/src/Hardware';
import { ROLE_META, bladeSummary, pinTable, withBladeCount, withKind } from '../../src/renderer/src/hardwareModel';
import { MAIN } from './installScreens.harness';

beforeEach(() => {
  HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as never;
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

const px = (id: string, role: ModelBlade['role'], dataPin: string, power: string[], pixels = 10): ModelBlade => ({ id, role, type: 'pixel', pixels, order: 'GRB', extra: [], leds: [], parallel: 1, wiring: { kind: 'own', dataPin, powerPins: power } });
const CRYSTAL = px('b2', 'crystal', 'blade2Pin', ['bladePowerPin1'], 1);
const ACCENT = withKind({ ...px('b3', 'accent', 'blade3Pin', ['bladePowerPin4']) }, 'single', 'V2');

interface Swap { variants: BladeVariant[]; onVariants: (v: BladeVariant[]) => void; measure: () => Promise<number | null>; measureBlocked: string | null }
/** `detected`: the pixel counts the board reported, as the saber's info has them (empty: none). */
interface Opts { blades?: ModelBlade[]; board?: BoardModel; detected?: number[]; locked?: boolean; swap?: Partial<Swap>; boardKnown?: boolean; buttonPins?: string[]; settings?: Map<string, string> }

function setup(o: Opts = {}) {
  const onChange = vi.fn();
  const onVariants = vi.fn();
  let variantsNow: BladeVariant[] = o.swap?.variants ?? [];
  function Wrapper() {
    const [blades, setBlades] = useState<ModelBlade[]>(o.blades ?? [MAIN]);
    const [variants, setVariants] = useState<BladeVariant[]>(variantsNow);
    const swap = o.swap ? { measure: vi.fn(async () => null), measureBlocked: null, ...o.swap, variants, onVariants: (v: BladeVariant[]) => { onVariants(v); variantsNow = v; setVariants(v); } } : undefined;
    return <HardwareEditor blades={blades} board={o.board ?? 'V2'} boardKnown={o.boardKnown} buttonPins={o.buttonPins} settings={o.settings} detected={o.detected ?? []} locked={o.locked ?? false} onChange={(b: ModelBlade[]) => { onChange(b); setBlades(b); }} {...(swap ? { swap } : {})} />;
  }
  render(<Wrapper />);
  const last = (): ModelBlade[] => onChange.mock.calls[onChange.mock.calls.length - 1][0];
  return { onChange, onVariants, last, user: userEvent.setup(), variants: () => variantsNow };
}

const btn = (name: string | RegExp) => screen.getByRole('button', { name });
const qbtn = (name: string | RegExp) => screen.queryByRole('button', { name });
const isDisabled = (el: HTMLElement) => (el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true';
const checked = (el: HTMLElement) => (el as HTMLInputElement).checked || el.getAttribute('aria-checked') === 'true';
const text = () => (document.body.textContent ?? '').replace(/\s+/g, ' ');
const countGroup = () => screen.getByRole('group', { name: 'Number of blades' });
const choiceIn = (group: string, name: string) => within(screen.getByRole('radiogroup', { name: group })).getAllByRole('radio').find((r) => (r.textContent ?? '').trim().startsWith(name) || (r.getAttribute('aria-label') ?? '').startsWith(name))!;

// ---------------------------------------------------------------------------------------------------------------------

describe('the number of blades', () => {
  it('adds the next role on free pins and opens its card', async () => {
    const s = setup();
    await s.user.click(within(countGroup()).getByRole('button', { name: 'More blades' }));
    expect(s.last()).toEqual(withBladeCount([MAIN], 2, 'V2'));
    expect(s.last()[1].role).toBe('crystal');
    expect(btn('Collapse')).toBeTruthy();
    expect(checked(choiceIn('Role', ROLE_META.crystal.label))).toBe(true);
  });

  it('adds main, then crystal, then accent', async () => {
    const s = setup({ blades: [CRYSTAL] });
    await s.user.click(btn('More blades'));
    expect(s.last()[1].role).toBe('main');
    await s.user.click(btn('More blades'));
    expect(s.last()[2].role).toBe('accent');
  });

  it('removes blades from the end', async () => {
    const s = setup({ blades: [MAIN, CRYSTAL, ACCENT] });
    await s.user.click(btn('Fewer blades'));
    expect(s.last()).toEqual([MAIN, CRYSTAL]);
  });

  it('goes from 1 to 8 blades, its buttons off at the ends', async () => {
    const s = setup();
    expect(isDisabled(btn('Fewer blades'))).toBe(true);
    for (let i = 0; i < 7; i++) await s.user.click(btn('More blades'));
    expect(s.last()).toHaveLength(8);
    expect(isDisabled(btn('More blades'))).toBe(true);
    expect(isDisabled(btn('Fewer blades'))).toBe(false);
  });

  it('is off when locked', () => {
    setup({ blades: [MAIN, CRYSTAL], locked: true });
    expect(isDisabled(btn('More blades'))).toBe(true);
    expect(isDisabled(btn('Fewer blades'))).toBe(true);
  });

  it('says what the board reported', () => {
    setup({ detected: [140, 2] });
    expect(text()).toContain('The board reported 2 pixel strips (140, 2 px).');
  });

  it('says nothing of the board without a reading', () => {
    setup();
    expect(text()).not.toContain('The board reported');
  });
});

// ---------------------------------------------------------------------------------------------------------------------

describe('blade rows', () => {
  it('shows each closed blade as a button with its number, role and summary', () => {
    setup({ blades: [MAIN, CRYSTAL] });
    const rows = screen.getAllByRole('button').filter((b) => b.getAttribute('aria-expanded') === 'false');
    expect(rows.length).toBeGreaterThanOrEqual(2);
    const all = rows.map((r) => r.textContent ?? '').join(' | ');
    expect(all).toContain(ROLE_META.main.label);
    expect(all).toContain(ROLE_META.crystal.label);
    expect(all).toContain(bladeSummary([MAIN, CRYSTAL], MAIN, 'V2'));
    expect(all).toContain(bladeSummary([MAIN, CRYSTAL], CRYSTAL, 'V2'));
  });

  it('shows the pin table\'s problem for a blade in place of its summary', () => {
    // A problem of this blade alone: it has no pixel count.
    const empty = px('b2', 'crystal', 'blade2Pin', ['bladePowerPin1'], 0);
    setup({ blades: [MAIN, empty] });
    const problems = pinTable([MAIN, empty], 'V2').problems;
    expect(problems).toEqual([expect.stringContaining('Blade 2')]);
    const rows = screen.getAllByRole('button').filter((b) => b.getAttribute('aria-expanded') === 'false');
    const second = rows.find((r) => (r.textContent ?? '').includes(ROLE_META.crystal.label))!;
    expect((second.textContent ?? '') + (second.getAttribute('title') ?? '')).toContain(problems[0]);
    expect(rows.find((r) => (r.textContent ?? '').includes(ROLE_META.main.label))!.textContent).toContain(bladeSummary([MAIN, empty], MAIN, 'V2'));
  });

  it('opens a card from its row, and collapses it', async () => {
    const s = setup({ blades: [MAIN, CRYSTAL] });
    const row = screen.getAllByRole('button').filter((b) => b.getAttribute('aria-expanded') === 'false').find((b) => (b.textContent ?? '').includes(ROLE_META.crystal.label))!;
    await s.user.click(row);
    expect(btn('Collapse')).toBeTruthy();
    expect(checked(choiceIn('Role', ROLE_META.crystal.label))).toBe(true);
    await s.user.click(btn('Collapse'));
    expect(qbtn('Collapse')).toBeNull();
  });

  async function open(s: ReturnType<typeof setup>, label: string) {
    const row = screen.getAllByRole('button').filter((b) => b.getAttribute('aria-expanded') === 'false').find((b) => (b.textContent ?? '').includes(label))!;
    await s.user.click(row);
  }

  it('removes an open blade', async () => {
    const s = setup({ blades: [MAIN, CRYSTAL] });
    await open(s, ROLE_META.crystal.label);
    await s.user.click(btn('Remove'));
    expect(s.last()).toEqual([MAIN]);
  });

  it('offers no Remove with one blade, or when locked', async () => {
    const s = setup();
    await open(s, ROLE_META.main.label);
    expect(qbtn('Remove')).toBeNull();
    cleanup();
    const t = setup({ blades: [MAIN, CRYSTAL], locked: true });
    await open(t, ROLE_META.crystal.label);
    expect(qbtn('Remove') === null || isDisabled(btn('Remove'))).toBe(true);
  });

  it('gives a blade that continued a removed one a data line of its own', async () => {
    const chained: ModelBlade = { ...px('b2', 'side', 'blade2Pin', ['bladePowerPin4'], 20), order: '', wiring: { kind: 'chain', after: 'b1' } };
    const s = setup({ blades: [MAIN, chained] });
    await open(s, ROLE_META.main.label);
    await s.user.click(btn('Remove'));
    expect(s.last()).toHaveLength(1);
    expect(s.last()[0].id).toBe('b2');
    expect(s.last()[0].wiring.kind).toBe('own');
  });

  it('keeps a blade on the strip when the removed one was itself a continuation', async () => {
    const mid: ModelBlade = { ...px('b2', 'side', 'blade2Pin', ['bladePowerPin4'], 20), order: '', wiring: { kind: 'chain', after: 'b1' } };
    const tail: ModelBlade = { ...px('b3', 'side', 'blade3Pin', ['bladePowerPin5'], 20), order: '', wiring: { kind: 'chain', after: 'b2' } };
    const s = setup({ blades: [MAIN, mid, tail] });
    await open(s, 'continues Blade 1');
    await s.user.click(btn('Remove'));
    const left = s.last();
    expect(left.map((b) => b.id)).toEqual(['b1', 'b3']);
    expect(left[1].wiring).toEqual({ kind: 'chain', after: 'b1' });
  });
});

// ---------------------------------------------------------------------------------------------------------------------

describe('what a blade is and is built from', () => {
  async function openFirst(s: ReturnType<typeof setup>) {
    const row = screen.getAllByRole('button').filter((b) => b.getAttribute('aria-expanded') === 'false')[0];
    await s.user.click(row);
  }

  it('offers the five roles', async () => {
    const s = setup();
    await openFirst(s);
    const roles = within(screen.getByRole('radiogroup', { name: 'Role' })).getAllByRole('radio').map((r) => r.textContent ?? '');
    for (const m of Object.values(ROLE_META)) expect(roles.some((t) => t.includes(m.label))).toBe(true);
    expect(roles).toHaveLength(5);
  });

  it('offers the three kinds a lit blade can be built from', async () => {
    const s = setup();
    await openFirst(s);
    const kinds = within(screen.getByRole('radiogroup', { name: 'Type' })).getAllByRole('radio').map((r) => (r.textContent ?? '').trim());
    expect(kinds.map((k) => k.replace(/\s.*$/, ''))).toEqual(['Pixel', 'Single', 'Star']);
    expect(kinds.join('|')).toMatch(/Pixel strip.*Single LED.*Star LED/);
  });

  it('changes what a blade is built from as withKind does', async () => {
    const s = setup();
    await openFirst(s);
    await s.user.click(choiceIn('Type', 'Star LED'));
    expect(s.last()[0]).toEqual(withKind(MAIN, 'star', 'V2', []));
  });

  it('has no Built from for a motor', async () => {
    const s = setup({ blades: [MAIN, CRYSTAL] });
    const row = screen.getAllByRole('button').filter((b) => b.getAttribute('aria-expanded') === 'false').find((b) => (b.textContent ?? '').includes(ROLE_META.crystal.label))!;
    await s.user.click(row);
    await s.user.click(choiceIn('Role', ROLE_META.motor.label));
    expect(s.last()[1].role).toBe('motor');
    expect(screen.queryByRole('radiogroup', { name: 'Type' })).toBeNull();
  });

  it('shows a pixel strip\'s count, colour order and parallel strips', async () => {
    const s = setup();
    await openFirst(s);
    expect(screen.getByLabelText('Pixel count')).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Colour order' })).toBeTruthy();
    expect(screen.getByLabelText('Strips wired in parallel on this data line')).toBeTruthy();
  });

  it('offers own data line or continuing another blade\'s wire, with a hint each', async () => {
    const s = setup({ blades: [MAIN, CRYSTAL] });
    await openFirst(s);
    const own = screen.getByRole('radio', { name: /^Own data line/ });
    const cont = screen.getByRole('radio', { name: /^Continues another blade[’']s wire/ });
    expect(checked(own)).toBe(true);
    expect(isDisabled(cont)).toBe(false);
  });

  it('cannot continue another blade\'s wire with no other pixel blade on its own line', async () => {
    const s = setup({ blades: [MAIN, ACCENT] });
    await openFirst(s);
    expect(isDisabled(screen.getByRole('radio', { name: /^Continues another blade[’']s wire/ }))).toBe(true);
    expect(text()).toContain('Needs another pixel blade on its own data line.');
  });

  it('shows the data pin and power pins of a blade on its own line, keeping the last power pin on', async () => {
    const one = px('b1', 'main', 'bladePin', ['bladePowerPin2'], 132);
    const s = setup({ blades: [one] });
    await openFirst(s);
    expect(screen.getByRole('combobox', { name: 'Data pin' })).toBeTruthy();
    const pressed = screen.getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'true');
    expect(pressed).toHaveLength(1);
    // The only power pin on cannot be turned off.
    if (!isDisabled(pressed[0])) {
      await s.user.click(pressed[0]);
      expect(s.onChange.mock.calls.every((c) => (c[0] as ModelBlade[])[0].wiring.kind !== 'own' || ((c[0] as ModelBlade[])[0].wiring as { powerPins: string[] }).powerPins.length > 0)).toBe(true);
    }
    const off = screen.getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'false')[0];
    await s.user.click(off);
    expect((s.last()[0].wiring as { powerPins: string[] }).powerPins).toHaveLength(2);
  });

  it('shows what a continuing blade continues, and lets it run reversed', async () => {
    const chained: ModelBlade = { ...px('b2', 'side', 'blade2Pin', ['bladePowerPin4'], 20), order: '', wiring: { kind: 'chain', after: 'b1' } };
    const s = setup({ blades: [MAIN, chained] });
    const row = screen.getAllByRole('button').filter((b) => b.getAttribute('aria-expanded') === 'false').find((b) => (b.textContent ?? '').includes('continues Blade 1'))!;
    await s.user.click(row);
    expect(screen.getByRole('combobox', { name: 'Continues after' })).toBeTruthy();
    expect(isDisabled(screen.getByRole('combobox', { name: 'Colour order' }))).toBe(true);
    const rev = screen.getByRole('switch', { name: /reversed/ });
    await s.user.click(rev);
    expect(s.last()[1].wiring).toMatchObject({ kind: 'chain', after: 'b1', reverse: true });
  });

  it('shows a power pin for a single LED and three for a star LED', async () => {
    const star = withKind(px('b2', 'accent', 'blade2Pin', ['bladePowerPin4']), 'star', 'V2', ['bladePowerPin2', 'bladePowerPin3']);
    const s = setup({ blades: [MAIN, ACCENT, star] });
    const rows = () => screen.getAllByRole('button').filter((b) => b.getAttribute('aria-expanded') === 'false');
    await s.user.click(rows()[1]);
    expect(screen.getByRole('combobox', { name: 'Power pin' })).toBeTruthy();
    await s.user.click(btn('Collapse'));
    await s.user.click(rows()[2]);
    for (const c of ['Red', 'Green', 'Blue']) expect(screen.getByRole('combobox', { name: `${c} power pin` })).toBeTruthy();
  });

  it('turns every control off when locked', async () => {
    const s = setup({ blades: [MAIN, CRYSTAL], locked: true });
    await openFirst(s);
    for (const r of within(screen.getByRole('radiogroup', { name: 'Role' })).getAllByRole('radio')) expect(isDisabled(r)).toBe(true);
    for (const r of within(screen.getByRole('radiogroup', { name: 'Type' })).getAllByRole('radio')) expect(isDisabled(r)).toBe(true);
    expect(isDisabled(screen.getByRole('combobox', { name: 'Data pin' }))).toBe(true);
    expect(isDisabled(screen.getByRole('combobox', { name: 'Colour order' }))).toBe(true);
    expect((screen.getByLabelText('Pixel count') as HTMLInputElement).disabled).toBe(true);
    await s.user.click(choiceIn('Role', ROLE_META.side.label));
    expect(s.onChange).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------------------------------------------------

describe('the blade pins', () => {
  const pins = () => screen.getByRole('complementary', { name: 'Blade pins' });

  it('has a line for each pin in use, the rest named together, and says No conflicts for valid wiring', () => {
    setup({ blades: [MAIN, CRYSTAL] });
    expect(pins().textContent).toContain('No conflicts');
    expect([...pins().querySelectorAll('.pin')].map((e) => e.textContent)).toEqual(['bladePinBlade 1', 'blade2PinBlade 2', 'LED 1Blade 2', 'LED 2Blade 1', 'LED 3Blade 1']);
    expect(pins().textContent).toContain('Not in use: blade3Pin, blade4Pin, LED 4 to 6.');
  });

  it('follows the board it is given', () => {
    setup({ board: 'V3' });
    expect(pins().textContent).toContain('Not in use: blade2Pin, blade3Pin, blade4Pin, LED 1, LED 4 to 6, Free 1 to 3.');
  });

  it('says nothing of unused pins until the board is chosen', () => {
    setup({ boardKnown: false });
    expect(pins().textContent).toContain('bladePin');
    expect(pins().textContent).not.toContain('Not in use');
  });

  it('counts a pin a button or an installer’s setting holds as in use, and a button on a blade’s pin as a problem', () => {
    setup({ board: 'V3', buttonPins: ['blade6Pin', 'bladePin'], settings: new Map([['blade7Pin', 'Blade detect']]) });
    expect([...pins().querySelectorAll('.pin')].map((e) => e.textContent)).toEqual(['bladePinBlade 1 + Aux button', 'blade6PinPower button', 'blade7PinBlade detect', 'LED 2Blade 1', 'LED 3Blade 1']);
    expect(pins().textContent).toContain('1 problem');
    expect(pins().textContent).toContain('LED 4 to 6, Free 1.');
  });

  it('says Shared power when two blades share a power pin', () => {
    const shared = px('b2', 'crystal', 'blade2Pin', ['bladePowerPin2'], 1);
    setup({ blades: [MAIN, shared] });
    expect(pinTable([MAIN, shared], 'V2').shared.length).toBeGreaterThan(0);
    expect(text()).toContain('Shared power');
  });

  it('counts the problems and lists each one', () => {
    const clash = px('b2', 'crystal', 'bladePin', ['bladePowerPin1'], 1);
    setup({ blades: [MAIN, clash] });
    const problems = pinTable([MAIN, clash], 'V2').problems;
    expect(text()).toMatch(new RegExp(`${problems.length} problems?`));
    for (const p of problems) expect(text()).toContain(p);
    expect(text()).not.toContain('No conflicts');
  });

  it('says one blade must be the main blade when none is', () => {
    setup({ blades: [CRYSTAL] });
    expect(text()).toContain('One blade must be the main blade.');
  });
});

// ---------------------------------------------------------------------------------------------------------------------

describe('blade swapping', () => {
  it('offers nothing about swapping without the swap option', () => {
    setup();
    expect(screen.queryByRole('switch', { name: 'Do you swap blades on this saber?' })).toBeNull();
  });

  it('asks whether blades are swapped on the main pixel blade', async () => {
    const s = setup({ swap: {} });
    const row = screen.getAllByRole('button').filter((b) => b.getAttribute('aria-expanded') === 'false')[0];
    await s.user.click(row);
    expect(screen.getByRole('switch', { name: 'Do you swap blades on this saber?' })).toBeTruthy();
  });

  it('adds, names, measures and removes swapped blades, telling onVariants each time', async () => {
    const measure = vi.fn(async () => 1500);
    const s = setup({ swap: { measure, variants: [{ id: 'v1', name: 'Long', pixels: 132, ohms: null }] } });
    await s.user.click(screen.getAllByRole('button').filter((b) => b.getAttribute('aria-expanded') === 'false')[0]);
    expect(text()).toContain('ID not measured yet');
    await s.user.click(btn('Add a blade'));
    expect(s.onVariants).toHaveBeenCalledTimes(1);
    expect(s.variants()).toHaveLength(2);
    await s.user.click(screen.getAllByRole('button', { name: /^Measure/ })[0]);
    expect(measure).toHaveBeenCalled();
    expect(s.variants()[0].ohms).toBe(1500);
    expect(text()).toContain('ID 1.5 kΩ');
    await s.user.click(btn('Remove Long'));
    expect(s.variants().map((v) => v.name)).not.toContain('Long');
  });

  it('leaves a blade unmeasured when measuring gives nothing', async () => {
    const s = setup({ swap: { measure: vi.fn(async () => null), variants: [{ id: 'v1', name: 'Long', pixels: 132, ohms: null }] } });
    await s.user.click(screen.getAllByRole('button').filter((b) => b.getAttribute('aria-expanded') === 'false')[0]);
    await s.user.click(screen.getAllByRole('button', { name: /^Measure/ })[0]);
    expect(s.variants()[0].ohms).toBeNull();
    expect(text()).toContain('ID not measured yet');
  });

  it('turns Measure off with the reason it cannot measure', async () => {
    const s = setup({ swap: { measureBlocked: 'Plug the saber in to measure.', variants: [{ id: 'v1', name: 'Long', pixels: 132, ohms: null }] } });
    await s.user.click(screen.getAllByRole('button').filter((b) => b.getAttribute('aria-expanded') === 'false')[0]);
    expect(isDisabled(screen.getAllByRole('button', { name: /^Measure/ })[0])).toBe(true);
    expect(text()).toContain('Plug the saber in to measure.');
  });
});
