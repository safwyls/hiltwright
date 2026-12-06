// Integration: preset banks and presets snapshots across the bridge, from the page's API to banks.json and the
// snapshot files under <userData>/sabers/<id>/snapshots.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { PresetBank, PresetRecord, SaberConfigModel } from '@hiltwright/core';
import { openBridge, refusal, type Bridge } from './bridge';

let b: Bridge;
beforeAll(async () => { b = await openBridge(); });
afterAll(async () => { await b?.close(); });

const bank = (id: string, name: string): PresetBank => ({
  id, name, updated: '2026-12-01T10:00:00.000Z',
  presets: [
    { name: 'Red', font: 'Kylo', track: 'tracks/theme.wav', looks: { main: 'hw_fire' } },
    { name: 'Blue', font: 'Vader;common', track: '', looks: {} },
  ],
});

const banksOnDisk = async () => (await b.readJson<{ banks: PresetBank[] }>('banks.json'))?.banks ?? [];

describe('preset banks', () => {
  it('a saved bank is listed and written to banks.json', async () => {
    const saved = await b.api.banks.save(bank('bank_kylo', 'Kylo sets'));
    expect(saved.map((x) => x.id)).toContain('bank_kylo');
    const listed = await b.api.banks.list();
    expect(listed.find((x) => x.id === 'bank_kylo')).toEqual(bank('bank_kylo', 'Kylo sets'));
    expect((await banksOnDisk()).find((x) => x.id === 'bank_kylo')).toEqual(bank('bank_kylo', 'Kylo sets'));
  });

  it('saving a bank with the same id replaces it in its place', async () => {
    await b.api.banks.save(bank('bank_first', 'First'));
    await b.api.banks.save(bank('bank_second', 'Second'));
    await b.api.banks.save(bank('bank_first', 'First, renamed'));
    const ids = (await b.api.banks.list()).map((x) => x.id);
    expect(ids.indexOf('bank_first')).toBeLessThan(ids.indexOf('bank_second'));
    expect(ids.filter((x) => x === 'bank_first')).toHaveLength(1);
    expect((await banksOnDisk()).find((x) => x.id === 'bank_first')?.name).toBe('First, renamed');
  });

  it('a removed bank is gone from the list and from disk', async () => {
    await b.api.banks.save(bank('bank_gone', 'Gone'));
    const after = await b.api.banks.remove('bank_gone');
    expect(after.map((x) => x.id)).not.toContain('bank_gone');
    expect((await b.api.banks.list()).map((x) => x.id)).not.toContain('bank_gone');
    expect((await banksOnDisk()).map((x) => x.id)).not.toContain('bank_gone');
  });

  it('refuses a bank with no preset list, and stores nothing', async () => {
    const before = await banksOnDisk();
    const malformed = { id: 'bank_broken', name: 'Broken', updated: '2026-12-01T10:00:00.000Z' } as unknown as PresetBank;
    await expect(b.api.banks.save(malformed)).rejects.toThrow();
    expect(await banksOnDisk()).toEqual(before);
    expect((await b.api.banks.list()).map((x) => x.id)).not.toContain('bank_broken');
  });

  it('refuses a bank whose presets are not presets, and stores nothing', async () => {
    const before = await banksOnDisk();
    const malformed = { ...bank('bank_badpresets', 'Bad presets'), presets: [{ name: 3, font: null }] } as unknown as PresetBank;
    await expect(b.api.banks.save(malformed)).rejects.toThrow();
    expect(await banksOnDisk()).toEqual(before);
  });

  it('refuses something that is not a bank at all', async () => {
    const before = await banksOnDisk();
    await expect(b.api.banks.save('bank_text' as unknown as PresetBank)).rejects.toThrow();
    expect(await banksOnDisk()).toEqual(before);
  });
});

const starter = (name: string): SaberConfigModel => ({
  name, board: 'V2', buttons: 2, prop: 'fett263', presets: [], looks: [], generator: 'hiltwright test',
  blades: [{ id: 'b1', role: 'main', type: 'pixel', pixels: 132, order: 'GRB', extra: [], leds: [], parallel: 1, wiring: { kind: 'own', dataPin: 'bladePin', powerPins: ['bladePowerPin2', 'bladePowerPin3'] } }],
});

const presets: PresetRecord[] = [
  { name: 'Kylo', font: 'Kylo;common', track: 'tracks/kylo.wav', styles: ['builtin 0 1', 'builtin 0 2'], variation: 0 },
  { name: 'Vader', font: 'Vader;common', track: '', styles: ['builtin 1 1', 'builtin 1 2'], variation: 12 },
];

describe('presets snapshots', () => {
  it('a saved snapshot is listed whole with its label, and reads back as the same presets', async () => {
    const saber = await b.api.library.plan('Snapper', starter('hiltwright_snapper'));
    const meta = await b.api.snapshots.save(saber.id, 'Before the con', presets);
    expect(meta).toMatchObject({ label: 'Before the con', presets: 2, complete: true });

    const listed = await b.api.snapshots.list(saber.id);
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ file: meta.file, label: 'Before the con', presets: 2, complete: true });

    expect(await b.api.snapshots.read(saber.id, meta.file)).toEqual(presets);

    const dir = join(b.userData, 'sabers', saber.id, 'snapshots');
    expect(await readdir(dir)).toEqual([meta.file]);
    const text = await readFile(join(dir, meta.file), 'utf8');
    expect(text).toContain('Before the con');
    expect(text).toMatch(/(^|\n)end\s*$/);
  });

  it('lists the newest snapshot first', async () => {
    const saber = await b.api.library.plan('Twice', starter('hiltwright_twice'));
    const first = await b.api.snapshots.save(saber.id, 'First', presets);
    await new Promise((r) => setTimeout(r, 5));
    const second = await b.api.snapshots.save(saber.id, 'Second', presets.slice(0, 1));
    expect((await b.api.snapshots.list(saber.id)).map((m) => m.file)).toEqual([second.file, first.file]);
    expect(await b.api.snapshots.read(saber.id, second.file)).toEqual(presets.slice(0, 1));
  });

  it('a saber with no snapshots lists none', async () => {
    const saber = await b.api.library.plan('Fresh', starter('hiltwright_fresh'));
    expect(await b.api.snapshots.list(saber.id)).toEqual([]);
  });

  it('refuses to read a snapshot named by a path that climbs out of its folder', async () => {
    const saber = await b.api.library.plan('Climber', starter('hiltwright_climber'));
    await b.api.snapshots.save(saber.id, 'Real', presets);
    const said = await refusal(b.api.snapshots.read(saber.id, '../../../library.json'));
    expect(said).not.toBe('');
  });

  it('refuses a saber id that is a path, and writes nothing outside the data folder', async () => {
    await expect(b.api.snapshots.save('../escape', 'Nope', presets)).rejects.toThrow();
    expect(await readdir(b.root)).not.toContain('escape');
  });
});
