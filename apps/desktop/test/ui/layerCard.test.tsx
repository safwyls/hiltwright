// @vitest-environment jsdom
// The layer card of the Full style editor (LayerCardView): a layer read as What it paints, Where on the blade and When,
// with its header and footer, the colour (ColourControl), the transitions (TrControl), template cards slot by slot,
// pairs on a card, and the saber posed while a Where number is touched. The reading and rewriting is core's
// layerCard.ts; these tests check that the card calls it right and hands back the node it gives.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ComponentProps } from 'react';
import {
  CATALOGUE, EFFECT_VALUES, LOCKUP_VALUES, TR_CHOICES, at, defaultFor, describeComposed, layerCue, parseStyle, printStyle, readBase, readLayer,
  setAt, setParam, setShape, setStrength, setWhen, trNode, trView, unlockPair, waveSize, waveWidth, type Cue, type Node, type Words,
  rgbTemplate, swatchToLed,
} from '@hiltwright/core';
import { ColourControl, LayerCardView, TrControl } from '../../src/renderer/src/LayerCard';
import { COLOR_ARGS, colourName, describe as describeEntry, friendly, friendlyEnum } from '../../src/renderer/src/treeWords';
import { PATTERNS, makePattern } from '../../src/renderer/src/patterns';

afterEach(cleanup);
beforeAll(() => { Element.prototype.scrollIntoView = vi.fn(); });
let writeText: ReturnType<typeof vi.fn>;
const stubClipboard = () => {
  writeText = vi.fn(() => Promise.resolve());
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
};
beforeEach(stubClipboard);

// ---- example layers ----
const SPOT = 'AlphaL<Red,Bump<Int<16384>,Int<8000>>>';
const TIP = 'AlphaL<Orange,SmoothStep<Int<29000>,Int<2000>>>';
const HILT = 'AlphaL<Red,SmoothStep<Int<6000>,Int<-2000>>>';
const SEE_THROUGH = 'AlphaL<White,Int<16384>>';
const FORCE = 'TransitionEffectL<TrConcat<TrInstant,White,TrFade<300>>,EFFECT_FORCE>';
const lockupOf = (type: string) => `LockupTrL<AlphaL<White,Bump<Int<16384>,Int<8000>>>,TrInstant,TrFade<100>,SaberBase::LOCKUP_${type}>`;
const effectOf = (effect: string) => `TransitionEffectL<TrConcat<TrInstant,White,TrFade<300>>,${effect}>`;
const LOCKUP_SPOT = 'LockupTrL<AlphaL<White,Bump<Scale<BladeAngle<>,Int<26000>,Int<6000>>,Scale<SwingSpeed<100>,Int<9000>,Int<14000>>>>,TrInstant,TrFade<100>,SaberBase::LOCKUP_NORMAL>';
const INOUT = 'InOutTrL<TrWipe<300>,TrWipeIn<500>>';

type CardProps = ComponentProps<typeof LayerCardView>;
type HarnessProps = { start: string; base?: boolean; seen?: (n: Node) => void } & Partial<Omit<CardProps, 'layer' | 'card' | 'cue'>>;

/** A card that keeps the layer it is given back, as the editor does. */
function Card({ start, base, seen, onChange, ...rest }: HarnessProps) {
  const [layer, setLayer] = useState(() => parseStyle(start));
  const [name, setName] = useState('');
  const card = base ? readBase(layer) : readLayer(layer);
  return (
    <LayerCardView layer={layer} card={card} cue={layerCue(layer, card)} base={base} name={name} defaultName="My layer"
      onName={setName} onCue={() => undefined}
      onChange={(n) => { setLayer(n); seen?.(n); onChange?.(n); }} {...rest} />
  );
}

const last = (fn: ReturnType<typeof vi.fn>): string => printStyle(fn.mock.calls.at(-1)![0] as Node);
const text = () => document.body.textContent ?? '';
const plain = (w: Words) => w.map((x) => (typeof x === 'string' ? x : x.b)).join('');
const composed = (s: string) => { const layer = parseStyle(s); const card = readLayer(layer); if (card.form !== 'composed') throw new Error(`${s} is not composed`); return { layer, card }; };
const template = (s: string) => { const layer = parseStyle(s); const card = readLayer(layer); if (card.form !== 'template') throw new Error(`${s} is not a template`); return { layer, card }; };
const combo = (name: string | RegExp) => screen.getByRole('combobox', { name });
const slider = (name: string | RegExp) => screen.getByRole('slider', { name }) as HTMLInputElement;
const colourInput = (name = 'Colour') => screen.getByLabelText(name, { selector: 'input' }) as HTMLInputElement;
const liveSwitch = () => screen.getByRole('switch', { name: 'Changeable on Presets without a rebuild' });
const isOn = (el: HTMLElement) => (el as HTMLInputElement).checked === true || el.getAttribute('aria-checked') === 'true';
async function choose(user: ReturnType<typeof userEvent.setup>, box: string | RegExp, option: string | RegExp) {
  await user.click(combo(box));
  await user.click(screen.getAllByRole('option', { name: option })[0]);
}

// ---------------- the header and footer ----------------

describe('the header and footer', () => {
  it('shows the layer\'s name with the default name as placeholder, and reports what is typed', () => {
    const onName = vi.fn();
    render(<Card start={SPOT} name="Glow" defaultName="Red spot" onName={onName} />);
    const box = screen.getByRole('textbox', { name: 'Layer name' }) as HTMLInputElement;
    expect(box.value).toBe('Glow');
    expect(box.placeholder).toBe('Red spot');
    fireEvent.change(box, { target: { value: 'Big glow' } });
    expect(onName).toHaveBeenLastCalledWith('Big glow');
  });

  it('has "Trigger" on an effect layer, calling onCue with its cue', async () => {
    const user = userEvent.setup();
    const onCue = vi.fn();
    render(<Card start={FORCE} onCue={onCue} />);
    await user.click(screen.getByRole('button', { name: 'Trigger' }));
    expect(onCue).toHaveBeenCalledWith({ effect: 'EFFECT_FORCE' });
    expect(screen.queryByRole('button', { name: 'Hold it' })).toBeNull();
  });

  it('has "Hold it" on a lockup layer, calling onCue with its cue', async () => {
    const user = userEvent.setup();
    const onCue = vi.fn();
    render(<Card start={LOCKUP_SPOT} onCue={onCue} />);
    await user.click(screen.getByRole('button', { name: 'Hold it' }));
    expect(onCue).toHaveBeenCalledWith({ lockup: 'normal' });
    expect(screen.queryByRole('button', { name: 'Trigger' })).toBeNull();
  });

  it('has the cue buttons on template effect layers too', async () => {
    const user = userEvent.setup();
    const onCue = vi.fn();
    const { unmount } = render(<Card start="ResponsiveClashL<White>" onCue={onCue} />);
    await user.click(screen.getByRole('button', { name: 'Trigger' }));
    expect(onCue).toHaveBeenLastCalledWith({ effect: 'EFFECT_CLASH' });
    unmount();
    render(<Card start="ResponsiveDragL<White>" onCue={onCue} />);
    await user.click(screen.getByRole('button', { name: 'Hold it' }));
    expect(onCue).toHaveBeenLastCalledWith({ lockup: 'drag' });
  });

  it('has neither cue button on a layer that is always on', () => {
    render(<Card start={SPOT} />);
    expect(screen.queryByRole('button', { name: 'Trigger' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Hold it' })).toBeNull();
  });

  it('hides the layer in the preview, showing whether it is hidden', async () => {
    const user = userEvent.setup();
    const onHidden = vi.fn();
    const { rerender } = render(<Card start={SPOT} hidden={false} onHidden={onHidden} />);
    const hide = screen.getByRole('button', { name: 'Hide it in the preview' });
    expect(hide.getAttribute('aria-pressed')).toBe('false');
    await user.click(hide);
    expect(onHidden).toHaveBeenCalledTimes(1);
    rerender(<Card start={SPOT} hidden onHidden={onHidden} />);
    const show = screen.getByRole('button', { name: 'Hidden in the preview: show it' });
    expect(show.getAttribute('aria-pressed')).toBe('true');
    await user.click(show);
    expect(onHidden).toHaveBeenCalledTimes(2);
  });

  it('moves up with onMove(1) and down with onMove(-1)', async () => {
    const user = userEvent.setup();
    const onMove = vi.fn();
    render(<Card start={SPOT} onMove={onMove} canUp canDown />);
    await user.click(screen.getByRole('button', { name: 'Move up the stack' }));
    expect(onMove).toHaveBeenLastCalledWith(1);
    await user.click(screen.getByRole('button', { name: 'Move down the stack' }));
    expect(onMove).toHaveBeenLastCalledWith(-1);
  });

  it('disables the move buttons by canUp and canDown', () => {
    const { rerender } = render(<Card start={SPOT} onMove={() => undefined} canUp={false} canDown />);
    expect((screen.getByRole('button', { name: 'Move up the stack' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Move down the stack' }) as HTMLButtonElement).disabled).toBe(false);
    rerender(<Card start={SPOT} onMove={() => undefined} canUp canDown={false} />);
    expect((screen.getByRole('button', { name: 'Move up the stack' }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole('button', { name: 'Move down the stack' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('duplicates and removes the layer', async () => {
    const user = userEvent.setup();
    const onDuplicate = vi.fn(); const onRemove = vi.fn();
    render(<Card start={SPOT} onDuplicate={onDuplicate} onRemove={onRemove} />);
    await user.click(screen.getByRole('button', { name: 'Duplicate this layer' }));
    expect(onDuplicate).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Remove this layer' }));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it('has no hide, move, duplicate or remove buttons without their handlers, as on a pinned layer', () => {
    render(<Card start={INOUT} pinned />);
    for (const name of [/in the preview/, 'Move up the stack', 'Move down the stack', 'Duplicate this layer', 'Remove this layer']) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
  });

  it('shows the layer\'s code with a Copy button that puts it on the clipboard', () => {
    render(<Card start={SPOT} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show this layer\'s code' }));
    expect(text()).toContain(printStyle(parseStyle(SPOT)));
    expect(screen.getByRole('button', { name: 'Hide this layer\'s code' })).toBeTruthy();
    stubClipboard();
    fireEvent.click(screen.getByRole('button', { name: /^Copy/ }));
    expect(writeText).toHaveBeenCalledWith(printStyle(parseStyle(SPOT)));
    fireEvent.click(screen.getByRole('button', { name: 'Hide this layer\'s code' }));
    expect(screen.getByRole('button', { name: 'Show this layer\'s code' })).toBeTruthy();
  });

  it('shows the layer as a tree labelled by its name, and goes back to the card', async () => {
    const user = userEvent.setup();
    render(<Card start={SPOT} />);
    await user.click(screen.getByRole('button', { name: 'Edit as a tree' }));
    expect(combo('My layer template')).toBeTruthy(); // no name typed: labelled by the default name
    expect(screen.queryByRole('radiogroup', { name: 'Where on the blade' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Back to the card' }));
    expect(screen.getByRole('radiogroup', { name: 'Where on the blade' })).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'My layer template' })).toBeNull();
  });

  it('labels the tree by the layer\'s name when it has one', async () => {
    const user = userEvent.setup();
    render(<Card start={SPOT} name="Glow" />);
    await user.click(screen.getByRole('button', { name: 'Edit as a tree' }));
    expect(combo('Glow template')).toBeTruthy();
  });

  it('passes edits made in the tree on to onChange', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Card start={SPOT} onChange={onChange} />);
    await user.click(screen.getByRole('button', { name: 'Edit as a tree' }));
    await choose(user, 'My layer template', 'Custom colour');
    expect(last(onChange)).toBe('Rgb<255,255,255>');
  });

  it('opens a layer with no card as a tree, says so, and has no way to a card', () => {
    render(<Card start="Layers<Red,Blue>" />);
    expect(text()).toContain('Hiltwright has no card for this layer, so it is shown as a tree. The layer is kept exactly as written.');
    expect(combo('My layer template')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit as a tree' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Back to the card' })).toBeNull();
  });

  it('shows a template layer\'s template name in the footer', () => {
    render(<Card start="ResponsiveClashL<White>" />);
    expect(text()).toContain('ResponsiveClashL');
  });

  it('shows a tree layer\'s template name in the footer', () => {
    render(<Card start="AudioFlickerL<Red,Blue>" />);
    expect(readLayer(parseStyle('AudioFlickerL<Red,Blue>')).form).toBe('tree');
    expect(text()).toContain('AudioFlickerL');
  });
});

// ---------------- the sentence ----------------

describe('the sentence that says what the layer does', () => {
  it.each([SPOT, TIP, HILT, FORCE, LOCKUP_SPOT])('reads %s as describeComposed says', (s) => {
    const { layer, card } = composed(s);
    render(<Card start={s} />);
    expect(text()).toContain(plain(describeComposed(layer, card, colourName)).trim());
  });

  it('reads a red spot as "Paints a red spot."', () => {
    render(<Card start={SPOT} />);
    expect(text()).toContain('Paints a red spot.');
  });

  it('reads a plain-colour base as the colour underneath every layer', () => {
    render(<Card start="Rgb<0,0,255>" base />);
    expect(text()).toContain(`The blade is ${colourName('#0000ff').toLowerCase()} underneath every layer.`);
  });

  it.each(['ResponsiveClashL<White>', 'ResponsiveBlastL<White>', 'ResponsiveDragL<White>'])('reads the template %s as when it shows and what it is', (s) => {
    const { card } = template(s);
    render(<Card start={s} />);
    expect(text()).toContain(`${card.when}. ${describeEntry(CATALOGUE[card.template])}`);
  });

  it('starts a base template with what the blade shows underneath every layer', () => {
    render(<Card start="Gradient<Red,Blue>" base />);
    expect(text()).toContain('What the blade shows underneath every layer.');
  });

  it('says how the blade comes on and goes out', () => {
    render(<Card start={INOUT} />);
    expect(text()).toContain('Comes on with wipe, hilt to tip over 300 ms and goes out with wipe, tip to hilt over 500 ms.');
  });
});

// ---------------- What: the colour ----------------

describe('What: a plain colour', () => {
  it('is a colour input named Colour, with the colour\'s name and hex beside it', () => {
    render(<Card start={SPOT} />);
    expect(colourInput().value).toBe('#ff0000');
    expect(text()).toContain(colourName('#ff0000'));
    expect(text().toLowerCase()).toContain('#ff0000');
  });

  it('sets only the colour slot to Rgb<r,g,b> when another colour is picked', () => {
    const onChange = vi.fn();
    render(<Card start={SPOT} onChange={onChange} />);
    fireEvent.change(colourInput(), { target: { value: '#00ff80' } });
    const { layer, card } = composed(SPOT);
    expect(last(onChange)).toBe(printStyle(setAt(layer, card.colour, parseStyle(rgbTemplate(swatchToLed('#00ff80'))))));
    // The colour as it was picked, not the LED values the code has.
    expect(colourInput().value).toBe('#00ff80'); expect(colourInput().closest('label')!.title).toBe('Rgb<0,255,55> in the style code');
  });

  const wrapped = (s: string, arg: string, isBase = false) => {
    const layer = parseStyle(s);
    const card = isBase ? readBase(layer) : readLayer(layer);
    if (card.form !== 'composed') throw new Error('not composed');
    return printStyle(setAt(layer, card.colour, { name: 'RgbArg', args: [{ name: arg, args: [] }, at(layer, card.colour)!] }));
  };

  it.each([
    ['the base', 'Rgb<0,0,255>', true, 'BASE_COLOR_ARG'],
    ['a normal lockup', lockupOf('NORMAL'), false, 'LOCKUP_COLOR_ARG'],
    ['a melt', lockupOf('MELT'), false, 'LOCKUP_COLOR_ARG'],
    ['a drag', lockupOf('DRAG'), false, 'DRAG_COLOR_ARG'],
    ['a lightning block', lockupOf('LIGHTNING_BLOCK'), false, 'LB_COLOR_ARG'],
    ['a blast, which has its own setting', effectOf('EFFECT_BLAST'), false, 'BLAST_COLOR_ARG'],
    ['a clash, which has its own setting', effectOf('EFFECT_CLASH'), false, 'CLASH_COLOR_ARG'],
    ['a force effect, which has none', effectOf('EFFECT_FORCE'), false, 'ALT_COLOR_ARG'],
    ['a layer that is always on', SPOT, false, 'ALT_COLOR_ARG'],
  ] as const)('makes the colour of %s live as %s', async (_what, s, isBase, arg) => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Card start={s} base={isBase} onChange={onChange} />);
    expect(isOn(liveSwitch())).toBe(false);
    await user.click(liveSwitch());
    expect(last(onChange)).toBe(wrapped(s, arg, isBase));
  });

  it('keeps a named colour as written inside the live setting', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Card start={FORCE} onChange={onChange} />);
    await user.click(liveSwitch());
    expect(last(onChange)).toContain('RgbArg<ALT_COLOR_ARG,White>');
  });

  it('lists the live colour settings in lower case once on, and rewrites the argument when one is chosen', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const start = 'AlphaL<RgbArg<ALT_COLOR_ARG,White>,Bump<Int<16384>,Int<8000>>>';
    render(<Card start={start} onChange={onChange} />);
    expect(isOn(liveSwitch())).toBe(true);
    await user.click(combo('Which live colour setting'));
    const names = within(screen.getByRole('listbox')).getAllByRole('option').map((o) => o.textContent);
    expect(names).toEqual(COLOR_ARGS.map(([, n]) => n.toLowerCase()));
    await user.click(screen.getByRole('option', { name: 'clash colour' }));
    expect(last(onChange)).toBe('AlphaL<RgbArg<CLASH_COLOR_ARG,White>,Bump<Int<16384>,Int<8000>>>');
  });

  it('leaves the plain colour when the switch is turned off', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Card start="AlphaL<RgbArg<ALT_COLOR_ARG,White>,Bump<Int<16384>,Int<8000>>>" onChange={onChange} />);
    await user.click(liveSwitch());
    expect(last(onChange)).toBe('AlphaL<White,Bump<Int<16384>,Int<8000>>>');
    expect(screen.queryByRole('combobox', { name: 'Which live colour setting' })).toBeNull();
  });

  it('keeps the live setting when the colour of a live one changes', () => {
    const onChange = vi.fn();
    render(<Card start="AlphaL<RgbArg<LOCKUP_COLOR_ARG,White>,Bump<Int<16384>,Int<8000>>>" onChange={onChange} />);
    fireEvent.change(colourInput(), { target: { value: '#00ff00' } });
    expect(last(onChange)).toBe(printStyle(parseStyle('AlphaL<RgbArg<LOCKUP_COLOR_ARG,Rgb<0,255,0>>,Bump<Int<16384>,Int<8000>>>')));
  });
});

describe('What: a plain colour or a pattern', () => {
  const PICK = 'Colour: plain colour or a pattern';

  it('offers Plain colour and every pattern', async () => {
    const user = userEvent.setup();
    render(<Card start={SPOT} />);
    await user.click(combo(PICK));
    const names = within(screen.getByRole('listbox')).getAllByRole('option').map((o) => o.textContent);
    expect(names).toContain('Plain colour');
    for (const [, words] of PATTERNS) expect(names).toContain(words);
  });

  it('turns the colour into a pattern carrying the colour, shows its settings, and back to one plain colour', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Card start={SPOT} onChange={onChange} />);
    const { layer, card } = composed(SPOT);
    await choose(user, PICK, 'Gradient, hilt to tip');
    const gradient = setAt(layer, card.colour, makePattern('Gradient', at(layer, card.colour)!));
    expect(last(onChange)).toBe(printStyle(gradient));
    expect(screen.getByRole('button', { name: 'Another colour' })).toBeTruthy();
    await choose(user, PICK, 'Plain colour');
    const back = parseStyle(last(onChange));
    expect(printStyle(back)).toBe(printStyle(setAt(gradient, card.colour, makePattern('', at(gradient, card.colour)!))));
    expect(colourInput()).toBeTruthy();
  });

  it('shows a colour template that is not a pattern as a disabled "As written" choice', async () => {
    const user = userEvent.setup();
    render(<Card start="AlphaL<Stripes<1000,1000,Red,Blue>,Bump<Int<16384>,Int<8000>>>" />);
    expect(combo(PICK).textContent).toContain(friendly('Stripes'));
    await user.click(combo(PICK));
    const option = screen.getByRole('option', { name: friendly('Stripes') });
    expect(option.getAttribute('aria-disabled')).toBe('true');
    expect(text()).toContain('As written');
  });
});

// ---------------- Where ----------------

describe('Where on the blade', () => {
  const where = () => screen.getByRole('radiogroup', { name: 'Where on the blade' });
  const shapes = ['Whole blade', 'A spot', 'From the hilt', 'From the tip'];

  it('has the four shapes with the current one checked', () => {
    render(<Card start={SPOT} />);
    const radios = within(where()).getAllByRole('radio');
    expect(radios.map((r) => r.textContent?.trim() || r.getAttribute('aria-label'))).toEqual(expect.arrayContaining(shapes));
    expect(isOn(within(where()).getByRole('radio', { name: 'A spot' }))).toBe(true);
    expect(radios.filter(isOn)).toHaveLength(1);
  });

  it.each([['Whole blade', 'whole'], ['From the hilt', 'hilt'], ['From the tip', 'tip']] as const)('changes the shape to %s with setShape', async (name, shape) => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Card start={SPOT} onChange={onChange} />);
    await user.click(within(where()).getByRole('radio', { name }));
    const { layer, card } = composed(SPOT);
    expect(last(onChange)).toBe(printStyle(setShape(layer, card, shape)));
  });

  it('does nothing when the checked shape is chosen again', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Card start={SPOT} onChange={onChange} />);
    await user.click(within(where()).getByRole('radio', { name: 'A spot' }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('checks none for a shape of its own, says so and shows it as a tree labelled Shape', () => {
    render(<Card start="AlphaL<Red,Sin<Int<10>>>" />);
    expect(within(where()).getAllByRole('radio').filter(isOn)).toHaveLength(0);
    expect(text()).toContain('A shape of its own.');
    expect(combo('Shape template')).toBeTruthy();
  });

  it('gives a spot a Position and a Width, each setting only its own slot', () => {
    const onChange = vi.fn();
    render(<Card start={SPOT} onChange={onChange} />);
    const { layer } = composed(SPOT);
    const pos = slider('Position');
    fireEvent.change(pos, { target: { value: pos.max } });
    expect(last(onChange)).toBe(printStyle(setAt(layer, [1, 0], parseStyle('Int<32768>'))));
    const width = slider('Width');
    fireEvent.change(width, { target: { value: width.min } });
    expect(last(onChange)).toBe(printStyle(setAt(setAt(layer, [1, 0], parseStyle('Int<32768>')), [1, 1], parseStyle('Int<0>'))));
  });

  it('says a spot\'s Position as a point on the blade and its Width as a share of it', () => {
    render(<Card start={SPOT} />);
    expect(slider('Position').getAttribute('aria-valuetext')).toBe('50% up');
    expect(slider('Width').getAttribute('aria-valuetext')).toBe(`${Math.round((8000 / 32768) * 100)}% of the blade`);
  });

  it('gives a layer from the hilt "Reaches up to" and "Soft edge"', () => {
    const onChange = vi.fn();
    render(<Card start={HILT} onChange={onChange} />);
    const reach = slider('Reaches up to');
    fireEvent.change(reach, { target: { value: '10000' } });
    expect(last(onChange)).toBe('AlphaL<Red,SmoothStep<Int<10000>,Int<-2000>>>');
    expect(slider('Soft edge')).toBeTruthy();
  });

  it('gives a layer from the tip "Reaches down to" and "Soft edge"', () => {
    const onChange = vi.fn();
    render(<Card start={TIP} onChange={onChange} />);
    fireEvent.change(slider('Reaches down to'), { target: { value: '20000' } });
    expect(last(onChange)).toBe('AlphaL<Orange,SmoothStep<Int<20000>,Int<2000>>>');
    expect(slider('Soft edge')).toBeTruthy();
  });

  it('shows the soft edge as its size whatever its sign', () => {
    render(<Card start={HILT} />);
    expect(slider('Soft edge').getAttribute('aria-valuetext')).toBe('6% of the blade');
  });

  it('writes the soft edge of a layer from the hilt back negative, and never as 0', () => {
    const onChange = vi.fn();
    render(<Card start={HILT} onChange={onChange} />);
    fireEvent.change(slider('Soft edge'), { target: { value: '8192' } });
    expect(last(onChange)).toBe('AlphaL<Red,SmoothStep<Int<6000>,Int<-8192>>>');
    fireEvent.change(slider('Soft edge'), { target: { value: '0' } });
    expect(last(onChange)).toBe('AlphaL<Red,SmoothStep<Int<6000>,Int<-1>>>');
  });

  it('keeps the soft edge of a layer from the tip positive', () => {
    const onChange = vi.fn();
    render(<Card start={TIP} onChange={onChange} />);
    fireEvent.change(slider('Soft edge'), { target: { value: '8192' } });
    expect(last(onChange)).toBe('AlphaL<Orange,SmoothStep<Int<29000>,Int<8192>>>');
  });

  it('gives the whole blade a Strength, set with setStrength', () => {
    const onChange = vi.fn();
    render(<Card start={SEE_THROUGH} onChange={onChange} />);
    expect(slider('Strength').getAttribute('aria-valuetext')).toBe('50%');
    fireEvent.change(slider('Strength'), { target: { value: slider('Strength').max } });
    const { layer, card } = composed(SEE_THROUGH);
    expect(last(onChange)).toBe(printStyle(setStrength(layer, card, parseStyle('Int<32768>'))));
  });

  it('reads 100% for a whole-blade layer with no strength, and wraps it when set', () => {
    const onChange = vi.fn();
    render(<Card start={FORCE} onChange={onChange} />);
    expect(slider('Strength').getAttribute('aria-valuetext')).toBe('100%');
    fireEvent.change(slider('Strength'), { target: { value: '16384' } });
    const { layer, card } = composed(FORCE);
    expect(last(onChange)).toBe(printStyle(setStrength(layer, card, parseStyle('Int<16384>'))));
  });

  it('says the base is the whole blade, always, with no Where or When controls', () => {
    render(<Card start="Rgb<0,0,255>" base />);
    expect(text()).toContain('The whole blade, underneath every layer.');
    expect(text()).toContain('Always, while the blade is on.');
    expect(screen.queryByRole('radiogroup', { name: 'Where on the blade' })).toBeNull();
    expect(screen.queryByRole('radiogroup', { name: 'When it shows' })).toBeNull();
  });
});

// ---------------- When ----------------

describe('When it shows', () => {
  const when = () => screen.getByRole('radiogroup', { name: 'When it shows' });

  it.each([['On an effect', 'effect'], ['During a lockup', 'lockup']] as const)('changes an always-on layer to "%s" with setWhen', async (name, type) => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Card start={SPOT} onChange={onChange} />);
    const always = within(when()).getByRole('radio', { name: 'Always' });
    expect(isOn(always)).toBe(true);
    await user.click(within(when()).getByRole('radio', { name }));
    const { layer, card } = composed(SPOT);
    expect(last(onChange)).toBe(printStyle(setWhen(layer, card, type)));
  });

  it('changes an effect layer back to always on', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Card start={FORCE} onChange={onChange} />);
    await user.click(within(when()).getByRole('radio', { name: 'Always' }));
    const { layer, card } = composed(FORCE);
    expect(last(onChange)).toBe(printStyle(setWhen(layer, card, 'always')));
  });

  it('lists every effect in words, and choosing one sets only the effect', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Card start={FORCE} onChange={onChange} />);
    await user.click(combo('Which effect'));
    const names = within(screen.getByRole('listbox')).getAllByRole('option').map((o) => o.textContent);
    for (const e of EFFECT_VALUES) expect(names).toContain(friendlyEnum(e));
    await user.click(screen.getByRole('option', { name: friendlyEnum('EFFECT_CLASH') }));
    expect(last(onChange)).toBe(printStyle(setAt(parseStyle(FORCE), [1], { name: 'EFFECT_CLASH', args: [] })));
  });

  it('times a layer by the font’s sound when it is picked to show before the blade lights', async () => {
    const user = userEvent.setup(); const onChange = vi.fn(); render(<Card start={FORCE} onChange={onChange} />);
    await user.click(combo('Which effect')); await user.click(screen.getByRole('option', { name: friendlyEnum('EFFECT_PREON') }));
    expect(last(onChange).replace(/\s+/g, '')).toBe('TransitionEffectL<TrConcat<TrInstant,White,TrFadeX<WavLen<EFFECT_PREON>>>,EFFECT_PREON>');
  });

  it('lists every lockup in words, and choosing one sets only the lockup type', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Card start={lockupOf('NORMAL')} onChange={onChange} />);
    await user.click(combo('Which lockup'));
    const names = within(screen.getByRole('listbox')).getAllByRole('option').map((o) => o.textContent);
    for (const l of LOCKUP_VALUES) expect(names).toContain(friendlyEnum(l));
    await user.click(screen.getByRole('option', { name: friendlyEnum('SaberBase::LOCKUP_DRAG') }));
    expect(last(onChange)).toBe(printStyle(setAt(parseStyle(lockupOf('NORMAL')), [3], { name: 'SaberBase::LOCKUP_DRAG', args: [] })));
  });

  it('still shows an effect that is not in the list', () => {
    render(<Card start={effectOf('EFFECT_WOBBLE')} />);
    expect(combo('Which effect').textContent).toMatch(/wobble/i);
  });
});

describe('Comes in and Goes out (TrControl)', () => {
  it('shows a time that is a share of a sound as that, and changes the share', () => {
    const onChange = vi.fn(); const src = 'TransitionEffectL<TrConcat<TrFadeX<Mult<WavLen<EFFECT_PREON>,Int<29491>>>,AlphaL<White,Int<20000>>,TrDelayX<WavLen<EFFECT_PREON>>>,EFFECT_PREON>';
    render(<Card start={src} onChange={onChange} />);
    const share = screen.getByRole('spinbutton', { name: 'Comes in, percent of the preon sound' }) as HTMLInputElement;
    expect(share.value).toBe('90'); expect(screen.getAllByText('% of the preon sound')).toHaveLength(2);
    fireEvent.change(share, { target: { value: '50' } });
    expect(last(onChange)).toBe(printStyle(parseStyle(src.replace('29491', '16384'))));
  });

  it('offers the transitions in words, and choosing one writes trNode with the time it had or 300', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Card start={FORCE} onChange={onChange} />);
    await user.click(combo('Comes in'));
    const names = within(screen.getByRole('listbox')).getAllByRole('option').map((o) => o.textContent);
    expect(names).toEqual(expect.arrayContaining(TR_CHOICES.map(([, w]) => w)));
    await user.click(screen.getByRole('option', { name: 'Fade' }));
    const view = trView(parseStyle('TrInstant'))!;
    expect(last(onChange)).toBe(printStyle(setAt(parseStyle(FORCE), [0, 0], trNode({ ...view, base: 'TrFade', ms: view.ms ?? 300 }, view))));
  });

  it('keeps the time when another transition is chosen', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Card start={FORCE} onChange={onChange} />);
    await choose(user, 'Goes out', 'Wipe, hilt to tip');
    expect(last(onChange)).toBe('TransitionEffectL<TrConcat<TrInstant,White,TrWipe<300>>,EFFECT_FORCE>');
  });

  it('has a milliseconds box that sets the time, and none for Instant', () => {
    const onChange = vi.fn();
    render(<Card start={FORCE} onChange={onChange} />);
    expect(screen.queryByRole('spinbutton', { name: 'Comes in, milliseconds' })).toBeNull();
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Goes out, milliseconds' }), { target: { value: '450' } });
    expect(last(onChange)).toBe('TransitionEffectL<TrConcat<TrInstant,White,TrFade<450>>,EFFECT_FORCE>');
  });

  it('says a live ignition time is a live setting, and keeps it live when the transition changes', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const node = parseStyle('TrWipeX<IgnitionTime<300>>');
    render(<TrControl node={node} label="Ignition" onChange={onChange} />);
    expect(text()).toContain('The ignition time is a live setting: this is its starting value.');
    await choose(user, 'Ignition', 'Fade');
    const view = trView(node)!;
    expect(last(onChange)).toBe(printStyle(trNode({ ...view, base: 'TrFade', ms: view.ms ?? 300 }, view)));
  });

  it('says a live retraction time is a live setting', () => {
    render(<TrControl node={parseStyle('TrWipeInX<RetractionTime<500>>')} label="Retraction" onChange={() => undefined} />);
    expect(text()).toMatch(/The retraction time is a live setting/);
  });

  it('shows a transition it cannot lay out as a tree', () => {
    render(<TrControl node={parseStyle('TrWipeSparkTip<White,300>')} label="Ignition" onChange={() => undefined} />);
    expect(screen.queryByRole('combobox', { name: 'Ignition' })).toBeNull();
    expect(screen.queryByRole('spinbutton', { name: 'Ignition, milliseconds' })).toBeNull();
    expect(text()).toContain(friendly('TrWipeSparkTip'));
  });
});

// ---------------- template cards ----------------

describe('a template card', () => {
  it('shows a colour slot as a colour input with the live switch and no pattern choice, set with setParam', () => {
    const onChange = vi.fn();
    render(<Card start="ResponsiveClashL<White>" onChange={onChange} />);
    expect(liveSwitch()).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: /plain colour or a pattern/ })).toBeNull();
    fireEvent.change(colourInput(), { target: { value: '#00ff00' } });
    expect(last(onChange)).toBe(printStyle(setParam(parseStyle('ResponsiveClashL<White>'), 0, parseStyle('Rgb<0,255,0>'))));
  });

  it('shows transition slots as transition choices, says default, and fills earlier defaults when one is set', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Card start="ResponsiveClashL<White>" onChange={onChange} />);
    expect(combo('Comes in')).toBeTruthy();
    expect(screen.getAllByText(/\bdefault\b/i).length).toBeGreaterThan(0);
    await choose(user, 'Goes out', 'Wipe, hilt to tip');
    const layer = parseStyle('ResponsiveClashL<White>');
    const view = trView(parseStyle('TrFade<200>'))!;
    expect(last(onChange)).toBe(printStyle(setParam(layer, 2, trNode({ ...view, base: 'TrWipe', ms: view.ms ?? 300 }, view))));
    expect(last(onChange)).toBe('ResponsiveClashL<White,TrInstant,TrWipe<200>>');
  });

  it('shows an effect slot as a choice of effects', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Card start="ResponsiveBlastL<White>" onChange={onChange} />);
    await choose(user, 'Effect', friendlyEnum('EFFECT_CLASH'));
    expect(last(onChange)).toBe(printStyle(setParam(parseStyle('ResponsiveBlastL<White>'), 6, { name: 'EFFECT_CLASH', args: [] })));
  });

  it('does not offer "Reacts to…" on INTEGER slots', async () => {
    const user = userEvent.setup();
    render(<Card start="BlastL<White>" />);
    const more = screen.queryByRole('button', { name: /^More settings/ });
    if (more) await user.click(more);
    expect(screen.getAllByLabelText(/Fade out/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Reacts to/)).toBeNull();
  });

  it('reads "Not set" for a slot with no value and no default, and "Set" fills it', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Card start="InOutTrL<TrWipe<300>>" onChange={onChange} />);
    expect(text()).toContain('Not set');
    await user.click(screen.getByRole('button', { name: 'Set' }));
    expect(last(onChange)).toBe(printStyle(setParam(parseStyle('InOutTrL<TrWipe<300>>'), 1, defaultFor('TRANSITION'))));
  });

  it('keeps settings left at their defaults behind "More settings (N)"', async () => {
    const user = userEvent.setup();
    render(<Card start="ResponsiveBlastL<White>" />);
    const more = screen.getByRole('button', { name: 'More settings (2)' });
    expect(more.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryAllByLabelText(/^Fade out/)).toHaveLength(0);
    await user.click(more);
    const fewer = screen.getByRole('button', { name: 'Fewer settings' });
    expect(fewer.getAttribute('aria-expanded')).toBe('true');
    expect(screen.queryAllByLabelText(/^Fade out/).length).toBeGreaterThan(0);
    expect(screen.queryAllByLabelText(/^Wave travel time/).length).toBeGreaterThan(0);
  });

  it('always shows a setting that is set', () => {
    render(<Card start="ResponsiveBlastL<White,Int<300>>" />);
    expect(screen.getByRole('button', { name: 'More settings (1)' })).toBeTruthy();
    expect(screen.queryAllByLabelText(/^Fade out/).length).toBeGreaterThan(0);
  });

  it('makes an on/off INTEGER a switch showing its default, which turns off to 0', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Card start={INOUT} onChange={onChange} />);
    await user.click(screen.getByRole('button', { name: 'More settings (1)' }));
    const sw = screen.getByRole('switch', { name: 'Power down when retracted' });
    expect(isOn(sw)).toBe(true);
    await user.click(sw);
    expect(last(onChange)).toBe('InOutTrL<TrWipe<300>,TrWipeIn<500>,Rgb<0,0,0>,0>');
  });

  it('shows InOutTrL\'s "On and off" section before "When off"', () => {
    render(<Card start={INOUT} />);
    const onOff = screen.getAllByText('On and off')[0];
    const whenOff = screen.getAllByText('When off')[0];
    expect(onOff.compareDocumentPosition(whenOff) & Node_FOLLOWING).toBeTruthy();
  });

  it('wave width is a share of the blade either side, written back as the wave size', () => {
    const onChange = vi.fn();
    render(<Card start="ResponsiveBlastL<White>" onChange={onChange} />);
    const s = slider('Wave width, share of the blade either side');
    expect(text()).toContain(`${waveWidth(100)}% of the blade either side`);
    fireEvent.change(s, { target: { value: '50' } });
    expect(last(onChange)).toBe(printStyle(setParam(parseStyle('ResponsiveBlastL<White>'), 2, parseStyle(`Int<${waveSize(50)}>`))));
  });

  it('shows a pair as one control in place of its two slots, and another sensor unlocks it into a composed layer', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Card start="ResponsiveDragL<White>" onChange={onChange} />);
    expect(screen.getAllByRole('slider', { name: 'Size, untwisted' })).toHaveLength(1);
    expect(screen.getAllByRole('slider', { name: 'Size, twisted' })).toHaveLength(1);
    await choose(user, 'What size reacts to', new RegExp('^Blade angle$', 'i'));
    const { layer, card } = template('ResponsiveDragL<White>');
    const expected = unlockPair(layer, card.pairs[0], 'angle')!;
    expect(last(onChange)).toBe(printStyle(expected));
    const after = readLayer(expected);
    expect(after.form).toBe('composed');
    expect(after.form === 'composed' && after.when.type).toBe('lockup');
  });
});

describe('a base template', () => {
  const PICK = 'Plain colour or a pattern';

  it('offers a pattern choice showing the current one, and another is makePattern of the layer', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Card start="Gradient<Red,Blue>" base onChange={onChange} />);
    expect(combo(PICK).textContent).toContain('Gradient, hilt to tip');
    await choose(user, PICK, 'Pulses between two colours');
    expect(last(onChange)).toBe(printStyle(makePattern('Pulsing', parseStyle('Gradient<Red,Blue>'))));
  });

  it('adds a colour to a growing template with "Another colour"', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Card start="Gradient<Red,Blue>" base onChange={onChange} />);
    await user.click(screen.getByRole('button', { name: 'Another colour' }));
    expect(last(onChange)).toBe('Gradient<Red,Blue,White>');
  });

  it('removes a colour while there is more than one', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Card start="Gradient<Red,Blue>" base onChange={onChange} />);
    const removes = screen.getAllByRole('button', { name: 'Remove colour' });
    expect(removes).toHaveLength(2);
    await user.click(removes[0]);
    expect(last(onChange)).toBe('Gradient<Blue>');
    expect(screen.queryByRole('button', { name: 'Remove colour' })).toBeNull();
  });

  it('says a template with no colours brings its own', () => {
    render(<Card start="Rainbow" base />);
    expect(text()).toContain('Rainbow: it brings its own colours.');
  });

  it('shows only the When section for a template with nothing for What or Where', () => {
    render(<Card start="TransitionEffectL<TrConcat<TrInstant,White,TrFade<100>,Red,TrFade<300>>,EFFECT_FORCE>" />);
    expect(screen.getAllByText('When').length).toBeGreaterThan(0);
    expect(screen.queryByText('What')).toBeNull();
    expect(screen.queryByText('Where')).toBeNull();
  });
});

// ---------------- poses ----------------

describe('posing the saber while a Where number is touched', () => {
  it('holds the effect with no pose for a fixed number', () => {
    const onCue = vi.fn();
    const s = 'TransitionEffectL<TrConcat<TrInstant,AlphaL<White,Bump<Int<16384>,Int<8000>>>,TrFade<300>>,EFFECT_CLASH>';
    render(<Card start={s} onCue={onCue} />);
    fireEvent.change(slider('Position'), { target: { value: '20000' } });
    const cue = onCue.mock.calls.at(-1)![0] as Cue;
    expect(cue).toEqual({ ...layerCue(parseStyle(s), readLayer(parseStyle(s))), pose: undefined, hold: true });
    expect(cue.pose).toBeUndefined();
  });

  it('poses the saber for the end of a reacting number', () => {
    const onCue = vi.fn();
    const s = LOCKUP_SPOT;
    render(<Card start={s} onCue={onCue} />);
    fireEvent.change(screen.getAllByRole('slider', { name: /pointing down/i })[0], { target: { value: '20000' } });
    expect(onCue.mock.calls.at(-1)![0]).toEqual({ lockup: 'normal', pose: { tilt: -90 }, hold: true });
    fireEvent.change(screen.getAllByRole('slider', { name: /pointing up/i })[0], { target: { value: '20000' } });
    expect(onCue.mock.calls.at(-1)![0]).toEqual({ lockup: 'normal', pose: { tilt: 90 }, hold: true });
  });

  it('poses nothing but still holds an always-on layer', () => {
    const onCue = vi.fn();
    render(<Card start={SPOT} onCue={onCue} />);
    fireEvent.change(slider('Width'), { target: { value: '20000' } });
    const cue = onCue.mock.calls.at(-1)![0] as Cue;
    expect(cue.hold).toBe(true);
    expect(cue.pose).toBeUndefined();
  });
});

describe('ColourControl on its own', () => {
  it('wraps the colour in the live setting it is given', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ColourControl node={parseStyle('Red')} label="Colour" liveArg="BLAST_COLOR_ARG" onChange={onChange} />);
    await user.click(liveSwitch());
    expect(last(onChange)).toBe('RgbArg<BLAST_COLOR_ARG,Red>');
  });

  it('offers patterns when asked to', () => {
    render(<ColourControl node={parseStyle('Red')} label="Colour" liveArg="ALT_COLOR_ARG" patterns onChange={() => undefined} />);
    expect(screen.getByRole('combobox', { name: 'Colour: plain colour or a pattern' })).toBeTruthy();
  });
});

const Node_FOLLOWING = 4; // Node.DOCUMENT_POSITION_FOLLOWING, without shadowing core's Node type
