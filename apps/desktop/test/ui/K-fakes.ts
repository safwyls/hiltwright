// Fakes for the batch K page tests (the Font library screen, Contributors and the Xenopixel import): a window.hiltwright
// with only the members those pages call, kept in a small mutable state so a test can change what main answers, an
// AudioContext jsdom lacks, and makers for library fonts, their details, and Xenopixel fonts.

import { vi } from 'vitest';
import type { LookDef } from '@hiltwright/core';
import type {
  CardInfo, ContributorInfo, DriveLook, FontEntry, FontLibraryStatus, FontSound, HiltInfo, ImportResult, LibraryFont,
  LibraryFontDetail, LockedImport, PackInfo, XenoFontInfo,
} from '../../src/shared/api';

// ---- audio ----

export interface FakeSource { buffer: unknown; onended: (() => void) | null; connect: (n: unknown) => unknown; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }

/** Every buffer source made, in order: a test ends a sound by calling its `onended`. */
export const sources: FakeSource[] = [];

export class FakeAudioContext {
  destination = {};
  decodeAudioData = vi.fn(async (_bytes: ArrayBuffer) => ({ duration: 1 }));
  createBufferSource(): FakeSource {
    const s: FakeSource = { buffer: null, onended: null, connect: (n: unknown) => n, start: vi.fn(), stop: vi.fn() };
    sources.push(s);
    return s;
  }
  createGain() { return { gain: { value: 1 }, connect: (n: unknown) => n }; }
  close = vi.fn(async () => undefined);
  resume = vi.fn(async () => undefined);
  state = 'running';
}

export function installAudio(): void {
  sources.length = 0;
  (globalThis as Record<string, unknown>).AudioContext = FakeAudioContext;
  (globalThis as Record<string, unknown>).webkitAudioContext = FakeAudioContext;
}

// ---- fonts ----

export interface FontOpts {
  name?: string; maker?: string; bundle?: string; notes?: string; favourite?: boolean; from?: string;
  type?: LibraryFont['support']['type']; smooth?: boolean; special?: string[]; tracks?: number;
  files?: number; bytes?: number; issues?: string[]; effects?: string[];
}

export function libFont(folder: string, o: FontOpts = {}): LibraryFont {
  const bytes = o.bytes ?? 5_100_000;
  const type = o.type ?? 'polyphonic';
  const effects = o.effects ?? ['clash', 'hum', 'ignition', 'retraction', 'swing', ...(o.smooth ? ['smoothswing'] : []), ...(o.special ?? [])];
  return {
    folder,
    bytes,
    meta: {
      name: o.name ?? folder, maker: o.maker ?? '', notes: o.notes ?? '', added: '2026-11-01T10:00:00.000Z',
      ...(o.from ? { from: o.from } : {}), ...(o.bundle ? { bundle: o.bundle } : {}), ...(o.favourite ? { favourite: true as const } : {}),
    },
    report: { files: o.files ?? 40, bytes, type, effects: {}, issues: (o.issues ?? []).map((text) => ({ kind: 'rate' as const, text, files: [] })) },
    support: { type, smoothSwing: o.smooth ?? false, effects, special: o.special ?? [], tracks: o.tracks ?? 0 },
  };
}

export const sound = (path: string, effect: string, seconds: number | null = 1): FontSound => ({ path, effect, kind: 'poly', seconds, size: 1000 });

export function detailOf(f: LibraryFont, sounds: FontSound[] = [], tracks: FontSound[] = []): LibraryFontDetail {
  return { ...f, sounds, tracks };
}

// ---- cards ----

export function cardInfo(over: Partial<CardInfo> = {}): CardInfo {
  return {
    root: 'E:\\', label: 'SABER', freeBytes: 20_000_000_000, totalBytes: 32_000_000_000, proffie: true, hasPresetsIni: true,
    saberSerial: null, fileSystem: 'FAT32', empty: false, volumeSerial: '5A1C3F0E', volumeId: '5A1C3F0E', presets: null, writes: 0,
    ...over,
  };
}

// ---- window.hiltwright ----

export type StoreProblem = { store: string; keptAs: string; startedFrom: 'backup' | 'readable records' | 'nothing'; place: 'data' | 'fonts' };

export interface KState {
  status: FontLibraryStatus;
  fonts: LibraryFont[];
  details: Record<string, LibraryFontDetail>;
  /** sd.look's cards; null: Windows did not answer. */
  cards: CardInfo[] | null;
  /** Font folders on the card, as sd.hasFolder sees them. */
  onCard: Set<string>;
  contributors: ContributorInfo[];
  problems: StoreProblem[];
  looks: LookDef[];
  packs: PackInfo[];
  hilts: HiltInfo[];
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export function kApi(start: Partial<KState> = {}) {
  const state: KState = {
    status: { root: 'C:\\Users\\owner\\AppData\\Roaming\\Hiltwright\\fonts', isDefault: true, missing: false, legacyBank: null },
    fonts: [], details: {}, cards: [cardInfo()], onCard: new Set(), contributors: [], problems: [], looks: [], packs: [], hilts: [],
    ...start,
  };
  /** The callbacks given to fontLibrary.onProgress. */
  const progress: ((line: string) => void)[] = [];
  const entry = (root: string, name: string): FontEntry => ({ name, path: `${root}${name}`, report: { files: 40, bytes: 1, type: 'polyphonic', effects: {}, issues: [] } });
  const find = (folder: string) => {
    const f = state.fonts.find((x) => x.folder === folder);
    if (!f) throw new Error(`no font ${folder}`);
    return f;
  };
  const api = {
    fontLibrary: {
      status: vi.fn(async () => clone(state.status)),
      list: vi.fn(async () => clone(state.fonts)),
      detail: vi.fn(async (folder: string) => clone(state.details[folder] ?? detailOf(find(folder)))),
      setMeta: vi.fn(async (folder: string, patch: Partial<Pick<LibraryFont['meta'], 'name' | 'maker' | 'notes' | 'bundle'>> & { favourite?: boolean }) => {
        const f = find(folder);
        const { favourite, ...rest } = patch;
        f.meta = { ...f.meta, ...rest };
        if (favourite === true) f.meta.favourite = true;
        if (favourite === false) delete f.meta.favourite;
        return clone(f);
      }),
      remove: vi.fn(async (folder: string) => { state.fonts = state.fonts.filter((f) => f.folder !== folder); }),
      readSound: vi.fn(async (_folder: string, _path: string) => new ArrayBuffer(16)),
      readFont: vi.fn(),
      copyToCard: vi.fn(async (folder: string, root: string, _replace: boolean, _volumeId?: string | null) => { state.onCard.add(folder); return entry(root, folder); }),
      addZip: vi.fn(async (): Promise<ImportResult | null> => null),
      addFolder: vi.fn(async (): Promise<ImportResult | null> => null),
      importLegacy: vi.fn(async (): Promise<ImportResult | null> => null),
      exportPack: vi.fn(async (_opts?: { folders?: string[]; passphrase?: string }): Promise<{ file: string; locked: boolean; fonts: number; files: number; bytes: number } | null> => null),
      importPack: vi.fn(async (_passphrase?: string): Promise<ImportResult | LockedImport | null> => null),
      dismissLegacy: vi.fn(async () => { state.status = { ...state.status, legacyBank: null }; return clone(state.status); }),
      chooseRoot: vi.fn(async () => clone(state.status)),
      resetRoot: vi.fn(async () => clone(state.status)),
      open: vi.fn(async (_folder?: string) => {}),
      onProgress: vi.fn((cb: (line: string) => void) => { progress.push(cb); return () => { const i = progress.indexOf(cb); if (i >= 0) progress.splice(i, 1); }; }),
    },
    sd: {
      look: vi.fn(async (): Promise<DriveLook> => (state.cards ? { answered: true, cards: clone(state.cards), ms: 3 } : { answered: false, detail: 'no answer', ms: 3 })),
      hasFolder: vi.fn(async (_root: string, name: string) => state.onCard.has(name)),
      mounted: vi.fn(async () => (state.cards ?? []).map((c) => ({ root: c.root, volumeId: c.volumeId ?? null }))),
      onCopyProgress: vi.fn(() => () => {}),
      onReadFontProgress: vi.fn(() => () => {}),
    },
    app: {
      storeProblems: vi.fn(async () => clone(state.problems)),
    },
    contributors: {
      list: vi.fn(async () => clone(state.contributors)),
      setLogo: vi.fn(async (name: string): Promise<ContributorInfo | null> => {
        const logo = `data:image/png;base64,${btoa(name)}`;
        const known = state.contributors.find((c) => c.name.toLowerCase() === name.toLowerCase());
        if (known) known.logo = logo; else state.contributors.push({ name, logo, url: null });
        return clone(state.contributors.find((c) => c.name.toLowerCase() === name.toLowerCase())!);
      }),
      clearLogo: vi.fn(async (name: string) => { const c = state.contributors.find((x) => x.name.toLowerCase() === name.toLowerCase()); if (c) c.logo = null; }),
      setUrl: vi.fn(async (name: string, url: string) => {
        const c = state.contributors.find((x) => x.name.toLowerCase() === name.toLowerCase());
        if (c) c.url = url || null; else state.contributors.push({ name, logo: null, url: url || null });
      }),
      copy: vi.fn(async () => false),
      open: vi.fn(async (_name: string) => {}),
    },
    looks: { list: vi.fn(async () => clone(state.looks)) },
    packs: { list: vi.fn(async () => clone(state.packs)) },
    hilts: {
      list: vi.fn(async () => clone(state.hilts)),
      packFits: vi.fn(async () => ({})),
      room: vi.fn(async () => ({ scene: null, chosen: null, adopted: [location.origin] })),
      setRoom: vi.fn(async (_patch: { scene?: unknown; chosen?: string | null }) => {}),
      adopt: vi.fn(async () => ({ added: 0, fits: 0, skipped: 0 })),
    },
    importer: {
      pickXeno: vi.fn(async (): Promise<{ root: string; fonts: XenoFontInfo[] } | null> => null),
      xenoFont: vi.fn(async (_src: string, root: string, folder: string, _replace: boolean, _volumeId?: string | null): Promise<FontEntry> => entry(root, folder)),
    },
  };
  return { state, api, progress, say: (line: string) => { for (const cb of [...progress]) cb(line); } };
}

export type KApi = ReturnType<typeof kApi>;

export function useApi(k: KApi): void {
  (window as unknown as { hiltwright: unknown }).hiltwright = k.api;
}

// ---- Xenopixel ----

export function xenoFont(slot: string, over: Partial<XenoFontInfo> = {}): XenoFontInfo {
  return {
    slot, path: `X:\\${slot}`, name: `Font ${slot}`, folder: `xeno_${slot}`, hex: '#ff0000', colorWord: '65535,0,0',
    effect: null, sounds: 30, tracks: 0, bytes: 12_300_000, ...over,
  };
}
