// Fakes for the Build & Flash page tests (buildScreen.test.tsx): a window.hiltwright with the toolchain, build and
// flash calls the page and its install sequence make, a connected saber whose board does what installFlow.ts asks
// of it, a Workspace as a plain object, and what the mocked card check and card trip hand the page.

import { vi } from 'vitest';
import { act } from '@testing-library/react';
import { withWiringConfirmation, type SaberConfigModel, type VoicePackStatus } from '@hiltwright/core';
import type { BackupInfo, BuildResult, FlashStepResult, FlashTarget, JobEvent, SaberRecord, ToolchainStatus, UsbState } from '../../src/shared/api';
import type { Board, BoardInfo } from '../../src/renderer/src/board';
import type { Workspace } from '../../src/renderer/src/workspace';
import { EXAMPLE_SABER } from '../../src/renderer/src/tourSaber';
import { GOOD_VOICE, boardInfo, fakeBoard, model, saberRecord } from './cardTestFakes';

/** Let pending promises, then timers up to `ms`, run, in small steps so React commits between them. */
export async function advance(ms = 0): Promise<void> {
  let left = ms;
  do {
    const step = Math.min(left, 50);
    await act(async () => { await vi.advanceTimersByTimeAsync(step); });
    left -= step;
  } while (left > 0);
}

// ---- the compiler ----

export function toolchain(over: Partial<ToolchainStatus> = {}): ToolchainStatus {
  return {
    root: 'C:\\Hiltwright\\tc', cli: true, cliVersion: '1.2.0', core: true, gcc: true, dfuUtil: '0.11', proffieOS: true, proffieOSVersion: 'v8.10',
    ready: true, freeBytes: 40 * 1024 ** 3, pathTooLong: false, versions: { cli: '1.2.0', core: '4.6.2', proffieOS: 'v8.10' }, open: false, openWhy: null,
    ...over,
  };
}
/** No compiler yet, with room for it. */
export const noToolchain = (over: Partial<ToolchainStatus> = {}) =>
  toolchain({ ready: false, cli: false, cliVersion: null, core: false, gcc: false, dfuUtil: null, proffieOS: false, proffieOSVersion: null, versions: { cli: null, core: null, proffieOS: null }, freeBytes: 10.5 * 1024 ** 3, ...over });

// ---- builds ----

/** The hash build.preview gives a model: one per config name, so a test changes the setup by renaming it. */
export const hashOf = (m: SaberConfigModel) => `hash-${m.name}`;

export function buildResult(m: SaberConfigModel, over: Partial<BuildResult> = {}): BuildResult {
  return {
    ok: true, cached: false, ms: 42_000, configPath: 'C:\\b\\config.h', configHash: hashOf(m), dfuPath: 'C:\\b\\firmware.dfu',
    textBytes: 225_000, flashBytes: 262_144, flashPct: 86, problems: [], output: '', warnings: [],
    manifest: { hash: hashOf(m), looks: [], presets: m.presets.map((p) => ({ name: p.name, looks: [] })) }, os: 'v8.10', board: 'V2',
    ...over,
  };
}

const BLADES = EXAMPLE_SABER.model!.blades;

/** A V2 saber model with two blades and three presets on fonts that use common; wiring confirmed unless said. */
export function saberModel(over: Partial<SaberConfigModel> = {}, confirmed = true): SaberConfigModel {
  const m = model({
    name: 'hiltwright_nihilus', board: 'V2', boardFrom: 'firmware', blades: BLADES,
    presets: [
      { name: 'Graflex', font: 'Graflex;common', track: '' },
      { name: 'Kylo', font: 'Kylo;common', track: '' },
      { name: 'Rey', font: 'Rey;common', track: '' },
    ],
    fonts: ['Graflex', 'Kylo', 'Rey'],
    ...over,
  } as Partial<SaberConfigModel>);
  return withWiringConfirmation(m, confirmed, '2026-11-01T10:00:00.000Z');
}

export function backup(over: Partial<BackupInfo> = {}): BackupInfo {
  return { file: 'C:\\Hiltwright\\backups\\before-install-1.bin', at: '2026-11-20T10:00:00.000Z', label: 'before-install', bytes: 262_144, valid: true, configName: null, ...over };
}

const step = (over: Partial<FlashStepResult> = {}): FlashStepResult => ({ ok: true, ms: 10, detail: '', ...over });
export const usbState = (over: Partial<UsbState> = {}): UsbState => ({ runtimePresent: false, bootloaderPresent: false, bootloaderDriver: null, bootloaderProblem: null, bootloaders: [], runtimeSerials: [], runtimeNoSerial: 0, ...over });

// ---- window.hiltwright ----

export function fakeBuildApi(o: { status?: ToolchainStatus; backups?: BackupInfo[] } = {}) {
  let listener: ((e: JobEvent) => void) | null = null;
  const unsubscribe = vi.fn();
  const api = {
    appVersion: '0.4.0',
    platform: 'win32',
    toolchain: {
      status: vi.fn(async () => o.status ?? toolchain()),
      install: vi.fn(async () => toolchain()),
      cancel: vi.fn(async () => true),
      repair: vi.fn(async () => ({ ok: true, text: 'Repaired.', status: toolchain() })),
    },
    build: {
      preview: vi.fn(async (m: SaberConfigModel) => ({ text: `// config for ${m.name}`, hash: hashOf(m), warnings: [] as string[], errors: [] as string[] })),
      run: vi.fn(async (_id: string, m: SaberConfigModel, _force: boolean) => buildResult(m)),
    },
    flash: {
      usb: vi.fn(async () => usbState()),
      listBackups: vi.fn(async (_id: string) => o.backups ?? []),
      waitForBootloader: vi.fn(async (_ms: number, _before?: (string | null)[]) => ({ ok: true, text: '', serials: [] as (string | null)[] })),
      target: vi.fn(async (serial: string | null): Promise<FlashTarget> => ({ serial, flashBytes: 262_144, board: 'V2', found: true })),
      leave: vi.fn(async () => step()),
      backup: vi.fn(async () => step({ file: 'C:\\Hiltwright\\backups\\before-install-new.bin', kind: 'firmware' })),
      write: vi.fn(async (..._a: unknown[]) => step()),
      restore: vi.fn(async (..._a: unknown[]) => step()),
      waitForRuntime: vi.fn(async (..._a: unknown[]) => true),
      installDriver: vi.fn(async () => ({ ok: true, text: 'Driver installed.' })),
    },
    onJobEvent: vi.fn((cb: (e: JobEvent) => void) => { listener = cb; return unsubscribe; }),
    snapshots: { save: vi.fn(async () => ({ file: 'snap', at: '', label: '', presets: 0, complete: true })) },
    library: { noteBootloader: vi.fn(async (id: string) => saberRecord({ id })), linkCard: vi.fn(async (id: string) => saberRecord({ id })) },
    sd: { clearPresets: vi.fn(async () => [] as string[]), voicePacks: vi.fn(async () => ({ packs: [], support: null, source: null, credit: null })), onCopyProgress: vi.fn(() => () => {}) },
    fontLibrary: { list: vi.fn(async () => []) },
    packs: { list: vi.fn(async () => []) },
    contributors: { list: vi.fn(async () => []) },
    app: { openHelp: vi.fn(async () => {}) },
    support: { save: vi.fn(async () => ({ file: 'support-1.zip' })) },
  };
  (globalThis as unknown as { hiltwright: unknown }).hiltwright = api;
  /** A line from a main-process job, as onJobEvent delivers it. */
  const push = (job: JobEvent['job'], line: string) => act(() => { listener?.({ job, line, at: Date.now() }); });
  return { api, push, unsubscribe };
}

// ---- the board and the workspace ----

/**
 * The board with what installFlow's InstallDeps.board uses. After a write, the saber comes back reporting the built
 * config and a Hiltwright version, so the install checks out.
 */
export function buildBoard(o: { status?: string; saber?: SaberRecord | null; info?: BoardInfo | null; library?: SaberRecord[]; card?: { shared: boolean; root: string | null }; back?: () => SaberRecord | null } = {}) {
  const f = fakeBoard({ status: o.status, saber: o.saber, info: o.info, library: o.library, card: o.card });
  let configName: string | null = null;
  const extra = {
    rebootToBootloader: vi.fn(async () => true),
    connect: vi.fn(async () => {}),
    expectAfterInstall: vi.fn((_id: string, config: string) => { configName = config; }),
    reachNext: vi.fn(async () => true),
    currentSaber: vi.fn((): SaberRecord | null => {
      if (o.back) return o.back();
      const s = o.saber ?? null;
      return s ? { ...s, lastSeen: new Date(Date.now() + 1000).toISOString(), identity: { ...s.identity, configName, version: 'v8.10 hiltwright' } } : null;
    }),
    restartSaber: vi.fn(async () => true),
    currentPresets: vi.fn(() => o.info?.presets ?? null),
    updateSaber: vi.fn(async () => o.saber ?? null),
    libraryLoaded: true, plugged: [], busy: false, error: null, lines: [], snapshots: [], save: { kind: 'idle' }, portName: null,
  };
  Object.assign(f.plain, extra);
  return { ...f, ...extra, board: f.plain as unknown as Board };
}

/** A saber plugged in and answering, the one the page is about. */
export function connected(o: { saber?: Partial<SaberRecord>; info?: Partial<BoardInfo>; card?: { shared: boolean; root: string | null } } = {}) {
  const saber = saberRecord({ name: 'Nihilus', firmware: { hash: 'old', os: 'v8.10', at: '2026-11-01T10:00:00.000Z', looks: [], presets: [] }, ...o.saber });
  const info = boardInfo({ presets: [{ name: 'Old', font: 'Old;common', track: '', styles: [], variation: 0 }], ...o.info });
  const b = buildBoard({ status: 'connected', saber, info, library: [saber], card: o.card });
  return { saber, info, ...b };
}

export function workspace(saber: SaberRecord | null, m: SaberConfigModel | null, o: Partial<Workspace> = {}): Workspace & { saveModel: ReturnType<typeof vi.fn> } {
  return { saber, info: o.info ?? (saber ? boardInfo() : null), live: !!saber, model: m, choose: vi.fn(), saveModel: vi.fn(async () => {}), plans: [], loading: false, ...o } as Workspace & { saveModel: ReturnType<typeof vi.fn> };
}

// ---- what the mocked card check and card trip return ----

export function cardCheckValue(over: Record<string, unknown> = {}) {
  const cardCheck = 'cardCheck' in over ? over.cardCheck : { source: 'saber', fonts: ['common', 'Graflex', 'Kylo', 'Rey'] };
  return {
    voice: GOOD_VOICE as VoicePackStatus | null, voiceWhy: null as string | null, cardCheck, cardCheckRef: { current: cardCheck }, cardConfig: null,
    cardChecking: false, linkNote: null as string | null, linkReaderCard: vi.fn(async () => {}), again: vi.fn(), drives: 0,
    ...over,
  };
}

export function cardTripValue(over: Record<string, unknown> = {}) {
  return {
    inReader: false, sharedRoot: false, route: 'reader', onCardNow: ['common', 'Graflex', 'Kylo', 'Rey'],
    copyWork: false, presetsAtFlash: false, cardKnown: true, cardReady: true, fontsToCopy: [] as { folder: string; bytes: number; from: 'library' | 'pack' }[], copyBytes: 0,
    voiceNeed: null, voiceName: '', clearPresets: false, cardWork: false, notInLibrary: [] as string[], prepping: null as string | null, prepNote: null, prepare: vi.fn(async () => {}),
    ...over,
  };
}
