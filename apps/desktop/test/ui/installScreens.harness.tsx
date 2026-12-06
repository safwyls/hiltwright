// Shared set-up for the Presets, Wiring and hardware editor screen tests (presetsScreen, wiringScreen,
// hardwareScreen): a plain Board whose saber records live in React state and whose updateSaber merges each patch into
// its record (so a saved model comes back as ws.model, as the app drafts it), the real useWorkspace over it, and a
// window.hiltwright with in-memory preset sets, styles and a font library.

import { useState, type ReactElement } from 'react';
import { render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import type { LookDef, ModelBlade, PresetBank, PresetRecord, SaberConfigModel } from '@hiltwright/core';
import type { LibraryFont, SaberRecord, SnapshotMeta } from '../../src/shared/api';
import type { Board, BoardInfo, SaveState } from '../../src/renderer/src/board';
import { useWorkspace, type Workspace } from '../../src/renderer/src/workspace';
import { fontLibraryList } from '../../src/renderer/src/sharedLists';

export const MAIN: ModelBlade = { id: 'b1', role: 'main', type: 'pixel', pixels: 132, order: 'GRB', extra: [], leds: [], parallel: 1, wiring: { kind: 'own', dataPin: 'bladePin', powerPins: ['bladePowerPin2', 'bladePowerPin3'] } };
export const CRYSTAL: ModelBlade = { id: 'b2', role: 'crystal', type: 'pixel', pixels: 1, order: 'GRB', extra: [], leds: [], parallel: 1, wiring: { kind: 'own', dataPin: 'blade2Pin', powerPins: ['bladePowerPin1'] } };

/** A preset as the saber reports it. */
export const onSaber = (name: string, font = `${name};common`, track = ''): PresetRecord => ({ name, font, track, styles: [], variation: 0 });
/** A preset as the model keeps it. */
export const inModel = (name: string, font = `${name};common`, extra: Partial<SaberConfigModel['presets'][number]> = {}) => ({ name, font, track: '', ...extra });

export function model(over: Partial<SaberConfigModel> = {}): SaberConfigModel {
  return { name: 'hiltwright_nihilus', board: 'V2', boardFrom: 'owner', buttons: 2, prop: 'fett263', blades: [MAIN], presets: [], looks: [], fonts: [], ...over } as SaberConfigModel;
}

let seq = 0;
export function saber(over: Partial<SaberRecord> = {}): SaberRecord {
  const id = over.id ?? `saber-${++seq}`;
  return {
    id, name: 'Nihilus',
    identity: { usbSerial: `USB-${id}`, configName: null, version: 'v8.10', prop: 'fett263', buttons: 2, installed: null, pixelBlades: [], bladeConfig: null },
    firstSeen: '2026-11-01T10:00:00.000Z', lastSeen: '2026-11-01T10:00:00.000Z',
    presets: [], fonts: [], tracks: [],
    ...over,
  };
}

export function boardInfo(over: Partial<BoardInfo> = {}): BoardInfo {
  return { version: { version: 'v8.10', config: null, prop: 'fett263', buttons: 2, installed: null, major: 8 } as BoardInfo['version'], battery: null, volume: null, currentPreset: 0, presets: [], fonts: [], tracks: [], pixelBlades: [], bladeConfig: null, rejected: [], timings: {}, sdMissing: false, ...over };
}

export function libFont(folder: string, name = folder, maker = ''): LibraryFont {
  return { folder, bytes: 10_000_000, meta: { name, maker, notes: '', added: '2026-11-01' }, report: { files: 10, bytes: 10_000_000, type: 'polyphonic', effects: {}, issues: [] } as unknown as LibraryFont['report'], support: { type: 'polyphonic', smoothSwing: false, effects: [], special: [], tracks: 0 } as unknown as LibraryFont['support'] };
}

/** A pasted style for the main blade with a base colour, so the colour swatches show. */
export function colourLook(id = 'my_red', name = 'My red', roles: LookDef['roles'] = ['main', 'side']): LookDef {
  return { id, name, source: 'pasted', by: 'you', code: 'StylePtr<Layers<RgbArg<BASE_COLOR_ARG,Rgb<255,0,0>>>>()', header: null, roles, args: [1], preview: '#ff0000', description: '', defaults: { 1: '#ff0000' } };
}

// ---- window.hiltwright ----

export interface ApiOpts {
  looks?: LookDef[];
  banks?: PresetBank[];
  fonts?: LibraryFont[];
  cards?: unknown[];
  configFiles?: Record<string, { name: string; text: string }[]>;
}

export type Api = ReturnType<typeof makeApi>;

export function makeApi(o: ApiOpts = {}) {
  let banks = [...(o.banks ?? [])];
  const fn = {
    looksList: vi.fn(async () => o.looks ?? []),
    banksList: vi.fn(async () => banks),
    banksSave: vi.fn(async (b: PresetBank) => { banks = [...banks.filter((x) => x.id !== b.id), b]; return banks; }),
    banksRemove: vi.fn(async (id: string) => { banks = banks.filter((x) => x.id !== id); return banks; }),
    fontList: vi.fn(async () => o.fonts ?? []),
    fontDetail: vi.fn(async (folder: string) => ({ ...(o.fonts ?? []).find((f) => f.folder === folder) ?? libFont(folder), sounds: [], tracks: [] })),
    sdLook: vi.fn(async () => ({ answered: true, cards: o.cards ?? [], ms: 1 })),
    configFiles: vi.fn(async (root: string) => o.configFiles?.[root] ?? []),
    pickConfig: vi.fn(async (): Promise<{ name: string; text: string } | null> => null),
    pickProp: vi.fn(async (): Promise<unknown> => null),
    noteBootloader: vi.fn(async () => undefined),
    usb: vi.fn(async () => ({ bootloaders: [] })),
    waitForBootloader: vi.fn(async () => ({ ok: false, text: '', serials: [] })),
  };
  const known: Record<string, unknown> = {
    appVersion: '0.0.0-test',
    looks: { list: fn.looksList },
    banks: { list: fn.banksList, save: fn.banksSave, remove: fn.banksRemove },
    fontLibrary: { list: fn.fontList, detail: fn.fontDetail, readSound: vi.fn(async () => new ArrayBuffer(8)) },
    sd: { look: fn.sdLook, configFiles: fn.configFiles, pickConfig: fn.pickConfig },
    build: { pickProp: fn.pickProp },
    library: { noteBootloader: fn.noteBootloader },
    flash: { usb: fn.usb, waitForBootloader: fn.waitForBootloader },
    contributors: { list: vi.fn(async () => []) },
  };
  // Anything the pages ask for beyond these answers undefined, as the app's preload would for an unknown call.
  const ns = (base: Record<string, unknown>) => new Proxy(base, { get: (t, k) => (k in t ? t[k as string] : typeof k === 'string' && k !== 'then' ? vi.fn(async () => undefined) : undefined) });
  const api = new Proxy(known, { get: (t, k) => (k in t ? (typeof t[k as string] === 'object' ? ns(t[k as string] as Record<string, unknown>) : t[k as string]) : typeof k === 'string' && k !== 'then' ? ns({}) : undefined) });
  return { api, fn, banks: () => banks };
}

export async function installApi(a: Api): Promise<void> {
  (window as unknown as { hiltwright: unknown }).hiltwright = a.api;
  await fontLibraryList.refresh();
}

// ---- the board ----

export interface BoardOpts {
  /** The saber is plugged in and answering; its info is the record's presets and fonts plus `info`. */
  plugged?: boolean;
  info?: Partial<BoardInfo>;
  busy?: boolean;
  save?: SaveState;
  card?: { shared: boolean; root: string | null };
  snapshots?: SnapshotMeta[];
  libraryLoaded?: boolean;
  /** Read by readSnapshot. */
  snapshot?: PresetRecord[] | Error;
}

export function boardFns(o: BoardOpts = {}) {
  return {
    editPreset: vi.fn(async (_patch: unknown, _label: string) => true),
    setPresetStyles: vi.fn(async (_i: number, _styles: Record<number, string>, _label: string) => true),
    duplicatePreset: vi.fn(async () => true),
    deletePreset: vi.fn(async () => true),
    movePreset: vi.fn(async (_to: number) => true),
    choosePreset: vi.fn(async (_i: number) => true),
    readSnapshot: vi.fn(async (_m: SnapshotMeta) => { if (o.snapshot instanceof Error) throw o.snapshot; return o.snapshot ?? []; }),
    restoreSnapshot: vi.fn(async (_m: SnapshotMeta, _k: 'preset' | 'list', _plan: unknown) => true),
    rebootToBootloader: vi.fn(async () => false),
    reachNext: vi.fn(async () => undefined),
    connect: vi.fn(async () => undefined),
    send: vi.fn(async (_c: string) => ({ lines: [] as string[], events: [] as string[] })),
    refreshLibrary: vi.fn(async () => undefined),
  };
}
export type BoardFns = ReturnType<typeof boardFns>;
/** Writes to the saber, as opposed to saving the model on this computer. */
export const WRITES: (keyof BoardFns)[] = ['editPreset', 'setPresetStyles', 'duplicatePreset', 'deletePreset', 'movePreset', 'restoreSnapshot'];

type Screen = (ws: Workspace, board: Board) => ReactElement;

/**
 * Render `screen` over a workspace for `record`. `follow` is the workspace's follow mode. The returned `saves` are
 * the models passed to updateSaber, in order; `set` changes the board's own state (plugged in, busy, card) later.
 */
export function mount(record: SaberRecord, view: Screen, o: BoardOpts & { follow?: 'pick' | 'board'; noSaber?: boolean } = {}) {
  const fns = boardFns(o);
  const updateSaber = vi.fn(async (_patch: { model?: SaberConfigModel | null }, _id: string) => undefined);
  let setOpts: (f: (p: BoardOpts) => BoardOpts) => void = () => undefined;
  let setRec: (f: (r: SaberRecord[]) => SaberRecord[]) => void = () => undefined;
  const wsSeen: Workspace[] = [];

  function Harness() {
    const [lib, setLib] = useState<SaberRecord[]>(o.noSaber ? [] : [record]);
    const [opts, setO] = useState<BoardOpts>(o);
    setOpts = setO; setRec = setLib;
    // The saber reports the preset it was asked to choose as its current one.
    fns.choosePreset.mockImplementation(async (i: number) => { setO((x) => ({ ...x, info: { ...x.info, currentPreset: i } })); return true; });
    const rec = lib[0] ?? null;
    const plugged = !!opts.plugged && !!rec;
    const info = plugged && rec ? boardInfo({ presets: rec.presets, fonts: rec.fonts, tracks: rec.tracks, ...opts.info }) : null;
    const board = {
      status: plugged ? 'connected' : 'idle', error: null, portName: plugged ? 'COM3' : null,
      info, saber: plugged ? rec : null, library: lib, libraryLoaded: opts.libraryLoaded ?? true,
      busy: opts.busy ?? false, save: opts.save ?? { kind: 'idle' }, card: opts.card ?? { shared: false, root: null }, cardLostWhileShared: false,
      snapshots: opts.snapshots ?? [], lines: [], plugged: [], switchingTo: null,
      ...fns,
      updateSaber: async (patch: { model?: SaberConfigModel | null }, id: string) => {
        await updateSaber(patch, id);
        setLib((l) => l.map((s) => (s.id === id ? { ...s, ...(patch as Partial<SaberRecord>) } : s)));
      },
    } as unknown as Board;
    const ws = useWorkspace(board, o.follow ?? 'pick');
    wsSeen.push(ws);
    return view(ws, board);
  }

  const utils = render(<Harness />);
  return {
    ...utils, fns, updateSaber,
    saves: () => updateSaber.mock.calls.map((c) => c[0].model as SaberConfigModel),
    lastSave: () => { const s = updateSaber.mock.calls.map((c) => c[0].model as SaberConfigModel); return s[s.length - 1]; },
    ws: () => wsSeen[wsSeen.length - 1],
    set: (p: Partial<BoardOpts>) => setOpts((x) => ({ ...x, ...p })),
    setRecord: (f: (r: SaberRecord) => SaberRecord) => setRec((l) => l.map(f)),
    writes: () => WRITES.flatMap((k) => fns[k].mock.calls.map((c) => [k, ...c])),
  };
}

// ---- finding things ----

/** The option rows of a listbox, by its name. */
export const optionsOf = (name: string) => within(screen.getByRole('listbox', { name })).getAllByRole('option');
/** Open a Select by its name and click the option whose text matches. */
export async function choose(user: { click: (el: Element) => Promise<void> }, combo: string | RegExp, option: string | RegExp): Promise<void> {
  await user.click(screen.getByRole('combobox', { name: combo }));
  const list = screen.getAllByRole('listbox').find((l) => l.getAttribute('aria-label') !== 'Presets')!;
  await user.click(within(list).getByRole('option', { name: option }));
}
/** The text of the whole page, spaces squeezed. */
export const pageText = () => (document.body.textContent ?? '').replace(/\s+/g, ' ');
