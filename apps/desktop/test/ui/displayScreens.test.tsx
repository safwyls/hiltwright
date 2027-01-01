// @vitest-environment jsdom
// A saber's small display: Install › Display (what it is, which way up, what it shows when), the Workshop's Visualizers,
// and the Visualizer editor. Over the real useWorkspace and a faked bridge that keeps the owner's own visualizers.
// jsdom draws nothing, so what the screens show is checked in core (display.test.ts); here only when each frame shows.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DISPLAY_MOMENTS, ELEMENTS, STARTER_VISUALIZERS, SUGGESTED_SHOWS, cleanVisualizer, frameCount, pictureVisualizer, showsPresetName, type DisplaySetup, type Visualizer } from '@hiltwright/core';
import { Display } from '../../src/renderer/src/Display';
import { frameAt } from '../../src/renderer/src/DisplayScreen';
import { VisualizerEditor } from '../../src/renderer/src/VisualizerEditor';
import { Visualizers } from '../../src/renderer/src/Visualizers';
import { visualizerList } from '../../src/renderer/src/sharedLists';
import { fileBytes, momentsOf, newVisualizerId, offeredFor, sizeWords } from '../../src/renderer/src/visualizerWords';
import type { SaberRecord } from '../../src/shared/api';
import { choose, inModel, model, mount, onSaber, pageText, saber } from './installScreens.harness';

const blank: Visualizer = { id: 'viz_a', name: 'A', by: '', about: '', play: 'loop', seconds: 2, for: [], elements: [] };
const MINE: Visualizer = { ...blank, id: 'viz_mine', name: 'Night watch', for: ['clsh'], elements: [{ id: 'wave1', kind: 'wave', box: [0, 0, 100, 100] }] };
const OURS = STARTER_VISUALIZERS[0];
/** Two frames from a file: all dark, then all dark again. */
const PICTURE = pictureVisualizer(Uint8Array.from([...Buffer.from('P4\n128 64\n'), ...new Uint8Array(1024).fill(255)]), 'oled.pbm', { w: 128, h: 32 }, 8).visualizer;

let kept: Visualizer[], draft: unknown, failSave: string | null;
const bridge = {
  visualizers: {
    list: vi.fn(async () => kept),
    save: vi.fn(async (v: Visualizer) => { if (failSave) throw new Error(failSave); kept = [...kept.filter((x) => x.id !== v.id), v]; return v; }),
    remove: vi.fn(async (id: string) => { kept = kept.filter((x) => x.id !== id); }),
    exportFile: vi.fn(async (ids: string[], as: string, fps?: number): Promise<unknown> => ({ file: `C:\\Users\\me\\out.${as}`, count: ids.length, fps: fps ?? 15 })),
    importFile: vi.fn(async (_fps?: number): Promise<unknown> => null),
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
/** A saber with these fonts as its presets, and this display. */
const withDisplay = (display?: DisplaySetup, fonts = ['Obi;common']): SaberRecord => saber({ presets: fonts.map((f) => onSaber(f.split(';')[0], f)), model: model({ presets: fonts.map((f) => inModel(f.split(';')[0], f)), ...(display ? { display } : {}) }) });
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
    const all = [...STARTER_VISUALIZERS, MINE], clash = offeredFor('clsh', all), on = offeredFor('on', all), font = offeredFor('font', all);
    expect(clash[0].name).toBe('Made for Clash');
    expect(clash[0].list).toContain(MINE);
    expect(on.map((g) => g.name)).toEqual(['Made for Blade on', 'Yours', 'The rest']);
    // What most people want to see on a preset change is its name.
    expect(font[0].list.findIndex((v) => !showsPresetName(v))).toBe(all.filter((v) => v.for.includes('font') && showsPresetName(v)).length);
    for (const g of [clash, on, font]) expect(g.flatMap((x) => x.list).map((v) => v.id).sort()).toEqual(all.map((v) => v.id).sort());
  });
  it('makes ids that can be saved, whatever the name', () => {
    for (const name of ['', 'Night watch', 'ÅÄÖ!', '   ', 'x'.repeat(80), '9 lives']) expect(cleanVisualizer({ ...blank, id: newVisualizerId(name) }), name).not.toBeNull();
  });
  it('says how much room a file takes, and where a visualizer is used', () => {
    expect(fileBytes({ seconds: 2 }, { w: 128, h: 32 }, 15)).toBe(30 * 512);
    expect([sizeWords(15360), sizeWords(2_340_000)]).toEqual(['15 KB', '2.3 MB']);
    expect(momentsOf(model({ display: { type: 'oled-128x32', shows: { on: 'viz_mine', clsh: 'viz_mine', idle: 'hwv_x' } }, presets: [inModel('Obi'), inModel('Darth\nMaul', 'Maul', { picture: 'viz_mine' })] }), 'viz_mine')).toEqual(['Blade on', 'Clash', 'Preset change on Darth Maul']);
    expect(momentsOf(null, 'viz_mine')).toEqual([]);
  });
});

// ---------------- Install › Display ----------------

describe('Install, Display', () => {
  const go = vi.fn(), onEdit = vi.fn();
  const show = (rec: SaberRecord, o = {}) => { go.mockClear(); onEdit.mockClear(); return { user: userEvent.setup({ delay: null }), ...mount(rec, (ws) => <Display ws={ws} go={go} onEdit={onEdit} />, o) }; };
  const row = (name: string) => within(region(/^What Nihilus shows$/)).getByRole('button', { name: new RegExp(`^${name}`) });
  const pick = (name: string) => within(region(/^Pick for/)).getByRole('button', { name: new RegExp(`^${name}`) });

  it('leaves a saber with no display alone until one is added, and then starts it with a full set', async () => {
    const { user, lastSave, saves } = show(withDisplay());
    expect(screen.queryByRole('region', { name: /^What Nihilus shows$/ })).toBeNull();
    expect(saves()).toHaveLength(0);
    await user.click(button('Add this display'));
    expect(lastSave().display).toEqual({ type: 'oled-128x32', shows: SUGGESTED_SHOWS });
    expect(lastSave().presets).toHaveLength(1);
    expect(row('Blade on').getAttribute('aria-pressed')).toBe('true');
  });

  it('sets how it sits, and keeps only what differs from a plain one', async () => {
    const { user, lastSave } = show(withDisplay({ type: 'oled-128x32' }));
    await user.click(button('Upside down'));
    expect(lastSave().display).toEqual({ type: 'oled-128x32', flip: true });
    await user.click(screen.getByRole('switch', { name: 'Mirror image' }));
    await choose(user, 'When the display goes dark', /^5 minutes/);
    expect(lastSave().display).toEqual({ type: 'oled-128x32', flip: true, mirror: true, darkAfter: 5 });
    await user.click(button('Right way up'));
    await user.click(screen.getByRole('switch', { name: 'Mirror image' }));
    expect(lastSave().display).toEqual({ type: 'oled-128x32', darkAfter: 5 });
  });

  it('puts a picture on the chosen moment, and takes it off again', async () => {
    const { user, lastSave } = show(withDisplay({ type: 'oled-128x32' }));
    await user.click(row('Clash'));
    expect(region('Pick for Clash')).toBeTruthy();
    const clash = offeredFor('clsh', STARTER_VISUALIZERS)[0].list[0];
    await user.click(pick(clash.name));
    expect(lastSave().display!.shows).toEqual({ clsh: clash.id });
    expect(row('Clash').textContent).toContain(clash.name);
    await user.click(button('Take off'));
    expect(lastSave().display).toEqual({ type: 'oled-128x32' });
  });

  it('keeps a copy of the owner’s own with the saber, and shows it after the library has lost it', async () => {
    await own(MINE);
    const { user, lastSave } = show(withDisplay({ type: 'oled-128x32' }));
    await user.click(row('Clash')); await user.click(pick('Night watch'));
    expect(lastSave().display).toEqual({ type: 'oled-128x32', shows: { clsh: 'viz_mine' }, own: [MINE] });
    await act(async () => { await own(); });
    expect(row('Clash').textContent).toContain('Night watch');
  });

  it('fills only the moments with nothing on them', async () => {
    const { user, lastSave } = show(withDisplay({ type: 'oled-128x32', shows: { on: OURS.id, pstoff: OURS.id } }));
    await user.click(button('Fill the gaps'));
    expect(lastSave().display!.shows).toEqual({ ...SUGGESTED_SHOWS, on: OURS.id, pstoff: OURS.id });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Fill the gaps' })).toBeNull());
  });

  it('keeps the seldom used moments folded away, except one that has a picture', async () => {
    const { user } = show(withDisplay({ type: 'oled-128x32', shows: { pstoff: OURS.id } }));
    const rows = () => within(region(/^What Nihilus shows$/)).getAllByRole('button').filter((b) => b.classList.contains('moment'));
    const extra = DISPLAY_MOMENTS.filter((m) => m.more).length;
    expect(rows()).toHaveLength(DISPLAY_MOMENTS.length - extra + 1);
    expect(row('After retracting')).toBeTruthy();
    await user.click(button(`${extra - 1} less used moments`));
    expect(rows()).toHaveLength(DISPLAY_MOMENTS.length);
  });

  it('takes the display away only after asking, and leaves the rest of the saber as it was', async () => {
    const { user, lastSave, saves } = show(withDisplay({ type: 'oled-128x32', shows: { on: OURS.id } }));
    await choose(user, 'Kind of display', 'No display');
    expect(saves()).toHaveLength(0);
    await user.click(button('Keep it'));
    expect(saves()).toHaveLength(0);
    await choose(user, 'Kind of display', 'No display');
    await user.click(button('Remove it'));
    expect(lastSave().display).toBeUndefined();
    expect(lastSave().presets).toHaveLength(1);
    expect(button('Add this display')).toBeTruthy();
  });

  it('says so when a preset’s font leaves out the folder the pictures are in', () => {
    show(withDisplay({ type: 'oled-128x32', shows: { on: OURS.id } }, ['Obi;common', 'Kylo']));
    expect(pageText()).toContain('One preset leaves the card’s common folder out of its font');
  });

  it('opens the shown picture in the editor, and goes on to the Card step', async () => {
    const { user } = show(withDisplay({ type: 'oled-128x32', shows: { on: OURS.id } }));
    await user.click(button('Edit a copy'));
    expect(onEdit).toHaveBeenCalledWith(OURS);
    await user.click(within(screen.getByRole('group', { name: 'Next step' })).getByRole('button', { name: 'Card' }));
    expect(go).toHaveBeenCalledWith('card');
  });

  describe('for a single preset', () => {
    const lastPresets = (m: { presets: { font: string; picture?: string }[] }) => m.presets.map((p) => [p.font, p.picture]);
    const two = (shows: DisplaySetup['shows'] = {}) => withDisplay({ type: 'oled-128x32', shows }, ['Obi;common', 'Maul;common']);

    it('has its own picture for Preset change, which starts a list for the next flash with a folder for each', async () => {
      const { user, lastSave, saves } = show(two({ font: 'hwv_shuffle' }));
      expect(screen.queryByRole('button', { name: /^Maul/ })).toBeNull();
      await user.click(row('Preset change'));
      await user.click(row('Maul'));
      expect(region('Pick for Maul')).toBeTruthy();
      expect(row('Maul').textContent).toContain('Same as the rest');
      await user.click(pick('Name lock'));
      expect(lastPresets(lastSave())).toEqual([['common/hw-obi;Obi;common', undefined], ['common/hw-maul;Maul;common', 'hwv_namelock']]);
      expect(lastSave().display!.shows).toEqual({ font: 'hwv_shuffle' });
      expect(lastSave().presetsFrom).toMatchObject({ name: 'picture folders for the display', base: [{ name: 'Obi', font: 'Obi;common' }, { name: 'Maul', font: 'Maul;common' }] });
      expect(pageText()).toContain('The next flash gives every preset a picture folder');
      expect(row('Maul').textContent).toContain('Name lock');
      expect(row('Preset change').textContent).toContain('1 preset has its own');
      await user.click(within(region('Pick for Maul')).getByRole('button', { name: 'Take off' }));
      expect(lastPresets(lastSave())[1]).toEqual(['common/hw-maul;Maul;common', undefined]);
      expect(saves()).toHaveLength(2);
    });

    it('is asked for no flash by a picture every preset shares, and by one that shows the name only the first time', async () => {
      const { user, lastSave } = show(two());
      await user.click(row('Preset change'));
      await user.click(pick('Shuffle(?!d)'));
      expect(lastSave().presetsFrom).toBeUndefined();
      await user.click(pick('Shuffled name'));
      expect(lastSave().presetsFrom).toBeDefined();
      expect(pageText()).toContain('Each preset gets this picture with its own name');
      // Two pictures: one a preset. The presets on the saber do not name the folders yet.
      expect(pageText()).toContain('2 pictures,');
      expect(pageText()).toContain('The ones for Preset change show only after the next flash.');
    });

    it('needs nothing but the card once the saber has the folders', async () => {
      const { user, lastSave } = show(withDisplay({ type: 'oled-128x32', shows: {} }, ['common/hw-obi;Obi;common', 'common/hw-maul;Maul;common']));
      await user.click(row('Preset change'));
      await user.click(pick('Name lock'));
      expect(lastSave().presetsFrom).toBeUndefined();
      expect(pageText()).toContain('Changing them needs no new build');
    });

    it('says when a preset added since has no folder, and adds one with the next flash when asked', async () => {
      const { user, lastSave, saves } = show(withDisplay({ type: 'oled-128x32', shows: { font: 'hwv_namelock' } }, ['common/hw-obi;Obi;common', 'Maul;common']));
      expect(await screen.findByText(/^Maul has a picture of its own here, but no folder/)).toBeTruthy();
      // Nothing is staged behind the owner's back by another change.
      await user.click(button('Upside down'));
      expect(lastSave().presetsFrom).toBeUndefined();
      await user.click(button('Add with the next flash'));
      expect(saves()).toHaveLength(2);
      expect(lastPresets(lastSave()).map(([f]) => f)).toEqual(['common/hw-obi;Obi;common', 'common/hw-maul;Maul;common']);
      expect(screen.queryByText(/no folder/)).toBeNull();
    });

    it('goes with the display, and the folders with it', async () => {
      const rec = withDisplay({ type: 'oled-128x32', shows: {} }, ['common/hw-obi;Obi;common']);
      const { user, lastSave } = show({ ...rec, model: { ...rec.model!, presets: [{ ...rec.model!.presets[0], picture: 'hwv_namelock' }] } });
      await choose(user, 'Kind of display', 'No display');
      await user.click(button('Remove it'));
      expect(lastSave().display).toBeUndefined();
      expect(lastPresets(lastSave())).toEqual([['Obi;common', undefined]]);
      expect(lastSave().presetsFrom).toBeDefined();
    });

    it('keeps a copy of the owner’s own with the saber', async () => {
      await own(MINE);
      const { user, lastSave } = show(two({ on: 'hwv_hum' }));
      await user.click(row('Preset change')); await user.click(row('Obi')); await user.click(pick('Night watch'));
      expect(lastSave().display!.own).toEqual([MINE]);
      await user.click(row('Preset change')); await user.click(pick('Shuffle(?!d)'));
      expect(lastSave().display!.own).toEqual([MINE]);
    });
  });

  it('goes on to the Card step without a display too', async () => {
    const { user } = show(withDisplay());
    await user.click(within(screen.getByRole('group', { name: 'Next step' })).getByRole('button', { name: 'Card' }));
    expect(go).toHaveBeenCalledWith('card');
  });

  it('asks for a saber first when there is none', () => {
    show(withDisplay(), { noSaber: true });
    expect(pageText()).toContain('No saber to set a display up for yet');
  });
});

// ---------------- Workshop › Visualizers ----------------

describe('Workshop, Visualizers', () => {
  const onEdit = vi.fn(), onNew = vi.fn(), onDisplay = vi.fn();
  const show = (rec: SaberRecord) => { for (const f of [onEdit, onNew, onDisplay]) f.mockClear(); return { user: userEvent.setup({ delay: null }), ...mount(rec, (ws, board) => <Visualizers ws={ws} board={board} onEdit={onEdit} onNew={onNew} onDisplay={onDisplay} />) }; };
  const cards = () => [...document.querySelectorAll('.vizcard b')].map((b) => b.textContent);
  const card = (name: string) => screen.getAllByRole('button', { name: new RegExp(`^${name}`) }).find((b) => b.classList.contains('vizcard'))!;

  it('shows the owner’s and ours, and narrows them by whose, by moment and by words', async () => {
    await own(MINE);
    const { user } = show(withDisplay());
    expect(cards()).toEqual(['Night watch', ...STARTER_VISUALIZERS.map((v) => v.name)]);
    await user.click(button('Yours 1'));
    expect(cards()).toEqual(['Night watch']);
    await user.click(button('Hiltwright’s'));
    expect(cards()).toHaveLength(STARTER_VISUALIZERS.length);
    await user.click(button('Hiltwright’s'));
    await choose(user, 'Made for', 'For Clash');
    expect(cards()).toEqual([MINE, ...STARTER_VISUALIZERS].filter((v) => v.for.includes('clsh')).map((v) => v.name));
    await user.type(screen.getByRole('textbox', { name: 'Search visualizers' }), 'night');
    expect(cards()).toEqual(['Night watch']);
  });

  it('puts one on a moment of the saber being worked on', async () => {
    await own(MINE);
    const { user, lastSave } = show(withDisplay({ type: 'oled-128x32', shows: { on: OURS.id } }));
    await user.click(card('Night watch'));
    await user.click(button('Use it'));
    expect(lastSave().display).toEqual({ type: 'oled-128x32', shows: { on: OURS.id, clsh: 'viz_mine' }, own: [MINE] });
    expect(pageText()).toContain('Picked for Clash.');
    await choose(user, 'Moment', 'Force');
    await user.click(button('Use it'));
    expect(lastSave().display!.shows).toEqual({ on: OURS.id, clsh: 'viz_mine', force: 'viz_mine' });
  });

  it('points to Install, Display for a saber with no display', async () => {
    const { user } = show(withDisplay());
    expect(screen.queryByRole('button', { name: 'Use it' })).toBeNull();
    await user.click(button('Install, Display'));
    expect(onDisplay).toHaveBeenCalled();
  });

  it('removes only the owner’s own, after asking, and names the sabers that show it', async () => {
    await own(MINE);
    const { user } = show(withDisplay({ type: 'oled-128x32', shows: { clsh: 'viz_mine' }, own: [MINE] }));
    await user.click(card(OURS.name));
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
    await user.click(card('Night watch'));
    await user.click(button('Remove'));
    expect(screen.getByRole('group', { name: 'Remove Night watch' }).textContent).toContain('Nihilus shows Night watch, and keeps a copy');
    expect(bridge.visualizers.remove).not.toHaveBeenCalled();
    await user.click(button('Remove it'));
    await waitFor(() => expect(cards()).not.toContain('Night watch'));
    expect(bridge.visualizers.remove).toHaveBeenCalledWith('viz_mine');
  });

  it('exports any of them as a Hiltwright file, a stacked BMP or a PBM, at the saber’s speed', async () => {
    await own(MINE);
    const { user } = show(withDisplay({ type: 'oled-128x32', fps: 24, shows: {} }));
    const { exportFile } = bridge.visualizers;
    await user.click(card(OURS.name)); await user.click(button('Export'));
    const kinds = screen.getByRole('group', { name: `Export ${OURS.name} as` });
    expect(within(kinds).getAllByRole('button').map((b) => b.textContent)).toEqual(['Hiltwright file', 'Stacked BMP', 'PBM']);
    await user.click(within(kinds).getByRole('button', { name: 'Stacked BMP' }));
    expect(exportFile).toHaveBeenLastCalledWith([OURS.id], 'bmp', 24);
    expect(pageText()).toContain(`${OURS.name} is saved as out.bmp: ${frameCount(OURS, 24)} frames stacked in one tall image, for 24 frames a second.`);
    expect(screen.queryByRole('group', { name: `Export ${OURS.name} as` })).toBeNull();
    await user.click(card('Night watch')); await user.click(button('Export')); await user.click(button('Hiltwright file'));
    expect(exportFile).toHaveBeenLastCalledWith(['viz_mine'], 'hwviz', 24);
    expect(pageText()).toContain('No name is filled in under By');
    exportFile.mockRejectedValueOnce(new Error('the disk is full'));
    await user.click(button('Export')); await user.click(button('PBM'));
    expect(pageText()).toContain('Not exported: the disk is full');
    exportFile.mockResolvedValueOnce(null);
    await user.click(button('PBM'));
    expect(pageText()).not.toContain('Not exported');
    expect(screen.getByRole('group', { name: 'Export Night watch as' })).toBeTruthy();
  });

  it('exports all of the owner’s in one file, once there are any', async () => {
    const { user } = show(withDisplay());
    expect(screen.queryByRole('button', { name: 'Export yours' })).toBeNull();
    await act(() => own(MINE, { ...MINE, id: 'viz_b', name: 'Second' }));
    await user.click(await screen.findByRole('button', { name: 'Export yours' }));
    expect(bridge.visualizers.exportFile.mock.lastCall!.slice(0, 2)).toEqual([['viz_mine', 'viz_b'], 'hwviz']);
    await waitFor(() => expect(pageText()).toContain('Your 2 visualizers are saved in out.hwviz.'));
  });

  it('imports a file, shows the first one it brought whatever the list was narrowed to, and says what was left out', async () => {
    const { user } = show(withDisplay());
    await user.click(button('Hiltwright’s'));
    bridge.visualizers.importFile.mockImplementationOnce(async () => { kept = [MINE]; return { added: ['viz_mine'], same: 2, refused: 1 }; });
    await user.click(button('Import'));
    expect(cards()).toEqual(['Night watch', ...STARTER_VISUALIZERS.map((v) => v.name)]);
    expect(button('Edit')).toBeTruthy();
    expect(pageText()).toContain('1 visualizer added; 2 already here; 1 left out, either damaged or made with a newer Hiltwright.');
    bridge.visualizers.importFile.mockRejectedValueOnce(new Error('notes.txt is not a visualizers file from Hiltwright.'));
    await user.click(button('Import'));
    expect(pageText()).toContain('Not imported: notes.txt is not a visualizers file from Hiltwright.');
  });

  it('imports a BMP or a PBM at the saber’s speed, and says when there is no time for every frame', async () => {
    const { user } = show(withDisplay({ type: 'oled-128x32', fps: 8, shows: {} }));
    const { importFile } = bridge.visualizers;
    importFile.mockImplementationOnce(async () => { kept = [PICTURE]; return { added: [PICTURE.id], same: 0, refused: 0, picture: { frames: 2, shown: 2, fps: 8 } }; });
    await user.click(button('Import'));
    expect(importFile).toHaveBeenLastCalledWith(8);
    expect(cards()[0]).toBe('Oled');
    expect(pageText()).toContain('Picture added, with 2 frames at 8 frames a second. If light and dark are the wrong way round');
    importFile.mockResolvedValueOnce({ added: ['viz_oled'], same: 0, refused: 0, picture: { frames: 176, shown: 96, fps: 8 } });
    await user.click(button('Import'));
    expect(pageText()).toContain('past the 12 seconds a visualizer can last, so the picture plays faster and skips some');
    importFile.mockResolvedValueOnce({ added: ['viz_oled'], same: 0, refused: 0, picture: { frames: 1, shown: 1, fps: 8 } });
    await user.click(button('Import'));
    expect(pageText()).toContain('Picture added, a still one.');
    importFile.mockResolvedValueOnce({ added: [], same: 1, refused: 0, picture: { frames: 1, shown: 1, fps: 8 } });
    await user.click(button('Import'));
    expect(pageText()).toContain('That picture is already here.');
  });

  it('opens one in the editor, or starts a new one', async () => {
    const { user } = show(withDisplay());
    await user.click(card(OURS.name)); await user.click(button('Edit a copy'));
    expect(onEdit).toHaveBeenCalledWith(OURS);
    await user.click(button('Build a visualizer'));
    expect(onNew).toHaveBeenCalled();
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

  it('opens an imported picture as a layer: its frames stay as they are, its light and dark swap, and elements go over it', async () => {
    const { user } = await open(PICTURE);
    expect(screen.queryByRole('button', { name: 'Add Picture' })).toBeNull();
    await user.click(within(region('Layers')).getByRole('button', { name: 'Picture' }));
    expect(pageText()).toContain('2, 128 × 32 each');
    await user.click(screen.getByRole('switch', { name: 'Swap lit and dark' }));
    await user.click(button('Add Text'));
    expect(layers()).toEqual([expect.stringMatching(/^Text: /), 'Picture']);
    await user.click(button('Save'));
    await waitFor(() => expect(on.saved).toHaveBeenCalled());
    expect(kept.find((v) => v.id === PICTURE.id)!.elements[0]).toEqual({ ...PICTURE.elements[0], set: { ...PICTURE.elements[0].set, swap: true } });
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

  it('turns an element with the handle or the slider, and says where the turned one is', async () => {
    const { container, user } = await open(MINE);
    const rotate = () => screen.getByRole('slider', { name: 'Rotate' }) as HTMLInputElement;
    await user.click(within(region('Layers')).getByRole('button', { name: 'Waveform' }));
    expect(rotate().value).toBe('0');
    // A quarter of the way round the middle of the screen.
    drag(container.querySelector('.vturn')!, 200, -80);
    expect(rotate().value).toBe('90');
    expect(place()).toEqual([48, -48, 128, 32]);
    key('z', { ctrlKey: true });
    expect([rotate().value, place()]).toEqual(['0', [0, 0, 128, 32]]);
    fireEvent.change(rotate(), { target: { value: '30' } });
    expect((container.querySelector('.vbox.on') as HTMLElement).style.transform).toBe('rotate(30deg)');
    await user.click(button('Save'));
    await waitFor(() => expect(on.saved).toHaveBeenCalled());
    expect(kept[0].elements).toEqual([{ ...MINE.elements[0], turn: 30 }]);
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
    const box = (c: HTMLElement, name: string) => c.querySelector(`.vbox[title^="${name}"]`) as HTMLElement;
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

    it('groups them, and then any one of them brings the rest along', async () => {
      const { container, user } = await open(SEVERAL);
      const tags = () => screen.queryAllByRole('button', { name: 'Choose group A' });
      await user.click(row('Waveform')); more('Shape');
      await user.click(button('Group'));
      expect(tags()).toHaveLength(2);
      expect(pageText()).toContain('These 2 layers are group A');
      await user.click(row(RINGS));
      // From the screen, one brings its group. From the list, it is chosen alone, and still moves them all.
      drag(box(container, 'Shape'), 100, 0);
      expect(chosen()).toEqual(['Shape', 'Waveform']);
      expect(places(container)).toEqual([[10, 0], [74, 8], [32, 0]]);
      await user.click(row('Shape'));
      expect(chosen()).toEqual(['Shape']);
      key('ArrowLeft');
      expect(places(container)).toEqual([[9, 0], [73, 8], [32, 0]]);
      await user.click(button('Snap bottom'));
      expect(places(container)).toEqual([[9, 8], [73, 16], [32, 0]]);
      await user.clear(field('Left')); await user.type(field('Left'), '64'); await user.tab();
      expect(places(container)).toEqual([[0, 8], [64, 16], [32, 0]]);
      // Its size is its own.
      drag(container.querySelector('.vgrip.e')!, 100, 0);
      expect(places(container)).toEqual([[0, 8], [64, 16], [32, 0]]);
      expect(place()).toEqual([64, 16, 42, 16]);
      await user.click(tags()[0]);
      expect(chosen()).toEqual(['Shape', 'Waveform']);
      fireEvent.doubleClick(box(container, 'Waveform'));
      expect(chosen()).toEqual(['Waveform']);
      await user.click(button('Save'));
      await waitFor(() => expect(on.saved).toHaveBeenCalled());
      expect(kept.find((v) => v.id === SEVERAL.id)!.elements.map((e) => e.group)).toEqual(['a', 'a', undefined]);
      await user.click(button('Take out of the group'));
      expect(tags()).toHaveLength(0);
    });

    it('groups, ungroups and turns them with the keys and the buttons', async () => {
      const { container, user } = await open(SEVERAL);
      const turns = () => ['Waveform', 'Shape', RINGS].map((n) => box(container, n).style.transform);
      await user.click(row('Waveform')); more('Shape');
      key('g', { ctrlKey: true });
      expect(container.querySelectorAll('.vtag')).toHaveLength(2);
      await user.click(button('15° right')); await user.click(button('Quarter turn'));
      expect(turns()).toEqual(['rotate(105deg)', 'rotate(105deg)', '']);
      await user.click(button('15° left'));
      expect(turns()).toEqual(['rotate(90deg)', 'rotate(90deg)', '']);
      key('G', { ctrlKey: true, shiftKey: true });
      expect(container.querySelectorAll('.vtag')).toHaveLength(0);
      expect(chosen()).toEqual(['Shape', 'Waveform']);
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
