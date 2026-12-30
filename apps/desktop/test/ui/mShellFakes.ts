// Fakes for the shell (appShell.test.tsx) and the website workshop (webApp.test.tsx): page stubs that show the props
// the shell is responsible for and count their mounts, a Board the test controls, and a window.hiltwright with the
// members the shell reads (anything else answers harmlessly, so a hook the shell happens to use does not throw).

import { createElement, useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { vi } from 'vitest';
import type { SaberRecord } from '../../src/shared/api';
import type { Board, BoardInfo } from '../../src/renderer/src/board';
import { draftName, type StyleDraft } from '../../src/renderer/src/styleDraft';
import { saberRecord } from './cardTestFakes';

// ---- page stubs ----

/** Mounts of each stub so far (reset by the tests). */
export const mounts: Record<string, number> = {};
/** Stubs that throw while rendering, by name. */
export const throwing = new Set<string>();
/** The latest props each stub was given. */
export const lastProps: Record<string, Record<string, unknown>> = {};

type AnyProps = Record<string, unknown> & {
  ws?: { saber?: { name?: string } | null } | null;
  board?: { saber?: { name?: string } | null; status?: string } | null;
  mode?: string; touring?: boolean; updates?: unknown; editing?: { id?: string } | null; restored?: StyleDraft | null;
  initialLook?: string | null; show?: { what: string; id: string } | null; inBrowser?: boolean; browser?: { demo?: boolean; handOff?: (sel: unknown, yours: unknown[]) => ReactNode };
  onLeaveGuard?: (g: ((proceed: () => void) => void) | null) => void;
};

/** The leave guard a stub installs: it keeps the proceed function it was handed, for the test to call. */
export const guard = { calls: 0, proceed: null as null | (() => void), stay: undefined as undefined | (() => void) };
export const leaveGuard = (proceed: () => void, stay?: () => void) => { guard.calls++; guard.proceed = proceed; guard.stay = stay; };

function line(label: string, value: unknown) {
  return createElement('p', { key: label }, `${label}: ${value === undefined ? 'undefined' : value === null ? 'null' : String(value)}`);
}

export function stub(name: string) {
  return function Stub(props: AnyProps) {
    if (throwing.has(name)) throw new Error(`${name} broke`);
    lastProps[name] = props;
    useEffect(() => { mounts[name] = (mounts[name] ?? 0) + 1; }, []);
    // A page that can hold navigation clears its guard when it goes, as the real editor does.
    const onLeaveGuard = props.onLeaveGuard;
    useEffect(() => () => { onLeaveGuard?.(null); }, []); // eslint-disable-line react-hooks/exhaustive-deps
    const kids: ReactNode[] = [
      line('saber', props.ws ? props.ws.saber?.name ?? 'none' : props.board?.saber?.name ?? 'none'),
      line('mode', props.mode),
      line('touring', props.touring),
      line('updates', 'updates' in props ? (props.updates ? 'view' : 'none') : undefined),
      line('editing', props.editing?.id ?? null),
      line('restored', props.restored ? draftName(props.restored) : null),
      line('initialLook', props.initialLook),
      line('show', props.show ? `${props.show.what}:${props.show.id}` : props.show),
      line('inBrowser', props.inBrowser),
      line('demo', props.browser?.demo),
      line('board', props.board?.status),
    ];
    if (props.onLeaveGuard) kids.push(createElement('button', { key: 'g', type: 'button', onClick: () => props.onLeaveGuard!(leaveGuard) }, 'Install leave guard'));
    return createElement('section', { 'aria-label': `${name} stub` }, ...kids);
  };
}

/** The website's Styles stub: the style it hands off, and the visitor's own styles. */
export const webLooks = { sel: null as unknown, yours: [] as unknown[] };
export function webLooksStub() {
  const Inner = stub('Looks');
  return function Looks(props: AnyProps & { onEdit: (l: unknown) => void; onNew: () => void; onDemo: (id: string) => void }) {
    const sel = webLooks.sel as { id: string } | null;
    return createElement('div', null,
      createElement(Inner, props),
      sel && props.browser?.handOff ? createElement('div', { role: 'region', 'aria-label': 'Hand-off' }, props.browser.handOff(sel, webLooks.yours)) : null,
      createElement('button', { type: 'button', onClick: () => props.onEdit(sel) }, 'Stub edit'),
      createElement('button', { type: 'button', onClick: () => props.onNew() }, 'Stub new'),
      createElement('button', { type: 'button', onClick: () => props.onDemo(sel?.id ?? '') }, 'Stub demo'));
  };
}

/** A promise the Demo stub waits on (it suspends until the test opens it). */
export const demoGate = { open: true, promise: null as Promise<void> | null, release: () => undefined as void };
export function closeDemoGate() {
  demoGate.open = false;
  demoGate.promise = new Promise<void>((r) => { demoGate.release = () => { demoGate.open = true; r(); }; });
}
export function demoStub() {
  const Inner = stub('Demo');
  return function Demo(props: AnyProps) {
    if (!demoGate.open && demoGate.promise) throw demoGate.promise;
    return createElement(Inner, props);
  };
}

export function resetStubs() {
  for (const k of Object.keys(mounts)) delete mounts[k];
  for (const k of Object.keys(lastProps)) delete lastProps[k];
  throwing.clear();
  guard.calls = 0; guard.proceed = null; guard.stay = undefined;
  demoGate.open = true; demoGate.promise = null;
  webLooks.sel = null; webLooks.yours = [];
}

// ---- the board ----

export type FakeBoard = Board & Record<string, unknown>;

function makeBoard(): FakeBoard {
  const b: Record<string, unknown> = {
    status: 'idle', error: null, portName: null, info: null, saber: null, library: [], libraryLoaded: true, busy: false,
    card: { shared: false, root: null }, cardLostWhileShared: false, plugged: [], switchingTo: null, lines: [], snapshots: [], save: { kind: 'idle' },
    isPresetBlockEnd: (line: string) => line.trim() === 'end',
  };
  b.connect = vi.fn(async () => undefined);
  b.disconnect = vi.fn(async () => undefined);
  b.send = vi.fn(async (command: string) => ({ command, lines: [], events: [], ms: 1, timedOut: false, tagged: false, silent: false }));
  b.identify = vi.fn(async () => b.info);
  b.refreshLibrary = vi.fn(async () => undefined);
  b.refreshPlugged = vi.fn(async () => undefined);
  b.planSaber = vi.fn(async (name: string, model: unknown) => {
    const rec = saberRecord({ name, planned: true, model: model as SaberRecord['model'], identity: { usbSerial: null, configName: null, version: null, prop: null, buttons: null, installed: null, pixelBlades: [], bladeConfig: null } });
    setBoard({ library: [...(b.library as SaberRecord[]), rec] });
    return rec;
  });
  b.renameSaber = vi.fn(async () => undefined);
  b.adoptPlan = vi.fn(async () => null);
  b.switchTo = vi.fn(async () => null);
  b.updateSaber = vi.fn(async () => undefined);
  b.choosePreset = vi.fn(async () => true);
  b.setPresetStyles = vi.fn(async () => true);
  b.editPreset = vi.fn(async () => true);
  b.cardShared = vi.fn(); b.cardGivenBack = vi.fn();
  b.snapshotSaved = vi.fn(async () => undefined);
  b.currentSaber = vi.fn(() => b.saber);
  b.currentPresets = vi.fn(() => (b.info as BoardInfo | null)?.presets ?? []);
  b.currentPresetNow = vi.fn(() => null);
  b.expectAfterInstall = vi.fn();
  b.reachNext = vi.fn(async () => false);
  b.restartSaber = vi.fn(async () => false);
  b.rebootToBootloader = vi.fn(async () => false);
  b.readSnapshot = vi.fn(async () => []);
  b.restoreSnapshot = vi.fn(async () => false);
  b.movePreset = vi.fn(async () => false); b.duplicatePreset = vi.fn(async () => false); b.deletePreset = vi.fn(async () => false);
  return b as FakeBoard;
}

/** The one board object the shell is given; its identity stays the same, its members change. */
export let board: FakeBoard = makeBoard();
let version = 0;
const listeners = new Set<() => void>();

export function resetBoard(patch: Partial<Record<string, unknown>> = {}) {
  board = makeBoard();
  Object.assign(board, patch);
  version++;
}

/** Change the board and re-render whoever uses it (wrap in act). */
export function setBoard(patch: Partial<Record<string, unknown>>) {
  Object.assign(board, patch);
  version++;
  for (const l of [...listeners]) l();
}

export function useFakeBoard(): Board {
  useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => version);
  return board;
}

// ---- window.hiltwright ----

/** A namespace with the given members; any other member is a function answering harmlessly. */
function namespace(name: string, members: Record<string, unknown>): Record<string, unknown> {
  return new Proxy(members, {
    get: (t, prop) => {
      if (typeof prop !== 'string') return undefined;
      if (prop in t) return t[prop];
      const fn = prop.startsWith('on') ? vi.fn(() => () => undefined) : vi.fn(async () => (/^list/.test(prop) ? [] : undefined));
      t[prop] = fn;
      void name;
      return fn;
    },
  });
}

/** The fake window.hiltwright: `members` is namespace → member → value. Unknown namespaces answer harmlessly too. */
export function fakeWindowApi(top: Record<string, unknown>, spaces: Record<string, Record<string, unknown>>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...top };
  for (const [k, v] of Object.entries(spaces)) out[k] = namespace(k, v);
  return new Proxy(out, {
    get: (t, prop) => {
      if (typeof prop !== 'string') return undefined;
      if (!(prop in t)) t[prop] = namespace(prop, {});
      return t[prop];
    },
  });
}

/** A promise and the means to settle it from the test. */
export function deferred<T>() {
  let resolve!: (v: T) => void; let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
