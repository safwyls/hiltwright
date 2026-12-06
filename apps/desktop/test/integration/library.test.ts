// Integration: planned sabers and the styles their plans use, from the page's API through the real preload and IPC
// handlers to library.json and looks.json in a temporary data folder.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { LookDef, SaberConfigModel } from '@hiltwright/core';
import type { SaberRecord } from '../../src/shared/api';
import { openBridge, refusal, type Bridge } from './bridge';

let b: Bridge;
beforeAll(async () => { b = await openBridge(); });
afterAll(async () => { await b?.close(); });

/** The model the Armory sends for a new saber: one 132-pixel main blade, no board chosen yet, no presets. */
const starter = (name = 'hiltwright_saber_1', looks: LookDef[] = []): SaberConfigModel => ({
  name, board: 'V2', buttons: 2, prop: 'fett263', presets: [], looks, generator: 'hiltwright test',
  blades: [{ id: 'b1', role: 'main', type: 'pixel', pixels: 132, order: 'GRB', extra: [], leds: [], parallel: 1, wiring: { kind: 'own', dataPin: 'bladePin', powerPins: ['bladePowerPin2', 'bladePowerPin3'] } }],
});

const style = (id: string, code = 'StylePtr<Layers<RgbArg<BASE_COLOR_ARG,Red>>>()'): LookDef => ({
  id, name: `Style ${id}`, source: 'pasted', by: 'Hiltwright test', code, header: null, roles: ['main'], args: [1], preview: '#ff0000', description: '',
});

const onDisk = async () => (await b.readJson<{ sabers: SaberRecord[] }>('library.json'))?.sabers ?? [];
const looksOnDisk = async () => (await b.readJson<{ looks: LookDef[] }>('looks.json'))?.looks ?? [];

describe('a planned saber, end to end', () => {
  it('is created with no board yet, listed with its model, and kept in library.json', async () => {
    const plan = await b.api.library.plan('Ember', starter('hiltwright_ember'));
    expect(plan.name).toBe('Ember');
    expect(plan.planned).toBe(true);
    expect(plan.identity.usbSerial).toBeNull();
    expect(plan.identity.configName).toBeNull();

    const listed = (await b.api.library.list()).find((s) => s.id === plan.id);
    expect(listed?.model?.name).toBe('hiltwright_ember');
    expect(listed?.model?.blades).toHaveLength(1);
    expect(listed?.planned).toBe(true);

    const stored = (await onDisk()).find((s) => s.id === plan.id);
    expect(stored?.name).toBe('Ember');
    expect(stored?.model?.name).toBe('hiltwright_ember');
  });

  it('a rename and a model change are seen by the next list and written to disk', async () => {
    const plan = await b.api.library.plan('Draft', starter('hiltwright_draft'));
    await b.api.library.rename(plan.id, 'Ashla');
    const changed: SaberConfigModel = { ...starter('hiltwright_ashla'), buttons: 1 };
    await b.api.library.update(plan.id, { model: changed });

    const listed = (await b.api.library.list()).find((s) => s.id === plan.id);
    expect(listed?.name).toBe('Ashla');
    expect(listed?.model?.name).toBe('hiltwright_ashla');
    expect(listed?.model?.buttons).toBe(1);

    const stored = (await onDisk()).find((s) => s.id === plan.id);
    expect(stored?.name).toBe('Ashla');
    expect(stored?.model?.buttons).toBe(1);
  });

  it('a removed saber is gone from the list and from disk, and the others stay', async () => {
    const keep = await b.api.library.plan('Keeper', starter('hiltwright_keeper'));
    const gone = await b.api.library.plan('Goner', starter('hiltwright_goner'));
    await b.api.library.remove(gone.id);
    const ids = (await b.api.library.list()).map((s) => s.id);
    expect(ids).toContain(keep.id);
    expect(ids).not.toContain(gone.id);
    expect((await onDisk()).map((s) => s.id)).not.toContain(gone.id);
  });

  it('refuses a plan whose config name breaks the rules, in the problem\'s own words, and stores nothing', async () => {
    const before = await onDisk();
    const said = await refusal(b.api.library.plan('Bad', starter('3 bad name')));
    expect(said).toContain('Config name must be letters, digits and underscores.');
    expect(said).not.toMatch(/invoking remote method/);
    expect(await onDisk()).toEqual(before);
    expect((await b.api.library.list()).some((s) => s.name === 'Bad')).toBe(false);
  });

  it('refuses a plan with no blades, in the problem\'s own words', async () => {
    const before = await onDisk();
    const said = await refusal(b.api.library.plan('Bladeless', { ...starter('hiltwright_bladeless'), blades: [] }));
    expect(said).toContain('At least one blade is needed.');
    expect(await onDisk()).toEqual(before);
  });

  it('refuses to rename a saber that does not exist', async () => {
    const before = await onDisk();
    await expect(b.api.library.rename('0123456789ab', 'Nobody')).rejects.toThrow();
    expect(await onDisk()).toEqual(before);
  });
});

describe('a style used by a plan follows its edits', () => {
  it('an edit reaches the one plan that uses the style, in the list and on disk', async () => {
    const used = style('look_follow');
    await b.api.looks.add(used);
    expect((await looksOnDisk()).map((l) => l.id)).toContain('look_follow');

    const plan = await b.api.library.plan('Follower', starter('hiltwright_follower', [used]));
    const other = await b.api.library.plan('Bystander', starter('hiltwright_bystander'));

    const newCode = 'StylePtr<Layers<RgbArg<BASE_COLOR_ARG,Blue>>>()';
    const res = await b.api.looks.update('look_follow', { ...used, code: newCode });
    expect(res.sabersUpdated).toBe(1);
    expect(res.looks.find((l) => l.id === 'look_follow')?.code).toBe(newCode);

    const listed = await b.api.library.list();
    expect(listed.find((s) => s.id === plan.id)?.model?.looks?.find((l) => l.id === 'look_follow')?.code).toBe(newCode);
    expect(listed.find((s) => s.id === other.id)?.model?.looks).toEqual([]);

    expect((await looksOnDisk()).find((l) => l.id === 'look_follow')?.code).toBe(newCode);
    const stored = (await onDisk()).find((s) => s.id === plan.id);
    expect(stored?.model?.looks?.find((l) => l.id === 'look_follow')?.code).toBe(newCode);
  });

  it('counts every plan holding a copy of the style', async () => {
    const shared = style('look_shared');
    await b.api.looks.add(shared);
    await b.api.library.plan('Twin A', starter('hiltwright_twin_a', [shared]));
    await b.api.library.plan('Twin B', starter('hiltwright_twin_b', [shared]));
    const res = await b.api.looks.update('look_shared', { ...shared, name: 'Shared, renamed' });
    expect(res.sabersUpdated).toBe(2);
  });

  it('a style no saber uses reports 0, and is still saved', async () => {
    const lonely = style('look_lonely');
    await b.api.looks.add(lonely);
    const before = await onDisk();
    const res = await b.api.looks.update('look_lonely', { ...lonely, code: 'StylePtr<Black>()' });
    expect(res.sabersUpdated).toBe(0);
    expect((await looksOnDisk()).find((l) => l.id === 'look_lonely')?.code).toBe('StylePtr<Black>()');
    expect(await onDisk()).toEqual(before);
  });

  it('refuses a style whose id is not a plain name, and stores nothing', async () => {
    const before = await looksOnDisk();
    await expect(b.api.looks.add(style('../not a style'))).rejects.toThrow();
    expect(await looksOnDisk()).toEqual(before);
    expect((await b.api.looks.list()).some((l) => l.id === '../not a style')).toBe(false);
  });
});
