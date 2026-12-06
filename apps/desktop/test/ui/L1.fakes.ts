// Fakes for the Styles page and style editor tests (looksScreen, styleEditor): a window.hiltwright with only the
// looks, contributors and drafts members those screens use, and makers for a working saber, its board and its plan.

import { vi } from 'vitest';
import type { FirmwareManifest, LookDef, ModelBlade, PresetRecord, SaberConfigModel } from '@hiltwright/core';
import type { ContributorInfo, SaberRecord } from '../../src/shared/api';
import type { Board, BoardInfo } from '../../src/renderer/src/board';
import type { Workspace } from '../../src/renderer/src/workspace';
import { boardInfo, saberRecord } from './cardTestFakes';

export { remoteError, deferred } from './cardTestFakes';

/** jsdom lacks these: the app's Select scrolls its active option into view, and Copy writes to the clipboard. */
export function installDomStubs() {
  Element.prototype.scrollIntoView = vi.fn();
  const writeText = vi.fn(async (_t: string) => undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  return { writeText };
}

export function fakeLooksApi(o: { list?: LookDef[] | Promise<LookDef[]>; people?: ContributorInfo[] } = {}) {
  const api = {
    looks: {
      list: vi.fn(async () => o.list ?? []),
      add: vi.fn(async (look: LookDef) => [look] as LookDef[]),
      update: vi.fn(async (_id: string, look: LookDef) => ({ looks: [look] as LookDef[], sabersUpdated: 0 })),
      remove: vi.fn(async (_id: string) => [] as LookDef[]),
      importFile: vi.fn(async () => null as { looks: LookDef[]; added: string[]; same: number; refused: number } | null),
    },
    contributors: {
      list: vi.fn(async () => o.people ?? []),
      copy: vi.fn(async (_from: string, _to: string) => true),
      setLogo: vi.fn(async () => null),
      clearLogo: vi.fn(async () => undefined),
      setUrl: vi.fn(async () => undefined),
      open: vi.fn(async () => undefined),
    },
    drafts: {
      put: vi.fn(async (_k: string, _v: unknown) => undefined),
      get: vi.fn(async () => null),
      clear: vi.fn(async (_k: string) => undefined),
    },
  };
  (globalThis as unknown as { hiltwright: unknown }).hiltwright = api;
  return api;
}
export type FakeLooksApi = ReturnType<typeof fakeLooksApi>;

// ---- a saber to put styles on ----

export const MAIN: ModelBlade = { id: 'b1', role: 'main', type: 'pixel', pixels: 132, order: 'GRB', extra: [], leds: [], parallel: 1, wiring: { kind: 'own', dataPin: 'bladePin', powerPins: ['bladePowerPin2'] } } as ModelBlade;
export const CRYSTAL: ModelBlade = { ...MAIN, id: 'b2', role: 'crystal', pixels: 1, wiring: { kind: 'own', dataPin: 'blade2Pin', powerPins: ['bladePowerPin4'] } } as ModelBlade;

type ModelPreset = SaberConfigModel['presets'][number];
export const modelPreset = (name: string, looks?: (string | null)[], lookArgs?: (string | null)[]): ModelPreset =>
  ({ name, font: `${name};common`, track: '', ...(looks ? { looks } : {}), ...(lookArgs ? { lookArgs } : {}) });

export function planModel(presets: ModelPreset[], extra: Partial<SaberConfigModel> = {}): SaberConfigModel {
  return { name: 'hiltwright_nihilus', board: 'V2', buttons: 2, prop: 'fett263', blades: [MAIN, CRYSTAL], presets, looks: [], ...extra } as SaberConfigModel;
}

export function firmwareWith(presets: { name: string; looks: string[] }[], looks: LookDef[] = []): FirmwareManifest {
  const ids = [...new Set(presets.flatMap((p) => p.looks))];
  return {
    hash: 'fw1', os: 'v8.10', at: '2026-11-01T00:00:00.000Z',
    looks: ids.map((id) => { const l = looks.find((x) => x.id === id); return { id, name: l?.name ?? id, args: l?.args ?? [] }; }),
    presets,
  };
}

export const saberPreset = (name: string, styles: string[] = []): PresetRecord => ({ font: name, track: '', styles, name, variation: 0 });

export interface SaberSetup {
  model: SaberConfigModel;
  presets: PresetRecord[];
  firmware?: FirmwareManifest;
  live?: boolean;
  currentPreset?: number | null;
  sdMissing?: boolean;
  shared?: boolean;
  busy?: boolean;
  /** What the saber answers to a live write. */
  confirm?: boolean | Promise<boolean>;
  name?: string;
  library?: SaberRecord[];
}

export function saberSetup(s: SaberSetup) {
  const saber = saberRecord({ name: s.name ?? 'Nihilus', model: s.model, ...(s.firmware ? { firmware: s.firmware } : {}) } as Partial<SaberRecord>);
  const info: BoardInfo = boardInfo({ presets: s.presets, currentPreset: s.currentPreset ?? null, sdMissing: !!s.sdMissing });
  const saveModel = vi.fn(async (_m: SaberConfigModel) => undefined);
  const setPresetStyles = vi.fn(async (_i: number, _styles: Record<number, string>, _label: string) => (s.confirm === undefined ? true : s.confirm));
  const ws: Workspace = { saber, info, live: !!s.live, model: s.model, choose: vi.fn(), saveModel, plans: [], loading: false };
  const board = {
    status: s.live ? 'connected' : 'idle', portName: null, saber: s.live ? saber : null, info: s.live ? info : null,
    library: s.library ?? [saber], libraryLoaded: true, card: { shared: !!s.shared, root: null }, busy: !!s.busy, plugged: [], switchingTo: null,
    refreshLibrary: vi.fn(async () => undefined), setPresetStyles,
  } as unknown as Board;
  return { saber, info, ws, board, saveModel, setPresetStyles };
}

// ---- styles ----

let n = 0;
export function pastedLook(over: Partial<LookDef> = {}): LookDef {
  n++;
  return {
    id: `look_pasted_${n}`, name: `Pasted ${n}`, source: 'pasted', by: 'Fett263',
    code: 'StylePtr<Layers<RgbArg<BASE_COLOR_ARG,Rgb<255,0,0>>,InOutTrL<TrWipe<300>,TrWipeIn<500>>>>()',
    header: '/* copyright Fett263 */', roles: ['main', 'side'], args: [1], preview: '#ff0000', description: 'A pasted style.', defaults: { 1: '#ff0000' },
    ...over,
  };
}
