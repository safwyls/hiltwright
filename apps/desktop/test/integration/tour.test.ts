// Integration: the guided tour blocks every write across the bridge. While the page says the tour is running, main
// refuses requests that would change the saber library, styles, preset sets, fonts or a card, and nothing on disk
// changes; requests that only read still answer. Once the tour ends, writes work again.

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { LookDef, PresetBank, SaberConfigModel } from '@hiltwright/core';
import { TOUR_REFUSAL } from '../../src/main/tourGuard';
import { openBridge, refusal, wav, type Bridge } from './bridge';

let b: Bridge;
beforeAll(async () => { b = await openBridge(); });
afterEach(async () => { await b.api.tour.setActive(false); });
afterAll(async () => { await b?.close(); });

const starter = (name: string): SaberConfigModel => ({
  name, board: 'V2', buttons: 2, prop: 'fett263', presets: [], looks: [], generator: 'hiltwright test',
  blades: [{ id: 'b1', role: 'main', type: 'pixel', pixels: 132, order: 'GRB', extra: [], leds: [], parallel: 1, wiring: { kind: 'own', dataPin: 'bladePin', powerPins: ['bladePowerPin2', 'bladePowerPin3'] } }],
});
const style = (id: string): LookDef => ({ id, name: id, source: 'pasted', by: 'test', code: 'StylePtr<Red>()', header: null, roles: ['main'], args: [], preview: '#ff0000', description: '' });
const bank = (id: string): PresetBank => ({ id, name: id, updated: '2026-12-01T00:00:00.000Z', presets: [{ name: 'One', font: 'Kylo', track: '', looks: {} }] });

/** Every file under `dir` with its bytes, to tell whether anything changed. */
async function contents(dir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const rel of (await readdir(dir, { recursive: true })).map(String).sort()) {
    const p = join(dir, rel);
    // The run log and the store backups are not the owner's data; everything else is compared.
    if (/^logs[\\/]/.test(rel)) continue;
    if ((await stat(p)).isFile()) out[rel] = (await readFile(p)).toString('base64');
  }
  return out;
}

/** A font folder on this computer with the core sounds. */
async function fontSource(name: string): Promise<string> {
  const dir = join(await b.tempDir('src'), name);
  await mkdir(dir, { recursive: true });
  for (const [n, s] of [['hum01.wav', 1], ['out01.wav', 2], ['in01.wav', 3], ['clsh01.wav', 4]] as const) await writeFile(join(dir, n), wav(10, s));
  return dir;
}

async function cardWithVader(): Promise<string> {
  const root = await b.tempDir('card');
  await mkdir(join(root, 'Vader'));
  await writeFile(join(root, 'Vader', 'hum01.wav'), wav(5, 9));
  process.env.HILTWRIGHT_SD_ROOT = root;
  return root;
}

describe('the guided tour blocks writes everywhere', () => {
  it('refuses a rename, a bank, a style and a copy onto the card, and nothing on disk changes', async () => {
    const saber = await b.api.library.plan('Before tour', starter('hiltwright_before_tour'));
    b.dialogs.open.push({ canceled: false, filePaths: [await fontSource('TourFont')] });
    expect((await b.api.fontLibrary.addFolder())?.added).toEqual(['TourFont']);
    const root = await cardWithVader();
    const card = (await b.api.sd.locate()).find((c) => c.root === root)!;
    expect(card).toBeDefined();

    const dataBefore = await contents(b.userData);
    const cardBefore = await contents(root);

    expect(await b.api.tour.setActive(true)).toBe(true);
    expect(await refusal(b.api.library.rename(saber.id, 'During tour'))).toBe(TOUR_REFUSAL);
    expect(await refusal(b.api.banks.save(bank('bank_tour')))).toBe(TOUR_REFUSAL);
    expect(await refusal(b.api.looks.add(style('look_tour')))).toBe(TOUR_REFUSAL);
    expect(await refusal(b.api.fontLibrary.copyToCard('TourFont', root, false, card.volumeId))).toBe(TOUR_REFUSAL);

    expect(await contents(b.userData)).toEqual(dataBefore);
    expect(await contents(root)).toEqual(cardBefore);
  });

  it('refuses the other writes too: a new plan, a removal, a snapshot, a style edit and a pack copy', async () => {
    const saber = await b.api.library.plan('Kept', starter('hiltwright_kept'));
    await b.api.banks.save(bank('bank_kept'));
    await b.api.looks.add(style('look_kept'));
    const dataBefore = await contents(b.userData);

    await b.api.tour.setActive(true);
    expect(await refusal(b.api.library.plan('Tour plan', starter('hiltwright_tour_plan')))).toBe(TOUR_REFUSAL);
    expect(await refusal(b.api.library.update(saber.id, { model: null }))).toBe(TOUR_REFUSAL);
    expect(await refusal(b.api.library.remove(saber.id))).toBe(TOUR_REFUSAL);
    expect(await refusal(b.api.banks.remove('bank_kept'))).toBe(TOUR_REFUSAL);
    expect(await refusal(b.api.looks.update('look_kept', { ...style('look_kept'), code: 'StylePtr<Blue>()' }))).toBe(TOUR_REFUSAL);
    expect(await refusal(b.api.looks.remove('look_kept'))).toBe(TOUR_REFUSAL);
    expect(await refusal(b.api.snapshots.save(saber.id, 'Tour', []))).toBe(TOUR_REFUSAL);
    expect(await refusal(b.api.packs.copyFontToCard('any_pack', b.root, { replace: false }))).toBe(TOUR_REFUSAL);

    expect(await contents(b.userData)).toEqual(dataBefore);
  });

  it('opens no folder dialog for adding fonts while the tour runs', async () => {
    const calls = b.dialogCalls.length;
    const before = (await b.api.fontLibrary.list()).map((f) => f.folder);
    b.dialogs.open.push({ canceled: false, filePaths: [await fontSource('Sneaky')] });
    await b.api.tour.setActive(true);
    expect(await refusal(b.api.fontLibrary.addFolder())).toBe(TOUR_REFUSAL);
    expect(b.dialogCalls.length).toBe(calls);
    await b.api.tour.setActive(false);
    b.dialogs.open.length = 0;
    expect((await b.api.fontLibrary.list()).map((f) => f.folder)).toEqual(before);
  });

  it('still answers requests that only read', async () => {
    const saber = await b.api.library.plan('Readable', starter('hiltwright_readable'));
    await b.api.looks.add(style('look_readable'));
    await b.api.banks.save(bank('bank_readable'));
    b.dialogs.open.push({ canceled: false, filePaths: [await fontSource('ReadFont')] });
    await b.api.fontLibrary.addFolder();
    const root = await cardWithVader();

    await b.api.tour.setActive(true);
    expect((await b.api.library.list()).map((s) => s.id)).toContain(saber.id);
    expect((await b.api.looks.list()).map((l) => l.id)).toContain('look_readable');
    expect((await b.api.fontLibrary.list()).map((f) => f.folder)).toContain('ReadFont');
    expect((await b.api.banks.list()).map((x) => x.id)).toContain('bank_readable');
    expect(await b.api.snapshots.list(saber.id)).toEqual([]);
    const cards = await b.api.sd.locate();
    expect(cards.map((c) => c.root)).toContain(root);
    expect((await b.api.sd.listFonts(root)).map((f) => f.name)).toEqual(['Vader']);
  });

  it('lets writes through again once the tour ends', async () => {
    const saber = await b.api.library.plan('After', starter('hiltwright_after'));
    b.dialogs.open.push({ canceled: false, filePaths: [await fontSource('AfterFont')] });
    await b.api.fontLibrary.addFolder();
    const root = await cardWithVader();
    const card = (await b.api.sd.locate()).find((c) => c.root === root)!;

    await b.api.tour.setActive(true);
    await expect(b.api.library.rename(saber.id, 'Blocked')).rejects.toThrow();
    expect(await b.api.tour.setActive(false)).toBe(false);

    expect((await b.api.library.rename(saber.id, 'Renamed after')).name).toBe('Renamed after');
    expect((await b.api.banks.save(bank('bank_after'))).map((x) => x.id)).toContain('bank_after');
    expect((await b.api.looks.add(style('look_after'))).map((l) => l.id)).toContain('look_after');
    expect((await b.api.fontLibrary.copyToCard('AfterFont', root, false, card.volumeId)).name).toBe('AfterFont');

    const lib = await b.readJson<{ sabers: { id: string; name: string }[] }>('library.json');
    expect(lib?.sabers.find((s) => s.id === saber.id)?.name).toBe('Renamed after');
    expect((await b.readJson<{ banks: PresetBank[] }>('banks.json'))?.banks.map((x) => x.id)).toContain('bank_after');
    expect((await b.readJson<{ looks: LookDef[] }>('looks.json'))?.looks.map((l) => l.id)).toContain('look_after');
    expect(await readdir(join(root, 'AfterFont'))).toContain('hum01.wav');
  });
});
