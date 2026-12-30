// @vitest-environment jsdom
// The Full style editor's stack (TreeEditor): the layers top first with the base and the ignition pinned underneath,
// selecting, naming, moving (buttons, keys and drags), removing, duplicating, hiding in the preview, adding, and the
// keys that follow each layer. Also the paste box (PasteStyle) and the tree of templates (NodeCard) that shows anything
// a card cannot lay out, with its helpers friendlyParam and rgbNode.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { CATALOGUE, RECIPES, STYLE_PARTS, partById, partLayer, analyzeStyleCode, defaultFor, defaultTree, newLayer, parseStyle, printStyle, setParam, type Cue, type Kind, type Node } from '@hiltwright/core';
import { PasteStyle, TreeEditor } from '../../src/renderer/src/TreeEditor';
import { NodeCard, friendlyParam, rgbNode } from '../../src/renderer/src/NodeCard';
import { SHELVES, shelfSections } from '../../src/renderer/src/partShelves';
import { describe as describeEntry, friendly, friendlyDefault, layerPickList, summarise } from '../../src/renderer/src/treeWords';
import { retarget } from '../../src/renderer/src/patterns';

afterEach(cleanup);
beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn(() => Promise.resolve()) }, configurable: true });
  if (!globalThis.crypto?.randomUUID) {
    let n = 0;
    Object.defineProperty(globalThis, 'crypto', { value: { ...(globalThis.crypto ?? {}), randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` }, configurable: true });
  }
  if (!Element.prototype.setPointerCapture) Element.prototype.setPointerCapture = vi.fn();
  if (!Element.prototype.releasePointerCapture) Element.prototype.releasePointerCapture = vi.fn();
  if (!Element.prototype.hasPointerCapture) Element.prototype.hasPointerCapture = vi.fn(() => false);
  if (typeof window.PointerEvent === 'undefined') {
    class PointerEventShim extends MouseEvent {
      pointerId: number; pointerType: string;
      constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerId = init.pointerId ?? 0; this.pointerType = init.pointerType ?? 'mouse'; }
    }
    (window as unknown as { PointerEvent: unknown }).PointerEvent = PointerEventShim;
  }
});

// ---------------- the stack ----------------

type Labels = (string | null)[];
interface State { tree: Node; labels: Labels; keys: string[] | undefined }
type Change = [Node, Labels, boolean | undefined, string[] | undefined];
const DEFAULT = printStyle(defaultTree().tree);
// defaultTree: Layers<base, clash (1), blast (2), lockup (3), ignition (4)>.
const [BASE, CLASH, BLAST, LOCKUP, IGNITION] = defaultTree().tree.args.map(printStyle);
const NAME = { clash: friendly('ResponsiveClashL'), blast: friendly('ResponsiveBlastL'), lockup: friendly('ResponsiveLockupL'), ignition: friendly('InOutTrL') };
const layersOf = (...args: string[]) => printStyle(parseStyle(`Layers<${args.join(',')}>`));

/** The stack, keeping what onChange reports and feeding it back as the editor does. `ctl.set` stands in for undo. */
function Stack({ start = DEFAULT, labels = [], onChange, onPreview = () => undefined, onCue = () => undefined, ctl }: {
  start?: string; labels?: Labels; onChange?: (...a: Change) => void; onPreview?: (t: Node) => void; onCue?: (c: Cue) => void; ctl?: { set?: (s: State) => void; now?: State };
}) {
  const [s, setS] = useState<State>(() => ({ tree: parseStyle(start), labels, keys: undefined }));
  if (ctl) { ctl.set = setS; ctl.now = s; }
  return (
    <TreeEditor tree={s.tree} labels={s.labels} layerKeys={s.keys} onPreview={onPreview} onCue={onCue}
      onChange={(tree, l, step, keys) => { onChange?.(tree, l, step, keys); setS({ tree, labels: l, keys }); }} />
  );
}

const rows = () => Array.from(document.querySelectorAll<HTMLElement>('[role="button"]'));
const row = (name: string) => {
  const r = rows().find((el) => el.textContent?.includes(name));
  if (!r) throw new Error(`no row holding "${name}" among: ${rows().map((x) => x.textContent).join(' | ')}`);
  return r;
};
const current = () => rows().filter((r) => r.getAttribute('aria-current') === 'true');
const lastChange = (fn: ReturnType<typeof vi.fn>) => fn.mock.calls.at(-1) as Change;
const text = () => document.body.textContent ?? '';
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const precedes = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & 4);

describe('the stack of layers', () => {
  it('lists the effect layers top first, each tagged, then the base and the ignition underneath everything', () => {
    render(<Stack />);
    const [lockup, blast, clash, blade, ignition] = [row(NAME.lockup), row(NAME.blast), row(NAME.clash), row('Blade'), row(NAME.ignition)];
    expect(precedes(lockup, blast) && precedes(blast, clash) && precedes(clash, blade) && precedes(blade, ignition)).toBe(true);
    expect(lockup.textContent).toContain('lockup');
    expect(blast.textContent).toContain('blast');
    expect(clash.textContent).toContain('clash');
    const under = screen.getByText('Underneath everything');
    expect(precedes(clash, under) && precedes(under, blade)).toBe(true);
    expect(precedes(screen.getAllByText('Layers')[0], lockup)).toBe(true);
  });

  it('pins the base and the ignition: no tag, no hide button', () => {
    render(<Stack />);
    for (const name of ['Blade', NAME.ignition]) {
      const r = row(name);
      expect(within(r).queryByRole('button', { name: /in the preview/ })).toBeNull();
      for (const tag of ['always', 'custom', 'lockup', 'blast', 'clash']) expect(r.textContent).not.toContain(tag);
    }
    expect(within(row(NAME.blast)).getByRole('button', { name: 'Hide this layer in the preview' })).toBeTruthy();
  });

  it('selects the top layer and shows its card', () => {
    render(<Stack />);
    expect(current()).toEqual([row(NAME.lockup)]);
    expect(text()).toContain('ResponsiveLockupL');
  });

  it('tags each kind of layer by what sets it off, and names a template sequence after its effect', () => {
    const start = layersOf(
      'Blue',
      'TransitionEffectL<TrConcat<TrInstant,White,TrFade<100>,Red,TrFade<300>>,EFFECT_FORCE>',
      'AlphaL<Red,Bump<Int<16384>,Int<8000>>>',
      'Layers<Red,Blue>',
      'TransitionEffectL<TrConcat<TrInstant,White,TrFade<300>>,EFFECT_FORCE>',
      'LockupTrL<AlphaL<White,Bump<Int<16384>,Int<8000>>>,TrInstant,TrFade<100>,SaberBase::LOCKUP_MELT>',
      'LockupTrL<AlphaL<White,Bump<Int<16384>,Int<8000>>>,TrInstant,TrFade<100>,SaberBase::LOCKUP_DRAG>',
      'LockupTrL<AlphaL<White,Bump<Int<16384>,Int<8000>>>,TrInstant,TrFade<100>,SaberBase::LOCKUP_LIGHTNING_BLOCK>',
      'LockupTrL<AlphaL<White,Bump<Int<16384>,Int<8000>>>,TrInstant,TrFade<100>,SaberBase::LOCKUP_NORMAL>',
      'InOutTrL<TrWipe<300>,TrWipeIn<500>>',
    );
    render(<Stack start={start} />);
    const shown = rows();
    expect(shown).toHaveLength(10);
    // Top first: the last argument before the ignition is the first row.
    const tags = ['lockup', 'lightning', 'drag', 'melt', 'force', 'custom', 'always', 'force'];
    tags.forEach((tag, i) => expect(shown[i].textContent).toContain(tag));
    expect(shown[7].textContent).toContain('Force sequence');
  });

  it('selects a row clicked, or chosen with Enter or Space, and shows its card', () => {
    render(<Stack />);
    fireEvent.click(row(NAME.blast));
    expect(current()).toEqual([row(NAME.blast)]);
    expect(text()).toContain('ResponsiveBlastL');
    fireEvent.keyDown(row(NAME.clash), { key: 'Enter' });
    expect(current()).toEqual([row(NAME.clash)]);
    expect(text()).toContain('ResponsiveClashL');
    fireEvent.keyDown(row(NAME.lockup), { key: ' ' });
    expect(current()).toEqual([row(NAME.lockup)]);
  });

  it('selects a pinned row too, whose card cannot be moved, hidden, duplicated or removed', () => {
    render(<Stack />);
    fireEvent.click(row('Blade'));
    expect(current()).toEqual([row('Blade')]);
    expect((screen.getByRole('textbox', { name: 'Layer name' }) as HTMLInputElement).placeholder).toBe('Blade');
    for (const name of ['Move up the stack', 'Move down the stack', 'Hide it in the preview', 'Duplicate this layer', 'Remove this layer']) expect(screen.queryByRole('button', { name })).toBeNull();
    fireEvent.click(row(NAME.ignition));
    expect(current()).toEqual([row(NAME.ignition)]);
    for (const name of ['Move up the stack', 'Move down the stack', 'Hide it in the preview', 'Duplicate this layer', 'Remove this layer']) expect(screen.queryByRole('button', { name })).toBeNull();
  });

  it('names a layer from its card without changing the tree, and shows the name on its row', () => {
    const onChange = vi.fn();
    render(<Stack onChange={onChange} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Layer name' }), { target: { value: 'Big flash' } });
    const [tree, labels, step, keys] = lastChange(onChange);
    expect(printStyle(tree)).toBe(DEFAULT);
    expect(labels[3]).toBe('Big flash');
    expect(labels.filter((l, i) => i !== 3 && l)).toEqual([]);
    expect(step).toBe(false);
    expect(keys).toHaveLength(5);
    expect(row('Big flash')).toBe(current()[0]);
  });

  it('stores a blank name as null', () => {
    const onChange = vi.fn();
    render(<Stack labels={[null, null, null, 'Old', null]} onChange={onChange} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Layer name' }), { target: { value: '' } });
    expect(lastChange(onChange)[1][3]).toBeNull();
  });
});

describe('moving a layer', () => {
  const swapped = layersOf(BASE, CLASH, LOCKUP, BLAST, IGNITION);

  it('swaps a layer with the one above it from its card, moving labels and keys with it', () => {
    const onChange = vi.fn();
    render(<Stack labels={[null, 'C', 'B', 'L', null]} onChange={onChange} />);
    fireEvent.click(row('B'));
    fireEvent.click(button('Move up the stack'));
    const [tree, labels, step, k1] = lastChange(onChange);
    expect(printStyle(tree)).toBe(swapped);
    expect(labels).toEqual([null, 'C', 'L', 'B', null]);
    expect(step).toBe(true);
    // And back down: each key went with its layer.
    fireEvent.click(button('Move down the stack'));
    const [back, labels2, , k2] = lastChange(onChange);
    expect(printStyle(back)).toBe(DEFAULT);
    expect(labels2).toEqual([null, 'C', 'B', 'L', null]);
    expect(k2).toEqual([k1![0], k1![1], k1![3], k1![2], k1![4]]);
  });

  it('moves the row with Alt+ArrowUp and Alt+ArrowDown', () => {
    const onChange = vi.fn();
    render(<Stack onChange={onChange} />);
    fireEvent.keyDown(row(NAME.blast), { key: 'ArrowUp', altKey: true });
    expect(printStyle(lastChange(onChange)[0])).toBe(swapped);
    expect(lastChange(onChange)[2]).toBe(true);
    fireEvent.keyDown(row(NAME.blast), { key: 'ArrowDown', altKey: true });
    expect(printStyle(lastChange(onChange)[0])).toBe(DEFAULT);
    fireEvent.keyDown(row(NAME.blast), { key: 'ArrowDown', altKey: true });
    expect(printStyle(lastChange(onChange)[0])).toBe(layersOf(BASE, BLAST, CLASH, LOCKUP, IGNITION));
  });

  it('does not move the top layer up or the lowest one down', () => {
    const onChange = vi.fn();
    render(<Stack onChange={onChange} />);
    expect((button('Move up the stack') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(row(NAME.lockup), { key: 'ArrowUp', altKey: true });
    fireEvent.click(row(NAME.clash));
    expect((button('Move down the stack') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(row(NAME.clash), { key: 'ArrowDown', altKey: true });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('never moves the base or the ignition', () => {
    const onChange = vi.fn();
    render(<Stack onChange={onChange} />);
    for (const name of ['Blade', NAME.ignition]) {
      fireEvent.keyDown(row(name), { key: 'ArrowUp', altKey: true });
      fireEvent.keyDown(row(name), { key: 'ArrowDown', altKey: true });
    }
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('layers for a dark blade', () => {
  const GLOW = printStyle(partLayer(partById('hilt_glow')!, null)); const COOL = printStyle(partLayer(partById('cooling_hilt')!, null));
  const start = layersOf(BASE, CLASH, IGNITION, GLOW, COOL); const labels = [null, null, null, 'Glow', 'Cool'];
  const press = (name: string, key: 'ArrowUp' | 'ArrowDown') => fireEvent.keyDown(row(name), { key, altKey: true });

  it('are listed apart, on top, and move among themselves only', () => {
    const onChange = vi.fn(); render(<Stack start={start} labels={labels} onChange={onChange} />);
    const dark = screen.getByText('Shows on a dark blade'); const onLit = screen.getByText('On the lit blade');
    const order = [dark, row('Cool'), row('Glow'), onLit, row(NAME.clash), row(NAME.ignition)];
    order.slice(1).forEach((el, i) => expect(precedes(order[i], el)).toBe(true));
    press('Cool', 'ArrowUp'); press('Glow', 'ArrowDown'); press(NAME.clash, 'ArrowUp'); expect(onChange).not.toHaveBeenCalled();
    press('Glow', 'ArrowUp'); expect(printStyle(lastChange(onChange)[0])).toBe(layersOf(BASE, CLASH, IGNITION, COOL, GLOW));
  });

  it('are added over the ignition, and the ignition is replaced where it is', async () => {
    const user = userEvent.setup(); const onChange = vi.fn(); render(<Stack onChange={onChange} />);
    const add = async (part: string) => { await user.click(button('Add')); await user.click(button('On & off')); await user.click(document.querySelector<HTMLElement>(`[data-part="${part}"]`)!); };
    await add('charge_up'); await add('stutter'); await add('ignition_flash');
    expect(lastChange(onChange)[1].slice(-3)).toEqual(['Ignition flash', 'Stutter', 'Charge up']);
  });

  it('say so when the ignition hides them, and are moved over it by one press', async () => {
    const user = userEvent.setup(); const onChange = vi.fn(); render(<Stack start={layersOf(BASE, GLOW, CLASH, IGNITION)} labels={[null, 'Glow']} onChange={onChange} />);
    expect(text()).not.toContain('keeps a dark blade black');
    await user.click(row('Glow')); expect(text()).toContain('keeps a dark blade black');
    await user.click(button('Move it up'));
    expect(printStyle(lastChange(onChange)[0])).toBe(layersOf(BASE, CLASH, IGNITION, GLOW)); expect(lastChange(onChange)[1].at(-1)).toBe('Glow');
    expect(text()).not.toContain('keeps a dark blade black');
  });

  it('say when the blade is out before a light for after can start, and one press closes the gap', async () => {
    const user = userEvent.setup(); const onChange = vi.fn(); render(<Stack start={layersOf(BASE, IGNITION, GLOW, COOL)} labels={[null, null, 'Glow', 'Cool']} onChange={onChange} />);
    await user.click(row('Glow')); expect(text()).not.toContain('retraction sound ends');
    await user.click(row('Cool')); expect(text()).toContain('stays dark until the font’s retraction sound ends');
    await user.click(button('Match the sound'));
    const code = printStyle(lastChange(onChange)[0]); expect(code).toContain('RetractionTime<0>'); expect(code.replace(/\s+/g, '')).toContain(COOL.replace(/\s+/g, ''));
    expect(lastChange(onChange)[1]).toEqual([null, null, 'Glow', 'Cool']); expect(text()).not.toContain('retraction sound ends');
    await user.click(row(NAME.ignition)); expect(text()).toContain('for as long as the font’s retraction sound.');
  });

  it('say when they last a set time, and one press matches them to the sound', async () => {
    const user = userEvent.setup(); const onChange = vi.fn(); const flash = (e: string) => `TransitionEffectL<TrConcat<TrInstant,White,TrFade<300>>,${e}>`;
    render(<Stack start={layersOf(BASE, IGNITION, flash('EFFECT_PREON'), flash('EFFECT_POSTOFF'))} labels={[null, null, 'Before', 'After']} onChange={onChange} />);
    const code = () => printStyle(lastChange(onChange)[0]).replace(/\s+/g, '');
    await user.click(row('Before')); expect(text()).toContain('This light lasts 300 ms, however long the font’s preon sound is.');
    await user.click(button('Match the sound')); expect(code()).toContain('TrFadeX<WavLen<EFFECT_PREON>>'); expect(text()).not.toContain('This light lasts');
    expect(code()).not.toContain('RetractionTime<0>');
    // Too short and too soon at once is one note, and one press.
    await user.click(row('After')); expect(text()).toContain('follows straight on, for as long as the postoff sound.');
    await user.click(button('Match the sound')); expect(code()).toContain('TrFadeX<WavLen<EFFECT_POSTOFF>>'); expect(code()).toContain('RetractionTime<0>');
    expect(screen.queryByRole('button', { name: 'Match the sound' })).toBeNull();
  });
});

describe('dragging a layer', () => {
  const pointer = (x: number, y: number) => ({ clientX: x, clientY: y, pointerId: 1, button: 0, buttons: 1, isPrimary: true });
  /** The movable rows, one above another, 40 px each: middles at 20, 60 and 100. */
  const lay = () => {
    [row(NAME.lockup), row(NAME.blast), row(NAME.clash)].forEach((el, i) => {
      const r = { left: 0, top: i * 40, width: 300, height: 40 };
      el.getBoundingClientRect = () => ({ ...r, x: 0, y: r.top, right: 300, bottom: r.top + 40, toJSON: () => r }) as DOMRect;
    });
  };
  const drag = (from: HTMLElement, y0: number, y1: number) => {
    fireEvent.pointerDown(from, pointer(10, y0));
    fireEvent.pointerMove(window, pointer(10, (y0 + y1) / 2));
    fireEvent.pointerMove(window, pointer(10, y1));
    fireEvent.pointerUp(window, pointer(10, y1));
  };

  it('drops the bottom effect above the top one, in one step', () => {
    const onChange = vi.fn();
    render(<Stack onChange={onChange} />);
    lay();
    drag(row(NAME.clash), 100, 5);
    expect(onChange).toHaveBeenCalledTimes(1);
    const [tree, , step] = lastChange(onChange);
    expect(printStyle(tree)).toBe(layersOf(BASE, BLAST, LOCKUP, CLASH, IGNITION));
    expect(step).toBe(true);
  });

  it('drops a layer last when no row\'s middle is below the release', () => {
    const onChange = vi.fn();
    render(<Stack onChange={onChange} />);
    lay();
    drag(row(NAME.lockup), 20, 300);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(printStyle(lastChange(onChange)[0])).toBe(layersOf(BASE, LOCKUP, CLASH, BLAST, IGNITION));
  });

  it('changes nothing when a layer is dropped where it was', () => {
    const onChange = vi.fn();
    render(<Stack onChange={onChange} />);
    lay();
    drag(row(NAME.blast), 60, 72);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('treats a press that moves less than 5 px as a click, which selects', () => {
    const onChange = vi.fn();
    render(<Stack onChange={onChange} />);
    lay();
    const r = row(NAME.blast);
    fireEvent.pointerDown(r, pointer(10, 60));
    fireEvent.pointerMove(window, pointer(12, 62));
    fireEvent.pointerUp(window, pointer(12, 62));
    fireEvent.click(r);
    expect(onChange).not.toHaveBeenCalled();
    expect(current()).toEqual([row(NAME.blast)]);
  });

  it('does not select with the click that ends a real drag', () => {
    render(<Stack />);
    lay();
    const before = current()[0].textContent;
    drag(row(NAME.clash), 100, 5);
    const settled = current()[0]?.textContent;
    fireEvent.click(row(NAME.clash));
    expect(current()[0]?.textContent).toBe(settled);
    expect(before).toBeTruthy();
  });

  it('does not start a drag from the row\'s own button', () => {
    const onChange = vi.fn();
    render(<Stack onChange={onChange} />);
    lay();
    const hide = within(row(NAME.clash)).getByRole('button', { name: 'Hide this layer in the preview' });
    fireEvent.pointerDown(hide, pointer(10, 100));
    fireEvent.pointerMove(window, pointer(10, 5));
    fireEvent.pointerUp(window, pointer(10, 5));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('moves nothing when the pointer is cancelled', () => {
    const onChange = vi.fn();
    render(<Stack onChange={onChange} />);
    lay();
    fireEvent.pointerDown(row(NAME.clash), pointer(10, 100));
    fireEvent.pointerMove(window, pointer(10, 5));
    fireEvent.pointerCancel(window, pointer(10, 5));
    fireEvent.pointerUp(window, pointer(10, 5));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('removing, duplicating and hiding', () => {
  it('removes a layer with its label and key, and selects the top layer', () => {
    const onChange = vi.fn();
    render(<Stack labels={[null, 'C', 'B', 'L', null]} onChange={onChange} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Layer name' }), { target: { value: 'L2' } });
    const keys = lastChange(onChange)[3]!;
    fireEvent.click(row('B'));
    fireEvent.click(button('Remove this layer'));
    const [tree, labels, step, after] = lastChange(onChange);
    expect(printStyle(tree)).toBe(layersOf(BASE, CLASH, LOCKUP, IGNITION));
    expect(labels).toEqual([null, 'C', 'L2', null]);
    expect(after).toEqual([keys[0], keys[1], keys[3], keys[4]]);
    expect(step).toBe(true);
    expect(current()).toEqual([row('L2')]);
  });

  it('duplicates a layer just above it, labelled as a copy, and selects the copy', () => {
    const onChange = vi.fn();
    render(<Stack labels={[null, 'C', 'B', 'L', null]} onChange={onChange} />);
    fireEvent.click(row('B'));
    fireEvent.click(button('Duplicate this layer'));
    const [tree, labels, step, keys] = lastChange(onChange);
    expect(printStyle(tree)).toBe(layersOf(BASE, CLASH, BLAST, BLAST, LOCKUP, IGNITION));
    expect(labels).toEqual([null, 'C', 'B', 'B copy', 'L', null]);
    expect(step).toBe(true);
    expect(new Set(keys).size).toBe(6);
    expect(current()).toEqual([row('B copy')]);
  });

  it('gives the copy of an unnamed layer no label', () => {
    const onChange = vi.fn();
    render(<Stack onChange={onChange} />);
    fireEvent.click(row(NAME.blast));
    fireEvent.click(button('Duplicate this layer'));
    const [, labels] = lastChange(onChange);
    expect(labels[3] ?? null).toBeNull();
    expect(current()).toEqual([rows()[1]]); // top first: lockup, the copy, then the blast it came from
  });

  it('shows the whole tree in the preview on mount and after each change while nothing is hidden', () => {
    const onPreview = vi.fn();
    render(<Stack onPreview={onPreview} />);
    expect(printStyle(onPreview.mock.calls[0][0])).toBe(DEFAULT);
    fireEvent.keyDown(row(NAME.blast), { key: 'ArrowUp', altKey: true });
    expect(printStyle(onPreview.mock.calls.at(-1)![0])).toBe(layersOf(BASE, CLASH, LOCKUP, BLAST, IGNITION));
  });

  it('hides a layer in the preview only, without changing the style', () => {
    const onPreview = vi.fn(); const onChange = vi.fn();
    render(<Stack onPreview={onPreview} onChange={onChange} />);
    fireEvent.click(within(row(NAME.blast)).getByRole('button', { name: 'Hide this layer in the preview' }));
    const shown = onPreview.mock.calls.at(-1)![0] as Node;
    expect(shown.name).toBe('Layers');
    expect(printStyle(shown)).toBe(layersOf(BASE, CLASH, LOCKUP, IGNITION));
    expect(onChange).not.toHaveBeenCalled();
    expect(within(row(NAME.blast)).getByRole('button', { name: 'Show this layer in the preview' })).toBeTruthy();
  });

  it('forgets a hidden layer once it is removed', () => {
    const onPreview = vi.fn();
    render(<Stack onPreview={onPreview} />);
    fireEvent.click(within(row(NAME.blast)).getByRole('button', { name: 'Hide this layer in the preview' }));
    fireEvent.click(row(NAME.blast));
    fireEvent.click(button('Remove this layer'));
    expect(printStyle(onPreview.mock.calls.at(-1)![0])).toBe(layersOf(BASE, CLASH, LOCKUP, IGNITION));
    expect(screen.queryByRole('button', { name: 'Show this layer in the preview' })).toBeNull();
  });
});

describe('adding a layer', () => {
  const open = () => fireEvent.click(button('Add'));
  const search = () => screen.getByRole('textbox', { name: 'Search layers' }) as HTMLInputElement;
  const shelf = (name: string) => within(screen.getByRole('group', { name: 'What to add' })).getByRole('button', { name });
  const go = (name: string) => fireEvent.click(shelf(name));
  const shown = () => Array.from(document.querySelectorAll<HTMLElement>('[data-part]')).map((b) => b.dataset.part);
  // A choice's button reads its name, then its description.
  const startsWith = (words: string) => (name: string) => name.startsWith(words);

  it('opens a panel with a search and one shelf of parts, and no layer current', () => {
    render(<Stack />);
    open();
    expect(text()).toContain('Add to the blade');
    expect(search().value).toBe('');
    expect(shelf('Moving').getAttribute('aria-pressed')).toBe('true');
    expect(text()).toContain('Lights that stay put'); expect(shown()).toContain('ornaments'); expect(shown()).not.toContain('clash_spot');
    expect(current()).toEqual([]);
  });

  it('has every part on exactly one shelf, with the recipes under Hits and the templates on a shelf of their own', () => {
    render(<Stack />);
    open();
    const seen: (string | undefined)[] = [];
    for (const s of SHELVES) {
      go(s.name);
      expect(shelf(s.name).getAttribute('aria-pressed')).toBe('true'); expect(text()).toContain(s.about);
      expect(screen.getAllByRole('button', { pressed: true })).toHaveLength(1);
      seen.push(...shown());
      for (const { title, choices } of shelfSections(s.id)) { expect(text()).toContain(title); expect(choices.length, title).toBeGreaterThan(0); }
      // No shelf is a long scroll: a couple of dozen parts at most.
      expect(shown().length, s.name).toBeLessThan(25);
      if (s.id === 'hit') for (const r of RECIPES) expect(screen.getAllByRole('button', { name: startsWith(r.name) })).toHaveLength(1);
      if (s.id === 'templates') for (const g of layerPickList('')) for (const e of g.entries) expect(screen.getAllByRole('button', { name: startsWith(friendly(e.name)) }).length, e.name).toBeGreaterThan(0);
    }
    expect([...seen].sort()).toEqual(STYLE_PARTS.map((p) => p.id).sort());
  });

  it('keeps the shelf for the next part, and leaves a search for the shelf that is pressed', () => {
    render(<Stack />);
    open(); go('Swing'); fireEvent.click(part('swing_tip'));
    open(); expect(shelf('Swing').getAttribute('aria-pressed')).toBe('true'); expect(shown()).toContain('swing_wash');
    fireEvent.change(search(), { target: { value: 'campfire' } });
    expect(screen.queryAllByRole('button', { pressed: true })).toHaveLength(0); expect(shown()[0]).toBe('fire');
    go('Hits');
    expect(search().value).toBe(''); expect(shown()).toContain('clash_spot'); expect(shown()).not.toContain('fire');
  });

  it('puts a recipe on top of the stack, below the ignition, selected, and closes the panel', () => {
    const onChange = vi.fn();
    render(<Stack onChange={onChange} />);
    open(); go('Hits');
    const flash = RECIPES.find((r) => r.name === 'Flash on an effect')!;
    fireEvent.click(screen.getByRole('button', { name: startsWith(flash.name) }));
    const [tree, , step] = lastChange(onChange);
    expect(printStyle(tree)).toBe(layersOf(BASE, CLASH, BLAST, LOCKUP, printStyle(parseStyle(flash.code)), IGNITION));
    expect(step).toBe(true);
    expect(screen.queryByRole('textbox', { name: 'Search layers' })).toBeNull();
    expect(current()).toEqual([rows()[0]]);
  });

  const part = (id: string) => screen.getByRole('button', { name: startsWith(`${partById(id)!.name} ${partById(id)!.description}`) });

  it('puts a part on top under its own name, in colours no other layer changes', () => {
    const onChange = vi.fn();
    render(<Stack onChange={onChange} />);
    open(); go('Swing'); fireEvent.click(part('swing_tip'));
    const [tree, labels, step] = lastChange(onChange);
    const start = parseStyle(layersOf(BASE, CLASH, BLAST, LOCKUP, IGNITION));
    expect(printStyle(tree)).toBe(layersOf(BASE, CLASH, BLAST, LOCKUP, printStyle(partLayer(partById('swing_tip')!, start)), IGNITION));
    expect(labels[4]).toBe('Swing tip'); expect(step).toBe(true);
    expect(screen.queryByRole('textbox', { name: 'Search layers' })).toBeNull();
    expect(current()).toEqual([rows()[0]]);
  });

  it('gives a new base and a new ignition the old one\'s place, and says so before', () => {
    const onChange = vi.fn();
    render(<Stack onChange={onChange} />);
    open(); expect(text()).not.toContain('takes the place');
    fireEvent.change(search(), { target: { value: 'campfire' } }); expect(part('fire').textContent).toContain('Takes the place of the blade underneath.');
    fireEvent.change(search(), { target: { value: 'stutter' } }); expect(part('stutter').textContent).toContain('Takes the place of the ignition.');
    fireEvent.change(search(), { target: { value: 'glitter' } }); expect(part('sparkle').textContent).not.toContain('Takes the place');
    go('Base blade'); expect(text()).toContain('a new base takes the place of the old one');
    fireEvent.click(part('fire'));
    let [tree, labels] = lastChange(onChange);
    expect(tree.args).toHaveLength(5); expect(printStyle(tree.args[0])).toMatch(/^StyleFire</); expect(labels[0]).toBe('Fire');
    expect(tree.args.slice(1).map((n) => printStyle(n))).toEqual([CLASH, BLAST, LOCKUP, IGNITION].map((c) => printStyle(parseStyle(c))));
    open(); go('On & off'); expect(text()).toContain('Takes the place of the ignition');
    fireEvent.click(part('stutter'));
    [tree, labels] = lastChange(onChange);
    expect(tree.args).toHaveLength(5); expect(tree.args[4].name).toBe('InOutTrL'); expect(printStyle(tree.args[4])).not.toBe(printStyle(parseStyle(IGNITION))); expect(labels[4]).toBe('Stutter');
  });

  it('finds a part and a template by everyday words neither has in its name', () => {
    render(<Stack />);
    open();
    const first = (words: string) => { fireEvent.change(search(), { target: { value: words } }); return screen.getAllByRole('button').filter((b) => b.dataset.part)[0]?.dataset.part; };
    expect(first('campfire')).toBe('fire'); expect(first('police lights')).toBe('taking_turns'); expect(first('cutting through a door')).toBe('melt');
    expect(screen.getAllByRole('button', { name: startsWith(friendly('ResponsiveMeltL')) }).length).toBeGreaterThan(0);
  });

  it('puts a template on top as newLayer gives it', () => {
    const onChange = vi.fn();
    render(<Stack onChange={onChange} />);
    open(); go('ProffieOS templates');
    expect(layerPickList('').some((g) => g.entries.some((e) => e.name === 'AudioFlickerL'))).toBe(true);
    fireEvent.click(screen.getAllByRole('button', { name: startsWith(friendly('AudioFlickerL')) })[0]);
    const [tree, , step] = lastChange(onChange);
    expect(printStyle(tree)).toBe(layersOf(BASE, CLASH, BLAST, LOCKUP, printStyle(newLayer('AudioFlickerL')), IGNITION));
    expect(step).toBe(true);
    expect(current()).toEqual([rows()[0]]);
  });

  it('filters the recipes by name or description and the templates as layerPickList does', () => {
    render(<Stack />);
    open();
    fireEvent.change(search(), { target: { value: 'tip' } });
    expect(screen.getAllByRole('button', { name: startsWith('Glowing tip') }).length).toBeGreaterThan(0);
    expect(screen.queryAllByRole('button', { name: startsWith('Lockup spot') })).toHaveLength(0);
    const found = layerPickList('tip').flatMap((g) => g.entries);
    expect(found.length).toBeGreaterThan(0);
    for (const e of found.slice(0, 5)) expect(screen.getAllByRole('button', { name: startsWith(friendly(e.name)) }).length).toBeGreaterThan(0);
    expect(screen.queryAllByRole('button', { name: startsWith(friendly('AudioFlickerL')) })).toHaveLength(0);
    fireEvent.change(search(), { target: { value: 'fades out' } }); // only in the spot's description
    expect(screen.getAllByRole('button', { name: startsWith('Spot on an effect') }).length).toBeGreaterThan(0);
  });

  it('says when nothing matches', () => {
    render(<Stack />);
    open();
    fireEvent.change(search(), { target: { value: 'zzqqxxnothing' } });
    expect(text()).toContain('Nothing matches.');
  });

  it('closes with Close, clearing the search', () => {
    render(<Stack />);
    open();
    fireEvent.change(search(), { target: { value: 'tip' } });
    fireEvent.click(button('Close'));
    expect(screen.queryByRole('textbox', { name: 'Search layers' })).toBeNull();
    open();
    expect(search().value).toBe('');
  });

  it('says there are no layers yet when there is only a base and the ignition', () => {
    render(<Stack start="Layers<Blue,InOutTrL<TrWipe<300>,TrWipeIn<500>>>" />);
    expect(text()).toContain('No layers yet. Add one to paint an effect over the blade.');
  });
});

describe('the keys that follow each layer', () => {
  it('reports one distinct key per argument, kept through moves and edits', () => {
    const onChange = vi.fn();
    render(<Stack onChange={onChange} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Layer name' }), { target: { value: 'Top' } });
    const k = lastChange(onChange)[3]!;
    expect(k).toHaveLength(5);
    expect(new Set(k).size).toBe(5);
    fireEvent.keyDown(row(NAME.blast), { key: 'ArrowUp', altKey: true });
    const moved = lastChange(onChange)[3]!;
    expect(moved).toEqual([k[0], k[1], k[3], k[2], k[4]]);
    // An edit inside a layer keeps every key.
    fireEvent.click(row(NAME.clash));
    fireEvent.change(screen.getByLabelText('Colour', { selector: 'input' }), { target: { value: '#00ff00' } });
    expect(printStyle(lastChange(onChange)[0])).not.toBe(layersOf(BASE, CLASH, LOCKUP, BLAST, IGNITION));
    expect(lastChange(onChange)[3]).toEqual(moved);
  });

  it('keeps the selected layer selected when undo feeds back the tree and keys from before a move', () => {
    const onChange = vi.fn();
    const ctl: { set?: (s: State) => void; now?: State } = {};
    render(<Stack onChange={onChange} ctl={ctl} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Layer name' }), { target: { value: 'Top' } }); // so the editor reports its keys
    const before = ctl.now!;
    expect(before.keys).toHaveLength(5);
    fireEvent.click(row(NAME.blast));
    fireEvent.click(button('Move up the stack'));
    expect(current()).toEqual([row(NAME.blast)]);
    act(() => ctl.set!(before));
    expect(printStyle(ctl.now!.tree)).toBe(DEFAULT);
    expect(current()).toEqual([row(NAME.blast)]);
  });
});

describe('a style whose root is not Layers', () => {
  it('shows it as a tree labelled Style, and offers to put it under Layers', () => {
    const onChange = vi.fn();
    render(<Stack start="Rgb<0,0,255>" onChange={onChange} />);
    expect(screen.getByRole('combobox', { name: 'Style template' })).toBeTruthy();
    fireEvent.click(button('Put it under Layers, so effects can go on top'));
    const [tree, labels, step] = lastChange(onChange);
    expect(tree).toEqual({ name: 'Layers', args: [parseStyle('Rgb<0,0,255>')] });
    expect(labels).toEqual([]);
    expect(step).toBe(true);
  });
});

// ---------------- the paste box ----------------

describe('pasting a style (PasteStyle)', () => {
  const CODE = '/* Blue glow\n   by a friend */\nStylePtr<Layers<Blue,AlphaL<White,Int<16384>>>>()';
  const openIt = () => button('Open it in the editor') as HTMLButtonElement;
  const code = () => screen.getByRole('textbox', { name: 'Style code' });
  const author = () => screen.getByRole('textbox', { name: 'Style author' });

  it('is disabled until there is code and an author, then opens the parsed style with its origin', () => {
    const onParsed = vi.fn();
    render(<PasteStyle onParsed={onParsed} onClose={() => undefined} />);
    expect(openIt().disabled).toBe(true);
    fireEvent.change(code(), { target: { value: CODE } });
    expect(openIt().disabled).toBe(true);
    fireEvent.change(author(), { target: { value: 'Fett263' } });
    expect(openIt().disabled).toBe(false);
    fireEvent.click(openIt());
    expect(onParsed).toHaveBeenCalledTimes(1);
    const [tree, origin] = onParsed.mock.calls[0];
    expect(printStyle(tree)).toBe(printStyle(parseStyle(CODE)));
    expect(origin).toEqual({ by: 'Fett263', header: analyzeStyleCode(CODE).header });
  });

  it('takes "Author unknown" in place of an author', () => {
    const onParsed = vi.fn();
    render(<PasteStyle onParsed={onParsed} onClose={() => undefined} />);
    fireEvent.change(code(), { target: { value: CODE } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Author unknown' }));
    expect(openIt().disabled).toBe(false);
    fireEvent.click(openIt());
    expect(onParsed.mock.calls[0][1]).toEqual({ by: 'unknown', header: analyzeStyleCode(CODE).header });
  });

  it('stays disabled with an author but no code', () => {
    render(<PasteStyle onParsed={() => undefined} onClose={() => undefined} />);
    fireEvent.change(author(), { target: { value: 'Fett263' } });
    expect(openIt().disabled).toBe(true);
  });

  it('shows the parser\'s message for code that does not parse, and clears it on typing', () => {
    const onParsed = vi.fn();
    const bad = 'StylePtr<Layers<Blue,AlphaL<White Int<16384>>>>()';
    let message = '';
    try { parseStyle(bad); } catch (e) { message = (e as Error).message; }
    expect(message).not.toBe('');
    render(<PasteStyle onParsed={onParsed} onClose={() => undefined} />);
    fireEvent.change(code(), { target: { value: bad } });
    fireEvent.change(author(), { target: { value: 'Me' } });
    fireEvent.click(openIt());
    expect(onParsed).not.toHaveBeenCalled();
    expect(text()).toContain(message);
    fireEvent.change(code(), { target: { value: CODE } });
    expect(text()).not.toContain(message);
  });
});

// ---------------- the tree ----------------

function Tree({ start, kind = 'COLOR', label = 'Glow', depth = 0, seen }: { start: string; kind?: Kind; label?: string; depth?: number; seen?: (n: Node) => void }) {
  const [node, setNode] = useState(() => parseStyle(start));
  return <NodeCard node={node} kind={kind} label={label} depth={depth} onChange={(n) => { setNode(n); seen?.(n); }} />;
}
const lastNode = (fn: ReturnType<typeof vi.fn>) => printStyle(fn.mock.calls.at(-1)![0] as Node);
async function pick(user: ReturnType<typeof userEvent.setup>, combo: string, option: string | RegExp) {
  await user.click(screen.getByRole('combobox', { name: combo }));
  await user.click(screen.getAllByRole('option', { name: option })[0]);
}

describe('the tree of templates (NodeCard)', () => {
  it('shows its label, a template choice with the friendly name, and the template\'s description', () => {
    render(<Tree start="AlphaL<Red,Int<16384>>" />);
    expect(text()).toContain('Glow:');
    expect(screen.getByRole('combobox', { name: 'Glow template' }).textContent).toContain(friendly('AlphaL'));
    const doc = describeEntry(CATALOGUE.AlphaL);
    if (doc) expect(text()).toContain(doc.replace(/…$/, ''));
  });

  it('keeps an unknown template as written, listing its arguments by number', () => {
    render(<Tree start="FooBarL<Red,Int<5>>" />);
    expect(text()).toContain('Not in this ProffieOS version’s catalogue; kept as written.');
    expect(text()).toContain('Argument 1');
    expect(text()).toContain('Argument 2');
  });

  it('makes a plain colour leaf a colour input named by its label, giving Rgb<r,g,b>', () => {
    const seen = vi.fn();
    render(<Tree start="Red" label="Tint" depth={1} seen={seen} />);
    fireEvent.change(screen.getByLabelText('Tint', { selector: 'input' }), { target: { value: '#ff7800' } });
    expect(lastNode(seen)).toBe('Rgb<255,48,0>');
  });

  it('makes Int<N> a number box that gives Int<N> back', () => {
    const seen = vi.fn();
    render(<Tree start="Int<5>" kind="FUNCTION" label="Amount" depth={1} seen={seen} />);
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Amount' }), { target: { value: '7' } });
    expect(lastNode(seen)).toBe('Int<7>');
  });

  it('makes a bare number a number box that gives a bare number back', () => {
    const seen = vi.fn();
    render(<Tree start="5" kind="INTEGER" label="Count" depth={1} seen={seen} />);
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Count' }), { target: { value: '7' } });
    expect(lastNode(seen)).toBe('7');
  });

  it('makes effect and lockup values choices in words', async () => {
    const user = userEvent.setup();
    const seen = vi.fn();
    const { unmount } = render(<Tree start="EFFECT_CLASH" kind="EFFECT" label="Effect" depth={1} seen={seen} />);
    await pick(user, 'Effect', 'Blast');
    expect(lastNode(seen)).toBe('EFFECT_BLAST');
    unmount();
    render(<Tree start="SaberBase::LOCKUP_NORMAL" kind="LOCKUP_TYPE" label="Lockup" depth={1} seen={seen} />);
    await pick(user, 'Lockup', 'Drag');
    expect(lastNode(seen)).toBe('SaberBase::LOCKUP_DRAG');
  });

  it('turns a colour template into a custom colour', async () => {
    const user = userEvent.setup();
    const seen = vi.fn();
    render(<Tree start="AlphaL<Red,Int<16384>>" seen={seen} />);
    await pick(user, 'Glow template', 'Custom colour');
    expect(lastNode(seen)).toBe('Rgb<255,255,255>');
  });

  it('turns a function into a number: Int<300> in a function slot, a bare 300 in an integer slot', async () => {
    const user = userEvent.setup();
    const seen = vi.fn();
    const { unmount } = render(<Tree start="Sin<Int<10>>" kind="FUNCTION" label="Speed" seen={seen} />);
    await pick(user, 'Speed template', 'Number');
    expect(lastNode(seen)).toBe('Int<300>');
    unmount();
    render(<Tree start="Sin<Int<10>>" kind="INTEGER" label="Speed" seen={seen} />);
    await pick(user, 'Speed template', 'Number');
    expect(lastNode(seen)).toBe('300');
  });

  it('swaps to another template keeping the arguments that fit', async () => {
    const user = userEvent.setup();
    const seen = vi.fn();
    render(<Tree start="Sin<Int<10>>" kind="FUNCTION" label="Speed" seen={seen} />);
    await pick(user, 'Speed template', friendly('Bump'));
    expect(lastNode(seen)).toBe(printStyle(retarget(parseStyle('Sin<Int<10>>'), 'Bump')));
  });

  it('offers a name not in the catalogue under "As written"', async () => {
    const user = userEvent.setup();
    render(<Tree start="FooBarL<Red>" />);
    await user.click(screen.getByRole('combobox', { name: 'Glow template' }));
    expect(screen.getAllByRole('option', { name: new RegExp(`FooBarL|${friendly('FooBarL')}`, 'i') }).length).toBeGreaterThan(0);
    expect(text()).toContain('As written');
  });

  it('shows the default of an argument left out, and Set fills it and those before it', async () => {
    const user = userEvent.setup();
    const seen = vi.fn();
    render(<Tree start="ResponsiveClashL<White>" seen={seen} />);
    expect(text()).toContain(`Default: ${friendlyDefault('TrFade<200>')}`);
    const sets = screen.getAllByRole('button', { name: 'Set' });
    await user.click(sets[1]); // the second argument left out: TR2
    expect(lastNode(seen)).toBe(printStyle(setParam(parseStyle('ResponsiveClashL<White>'), 2, defaultFor('TRANSITION', 'TrFade<200>'))));
    expect(lastNode(seen)).toBe('ResponsiveClashL<White,TrInstant,TrFade<200>>');
  });

  it('adds to a growing template with a button named after its last parameter', async () => {
    const user = userEvent.setup();
    const seen = vi.fn();
    render(<Tree start="Gradient<Red,Blue>" seen={seen} />);
    await user.click(screen.getByRole('button', { name: friendlyParam('COLORS') }));
    expect(lastNode(seen)).toBe(`Gradient<Red,Blue,${printStyle(defaultFor('COLOR', CATALOGUE.Gradient.params[0].default))}>`);
  });

  it('removes an argument of a growing list', async () => {
    const user = userEvent.setup();
    const seen = vi.fn();
    render(<Tree start="Gradient<Red,Blue>" seen={seen} />);
    const removes = screen.getAllByRole('button', { name: /^Remove / });
    expect(removes).toHaveLength(2);
    await user.click(removes[0]);
    expect(lastNode(seen)).toBe('Gradient<Blue>');
  });

  it('removes an argument of a growing list that is itself a template', async () => {
    const user = userEvent.setup();
    const seen = vi.fn();
    render(<Tree start="Gradient<Pulsing<Red,Blue,800>,Pulsing<Blue,Red,800>>" seen={seen} />);
    const removes = screen.getAllByRole('button', { name: /^Remove / });
    expect(removes).toHaveLength(2);
    await user.click(removes[0]);
    expect(lastNode(seen)).toBe('Gradient<Pulsing<Blue,Red,800>>');
  });

  it('removes the last argument when it has a default and is itself a template', async () => {
    const user = userEvent.setup();
    const seen = vi.fn();
    render(<Tree start="InOutTrL<TrWipe<300>,TrWipeIn<500>,Pulsing<Red,Blue,800>>" seen={seen} />);
    const removes = screen.getAllByRole('button', { name: /^Remove / });
    expect(removes).toHaveLength(1);
    await user.click(removes[0]);
    expect(lastNode(seen)).toBe('InOutTrL<TrWipe<300>,TrWipeIn<500>>');
  });

  it('removes the last argument when it has a default, and no other', async () => {
    const user = userEvent.setup();
    const seen = vi.fn();
    render(<Tree start="InOutTrL<TrWipe<300>,TrWipeIn<500>,Black>" seen={seen} />);
    const removes = screen.getAllByRole('button', { name: /^Remove / });
    expect(removes).toHaveLength(1);
    await user.click(removes[0]);
    expect(lastNode(seen)).toBe('InOutTrL<TrWipe<300>,TrWipeIn<500>>');
  });

  it('starts nodes at depth 2 and deeper collapsed, showing their summary, and expands them', async () => {
    const user = userEvent.setup();
    render(<Tree start="Layers<Red,AlphaL<White,Bump<Int<1000>,Int<2000>>>>" />);
    expect(screen.getAllByRole('button', { name: /^Collapse/ }).length).toBeGreaterThan(0);
    expect(text()).toContain(summarise(parseStyle('Bump<Int<1000>,Int<2000>>')));
    expect(screen.queryAllByRole('spinbutton')).toHaveLength(0);
    await user.click(screen.getAllByRole('button', { name: /^Expand/ })[0]);
    expect(screen.getAllByRole('spinbutton').map((s) => (s as HTMLInputElement).value)).toEqual(['1000', '2000']);
  });

  it('collapses a nested node to its summary', async () => {
    const user = userEvent.setup();
    render(<Tree start="Layers<Red,AlphaL<White,Int<16384>>>" />);
    await user.click(screen.getAllByRole('button', { name: /^Collapse/ })[0]);
    expect(text()).toContain(summarise(parseStyle('AlphaL<White,Int<16384>>')));
    expect(screen.getAllByRole('button', { name: /^Expand/ }).length).toBeGreaterThan(0);
  });

  it('asks which live colour setting an RgbArg is', () => {
    render(<Tree start="RgbArg<BASE_COLOR_ARG,Red>" />);
    expect(screen.getByRole('combobox', { name: 'Which live colour setting' })).toBeTruthy();
  });

  it('shows a BladeAngle as the angle gauge, writing BladeAngle<> at the full range', async () => {
    const user = userEvent.setup();
    const seen = vi.fn();
    render(<Tree start="Scale<BladeAngle<8192,32768>,Int<0>,Int<32768>>" kind="FUNCTION" label="Mix" seen={seen} />);
    screen.getByRole('slider', { name: 'Starts changing at' }).focus();
    await user.keyboard('{ArrowLeft}');
    const once = parseStyle(lastNode(seen)).args[0];
    expect(once.name).toBe('BladeAngle');
    expect(Number(once.args[0].name)).toBeLessThan(8192);
    expect(once.args[1].name).toBe('32768');
    await user.keyboard('{ArrowLeft}'.repeat(8));
    expect(lastNode(seen)).toBe('Scale<BladeAngle<>,Int<0>,Int<32768>>');
  });

  it('keeps BladeAngleX\'s numbers as Int<…>, even at the full range', async () => {
    const user = userEvent.setup();
    const seen = vi.fn();
    render(<Tree start="Scale<BladeAngleX<Int<8192>,Int<32768>>,Int<0>,Int<32768>>" kind="FUNCTION" label="Mix" seen={seen} />);
    screen.getByRole('slider', { name: 'Starts changing at' }).focus();
    await user.keyboard('{ArrowLeft}');
    const once = parseStyle(lastNode(seen)).args[0];
    expect(once.name).toBe('BladeAngleX');
    expect(once.args.map((a) => a.name)).toEqual(['Int', 'Int']);
    expect(Number(once.args[0].args[0].name)).toBeLessThan(8192);
    await user.keyboard('{ArrowLeft}'.repeat(8));
    expect(lastNode(seen)).toBe('Scale<BladeAngleX<Int<0>,Int<32768>>,Int<0>,Int<32768>>');
  });
});

describe('friendlyParam and rgbNode', () => {
  it('says MILLIS as Milliseconds and other names in sentence case with spaces', () => {
    expect(friendlyParam('MILLIS')).toBe('Milliseconds');
    expect(friendlyParam('FADE_OUT_TIME')).toBe('Fade out time');
  });

  it('turns a hex colour into Rgb<r,g,b>', () => {
    expect(rgbNode('#ff8000')).toEqual({ name: 'Rgb', args: [{ name: '255', args: [] }, { name: '128', args: [] }, { name: '0', args: [] }] });
    expect(printStyle(rgbNode('#ff8000'))).toBe('Rgb<255,128,0>');
  });
});
