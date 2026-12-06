// Integration: the bridge itself. The real preload and the real registerIpc() agree with each other and with the tour
// guard, events from main reach the page's subscriptions, and a run of the bridge stays inside its test folder:
// no process run, no page opened in the browser, no data folder but the temporary one.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import type { JobEvent } from '../../src/shared/api';
import { insideFolder } from '../../src/main/paths';
import { TOUR_ALLOWED, TOUR_BLOCKED } from '../../src/main/tourGuard';
import { openBridge, type Bridge } from './bridge';

let b: Bridge;
beforeAll(async () => { b = await openBridge(); });
afterAll(async () => { await b?.close(); });

describe('the bridge', () => {
  it('tells the page a data folder inside the test folder, never the owner\'s', async () => {
    const said = await b.api.app.userDataPath();
    expect(said).toBe(b.userData);
    expect(insideFolder(join(process.env.APPDATA ?? '', 'Hiltwright'), said)).toBe(false);
    const status = await b.api.fontLibrary.status();
    expect(insideFolder(b.userData, status.root)).toBe(true);
    expect(status.isDefault).toBe(true);
  });

  it('every request main answers is placed by the tour guard, so none slips past it', () => {
    const unplaced = [...b.handlers.keys()].filter((c) => !TOUR_ALLOWED.has(c) && !TOUR_BLOCKED.has(c));
    expect(unplaced).toEqual([]);
    expect(b.handlers.size).toBeGreaterThan(50);
  });

  it('a job event sent by main reaches the page\'s subscription until it is dropped', () => {
    const before = new Set(b.pageChannels());
    const heard: JobEvent[] = [];
    const off = b.api.onJobEvent((e) => heard.push(e));
    const added = b.pageChannels().filter((c) => !before.has(c));
    expect(added).toHaveLength(1);
    const event: JobEvent = { job: 'build', line: 'Compiling…', at: 1 };
    b.emit(added[0], event);
    expect(heard).toEqual([event]);
    off();
    b.emit(added[0], { ...event, at: 2 });
    expect(heard).toHaveLength(1);
    expect(b.pageChannels()).not.toContain(added[0]);
  });

  it('a request the page makes reaches main with copies of its arguments, not the page\'s own objects', async () => {
    const bank = { id: 'bank_copy', name: 'Copy', updated: '2026-12-01T00:00:00.000Z', presets: [] as { name: string; font: string; track: string; looks: Record<string, string> }[] };
    const saved = await b.api.banks.save(bank);
    bank.name = 'Changed on the page afterwards';
    expect((await b.api.banks.list()).find((x) => x.id === 'bank_copy')?.name).toBe('Copy');
    expect(saved.find((x) => x.id === 'bank_copy')).not.toBe(bank);
  });

  it('asks for no drive list or USB query, and opens nothing in the browser, while it reads and writes', async () => {
    await b.api.sd.locate();
    await b.api.sd.mounted();
    await b.api.library.list();
    await b.api.fontLibrary.list();
    await b.api.packs.list();
    expect(await b.api.app.boardAccess()).toBe(false);
    // The toolchain folder's ownership check (a read of its permissions, toolchain.ts) is the one process main asks
    // for here; the harness refuses it like any other. Nothing else may run.
    expect(b.processCalls.filter((c) => !/GetAccessControl/.test(c))).toEqual([]);
    expect(b.external).toEqual([]);
  });
});
