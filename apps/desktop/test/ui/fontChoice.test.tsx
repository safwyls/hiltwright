// @vitest-environment jsdom
// Install › Fonts (FontChoice.tsx): choosing the sound fonts and the voice pack a saber will carry. The chosen list and
// where each font stands, the font library list, adding fonts from this computer, what cannot be copied, the footer,
// and the Fett263 voice pack panel. Written from the behaviour spec, over the real useWorkspace and a faked bridge.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type SaberConfigModel, type VoicePackStatus } from '@hiltwright/core';
import type { CardInfo, ImportResult, LibraryFont, PackInfo, SaberRecord, VoicePackChoice } from '../../src/shared/api';
import type { Board } from '../../src/renderer/src/board';
import type { Workspace } from '../../src/renderer/src/workspace';
import { FontChoice } from '../../src/renderer/src/FontChoice';
import { setFavouritesFirst } from '../../src/renderer/src/favouritesFirst';
import { rememberVoiceOn, voiceNeedText } from '../../src/renderer/src/voiceChoice';
import { importSummary } from '../../src/shared/fontBulk';
import { rememberCardChoice } from '../../src/renderer/src/cardChoice';
import { CAT, DIR, GOOD_VOICE, NO_VOICE, card, deferred, fakeBoard, fontPack, installApi, libFont, model, preset, remoteError, saberRecord, voiceChoice } from './cardTestFakes';
import { Harness, elementsWithText, fontApi, hasText, lastModel, makeRig, norm, rowOf, type FontApi, type Rig } from './fontScreens.harness';

const NAME = 'Nihilus';

beforeAll(() => { Element.prototype.scrollIntoView = vi.fn(); });
beforeEach(() => {
  localStorage.clear();
  rememberCardChoice(null);
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

// ---- fonts and sabers ----

function lib(folder: string, mbytes: number, meta: Partial<LibraryFont['meta']> = {}): LibraryFont {
  const f = libFont(folder, mbytes * 1_000_000);
  return { ...f, meta: { ...f.meta, ...meta } };
}

const GRAFLEX = lib('Graflex', 40, { name: 'Graflex Elite', maker: 'Kyberphonic' });
const REY = lib('Rey_Training', 25);
const VADER = lib('Vader', 30, { name: 'Dark Lord', maker: 'Saberfont' });
const OBI = lib('Obi', 12, { name: 'Kenobi', maker: 'Greyscale', favourite: true });
const LIBRARY = [GRAFLEX, REY, VADER, OBI];
const PACKS: PackInfo[] = [fontPack('pack-teensy', 'TeensySF'), fontPack('pack-locked', 'Locked', { copy: false })];
const VOICES: VoicePackChoice[] = [
  voiceChoice('english-a', 'English A', 'bundled'),
  voiceChoice('english-b', 'English B', 'downloaded'),
  { ...voiceChoice('vader-voice', 'Vader Voice', null), group: 'Characters', assetBytes: 45_000_000 },
];
const LINKED = [{ serial: '5A1C3F0E', label: 'NIHILUS', at: '2026-11-01T10:00:00.000Z' }];

interface Opts {
  library?: LibraryFont[];
  packs?: PackInfo[];
  voicePacks?: VoicePackChoice[];
  /** Fonts chosen (model.fonts). */
  fonts?: string[];
  /** Each preset's font, in order. */
  presets?: string[];
  model?: Partial<SaberConfigModel>;
  record?: Partial<SaberRecord>;
  /** The saber's card in a card reader, known as its own, with these fonts and voice pack. */
  reader?: { fonts: string[]; voice?: VoicePackStatus; card?: Partial<CardInfo> };
  plugged?: boolean;
  answers?: Record<string, string[]>;
  /** Hold the card look until the test says. */
  holdLook?: boolean;
}

async function setup(o: Opts = {}) {
  const f = fontApi({
    library: o.library ?? LIBRARY,
    packs: o.packs ?? PACKS,
    voicePacks: o.voicePacks ?? VOICES,
    cards: o.reader ? [card({ ...o.reader.card })] : [],
    contents: o.reader ? { 'E:\\': { fonts: o.reader.fonts, voice: o.reader.voice ?? GOOD_VOICE } } : {},
  });
  await installApi(f);
  const look = deferred<void>();
  if (o.holdLook) {
    const real = f.api.sd.look.getMockImplementation()!;
    f.api.sd.look.mockImplementation(async () => { await look.promise; return real(); });
  }
  const presets = (o.presets ?? []).map((font, i) => preset(font, `Preset ${i + 1}`));
  const s = saberRecord({ name: NAME, presets, ...(o.reader ? { cards: LINKED } : {}), ...o.record, model: model({ fonts: o.fonts ?? [], presets, ...o.model }) });
  const start = { saber: s, plugged: o.plugged, answers: o.answers };
  const rig = makeRig(start);
  const go = vi.fn();
  const user = userEvent.setup();
  const view = render(<Harness start={start} rig={rig} go={go} screen={(p) => <FontChoice {...p} />} />);
  return { f, s, rig, go, user, view, look };
}

// ---- finding things ----

const chosenList = () => screen.getByRole('region', { name: `Fonts for ${NAME}` });
const libraryList = () => screen.getByRole('region', { name: 'Font library' });
const voicePanel = () => screen.getByRole('region', { name: 'Voice pack' });
const removeButtons = (root: HTMLElement = document.body) => within(root).queryAllByRole('button', { name: /^Remove / });
const nameOf = (b: Element) => b.getAttribute('aria-label') ?? b.getAttribute('title') ?? norm(b.textContent);
/** The chosen fonts, in the order shown. */
const chosenNames = () => removeButtons(chosenList()).map((b) => nameOf(b).replace(/^Remove /, ''));
/** A chosen font's row. */
const chosenRow = (folder: string) => rowOf(screen.getByRole('button', { name: `Remove ${folder}` }), (el) => removeButtons(el as HTMLElement));
const addButtons = (root: HTMLElement) => within(root).queryAllByRole('button', { name: 'Add' });
/** The library rows, in the order shown, as their text. */
const libraryRows = () => addButtons(libraryList()).map((b) => rowOf(b, (el) => addButtons(el as HTMLElement)));
const libraryRow = (text: string) => {
  const row = libraryRows().find((r) => norm(r.textContent).includes(text));
  if (!row) throw new Error(`no library row with "${text}"`);
  return row as HTMLElement;
};
const rowFolder = (row: Element) => LIBRARY.find((f) => norm(row.textContent).includes(`${f.folder} ·`))?.folder ?? norm(row.textContent);
const searchBox = () => screen.queryByRole('searchbox', { name: 'Find a font in the library' }) ?? screen.getByRole('textbox', { name: 'Find a font in the library' });
const libraryOrder = () => libraryRows().map(rowFolder);

const seeText = (text: string, root: () => ParentNode = () => document.body) => waitFor(() => expect(hasText(root(), text), `"${text}" on the page`).toBe(true));
const noText = (text: string, root: ParentNode = document.body) => expect(hasText(root, text), `"${text}" not on the page`).toBe(false);
const pause = (ms = 40) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

/** A screen with a plain Workspace, for the cases with no saber or no model. */
function plainWorkspace(over: Partial<Workspace>): Workspace {
  return { saber: null, info: null, live: false, model: null, choose: vi.fn(), saveModel: vi.fn(async () => {}), plans: [], loading: false, ...over };
}

// ---- 1. no saber ----

describe('with no saber to work on', () => {
  beforeEach(async () => { await installApi(fontApi({ library: LIBRARY })); });
  const board = () => ({ ...fakeBoard().plain, libraryLoaded: true }) as unknown as Board;

  it('says the sabers are still being read while the saber list loads', () => {
    render(<FontChoice ws={plainWorkspace({ loading: true })} board={board()} go={vi.fn()} />);
    expect(hasText(document.body, 'Reading your sabers…')).toBe(true);
    expect(screen.queryByRole('heading', { name: 'No saber to choose fonts for yet' })).toBeNull();
  });

  it('says there is no saber yet and sends the owner to the Armory', async () => {
    const go = vi.fn();
    render(<FontChoice ws={plainWorkspace({})} board={board()} go={go} />);
    expect(screen.getByRole('heading', { name: 'No saber to choose fonts for yet' })).toBeTruthy();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Go to the Armory' }));
    expect(go).toHaveBeenCalledWith('armory');
  });

  it('says the same for a saber that has no model', () => {
    render(<FontChoice ws={plainWorkspace({ saber: saberRecord({ name: NAME }), model: null })} board={board()} go={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'No saber to choose fonts for yet' })).toBeTruthy();
  });
});

// ---- 2. the chosen list ----

describe('the chosen list', () => {
  it('lists the chosen fonts in order, then each font a preset names, main and extra folders, once whatever the case, never common', async () => {
    await setup({ fonts: ['Rey_Training', 'Graflex'], presets: ['graflex;common', 'Vader;Extra;common', 'common', 'REY_TRAINING'] });
    expect(screen.getByRole('heading', { name: `Fonts for ${NAME} · 4` })).toBeTruthy();
    expect(chosenNames()).toEqual(['Rey_Training', 'Graflex', 'Vader', 'Extra']);
  });

  it('says so when no font is chosen', async () => {
    await setup({ fonts: [] });
    expect(screen.getByRole('heading', { name: `Fonts for ${NAME} · 0` })).toBeTruthy();
    await seeText('No fonts chosen yet. Add them from your font library.', chosenList);
  });

  it('shows a library font by its name and maker, with its size', async () => {
    await setup({ fonts: ['Graflex'] });
    await seeText('Graflex Elite by Kyberphonic · 40 MB · no preset uses it yet', () => chosenRow('Graflex'));
  });

  it('leaves out "by" for a library font with no maker, and uses the folder when it has no name', async () => {
    const plain = { ...lib('Plain_Font', 18), meta: { name: '', maker: '', notes: '', added: '2026-11-01' } };
    await setup({ fonts: ['Rey_Training', 'Plain_Font'], library: [...LIBRARY, plain] });
    const rey = chosenRow('Rey_Training');
    await seeText('Rey_Training · 25 MB · no preset uses it yet', () => rey);
    expect(norm(rey.textContent)).not.toContain(' by ');
    await seeText('Plain_Font · 18 MB', () => chosenRow('Plain_Font'));
  });

  it('credits a font that comes with Hiltwright', async () => {
    await setup({ fonts: ['TeensySF'] });
    await seeText('by Someone · comes with Hiltwright · no preset uses it yet', () => chosenRow('TeensySF'));
  });

  it('says a font is not in the font library when it has no copy here', async () => {
    await setup({ fonts: ['Nowhere', 'Locked'] });
    await seeText('Not in the font library · no preset uses it yet', () => chosenRow('Nowhere'));
    // A pack that may not be copied to a card is no source.
    await seeText('Not in the font library', () => chosenRow('Locked'));
  });

  it('names the presets that use each font, numbered from 1', async () => {
    await setup({ fonts: ['Graflex', 'Vader', 'Rey_Training'], presets: ['Vader;common', 'Graflex;common', 'vader;common'] });
    await seeText('· used by preset 2', () => chosenRow('Graflex'));
    await seeText('· used by presets 1, 3', () => chosenRow('Vader'));
    await seeText('· no preset uses it yet', () => chosenRow('Rey_Training'));
  });
});

// ---- 3. where each chosen font stands ----

const chip = (folder: string, text: string) => hasText(chosenRow(folder), text);

describe('where each chosen font stands', () => {
  it('reads the card in a card reader: on the card whatever the case, copied on the Card step, or missing', async () => {
    await setup({ fonts: ['Graflex', 'Rey_Training', 'TeensySF', 'Nowhere'], reader: { fonts: ['GRAFLEX'] } });
    await waitFor(() => expect(chip('Graflex', 'On the card')).toBe(true));
    expect(chip('Rey_Training', 'Copied on the Card step')).toBe(true);
    expect(chip('TeensySF', 'Copied on the Card step')).toBe(true);
    expect(chip('Nowhere', 'Missing')).toBe(true);
    expect(chip('Nowhere', 'Not in the library')).toBe(false);
  });

  it('says "Not in the library" for a font with no copy while the card is not known', async () => {
    await setup({ fonts: ['Graflex', 'Nowhere'] });
    await waitFor(() => expect(chip('Nowhere', 'Not in the library')).toBe(true));
    expect(chip('Graflex', 'Copied on the Card step')).toBe(true);
    await pause();
    expect(chip('Nowhere', 'Missing')).toBe(false);
  });

  it('knows the card from the fonts the saber listed when it was last read', async () => {
    await setup({ fonts: ['Nowhere', 'Graflex'], record: { fonts: ['nowhere'] } });
    await waitFor(() => expect(chip('Nowhere', 'On the card')).toBe(true));
    expect(chip('Graflex', 'Copied on the Card step')).toBe(true);
  });

  it("knows the card from the plugged-in saber's own answer", async () => {
    await setup({ fonts: ['Nowhere', 'Elsewhere'], plugged: true, answers: { list_fonts: ['Nowhere', ''], [CAT]: ['voice_pack_version=2'], [DIR]: ['mnum 0', 'Done listing files.'] } });
    await waitFor(() => expect(chip('Nowhere', 'On the card')).toBe(true));
    expect(chip('Elsewhere', 'Missing')).toBe(true);
  });

  it('falls back to the last-read fonts when the plugged-in saber lists none', async () => {
    await setup({ fonts: ['Nowhere'], record: { fonts: ['Nowhere'] }, plugged: true, answers: { list_fonts: [], [CAT]: ['voice_pack_version=2'], [DIR]: ['mnum 0', 'Done listing files.'] } });
    await pause(100);
    expect(chip('Nowhere', 'On the card')).toBe(true);
  });

  it('prefers the card in a reader to what the saber listed last time', async () => {
    await setup({ fonts: ['Graflex', 'Nowhere'], record: { fonts: ['Nowhere'] }, reader: { fonts: ['Graflex'] } });
    await waitFor(() => expect(chip('Nowhere', 'Missing')).toBe(true));
    expect(chip('Graflex', 'On the card')).toBe(true);
  });
});

// ---- 4. remove ----

describe('removing a chosen font', () => {
  const ask = (folder: string) => screen.getByRole('group', { name: `Take ${folder} off the list` });

  it('a font a preset uses: says which preset goes with it, and changes nothing until told to', async () => {
    const { user, rig } = await setup({ fonts: ['Graflex', 'Vader'], presets: ['Rey_Training;common', 'Graflex;common'] });
    await user.click(screen.getByRole('button', { name: 'Remove Graflex' }));
    expect(hasText(ask('Graflex'), `Preset 2 (Preset 2) plays Graflex, so that preset goes with the font. This changes the list for the next install: nothing on ${NAME} changes now.`)).toBe(true);
    expect(rig.saves).toHaveLength(0);
    await user.click(within(ask('Graflex')).getByRole('button', { name: 'Keep the font' }));
    expect(screen.queryByRole('group', { name: 'Take Graflex off the list' })).toBeNull();
    expect(rig.saves).toHaveLength(0);
    expect(chosenNames()).toContain('Graflex');
  });

  it('takes the font and its presets off the list for the next install, leaving the others', async () => {
    const { user, rig } = await setup({ fonts: ['Graflex'], presets: ['Graflex;common', 'Vader;common', 'graflex;common', 'Vader;Graflex;common'] });
    await user.click(screen.getByRole('button', { name: 'Remove Graflex' }));
    await seeText('Presets 1 (Preset 1), 3 (Preset 3) play Graflex, so those 2 presets go with the font. Preset 4 (Preset 4) takes some sounds from Graflex and carries on without them.');
    await user.click(within(ask('Graflex')).getByRole('button', { name: 'Take off the font and its 2 presets' }));
    await seeText(`Graflex is no longer chosen for ${NAME}, and its 2 presets are off the list for the next install.`);
    const saved = lastModel(rig)!;
    expect(saved.presets.map((p) => [p.name, p.font])).toEqual([['Preset 2', 'Vader;common'], ['Preset 4', 'Vader;common']]);
    expect(saved.fonts).toEqual(['Vader']);
    // A list for the next install, started from the saber's own four, as on Presets.
    expect(saved.presetsFrom?.name).toBe('edits made here');
    expect(saved.presetsFrom?.base).toHaveLength(4);
    await waitFor(() => expect(chosenNames()).toEqual(['Vader']));
  });

  it('keeps a list already started for the next install as it was started', async () => {
    const from = { name: 'My set', at: '2026-12-01T10:00:00.000Z', base: [{ name: 'Old', font: 'Old' }] };
    const { user, rig } = await setup({ fonts: ['Graflex'], presets: ['Graflex;common'], model: { presetsFrom: from } });
    await user.click(screen.getByRole('button', { name: 'Remove Graflex' }));
    await user.click(within(ask('Graflex')).getByRole('button', { name: 'Take off the font and its preset' }));
    await waitFor(() => expect(lastModel(rig)?.presets).toEqual([]));
    expect(lastModel(rig)!.presetsFrom).toEqual(from);
  });

  it('offers to choose another font for the preset instead', async () => {
    const { user, go } = await setup({ fonts: ['Graflex'], presets: ['Graflex;common'] });
    await user.click(screen.getByRole('button', { name: 'Remove Graflex' }));
    await user.click(within(ask('Graflex')).getByRole('button', { name: 'Choose another font on Presets' }));
    expect(go).toHaveBeenCalledWith('presets');
  });

  it('saves the model without the font, says so, and puts the font back in the library list', async () => {
    const { user, rig } = await setup({ fonts: ['Graflex', 'Vader', 'Rey_Training'], presets: ['Vader;common'] });
    expect(libraryOrder()).not.toContain('Graflex');
    await user.click(screen.getByRole('button', { name: 'Remove Graflex' }));
    await seeText(`Graflex is no longer chosen for ${NAME}.`);
    expect(rig.saves).toHaveLength(1);
    const saved = lastModel(rig)!;
    expect(saved.fonts).not.toContain('Graflex');
    expect(saved.fonts).toEqual(expect.arrayContaining(['Vader', 'Rey_Training']));
    await waitFor(() => expect(chosenNames()).toEqual(['Vader', 'Rey_Training']));
    expect(libraryOrder()).toContain('Graflex');
  });
});

// ---- 4b. the other fonts on the card ----

describe('the fonts on the card that are not chosen', () => {
  const backUp = () => screen.findByRole('button', { name: 'Back up and remove…' });

  it('lists them, never common or tracks, and Add chooses one', async () => {
    const { user, rig } = await setup({ fonts: ['Graflex'], reader: { fonts: ['Graflex', 'Old_Font', 'Vader', 'common', 'tracks'] } });
    await screen.findByRole('button', { name: 'Choose Old_Font' });
    expect(within(chosenList()).getAllByRole('button', { name: /^Choose / }).map(nameOf)).toEqual(['Choose Old_Font', 'Choose Vader']);
    expect(hasText(chosenList(), '30 MB · not in your font library')).toBe(true);
    expect(hasText(chosenList(), '30 MB · a font of this name is in your library')).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Choose Old_Font' }));
    await waitFor(() => expect(lastModel(rig)?.fonts).toEqual(['Graflex', 'Old_Font']));
  });

  it('without the card in a reader: says how, and sends the owner to the Card step', async () => {
    const { user, go } = await setup({ fonts: ['Graflex'], record: { fonts: ['Graflex', 'Old_Font'] } });
    await seeText('To remove fonts from the card, put the card in a card reader, or borrow it from the saber on the Card step.');
    expect(screen.queryByRole('button', { name: 'Back up and remove…' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Go to Card' }));
    expect(go).toHaveBeenCalledWith('card');
  });

  it('says nothing about a card never read', async () => {
    await setup({ fonts: ['Graflex'] });
    await pause();
    noText('Also on the card');
  });

  it('backs up and removes the ones ticked, says where they are kept, and reads the card again', async () => {
    const { f, user } = await setup({ fonts: ['Graflex'], presets: ['Graflex;common'], reader: { fonts: ['Graflex', 'Old_Font', 'Vader'] } });
    await user.click(await backUp());
    const d = screen.getByRole('dialog', { name: 'Remove fonts from the card' });
    // Nothing is ticked, so nothing can be removed by accident.
    expect((within(d).getByRole('button', { name: 'Back up and remove' }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(within(d).getByRole('button', { name: 'Tick the 2 not in use' }));
    expect(within(d).getAllByRole('checkbox').map((c) => (c as HTMLInputElement).checked)).toEqual([false, true, true]);
    await user.click(within(d).getByRole('button', { name: 'Back up and remove 2 fonts' }));
    await waitFor(() => expect(f.api.sd.removeFont.mock.calls).toEqual([['E:\\', 'Old_Font', '5A1C3F0E'], ['E:\\', 'Vader', '5A1C3F0E']]));
    await seeText('2 fonts removed from the card. Your font library has a copy of each.');
    expect(hasText(d, 'Old_Font: added to your font library')).toBe(true);
    expect(hasText(d, 'Vader: already in your font library')).toBe(true);
    await user.click(within(d).getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await seeText('Every font on the card is on the list above.');
    // What came off the card is in the library list now.
    expect(libraryRows().map((r) => norm(r.textContent)).some((t) => t.includes('Old_Font'))).toBe(true);
  });

  it('warns before removing a font presets play, and that the Card step puts a chosen font back', async () => {
    const { user } = await setup({ fonts: ['Graflex'], presets: ['Graflex;common'], reader: { fonts: ['Graflex'] } });
    await user.click(await backUp());
    const d = screen.getByRole('dialog');
    expect(hasText(d, 'Preset 1')).toBe(true);
    await user.click(within(d).getByRole('checkbox', { name: 'Graflex' }));
    expect(hasText(d, `${NAME}’s presets use Graflex. Without that font on the card, its presets have no sound.`)).toBe(true);
    expect(hasText(d, 'Graflex is on the list in Install › Fonts, so the Card step copies it back.')).toBe(true);
    await user.click(within(d).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('stops at the first font that cannot be kept, saying why and what was left alone', async () => {
    const { f, user } = await setup({ reader: { fonts: ['A1', 'B2', 'C3', 'D4'] } });
    const real = f.api.sd.removeFont.getMockImplementation()!;
    f.api.sd.removeFont.mockImplementation(async (root, name, vol) => { if (name === 'B2') throw remoteError('sd:removeFont', 'There is no room to keep B2 on this computer.'); return real(root, name, vol); });
    await user.click(await backUp());
    const d = screen.getByRole('dialog');
    await user.click(within(d).getByRole('button', { name: 'Tick all' }));
    await user.click(within(d).getByRole('button', { name: 'Back up and remove 4 fonts' }));
    await seeText('There is no room to keep B2 on this computer.');
    expect(f.api.sd.removeFont).toHaveBeenCalledTimes(2);
    expect(hasText(d, '1 font removed from the card. Your font library has a copy.')).toBe(true);
    expect(hasText(d, 'The other 2 fonts were not touched: C3 and D4.')).toBe(true);
  });

  it('shows each font\'s progress, stays open meanwhile, and can stop after the one under way', async () => {
    const { f, user } = await setup({ reader: { fonts: ['A1', 'B2'] } });
    const held = deferred<{ folder: string; had: boolean }>();
    f.api.sd.removeFont.mockImplementationOnce(() => held.promise);
    await user.click(await backUp());
    const d = screen.getByRole('dialog');
    await user.click(within(d).getByRole('button', { name: 'Tick all' }));
    await user.click(within(d).getByRole('button', { name: 'Back up and remove 2 fonts' }));
    act(() => f.copyProgress({ name: 'A1', done: 3, total: 24 }));
    await seeText('Backing up A1: 3 of 24 files');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeNull();
    await user.click(within(d).getByRole('button', { name: 'Stop after this font' }));
    await act(async () => { held.resolve({ folder: 'A1-2', had: false }); });
    await seeText('Stopped. B2 is still on the card.');
    expect(f.api.sd.removeFont).toHaveBeenCalledTimes(1);
    expect(hasText(d, 'A1: added to your font library as A1-2, beside a different A1')).toBe(true);
  });
});

// ---- 5. the library list ----

describe('the font library list', () => {
  it('lists every library font not already chosen, whatever the case, in library order', async () => {
    await setup({ fonts: ['graflex'] });
    expect(libraryOrder()).toEqual(['Rey_Training', 'Vader', 'Obi']);
  });

  it('shows each font by its name, then folder, maker and size', async () => {
    await setup({ fonts: [] });
    const row = libraryRow('Vader ·');
    expect(hasText(row, 'Dark Lord')).toBe(true);
    expect(hasText(row, 'Vader · Saberfont · 30 MB')).toBe(true);
  });

  it('keeps library order with favourites first off, and marks a favourite', async () => {
    await setup({ fonts: [] });
    expect(libraryOrder()).toEqual(['Graflex', 'Rey_Training', 'Vader', 'Obi']);
    const row = libraryRow('Obi ·');
    const mark = within(row).queryByText('Favourite') ?? within(row).queryByTitle('Favourite') ?? within(row).queryByLabelText('Favourite');
    expect(mark).not.toBeNull();
  });

  it('puts favourites first when that setting is on', async () => {
    setFavouritesFirst(true);
    await setup({ fonts: [] });
    expect(libraryOrder()).toEqual(['Obi', 'Graflex', 'Rey_Training', 'Vader']);
  });

  it('chooses a font with Add: saved at the end of the list, said, and moved to the chosen list', async () => {
    const { user, rig } = await setup({ fonts: ['Rey_Training', 'Obi'], presets: ['Obi;common'] });
    await user.click(within(libraryRow('Vader ·')).getByRole('button', { name: 'Add' }));
    await seeText(`Vader is chosen for ${NAME}.`);
    expect(rig.saves).toHaveLength(1);
    expect(lastModel(rig)!.fonts).toEqual(['Rey_Training', 'Obi', 'Vader']);
    await waitFor(() => expect(chosenNames()).toContain('Vader'));
    expect(libraryOrder()).not.toContain('Vader');
  });

  it('finds a font by folder, name or maker, ignoring case and surrounding spaces', async () => {
    const { user } = await setup({ fonts: [] });
    const box = searchBox();
    await user.type(box, '  kyberPHONIC ');
    expect(libraryOrder()).toEqual(['Graflex']);
    await user.clear(box);
    await user.type(box, 'dark lord');
    expect(libraryOrder()).toEqual(['Vader']);
    await user.clear(box);
    await user.type(box, 'REY_');
    expect(libraryOrder()).toEqual(['Rey_Training']);
  });

  it('says when no other font matches the search', async () => {
    const { user } = await setup({ fonts: [] });
    await user.type(searchBox(), 'zzz');
    expect(libraryRows()).toHaveLength(0);
    await seeText('No other font matches.', libraryList);
  });

  it('says when the library is empty', async () => {
    await setup({ library: [], fonts: [] });
    await seeText('Your font library is empty. Add a font package (.zip) or a font folder.', libraryList);
  });

  it('says when every library font is chosen', async () => {
    await setup({ fonts: ['Graflex', 'Rey_Training', 'Vader', 'obi'] });
    await seeText('Every font in the library is chosen.', libraryList);
  });
});

// ---- the lists before they are read: a fresh copy of the page's modules, so nothing is loaded yet ----

describe('before the shared lists are read', () => {
  /** FontChoice with its own fresh shared lists, and a bridge whose lists answer only when the test says. */
  async function freshSetup(o: { libraryFails?: Error; fonts?: string[] } = {}) {
    const f = fontApi({ library: LIBRARY, packs: PACKS, voicePacks: VOICES });
    const lib = deferred<LibraryFont[]>();
    const voices = deferred<{ packs: VoicePackChoice[]; support: null; source: null; credit: null }>();
    f.api.fontLibrary.list.mockImplementation(() => (o.libraryFails ? Promise.reject(o.libraryFails) : lib.promise));
    f.api.sd.voicePacks.mockImplementation(() => voices.promise);
    (globalThis as unknown as { hiltwright: unknown }).hiltwright = f.api;
    vi.resetModules();
    const { FontChoice: Fresh } = await import('../../src/renderer/src/FontChoice');
    const s = saberRecord({ name: NAME, model: model({ fonts: o.fonts ?? ['Graflex', 'Nowhere'] }) });
    const start = { saber: s };
    const rig = makeRig(start);
    render(<Harness start={start} rig={rig} go={vi.fn()} screen={(p) => <Fresh {...p} />} />);
    return { f, lib, voices };
  }

  it('says the library is being read, and makes no call on what is missing yet', async () => {
    const { lib } = await freshSetup();
    await seeText('Reading your font library…', libraryList);
    await seeText('Looking in the font library…', () => chosenRow('Graflex'));
    expect(chip('Nowhere', 'Not in the library')).toBe(false);
    expect(chip('Nowhere', 'Missing')).toBe(false);
    noText('is not in your font library');
    await act(async () => { lib.resolve(LIBRARY); });
    await seeText('Graflex Elite by Kyberphonic · 40 MB', () => chosenRow('Graflex'));
    noText('Reading your font library…');
  });

  it('says the voice packs are being found until their list is read', async () => {
    const { voices } = await freshSetup();
    await seeText('Finding the voice packs…', voicePanel);
    expect(within(voicePanel()).queryByRole('combobox', { name: 'Voice pack' })).toBeNull();
    await act(async () => { voices.resolve({ packs: VOICES, support: null, source: null, credit: null }); });
    await waitFor(() => expect(within(voicePanel()).getByRole('combobox', { name: 'Voice pack' })).toBeTruthy());
  });

  it('says when the font library cannot be read, without Electron\'s prefix', async () => {
    await freshSetup({ libraryFails: remoteError('fontLibrary:list', 'the folder is gone') });
    await seeText('The font library could not be read: the folder is gone');
    noText("Error invoking remote method");
  });
});

// ---- 6. a save that fails ----

describe('a save that fails', () => {
  const fail = (rig: Rig) => { rig.failSave.error = remoteError('library:updateSaber', 'the disk is full'); };

  it('says so when adding, and leaves both lists as they were', async () => {
    const { user, rig } = await setup({ fonts: ['Rey_Training'] });
    fail(rig);
    await user.click(within(libraryRow('Vader ·')).getByRole('button', { name: 'Add' }));
    await seeText('Not saved: the disk is full');
    noText('Error invoking remote method');
    expect(chosenNames()).toEqual(['Rey_Training']);
    expect(libraryOrder()).toContain('Vader');
  });

  it('says so when removing, and keeps the font chosen', async () => {
    const { user, rig } = await setup({ fonts: ['Rey_Training', 'Vader'] });
    fail(rig);
    await user.click(screen.getByRole('button', { name: 'Remove Vader' }));
    await seeText('Not saved: the disk is full');
    expect(chosenNames()).toEqual(['Rey_Training', 'Vader']);
    expect(libraryOrder()).not.toContain('Vader');
  });

  it('says so when choosing a voice, and keeps the voice shown', async () => {
    const { user, rig } = await setup({ fonts: ['Graflex'] });
    fail(rig);
    const combo = within(voicePanel()).getByRole('combobox', { name: 'Voice pack' });
    await user.click(combo);
    await user.click(screen.getByRole('option', { name: 'English B' }));
    await seeText('Not saved: the disk is full');
    expect(norm(combo.textContent)).toContain('English A');
  });
});

// ---- 7. adding fonts from this computer ----

describe('adding fonts from this computer', () => {
  const added = (names: string[], skipped: ImportResult['skipped'] = []): ImportResult => ({ added: names, skipped });
  /** Main adding fonts to the library: they are listed from then on. */
  const adds = (f: FontApi, which: 'addZip' | 'addFolder', result: ImportResult | null, fonts: LibraryFont[] = []) =>
    f.api.fontLibrary[which].mockImplementation(async () => { f.state.library = [...f.state.library, ...fonts]; return result; });

  it('does nothing when the owner cancels', async () => {
    const { f, user, rig } = await setup({ fonts: ['Graflex'] });
    const before = f.api.fontLibrary.list.mock.calls.length;
    await user.click(screen.getByRole('button', { name: 'Add .zip' }));
    await pause();
    expect(f.api.fontLibrary.addZip).toHaveBeenCalledTimes(1);
    expect(rig.saves).toHaveLength(0);
    expect(f.api.fontLibrary.list.mock.calls.length).toBe(before);
    noText('chosen for');
  });

  it('adds a package, reads the library again, and chooses the new font in one save', async () => {
    const { f, user, rig } = await setup({ fonts: ['Graflex'] });
    const result = added(['Starkiller']);
    adds(f, 'addZip', result, [lib('Starkiller', 20)]);
    const before = f.api.fontLibrary.list.mock.calls.length;
    await user.click(screen.getByRole('button', { name: 'Add .zip' }));
    await seeText(`${importSummary(result).text} The font is chosen for ${NAME}.`);
    expect(f.api.fontLibrary.list.mock.calls.length).toBeGreaterThan(before);
    expect(rig.saves).toHaveLength(1);
    expect(lastModel(rig)!.fonts).toEqual(['Graflex', 'Starkiller']);
    await waitFor(() => expect(chosenNames()).toEqual(['Graflex', 'Starkiller']));
    await seeText('Starkiller · 20 MB', () => chosenRow('Starkiller'));
  });

  it('adds a folder of several fonts and chooses them all in one save, in the order added', async () => {
    const { f, user, rig } = await setup({ fonts: ['Graflex'] });
    const result = added(['Zed', 'Alpha'], [{ name: 'Vader', why: 'already there', reason: 'have' }]);
    adds(f, 'addFolder', result, [lib('Zed', 10), lib('Alpha', 11)]);
    await user.click(screen.getByRole('button', { name: 'Add folder' }));
    await seeText(`${importSummary(result).text} The fonts are chosen for ${NAME}.`);
    expect(f.api.fontLibrary.addFolder).toHaveBeenCalledTimes(1);
    expect(rig.saves).toHaveLength(1);
    expect(lastModel(rig)!.fonts).toEqual(['Graflex', 'Zed', 'Alpha']);
  });

  it('only says what happened when nothing new was added', async () => {
    const { f, user, rig } = await setup({ fonts: ['Graflex'] });
    const result = added([], [{ name: 'Vader', why: 'already there', reason: 'have' }]);
    adds(f, 'addZip', result);
    await user.click(screen.getByRole('button', { name: 'Add .zip' }));
    await seeText(importSummary(result).text);
    await pause();
    expect(rig.saves).toHaveLength(0);
    noText('chosen for');
  });

  it('says why adding failed, without Electron\'s prefix', async () => {
    const { f, user, rig } = await setup({ fonts: ['Graflex'] });
    f.api.fontLibrary.addFolder.mockRejectedValue(remoteError('fontLibrary:addFolder', 'the folder holds no sound font'));
    await user.click(screen.getByRole('button', { name: 'Add folder' }));
    await seeText('the folder holds no sound font');
    noText('Error invoking remote method');
    expect(rig.saves).toHaveLength(0);
  });

  it('holds every add button and shows its progress while it runs', async () => {
    const { f, user } = await setup({ fonts: [] });
    const running = deferred<ImportResult | null>();
    f.api.fontLibrary.addZip.mockImplementation(() => running.promise);
    await user.click(screen.getByRole('button', { name: 'Add .zip' }));
    const disabled = (b: HTMLElement) => (b as HTMLButtonElement).disabled;
    await waitFor(() => expect(disabled(screen.getByRole('button', { name: 'Add .zip' }))).toBe(true));
    expect(disabled(screen.getByRole('button', { name: 'Add folder' }))).toBe(true);
    expect(addButtons(libraryList()).length).toBeGreaterThan(0);
    for (const b of addButtons(libraryList())) expect(disabled(b)).toBe(true);
    await seeText('Adding fonts to the library…');
    act(() => f.fontProgress('Unpacking Starkiller.zip: 12 of 40 files'));
    await seeText('Unpacking Starkiller.zip: 12 of 40 files');
    await act(async () => { running.resolve(null); });
    await waitFor(() => expect(disabled(screen.getByRole('button', { name: 'Add .zip' }))).toBe(false));
    expect(disabled(screen.getByRole('button', { name: 'Add folder' }))).toBe(false);
    for (const b of addButtons(libraryList())) expect(disabled(b)).toBe(false);
    noText('Unpacking Starkiller.zip: 12 of 40 files');
    noText('Adding fonts to the library…');
  });
});

// ---- 8. fonts Hiltwright cannot copy ----

describe('chosen fonts Hiltwright cannot copy', () => {
  it('warns about one when the card is known not to have it', async () => {
    await setup({ fonts: ['Graflex', 'Nowhere'], reader: { fonts: [] } });
    await seeText('Nowhere is not in your font library or on the card. It cannot be copied: add it to the library below.');
  });

  it('warns about one when the card has not been read', async () => {
    await setup({ fonts: ['Graflex', 'Nowhere'] });
    await seeText("Nowhere is not in your font library. The card's fonts have not been read yet. Unless the card has it already, add it to the library below so it can be copied.");
  });

  it('names several together when the card is known', async () => {
    await setup({ fonts: ['Nowhere', 'Graflex', 'Elsewhere'], reader: { fonts: [] } });
    await seeText('Nowhere, Elsewhere are not in your font library or on the card. They cannot be copied: add them to the library below.');
  });

  it('names several together when the card has not been read', async () => {
    await setup({ fonts: ['Nowhere', 'Elsewhere'] });
    await seeText('Nowhere, Elsewhere are not in your font library.');
    const [note] = elementsWithText(document.body, 'Nowhere, Elsewhere are not in your font library.');
    expect(norm(note.textContent)).toContain("The card's fonts have not been read yet.");
    expect(norm(note.textContent)).toContain('them');
  });

  it('never warns about a font the card has', async () => {
    await setup({ fonts: ['Nowhere', 'Graflex'], reader: { fonts: ['nowhere'] } });
    await waitFor(() => expect(chip('Nowhere', 'On the card')).toBe(true));
    noText('is not in your font library');
  });

  it('does not warn about a font in the library or one that comes with Hiltwright', async () => {
    await setup({ fonts: ['Graflex', 'TeensySF'], reader: { fonts: [] } });
    await waitFor(() => expect(chip('Graflex', 'Copied on the Card step')).toBe(true));
    noText('is not in your font library');
    noText('are not in your font library');
  });
});

// ---- 9. the footer ----

describe('the footer', () => {
  it('counts the fonts to copy and their size from the library', async () => {
    await setup({ fonts: ['Graflex', 'Rey_Training'] });
    await seeText('2 fonts, 65 MB, to copy onto the card on the Card step.');
  });

  it('counts one font in the singular, leaving out fonts already on the card', async () => {
    await setup({ fonts: ['Graflex', 'Rey_Training'], reader: { fonts: ['Graflex'] } });
    await seeText('1 font, 25 MB, to copy onto the card on the Card step.');
  });

  it('counts the chosen fonts not in the font library', async () => {
    await setup({ fonts: ['Nowhere', 'Graflex'] });
    await seeText('1 not in the font library.');
    await seeText('1 font, 40 MB, to copy onto the card on the Card step.');
  });

  it('says there is nothing to copy when the card has every chosen font', async () => {
    await setup({ fonts: ['Graflex', 'Vader'], reader: { fonts: ['graflex', 'VADER'] } });
    await seeText('Nothing to copy: the card has every chosen font, as last read.');
  });

  const next = () => within(screen.getByRole('group', { name: 'Next step' })).getByRole('button', { name: 'Presets' }) as HTMLButtonElement;
  it('holds the way on to Presets until a font is chosen', async () => {
    await setup({ fonts: [] });
    expect(next().disabled).toBe(true);
    expect(screen.getByText('Choose at least one font first.')).toBeTruthy();
  });

  it('goes on to Presets, and to the Font library', async () => {
    const { user, go } = await setup({ fonts: ['Graflex'] });
    await user.click(next());
    expect(go).toHaveBeenCalledWith('presets');
    const link = screen.queryByRole('link', { name: 'Font library' }) ?? screen.getByRole('button', { name: 'Font library' });
    await user.click(link);
    expect(go).toHaveBeenCalledWith('library');
  });
});

// ---- 10. the voice pack ----

describe('the voice pack panel', () => {
  it.each(['sa22c', 'bc', 'default'] as const)('is not there for the %s prop', async (prop) => {
    await setup({ fonts: ['Graflex'], model: { prop } });
    await pause();
    expect(screen.queryByRole('region', { name: 'Voice pack' })).toBeNull();
  });

  it('offers the voices grouped, showing the one that comes with Hiltwright when none is chosen', async () => {
    const { user } = await setup({ fonts: ['Graflex'], reader: { fonts: ['Graflex'] } });
    const combo = within(voicePanel()).getByRole('combobox', { name: 'Voice pack' });
    expect(norm(combo.textContent)).toContain('English A');
    await seeText('By NoSloppy, 2024 · comes with Hiltwright · put on only when the card has no working pack', voicePanel);
    await user.click(combo);
    const list = screen.getByRole('listbox');
    expect(within(list).getAllByRole('option').map((o) => norm(o.textContent))).toEqual(['English A', 'English B', 'Vader Voice']);
    expect(hasText(list, 'Proffie voices')).toBe(true);
    expect(hasText(list, 'Characters')).toBe(true);
  });

  it('shows the chosen voice, downloaded before', async () => {
    await setup({ fonts: ['Graflex'], model: { voicePack: 'english-b' } });
    expect(norm(within(voicePanel()).getByRole('combobox', { name: 'Voice pack' }).textContent)).toContain('English B');
    await seeText('By NoSloppy, 2024 · downloaded before', voicePanel);
    noText('put on only when the card has no working pack', voicePanel());
  });

  it('says a voice this computer does not have is downloaded at install, with its size', async () => {
    await setup({ fonts: ['Graflex'], model: { voicePack: 'vader-voice' } });
    await seeText('By NoSloppy, 2024 · downloads 45 MB at install', voicePanel);
  });

  it('saves the voice chosen and says so', async () => {
    const { user, rig } = await setup({ fonts: ['Graflex'] });
    await user.click(within(voicePanel()).getByRole('combobox', { name: 'Voice pack' }));
    await user.click(screen.getByRole('option', { name: 'Vader Voice' }));
    await seeText(`Vader Voice is the voice for ${NAME}.`);
    expect(rig.saves).toHaveLength(1);
    expect(lastModel(rig)!.voicePack).toBe('vader-voice');
    await waitFor(() => expect(norm(within(voicePanel()).getByRole('combobox', { name: 'Voice pack' }).textContent)).toContain('Vader Voice'));
  });

  describe('the state of the pack on the card', () => {
    it('says the card is being checked while it is', async () => {
      const { look } = await setup({ fonts: ['Graflex'], reader: { fonts: [] }, holdLook: true });
      await seeText('Checking the card', voicePanel);
      await act(async () => { look.resolve(); });
      await seeText('Version 2 on the card', voicePanel);
      noText('Checking the card', voicePanel());
    });

    it('says the card was not read when nothing is known about it', async () => {
      await setup({ fonts: ['Graflex'] });
      await seeText('Card not read', voicePanel);
      await seeText('What is on the card is checked once Nihilus is plugged in, or its card is in a card reader.', voicePanel);
    });

    it('says the card was not read when the check found it out of the saber', async () => {
      await setup({ fonts: ['Graflex'], plugged: true, answers: { list_fonts: ['Failed to mount SD card.'], [CAT]: ['Failed to mount SD card.'], [DIR]: ['Failed to mount SD card.'] } });
      await waitFor(() => expect(hasText(voicePanel(), 'Card not read')).toBe(true));
    });

    it('says why the pack could not be checked, and looks again on request', async () => {
      const { user, f } = await setup({ fonts: ['Graflex'], plugged: true, answers: { list_fonts: ['Graflex'], [CAT]: ['Whut? :cat'], [DIR]: ['Whut? :dir'] } });
      await seeText("The card's voice pack could not be checked: this firmware does not answer the card commands (cat and dir).", voicePanel);
      expect(hasText(voicePanel(), 'Card not read')).toBe(true);
      const looks = f.api.sd.look.mock.calls.length;
      await user.click(within(voicePanel()).getByRole('button', { name: 'Look again' }));
      await waitFor(() => expect(f.api.sd.look.mock.calls.length).toBeGreaterThan(looks));
    });

    it('works: version 2 on the card, and no note with no change', async () => {
      await setup({ fonts: ['Graflex'], reader: { fonts: ['Graflex'], voice: GOOD_VOICE } });
      await seeText('Version 2 on the card', voicePanel);
      noText('The Card step does this', voicePanel());
      expect(within(voicePanel()).queryByRole('button', { name: 'Fix it on the card' })).toBeNull();
      expect(within(voicePanel()).queryByRole('button', { name: 'Put it on the card' })).toBeNull();
    });

    it('works with the chosen voice already put on by Hiltwright: no note', async () => {
      const id = `saber-voice-${Math.random().toString(36).slice(2)}`;
      rememberVoiceOn(id, 'english-b');
      await setup({ fonts: ['Graflex'], model: { voicePack: 'english-b' }, record: { id }, reader: { fonts: ['Graflex'], voice: GOOD_VOICE } });
      await seeText('Version 2 on the card', voicePanel);
      noText('The Card step does this', voicePanel());
    });

    it('a missing pack: says what the card needs and sends the owner to the Card step to fix it', async () => {
      const { user, go } = await setup({ fonts: ['Graflex'], reader: { fonts: ['Graflex'], voice: NO_VOICE } });
      await seeText('Missing', voicePanel);
      await seeText(`${voiceNeedText('missing', 'English A', NO_VOICE)} The Card step does this, with the card in a card reader. Until then the saber speaks an error on every preset change.`, voicePanel);
      await user.click(within(voicePanel()).getByRole('button', { name: 'Fix it on the card' }));
      expect(go).toHaveBeenCalledWith('card');
    });

    it('an old pack: says its version on the card, and the chosen pack replaces it', async () => {
      const old: VoicePackStatus = { ini: true, version: 1, menuSounds: true, mixed: [] };
      await setup({ fonts: ['Graflex'], model: { voicePack: 'english-b' }, reader: { fonts: ['Graflex'], voice: old } });
      await seeText('Version 1 on the card', voicePanel);
      await seeText(`${voiceNeedText('old', 'English B', old)} The Card step does this, with the card in a card reader. Until then the saber speaks an error on every preset change.`, voicePanel);
      expect(within(voicePanel()).getByRole('button', { name: 'Fix it on the card' })).toBeTruthy();
    });

    it('a mixed pack: says it is mixed with an old pack', async () => {
      const mixed: VoicePackStatus = { ini: true, version: 2, menuSounds: true, mixed: ['mnum'] };
      await setup({ fonts: ['Graflex'], reader: { fonts: ['Graflex'], voice: mixed } });
      await seeText('Mixed with an old pack', voicePanel);
      await seeText(`${voiceNeedText('mixed', 'English A', mixed)} The Card step does this, with the card in a card reader. Until then the saber speaks an error on every preset change.`, voicePanel);
      expect(within(voicePanel()).getByRole('button', { name: 'Fix it on the card' })).toBeTruthy();
    });

    it('a working pack but another voice chosen: offers to put it on, with no error warning', async () => {
      const { user, go } = await setup({ fonts: ['Graflex'], model: { voicePack: 'english-b' }, reader: { fonts: ['Graflex'], voice: GOOD_VOICE } });
      await seeText('Version 2 on the card', voicePanel);
      await seeText(`${voiceNeedText('change', 'English B', GOOD_VOICE)} The Card step does this, with the card in a card reader.`, voicePanel);
      noText('Until then the saber speaks an error', voicePanel());
      await user.click(within(voicePanel()).getByRole('button', { name: 'Put it on the card' }));
      expect(go).toHaveBeenCalledWith('card');
    });
  });
});
