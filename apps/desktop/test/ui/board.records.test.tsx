// @vitest-environment jsdom
// The saber session (useBoard), its snapshots and its saber records, against a simulated ProffieOS saber
// (board.sim.ts) and an in-memory saber library: reading and restoring snapshots, and updating, renaming, planning and
// adopting saber records.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
import { planRestore, type SaberConfigModel } from '@hiltwright/core';
import type { SnapshotMeta } from '../../src/shared/api';
import { connected, mount, run, startingPresets, tick } from './board.sim';

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const model = { name: 'hiltwright_ahsoka', board: 'V2', buttons: 2, prop: 'fett263', blades: [], presets: [], looks: [], generator: 'test' } as unknown as SaberConfigModel;

describe('readSnapshot', () => {
  it('throws when no saber is connected', async () => {
    const w = await mount();
    const meta: SnapshotMeta = { file: 'snap-1.txt', at: 'x', label: 'Connected', presets: 3, complete: true };
    await expect(run(() => w.hook.current.readSnapshot(meta))).rejects.toThrow();
    expect(w.main.callsTo('snapshots.read')).toEqual([]);
  });

  it('throws for a snapshot cut short', async () => {
    const w = await connected();
    const meta = { ...w.hook.current.snapshots[0], complete: false };
    await expect(run(() => w.hook.current.readSnapshot(meta))).rejects.toThrow();
  });

  it("returns the presets main reads from the connected saber's snapshot", async () => {
    const w = await connected();
    const id = w.hook.current.saber!.id;
    const meta = w.main.snapshots.get(id)![0].meta;
    expect(await run(() => w.hook.current.readSnapshot(meta))).toEqual(startingPresets());
    expect(w.main.callsTo('snapshots.read')).toEqual([[id, meta.file]]);
  });
});

describe('snapshots', () => {
  it("lists the connected saber's snapshots, the Connected one among them", async () => {
    const w = await connected();
    expect(w.hook.current.snapshots.map((s) => s.label)).toContain('Connected');
  });
});

describe('restoreSnapshot', () => {
  it('refuses a snapshot cut short: resolves false, save says it failed, and nothing is sent', async () => {
    const w = await connected();
    const meta = { ...w.hook.current.snapshots[0], complete: false };
    const plan = planRestore([startingPresets()[1], startingPresets()[0], startingPresets()[2]], startingPresets());
    const sent = w.saber.sent.length;
    expect(await run(() => w.hook.current.restoreSnapshot(meta, 'list', plan))).toBe(false);
    await tick(1000);
    expect(w.saber.sent.slice(sent)).toEqual([]);
    expect(w.hook.current.save).toMatchObject({ kind: 'failed' });
    expect((w.hook.current.save as { error?: string }).error).toBeTruthy();
  });
});

describe('saber records', () => {
  it('updateSaber with no id updates the connected saber, then reads the list again', async () => {
    const w = await connected();
    const id = w.hook.current.saber!.id;
    const listsBefore = w.main.callsTo('library.list').length;
    await run(() => w.hook.current.updateSaber({ model }));
    expect(w.main.callsTo('library.update')).toContainEqual([id, { model }]);
    expect(w.main.callsTo('library.list').length).toBeGreaterThan(listsBefore);
    const updateAt = w.log.lastIndexOf('api library.update');
    expect(w.log.lastIndexOf('api library.list')).toBeGreaterThan(updateAt);
    expect(w.hook.current.library.find((s) => s.id === id)?.model).toEqual(model);
  });

  it('updateSaber with an id updates that saber', async () => {
    const w = await connected();
    const other = await run(() => w.hook.current.planSaber('Ahsoka', model));
    await run(() => w.hook.current.updateSaber({ firmware: null }, other.id));
    expect(w.main.callsTo('library.update')).toContainEqual([other.id, { firmware: null }]);
  });

  it('renameSaber renames the connected saber in the library', async () => {
    const w = await connected();
    const id = w.hook.current.saber!.id;
    await run(() => w.hook.current.renameSaber('Ahsoka'));
    expect(w.main.callsTo('library.rename')).toEqual([[id, 'Ahsoka']]);
    expect(w.main.library.find((s) => s.id === id)?.name).toBe('Ahsoka');
  });

  it('planSaber asks the library for a planned saber with the name and model', async () => {
    const w = await mount();
    const rec = await run(() => w.hook.current.planSaber('Ahsoka', model));
    expect(w.main.callsTo('library.plan')).toEqual([['Ahsoka', model]]);
    expect(rec.planned).toBe(true);
    expect(rec.name).toBe('Ahsoka');
  });

  it("adoptPlan hands the plan to the connected saber and makes the result the connected saber's record", async () => {
    const w = await connected();
    const id = w.hook.current.saber!.id;
    const plan = await run(() => w.hook.current.planSaber('Ahsoka', model));
    const rec = await run(() => w.hook.current.adoptPlan(plan.id));
    expect(w.main.callsTo('library.adopt')).toEqual([[plan.id, id]]);
    expect(rec?.id).toBe(id);
    expect(w.hook.current.saber?.id).toBe(id);
    expect(w.hook.current.saber?.model).toEqual(model);
  });

  it('adoptPlan with no saber connected resolves null', async () => {
    const w = await mount();
    const plan = await run(() => w.hook.current.planSaber('Ahsoka', model));
    expect(await run(() => w.hook.current.adoptPlan(plan.id))).toBeNull();
    expect(w.main.callsTo('library.adopt')).toEqual([]);
  });
});
