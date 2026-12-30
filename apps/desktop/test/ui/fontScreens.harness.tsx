// Shared set-up for the Install › Fonts and Card page tests (fontChoice, fontsScreen): a window.hiltwright with
// everything those screens call, built on cardTestFakes, and a harness that renders a screen with the real
// useWorkspace over a board whose saber list lives in React state, so a saved model comes back as it would in the app.

import { useMemo, useState, type ReactNode } from 'react';
import { vi } from 'vitest';
import type { FontReport, SaberConfigModel } from '@hiltwright/core';
import type { CardInfo, FontEntry, ImportResult, SaberPatch, SaberRecord, VoicePackInfo } from '../../src/shared/api';
import type { Board, BoardInfo } from '../../src/renderer/src/board';
import { useWorkspace, type Workspace } from '../../src/renderer/src/workspace';
import { infoFromRecord } from '../../src/renderer/src/saberModel';
import { fakeApi, libFont, saberRecord, type ApiState } from './cardTestFakes';

/** A sound font's check that finds nothing wrong, unless `over` says otherwise. */
export function report(over: Partial<FontReport> = {}): FontReport {
  return { type: 'polyphonic', files: 24, bytes: 30_000_000, effects: { hum: { mono: 0, poly: 1 }, clsh: { mono: 0, poly: 8 }, swng: { mono: 2, poly: 0 } }, issues: [], ...over };
}

export interface FontApiStart extends Partial<ApiState> {
  /** Each card font's check, by name; a font not listed gets `report()`. */
  reports?: Record<string, FontReport>;
  /** Each card's tracks, by root. */
  tracks?: Record<string, { name: string; size: number }[]>;
}

/** The fake API with the members Install › Fonts and the Card page use on top of the card fakes. */
export function fontApi(start: FontApiStart = {}) {
  const f = fakeApi(start);
  const { state } = f;
  const reports = start.reports ?? {};
  const tracks = start.tracks ?? {};
  const entry = (root: string, name: string): FontEntry => ({ name, path: `${root}${name}`, report: reports[name] ?? report() });
  const putFont = (root: string, name: string) => {
    const c = state.contents[root] ?? (state.contents[root] = { fonts: [], voice: { ini: false, version: null, menuSounds: false, mixed: [] } });
    if (!c.fonts.some((x) => x.toLowerCase() === name.toLowerCase())) c.fonts.push(name);
    state.cards = state.cards?.map((x) => (x.root === root ? { ...x, writes: x.writes + 1 } : x)) ?? null;
  };
  f.api.sd.listFonts.mockImplementation(async (root: string) => {
    if (state.readError) throw state.readError;
    return (state.contents[root]?.fonts ?? []).map((n) => entry(root, n));
  });
  f.api.sd.listTracks.mockImplementation(async (root?: string) => (root ? tracks[root] ?? [] : []));
  const fontProgress = new Set<(line: string) => void>();
  const copyProgress = new Set<(p: { name: string; done: number; total: number }) => void>();
  f.api.sd.onCopyProgress.mockImplementation(((cb: (p: { name: string; done: number; total: number }) => void) => { copyProgress.add(cb); return () => { copyProgress.delete(cb); }; }) as never);
  const sd = {
    onVoicePackDownload: vi.fn((_cb: (p: { name: string; got: number; total: number }) => void) => () => {}),
    pickFont: vi.fn(async (): Promise<FontEntry | null> => null),
    copyFont: vi.fn(async (src: string, root: string, _replace: boolean, _volumeId?: string | null): Promise<FontEntry> => {
      const name = src.split(/[\\/]/).filter(Boolean).pop() ?? src;
      f.writes.push(`copyFont ${name}`);
      putFont(root, name);
      return entry(root, name);
    }),
    /** The font is off the card afterwards, and in the font library, as main leaves them. */
    removeFont: vi.fn(async (root: string, name: string, _volumeId?: string | null): Promise<{ folder: string; had: boolean }> => {
      f.writes.push(`removeFont ${name}`);
      const c = state.contents[root];
      if (c) c.fonts = c.fonts.filter((x) => x !== name);
      state.cards = state.cards?.map((x) => (x.root === root ? { ...x, writes: x.writes + 1 } : x)) ?? null;
      const had = state.library.some((l) => l.folder.toLowerCase() === name.toLowerCase());
      if (!had) state.library = [...state.library, libFont(name, 30_000_000)];
      return { folder: name, had };
    }),
    pickVoicePack: vi.fn(async (): Promise<VoicePackInfo | null> => null),
    openVoicePackLink: vi.fn(async (_which: 'support' | 'source') => {}),
    eject: vi.fn(async (_root: string) => ({ ok: true, detail: 'released' })),
    locate: vi.fn(async (): Promise<CardInfo[]> => state.cards ?? []),
  };
  const fontLibrary = {
    onProgress: vi.fn((cb: (line: string) => void) => { fontProgress.add(cb); return () => { fontProgress.delete(cb); }; }),
    addZip: vi.fn(async (): Promise<ImportResult | null> => null),
    addFolder: vi.fn(async (): Promise<ImportResult | null> => null),
  };
  const library = { unlinkCard: vi.fn(async (id: string, _serial: string) => saberRecord({ id })) };
  Object.assign(f.api.sd, sd);
  Object.assign(f.api.fontLibrary, fontLibrary);
  Object.assign(f.api.library, library);
  Object.assign(f.api, { appVersion: '0.0.0-test' });
  const api = f.api as typeof f.api & { appVersion: string; sd: typeof f.api.sd & typeof sd; fontLibrary: typeof f.api.fontLibrary & typeof fontLibrary; library: typeof f.api.library & typeof library };
  return {
    ...f,
    api,
    /** Send a progress line from the font library, as main does while adding fonts. */
    fontProgress: (line: string) => { for (const cb of [...fontProgress]) cb(line); },
    /** Send copy progress, as main does while copying onto a card. */
    copyProgress: (p: { name: string; done: number; total: number }) => { for (const cb of [...copyProgress]) cb(p); },
  };
}
export type FontApi = ReturnType<typeof fontApi>;

// ---- the board and the workspace ----

export interface BoardStart {
  /** The saber worked on; plugged in when `plugged`. */
  saber: SaberRecord;
  /** Other remembered sabers. */
  others?: SaberRecord[];
  plugged?: boolean;
  /** What the plugged-in saber reports (defaults from its record). */
  info?: BoardInfo | null;
  /** The plugged-in saber's answer to each command. */
  answers?: Record<string, string[]>;
  send?: (command: string, opts?: unknown) => Promise<{ lines: string[]; events?: string[]; silent?: boolean }>;
  card?: { shared: boolean; root: string | null };
  cardLostWhileShared?: boolean;
}

export interface Rig {
  saves: { patch: SaberPatch; id: string | undefined }[];
  /** Set to make the next saves fail with this error. */
  failSave: { error: Error | null };
  send: ReturnType<typeof vi.fn>;
  refreshLibrary: ReturnType<typeof vi.fn>;
  cardShared: ReturnType<typeof vi.fn>;
  cardGivenBack: ReturnType<typeof vi.fn>;
  /** The board and workspace as last rendered. */
  current: { board: Board | null; ws: Workspace | null };
}

export function makeRig(o: BoardStart): Rig {
  const answers = o.answers ?? {};
  return {
    saves: [],
    failSave: { error: null },
    send: vi.fn(o.send ?? (async (command: string) => ({ lines: answers[command] ?? [], events: [] }))),
    refreshLibrary: vi.fn(async () => {}),
    cardShared: vi.fn(),
    cardGivenBack: vi.fn(),
    current: { board: null, ws: null },
  };
}

export type ScreenProps = { ws: Workspace; board: Board; go: (page: string) => void; mode?: 'install' | 'live' };

/** Renders `screen` with the real useWorkspace, over a board whose saber list and card state live in React state. */
export function Harness({ start, rig, go, mode, screen }: { start: BoardStart; rig: Rig; go: (page: string) => void; mode?: 'install' | 'live'; screen: (p: ScreenProps) => ReactNode }) {
  const [library, setLibrary] = useState<SaberRecord[]>(() => [start.saber, ...(start.others ?? [])]);
  const [card, setCard] = useState(start.card ?? { shared: false, root: null });
  const [info] = useState<BoardInfo | null>(() => (start.plugged ? start.info ?? infoFromRecord(start.saber) : null));
  const plugged = !!start.plugged;
  const board = useMemo(() => {
    const saber = plugged ? library.find((s) => s.id === start.saber.id) ?? null : null;
    return {
      status: plugged ? 'connected' : 'idle',
      info: plugged ? info : null,
      saber,
      library,
      libraryLoaded: true,
      card,
      cardLostWhileShared: !!start.cardLostWhileShared,
      send: rig.send,
      refreshLibrary: rig.refreshLibrary,
      snapshotSaved: vi.fn(async () => {}),
      cardShared: (root: string | null) => { rig.cardShared(root); setCard({ shared: true, root }); },
      cardGivenBack: () => { rig.cardGivenBack(); setCard({ shared: false, root: null }); },
      updateSaber: async (patch: SaberPatch, id?: string) => {
        rig.saves.push({ patch, id });
        if (rig.failSave.error) throw rig.failSave.error;
        setLibrary((l) => l.map((s) => (s.id === (id ?? start.saber.id) ? { ...s, ...(patch.model !== undefined ? { model: patch.model ?? undefined } : {}), ...(patch.presets ? { presets: patch.presets } : {}) } : s)));
      },
    } as unknown as Board;
  }, [library, card, info, plugged]); // eslint-disable-line react-hooks/exhaustive-deps
  const ws = useWorkspace(board, mode === 'live' ? 'board' : 'pick');
  rig.current.board = board;
  rig.current.ws = ws;
  return <>{screen({ ws, board, go, mode })}</>;
}

/** The model saved last. */
export function lastModel(rig: Rig): SaberConfigModel | null {
  const s = [...rig.saves].reverse().find((x) => x.patch.model !== undefined);
  return s?.patch.model ?? null;
}

/** Normalised text: runs of white space as one space. */
export const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/** The deepest elements whose text holds `text` (white space normalised). */
export function elementsWithText(root: ParentNode, text: string): Element[] {
  const want = norm(text);
  const all = [...root.querySelectorAll('*')].filter((el) => norm(el.textContent).includes(want));
  return all.filter((el) => ![...el.children].some((c) => norm(c.textContent).includes(want)));
}
export function hasText(root: ParentNode, text: string): boolean {
  return elementsWithText(root, text).length > 0;
}

/** Climb from `el` to the widest ancestor that still holds only one element matching `one` (a row). */
export function rowOf(el: Element, one: (e: Element) => Element[]): Element {
  let row = el;
  while (row.parentElement && one(row.parentElement).length <= 1 && row.parentElement !== document.body) row = row.parentElement;
  return row;
}
