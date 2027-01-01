// @vitest-environment jsdom
// A saber's small display: the preview, and the Visualizer editor over a faked bridge that keeps the owner's own.
// jsdom draws nothing, so what the screens show is checked in core (display.test.ts); here only when each frame shows.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ELEMENTS, STARTER_VISUALIZERS, cleanVisualizer, frameCount, type Visualizer } from '@hiltwright/core';
import { frameAt } from '../../src/renderer/src/DisplayScreen';
import { VisualizerEditor } from '../../src/renderer/src/VisualizerEditor';
import { visualizerList } from '../../src/renderer/src/sharedLists';
import { fileBytes, momentsOf, newVisualizerId, offeredFor, sizeWords } from '../../src/renderer/src/visualizerWords';
import { pageText } from './installScreens.harness';

const blank: Visualizer = { id: 'viz_a', name: 'A', by: '', about: '', play: 'loop', seconds: 2, for: [], elements: [] };
const MINE: Visualizer = { ...blank, id: 'viz_mine', name: 'Night watch', for: ['clsh'], elements: [{ id: 'wave1', kind: 'wave', box: [0, 0, 100, 100] }] };
const OURS = STARTER_VISUALIZERS[0];

let kept: Visualizer[], draft: unknown, failSave: string | null;
const bridge = {
  visualizers: {
    list: vi.fn(async () => kept),
    save: vi.fn(async (v: Visualizer) => { if (failSave) throw new Error(failSave); kept = [...kept.filter((x) => x.id !== v.id), v]; return v; }),
    remove: vi.fn(async (id: string) => { kept = kept.filter((x) => x.id !== id); }),
  },
  drafts: {
    get: vi.fn(async () => (draft ? { at: '2026-12-31T10:00:00.000Z', value: draft } : null)),
    put: vi.fn(async (_k: string, v: unknown) => { draft = v; }),
    clear: vi.fn(async () => { draft = null; }),
  },
};

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
  // jsdom has no PointerEvent: a mouse event under its name carries all the editor reads.
  if (typeof PointerEvent === 'undefined') (window as unknown as { PointerEvent: unknown }).PointerEvent = class extends MouseEvent {};
});
beforeEach(async () => {
  kept = []; draft = null; failSave = null;
  (window as unknown as { hiltwright: unknown }).hiltwright = bridge;
  for (const g of Object.values(bridge)) for (const f of Object.values(g)) f.mockClear();
  await visualizerList.refresh();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const own = async (...v: Visualizer[]) => { kept = v; await visualizerList.refresh(); };
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const region = (name: string | RegExp) => screen.getByRole('region', { name });

// ---------------- what the pages share ----------------

describe('the preview', () => {
  it('loops round the frames at the speed the display plays them', () => {
    const v = { play: 'loop' as const, seconds: 2 }, n = frameCount(v, 15);
    expect(frameAt(v, 15, 0)).toBe(0);
    expect(frameAt(v, 15, 1000)).toBe(15);
    expect(frameAt(v, 15, (n * 1000) / 15 + 1)).toBe(0);
  });
  it('plays one that plays once to its last frame, rests dark, and starts again', () => {
    const v = { play: 'once' as const, seconds: 1 }, n = frameCount(v, 10);
    const seen = Array.from({ length: 3 * n }, (_, i) => frameAt(v, 10, i * 100 + 1));
    expect(seen.slice(0, n)).toEqual(Array.from({ length: n }, (_, i) => i));
    expect(seen[n]).toBeNull();
    expect(seen.indexOf(0, 1)).toBe(seen.lastIndexOf(null, seen.indexOf(0, 1)) + 1);
  });
});

describe('words and lists', () => {
  it('offers those made for the moment first, then the owner’s, then the rest, each once', () => {
    const all = [...STARTER_VISUALIZERS, MINE], clash = offeredFor('clsh', all), on = offeredFor('on', all);
    expect(clash[0].name).toBe('Made for Clash');
    expect(clash[0].list).toContain(MINE);
    expect(on.map((g) => g.name)).toEqual(['Made for Blade on', 'Yours', 'The rest']);
    for (const g of [clash, on]) expect(g.flatMap((x) => x.list).map((v) => v.id).sort()).toEqual(all.map((v) => v.id).sort());
  });
  it('makes ids that can be saved, whatever the name', () => {
    for (const name of ['', 'Night watch', 'ÅÄÖ!', '   ', 'x'.repeat(80), '9 lives']) expect(cleanVisualizer({ ...blank, id: newVisualizerId(name) }), name).not.toBeNull();
  });
  it('says how much room a file takes, and where a visualizer is used', () => {
    expect(fileBytes({ seconds: 2 }, { w: 128, h: 32 }, 15)).toBe(30 * 512);
    expect([sizeWords(15360), sizeWords(2_340_000)]).toEqual(['15 KB', '2.3 MB']);
    expect(momentsOf({ type: 'oled-128x32', shows: { on: 'viz_mine', clsh: 'viz_mine', idle: 'hwv_x' } }, 'viz_mine')).toEqual(['Blade on', 'Clash']);
    expect(momentsOf(null, 'viz_mine')).toEqual([]);
  });
});

// ---------------- Workshop › Visualizer editor ----------------

describe('Workshop, Visualizer editor', () => {
  const on = { saved: vi.fn(), open: vi.fn(), library: vi.fn() };
  let guard: ((proceed: () => void, stay?: () => void) => void) | null = null;
  async function open(editing: Visualizer | null = null, keepDrafts = true) {
    for (const f of Object.values(on)) f.mockClear();
    const user = userEvent.setup({ delay: null });
    const r = render(<VisualizerEditor editing={editing} keepDrafts={keepDrafts} onSaved={on.saved} onOpen={on.open} onLibrary={on.library} onLeaveGuard={(g) => { guard = g; }} />);
    await act(async () => { await Promise.resolve(); });
    return { user, ...r };
  }
  const layers = () => within(region('Layers')).queryAllByRole('button').filter((b) => b.classList.contains('vname')).map((b) => b.textContent);
  const field = (name: string) => screen.getByRole('spinbutton', { name }) as HTMLInputElement;
  const nameField = () => screen.getByRole('textbox', { name: 'Name' });
  const place = () => ['Left', 'Top', 'Width', 'Height'].map((n) => Number(field(n).value));
  const key = (k: string, more = {}) => fireEvent.keyDown(document.body, { key: k, ...more });
  /** Press, move and let go, over a screen 1280 px wide: ten of the owner's pixels to one of the display's. */
  const drag = (el: Element, dx: number, dy: number, more = {}) => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 1280, height: 320, right: 1280, bottom: 320, x: 0, y: 0, toJSON: () => '' });
    const at = (type: string, x: number, y: number) => new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y, ...more });
    act(() => { el.dispatchEvent(at('pointerdown', 500, 100)); });
    act(() => { window.dispatchEvent(at('pointermove', 500 + dx, 100 + dy)); });
    act(() => { window.dispatchEvent(at('pointerup', 500 + dx, 100 + dy)); window.dispatchEvent(at('pointermove', 0, 0)); });
  };

  it('has every element in its library, and puts the one pressed on top, chosen, with its settings', async () => {
    const { user } = await open();
    for (const k of ELEMENTS) expect(button(`Add ${k.name}`)).toBeTruthy();
    await user.click(button('Add Starfield')); await user.click(button('Add Text'));
    expect(layers()).toEqual([expect.stringMatching(/^Text: /), 'Starfield']);
    await user.clear(screen.getByRole('textbox', { name: 'Words' })); await user.type(screen.getByRole('textbox', { name: 'Words' }), 'LIT');
    expect(layers()[0]).toBe('Text: LIT');
  });

  it('saves a named one to the library, and not one without a name', async () => {
    const { user } = await open();
    await user.click(button('Add Waveform'));
    expect((button('Save') as HTMLButtonElement).disabled).toBe(true);
    await user.type(nameField(), 'Hum line');
    await user.click(button('Save'));
    await waitFor(() => expect(on.saved).toHaveBeenCalled());
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({ name: 'Hum line', play: 'loop', elements: [{ id: 'wave1', kind: 'wave' }] });
    expect(kept[0].id).toMatch(/^viz_/);
    expect((button('Saved') as HTMLButtonElement).disabled).toBe(true);
    await user.type(nameField(), ' two');
    expect((button('Save') as HTMLButtonElement).disabled).toBe(false);
  });

  it('saves with Ctrl+S from the name field, and says why when it could not', async () => {
    const { user } = await open(MINE);
    failSave = 'the disk is full';
    await user.type(nameField(), ' two');
    fireEvent.keyDown(nameField(), { key: 's', ctrlKey: true });
    await waitFor(() => expect(pageText()).toContain('Not saved: the disk is full'));
    failSave = null;
    fireEvent.keyDown(nameField(), { key: 's', ctrlKey: true });
    await waitFor(() => expect(kept.map((v) => [v.id, v.name])).toEqual([['viz_mine', 'Night watch two']]));
  });

  it('opens one of ours as a copy, which can be saved as it is and never over the original', async () => {
    const { user } = await open(OURS);
    expect((nameField() as HTMLInputElement).value).toBe(`My ${OURS.name}`);
    await user.click(button('Save'));
    await waitFor(() => expect(kept).toHaveLength(1));
    expect(kept[0].id).not.toBe(OURS.id);
    expect(kept[0].elements).toEqual(OURS.elements);
  });

  it('moves and sizes an element with the mouse, and takes each drag back in one step', async () => {
    const { container, user } = await open(MINE);
    await user.click(within(region('Layers')).getByRole('button', { name: 'Waveform' }));
    expect(place()).toEqual([0, 0, 128, 32]);
    drag(container.querySelector('.vgrip.e')!, -640, 0);
    expect(place()).toEqual([0, 0, 64, 32]);
    drag(container.querySelector('.vbox.on')!, 200, 50);
    expect(place()).toEqual([20, 5, 64, 32]);
    key('z', { ctrlKey: true });
    expect(place()).toEqual([0, 0, 64, 32]);
    key('z', { ctrlKey: true });
    expect(place()).toEqual([0, 0, 128, 32]);
    key('y', { ctrlKey: true });
    expect(place()).toEqual([0, 0, 64, 32]);
  });

  it('moves with the arrow keys, copies, and deletes', async () => {
    const { user } = await open(MINE);
    await user.click(within(region('Layers')).getByRole('button', { name: 'Waveform' }));
    key('ArrowRight'); key('ArrowRight'); key('ArrowDown', { shiftKey: true });
    expect(place()).toEqual([2, 8, 128, 32]);
    key('d', { ctrlKey: true });
    expect(layers()).toEqual(['Waveform', 'Waveform']);
    key('Delete');
    expect(layers()).toEqual(['Waveform']);
    expect(screen.queryByRole('spinbutton', { name: 'Left' })).toBeNull();
  });

  describe('with several layers chosen', () => {
    const SEVERAL: Visualizer = { ...MINE, elements: [
      { id: 'a', kind: 'wave', box: [0, 0, 25, 50], span: [0.1, 0.3] }, { id: 'b', kind: 'shape', box: [50, 25, 25, 50], span: [0.4, 0.6] }, { id: 'c', kind: 'rings', box: [25, 0, 12.5, 25] },
    ] };
    const row = (name: string) => within(region('Layers')).getByRole('button', { name });
    const chosen = () => within(region('Layers')).getAllByRole('button').filter((b) => b.classList.contains('vname') && b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent);
    const more = (name: string) => fireEvent.click(row(name), { ctrlKey: true });
    const box = (c: HTMLElement, name: string) => c.querySelector(`.vbox[title="${name}"]`) as HTMLElement;
    /** Left and top of each, in the display's dots. To a hundredth, as jsdom keeps few digits of a style. */
    const places = (c: HTMLElement) => ['Waveform', 'Shape', RINGS].map((n) => [parseFloat(box(c, n).style.left) * 1.28, parseFloat(box(c, n).style.top) * 0.32].map((d) => Math.round(d * 100) / 100 + 0));
    const RINGS = ELEMENTS.find((k) => k.id === 'rings')!.name;

    it('adds and takes out with Ctrl, and a plain click chooses one again', async () => {
      const { container, user } = await open(SEVERAL);
      await user.click(row('Waveform')); more('Shape');
      expect(chosen()).toEqual(['Shape', 'Waveform']);
      expect(screen.getByRole('tab', { name: '2 layers' })).toBeTruthy();
      expect([screen.queryByRole('spinbutton', { name: 'Left' }), container.querySelector('.vgrips')]).toEqual([null, null]);
      more(RINGS); more('Waveform');
      expect(chosen()).toEqual([RINGS, 'Shape']);
      await user.click(row('Shape'));
      expect(chosen()).toEqual(['Shape']);
      expect(place()).toEqual([64, 8, 32, 16]);
      // The same buttons as for several, for the one.
      await user.click(button('Snap right')); await user.click(button('Snap top'));
      expect(place()).toEqual([96, 0, 32, 16]);
      await user.click(button('Snap left')); await user.click(button('Snap bottom'));
      expect(place()).toEqual([0, 16, 32, 16]);
    });

    it('moves them as one on the screen, from any of them, and takes that back in one step', async () => {
      const { container, user } = await open(SEVERAL);
      await user.click(row('Waveform')); more('Shape');
      drag(box(container, 'Shape'), 103, 42);
      expect(places(container)).toEqual([[10, 4], [74, 12], [32, 0]]);
      expect(chosen()).toEqual(['Shape', 'Waveform']);
      key('ArrowLeft'); key('ArrowUp', { shiftKey: true });
      expect(places(container)).toEqual([[9, -4], [73, 4], [32, 0]]);
      key('z', { ctrlKey: true }); key('z', { ctrlKey: true });
      expect(places(container)).toEqual([[0, 0], [64, 8], [32, 0]]);
    });

    it('keeps them together with Ctrl still held, and adds one that is dragged with Ctrl', async () => {
      const { container, user } = await open(SEVERAL);
      await user.click(row('Waveform'));
      drag(box(container, 'Shape'), 100, 0, { ctrlKey: true });
      expect(places(container)).toEqual([[10, 0], [74, 8], [32, 0]]);
      drag(box(container, 'Shape'), 100, 0, { ctrlKey: true });
      expect(places(container)).toEqual([[20, 0], [84, 8], [32, 0]]);
      expect(chosen()).toEqual(['Shape', 'Waveform']);
    });

    it('tells a click on one of them from a drag', async () => {
      const { container, user } = await open(SEVERAL);
      await user.click(row('Waveform')); more('Shape'); more(RINGS);
      drag(box(container, 'Shape'), 1, 1, { ctrlKey: true });
      expect(chosen()).toEqual([RINGS, 'Waveform']);
      drag(box(container, 'Waveform'), 1, 1);
      expect(chosen()).toEqual(['Waveform']);
      expect(places(container)).toEqual([[0, 0], [64, 8], [32, 0]]);
      // Beside them all, nothing is chosen, unless Ctrl says there is more to come.
      fireEvent.pointerDown(container.querySelector('.vstage')!, { ctrlKey: true });
      expect(chosen()).toEqual(['Waveform']);
      fireEvent.pointerDown(container.querySelector('.vstage')!);
      expect(chosen()).toEqual([]);
    });

    it('moves their bars in time together, and their rows', async () => {
      const { container, user } = await open(SEVERAL);
      const bars = () => [...container.querySelectorAll<HTMLElement>('.vspan')].map((b) => Math.round(parseFloat(b.style.left)));
      await user.click(row('Waveform')); more('Shape'); more(RINGS);
      drag(container.querySelectorAll('.vspan')[1], 128, 0);
      expect(bars()).toEqual([0, 50, 20]);
      // An end is that one's alone.
      drag(container.querySelectorAll('.vspan')[1].querySelector('.l')!, -128, 0);
      expect(bars()).toEqual([0, 40, 20]);
      more('Shape');
      expect((screen.getAllByRole('button', { name: 'Move the 2 chosen layers up' })[0] as HTMLButtonElement).disabled).toBe(true);
      more(RINGS); more('Shape');
      await user.click(screen.getAllByRole('button', { name: 'Move the 2 chosen layers up' })[0]);
      expect(layers()).toEqual(['Shape', 'Waveform', RINGS]);
    });

    it('duplicates, centres and removes them with one key or press, and one alone from its row', async () => {
      const { container, user } = await open(SEVERAL);
      await user.click(row('Waveform')); more('Shape');
      await user.click(button('Centre across'));
      expect(places(container).map((p) => p[0])).toEqual([16, 80, 32]);
      await user.click(button('Snap right')); await user.click(button('Snap bottom'));
      expect(places(container)).toEqual([[32, 8], [96, 16], [32, 0]]);
      await user.click(button('Snap left')); await user.click(button('Snap top'));
      expect(places(container)).toEqual([[0, 0], [64, 8], [32, 0]]);
      key('d', { ctrlKey: true });
      expect(layers()).toEqual([RINGS, 'Shape', 'Waveform', 'Shape', 'Waveform']);
      expect(chosen()).toEqual(['Shape', 'Waveform']);
      key('Delete');
      expect(layers()).toEqual([RINGS, 'Shape', 'Waveform']);
      await user.click(row('Waveform')); more('Shape');
      await user.click(button('Remove Shape'));
      expect([layers(), chosen()]).toEqual([[RINGS, 'Waveform'], ['Waveform']]);
    });
  });

  it('duplicates and removes a layer from its own row, and leaves the chosen one chosen', async () => {
    const { user } = await open();
    await user.click(button('Add Starfield')); await user.click(button('Add Waveform'));
    await user.click(button('Duplicate Starfield'));
    expect(layers()).toEqual(['Waveform', 'Starfield', 'Starfield']);
    await user.click(within(region('Layers')).getByRole('button', { name: 'Waveform' }));
    await user.click(screen.getAllByRole('button', { name: 'Remove Starfield' })[0]);
    expect(layers()).toEqual(['Waveform', 'Starfield']);
    expect(within(region('Layers')).getByRole('button', { name: 'Waveform' }).getAttribute('aria-pressed')).toBe('true');
    await user.click(button('Remove Waveform'));
    expect(layers()).toEqual(['Starfield']);
    expect(screen.queryByRole('spinbutton', { name: 'Left' })).toBeNull();
    // Taken back like any other change.
    key('z', { ctrlKey: true });
    expect(layers()).toEqual(['Waveform', 'Starfield']);
  });

  it('takes a number as it is typed, one digit at a time, and holds it to what fits once it is left', async () => {
    const { user } = await open(MINE);
    await user.click(within(region('Layers')).getByRole('button', { name: 'Waveform' }));
    await user.clear(field('Width')); await user.type(field('Width'), '100');
    expect(field('Width').value).toBe('100');
    await user.clear(field('Width')); await user.type(field('Width'), '1');
    await user.tab();
    expect(field('Width').value).toBe('2');
    await user.clear(field('Width')); await user.tab();
    expect(field('Width').value).toBe('2');
  });

  it('says when an element shows, from its bar or in seconds, and the whole time is saved as nothing', async () => {
    const { container, user } = await open(MINE);
    drag(container.querySelector('.vspan .l')!, 640, 0);
    expect(field('From').value).toBe('1');
    await user.click(button('Save'));
    await waitFor(() => expect(kept[0]?.elements[0].span).toEqual([0.5, 1]));
    drag(container.querySelector('.vspan .l')!, -2000, 0);
    await user.click(button('Save'));
    await waitFor(() => expect(kept[0].elements[0].span).toBeUndefined());
  });

  it('asks before unsaved work is left, and only then', async () => {
    const { user } = await open(MINE);
    const proceed = vi.fn(), stay = vi.fn();
    act(() => guard!(proceed, stay));
    expect(proceed).toHaveBeenCalledTimes(1);
    await user.click(button('Add Starfield'));
    act(() => guard!(proceed, stay));
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    await user.click(button('Stay'));
    expect([proceed.mock.calls.length, stay.mock.calls.length]).toEqual([1, 1]);
    act(() => guard!(proceed, stay));
    await user.click(button('Save and leave'));
    await waitFor(() => expect(proceed).toHaveBeenCalledTimes(2));
    expect(kept[0].elements).toHaveLength(2);
  });

  it('keeps the page open when saving on the way out fails', async () => {
    const { user } = await open(MINE);
    const proceed = vi.fn();
    await user.type(nameField(), '!');
    failSave = 'the disk is full';
    act(() => guard!(proceed));
    await user.click(button('Save and leave'));
    await waitFor(() => expect(screen.getByRole('alertdialog').textContent).toContain('the disk is full'));
    expect(proceed).not.toHaveBeenCalled();
    await user.click(button('Leave without saving'));
    expect(proceed).toHaveBeenCalledTimes(1);
    expect(kept).toHaveLength(0);
  });

  it('offers back work a crash took away, and writes nothing over it until the owner has said', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      draft = { ...blank, name: '', elements: MINE.elements };
      const { user } = await open(MINE);
      expect(pageText()).toContain('was not saved when Hiltwright');
      await user.type(nameField(), '!');
      await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
      expect(bridge.drafts.put).not.toHaveBeenCalled();
      await user.click(button('Bring it back'));
      expect((nameField() as HTMLInputElement).value).toBe('');
      expect(layers()).toEqual(['Waveform']);
      await user.type(nameField(), 'Back');
      await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
      expect(bridge.drafts.put).toHaveBeenLastCalledWith('visualizer', expect.objectContaining({ name: 'Back' }));
      await user.click(button('Save'));
      await waitFor(() => expect(draft).toBeNull());
    } finally { vi.useRealTimers(); }
  });

  it('keeps no draft during the tour', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { user } = await open(OURS, false);
      await user.type(nameField(), '!');
      await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
      expect(bridge.drafts.get).not.toHaveBeenCalled();
      expect(bridge.drafts.put).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });
});
