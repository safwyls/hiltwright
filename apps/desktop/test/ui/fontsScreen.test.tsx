// @vitest-environment jsdom
// The Card page (Fonts.tsx), mounted as Install › Card (mode "install": the picked saber's card made ready for its next
// flash in one trip) and Live › Card (mode "live": a small fix on the plugged-in saber's card). Finding and choosing the
// card, cards a saber cannot use, the fonts on it, the preset fonts and adding a font, whose card it is, the voice pack,
// Install's trip, and borrowing the card over USB. Written from the behaviour spec, over the real useWorkspace and a
// faked bridge and board.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { copyAnywayQuestion, type SaberConfigModel, type VoicePackStatus } from '@hiltwright/core';
import type { CardInfo, FontEntry, LibraryFont, PackInfo, SaberRecord, VoicePackChoice, VoicePackInfo } from '../../src/shared/api';
import { Fonts } from '../../src/renderer/src/Fonts';
import { rememberCardChoice } from '../../src/renderer/src/cardChoice';
import { packCredit } from '../../src/renderer/src/fontNeeds';
import { voiceOnCard } from '../../src/renderer/src/voiceChoice';
import { GOOD_VOICE, NO_VOICE, card, deferred, fontPack, installApi, libFont, model, preset, remoteError, saberRecord, sent, voiceChoice } from './cardTestFakes';
import { Harness, elementsWithText, fontApi, hasText, makeRig, norm, report, type BoardStart, type FontApi } from './fontScreens.harness';

const NAME = 'Nihilus';
const E = 'E:\\';
const VOL = '5A1C3F0E';

beforeAll(() => { Element.prototype.scrollIntoView = vi.fn(); });
beforeEach(() => {
  localStorage.clear();
  rememberCardChoice(null);
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

// ---- fonts, cards and sabers ----

function lib(folder: string, mbytes: number, meta: Partial<LibraryFont['meta']> = {}): LibraryFont {
  const f = libFont(folder, mbytes * 1_000_000);
  return { ...f, meta: { ...f.meta, ...meta } };
}
const GRAFLEX = lib('Graflex', 40, { name: 'Graflex Elite', maker: 'Kyberphonic' });
const REY = lib('Rey_Training', 25);
const LIBRARY = [GRAFLEX, REY];
const TEENSY = fontPack('pack-teensy', 'TeensySF');
const PACKS: PackInfo[] = [TEENSY, fontPack('pack-locked', 'Locked', { copy: false })];
const VOICES: VoicePackChoice[] = [voiceChoice('english-a', 'English A', 'bundled'), voiceChoice('english-b', 'English B', 'downloaded')];
const LINKED = [{ serial: VOL, label: 'NIHILUS', at: '2026-11-01T10:00:00.000Z' }];

interface Opts {
  mode?: 'install' | 'live';
  /** What sd.look finds; null: Windows does not answer. Default: one ProffieOS card in E:. */
  cards?: CardInfo[] | null;
  contents?: Record<string, { fonts: string[]; voice: VoicePackStatus }>;
  reports?: Record<string, ReturnType<typeof report>>;
  tracks?: Record<string, { name: string; size: number }[]>;
  library?: LibraryFont[];
  packs?: PackInfo[];
  voicePacks?: VoicePackChoice[];
  presets?: string[];
  fonts?: string[];
  model?: Partial<SaberConfigModel>;
  record?: Partial<SaberRecord>;
  /** The card in E: is known as this saber's by its serial number. */
  linked?: boolean;
  others?: SaberRecord[];
  plugged?: boolean;
  answers?: Record<string, string[]>;
  send?: BoardStart['send'];
  card?: { shared: boolean; root: string | null };
  cardLostWhileShared?: boolean;
  /** Hold every sd.look until the test says. */
  holdLook?: boolean;
  /** What the card has for the display, and which of its fonts bring pictures. */
  display?: FontApi['state']['display'];
}

async function setup(o: Opts = {}) {
  const f = fontApi({
    library: o.library ?? LIBRARY,
    packs: o.packs ?? PACKS,
    voicePacks: o.voicePacks ?? VOICES,
    cards: o.cards === undefined ? [card()] : o.cards,
    // A copy: the fake bridge changes what is on its cards as the page writes to them.
    contents: structuredClone(o.contents ?? { [E]: { fonts: ['Kylo', 'Graflex'], voice: GOOD_VOICE } }),
    reports: o.reports,
    tracks: o.tracks,
    ...(o.display ? { display: o.display } : {}),
  });
  await installApi(f);
  const look = deferred<void>();
  if (o.holdLook) {
    const real = f.api.sd.look.getMockImplementation()!;
    f.api.sd.look.mockImplementation(async () => { await look.promise; return real(); });
  }
  const presets = (o.presets ?? []).map((font, i) => preset(font, `Preset ${i + 1}`));
  const s = saberRecord({ name: NAME, presets, ...(o.linked ? { cards: LINKED } : {}), ...o.record, model: model({ fonts: o.fonts ?? [], presets, ...o.model }) });
  const start: BoardStart = { saber: s, others: o.others, plugged: o.plugged, answers: o.answers, send: o.send, card: o.card, cardLostWhileShared: o.cardLostWhileShared };
  const rig = makeRig(start);
  const go = vi.fn();
  const user = userEvent.setup();
  const mode = o.mode ?? 'live';
  render(<Harness start={start} rig={rig} go={go} mode={mode} screen={(p) => <Fonts board={p.board} ws={p.ws} go={p.go as never} mode={mode} />} />);
  return { f, s, rig, go, user, look };
}

// ---- finding things ----

const seeText = (text: string, root: () => ParentNode = () => document.body) => waitFor(() => expect(hasText(root(), text), `"${text}" on the page`).toBe(true));
const noText = (text: string, root: ParentNode = document.body) => expect(hasText(root, text), `"${text}" not on the page`).toBe(false);
/** Text with either apostrophe, as a pattern. */
const apos = (text: string) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/['’]/g, "['’]"));
const seeMatch = (re: RegExp) => waitFor(() => expect(norm(document.body.textContent)).toMatch(re));
const pause = (ms = 40) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const button = (name: string | RegExp, root: HTMLElement = document.body) => within(root).getByRole('button', { name });
const isDisabled = (el: HTMLElement) => (el as HTMLButtonElement).disabled;
const heading = () => screen.getByRole('region', { name: 'SD card status' }).querySelector('h3, h2')!;
const cardTable = () => screen.getByRole('region', { name: 'Fonts on the card' });
const tab = (name: string) => screen.getByRole('tab', { name });
const selectedTab = () => norm(screen.getAllByRole('tab').find((t) => t.getAttribute('aria-selected') === 'true')?.textContent);
const presetSection = () => screen.getByRole('region', { name: 'Fonts the presets use' });
const STATUS = /On the card|Copy from library|Copy to card|Missing|In library|Ready to copy|Card not checked/;
/** A preset font's row on the Preset fonts tab: from its name up to the element that holds its status. */
function presetRow(folder: string): HTMLElement {
  const names = elementsWithText(presetSection(), folder).filter((el) => norm(el.textContent) === folder);
  if (!names.length) throw new Error(`no preset font ${folder}`);
  let row = names[0] as HTMLElement;
  while (!STATUS.test(norm(row.textContent)) && row.parentElement) row = row.parentElement;
  return row;
}
/** The preset font's row, once it is there. */
const presetRowSoon = async (folder: string) => { let row!: HTMLElement; await waitFor(() => { row = presetRow(folder); }); return row; };
/** Choose a drive in the Card list. */
async function chooseDrive(user: ReturnType<typeof userEvent.setup>, option: string) {
  await user.click(await screen.findByRole('combobox', { name: 'Card' }));
  await user.click(screen.getByRole('option', { name: option }));
}
const presetFolders = () => {
  const sec = presetSection();
  return ['Graflex', 'TeensySF', 'Nowhere', 'Kylo', 'Rey_Training', 'Locked'].filter((f) => elementsWithText(sec, f).some((el) => norm(el.textContent) === f));
};
/** The row of a font on the card. */
const cardRow = (name: string) => within(cardTable()).getAllByRole('row').find((r) => within(r).queryAllByText(name).length > 0)!;
/** The note (a .note box) holding `text`. */
const noteWith = (text: string) => elementsWithText(document.body, text)[0]?.closest('.note') ?? null;
/** Copies and other writes to any card, in order. */
const writes = (f: FontApi) => [
  ...f.api.fontLibrary.copyToCard.mock.calls.map((c) => `copyToCard ${c[0]}`),
  ...f.api.packs.copyFontToCard.mock.calls.map((c) => `copyFontToCard ${c[0]}`),
  ...f.api.sd.copyFont.mock.calls.map((c) => `copyFont ${c[0]}`),
  ...f.api.sd.installVoicePack.mock.calls.map(() => 'installVoicePack'),
];

// ---- 11. finding the card ----

describe('finding the card', () => {
  it('looks for drives on opening and reads the card it chose', async () => {
    const { f } = await setup({ linked: true });
    await waitFor(() => expect(norm(heading().textContent)).toBe('ProffieOS card at E:\\ (NIHILUS)'));
    expect(f.api.sd.look).toHaveBeenCalled();
    await waitFor(() => expect(f.api.sd.listFonts).toHaveBeenCalledWith(E));
    expect(f.api.sd.listTracks).toHaveBeenCalledWith(E);
    expect(f.api.sd.voicePack).toHaveBeenCalledWith(E);
  });

  it('takes the only ProffieOS card by itself, even when it is not known as the saber\'s', async () => {
    await setup({ cards: [card({ volumeSerial: 'AAAA0001', volumeId: 'AAAA0001' }), card({ root: 'G:\\', label: 'PHOTOS', proffie: false, hasPresetsIni: false, volumeSerial: 'BBBB0002' })] });
    await waitFor(() => expect(norm(heading().textContent)).toBe('ProffieOS card at E:\\ (NIHILUS)'));
  });

  it('describes the card\'s line: space, fonts, tracks, presets file, format and voice pack', async () => {
    await setup({ linked: true, tracks: { [E]: [{ name: 'mars.wav', size: 3_000_000 }] } });
    await seeMatch(/free of .+ · 2 fonts · 1 tracks · presets\.ini present · formatted FAT32 · voice pack version 2/);
  });

  it('says when the card has no presets file and no voice pack', async () => {
    await setup({ cards: [card({ hasPresetsIni: false, fileSystem: 'FAT32' })], contents: { [E]: { fonts: ['Kylo', 'Graflex'], voice: NO_VOICE } } });
    await seeMatch(/· 2 fonts · 0 tracks · presets\.ini not present · formatted FAT32 · voice pack not found/);
  });

  it('calls an empty card empty once it is chosen', async () => {
    const { user } = await setup({ cards: [card({ proffie: false, empty: true, hasPresetsIni: false, label: 'BLANK' })], contents: {} });
    await chooseDrive(user, 'E:\\ BLANK (empty)');
    await waitFor(() => expect(norm(heading().textContent)).toMatch(/^Empty card at E:\\/));
    await seeText('This card is empty.');
  });

  it('calls a drive with other files not a saber card once it is chosen', async () => {
    const { user } = await setup({ cards: [card({ proffie: false, empty: false, hasPresetsIni: false, label: 'PHOTOS' })], contents: {} });
    await chooseDrive(user, 'E:\\ PHOTOS (not a saber card)');
    await waitFor(() => expect(norm(heading().textContent)).toMatch(/^Not a saber card at E:\\/));
  });

  it("names the plugged-in saber's own card as its own", async () => {
    const s = saberRecord({ name: NAME });
    await setup({ record: { id: s.id, identity: s.identity }, plugged: true, cards: [card({ saberSerial: s.identity.usbSerial })], card: { shared: true, root: E } });
    await waitFor(() => expect(norm(heading().textContent)).toMatch(apos(`ProffieOS card at E:\\ (NIHILUS): ${NAME}'s own card`)));
  });

  it('says it is looking while the drives are being looked for', async () => {
    const { look } = await setup({ holdLook: true });
    await seeText('Looking for a card…');
    await act(async () => { look.resolve(); });
    await waitFor(() => expect(norm(heading().textContent)).toBe('ProffieOS card at E:\\ (NIHILUS)'));
  });

  it('asks which card is the saber\'s when there are several and none is known, reading none', async () => {
    const { f } = await setup({ cards: [card({ volumeSerial: 'AAAA0001' }), card({ root: 'F:\\', label: 'OTHER', volumeSerial: 'CCCC0003' })] });
    await seeMatch(apos("2 cards found. Which one is this saber's?"));
    await seeText('Choose the card in the list. Nothing is copied until you do.');
    await pause();
    expect(f.api.sd.listFonts).not.toHaveBeenCalled();
  });

  it('asks the owner to choose when only drives that are not saber cards are in', async () => {
    await setup({ cards: [card({ proffie: false, hasPresetsIni: false, label: 'PHOTOS' })], contents: {} });
    await seeText('No ProffieOS card found. Choose a card to use');
  });

  it('says no card was found when there is no drive', async () => {
    await setup({ cards: [] });
    await seeText('No ProffieOS card found');
    noText('Choose a card to use');
    await seeText('Nothing to show without a card.', cardTable);
  });
});

// ---- 12. choosing and looking again ----

describe('choosing the card and looking again', () => {
  const three = () => [
    card({ volumeSerial: 'AAAA0001' }),
    card({ root: 'F:\\', label: 'SPARE', volumeSerial: 'CCCC0003' }),
    card({ root: 'G:\\', label: 'BLANK', proffie: false, empty: true, hasPresetsIni: false, volumeSerial: 'DDDD0004' }),
    card({ root: 'H:\\', label: 'PHOTOS', proffie: false, empty: false, hasPresetsIni: false, volumeSerial: 'EEEE0005' }),
  ];

  it('lists every drive, with what each holds', async () => {
    const { user } = await setup({ cards: three() });
    await user.click(await screen.findByRole('combobox', { name: 'Card' }));
    const options = within(screen.getByRole('listbox')).getAllByRole('option').map((o) => norm(o.textContent));
    expect(options).toEqual(expect.arrayContaining(['E:\\ NIHILUS', 'F:\\ SPARE', 'G:\\ BLANK (empty)', 'H:\\ PHOTOS (not a saber card)']));
  });

  it("marks the saber's own card in the list", async () => {
    const s = saberRecord({ name: NAME });
    const { user } = await setup({ record: { id: s.id, identity: s.identity }, plugged: true, card: { shared: true, root: 'F:\\' }, cards: [card(), card({ root: 'F:\\', label: 'NIHILUS2', saberSerial: s.identity.usbSerial, volumeSerial: 'CCCC0003' })], contents: { [E]: { fonts: [], voice: GOOD_VOICE }, 'F:\\': { fonts: [], voice: GOOD_VOICE } } });
    await user.click(await screen.findByRole('combobox', { name: 'Card' }));
    const options = within(screen.getByRole('listbox')).getAllByRole('option').map((o) => norm(o.textContent));
    expect(options.some((o) => apos(`F:\\ NIHILUS2 (${NAME}'s own)`).test(o))).toBe(true);
  });

  it('shows the card chosen at once and reads its fonts, copying nothing', async () => {
    const { f, user } = await setup({ cards: three(), contents: { [E]: { fonts: ['Kylo'], voice: GOOD_VOICE }, 'F:\\': { fonts: ['Spare_Font'], voice: GOOD_VOICE } } });
    await user.click(await screen.findByRole('combobox', { name: 'Card' }));
    await user.click(screen.getByRole('option', { name: 'F:\\ SPARE' }));
    await waitFor(() => expect(norm(heading().textContent)).toMatch(/^ProffieOS card at F:\\ \(SPARE\)/));
    await waitFor(() => expect(f.api.sd.listFonts).toHaveBeenCalledWith('F:\\'));
    await waitFor(() => expect(within(cardTable()).queryAllByText('Spare_Font').length).toBeGreaterThan(0));
    expect(writes(f)).toEqual([]);
  });

  it('looks again and reads the card afresh even when nothing changed', async () => {
    const { f, user } = await setup({ linked: true });
    await waitFor(() => expect(f.api.sd.listFonts).toHaveBeenCalledWith(E));
    await pause(60);
    const looks = f.api.sd.look.mock.calls.length;
    const reads = f.api.sd.listFonts.mock.calls.length;
    await user.click(button('Look again', screen.getByRole('region', { name: 'SD card status' })));
    await waitFor(() => expect(f.api.sd.look.mock.calls.length).toBeGreaterThan(looks));
    await waitFor(() => expect(f.api.sd.listFonts.mock.calls.length).toBeGreaterThan(reads));
  });

  it('keeps the card shown when Windows does not answer, and says so', async () => {
    const { f, user } = await setup({ linked: true });
    await waitFor(() => expect(norm(heading().textContent)).toBe('ProffieOS card at E:\\ (NIHILUS)'));
    f.state.cards = null;
    await user.click(button('Look again', screen.getByRole('region', { name: 'SD card status' })));
    await seeText('Windows did not answer when Hiltwright asked for its drives.');
    expect(norm(heading().textContent)).toBe('ProffieOS card at E:\\ (NIHILUS)');
  });
});

// ---- 13. cards a saber cannot use ----

describe('cards a saber cannot use', () => {
  const exfat = () => setup({ cards: [card({ fileSystem: 'exFAT' })], contents: { [E]: { fonts: ['Kylo'], voice: GOOD_VOICE } }, presets: ['Graflex;common'] });

  it('warns that a saber cannot read an exFAT card', async () => {
    await exfat();
    await waitFor(() => expect([...document.querySelectorAll('*')].some((el) => norm(el.textContent).startsWith('A saber cannot read this card.'))).toBe(true));
  });

  it('asks before copying to it, and Cancel copies nothing', async () => {
    const { f, user } = await exfat();
    await user.click(await within(presetSection()).findByRole('button', { name: 'Copy from library' }));
    await seeText(copyAnywayQuestion('Graflex', E, 'exFAT'));
    expect(f.api.fontLibrary.copyToCard).not.toHaveBeenCalled();
    await user.click(button('Cancel'));
    await pause();
    expect(f.api.fontLibrary.copyToCard).not.toHaveBeenCalled();
    noText(copyAnywayQuestion('Graflex', E, 'exFAT'));
  });

  it('copies after Copy anyway', async () => {
    const { f, user } = await exfat();
    await user.click(await within(presetSection()).findByRole('button', { name: 'Copy from library' }));
    await user.click(await screen.findByRole('button', { name: 'Copy anyway' }));
    await waitFor(() => expect(f.api.fontLibrary.copyToCard).toHaveBeenCalledWith('Graflex', E, false, VOL));
  });

  it('says what a drive with other files is', async () => {
    const { user } = await setup({ cards: [card({ proffie: false, empty: false, hasPresetsIni: false, label: 'PHOTOS' })], contents: {} });
    await chooseDrive(user, 'E:\\ PHOTOS (not a saber card)');
    await waitFor(() => expect(norm(document.body.textContent)).toContain('This drive has other files on it and no fonts or presets.ini, so it is not a saber card.'));
  });
});

// ---- 14. the fonts on the card ----

describe('the fonts on the card', () => {
  const issue = (text: string) => ({ kind: 'rate' as const, text, files: [] });

  it('lists each font with its type, files, size and verdict', async () => {
    await setup({ linked: true, reports: { Kylo: report({ type: 'monophonic', files: 31, bytes: 52_000_000, issues: [issue('hum01.wav is 22 kHz'), issue('clsh02.wav is stereo')] }), Graflex: report({ files: 24, bytes: 30_000_000 }) } });
    await waitFor(() => expect(cardRow('Kylo')).toBeTruthy());
    const kylo = cardRow('Kylo');
    expect(hasText(kylo, 'monophonic · 31 files')).toBe(true);
    expect(hasText(kylo, '52 MB')).toBe(true);
    expect(hasText(kylo, '2 issues')).toBe(true);
    const graflex = cardRow('Graflex');
    expect(hasText(graflex, 'polyphonic · 24 files')).toBe(true);
    expect(hasText(graflex, '30 MB')).toBe(true);
    expect(hasText(graflex, 'Ready')).toBe(true);
  });

  it('says "1 issue" for one', async () => {
    await setup({ linked: true, reports: { Kylo: report({ issues: [issue('hum01.wav is 22 kHz')] }) } });
    await waitFor(() => expect(hasText(cardRow('Kylo'), '1 issue')).toBe(true));
    expect(hasText(cardRow('Kylo'), '1 issues')).toBe(false);
  });

  it('notes each issue under the table, at most eight, then how many more', async () => {
    const many = Array.from({ length: 6 }, (_, i) => issue(`problem ${i + 1}`));
    await setup({ linked: true, reports: { Kylo: report({ issues: many }), Graflex: report({ issues: many.map((x) => issue(x.text.replace('problem', 'trouble'))) }) } });
    await seeText('Kylo: problem 1', cardTable);
    const notes = ['Kylo', 'Graflex'].flatMap((n) => Array.from({ length: 6 }, (_, i) => `${n}: ${n === 'Kylo' ? 'problem' : 'trouble'} ${i + 1}`)).filter((t) => hasText(cardTable(), t));
    expect(notes).toHaveLength(8);
    await seeText('4 more…', cardTable);
  });

  it('says when the card has no font folders', async () => {
    await setup({ linked: true, contents: { [E]: { fonts: [], voice: GOOD_VOICE } } });
    await seeText('No font folders on this card.', cardTable);
  });

  it('opens a font\'s effects when its row is clicked', async () => {
    const { user } = await setup({ linked: true, reports: { Kylo: report({ effects: { hum: { mono: 0, poly: 1 }, clsh: { mono: 0, poly: 8 }, swng: { mono: 3, poly: 0 } } }) } });
    await waitFor(() => expect(cardRow('Kylo')).toBeTruthy());
    expect(screen.queryByRole('tab', { name: 'Selected font' })).toBeNull();
    await user.click(cardRow('Kylo'));
    await waitFor(() => expect(tab('Selected font').getAttribute('aria-selected')).toBe('true'));
    await seeText('8 poly');
    await seeText('3 mono');
  });

  it('shows the card\'s tracks with their sizes when no font is selected', async () => {
    const { user } = await setup({ linked: true, tracks: { [E]: [{ name: 'mars.wav', size: 3_000_000 }, { name: 'duel.wav', size: 5_000_000 }] } });
    await user.click(await screen.findByRole('tab', { name: 'Tracks' }));
    await seeText('mars.wav');
    await seeText('3 MB');
    await seeText('duel.wav');
    await seeText('5 MB');
  });

  it('says when the card has no tracks folder', async () => {
    const { user } = await setup({ linked: true });
    await user.click(await screen.findByRole('tab', { name: 'Tracks' }));
    await seeText('No tracks folder.');
  });
});

// ---- 14b. removing fonts from the card ----

describe('removing fonts from the card', () => {
  const dialog = () => screen.getByRole('dialog', { name: 'Remove fonts from the card' });
  const ticks = () => within(dialog()).getAllByRole('checkbox').map((c) => [c.getAttribute('aria-label'), (c as HTMLInputElement).checked]);

  it('counts the fonts, opens the list with none ticked, and reads the card again afterwards', async () => {
    const { f, user } = await setup({ linked: true, contents: { [E]: { fonts: ['Kylo', 'Graflex', 'common'], voice: GOOD_VOICE } } });
    await waitFor(() => expect(cardRow('Kylo')).toBeTruthy());
    expect(hasText(cardTable(), '2 fonts, 60 MB')).toBe(true);
    await user.click(button('Back up and remove…'));
    expect(ticks()).toEqual([['Kylo', false], ['Graflex', false]]);
    await user.click(within(dialog()).getByRole('checkbox', { name: 'Kylo' }));
    await user.click(button('Back up and remove 1 font', dialog()));
    await waitFor(() => expect(f.api.sd.removeFont.mock.calls).toEqual([[E, 'Kylo', VOL]]));
    await seeText('1 font removed from the card. Your font library has a copy.');
    await user.click(button('Done', dialog()));
    await waitFor(() => expect(within(cardTable()).queryByText('Kylo')).toBeNull());
    expect(cardRow('Graflex')).toBeTruthy();
  });

  it('starts from the font picked in the list', async () => {
    const { user } = await setup({ linked: true });
    await waitFor(() => expect(cardRow('Graflex')).toBeTruthy());
    await user.click(cardRow('Graflex'));
    await user.click(button('Take off the card…'));
    expect(ticks()).toEqual([['Kylo', false], ['Graflex', true]]);
  });

  it('is not offered with no font on the card, nor for the tracks', async () => {
    const { user } = await setup({ linked: true, contents: { [E]: { fonts: ['common'], voice: GOOD_VOICE } }, tracks: { [E]: [{ name: 'mars.wav', size: 3_000_000 }] } });
    await seeMatch(/1 tracks/);
    expect(screen.queryByRole('button', { name: 'Back up and remove…' })).toBeNull();
    await user.click(tab('Tracks'));
    expect(screen.queryByRole('button', { name: 'Take off the card…' })).toBeNull();
  });

  it('warns about the presets of the saber whose card this is, not the one being worked on', async () => {
    const other = saberRecord({ id: 'other0001', name: 'Vesper', cards: LINKED, presets: [preset('Kylo;common', 'Duel')] });
    const { user } = await setup({ others: [other], presets: ['Graflex;common'] });
    await waitFor(() => expect(cardRow('Kylo')).toBeTruthy());
    await user.click(button('Back up and remove…'));
    await user.click(within(dialog()).getByRole('button', { name: 'Tick all' }));
    expect(hasText(dialog(), 'Vesper’s presets use Kylo. Without that font on the card, its presets have no sound.')).toBe(true);
    expect(hasText(dialog(), 'Install › Fonts')).toBe(false);
  });

  it('on Install, says which fonts the trip would copy straight back', async () => {
    const { user } = await setup({ mode: 'install', linked: true, fonts: ['Graflex'] });
    await waitFor(() => expect(cardRow('Kylo')).toBeTruthy());
    await user.click(button('Back up and remove…'));
    await user.click(within(dialog()).getByRole('button', { name: 'Tick the 1 not in use' }));
    expect(ticks()).toEqual([['Kylo', true], ['Graflex', false]]);
    await user.click(within(dialog()).getByRole('checkbox', { name: 'Graflex' }));
    expect(hasText(dialog(), 'Graflex is on the list in Install › Fonts, so the Card step copies it back.')).toBe(true);
  });
});

// ---- 15. preset fonts ----

describe('the fonts the presets use', () => {
  const PRESETS = ['Graflex;common', 'TeensySF;Extra;common', 'Nowhere;common', 'graflex;common', 'common', 'Kylo;common'];

  it('is the first tab when the presets name fonts, listing each main folder once, never common', async () => {
    await setup({ linked: true, presets: PRESETS });
    await waitFor(() => expect(selectedTab()).toBe('Preset fonts'));
    expect(presetFolders()).toEqual(['Graflex', 'TeensySF', 'Nowhere', 'Kylo']);
    expect(elementsWithText(presetSection(), 'Extra').filter((el) => norm(el.textContent) === 'Extra')).toHaveLength(0);
  });

  it('opens on Add a font when no preset names a font', async () => {
    await setup({ linked: true, presets: ['common'] });
    await waitFor(() => expect(selectedTab()).toBe('Add a font'));
  });

  it('says where each font is with a card: on it, copyable from the library or a pack, or missing', async () => {
    const { go, user } = await setup({ linked: true, presets: PRESETS });
    await waitFor(() => expect(hasText(presetRow('Kylo'), 'On the card')).toBe(true));
    expect(hasText(presetRow('Graflex'), 'On the card')).toBe(true);
    expect(hasText(presetRow('Nowhere'), 'Missing')).toBe(true);
    await seeText('A font marked missing has to reach the card');
    await user.click(button('Add it to the Font library'));
    expect(go).toHaveBeenCalledWith('library');
  });

  it('copies a library font, and a pack font, to the card it read', async () => {
    const { f, user } = await setup({ linked: true, presets: ['Rey_Training;common', 'TeensySF;common'] });
    await user.click(await within(await presetRowSoon('Rey_Training')).findByRole('button', { name: 'Copy from library' }));
    await waitFor(() => expect(f.api.fontLibrary.copyToCard).toHaveBeenCalledWith('Rey_Training', E, false, VOL));
    await waitFor(() => expect(hasText(presetRow('Rey_Training'), 'On the card')).toBe(true));
    await user.click(within(presetRow('TeensySF')).getByRole('button', { name: 'Copy to card' }));
    await waitFor(() => expect(f.api.packs.copyFontToCard).toHaveBeenCalledWith('pack-teensy', E, { replace: false, volumeId: VOL }));
  });

  it('shows a library font\'s own name and maker, and a pack font\'s credit', async () => {
    await setup({ linked: true, contents: { [E]: { fonts: [], voice: GOOD_VOICE } }, presets: ['Graflex;common', 'TeensySF;common'] });
    await waitFor(() => expect(hasText(presetRow('Graflex'), 'Graflex Elite')).toBe(true));
    expect(hasText(presetRow('Graflex'), 'Kyberphonic')).toBe(true);
    expect(hasText(presetRow('TeensySF'), packCredit(TEENSY))).toBe(true);
  });

  it('copies all, one after another, reads the card again and says what was copied', async () => {
    const { f, user } = await setup({ linked: true, contents: { [E]: { fonts: [], voice: GOOD_VOICE } }, presets: ['Graflex;common', 'TeensySF;common', 'Nowhere;common'] });
    const reads = () => f.api.sd.listFonts.mock.calls.length;
    await waitFor(() => expect(reads()).toBeGreaterThan(0));
    const before = reads();
    await user.click(await within(presetSection()).findByRole('button', { name: 'Copy all 2' }));
    await seeText('Copied Graflex, TeensySF to the card.');
    expect(writes(f)).toEqual(['copyToCard Graflex', 'copyFontToCard pack-teensy']);
    expect(reads()).toBeGreaterThan(before);
    await waitFor(() => expect(hasText(presetRow('Graflex'), 'On the card')).toBe(true));
  });

  it('offers no Copy all for a single font to copy', async () => {
    await setup({ linked: true, contents: { [E]: { fonts: [], voice: GOOD_VOICE } }, presets: ['Graflex;common', 'Nowhere;common'] });
    await waitFor(() => expect(within(presetRow('Graflex')).getByRole('button', { name: 'Copy from library' })).toBeTruthy());
    expect(within(presetSection()).queryByRole('button', { name: /^Copy all/ })).toBeNull();
  });

  it('says which were copied and which not when some fail', async () => {
    const { f, user } = await setup({ linked: true, contents: { [E]: { fonts: [], voice: GOOD_VOICE } }, presets: ['Graflex;common', 'TeensySF;common'] });
    f.api.packs.copyFontToCard.mockRejectedValue(remoteError('packs:copyFontToCard', 'the card is full'));
    await user.click(await within(presetSection()).findByRole('button', { name: 'Copy all 2' }));
    await seeText('Copied Graflex. Not copied: TeensySF: the card is full');
    expect(noteWith('Copied Graflex. Not copied: TeensySF: the card is full')?.className).toMatch(/amber/);
  });

  it('says none was copied when all fail, without Electron\'s prefix', async () => {
    const { f, user } = await setup({ linked: true, contents: { [E]: { fonts: [], voice: GOOD_VOICE } }, presets: ['Graflex;common'] });
    f.api.fontLibrary.copyToCard.mockRejectedValue(remoteError('fontLibrary:copyToCard', 'the card is full'));
    await user.click(await within(presetSection()).findByRole('button', { name: 'Copy from library' }));
    await seeText('Not copied: Graflex: the card is full');
    noText('Error invoking remote method');
  });

  it('holds the copy buttons while copying', async () => {
    const { f, user } = await setup({ linked: true, contents: { [E]: { fonts: [], voice: GOOD_VOICE } }, presets: ['Graflex;common', 'TeensySF;common', 'Rey_Training;common'] });
    const held = deferred<FontEntry>();
    f.api.fontLibrary.copyToCard.mockImplementationOnce(() => held.promise);
    await user.click(await within(await presetRowSoon('Graflex')).findByRole('button', { name: 'Copy from library' }));
    await waitFor(() => expect(isDisabled(within(presetRow('TeensySF')).getByRole('button', { name: 'Copy to card' }))).toBe(true));
    expect(isDisabled(within(presetRow('Rey_Training')).getByRole('button', { name: 'Copy from library' }))).toBe(true);
    await act(async () => { held.resolve({ name: 'Graflex', path: `${E}Graflex`, report: report() }); });
    await waitFor(() => expect(isDisabled(within(presetRow('TeensySF')).getByRole('button', { name: 'Copy to card' }))).toBe(false));
  });

  it('says what it can without a card', async () => {
    await setup({ cards: [], presets: ['Graflex;common', 'TeensySF;common', 'Nowhere;common'] });
    await waitFor(() => expect(hasText(presetRow('Graflex'), 'In library')).toBe(true));
    expect(hasText(presetRow('TeensySF'), 'Ready to copy')).toBe(true);
    expect(hasText(presetRow('Nowhere'), 'Card not checked')).toBe(true);
    expect(within(presetSection()).queryByRole('button', { name: /^Copy/ })).toBeNull();
  });
});

// ---- 16. add a font ----

describe('adding a font from this computer', () => {
  const picked = (name: string, over: Partial<ReturnType<typeof report>> = {}): FontEntry => ({ name, path: `C:\\fonts\\${name}`, report: report({ files: 27, bytes: 41_000_000, ...over }) });
  async function openAdd(o: Opts = {}) {
    const r = await setup({ linked: true, ...o });
    await r.user.click(await screen.findByRole('tab', { name: 'Add a font' }));
    return r;
  }

  it('cannot choose a folder without a card', async () => {
    await openAdd({ cards: [] });
    expect(isDisabled(button('Choose folder'))).toBe(true);
  });

  it('does nothing when the owner cancels the folder dialog', async () => {
    const { f, user } = await openAdd();
    await waitFor(() => expect(isDisabled(button('Choose folder'))).toBe(false));
    await user.click(button('Choose folder'));
    expect(f.api.sd.pickFont).toHaveBeenCalledTimes(1);
    await pause();
    expect(screen.queryByRole('button', { name: 'Copy to card' })).toBeNull();
  });

  it('shows the picked font and its check, and copies it to the card', async () => {
    const { f, user } = await openAdd();
    f.api.sd.pickFont.mockResolvedValue(picked('Starkiller'));
    // The folder on the card, as main reports it after the copy: the same 27 files.
    f.api.sd.copyFont.mockImplementation(async () => { f.state.contents[E].fonts.push('Starkiller'); f.state.cards = f.state.cards!.map((c) => ({ ...c, writes: c.writes + 1 })); return { ...picked('Starkiller'), path: `${E}Starkiller` }; });
    await waitFor(() => expect(isDisabled(button('Choose folder'))).toBe(false));
    await user.click(button('Choose folder'));
    await seeText('Starkiller');
    await seeText('C:\\fonts\\Starkiller');
    await seeText('polyphonic');
    await seeText('27');
    await seeText('41 MB');
    await seeText('Looks good');
    expect(screen.queryByRole('button', { name: 'Replace on card' })).toBeNull();
    const reads = f.api.sd.listFonts.mock.calls.length;
    await user.click(button('Copy to card'));
    await seeText('Starkiller copied to the card (27 files).');
    expect(f.api.sd.copyFont).toHaveBeenCalledWith('C:\\fonts\\Starkiller', E, false, VOL);
    await waitFor(() => expect(f.api.sd.listFonts.mock.calls.length).toBeGreaterThan(reads));
    expect(screen.queryByRole('button', { name: 'Copy to card' })).toBeNull();
  });

  it('lists the picked font\'s issues', async () => {
    const { f, user } = await openAdd();
    f.api.sd.pickFont.mockResolvedValue(picked('Rough', { issues: [{ kind: 'rate', text: 'hum01.wav is 22 kHz', files: [] }, { kind: 'stereo', text: 'clsh01.wav is stereo', files: [] }] }));
    await waitFor(() => expect(isDisabled(button('Choose folder'))).toBe(false));
    await user.click(button('Choose folder'));
    await seeText('2 issues');
    await seeText('hum01.wav is 22 kHz');
    await seeText('clsh01.wav is stereo');
  });

  it('offers to replace a font of the same name, asking first', async () => {
    const { f, user } = await openAdd();
    f.api.sd.pickFont.mockResolvedValue(picked('KYLO'));
    await waitFor(() => expect(isDisabled(button('Choose folder'))).toBe(false));
    await user.click(button('Choose folder'));
    await user.click(await screen.findByRole('button', { name: 'Replace on card' }));
    await seeText('Really replace KYLO?');
    expect(f.api.sd.copyFont).not.toHaveBeenCalled();
    await user.click(screen.getAllByRole('button').find((b) => /Replace|Really/.test(norm(b.textContent)))!);
    await waitFor(() => expect(f.api.sd.copyFont).toHaveBeenCalledWith('C:\\fonts\\KYLO', E, true, VOL));
  });

  it('drops the pick on Cancel', async () => {
    const { f, user } = await openAdd();
    f.api.sd.pickFont.mockResolvedValue(picked('Starkiller'));
    await waitFor(() => expect(isDisabled(button('Choose folder'))).toBe(false));
    await user.click(button('Choose folder'));
    await screen.findByRole('button', { name: 'Copy to card' });
    await user.click(button('Cancel'));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Copy to card' })).toBeNull());
    expect(f.api.sd.copyFont).not.toHaveBeenCalled();
    noText('C:\\fonts\\Starkiller');
  });

  it('says why a copy failed, in amber when the font is already on the card', async () => {
    const { f, user } = await openAdd();
    f.api.sd.pickFont.mockResolvedValue(picked('Starkiller'));
    f.api.sd.copyFont.mockRejectedValue(remoteError('sd:copyFont', 'Starkiller is already on the card'));
    await waitFor(() => expect(isDisabled(button('Choose folder'))).toBe(false));
    await user.click(button('Choose folder'));
    await user.click(await screen.findByRole('button', { name: 'Copy to card' }));
    await seeText('Starkiller is already on the card');
    noText('Error invoking remote method');
    expect(noteWith('Starkiller is already on the card')?.className).toMatch(/amber/);
  });

  it('says why a copy failed, not in amber otherwise', async () => {
    const { f, user } = await openAdd();
    f.api.sd.pickFont.mockResolvedValue(picked('Starkiller'));
    f.api.sd.copyFont.mockRejectedValue(remoteError('sd:copyFont', 'the card was removed'));
    await waitFor(() => expect(isDisabled(button('Choose folder'))).toBe(false));
    await user.click(button('Choose folder'));
    await user.click(await screen.findByRole('button', { name: 'Copy to card' }));
    await seeText('the card was removed');
    noText('Error invoking remote method');
    expect(noteWith('the card was removed')?.className ?? '').not.toMatch(/amber/);
  });

  it('shows the copy\'s progress', async () => {
    const { f, user } = await openAdd();
    f.api.sd.pickFont.mockResolvedValue(picked('Starkiller'));
    const held = deferred<FontEntry>();
    f.api.sd.copyFont.mockImplementation(() => held.promise);
    await waitFor(() => expect(isDisabled(button('Choose folder'))).toBe(false));
    await user.click(button('Choose folder'));
    await user.click(await screen.findByRole('button', { name: 'Copy to card' }));
    act(() => f.copyProgress({ name: 'Starkiller', done: 3, total: 27 }));
    await seeText('Copying Starkiller: 3 of 27 files');
    await act(async () => { held.resolve(picked('Starkiller')); });
  });
});

// ---- 17. whose card ----

describe('whose card this is', () => {
  it('names the saber the card is linked to, and can unlink it', async () => {
    const { f, s, user } = await setup({ linked: true });
    await seeMatch(apos(`${NAME}’s card (its own card)`));
    await user.click(screen.getByRole('button', { name: apos(`Not ${NAME}’s card`) }));
    await waitFor(() => expect(f.api.library.unlinkCard).toHaveBeenCalledWith(s.id, VOL));
  });

  it('says how a card is known by its presets', async () => {
    const presets = [preset('Graflex;common', 'Preset 1')];
    await setup({ presets: ['Graflex;common'], cards: [card({ presets: presets.map((p) => ({ font: p.font, name: p.name })) })] });
    await seeMatch(apos(`${NAME}’s card (its presets match)`));
  });

  it('offers to make an unknown card the working saber\'s', async () => {
    const { f, s, rig, user } = await setup({ cards: [card({ volumeSerial: 'AAAA0001', label: 'SPARE' })] });
    await seeMatch(apos('Not known as any saber’s card yet'));
    await user.click(screen.getByRole('button', { name: apos(`This is ${NAME}’s card`) }));
    await waitFor(() => expect(f.api.library.linkCard).toHaveBeenCalledWith(s.id, { serial: 'AAAA0001', label: 'SPARE' }));
    await waitFor(() => expect(rig.refreshLibrary).toHaveBeenCalled());
  });

  it('says when it could not change whose card it is', async () => {
    const { f, user } = await setup({ cards: [card({ volumeSerial: 'AAAA0001', label: 'SPARE' })] });
    f.api.library.linkCard.mockRejectedValue(remoteError('library:linkCard', 'the saber list is locked'));
    await user.click(await screen.findByRole('button', { name: apos(`This is ${NAME}’s card`) }));
    await seeText('Could not change whose card this is: the saber list is locked');
  });
});

// ---- 18. the voice pack on the card ----

describe('the voice pack on the card', () => {
  const noPack = { [E]: { fonts: ['Kylo'], voice: NO_VOICE } };

  it('offers to put the bundled pack on a card with none, and remembers it on the saber', async () => {
    const { f, s, user } = await setup({ linked: true, contents: noPack });
    await seeText('This card has no voice pack, and the Fett263 controls need version 2.');
    await user.click(await screen.findByRole('button', { name: 'Put English A on the card' }));
    await waitFor(() => expect(f.api.sd.installVoicePack).toHaveBeenCalledWith(E, { pack: 'english-a' }, VOL));
    await seeText('The English A voice pack (version 2) is in the common folder.');
    expect(voiceOnCard(s.id)).toBe('english-a');
  });

  it('puts on the voice chosen in the list, and says where what it replaced is kept', async () => {
    const { f, user } = await setup({ linked: true, contents: noPack });
    f.api.sd.installVoicePack.mockResolvedValue({ status: GOOD_VOICE, backup: 'C:\\backups\\voice-1' as unknown as null, replaced: 12 });
    await user.click(await screen.findByRole('combobox', { name: 'Voice' }));
    await user.click(screen.getByRole('option', { name: 'English B' }));
    await user.click(await screen.findByRole('button', { name: 'Put English B on the card' }));
    await seeText('The English B voice pack (version 2) is in the common folder. What it replaced is kept on this computer, in C:\\backups\\voice-1.');
    expect(f.api.sd.installVoicePack).toHaveBeenCalledWith(E, { pack: 'english-b' }, VOL);
  });

  it('does not remember a pack on a card known as no saber\'s', async () => {
    const { f, s, user } = await setup({ contents: noPack, cards: [card({ volumeSerial: 'AAAA0001' })] });
    await user.click(await screen.findByRole('button', { name: 'Put English A on the card' }));
    await waitFor(() => expect(f.api.sd.installVoicePack).toHaveBeenCalled());
    await pause();
    expect(voiceOnCard(s.id)).toBeNull();
  });

  it('offers a pack for a card whose pack is too old or has no menu sounds', async () => {
    await setup({ linked: true, contents: { [E]: { fonts: ['Kylo'], voice: { ini: true, version: 1, menuSounds: true, mixed: [] } } } });
    await screen.findByRole('button', { name: 'Put English A on the card' });
    cleanup();
    await setup({ linked: true, contents: { [E]: { fonts: ['Kylo'], voice: { ini: true, version: 2, menuSounds: false, mixed: [] } } } });
    await screen.findByRole('button', { name: 'Put English A on the card' });
  });

  it('offers a pack for a card with an old pack mixed in', async () => {
    await setup({ linked: true, contents: { [E]: { fonts: ['Kylo'], voice: { ini: true, version: 2, menuSounds: true, mixed: ['mnum'] } } } });
    await screen.findByRole('button', { name: 'Put English A on the card' });
    expect(noteWith('Put English A on the card') ?? screen.getByRole('button', { name: 'Put English A on the card' }).closest('.note')).not.toBeNull();
  });

  it('copies a downloaded zip of version 2', async () => {
    const zip: VoicePackInfo = { file: 'C:\\Downloads\\Brit.zip', name: 'Brit', version: 2, files: 120, bytes: 8_000_000, credit: null };
    const { f, user } = await setup({ linked: true, contents: noPack });
    f.api.sd.pickVoicePack.mockResolvedValue(zip);
    await user.click(await screen.findByRole('button', { name: 'Use a zip you downloaded…' }));
    await seeText('Brit: version 2, 120 files, 8 MB.');
    await user.click(button('Copy this pack to the card'));
    await waitFor(() => expect(f.api.sd.installVoicePack).toHaveBeenCalledWith(E, { file: 'C:\\Downloads\\Brit.zip' }, VOL));
  });

  it('refuses a zip that is too old', async () => {
    const zip: VoicePackInfo = { file: 'C:\\Downloads\\Old.zip', name: 'Old', version: 1, files: 60, bytes: 4_000_000, credit: null };
    const { f, user } = await setup({ linked: true, contents: noPack });
    f.api.sd.pickVoicePack.mockResolvedValue(zip);
    await user.click(await screen.findByRole('button', { name: 'Use a zip you downloaded…' }));
    await seeText('That is too old to stop the error: choose a version 2 pack.');
    const copy = screen.queryByRole('button', { name: 'Copy this pack to the card' });
    if (copy && !isDisabled(copy)) await user.click(copy);
    await pause();
    expect(f.api.sd.installVoicePack).not.toHaveBeenCalled();
  });

  it('keeps the note closed for a working pack until Change the voice, and Close closes it', async () => {
    const { user } = await setup({ linked: true });
    await seeMatch(/voice pack version 2/);
    expect(screen.queryByRole('button', { name: /^Put .* on the card$/ })).toBeNull();
    await user.click(button('Change the voice'));
    await screen.findByRole('button', { name: 'Put English A on the card' });
    await user.click(button('Close'));
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Put .* on the card$/ })).toBeNull());
  });

  it('says why putting the pack on failed, without Electron\'s prefix', async () => {
    const { f, user } = await setup({ linked: true, contents: noPack });
    f.api.sd.installVoicePack.mockRejectedValue(remoteError('sd:installVoicePack', 'the download failed'));
    await user.click(await screen.findByRole('button', { name: 'Put English A on the card' }));
    await seeText('the download failed');
    noText('Error invoking remote method');
    expect(noteWith('the download failed')?.className ?? '').not.toMatch(/amber/);
  });

  it("on Install, leaves the note closed when the trip puts the pack right", async () => {
    await setup({ mode: 'install', linked: true, contents: noPack, fonts: ['Kylo'] });
    await seeText('Before Nihilus is flashed, its card needs:');
    expect(screen.queryByRole('button', { name: 'Put English A on the card' })).toBeNull();
  });

  it('has no voice pack note for a prop other than Fett263', async () => {
    await setup({ linked: true, contents: noPack, model: { prop: 'sa22c' } });
    await seeMatch(/voice pack not found/);
    await pause();
    noText('This card has no voice pack, and the Fett263 controls need version 2.');
  });
});

// ---- 19. Install's trip ----

describe("Install › Card's trip", () => {
  it('lists the fonts the card needs and prepares the card in the reader', async () => {
    const { f, user } = await setup({ mode: 'install', linked: true, contents: { [E]: { fonts: ['Kylo'], voice: GOOD_VOICE } }, fonts: ['Kylo', 'Graflex', 'Rey_Training'], model: { prop: 'sa22c' } });
    await seeText('Before Nihilus is flashed, its card needs:');
    await seeText('· Copy Graflex, Rey_Training (65 MB)');
    const reads = f.api.sd.listFonts.mock.calls.length;
    await user.click(button('Prepare the card'));
    await waitFor(() => expect(f.api.fontLibrary.copyToCard).toHaveBeenCalledWith('Graflex', E, false, VOL));
    expect(f.api.fontLibrary.copyToCard).toHaveBeenCalledWith('Rey_Training', E, false, VOL);
    await waitFor(() => expect(f.api.sd.listFonts.mock.calls.length).toBeGreaterThan(reads));
  });

  it('asks for the card in a reader when it is known only from the saber', async () => {
    await setup({ mode: 'install', cards: [], fonts: ['Graflex'], record: { fonts: ['Kylo'] }, model: { prop: 'sa22c' } });
    await seeText('Before Nihilus is flashed, its card needs:');
    await seeText('Take the card out of Nihilus and put it in a card reader on this computer:');
    expect(screen.queryByRole('button', { name: 'Prepare the card' })).toBeNull();
  });

  it('says the card is ready, and goes on to Build & Flash', async () => {
    const { go, user } = await setup({ mode: 'install', linked: true, contents: { [E]: { fonts: ['Kylo', 'Graflex'], voice: GOOD_VOICE } }, fonts: ['Kylo', 'Graflex'] });
    await seeMatch(apos(`${NAME}’s card is ready for the flash: it has the chosen fonts and a working voice pack.`));
    await seeText('The card is ready. Build the firmware and put it on the board.');
    await user.click(button('Build & Flash', screen.getByRole('group', { name: 'Next step' })));
    expect(go).toHaveBeenCalledWith('build');
  });

  it('has the way on to the next step in Install only', async () => {
    await setup({ mode: 'live', linked: true, contents: { [E]: { fonts: ['Kylo'], voice: GOOD_VOICE } }, fonts: ['Kylo'] });
    expect(screen.queryByRole('group', { name: 'Next step' })).toBeNull();
  });

  it('says nothing of a voice pack when the prop is not Fett263', async () => {
    await setup({ mode: 'install', linked: true, contents: { [E]: { fonts: ['Kylo'], voice: NO_VOICE } }, fonts: ['Kylo'], model: { prop: 'sa22c' } });
    await seeMatch(apos(`${NAME}’s card is ready for the flash: it has the chosen fonts`));
    const [ready] = elementsWithText(document.body, 'is ready for the flash');
    expect(norm(ready.textContent)).not.toMatch(/voice/);
  });

  it('says a chosen font cannot be copied, and links to Fonts', async () => {
    const { go, user } = await setup({ mode: 'install', linked: true, contents: { [E]: { fonts: [], voice: GOOD_VOICE } }, fonts: ['Nowhere'] });
    await seeText('Nowhere is not in your font library, so it cannot be copied.');
    await user.click(button('Fonts'));
    expect(go).toHaveBeenCalledWith('fonts');
  });

  it('says the card has never been read', async () => {
    // Nothing to copy is known and no card was read: neither ready nor anything to do.
    await setup({ mode: 'install', cards: [], fonts: [], model: { prop: 'sa22c' } });
    await seeMatch(apos(`${NAME}’s card has not been read yet. Put it in a card reader: it is found by itself.`));
  });

  it('is not on Live › Card', async () => {
    await setup({ mode: 'live', linked: true, contents: { [E]: { fonts: ['Kylo'], voice: GOOD_VOICE } }, fonts: ['Kylo', 'Graflex'] });
    await waitFor(() => expect(norm(heading().textContent)).toBe('ProffieOS card at E:\\ (NIHILUS)'));
    await pause();
    noText('Before Nihilus is flashed');
    noText('is ready for the flash');
    expect(screen.queryByRole('button', { name: 'Prepare the card' })).toBeNull();
  });
});

describe("Install › Card's display pictures", () => {
  const SCREEN: Partial<SaberConfigModel> = { prop: 'sa22c', display: { type: 'oled-128x32', shows: { on: 'hwv_hum', boot: 'hwv_levels' } } };
  const pictures = () => screen.getByRole('region', { name: 'Pictures for the display' });
  const yes = () => screen.queryByRole('button', { name: apos(`Yes, it’s ${NAME}’s card`) });
  beforeEach(() => { HTMLCanvasElement.prototype.getContext = (() => null) as never; });

  it('are on show, and go on the card by themselves, leaving the fonts to do', async () => {
    const { f, user } = await setup({ mode: 'install', linked: true, contents: { [E]: { fonts: ['Kylo'], voice: GOOD_VOICE } }, fonts: ['Kylo', 'Graflex'], model: SCREEN });
    await seeText('Before Nihilus is flashed, its card needs:');
    await seeMatch(/· Copy the display’s pictures \(2 pictures, \d+ KB\)\./);
    await user.click(tab('Display'));
    expect(within(pictures()).getAllByText('To copy')).toHaveLength(2);
    expect(hasText(pictures(), 'These pictures are not on the card yet.')).toBe(true);
    await user.click(button('Copy to the card', pictures()));
    await seeMatch(/Hiltwright copied the display’s pictures into the card’s common folder\. The card still needs the rest of what is listed here\./);
    expect(f.writes).toEqual(['writeDisplay E:\\ boot on']);
    expect(f.api.fontLibrary.copyToCard).not.toHaveBeenCalled();
    await waitFor(() => expect(within(pictures()).getAllByText('On the card')).toHaveLength(2));
    expect(within(pictures()).queryByRole('button', { name: 'Copy to the card' })).toBeNull();
    // The fonts are still there to do.
    await seeText('· Copy Graflex (40 MB)');
  });

  it('come first when they are all the card needs, with no word of a flash before them', async () => {
    const { user, go } = await setup({ mode: 'install', linked: true, contents: { [E]: { fonts: ['Kylo'], voice: GOOD_VOICE } }, fonts: ['Kylo'], presets: ['Kylo;common'], model: SCREEN });
    await seeMatch(apos(`${NAME}’s card needs:`));
    noText('Before Nihilus is flashed');
    expect(selectedTab()).toBe('Display');
    await user.click(button('Change what shows', pictures()));
    expect(go).toHaveBeenCalledWith('display');
    await user.click(button('Prepare the card'));
    await seeMatch(/The card is ready: Hiltwright copied the display’s pictures into the card’s common folder\. Put the card back in the saber\. New pictures need no flash/);
    expect(selectedTab()).toBe('Display');
  });

  it('wait for the owner to say whose card is in the reader', async () => {
    const { f, s, user } = await setup({ mode: 'install', cards: [card({ volumeSerial: 'AAAA0001', label: 'SPARE' })], contents: { [E]: { fonts: ['Kylo'], voice: GOOD_VOICE } }, fonts: [], model: SCREEN });
    await seeMatch(apos(`There is a card at E:\\, but Hiltwright can’t tell whether it is ${NAME}’s. Nothing is copied to it until you say so.`));
    noText('Take the card out of Nihilus');
    expect(screen.queryByRole('button', { name: 'Prepare the card' })).toBeNull();
    await user.click(tab('Display'));
    expect(norm(pictures().textContent)).toMatch(apos(`These pictures are not on the card yet. Say at the top that the card is ${NAME}’s first.`));
    expect(within(pictures()).queryByRole('button', { name: 'Copy to the card' })).toBeNull();
    // Main remembers the card, so the saber list read after it has the card in it.
    f.api.library.linkCard.mockImplementation(async () => { s.cards = [{ serial: 'AAAA0001', label: 'SPARE', at: '2027-01-01T10:00:00.000Z' }]; return s; });
    await user.click(yes()!);
    await waitFor(() => expect(f.api.library.linkCard).toHaveBeenCalledWith(s.id, { serial: 'AAAA0001', label: 'SPARE' }));
    expect(f.writes).toEqual([]);
  });

  it('never go on another saber’s card', async () => {
    const other = saberRecord({ id: 'other', name: 'Revan', cards: LINKED });
    const { f } = await setup({ mode: 'install', others: [other], contents: { [E]: { fonts: ['Kylo'], voice: GOOD_VOICE } }, fonts: [], model: SCREEN });
    await seeMatch(apos(`The card at E:\\ is Revan’s. Put ${NAME}’s own card in the reader.`));
    expect(yes()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Prepare the card' })).toBeNull();
    expect(f.writes).toEqual([]);
  });

  it('ask for the card when none is in, and for a planned saber say when its card can be got ready', async () => {
    await setup({ mode: 'install', cards: [], fonts: [], model: SCREEN });
    await seeText('Take the card out of Nihilus and put it in a card reader on this computer:');
    expect(norm(pictures().textContent)).toMatch(apos(`Put ${NAME}’s card in a card reader to copy them.`));
    cleanup();
    await setup({ mode: 'install', fonts: [], record: { planned: true }, model: SCREEN });
    await seeText('Nihilus is only planned so far. Once the real saber has been plugged in');
    expect(yes()).toBeNull();
  });

  describe('for single presets', () => {
    const on = (name: string, picture?: string) => ({ name, font: `common/hw-${name.toLowerCase()};${name};common`, track: '', ...(picture ? { picture } : {}) });
    /** The same presets on the saber, as after the flash that gave them their folders. */
    const flashed = (...names: string[]) => ({ presets: names.map((n) => preset(on(n).font, n)) });
    const rows = () => [...pictures().querySelectorAll('.moment')].map((r) => norm(r.textContent));
    const both = { [E]: { fonts: ['Kylo', 'Graflex'], voice: GOOD_VOICE } };

    it('have a row each, and a font that keeps its own is not waited for', async () => {
      const { f, user } = await setup({ mode: 'install', linked: true, contents: both, fonts: ['Kylo', 'Graflex'], display: { mark: null, ours: false, fonts: [{ font: 'Graflex', moments: ['font'] }] }, record: flashed('Kylo', 'Graflex'),
        model: { prop: 'sa22c', display: { type: 'oled-128x32', shows: { font: 'hwv_nameshuffle', bladein: 'hwv_nameshuffle' } }, presets: [on('Kylo', 'hwv_namejump'), on('Graflex')] } });
      await user.click(tab('Display'));
      await waitFor(() => expect(rows()).toEqual(['KyloOut of lightspeedTo copy', 'GraflexShuffled nameGraflex shows its ownFont’s own', 'KyloShuffled name, Blade put inTo copy', 'GraflexShuffled name, Blade put inTo copy']));
      await user.click(button('Copy to the card', pictures()));
      await waitFor(() => expect(within(pictures()).getAllByText('On the card')).toHaveLength(3));
      expect(f.writes).toEqual(['writeDisplay E:\\ hw-kylo:bladein,font hw-graflex:bladein,font']);
      expect(within(pictures()).getAllByText('Font’s own')).toHaveLength(1);
    });

    it('say that they show only after the flash, while the presets on the saber do not name their folders', async () => {
      const staged = { name: 'picture folders for the display', at: '2027-01-01T19:14:32.942Z', base: [] };
      const { f, user, go } = await setup({ mode: 'install', linked: true, contents: both, fonts: ['Kylo', 'Graflex'], presets: ['Kylo;common', 'Graflex;common'],
        model: { prop: 'sa22c', display: { type: 'oled-128x32', shows: { on: 'hwv_hum', font: 'hwv_namedecoded' } }, presets: [on('Kylo'), on('Graflex')], presetsFrom: staged } });
      await user.click(tab('Display'));
      const told = `${NAME} shows the ones for Preset change only after the next flash`;
      await waitFor(() => expect(hasText(pictures(), told)).toBe(true));
      await user.click(button('Copy to the card', pictures()));
      await seeMatch(apos(`then flash it on Build & Flash. ${NAME} shows the pictures for Preset change only after that flash.`));
      noText('New pictures need no flash');
      noText('still needs the rest');
      await waitFor(() => expect(rows()).toEqual(['KyloDecoded nameAfter the flash', 'GraflexDecoded nameAfter the flash', 'Blade onHumOn the card']));
      expect(hasText(pictures(), told)).toBe(true);
      expect(f.writes).toEqual(['writeDisplay E:\\ on hw-kylo:font hw-graflex:font']);
      await user.click(button('Build & Flash', pictures()));
      expect(go).toHaveBeenCalledWith('build');
    });

    it('need their folders made even with no picture picked', async () => {
      const { f, user } = await setup({ mode: 'install', linked: true, contents: both, fonts: ['Kylo'], record: flashed('Kylo'), model: { prop: 'sa22c', display: { type: 'oled-128x32', shows: {} }, presets: [on('Kylo')] } });
      await user.click(tab('Display'));
      await waitFor(() => expect(hasText(pictures(), 'The presets look for pictures of their own in folders this card does not have yet.')).toBe(true));
      await user.click(button('Make the folders', pictures()));
      await waitFor(() => expect(f.writes).toEqual(['writeDisplay E:\\ hw-kylo:']));
      await waitFor(() => expect(within(pictures()).queryByRole('button', { name: 'Make the folders' })).toBeNull());
    });
  });

  it('have no tab without a display, or on Live › Card', async () => {
    await setup({ mode: 'install', linked: true, fonts: ['Kylo'], model: { prop: 'sa22c' } });
    await seeMatch(apos(`${NAME}’s card is ready for the flash`));
    expect(screen.queryByRole('tab', { name: 'Display' })).toBeNull();
    cleanup();
    await setup({ mode: 'live', linked: true, fonts: ['Kylo'], model: SCREEN });
    await waitFor(() => expect(norm(heading().textContent)).toBe('ProffieOS card at E:\\ (NIHILUS)'));
    expect(screen.queryByRole('tab', { name: 'Display' })).toBeNull();
  });
});

// ---- 20. borrowing the card over USB ----

describe('borrowing the card over USB', () => {
  const borrow = () => screen.getByRole('button', { name: /Borrow the saber’s card|Asking the saber…|Waiting for the drive…/ });
  /** A saber that lends its card: `sd` says off until `sd 1`, after which its drive F: appears with its USB serial. */
  function lender(f: () => FontApi, s: SaberRecord, o: { hold?: Promise<void>; holdLook?: Promise<void> } = {}) {
    let on = false;
    return async (command: string) => {
      if (command === 'sd') return { lines: [`SD Access ${on ? 'ON' : 'OFF'}`] };
      if (command === 'sd 1') {
        if (o.hold) await o.hold;
        on = true;
        const api = f();
        api.state.contents['F:\\'] = { fonts: ['Lent_Font'], voice: GOOD_VOICE };
        const real = api.api.sd.look.getMockImplementation()!;
        api.state.cards = [...(api.state.cards ?? []), card({ root: 'F:\\', label: 'SABER', saberSerial: s.identity.usbSerial, volumeSerial: 'FFFF0006' })];
        if (o.holdLook) { const h = o.holdLook; api.api.sd.look.mockImplementation(async () => { await h; return real(); }); }
        return { lines: ['SD Access ON'] };
      }
      if (command === 'sd 0') { on = false; return { lines: ['SD Access OFF'] }; }
      return { lines: [] };
    };
  }

  it('is off until the saber is plugged in', async () => {
    await setup({});
    await waitFor(() => expect(isDisabled(borrow())).toBe(true));
    expect(borrow().getAttribute('title')).toBe('Plug the saber in first');
  });

  it('is off on Install while another saber than the plugged-in one is picked', async () => {
    const other = saberRecord({ name: 'Bastila', model: model() });
    const { rig } = await setup({ mode: 'install', plugged: true, others: [other] });
    await waitFor(() => expect(isDisabled(borrow())).toBe(false));
    act(() => rig.current.ws!.choose(other.id));
    await waitFor(() => expect(isDisabled(borrow())).toBe(true));
    expect(borrow().getAttribute('title')).toBe('Plug the saber in first');
  });

  it('says when the firmware cannot lend its card, and stays off', async () => {
    const { user } = await setup({ plugged: true, answers: { sd: ['Whut? :sd'], 'sd 1': ['Whut? :sd 1'] } });
    await user.click(borrow());
    await seeText('This firmware cannot lend its card over USB.');
    expect(isDisabled(borrow())).toBe(true);
  });

  it('says what the saber answered when it did not turn card access on', async () => {
    const { user } = await setup({ plugged: true, answers: { sd: ['SD Access OFF'], 'sd 1': ['Busy playing'] } });
    await user.click(borrow());
    await seeText('The saber answered "Busy playing" instead of turning card access on.');
  });

  it('borrows the card: asks, waits for the drive, then reads the card and says it was handed over', async () => {
    let f!: FontApi;
    const hold = deferred<void>();
    const holdLook = deferred<void>();
    const s = saberRecord({ name: NAME, model: model() });
    const r = await setup({ record: { id: s.id, identity: s.identity }, plugged: true, cards: [] });
    f = r.f;
    const lend = lender(() => f, s, { hold: hold.promise, holdLook: holdLook.promise });
    r.rig.send.mockImplementation((c: string) => lend(c));
    await r.user.click(borrow());
    await waitFor(() => expect(norm(borrow().textContent)).toBe('Asking the saber…'));
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    await act(async () => { hold.resolve(); });
    await waitFor(() => expect(norm(borrow().textContent)).toBe('Waiting for the drive…'));
    await waitFor(() => expect(r.rig.cardShared).toHaveBeenCalledWith(null));
    await act(async () => { holdLook.resolve(); });
    await waitFor(() => expect(r.rig.cardShared).toHaveBeenCalledWith('F:\\'));
    await waitFor(() => expect(f.api.sd.listFonts).toHaveBeenCalledWith('F:\\'));
    await waitFor(() => expect(within(cardTable()).queryAllByText('Lent_Font').length).toBeGreaterThan(0));
    await seeMatch(/handed/i);
  });

  it('gives the card back on Cancel while waiting', async () => {
    let f!: FontApi;
    const holdLook = deferred<void>();
    const s = saberRecord({ name: NAME, model: model() });
    const r = await setup({ record: { id: s.id, identity: s.identity }, plugged: true, cards: [] });
    f = r.f;
    const lend = lender(() => f, s, { holdLook: holdLook.promise });
    r.rig.send.mockImplementation((c: string) => lend(c));
    await r.user.click(borrow());
    await waitFor(() => expect(norm(borrow().textContent)).toBe('Waiting for the drive…'));
    await r.user.click(screen.getByRole('button', { name: 'Cancel' }));
    await act(async () => { holdLook.resolve(); });
    await waitFor(() => expect(sent(r.rig.send)).toContain('sd 0'));
  });

  it('gives a shared card back: Windows lets go of the drive, then the saber takes it', async () => {
    const s = saberRecord({ name: NAME, model: model() });
    const r = await setup({ record: { id: s.id, identity: s.identity }, plugged: true, card: { shared: true, root: E }, cards: [card({ saberSerial: s.identity.usbSerial })], answers: { 'sd 0': ['SD Access OFF'], sd: ['SD Access ON'] } });
    await r.user.click(await screen.findByRole('button', { name: 'Give the card back' }));
    await waitFor(() => expect(r.f.api.sd.eject).toHaveBeenCalledWith(E));
    await waitFor(() => expect(sent(r.rig.send)).toContain('sd 0'));
    await waitFor(() => expect(r.rig.cardGivenBack).toHaveBeenCalled());
    expect(r.f.api.sd.eject.mock.invocationCallOrder[0]).toBeLessThan(r.rig.send.mock.invocationCallOrder[sent(r.rig.send).indexOf('sd 0')]);
  });

  it('holds Give the card back during a copy', async () => {
    const s = saberRecord({ name: NAME, model: model() });
    const r = await setup({ record: { id: s.id, identity: s.identity }, plugged: true, card: { shared: true, root: E }, cards: [card({ saberSerial: s.identity.usbSerial })], contents: { [E]: { fonts: [], voice: GOOD_VOICE } }, presets: ['Graflex;common'] });
    const held = deferred<FontEntry>();
    r.f.api.fontLibrary.copyToCard.mockImplementation(() => held.promise);
    await r.user.click(await within(presetSection()).findByRole('button', { name: 'Copy from library' }));
    await waitFor(() => expect(isDisabled(screen.getByRole('button', { name: 'Give the card back' }))).toBe(true));
    await act(async () => { held.resolve({ name: 'Graflex', path: `${E}Graflex`, report: report() }); });
    await waitFor(() => expect(isDisabled(screen.getByRole('button', { name: 'Give the card back' }))).toBe(false));
  });

  it('says the connection went while the card was borrowed', async () => {
    await setup({ mode: 'install', cardLostWhileShared: true, card: { shared: true, root: E } });
    await seeMatch(apos("The connection went while this computer was borrowing the saber's card."));
  });
});
