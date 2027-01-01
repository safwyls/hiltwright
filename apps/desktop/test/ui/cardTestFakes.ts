// Fakes shared by the card check and card trip tests (cardCheck, cardTrip, cardCheckTrip): a window.hiltwright with
// only the members those hooks use, a Board as a plain object, and small makers for cards, sabers, fonts and packs.
// Every saber gets a fresh id and every connection a fresh info object, so the hooks' module-level caches (the last
// check per saber, the saber's answers per connection, presets cleared this session) never carry between tests.

import { vi } from 'vitest';
import { contentHash, displayMark, type DisplayCard, type FontReport, type PresetRecord, type SaberConfigModel, type Visualizer, type VoicePackStatus } from '@hiltwright/core';
import type { CardInfo, DisplayOnCard, DriveLook, FontEntry, LibraryFont, MountedDrive, PackInfo, SaberRecord, VoicePackChoice } from '../../src/shared/api';
import type { Board, BoardInfo } from '../../src/renderer/src/board';
import { forgetCardRead } from '../../src/renderer/src/cardCache';
import { fontLibraryList, packList, visualizerList, voicePackList } from '../../src/renderer/src/sharedLists';

let seq = 0;
export const uid = (prefix: string) => `${prefix}-${++seq}-${Math.random().toString(36).slice(2, 8)}`;

export const GOOD_VOICE: VoicePackStatus = { ini: true, version: 2, menuSounds: true, mixed: [] };
export const NO_VOICE: VoicePackStatus = { ini: false, version: null, menuSounds: false, mixed: [] };

/** Electron wraps an error thrown in main like this before the page sees it. */
export const remoteError = (channel: string, reason: string) => new Error(`Error invoking remote method '${channel}': Error: ${reason}`);

export function preset(font: string, name = font): PresetRecord {
  return { font, track: '', styles: [], name, variation: 0 };
}

export function saberRecord(over: Partial<SaberRecord> = {}): SaberRecord {
  const id = over.id ?? uid('saber');
  return {
    id, name: 'Nihilus',
    identity: { usbSerial: `USB-${id}`, configName: null, version: null, prop: null, buttons: null, installed: null, pixelBlades: [], bladeConfig: null },
    firstSeen: '2026-11-01T10:00:00.000Z', lastSeen: '2026-11-01T10:00:00.000Z',
    presets: [], fonts: [], tracks: [],
    ...over,
  };
}

export function boardInfo(over: Partial<BoardInfo> = {}): BoardInfo {
  return { version: null, battery: null, volume: null, currentPreset: null, presets: [], fonts: [], tracks: [], pixelBlades: [], bladeConfig: null, rejected: [], timings: {}, sdMissing: false, ...over };
}

export function card(over: Partial<CardInfo> = {}): CardInfo {
  return {
    root: 'E:\\', label: 'NIHILUS', freeBytes: 20_000_000_000, totalBytes: 32_000_000_000, proffie: true, hasPresetsIni: true,
    saberSerial: null, fileSystem: 'FAT32', empty: false, volumeSerial: '5A1C3F0E', volumeId: '5A1C3F0E', presets: null, writes: 0,
    ...over,
  };
}

export function libFont(folder: string, bytes: number): LibraryFont {
  return { folder, bytes, meta: { name: folder, maker: '', notes: '', added: '2026-11-01' }, report: {} as FontReport, support: {} as LibraryFont['support'] };
}

export function fontPack(id: string, name: string, o: { copy?: boolean; kind?: 'font' | 'hilt' } = {}): PackInfo {
  return { id, kind: o.kind ?? 'font', name, creator: 'Someone', licence: 'CC-BY', allow: { copyToCard: o.copy ?? true, demoPlayback: true }, file: `${id}.hwpack`, sounds: 10, packed: '2026-11-01' };
}

export function voiceChoice(id: string, name: string, have: VoicePackChoice['have']): VoicePackChoice {
  return { id, name, have, group: 'Proffie voices', author: 'NoSloppy', year: 2024, about: '', version: 2, files: 50, bytes: 1_000_000, asset: `${id}.zip`, assetBytes: 900_000, sha256: '', picture: null };
}

export function model(over: Partial<SaberConfigModel> = {}): SaberConfigModel {
  return { name: 'hiltwright_test', board: 'V2', buttons: 2, prop: 'fett263', blades: [], presets: [], fonts: [], ...over } as SaberConfigModel;
}

// ---- window.hiltwright ----

export interface ApiState {
  /** What sd.look finds; null: Windows did not answer. */
  cards: CardInfo[] | null;
  /** Each card's fonts and voice pack, by root. */
  contents: Record<string, { fonts: string[]; voice: VoicePackStatus }>;
  /** sd.listFonts throws this, when set. */
  readError: Error | null;
  mounted: MountedDrive[];
  configFiles: Record<string, { name: string; text: string }[]>;
  library: LibraryFont[];
  packs: PackInfo[];
  voicePacks: VoicePackChoice[];
  /** What sd.displayOnCard answers, and the owner's own visualizers. */
  display: DisplayOnCard;
  visualizers: Visualizer[];
}

export type FakeApi = ReturnType<typeof fakeApi>;

export function fakeApi(start: Partial<ApiState> = {}) {
  const state: ApiState = { cards: [], contents: {}, readError: null, mounted: [{ root: 'C:\\', volumeId: 'SYSTEM01' }], configFiles: {}, library: [], packs: [], voicePacks: [], display: { mark: null, ours: false, fonts: [] }, visualizers: [], ...start };
  /** Every write to a card, in order. */
  const writes: string[] = [];
  /** A copy onto a card: the font is on it afterwards, and the card has been written to (so a read of it is stale). */
  const putFont = (root: string, name: string) => {
    const c = state.contents[root] ?? (state.contents[root] = { fonts: [], voice: NO_VOICE });
    if (!c.fonts.some((f) => f.toLowerCase() === name.toLowerCase())) c.fonts.push(name);
    state.cards = state.cards?.map((x) => (x.root === root ? { ...x, writes: x.writes + 1 } : x)) ?? null;
  };
  const entry = (root: string, name: string): FontEntry => ({ name, path: `${root}${name}`, report: {} as FontReport });
  const api = {
    sd: {
      look: vi.fn(async (): Promise<DriveLook> => (state.cards ? { answered: true, cards: state.cards, ms: 5 } : { answered: false, detail: 'no answer', ms: 5 })),
      mounted: vi.fn(async () => state.mounted),
      listFonts: vi.fn(async (root: string) => {
        if (state.readError) throw state.readError;
        return (state.contents[root]?.fonts ?? []).map((n) => entry(root, n));
      }),
      listTracks: vi.fn(async () => [] as { name: string; size: number }[]),
      voicePack: vi.fn(async (root: string) => state.contents[root]?.voice ?? NO_VOICE),
      configFiles: vi.fn(async (root: string) => state.configFiles[root] ?? []),
      clearPresets: vi.fn(async (root: string) => { writes.push(`clearPresets ${root}`); return [`${root}presets.ini`]; }),
      installVoicePack: vi.fn(async (root: string, source: { pack: string } | { file: string }) => {
        writes.push(`installVoicePack ${'pack' in source ? source.pack : source.file}`);
        const c = state.contents[root] ?? (state.contents[root] = { fonts: [], voice: NO_VOICE });
        c.voice = GOOD_VOICE;
        return { status: GOOD_VOICE, backup: null, replaced: 0 };
      }),
      displayOnCard: vi.fn(async () => state.display),
      writeDisplay: vi.fn(async (root: string, c: DisplayCard | null) => {
        writes.push(`writeDisplay ${root} ${c ? [...c.shows.map((s) => s.moment), ...(c.presets ?? []).map((p) => `${p.folder}:${p.shows.map((s) => s.moment).join(',')}`)].join(' ') : 'none'}`);
        const mark = displayMark(c, contentHash);
        state.display = { ...state.display, mark, ours: !!c };
        return { mark, backup: null, files: c?.shows.length ?? 0 };
      }),
      onCopyProgress: vi.fn(() => () => {}),
      voicePacks: vi.fn(async () => ({ packs: state.voicePacks, support: null, source: null, credit: null })),
    },
    fontLibrary: {
      list: vi.fn(async () => state.library),
      copyToCard: vi.fn(async (folder: string, root: string) => { writes.push(`copyToCard ${folder}`); putFont(root, folder); return entry(root, folder); }),
    },
    packs: {
      list: vi.fn(async () => state.packs),
      copyFontToCard: vi.fn(async (packId: string, root: string) => {
        writes.push(`copyFontToCard ${packId}`);
        const name = state.packs.find((p) => p.id === packId)?.name ?? packId;
        putFont(root, name);
        return entry(root, name);
      }),
    },
    visualizers: { list: vi.fn(async () => state.visualizers) },
    library: {
      linkCard: vi.fn(async (id: string, _card: { serial: string; label: string | null }) => saberRecord({ id })),
    },
  };
  return { state, api, writes };
}

/**
 * Put the fake API in place as window.hiltwright, forget cards read by earlier tests, and load the shared lists (font
 * library, font packs, voice packs, visualizers) from it so a hook sees this test's lists from its first render.
 */
export async function installApi(f: FakeApi): Promise<void> {
  (globalThis as unknown as { hiltwright: unknown }).hiltwright = f.api;
  forgetCardRead();
  await Promise.all([fontLibraryList.refresh(), packList.refresh(), voicePackList.refresh(), visualizerList.refresh()]);
}

// ---- the board ----

export interface BoardOpts {
  status?: string;
  saber?: SaberRecord | null;
  info?: BoardInfo | null;
  library?: SaberRecord[];
  card?: { shared: boolean; root: string | null };
  /** The saber's answer to each command; a command not listed answers nothing. */
  answers?: Record<string, string[]>;
  /** In place of `answers`: the whole send. */
  send?: (command: string) => Promise<{ lines: string[] }>;
}

export const CAT = 'cat common/voicepack.ini';
export const DIR = 'dir common';

export function fakeBoard(o: BoardOpts = {}) {
  const answers = o.answers ?? {};
  const send = vi.fn(o.send ?? (async (command: string) => ({ lines: answers[command] ?? [] })));
  const refreshLibrary = vi.fn(async () => {});
  const snapshotSaved = vi.fn(async (_id: string) => {});
  const plain = {
    status: o.status ?? 'idle',
    info: o.info === undefined ? null : o.info,
    saber: o.saber ?? null,
    library: o.library ?? (o.saber ? [o.saber] : []),
    card: o.card ?? { shared: false, root: null },
    send, refreshLibrary, snapshotSaved,
  };
  return { board: plain as unknown as Board, send, refreshLibrary, snapshotSaved, plain };
}

/** The commands the board was sent, in order. */
export const sent = (send: ReturnType<typeof vi.fn>) => send.mock.calls.map((c) => String(c[0]));

/** A promise and the means to settle it from the test. */
export function deferred<T>() {
  let resolve!: (v: T) => void; let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
