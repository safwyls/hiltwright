// The page ↔ preload ↔ main bridge for integration tests: the page's `window.hiltwright` as the real preload builds
// it, carried over a simulated IPC channel to the real registerIpc() handlers, which use the real stores on a
// temporary data folder. Electron itself is the only thing replaced (and child processes and the network, so nothing
// here can reach a board, a drive or GitHub).
//
// Use: `const b = await openBridge()` in a beforeAll, `await b.close()` in an afterAll. Every path the app can ask
// Electron for is inside `b.root`, a fresh mkdtemp folder; openBridge fails if the app's data folder or font library
// resolves anywhere else.

import { vi } from 'vitest';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { insideFolder } from '../../src/main/paths';
import type { HiltwrightApi } from '../../src/shared/api';

type MainHandler = (event: unknown, ...args: unknown[]) => unknown;
type PageListener = (event: unknown, ...payload: unknown[]) => void;

/** What a dialog answers: the next queued answer, or "cancelled" when none is queued. */
export interface DialogAnswers {
  open: { canceled: boolean; filePaths: string[] }[];
  save: { canceled: boolean; filePath?: string }[];
  /** The `response` index for message boxes (0 when none is queued). */
  message: number[];
}

export interface Bridge {
  /** The page's API, as the preload exposed it to the page. */
  api: HiltwrightApi;
  /** The temporary folder everything lives in. */
  root: string;
  /** app.getPath('userData'). */
  userData: string;
  /** The handlers main registered, by channel. */
  handlers: Map<string, MainHandler>;
  /** Deliver an event from main to the page's listeners, as webContents.send does. */
  emit(channel: string, ...payload: unknown[]): void;
  /** The channels the page is listening on now. */
  pageChannels(): string[];
  /** Queue answers for the next dialogs main opens. */
  dialogs: DialogAnswers;
  /** Every dialog main opened, by kind, with the options it passed. */
  dialogCalls: { kind: string; options: unknown }[];
  /** Commands main tried to run (all refused by the harness). */
  processCalls: string[];
  /** Addresses main tried to open in the browser (none is opened). */
  external: string[];
  /** Remove the temporary folder. */
  close(): Promise<void>;
  /** A fresh folder inside `root`. */
  tempDir(prefix: string): Promise<string>;
  /** The JSON in a file under userData, or null when there is no such file. */
  readJson<T = unknown>(rel: string): Promise<T | null>;
}

/** The Electron prefix the pages strip from a refusal, as the pages do it. */
export const stripped = (err: unknown): string => String(err).replace(/^Error: (Error invoking remote method '[^']+': Error: )?/, '');

/** The refusal a promise ends with, as the page would show it; fails when it resolves instead. */
export async function refusal(p: Promise<unknown>): Promise<string> {
  try {
    const v = await p;
    throw Object.assign(new Error(`expected a refusal, but it answered ${JSON.stringify(v)?.slice(0, 200)}`), { notRefused: true });
  } catch (err) {
    if ((err as { notRefused?: boolean }).notRefused) throw err;
    return stripped(err);
  }
}

/** A permissive stand-in for an Electron object: known members as given, any other member a no-op function. */
function lenient<T extends object>(known: T, name: string, seen: Set<string>): T {
  return new Proxy(known, {
    get(target, prop, recv) {
      if (prop in target) return Reflect.get(target, prop, recv);
      if (typeof prop === 'symbol' || prop === 'then' || prop === 'toJSON') return undefined;
      seen.add(`${name}.${prop}`);
      return () => undefined;
    },
  });
}

/** `seed` fills the data folder before main starts and reads it (an old font bank, a broken settings file). */
export async function openBridge(opts: { seed?: (at: { root: string; userData: string }) => Promise<void> } = {}): Promise<Bridge> {
  const root = await mkdtemp(join(tmpdir(), 'hw-bridge-'));
  const userData = join(root, 'userData');
  await mkdir(userData, { recursive: true });
  await opts.seed?.({ root, userData });
  const realData = join(process.env.APPDATA ?? join(tmpdir(), '..', '..', 'Roaming'), 'Hiltwright');

  // Development switches the app reads where they are used: the data folder, no board, and a card root that is not
  // there until a test makes one (so no real drive is ever listed).
  process.env.HILTWRIGHT_USER_DATA = userData;
  process.env.HILTWRIGHT_NO_BOARD = '1';
  process.env.HILTWRIGHT_SD_ROOT = join(root, 'no-card-yet');
  delete process.env.HILTWRIGHT_SD_SERIAL;
  delete process.env.HILTWRIGHT_PACKS;

  const handlers = new Map<string, MainHandler>();
  const mainOn = new Map<string, Set<MainHandler>>();
  const pageListeners = new Map<string, Set<PageListener>>();
  const exposed: Record<string, unknown> = {};
  const dialogs: DialogAnswers = { open: [], save: [], message: [] };
  const dialogCalls: { kind: string; options: unknown }[] = [];
  const processCalls: string[] = [];
  const external: string[] = [];
  const unknownMembers = new Set<string>();

  const deliver = (channel: string, payload: unknown[]) => {
    const copy = structuredClone(payload);
    for (const fn of [...(pageListeners.get(channel) ?? [])]) fn({ sender: ipcRenderer }, ...copy);
  };

  const webContents = lenient({
    id: 1,
    send: (channel: string, ...payload: unknown[]) => deliver(channel, payload),
    isDestroyed: () => false,
    isLoading: () => false,
    getURL: () => 'file:///hiltwright/out/renderer/index.html',
    on: () => webContents,
    once: () => webContents,
    removeListener: () => webContents,
    setZoomFactor: () => undefined,
  }, 'webContents', unknownMembers);
  const win = lenient({
    id: 1,
    webContents,
    isDestroyed: () => false,
    isVisible: () => true,
    isMinimized: () => false,
    focus: () => undefined,
    show: () => undefined,
    on: () => win,
    once: () => win,
    setTitleBarOverlay: () => undefined,
    setBackgroundColor: () => undefined,
  }, 'BrowserWindow', unknownMembers);

  const appPaths: Record<string, string> = { userData };
  const pathFor = (name: string) => appPaths[name] ?? join(root, 'paths', name);
  const app = lenient({
    isPackaged: false,
    getPath: (name: string) => pathFor(name),
    setPath: (name: string, p: string) => {
      if (!insideFolder(root, p)) throw new Error(`harness: the app tried to set ${name} to ${p}, outside the test folder`);
      appPaths[name] = p;
    },
    getAppPath: () => join(root, 'app'),
    getVersion: () => '0.0.0-test',
    getName: () => 'Hiltwright',
    getLocale: () => 'en-GB',
    whenReady: () => Promise.resolve(),
    isReady: () => true,
    on: () => app,
    once: () => app,
    quit: () => undefined,
    relaunch: () => undefined,
    exit: () => undefined,
  }, 'app', unknownMembers);

  const pickAnswer = <T>(queue: T[], none: T) => (queue.length ? queue.shift()! : none);
  const optionsOf = (a: unknown, b: unknown) => (b === undefined ? a : b);
  const dialog = lenient({
    showOpenDialog: async (a: unknown, b?: unknown) => { dialogCalls.push({ kind: 'open', options: optionsOf(a, b) }); return pickAnswer(dialogs.open, { canceled: true, filePaths: [] }); },
    showOpenDialogSync: (a: unknown, b?: unknown) => { dialogCalls.push({ kind: 'open', options: optionsOf(a, b) }); const r = pickAnswer(dialogs.open, { canceled: true, filePaths: [] }); return r.canceled ? undefined : r.filePaths; },
    showSaveDialog: async (a: unknown, b?: unknown) => { dialogCalls.push({ kind: 'save', options: optionsOf(a, b) }); return pickAnswer(dialogs.save, { canceled: true }); },
    showSaveDialogSync: (a: unknown, b?: unknown) => { dialogCalls.push({ kind: 'save', options: optionsOf(a, b) }); return pickAnswer(dialogs.save, { canceled: true }).filePath; },
    showMessageBox: async (a: unknown, b?: unknown) => { dialogCalls.push({ kind: 'message', options: optionsOf(a, b) }); return { response: pickAnswer(dialogs.message, 0), checkboxChecked: false }; },
    showMessageBoxSync: (a: unknown, b?: unknown) => { dialogCalls.push({ kind: 'message', options: optionsOf(a, b) }); return pickAnswer(dialogs.message, 0); },
    showErrorBox: (title: string, content: string) => { dialogCalls.push({ kind: 'error', options: { title, content } }); },
  }, 'dialog', unknownMembers);

  const shell = lenient({
    // The recycle bin: the folder is removed, and only ever inside the test folder.
    trashItem: async (p: string) => {
      if (!insideFolder(root, p)) throw new Error(`harness: the app tried to move ${p} to the recycle bin, outside the test folder`);
      await rm(p, { recursive: true, force: true });
    },
    openPath: async () => '',
    openExternal: async (url: string) => { external.push(url); },
    showItemInFolder: () => undefined,
    beep: () => undefined,
  }, 'shell', unknownMembers);

  const ipcMain = lenient({
    handle: (channel: string, fn: MainHandler) => {
      if (handlers.has(channel)) throw new Error(`Attempted to register a second handler for '${channel}'`);
      handlers.set(channel, fn);
    },
    handleOnce: (channel: string, fn: MainHandler) => { handlers.set(channel, fn); },
    removeHandler: (channel: string) => { handlers.delete(channel); },
    on: (channel: string, fn: MainHandler) => { (mainOn.get(channel) ?? mainOn.set(channel, new Set()).get(channel)!).add(fn); return ipcMain; },
    once: (channel: string, fn: MainHandler) => { (mainOn.get(channel) ?? mainOn.set(channel, new Set()).get(channel)!).add(fn); return ipcMain; },
    removeListener: (channel: string, fn: MainHandler) => { mainOn.get(channel)?.delete(fn); return ipcMain; },
  }, 'ipcMain', unknownMembers);

  const fakeEvent = () => ({
    sender: webContents,
    senderFrame: { url: 'file:///hiltwright/out/renderer/index.html', origin: 'file://', top: null },
    processId: 1,
    frameId: 1,
    returnValue: undefined as unknown,
    reply: (channel: string, ...payload: unknown[]) => deliver(channel, payload),
  });

  const ipcRenderer = lenient({
    invoke: async (channel: string, ...args: unknown[]) => {
      const fn = handlers.get(channel);
      if (!fn) throw new Error(`No handler registered for '${channel}'`);
      const sent = structuredClone(args);
      let result: unknown;
      try {
        result = await fn(fakeEvent(), ...sent);
      } catch (err) {
        throw new Error(`Error invoking remote method '${channel}': ${String(err)}`);
      }
      return structuredClone(result);
    },
    send: (channel: string, ...args: unknown[]) => {
      const sent = structuredClone(args);
      for (const fn of [...(mainOn.get(channel) ?? [])]) void fn(fakeEvent(), ...sent);
    },
    sendSync: (channel: string, ...args: unknown[]) => {
      const ev = fakeEvent();
      const sent = structuredClone(args);
      for (const fn of [...(mainOn.get(channel) ?? [])]) void fn(ev, ...sent);
      return structuredClone(ev.returnValue);
    },
    on: (channel: string, fn: PageListener) => { (pageListeners.get(channel) ?? pageListeners.set(channel, new Set()).get(channel)!).add(fn); return ipcRenderer; },
    once: (channel: string, fn: PageListener) => {
      const once: PageListener = (e, ...p) => { pageListeners.get(channel)?.delete(once); fn(e, ...p); };
      (pageListeners.get(channel) ?? pageListeners.set(channel, new Set()).get(channel)!).add(once);
      return ipcRenderer;
    },
    removeListener: (channel: string, fn: PageListener) => { pageListeners.get(channel)?.delete(fn); return ipcRenderer; },
    off: (channel: string, fn: PageListener) => { pageListeners.get(channel)?.delete(fn); return ipcRenderer; },
    removeAllListeners: (channel?: string) => { if (channel) pageListeners.delete(channel); else pageListeners.clear(); return ipcRenderer; },
  }, 'ipcRenderer', unknownMembers);

  const contextBridge = {
    exposeInMainWorld: (name: string, value: unknown) => { exposed[name] = value; },
  };

  const BrowserWindow = Object.assign(function BrowserWindow() { return win; }, {
    getAllWindows: () => [win],
    getFocusedWindow: () => win,
    fromWebContents: () => win,
    fromId: () => win,
  });

  const electron = {
    app,
    BrowserWindow,
    contextBridge,
    crashReporter: lenient({ start: () => undefined, getUploadedReports: () => [] }, 'crashReporter', unknownMembers),
    dialog,
    ipcMain,
    ipcRenderer,
    Menu: lenient({ buildFromTemplate: () => lenient({ popup: () => undefined }, 'Menu', unknownMembers), setApplicationMenu: () => undefined, getApplicationMenu: () => null }, 'Menu', unknownMembers),
    nativeImage: lenient({ createFromPath: () => lenient({ isEmpty: () => true, toPNG: () => Buffer.alloc(0) }, 'nativeImage', unknownMembers), createEmpty: () => lenient({ isEmpty: () => true }, 'nativeImage', unknownMembers) }, 'nativeImage', unknownMembers),
    nativeTheme: lenient({ themeSource: 'system', shouldUseDarkColors: false, on: () => undefined }, 'nativeTheme', unknownMembers),
    net: lenient({ fetch: () => Promise.reject(new Error('harness: no network in tests')), request: () => { throw new Error('harness: no network in tests'); } }, 'net', unknownMembers),
    powerSaveBlocker: lenient({ start: () => 1, stop: () => undefined, isStarted: () => false }, 'powerSaveBlocker', unknownMembers),
    session: lenient({ defaultSession: lenient({ on: () => undefined, setDevicePermissionHandler: () => undefined, setPermissionCheckHandler: () => undefined, clearStorageData: async () => undefined, clearCache: async () => undefined }, 'session', unknownMembers) }, 'session', unknownMembers),
    shell,
    webContents: lenient({ getAllWebContents: () => [webContents], fromId: () => webContents, getFocusedWebContents: () => webContents }, 'webContents', unknownMembers),
  };

  vi.doMock('electron', () => ({ ...electron, default: electron }));

  // No child process runs from a test: drive lists, USB, the toolchain and the driver all go through these. Each call
  // is noted and answered with an error.
  const refuseProcess = (kind: string) => (...args: unknown[]) => {
    processCalls.push(`${kind} ${String(args[0])} ${Array.isArray(args[1]) ? (args[1] as unknown[]).join(' ') : ''}`.trim());
    const cb = args.find((a) => typeof a === 'function') as ((err: Error, stdout: string, stderr: string) => void) | undefined;
    const err = Object.assign(new Error(`harness: ${kind} is not run in tests`), { code: 'ENOENT' });
    if (cb) queueMicrotask(() => cb(err, '', ''));
    // As Node does: spawnSync reports a command that could not start in its result; the exec kinds throw.
    if (kind === 'spawnSync') return { pid: 0, output: [null, '', ''], stdout: '', stderr: '', status: null, signal: null, error: err };
    if (kind.endsWith('Sync')) throw err;
    return lenient({ on: () => undefined, once: () => undefined, kill: () => true, stdout: null, stderr: null, pid: undefined }, 'childProcess', unknownMembers);
  };
  const childProcessMock = async (orig: () => Promise<Record<string, unknown>>) => {
    const real = await orig();
    const fake = {
      ...real,
      exec: refuseProcess('exec'), execFile: refuseProcess('execFile'), spawn: refuseProcess('spawn'), fork: refuseProcess('fork'),
      execSync: refuseProcess('execSync'), execFileSync: refuseProcess('execFileSync'), spawnSync: refuseProcess('spawnSync'),
    };
    return { ...fake, default: fake };
  };
  vi.doMock('node:child_process', childProcessMock);
  vi.doMock('child_process', childProcessMock);
  // The updater is never asked for anything: a development run does not load it, and here it could not reach GitHub.
  vi.doMock('electron-updater', () => {
    const autoUpdater = lenient({ on: () => undefined, checkForUpdates: () => Promise.reject(new Error('harness: no network in tests')), downloadUpdate: () => Promise.reject(new Error('harness: no network in tests')) }, 'autoUpdater', unknownMembers);
    return { autoUpdater, default: { autoUpdater } };
  });
  vi.stubGlobal('fetch', () => Promise.reject(new Error('harness: no network in tests')));

  // electron-vite's build-time constant (electron.vite.config.ts `define`), which the bundler would have put in.
  vi.stubGlobal('__APP_VERSION__', '0.0.0-test');

  let api: HiltwrightApi;
  try {
    const { registerIpc } = await import('../../src/main/ipc');
    (registerIpc as () => void)();
    await import('../../src/preload/index');
    const given = exposed.hiltwright as HiltwrightApi | undefined;
    if (!given) throw new Error('harness: the preload exposed no hiltwright API');
    api = given;

    // Never the owner's own data: the data folder and the font library must both be inside the test folder.
    const said = await api.app.userDataPath();
    const fonts = (await api.fontLibrary.status()).root;
    for (const [what, p] of [['data folder', said], ['font library', fonts]] as const) {
      if (!insideFolder(root, p) || insideFolder(realData, p)) throw new Error(`harness: the app's ${what} is ${p}, outside the test folder ${root}. Stopping before anything is written.`);
    }
  } catch (err) {
    // A harness that did not start leaves no temporary folder behind.
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => undefined);
    throw err;
  }

  let n = 0;
  return {
    api,
    root,
    userData,
    handlers,
    emit: (channel, ...payload) => deliver(channel, payload),
    pageChannels: () => [...pageListeners].filter(([, set]) => set.size > 0).map(([c]) => c),
    dialogs,
    dialogCalls,
    processCalls,
    external,
    close: async () => {
      vi.unstubAllGlobals();
      await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => undefined);
    },
    tempDir: async (prefix) => { const d = join(root, `${prefix}-${++n}`); await mkdir(d, { recursive: true }); return d; },
    readJson: async <T,>(rel: string) => {
      try { return JSON.parse(await readFile(join(userData, rel), 'utf8')) as T; } catch { return null; }
    },
  };
}

/** A minimal 16-bit mono 44.1 kHz PCM wav, `samples` long, with the samples counting up so each file is distinct. */
export function wav(samples = 0, seed = 0): Buffer {
  const b = Buffer.alloc(44 + samples * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(44100, 24); b.writeUInt32LE(88200, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) b.writeInt16LE((i * 37 + seed * 101) % 30000, 44 + i * 2);
  return b;
}
