// Shared pieces for the main-process IPC tests (ipc.*.test.ts): a stand-in for Electron's main-process module that
// records every handler, and fixtures (sabers, models, styles, banks, wav files) shaped as the page sends them.
// Each test file calls vi.mock('electron', ...) itself with `electronStub(state)`, so the stub reads the test's
// temporary folders.

import { vi } from 'vitest';
import type { LookDef, PresetBank, SaberConfigModel } from '@hiltwright/core';
import type { SaberIdentity } from '../src/shared/api';

type Fn = (...args: unknown[]) => unknown;

/** What a test sets up and reads back: the handlers main registered, its folders, and the shell's spies. */
export interface IpcState {
  handlers: Map<string, Fn>;
  userData: string;
  appPath: string;
  version: string;
  openExternal: ReturnType<typeof vi.fn>;
  openPath: ReturnType<typeof vi.fn>;
  showItemInFolder: ReturnType<typeof vi.fn>;
}

/** Electron's main-process module as far as the handlers need it. Nothing here reaches a window, a board or the network. */
export function electronStub(s: IpcState) {
  const app = {
    getPath: (name: string) => (name === 'userData' ? s.userData : `${s.userData}/../${name}`),
    getVersion: () => s.version,
    isPackaged: false,
    getAppPath: () => s.appPath,
    getName: () => 'Hiltwright',
    getLocale: () => 'en-GB',
    setPath: () => undefined,
    on: () => app,
    once: () => app,
    whenReady: () => Promise.resolve(),
    quit: vi.fn(), exit: vi.fn(), relaunch: vi.fn(), focus: vi.fn(),
  };
  const ipcMain = {
    handle: (channel: string, fn: Fn) => { s.handlers.set(channel, fn); },
    handleOnce: (channel: string, fn: Fn) => { s.handlers.set(channel, fn); },
    removeHandler: (channel: string) => { s.handlers.delete(channel); },
    on: () => ipcMain, once: () => ipcMain, removeListener: () => ipcMain, removeAllListeners: () => ipcMain,
  };
  const dialog = {
    showOpenDialog: vi.fn(async () => ({ canceled: true, filePaths: [] })),
    showSaveDialog: vi.fn(async () => ({ canceled: true, filePath: undefined })),
    showMessageBox: vi.fn(async () => ({ response: 0, checkboxChecked: false })),
    showMessageBoxSync: vi.fn(() => 0),
    showErrorBox: vi.fn(),
  };
  const shell = { openExternal: s.openExternal, openPath: s.openPath, showItemInFolder: s.showItemInFolder, trashItem: vi.fn(async () => undefined), beep: vi.fn() };
  class BrowserWindow {
    static getAllWindows = () => [];
    static fromWebContents = () => null;
    static getFocusedWindow = () => null;
  }
  const webContents = { getAllWebContents: () => [], fromId: () => null };
  const nativeTheme = { shouldUseDarkColors: false, themeSource: 'system', on: () => nativeTheme };
  const session = { defaultSession: { on: () => undefined, setDevicePermissionHandler: () => undefined, setPermissionCheckHandler: () => undefined } };
  const image = { isEmpty: () => true, toDataURL: () => '', toPNG: () => Buffer.alloc(0), getSize: () => ({ width: 0, height: 0 }), resize: () => image };
  const nativeImage = { createFromPath: () => image, createFromBuffer: () => image, createFromDataURL: () => image, createEmpty: () => image };
  // Not encryption: marked, so a test can see what went through it.
  const safeStorage = {
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async (t: string) => Buffer.from(`sealed:${Buffer.from(t).toString('base64')}`),
    decryptStringAsync: async (b: Buffer) => ({ shouldReEncrypt: false, result: Buffer.from(b.toString().replace(/^sealed:/, ''), 'base64').toString() }),
  };
  const all = { app, ipcMain, dialog, shell, safeStorage, BrowserWindow, webContents, nativeTheme, session, nativeImage, crashReporter: { start: vi.fn() }, Menu: { setApplicationMenu: vi.fn(), buildFromTemplate: vi.fn() }, clipboard: { writeText: vi.fn(), readText: () => '' } };
  return { ...all, default: all };
}

/** The event a handler receives: only `sender`, which progress messages go to. */
export const fakeEvent = () => ({ sender: { send: vi.fn(), id: 1, isDestroyed: () => false } });

/** Call the handler main registered for `channel`, as the preload's invoke would. Fails the test if there is none. */
export function caller(s: IpcState) {
  return (channel: string, ...args: unknown[]): Promise<unknown> => {
    const fn = s.handlers.get(channel);
    if (!fn) throw new Error(`No handler for ${channel}`);
    return Promise.resolve().then(() => fn(fakeEvent(), ...args));
  };
}

/** What a request answered as a refusal: the error it threw, or the `detail` of a result that says it did not run. */
export async function refusalOf(p: Promise<unknown>): Promise<string> {
  try {
    const r = await p as { ok?: boolean; detail?: string; text?: string } | null;
    if (r && typeof r === 'object' && r.ok === false) return String(r.detail ?? r.text ?? '');
    return `(not refused: ${JSON.stringify(r)})`;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

export const identity = (over: Partial<SaberIdentity> = {}): SaberIdentity => ({
  usbSerial: '209133815232', configName: 'config/hiltwright_hote2.h', version: 'v8.10 hiltwright ce12a06', prop: 'SaberFett263Buttons',
  buttons: 2, installed: 'Sep 24 2026 18:48:49', pixelBlades: [132, 1, 2], bladeConfig: 0, ...over,
});

export const preset = (name: string, font = 'Kyber;common') => ({ font, track: 'tracks/theme.wav', styles: ['builtin 0 1'], name, variation: 0 });

/** The model the Armory sends for a new saber: one 132-pixel main blade, no board chosen, no presets. */
export const starterModel = (name = 'hiltwright_saber_3', looks: LookDef[] = []): SaberConfigModel => ({
  name, board: 'V2', buttons: 2, prop: 'fett263', presets: [], looks, generator: 'hiltwright test',
  blades: [{ id: 'b1', role: 'main', type: 'pixel', pixels: 132, order: 'GRB', extra: [], leds: [], parallel: 1, wiring: { kind: 'own', dataPin: 'bladePin', powerPins: ['bladePowerPin2', 'bladePowerPin3'] } }],
} as unknown as SaberConfigModel);

export const style = (over: Partial<LookDef> = {}): LookDef => ({
  id: 'my_blue', name: 'My blue', source: 'pasted', by: 'you', code: 'StylePtr<SimpleClash<Lockup<Blast<Blue,White>,AudioFlicker<Blue,White>>,White>>()',
  header: null, roles: ['main'], args: [], preview: '#0000ff', description: '', ...over,
});

export const bank = (over: Partial<PresetBank> = {}): PresetBank => ({
  id: 'bank_abc123', name: 'My set', presets: [{ name: 'One', font: 'Kyber', track: '', looks: { main: 'my_blue' } }], updated: '2026-12-01T10:00:00.000Z', ...over,
});

export const firmware = () => ({
  hash: 'abc123def456', os: 'v8.10', at: '2026-12-01T10:00:00.000Z',
  looks: [{ id: 'my_blue', name: 'My blue', args: [] }], presets: [{ name: 'One', looks: ['my_blue'] }],
});

/** A short, valid 16-bit mono wav. */
export function wav(extra = 0, fill = 0): Buffer {
  const b = Buffer.alloc(44 + extra, fill);
  b.write('RIFF', 0); b.writeUInt32LE(36 + extra, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(44100, 24); b.writeUInt32LE(88200, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(extra, 40);
  return b;
}
