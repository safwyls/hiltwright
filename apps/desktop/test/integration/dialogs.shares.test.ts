// Integration: files the owner shares, through the real preload and handlers. A .hwstyle styles file brought into the
// Styles page, visualizers saved as .hwviz, BMP and PBM files, a saber's setup saved as a .hwsaber file and imported as a
// planned saber (with a custom prop's text travelling inside it), and the demo room's hilts exported to a zip and
// brought back.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { STARTER_VISUALIZERS, VISUALIZER_SHARE_MAX_BYTES, bmpFile, frameCount, makeSaberShare, makeStyleShare, pbmFile, type LookDef, type SaberConfigModel, type Visualizer } from '@hiltwright/core';
import type { CustomProp } from '@hiltwright/core';
import { writeZip } from '../../src/main/zip';
import { openBridge, refusal, type Bridge } from './bridge';

let b: Bridge;
beforeAll(async () => {
  delete process.env.HILTWRIGHT_DIALOG_FILE;
  delete process.env.HILTWRIGHT_FONT_LIBRARY;
  b = await openBridge();
});
afterAll(async () => { await b?.close(); });
beforeEach(() => { b.dialogs.open.length = 0; b.dialogs.save.length = 0; b.dialogs.message.length = 0; });

/** The model the Armory sends for a new saber: one 132-pixel main blade, no presets. */
const starter = (name = 'hiltwright_saber_1', looks: LookDef[] = []): SaberConfigModel => ({
  name, board: 'V2', buttons: 2, prop: 'fett263', presets: [], looks, generator: 'hiltwright test',
  blades: [{ id: 'b1', role: 'main', type: 'pixel', pixels: 132, order: 'GRB', extra: [], leds: [], parallel: 1, wiring: { kind: 'own', dataPin: 'bladePin', powerPins: ['bladePowerPin2', 'bladePowerPin3'] } }],
});

const style = (id: string, code = 'StylePtr<Layers<RgbArg<BASE_COLOR_ARG,Red>>>()'): LookDef => ({
  id, name: `Style ${id}`, source: 'pasted', by: 'Hiltwright test', code, header: null, roles: ['main'], args: [1], preview: '#ff0000', description: '',
});

const looksOnDisk = async () => (await b.readJson<{ looks: LookDef[] }>('looks.json'))?.looks ?? [];
const pick = (file: string) => b.dialogs.open.push({ canceled: false, filePaths: [file] });
const saveTo = (file: string) => b.dialogs.save.push({ canceled: false, filePath: file });
const lastSaveName = () => basename(String((b.dialogCalls.filter((c) => c.kind === 'save').at(-1)?.options as { defaultPath?: string } | undefined)?.defaultPath ?? ''));
const pad = (n: number) => String(n).padStart(2, '0');
const todays = () => { const d = new Date(); return [`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, d.toISOString().slice(0, 10)]; };

/** A file in a fresh folder of its own. */
async function fileWith(name: string, data: string | Buffer): Promise<string> {
  const p = join(await b.tempDir('files'), name);
  await writeFile(p, data);
  return p;
}

describe('visualizers', () => {
  const night: Visualizer = { id: 'viz_night', name: 'Night: watch', by: 'Me', about: '', play: 'loop', seconds: 2, for: ['clsh'], elements: [{ id: 'a', kind: 'scanner', box: [0, 0, 100, 100], set: { phase: 180 } }] };
  const ours = STARTER_VISUALIZERS[0];
  const onDisk = async () => (await b.readJson<{ visualizers: Visualizer[] }>('visualizers.json'))?.visualizers ?? [];
  let shared = '';

  it('go out in a Hiltwright file and come back with every layer, in another name when that one is taken', async () => {
    await b.api.visualizers.save(night);
    shared = join(await b.tempDir('out'), 'night.hwviz');
    saveTo(shared);
    expect(await b.api.visualizers.exportFile([night.id, ours.id], 'hwviz')).toEqual({ file: shared, count: 2, fps: 15 });
    expect(JSON.parse(await readFile(shared, 'utf8')).visualizers).toEqual([night, ours]);
    await b.api.visualizers.remove(night.id);
    pick(shared);
    expect(await b.api.visualizers.importFile()).toEqual({ added: [night.id], same: 1, refused: 0 });
    expect(await onDisk()).toEqual([night]);
    pick(shared);
    expect(await b.api.visualizers.importFile()).toEqual({ added: [], same: 2, refused: 0 });
    await b.api.visualizers.save({ ...night, seconds: 4 });
    pick(shared);
    expect(await b.api.visualizers.importFile()).toEqual({ added: ['viz_night_2'], same: 1, refused: 0 });
    expect(await onDisk()).toEqual([{ ...night, seconds: 4 }, { ...night, id: 'viz_night_2', name: 'Night: watch (2)' }]);
  });

  it('go out as a stacked BMP or a PBM, one at a time, at the speed asked for', async () => {
    const dir = await b.tempDir('images');
    for (const as of ['bmp', 'pbm'] as const) {
      const file = join(dir, `x.${as}`);
      saveTo(file);
      expect(await b.api.visualizers.exportFile([ours.id], as, 24)).toEqual({ file, count: 1, fps: 24 });
      expect(lastSaveName()).toBe(`${ours.name}.${as}`);
      expect(Buffer.compare(await readFile(file), Buffer.from((as === 'bmp' ? bmpFile : pbmFile)(ours, { w: 128, h: 32 }, 24)))).toBe(0);
      expect(await refusal(b.api.visualizers.exportFile([ours.id, STARTER_VISUALIZERS[1].id], as))).toContain('holds one visualizer');
    }
    expect((await readdir(dir)).sort()).toEqual(['x.bmp', 'x.pbm']);
  });

  it('come in from a BMP or a PBM, whatever the file is called, and go out again as the same picture', async () => {
    const screen = { w: 128, h: 32 }, before = await onDisk();
    const bmp = await fileWith('my_reactor.bmp', Buffer.from(bmpFile(ours, screen, 24)));
    pick(bmp);
    const n = frameCount(ours, 24);
    expect(await b.api.visualizers.importFile(24)).toEqual({ added: ['viz_my_reactor'], same: 0, refused: 0, picture: { frames: n, shown: n, fps: 24 } });
    const made = (await onDisk()).find((v) => v.id === 'viz_my_reactor')!;
    expect(made).toMatchObject({ name: 'My reactor', by: '', play: 'loop' });
    pick(bmp);
    expect(await b.api.visualizers.importFile(24)).toMatchObject({ added: [], same: 1 });
    const out = join(await b.tempDir('again'), 'again.bmp');
    saveTo(out);
    await b.api.visualizers.exportFile([made.id], 'bmp', 24);
    expect(Buffer.compare(await readFile(out), await readFile(bmp))).toBe(0);
    pick(await fileWith('clash', Buffer.from(pbmFile(STARTER_VISUALIZERS.find((v) => v.play === 'once')!, screen, 15))));
    expect(await b.api.visualizers.importFile()).toMatchObject({ added: ['viz_clash'], picture: { fps: 15 } });
    expect((await onDisk()).find((v) => v.id === 'viz_clash')!.play).toBe('once');
    pick(await fileWith('small.pbm', Buffer.concat([Buffer.from('P4\n64 32\n'), Buffer.alloc(256)])));
    expect(await refusal(b.api.visualizers.importFile())).toContain('small.pbm is 64 × 32. A picture for this display is 128 wide and 32 tall');
    for (const id of ['viz_my_reactor', 'viz_clash']) await b.api.visualizers.remove(id);
    expect(await onDisk()).toEqual(before);
  });

  it('suggest a file name Windows takes, and write nothing when the dialog is closed', async () => {
    b.dialogs.save.push({ canceled: true, filePath: '' });
    expect(await b.api.visualizers.exportFile([night.id], 'hwviz')).toBeNull();
    expect(lastSaveName()).toBe('Night_ watch.hwviz');
    b.dialogs.open.push({ canceled: true, filePaths: [] });
    expect(await b.api.visualizers.importFile()).toBeNull();
  });

  it('refuse a file that is not theirs, a kind of file there is none of, and one that is gone', async () => {
    const before = await onDisk();
    for (const [name, data, why] of [['notes.hwviz', 'not json', 'notes.hwviz is not a visualizers file'], ['s.hwviz', JSON.stringify(makeStyleShare([style('a')], 'website')), 'not a visualizers file'], ['big.hwviz', Buffer.alloc(VISUALIZER_SHARE_MAX_BYTES + 1, 32), 'far bigger']] as const) {
      pick(await fileWith(name, data));
      expect(await refusal(b.api.visualizers.importFile())).toContain(why);
    }
    expect(await refusal(b.api.visualizers.exportFile([ours.id], 'gif' as never))).toContain('kind of file');
    expect(await refusal(b.api.visualizers.exportFile(['viz_gone'], 'hwviz'))).toContain('not here any more');
    expect(await refusal(b.api.visualizers.exportFile([], 'hwviz'))).toContain('visualizers to export');
    expect(await onDisk()).toEqual(before);
  });
});

describe('a styles file', () => {
  let twoStyles = '';

  it('adds the new styles it holds, to the list and to looks.json', async () => {
    twoStyles = await fileWith('two.hwstyle', JSON.stringify(makeStyleShare([style('shared_one'), style('shared_two', 'StylePtr<Blue>()')], 'website')));
    pick(twoStyles);
    const r = await b.api.looks.importFile();
    expect(r).toMatchObject({ added: ['shared_one', 'shared_two'], same: 0, refused: 0 });
    expect(r?.looks.map((l) => l.id)).toEqual(expect.arrayContaining(['shared_one', 'shared_two']));
    expect((await b.api.looks.list()).map((l) => l.id)).toEqual(expect.arrayContaining(['shared_one', 'shared_two']));
    expect((await looksOnDisk()).find((l) => l.id === 'shared_two')?.code).toBe('StylePtr<Blue>()');
  });

  it('the same file again adds nothing and counts both as already here', async () => {
    const before = await looksOnDisk();
    pick(twoStyles);
    expect(await b.api.looks.importFile()).toMatchObject({ added: [], same: 2, refused: 0 });
    expect(await looksOnDisk()).toEqual(before);
  });

  it('a different style under an id taken here comes in under a fresh id, and the one here is unchanged', async () => {
    await b.api.looks.add(style('taken_id', 'StylePtr<Red>()'));
    pick(await fileWith('clash.hwstyle', JSON.stringify(makeStyleShare([style('taken_id', 'StylePtr<Green>()')], 'website'))));
    const r = await b.api.looks.importFile();
    expect(r).toMatchObject({ added: ['taken_id_2'], same: 0, refused: 0 });
    const stored = await looksOnDisk();
    expect(stored.find((l) => l.id === 'taken_id')?.code).toBe('StylePtr<Red>()');
    expect(stored.find((l) => l.id === 'taken_id_2')?.code).toBe('StylePtr<Green>()');
  });

  it('a style that fails the style check is counted as refused and not stored', async () => {
    const noCode = { ...style('no_code_here') } as Partial<LookDef>;
    delete noCode.code;
    const share = makeStyleShare([style('good_one'), noCode as LookDef, style('../not_plain')], 'website');
    pick(await fileWith('mixed.hwstyle', JSON.stringify(share)));
    const r = await b.api.looks.importFile();
    expect(r).toMatchObject({ added: ['good_one'], same: 0, refused: 2 });
    const ids = (await looksOnDisk()).map((l) => l.id);
    expect(ids).toContain('good_one');
    expect(ids).not.toContain('no_code_here');
    expect(ids).not.toContain('../not_plain');
  });

  it('refuses a file that is not JSON, the wrong format, a newer version, or one far too big, and stores nothing', async () => {
    const before = await looksOnDisk();
    const notJson = await fileWith('notes.hwstyle', 'StylePtr<Red>() is my favourite');
    pick(notJson);
    expect(await refusal(b.api.looks.importFile())).toBe('notes.hwstyle is not a styles file from Hiltwright.');

    pick(await fileWith('wrong.hwstyle', JSON.stringify({ ...makeStyleShare([style('wrong_format')], 'website'), format: 'something-else' })));
    expect(await refusal(b.api.looks.importFile())).toBe('This is not a styles file from Hiltwright.');

    pick(await fileWith('newer.hwstyle', JSON.stringify({ ...makeStyleShare([style('from_future')], 'website'), version: 2 })));
    expect(await refusal(b.api.looks.importFile())).toMatch(/saved by a newer Hiltwright/);

    pick(await fileWith('huge.hwstyle', Buffer.alloc(4 * 1024 * 1024 + 1, 0x20)));
    expect(await refusal(b.api.looks.importFile())).toBe('huge.hwstyle is far bigger than a styles file should be.');

    expect(await looksOnDisk()).toEqual(before);
  });

  it('a cancelled dialog answers null', async () => {
    expect(await b.api.looks.importFile()).toBeNull();
  });
});

describe('sharing a saber', () => {
  let prop: CustomProp;
  let withProp = '';
  const propText = '// A prop of our own\n#define PROP_TYPE SaberFett263Buttons\n#include "saber_fett263_buttons.h"\n';

  const sharedModel = (): SaberConfigModel => ({
    ...starter('hiltwright_share', [style('share_new_style'), style('share_old_style', 'StylePtr<Cyan>()')]),
    presets: [
      { font: 'Kyber', track: 'tracks/theme.wav', name: 'Kyber' },
      { font: 'Ember;common', track: '', name: 'Ember' },
    ],
    wiringConfirmation: { at: '2026-11-01T10:00:00.000Z', layout: 'whatever' },
  });

  it('saves the share under the saber\'s name, with characters Windows forbids made safe, and without the wiring check', async () => {
    const out = join(await b.tempDir('shares'), 'vader.hwsaber');
    saveTo(out);
    const r = await b.api.library.exportShare('Vader: Red/Black?', sharedModel());
    expect(lastSaveName()).toBe('Vader_ Red_Black_.hwsaber');
    expect(r).toEqual({ file: out, presets: 2, styles: 2, fonts: ['Kyber', 'Ember'], customProp: null });
    const file = JSON.parse(await readFile(out, 'utf8'));
    expect(file.format).toBe('hiltwright-saber');
    expect(file.name).toBe('Vader: Red/Black?');
    expect(file.model.name).toBe('hiltwright_share');
    expect(file.model.presets).toHaveLength(2);
    expect(file.model.wiringConfirmation).toBeUndefined();
  });

  it('a cancelled save dialog answers null and writes nothing', async () => {
    expect(await b.api.library.exportShare('Nobody', sharedModel())).toBeNull();
  });

  it('refuses a value that is not a saber model, and writes no file', async () => {
    for (const bad of [null, {}]) {
      const dir = await b.tempDir('bad-model');
      saveTo(join(dir, 'bad.hwsaber'));
      expect(await refusal(b.api.library.exportShare('Bad', bad as unknown as SaberConfigModel))).not.toBe('');
      expect(await readdir(dir)).toEqual([]);
    }
  });

  it('refuses a name over 80 characters, and writes no file', async () => {
    const dir = await b.tempDir('long-name');
    saveTo(join(dir, 'long.hwsaber'));
    expect(await refusal(b.api.library.exportShare('x'.repeat(81), sharedModel()))).not.toBe('');
    expect(await readdir(dir)).toEqual([]);
  });

  it('carries a custom prop picked on Wiring, and refuses once its kept copy is gone', async () => {
    pick(await fileWith('my_prop.h', propText));
    const picked = await b.api.build.pickProp();
    expect(picked).not.toBeNull();
    prop = picked!;
    const model: SaberConfigModel = { ...sharedModel(), name: 'hiltwright_propped', prop: 'custom', customProp: prop };

    withProp = join(await b.tempDir('shares'), 'propped.hwsaber');
    saveTo(withProp);
    const r = await b.api.library.exportShare('Propped', model);
    expect(r?.customProp).toBe('my_prop.h');
    expect(JSON.parse(await readFile(withProp, 'utf8')).customPropText).toBe(propText);

    await rm(join(b.userData, 'custom-props', `${prop.sha256}.h`));
    const dir = await b.tempDir('prop-gone');
    saveTo(join(dir, 'gone.hwsaber'));
    expect(await refusal(b.api.library.exportShare('Propped', model))).toMatch(/is not on this computer any more/);
    expect(await readdir(dir)).toEqual([]);
  });

  it('imports a share as a new planned saber, with a name and config name of its own and only the styles it lacks', async () => {
    await b.api.looks.add(style('share_old_style', 'StylePtr<Cyan>()'));
    const taken = await b.api.library.plan('vader: red/black?', starter('hiltwright_share'));
    expect(taken.name).toBe('vader: red/black?');
    const out = join(await b.tempDir('shares'), 'to-import.hwsaber');
    saveTo(out);
    await b.api.library.exportShare('Vader: Red/Black?', sharedModel());

    const before = (await b.api.library.list()).length;
    pick(out);
    const r = await b.api.library.importShare();
    expect(r).not.toBeNull();
    expect(r).toMatchObject({ app: '0.0.0-test', stylesAdded: 1, customProp: null, propMissing: false });
    // The spec names `from` but not what it holds.
    expect(typeof r!.from).toBe('string');
    expect(r!.fonts).toEqual(['Kyber', 'Ember']);
    expect(r!.saber.name).toBe('Vader: Red/Black? (2)');
    expect(r!.saber.planned).toBe(true);

    const listed = await b.api.library.list();
    expect(listed).toHaveLength(before + 1);
    const saber = listed.find((s) => s.id === r!.saber.id);
    expect(saber?.name).toBe('Vader: Red/Black? (2)');
    expect(saber?.model?.name).toBe('hiltwright_share_2');
    expect(saber?.model?.presetsFrom?.name).toBe('to-import.hwsaber');

    const ids = (await looksOnDisk()).map((l) => l.id);
    expect(ids.filter((id) => id === 'share_new_style')).toHaveLength(1);
    expect(ids.filter((id) => id === 'share_old_style')).toHaveLength(1);
  });

  it('a share carrying its prop keeps the prop here again; one naming a prop without its text says it is missing', async () => {
    const kept = join(b.userData, 'custom-props', `${prop.sha256}.h`);
    expect(existsSync(kept)).toBe(false);
    pick(withProp);
    const r = await b.api.library.importShare();
    expect(r).toMatchObject({ customProp: 'my_prop.h', propMissing: false });
    expect(await readFile(kept, 'utf8')).toBe(propText);

    const bare = makeSaberShare('Propless', { ...sharedModel(), name: 'hiltwright_propless', prop: 'custom', customProp: prop }, '0.0.0-test');
    expect(bare.customPropText).toBeUndefined();
    pick(await fileWith('propless.hwsaber', JSON.stringify(bare)));
    expect(await b.api.library.importShare()).toMatchObject({ customProp: 'my_prop.h', propMissing: true });
  });

  it('refuses a file that is not JSON, the wrong format, a newer version, one far too big, or a plan with a problem, adding no saber', async () => {
    const before = await b.api.library.list();

    pick(await fileWith('notes.hwsaber', 'my saber is blue'));
    expect(await refusal(b.api.library.importShare())).toBe('notes.hwsaber is not a saber shared from Hiltwright.');

    const good = makeSaberShare('Fine', starter('hiltwright_fine'), '0.0.0-test');
    pick(await fileWith('other.hwsaber', JSON.stringify({ ...good, format: 'not-hiltwright' })));
    expect(await refusal(b.api.library.importShare())).toBe('This is not a saber shared from Hiltwright.');

    pick(await fileWith('newer.hwsaber', JSON.stringify({ ...good, version: 2 })));
    expect(await refusal(b.api.library.importShare())).toMatch(/newer Hiltwright/);

    pick(await fileWith('huge.hwsaber', Buffer.alloc(8 * 1024 * 1024 + 1, 0x20)));
    expect(await refusal(b.api.library.importShare())).toBe('huge.hwsaber is far bigger than a shared saber should be.');

    pick(await fileWith('bladeless.hwsaber', JSON.stringify(makeSaberShare('Bladeless', { ...starter('hiltwright_bladeless'), blades: [] }, '0.0.0-test'))));
    const said = await refusal(b.api.library.importShare());
    expect(said.startsWith('bladeless.hwsaber could not be imported: ')).toBe(true);
    expect(said).toContain('At least one blade is needed.');

    expect((await b.api.library.list()).map((s) => s.id)).toEqual(before.map((s) => s.id));
  });

  it('a cancelled import dialog answers null', async () => {
    expect(await b.api.library.importShare()).toBeNull();
  });
});

describe('the hilts file', () => {
  const fit = { flip: true, rollDeg: 30, lengthCm: 28, offsetXmm: 1, offsetZmm: -2, seatMm: 5, tiltXDeg: 0, tiltZDeg: 0, staffSeatMm: 0, axis: 'box' as const };
  const packFit = { flip: false, rollDeg: -45, lengthCm: null, offsetXmm: 0, offsetZmm: 0, seatMm: 0, tiltXDeg: 0, tiltZDeg: 0, staffSeatMm: 0, axis: 'auto' as const };
  let exported = '';

  it('exports every hilt and pack fit to a zip under a dated suggested name', async () => {
    const added = await b.api.hilts.add({ name: 'Graflex', format: 'stl', data: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]), sideFiles: [], fit }, 'new');
    expect('added' in added).toBe(true);
    await b.api.hilts.setPackFit('test_pack_hilt', packFit);

    exported = join(await b.tempDir('hilts'), 'hilts.zip');
    saveTo(exported);
    expect(await b.api.hilts.export()).toEqual({ file: exported, hilts: 1, packFits: 1 });
    expect(existsSync(exported)).toBe(true);
    const m = /^Hiltwright hilts (\d{4}-\d{2}-\d{2})\.zip$/.exec(lastSaveName());
    expect(m, lastSaveName()).not.toBeNull();
    expect(todays()).toContain(m![1]);
  });

  it('a cancelled save dialog answers null', async () => {
    expect(await b.api.hilts.export()).toBeNull();
  });

  it('brings back a removed hilt and pack fit, and a second import adds nothing', async () => {
    const [h] = await b.api.hilts.list();
    await b.api.hilts.remove(h.id);
    await b.api.hilts.resetPackFit('test_pack_hilt');
    expect(await b.api.hilts.list()).toEqual([]);

    pick(exported);
    expect(await b.api.hilts.import()).toEqual({ added: 1, fits: 1, skipped: 0 });
    const listed = await b.api.hilts.list();
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ name: 'Graflex', format: 'stl', fit });
    expect((await b.api.hilts.packFits()).test_pack_hilt).toEqual(packFit);

    pick(exported);
    expect(await b.api.hilts.import()).toEqual({ added: 0, fits: 0, skipped: 2 });
    expect(await b.api.hilts.list()).toHaveLength(1);
  });

  it('refuses a zip without the hilts list, or a file that is not a zip', async () => {
    const noList = join(await b.tempDir('hilts'), 'other.zip');
    await writeZip(noList, [{ name: 'readme.txt', data: 'not hilts' }]);
    pick(noList);
    expect(await refusal(b.api.hilts.import())).toBe('That file is not a Hiltwright hilt export.');
    pick(await fileWith('plain.zip', 'just some text'));
    expect(await refusal(b.api.hilts.import())).toBe('That file is not a Hiltwright hilt export.');
    expect(await b.api.hilts.list()).toHaveLength(1);
  });

  it('a cancelled import dialog answers null', async () => {
    expect(await b.api.hilts.import()).toBeNull();
  });
});
