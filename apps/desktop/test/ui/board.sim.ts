/// <reference types="w3c-web-serial" />
// The board-session tests' world: a simulated ProffieOS saber behind a fake Web Serial port, a fake navigator.serial,
// and a fake window.hiltwright with an in-memory saber library and snapshot store. Every saber answer is scheduled with
// setTimeout, so the tests drive time with fake timers.

import { vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { PresetRecord } from '@hiltwright/core';
import type { SaberRecord, SnapshotMeta, CardInfo } from '../../src/shared/api';
import { useBoard, type Board } from '../../src/renderer/src/board';

export const PROFFIE = { usbVendorId: 0x1209, usbProductId: 0x6668 };

const enc = new TextEncoder();
const dec = new TextDecoder();

export function preset(name: string, font: string, track = '', styles = ['builtin 0 1', 'builtin 0 2']): PresetRecord {
  return { name, font, track, styles: [...styles], variation: 0 };
}

export function startingPresets(): PresetRecord[] {
  return [
    preset('Mara Jade Skywalker', 'Mara Jade Skywalker;common', 'Mara Jade Skywalker/tracks/The_Force.wav', ['builtin 0 1', 'builtin 0 2']),
    preset('Valkyrie', 'Valkyrie;common', 'Valkyrie/tracks/battle_cry.wav', ['builtin 1 1', 'builtin 1 2']),
    preset('Preset: 3', 'GeneralPrincess;common', 'tracks/General.wav', ['builtin 2 1', 'builtin 2 2']),
  ];
}

/** A shared log of what the saber was sent (`> cmd`) and what main was asked (`api.ns.fn`), in order. */
export type Log = string[];

/** The read side of the port: chunks queue until a reader asks; the stream can end or fail. */
class FakeReadable {
  private queue: Uint8Array[] = [];
  private waiting: { resolve: (r: ReadableStreamReadResult<Uint8Array>) => void; reject: (e: unknown) => void } | null = null;
  private ended = false;
  private failure: unknown = null;

  push(text: string): void {
    if (this.ended || this.failure) return;
    const bytes = enc.encode(text);
    if (this.waiting) { const w = this.waiting; this.waiting = null; w.resolve({ value: bytes, done: false }); } else this.queue.push(bytes);
  }

  end(): void {
    this.ended = true;
    if (this.waiting) { const w = this.waiting; this.waiting = null; w.resolve({ value: undefined, done: true }); }
  }

  fail(err: unknown): void {
    this.failure = err;
    if (this.waiting) { const w = this.waiting; this.waiting = null; w.reject(err); }
  }

  getReader(): ReadableStreamDefaultReader<Uint8Array> {
    const reader = {
      read: () => {
        if (this.queue.length) return Promise.resolve({ value: this.queue.shift()!, done: false as const });
        if (this.failure) return Promise.reject(this.failure);
        if (this.ended) return Promise.resolve({ value: undefined, done: true as const });
        return new Promise<ReadableStreamReadResult<Uint8Array>>((resolve, reject) => { this.waiting = { resolve, reject }; });
      },
      releaseLock: () => undefined,
      cancel: async () => { if (this.waiting) { const w = this.waiting; this.waiting = null; w.resolve({ value: undefined, done: true }); } },
      closed: Promise.resolve(undefined),
    };
    return reader as unknown as ReadableStreamDefaultReader<Uint8Array>;
  }
}

/**
 * A ProffieOS 7.8 (or, with `os = 8`, an 8.10 that understands `tag| command`) saber. Its state is plain fields the
 * tests set and read. Switches for failure: `silent` (answers nothing), `failOpen` (the port will not open),
 * `refuseWrite` (the port rejects writes), `rejectSets` (set_* answered with Whut?), `ignoreSets` (set_* accepted
 * but nothing changes), `noCard` (cannot read its SD card).
 */
export class SimSaber {
  os: 7 | 8 = 7;
  config = 'config/hote2.h';
  installed = 'Sep 11 2024 17:34:59';
  volume = 1400;
  battery = 3.5;
  current = 0;
  presets: PresetRecord[] = startingPresets();
  fonts = ['Mara Jade Skywalker', 'Valkyrie', 'GeneralPrincess', 'TeensySF'];
  tracks = ['tracks/General.wav', 'Mara Jade Skywalker/tracks/The_Force.wav', 'Valkyrie/tracks/battle_cry.wav', 'tracks/mars.wav'];
  pixelBlades = [140, 2];
  sdShared = false;
  noCard = false;
  on = false;

  silent = false;
  failOpen: string | null = null;
  refuseWrite = false;
  rejectSets = false;
  ignoreSets = false;
  /** get_preset is not understood (older firmware), so the current preset is not known. */
  presetUnknown = false;
  /** Settings this firmware can change while it runs. Null: not built in, so its commands are unknown. */
  dimming: number | null = null;
  clash: number | null = null;
  latency = 5;

  /** Every command line the saber received, in order. */
  sent: string[] = [];
  opens = 0;
  isOpen = false;
  private readable: FakeReadable | null = null;
  readonly port: SerialPort;

  constructor(private log: Log = []) {
    const self = this;
    const port = {
      getInfo: () => ({ ...PROFFIE }),
      open: async (_opts: SerialOptions) => {
        self.opens++;
        if (self.failOpen) { const e = new Error(self.failOpen); e.name = 'NetworkError'; throw e; }
        self.isOpen = true;
        self.readable = new FakeReadable();
      },
      setSignals: async () => undefined,
      getSignals: async () => ({ dataCarrierDetect: false, clearToSend: true, ringIndicator: false, dataSetReady: true }),
      get readable() { return self.isOpen ? self.readable : null; },
      get writable() {
        if (!self.isOpen) return null;
        return {
          getWriter: () => ({
            write: async (bytes: Uint8Array) => {
              if (self.refuseWrite) throw new Error('NetworkError: The device has been lost.');
              self.receive(dec.decode(bytes));
            },
            releaseLock: () => undefined,
            close: async () => undefined,
            ready: Promise.resolve(undefined),
          }),
        };
      },
      close: async () => { self.isOpen = false; self.readable?.end(); },
      forget: async () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      onconnect: null,
      ondisconnect: null,
    };
    this.port = port as unknown as SerialPort;
  }

  /** The cable is pulled: the read stream ends quietly. */
  unplug(): void { this.readable?.end(); this.isOpen = false; }
  /** The read stream fails, as a lost device does. */
  breakLink(): void { this.readable?.fail(new Error('NetworkError: The device has been lost.')); this.isOpen = false; }

  /** Commands sent that change something on the saber. */
  writes(): string[] { return this.sent.filter((c) => /^(set_|duplicate_preset|move_preset|delete_preset|on$|off$|clash$)/.test(c)); }

  private emit(text: string): void {
    if (this.silent || !text) return;
    const r = this.readable;
    setTimeout(() => r?.push(text), this.latency);
  }

  private block(p: PresetRecord): string {
    return `FONT=${p.font}\nTRACK=${p.track}\n${p.styles.map((s, i) => `STYLE${i + 1}=${s}\n`).join('')}NAME=${p.name}\nVARIATION=${p.variation}\n`;
  }

  receive(text: string): void {
    for (const raw of text.split('\n')) {
      const cmd = raw.replace(/\r$/, '').trim();
      if (!cmd) continue;
      this.sent.push(cmd);
      this.log.push(`> ${cmd}`);
      const tagged = /^([A-Za-z0-9_]+)\| ?(.*)$/.exec(cmd);
      if (tagged) {
        const [, tag, inner] = tagged;
        if (this.os === 7) { this.emit(`Whut? :${tag}|\r\n`); continue; }
        const body = this.answer(inner);
        if (body === null) { this.emit(`Whut? :${tag}|\r\n`); continue; }
        // STDERR-ish chatter (noise) is untagged; the answer's own lines carry the tag.
        const lines = body.split('\n').map((l) => l.replace(/\r$/, '')).filter((l) => l !== '');
        this.emit(lines.map((l, i) => `${i + 1},${l.length},${tag}|${l}\n`).join(''));
        continue;
      }
      const body = this.answer(cmd);
      this.emit(body === null ? `Whut? :${cmd.split(' ')[0]}\r\n` : body);
    }
  }

  /** The saber's answer to one command, or null for an unknown command. */
  private answer(cmd: string): string | null {
    const [word, ...rest] = cmd.split(' ');
    const arg = rest.join(' ');
    const cur = this.presets[this.current];
    const noCard = 'Failed to mount SD card.\r\n';
    switch (word) {
      case 'version':
        return this.os === 7
          ? `v7.8\n${this.config}\nprop: SaberSF24Buttons\nbuttons: 2\ninstalled: ${this.installed}\n`
          : `v8.10 hiltwright ce12a06\n${this.config}\nprop: SaberFett263Buttons\nbuttons: 2\ninstalled: ${this.installed}\n`;
      case 'battery': return `Battery voltage: ${this.battery.toFixed(2)}\r\n`;
      case 'battery_voltage': return this.os === 8 ? `${this.battery.toFixed(2)}\n` : null;
      case 'get_volume': return `${this.volume}\r\n`;
      case 'set_volume': this.volume = Number(arg); return '';
      case 'get_blade_dimming': return this.dimming === null ? null : `${this.dimming}\r\n`;
      case 'set_blade_dimming': if (this.dimming === null) return null; this.dimming = Number(arg); return '';
      case 'get_clash_threshold': return this.clash === null ? null : `${this.clash.toFixed(2)}\r\n`;
      case 'set_clash_threshold': if (this.clash === null) return null; this.clash = Number(arg); return '';
      case 'on': this.on = true; return '';
      case 'off': this.on = false; return '';
      case 'clash': return '';
      case 'get_preset': return this.presetUnknown ? null : `${this.current}\r\n`;
      case 'get_on': return this.on ? '1\r\n' : '0\r\n';
      case 'get_variation': return '0\r\n';
      case 'list_presets': return this.presets.map((p) => this.block(p)).join('');
      case 'show_current_preset': return cur ? this.block(cur) : '';
      case 'list_fonts': return this.noCard ? noCard : `${this.fonts.map((f) => `${f}\r\n`).join('')}Unmounting SD Card.\r\n`;
      case 'list_tracks': return this.noCard ? noCard : this.tracks.map((t) => `${t}\n`).join('');
      case 'sd':
        if (arg === '1') this.sdShared = true;
        else if (arg === '0') this.sdShared = false;
        return `SD Access ${this.sdShared ? 'ON' : 'OFF'}\r\n`;
      case 'scanid':
        return `blade = 0\n${this.pixelBlades.map((n) => `WS2811 Blade with ${n} leds.\r\n`).join('')}Style RAM = 480\nBattery voltage: ${this.battery.toFixed(2)}\r\n`;
      case 'id': return this.os === 7 ? 'ID: 916.00\r\n' : null;
      case 'set_preset': {
        const n = Number(arg);
        if (Number.isInteger(n) && n >= 0 && n < this.presets.length) this.current = n;
        return `Style RAM = 480\nScanning sound font: ${this.presets[this.current]?.font.split(';')[0] ?? ''} done\r\nDISPLAY: Preset: ${this.current + 1}\n`;
      }
      case 'duplicate_preset': case 'move_preset': case 'delete_preset': {
        if (this.noCard) return noCard;
        if (this.rejectSets) return null;
        if (this.ignoreSets || !cur) return '';
        const pos = Number(arg);
        if (word === 'duplicate_preset') { this.presets.splice(pos, 0, { ...cur, styles: [...cur.styles] }); this.current = pos; }
        else if (word === 'move_preset') { this.presets.splice(this.current, 1); this.presets.splice(pos, 0, cur); this.current = pos; }
        else { this.presets.splice(this.current, 1); this.current = Math.min(this.current, this.presets.length - 1); }
        return 'Creating file presets.tmp iteration = 2\r\n';
      }
      default: break;
    }
    const style = /^set_style(\d+)$/.exec(word);
    if (word === 'set_font' || word === 'set_track' || word === 'set_name' || style) {
      if (this.noCard) return noCard;
      if (this.rejectSets) return null;
      if (!this.ignoreSets && cur) {
        if (word === 'set_font') cur.font = arg;
        else if (word === 'set_track') cur.track = arg;
        else if (word === 'set_name') cur.name = arg;
        else cur.styles[Number(style![1]) - 1] = arg;
      }
      return 'Creating file presets.tmp iteration = 2\r\n';
    }
    return null;
  }
}

/** navigator.serial with the ports already granted, and what requestPort does. */
export function installSerial(granted: SerialPort[], request: () => Promise<SerialPort> = () => Promise.reject(new DOMException('No port selected by the user.', 'NotFoundError'))) {
  const calls = { getPorts: 0, requestPort: 0 };
  const serial = {
    getPorts: async () => { calls.getPorts++; return [...granted]; },
    requestPort: async (_o?: SerialPortRequestOptions) => { calls.requestPort++; return request(); },
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    onconnect: null,
    ondisconnect: null,
  };
  Object.defineProperty(navigator, 'serial', { value: serial, configurable: true, writable: true });
  return { serial, calls, granted };
}

export function removeSerial(): void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  delete (navigator as any).serial;
}

export interface FakeMain {
  /** Every call, as `ns.fn` with its arguments. */
  calls: { name: string; args: unknown[] }[];
  callsTo(name: string): unknown[][];
  library: SaberRecord[];
  snapshots: Map<string, { meta: SnapshotMeta; presets: PresetRecord[] }[]>;
  cards: CardInfo[];
  boardAccess: boolean;
  serials: string[];
  holders: string[];
  /** Names of methods the hook called that the fake does not model (answered with undefined). */
  unknown: Set<string>;
  api: unknown;
}

/** window.hiltwright, with an in-memory saber library and snapshot store. Anything else answers undefined. */
export function installMain(log: Log = []): FakeMain {
  const m: FakeMain = {
    calls: [],
    callsTo: (name) => m.calls.filter((c) => c.name === name).map((c) => c.args),
    library: [],
    snapshots: new Map(),
    cards: [],
    boardAccess: true,
    serials: ['SERIAL1'],
    holders: [],
    unknown: new Set(),
    api: null,
  };
  let seq = 0;
  let snapSeq = 0;
  const now = () => new Date().toISOString();
  const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
  const find = (id: string) => {
    const r = m.library.find((s) => s.id === id);
    if (!r) throw new Error(`No saber ${id}`);
    return r;
  };

  const known: Record<string, Record<string, (...a: never[]) => unknown>> = {
    app: {
      boardAccess: async () => m.boardAccess,
      pageCrash: async () => null,
      storeProblems: async () => [],
      userDataPath: async () => 'C:/fake-user-data',
    },
    usb: {
      proffieSerials: async () => [...m.serials],
      proffieBoards: async () => m.serials.map((serial, i) => ({ serial, port: `COM${5 + i}` })),
      wantSerial: async () => 1,
      portHolders: async () => [...m.holders],
    },
    library: {
      list: async () => clone(m.library),
      upsert: async (input: { identity: SaberRecord['identity']; presets: PresetRecord[]; fonts: string[]; tracks: string[]; name?: string; cardMissing?: boolean }) => {
        let rec = m.library.find((s) => !s.planned && s.identity.usbSerial && s.identity.usbSerial === input.identity.usbSerial);
        if (!rec) {
          rec = { id: `saber-${++seq}`, name: input.name ?? `Saber ${seq}`, identity: clone(input.identity), firstSeen: now(), lastSeen: now(), presets: [], fonts: [], tracks: [] };
          m.library.push(rec);
        }
        rec.identity = clone(input.identity);
        rec.lastSeen = now();
        if (!input.cardMissing) { rec.presets = clone(input.presets); rec.fonts = [...input.fonts]; rec.tracks = [...input.tracks]; }
        return clone(rec);
      },
      update: async (id: string, patch: Record<string, unknown>) => {
        const rec = find(id);
        for (const [k, v] of Object.entries(patch)) {
          if (v === null) delete (rec as unknown as Record<string, unknown>)[k];
          else (rec as unknown as Record<string, unknown>)[k] = clone(v);
        }
        return clone(rec);
      },
      rename: async (id: string, name: string) => { const rec = find(id); rec.name = name; return clone(rec); },
      remove: async (id: string) => { m.library = m.library.filter((s) => s.id !== id); },
      plan: async (name: string, model: unknown) => {
        const rec: SaberRecord = { id: `plan-${++seq}`, name, identity: { usbSerial: null, configName: null, version: null, prop: null, buttons: null, installed: null, pixelBlades: [], bladeConfig: null }, firstSeen: now(), lastSeen: now(), presets: [], fonts: [], tracks: [], planned: true, model: clone(model) as SaberRecord['model'] };
        m.library.push(rec);
        return clone(rec);
      },
      adopt: async (plannedId: string, targetId: string) => {
        const plan = find(plannedId);
        const target = find(targetId);
        target.model = clone(plan.model);
        m.library = m.library.filter((s) => s.id !== plannedId);
        return clone(target);
      },
      noteBootloader: async (id: string) => clone(find(id)),
      linkCard: async (id: string) => clone(find(id)),
      unlinkCard: async (id: string) => clone(find(id)),
    },
    snapshots: {
      list: async (saberId: string) => (m.snapshots.get(saberId) ?? []).map((s) => clone(s.meta)).reverse(),
      save: async (saberId: string, label: string, presets: PresetRecord[]) => {
        const meta: SnapshotMeta = { file: `snap-${++snapSeq}.txt`, at: now(), label, presets: presets.length, complete: true };
        const list = m.snapshots.get(saberId) ?? [];
        list.push({ meta, presets: clone(presets) });
        m.snapshots.set(saberId, list);
        return clone(meta);
      },
      read: async (saberId: string, file: string) => {
        const s = (m.snapshots.get(saberId) ?? []).find((x) => x.meta.file === file);
        if (!s) throw new Error(`No snapshot ${file}`);
        return clone(s.presets);
      },
    },
    sd: {
      locate: async () => clone(m.cards),
      look: async () => ({ answered: true, cards: clone(m.cards), ms: 1 }),
      mounted: async () => m.cards.map((c) => ({ root: c.root, volumeId: null })),
      eject: async () => ({ ok: true, detail: 'ejected' }),
    },
    support: { save: async () => ({ file: 'support.txt' }) },
    drafts: { put: async () => undefined, get: async () => null, clear: async () => undefined },
    tour: { setActive: async (on: boolean) => on },
  };

  const namespace = (ns: string) => new Proxy({}, {
    get(_t, fn: string | symbol) {
      if (typeof fn === 'symbol') return undefined;
      return (...args: unknown[]) => {
        const name = `${ns}.${fn}`;
        m.calls.push({ name, args });
        log.push(`api ${name}`);
        const impl = known[ns]?.[fn];
        if (impl) return (impl as (...a: unknown[]) => unknown)(...args);
        m.unknown.add(name);
        // Subscriptions hand back an unsubscribe; anything else is an async answer of nothing.
        if (/^on[A-Z]/.test(fn)) return () => undefined;
        return Promise.resolve(undefined);
      };
    },
  });
  const api = new Proxy({ appVersion: '0.0.0-test', platform: 'win32', theme: { initial: 'default', set: async (id: string) => id } } as Record<string, unknown>, {
    get(target, ns: string | symbol) {
      if (typeof ns === 'symbol') return undefined;
      if (ns in target) return target[ns];
      if (/^on[A-Z]/.test(ns)) return () => () => undefined;
      return namespace(ns);
    },
  });
  m.api = api;
  Object.defineProperty(window, 'hiltwright', { value: api, configurable: true, writable: true });
  return m;
}

// ---------- Driving the hook under fake timers ----------

/** Let `ms` of (fake) time pass, with React's updates flushed. */
export async function tick(ms = 50): Promise<void> {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

/** Let time pass until `cond` holds; fail with `what` if it does not within `maxMs` of fake time. */
export async function until(cond: () => boolean, what: string, maxMs = 90_000): Promise<void> {
  for (let t = 0; t <= maxMs; t += 50) {
    if (cond()) return;
    await tick(50);
  }
  throw new Error(`Timed out waiting for ${what}`);
}

/** Start a call on the hook inside act, then let time pass until it settles; returns its value or throws its error. */
export async function run<T>(fn: () => Promise<T>, maxMs = 90_000): Promise<T> {
  let state: { ok: true; v: T } | { ok: false; e: unknown } | null = null;
  await act(async () => {
    fn().then((v) => { state = { ok: true, v }; }, (e) => { state = { ok: false, e }; });
  });
  await until(() => state !== null, 'the call to settle', maxMs);
  const s = state as unknown as { ok: true; v: T } | { ok: false; e: unknown };
  if (!s.ok) throw s.e;
  return s.v;
}

/** Start a call inside act and hand back its promise without waiting (for calls made back to back). */
export async function start<T>(fn: () => Promise<T>): Promise<{ promise: Promise<T> }> {
  let p!: Promise<T>;
  await act(async () => { p = fn(); p.catch(() => undefined); });
  return { promise: p };
}

/** Wait (in fake time) for a promise started earlier. */
export async function settle<T>(p: Promise<T>, maxMs = 90_000): Promise<T> {
  return run(() => p, maxMs);
}

export interface World {
  log: Log;
  main: FakeMain;
  saber: SimSaber;
  serial: ReturnType<typeof installSerial>;
  hook: { current: Board };
  /** Every status the hook rendered with, in order, repeats dropped. */
  statuses: string[];
  unmount: () => void;
}

export interface WorldOptions {
  /** Set up the saber and main before the hook mounts. */
  configure?: (saber: SimSaber, main: FakeMain) => void;
  /** Whether the saber's port is already granted (default true). */
  granted?: boolean;
}

/** Mount useBoard against a simulated saber, and wait until it has read the saber list. */
export async function mount(opts: WorldOptions = {}): Promise<World> {
  const log: Log = [];
  const main = installMain(log);
  const saber = new SimSaber(log);
  opts.configure?.(saber, main);
  const serial = installSerial(opts.granted === false ? [] : [saber.port]);
  const statuses: string[] = [];
  const { result, unmount } = renderHook(() => {
    const b = useBoard();
    if (statuses.at(-1) !== b.status) statuses.push(b.status);
    return b;
  });
  await until(() => result.current.libraryLoaded, 'the saber list to load', 5000);
  return { log, main, saber, serial, hook: result, statuses, unmount };
}

/** Mount and connect: the saber has been read and the hook says 'connected'. */
export async function connected(opts: WorldOptions = {}): Promise<World> {
  const w = await mount(opts);
  await run(() => w.hook.current.connect(true));
  await until(() => w.hook.current.status === 'connected', 'the saber to be connected');
  return w;
}
