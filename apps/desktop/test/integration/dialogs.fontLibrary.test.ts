// Integration: the font library's file and folder dialogs through the real preload and handlers. The .hwfonts export
// and its import (plain and locked with a passphrase, damaged files, makers' links travelling with fonts, where the
// import dialog opens), choosing and resetting the library folder (moving fonts, clashes, refusals, a folder that is
// gone), and the old font bank when this data folder never had one. Tests run in order: the library's state carries.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { basename, dirname, join } from 'node:path';
import type { ImportResult, LockedImport } from '../../src/shared/api';
import { openBridge, refusal, wav, type Bridge } from './bridge';

let b: Bridge;
beforeAll(async () => {
  delete process.env.HILTWRIGHT_DIALOG_FILE;
  delete process.env.HILTWRIGHT_FONT_LIBRARY;
  b = await openBridge();
});
afterAll(async () => { await b?.close(); });
beforeEach(() => { b.dialogs.open.length = 0; b.dialogs.save.length = 0; b.dialogs.message.length = 0; });

/** Every file under `dir`, by path within it, with a hash of its bytes. */
async function tree(dir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const rel of (await readdir(dir, { recursive: true })).map(String).sort()) {
    const p = join(dir, rel);
    if ((await stat(p)).isFile()) out[rel.replace(/\\/g, '/')] = createHash('sha256').update(await readFile(p)).digest('hex');
  }
  return out;
}

/** Every file's bytes under `dir`, for looking for text that must not be there. */
async function allBytes(dir: string): Promise<{ path: string; data: Buffer }[]> {
  const out: { path: string; data: Buffer }[] = [];
  for (const rel of (await readdir(dir, { recursive: true })).map(String)) {
    const p = join(dir, rel);
    if ((await stat(p)).isFile()) out.push({ path: p, data: await readFile(p) });
  }
  return out;
}

/** A font folder named `name` inside `parent`, the way a maker ships one. */
async function makeFontAt(parent: string, name: string, seed: number): Promise<string> {
  const dir = join(parent, name);
  await mkdir(join(dir, 'clsh'), { recursive: true });
  const files: Record<string, Buffer> = {
    'hum01.wav': wav(40, seed), 'out01.wav': wav(12, seed + 1), 'in01.wav': wav(12, seed + 2),
    'clsh/001.wav': wav(8, seed + 3), 'swingl01.wav': wav(9, seed + 5), 'swingh01.wav': wav(9, seed + 6),
  };
  for (const [rel, data] of Object.entries(files)) await writeFile(join(dir, ...rel.split('/')), data);
  return dir;
}

/** A font folder on this computer, outside the library. */
const makeFontSource = async (name: string, seed: number) => makeFontAt(await b.tempDir('downloads'), name, seed);

/** Add a font folder to the library through the folder dialog. */
async function addFont(name: string, seed: number): Promise<string> {
  const src = await makeFontSource(name, seed);
  b.dialogs.open.push({ canceled: false, filePaths: [src] });
  const r = await b.api.fontLibrary.addFolder();
  expect(r?.added).toEqual([name]);
  return src;
}

const defaultRoot = () => join(b.userData, 'fonts');
const pad = (n: number) => String(n).padStart(2, '0');
/** Today's date as YYYY-MM-DD, by this computer's clock and by UTC (either is accepted). */
const todays = () => { const d = new Date(); return [`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, d.toISOString().slice(0, 10)]; };
const lastCall = (kind: string) => b.dialogCalls.filter((c) => c.kind === kind).at(-1)?.options as Record<string, unknown> | undefined;
const messagesSince = (n: number) => b.dialogCalls.slice(n).filter((c) => c.kind === 'message').map((c) => c.options as { message?: string; detail?: string; title?: string; buttons?: string[] });
const words = (o: { message?: string; detail?: string; title?: string }) => [o.title, o.message, o.detail].filter(Boolean).join('\n');
const folders = async () => (await b.api.fontLibrary.list()).map((f) => f.folder).sort();
const isLocked = (r: ImportResult | LockedImport | null): r is LockedImport => !!r && 'needsPassphrase' in r;

describe('a data folder with no old font bank', () => {
  it('offers no old bank, and importing one answers null', async () => {
    expect((await b.api.fontLibrary.status()).legacyBank).toBeNull();
    expect(await b.api.fontLibrary.importLegacy()).toBeNull();
    expect((await b.api.fontLibrary.status()).legacyBank).toBeNull();
  });
});

describe('an empty library', () => {
  it('refuses to export, and writes no file', async () => {
    const out = join(await b.tempDir('empty-export'), 'nothing.hwfonts');
    b.dialogs.save.push({ canceled: false, filePath: out });
    expect(await refusal(b.api.fontLibrary.exportPack())).toBe('There are no fonts in the library to export.');
    expect(existsSync(out)).toBe(false);
    expect(await readdir(dirname(out))).toEqual([]);
  });

  it('a cancelled folder dialog, or the current folder picked again, changes nothing and asks nothing', async () => {
    const before = await b.api.fontLibrary.status();
    const calls = b.dialogCalls.length;
    expect(await b.api.fontLibrary.chooseRoot()).toEqual(before);
    b.dialogs.open.push({ canceled: false, filePaths: [before.root] });
    expect(await b.api.fontLibrary.chooseRoot()).toEqual(before);
    expect(await b.api.fontLibrary.status()).toEqual(before);
    expect(messagesSince(calls)).toEqual([]);
  });

  it('picking another folder makes it the library with no question, and lists the fonts already in it', async () => {
    const x = await b.tempDir('chosen-empty');
    await makeFontAt(x, 'Already Here', 5);
    const calls = b.dialogCalls.length;
    b.dialogs.open.push({ canceled: false, filePaths: [x] });
    const status = await b.api.fontLibrary.chooseRoot();
    expect(status.root).toBe(x);
    expect(status.isDefault).toBe(false);
    expect(messagesSince(calls)).toEqual([]);
    expect(await b.api.fontLibrary.status()).toMatchObject({ root: x, isDefault: false, missing: false });
    expect((await b.readJson<{ root?: string }>('fontlibrary.json'))?.root).toBe(x);
    expect(await folders()).toEqual(['Already Here']);
  });

  it('resetting goes back to the default folder, forgets the chosen one, and leaves its fonts where they are', async () => {
    const x = (await b.api.fontLibrary.status()).root;
    const before = await tree(join(x, 'Already Here'));
    const status = await b.api.fontLibrary.resetRoot();
    expect(status.root).toBe(defaultRoot());
    expect(status.isDefault).toBe(true);
    expect((await b.readJson<{ root?: string }>('fontlibrary.json'))?.root).toBeUndefined();
    expect(await tree(join(x, 'Already Here'))).toEqual(before);
    expect(await folders()).toEqual([]);
  });

  it('resetting when already at the default changes nothing', async () => {
    const before = await b.api.fontLibrary.status();
    expect(await b.api.fontLibrary.resetRoot()).toEqual(before);
    expect(await b.api.fontLibrary.status()).toEqual(before);
  });
});

describe('the library export file', () => {
  const sources: Record<string, string> = {};
  let plainFile = '';

  it('exports every font, with counts that match the library, under a dated suggested name', async () => {
    sources.Aurora = await addFont('Aurora', 100);
    sources.Borealis = await addFont('Borealis', 200);
    const all = { ...(await tree(join(defaultRoot(), 'Aurora'))), ...(await tree(join(defaultRoot(), 'Borealis'))) };
    let bytes = 0;
    for (const f of ['Aurora', 'Borealis']) for (const rel of Object.keys(await tree(join(defaultRoot(), f)))) bytes += (await stat(join(defaultRoot(), f, ...rel.split('/')))).size;
    const fileCount = Object.keys(await tree(join(defaultRoot(), 'Aurora'))).length + Object.keys(await tree(join(defaultRoot(), 'Borealis'))).length;
    expect(Object.keys(all).length).toBeGreaterThan(0);

    plainFile = join(await b.tempDir('exports'), 'all.hwfonts');
    b.dialogs.save.push({ canceled: false, filePath: plainFile });
    const r = await b.api.fontLibrary.exportPack();
    expect(r).toEqual({ file: plainFile, locked: false, fonts: 2, files: fileCount, bytes });
    expect(existsSync(plainFile)).toBe(true);

    const suggested = basename(String(lastCall('save')?.defaultPath ?? ''));
    const m = /^Hiltwright fonts (\d{4}-\d{2}-\d{2})\.hwfonts$/.exec(suggested);
    expect(m, suggested).not.toBeNull();
    expect(todays()).toContain(m![1]);
  });

  it('exports only the folders asked for, and says how many in the suggested name', async () => {
    const out = join(await b.tempDir('exports'), 'one.hwfonts');
    b.dialogs.save.push({ canceled: false, filePath: out });
    const r = await b.api.fontLibrary.exportPack({ folders: ['Aurora'] });
    expect(r).toMatchObject({ file: out, locked: false, fonts: 1 });
    expect(r?.files).toBe(Object.keys(await tree(join(defaultRoot(), 'Aurora'))).length);
    expect(existsSync(out)).toBe(true);
    const suggested = basename(String(lastCall('save')?.defaultPath ?? ''));
    const m = /^Hiltwright fonts \(1\) (\d{4}-\d{2}-\d{2})\.hwfonts$/.exec(suggested);
    expect(m, suggested).not.toBeNull();
    expect(todays()).toContain(m![1]);
  });

  it('refuses a folder that is not in the library, and writes no file', async () => {
    const dir = await b.tempDir('exports');
    const out = join(dir, 'stray.hwfonts');
    b.dialogs.save.push({ canceled: false, filePath: out });
    expect(await refusal(b.api.fontLibrary.exportPack({ folders: ['Aurora', 'Nowhere'] }))).toBe('Nowhere is not in the font library.');
    expect(existsSync(out)).toBe(false);
    expect(await readdir(dir)).toEqual([]);
  });

  it('a cancelled save dialog answers null', async () => {
    const calls = b.dialogCalls.length;
    expect(await b.api.fontLibrary.exportPack()).toBeNull();
    expect(b.dialogCalls.slice(calls).map((c) => c.kind)).toContain('save');
  });

  it('refuses to save the export inside the library folder', async () => {
    const out = join(defaultRoot(), 'inside.hwfonts');
    b.dialogs.save.push({ canceled: false, filePath: out });
    expect(await refusal(b.api.fontLibrary.exportPack())).toBe('Save the export outside the font library folder.');
    expect(existsSync(out)).toBe(false);
  });

  it('a removed font comes back from the export with its details and the same bytes; fonts still here are skipped untouched', async () => {
    await b.api.fontLibrary.setMeta('Aurora', { name: 'Aurora Prime', maker: 'Round Trip Sounds', notes: 'bright hum', favourite: true });
    const out = join(await b.tempDir('exports'), 'round.hwfonts');
    b.dialogs.save.push({ canceled: false, filePath: out });
    expect(await b.api.fontLibrary.exportPack()).toMatchObject({ fonts: 2, locked: false });

    // After the export: Borealis's details change here, and must not be replaced by the file's.
    await b.api.fontLibrary.setMeta('Borealis', { notes: 'changed after the export' });
    const borealis = await tree(join(defaultRoot(), 'Borealis'));
    await b.api.fontLibrary.remove('Aurora');
    expect(await folders()).toEqual(['Borealis']);

    b.dialogs.open.push({ canceled: false, filePaths: [out] });
    const r = await b.api.fontLibrary.importPack();
    expect(isLocked(r)).toBe(false);
    const res = r as ImportResult;
    expect(res.added).toEqual(['Aurora']);
    expect(res.skipped).toEqual([{ name: 'Borealis', why: 'a font with this folder name is already in the library', reason: 'have' }]);

    const listed = await b.api.fontLibrary.list();
    const aurora = listed.find((f) => f.folder === 'Aurora');
    expect(aurora?.meta).toMatchObject({ name: 'Aurora Prime', maker: 'Round Trip Sounds', notes: 'bright hum', favourite: true });
    expect(await tree(join(defaultRoot(), 'Aurora'))).toEqual(await tree(sources.Aurora));
    expect(listed.find((f) => f.folder === 'Borealis')?.meta.notes).toBe('changed after the export');
    expect(await tree(join(defaultRoot(), 'Borealis'))).toEqual(borealis);
  });

  describe('a locked export', () => {
    let locked = '';

    it('is marked locked, asks for its passphrase, and opens only with the right one, without another dialog', async () => {
      locked = join(await b.tempDir('exports'), 'locked.hwfonts');
      b.dialogs.save.push({ canceled: false, filePath: locked });
      expect(await b.api.fontLibrary.exportPack({ passphrase: 'kyber crystal' })).toMatchObject({ file: locked, locked: true, fonts: 2 });
      await b.api.fontLibrary.remove('Aurora');

      b.dialogs.open.push({ canceled: false, filePaths: [locked] });
      expect(await b.api.fontLibrary.importPack()).toEqual({ needsPassphrase: true, name: basename(locked), wrong: false });
      expect(await folders()).toEqual(['Borealis']);

      const calls = b.dialogCalls.length;
      expect(await b.api.fontLibrary.importPack('wrong one')).toEqual({ needsPassphrase: true, name: basename(locked), wrong: true });
      expect(await folders()).toEqual(['Borealis']);
      const r = await b.api.fontLibrary.importPack('kyber crystal');
      expect(b.dialogCalls.length).toBe(calls);
      expect(isLocked(r)).toBe(false);
      expect((r as ImportResult).added).toEqual(['Aurora']);
      expect(await folders()).toEqual(['Aurora', 'Borealis']);
      expect(await tree(join(defaultRoot(), 'Aurora'))).toEqual(await tree(sources.Aurora));
    });

    it('keeps the passphrase in no file of the data folder or the library', async () => {
      const needle = Buffer.from('kyber crystal', 'utf8');
      const files = [...(await allBytes(b.userData)), ...(await allBytes((await b.api.fontLibrary.status()).root))];
      expect(files.length).toBeGreaterThan(0);
      expect(files.filter((f) => f.data.includes(needle)).map((f) => f.path)).toEqual([]);
    });

    it('after a cancelled import dialog, the passphrase opens no file left waiting: the file dialog is asked again', async () => {
      await b.api.fontLibrary.remove('Aurora');
      b.dialogs.open.push({ canceled: false, filePaths: [locked] });
      expect(isLocked(await b.api.fontLibrary.importPack())).toBe(true);
      expect(await b.api.fontLibrary.importPack()).toBeNull();

      const opens = b.dialogCalls.filter((c) => c.kind === 'open').length;
      expect(await b.api.fontLibrary.importPack('kyber crystal')).toBeNull();
      expect(b.dialogCalls.filter((c) => c.kind === 'open').length).toBe(opens + 1);
      expect(await folders()).toEqual(['Borealis']);
    });
  });

  it('refuses a file that is not an export, and adds nothing', async () => {
    const dir = await b.tempDir('not-export');
    const file = join(dir, 'notes.hwfonts');
    await writeFile(file, 'These are not the fonts you are looking for.\n'.repeat(20));
    b.dialogs.open.push({ canceled: false, filePaths: [file] });
    expect(await refusal(b.api.fontLibrary.importPack())).toBe('That file is not a Hiltwright font library export.');
    expect(await folders()).toEqual(['Borealis']);
  });

  it('refuses an export cut short, and leaves no part of its font in the library', async () => {
    await addFont('Cutting', 300);
    const out = join(await b.tempDir('exports'), 'cut.hwfonts');
    b.dialogs.save.push({ canceled: false, filePath: out });
    expect(await b.api.fontLibrary.exportPack({ folders: ['Cutting'] })).toMatchObject({ fonts: 1 });
    await b.api.fontLibrary.remove('Cutting');
    const whole = await readFile(out);
    await writeFile(out, whole.subarray(0, whole.length - 100));

    b.dialogs.open.push({ canceled: false, filePaths: [out] });
    expect(await refusal(b.api.fontLibrary.importPack())).toMatch(/damaged or was cut short/);
    expect(await folders()).toEqual(['Borealis']);
    expect(await readdir(defaultRoot())).not.toContain('Cutting');
  });

  it('carries makers\' links with their fonts, and never replaces a link already here', async () => {
    await addFont('Forged', 400);
    await addFont('Smithed', 500);
    await b.api.fontLibrary.setMeta('Forged', { maker: 'Kyber Forge' });
    await b.api.fontLibrary.setMeta('Smithed', { maker: 'Linked Smith' });
    await b.api.contributors.setUrl('Kyber Forge', 'example.com');
    await b.api.contributors.setUrl('Linked Smith', 'https://carried.example/');
    const out = join(await b.tempDir('exports'), 'makers.hwfonts');
    b.dialogs.save.push({ canceled: false, filePath: out });
    expect(await b.api.fontLibrary.exportPack({ folders: ['Forged', 'Smithed'] })).toMatchObject({ fonts: 2 });

    await b.api.contributors.setUrl('Kyber Forge', '');
    await b.api.contributors.setUrl('Linked Smith', 'https://kept-here.example/');
    expect((await b.api.contributors.list()).some((c) => c.name === 'Kyber Forge')).toBe(false);
    await b.api.fontLibrary.remove('Forged');
    await b.api.fontLibrary.remove('Smithed');

    b.dialogs.open.push({ canceled: false, filePaths: [out] });
    const r = (await b.api.fontLibrary.importPack()) as ImportResult;
    expect(r.added.sort()).toEqual(['Forged', 'Smithed']);
    expect(r.makers).toEqual(['Kyber Forge']);
    const people = await b.api.contributors.list();
    expect(people.find((c) => c.name === 'Kyber Forge')?.url).toBe('https://example.com/');
    expect(people.find((c) => c.name === 'Linked Smith')?.url).toBe('https://kept-here.example/');
  });

  it('the import dialog opens where the last export was saved, and the folder is remembered on disk', async () => {
    const dir = await b.tempDir('last-export');
    b.dialogs.save.push({ canceled: false, filePath: join(dir, 'latest.hwfonts') });
    expect(await b.api.fontLibrary.exportPack({ folders: ['Borealis'] })).toMatchObject({ fonts: 1 });
    expect(await b.api.fontLibrary.importPack()).toBeNull();
    expect(lastCall('open')?.defaultPath).toBe(dir);
    const saved = await b.readJson<{ folders?: Record<string, string> }>('dialog-folders.json');
    expect(Object.values(saved?.folders ?? {})).toContain(dir);
  });
});

describe('choosing the library folder with fonts in it', () => {
  const asked = (n: number) => messagesSince(n).filter((m) => (m.buttons ?? []).includes('Move them'));

  it('refuses, before any question, a folder inside the library or one that holds it, and moves nothing', async () => {
    const root = (await b.api.fontLibrary.status()).root;
    const inner = join(root, 'Borealis', 'deeper');
    await mkdir(inner, { recursive: true });
    const before = await tree(root);
    const calls = b.dialogCalls.length;

    b.dialogs.open.push({ canceled: false, filePaths: [inner] });
    expect(await refusal(b.api.fontLibrary.chooseRoot())).toMatch(/^That folder is inside the font library/);
    b.dialogs.open.push({ canceled: false, filePaths: [dirname(root)] });
    expect(await refusal(b.api.fontLibrary.chooseRoot())).toMatch(/^That folder holds the font library/);

    expect(messagesSince(calls)).toEqual([]);
    expect((await b.api.fontLibrary.status()).root).toBe(root);
    expect(await tree(root)).toEqual(before);
    await rm(inner, { recursive: true, force: true });
  });

  it('asks whether to move the fonts, and Cancel moves nothing', async () => {
    // Two fonts with details, so the question counts them.
    for (const f of await folders()) await b.api.fontLibrary.remove(f);
    await addFont('Mover A', 600);
    await addFont('Mover B', 700);
    await b.api.fontLibrary.setMeta('Mover A', { name: 'First Mover', maker: 'Movers Guild', notes: 'goes first' });
    const root = (await b.api.fontLibrary.status()).root;
    const before = await tree(root);
    const x = await b.tempDir('move-cancel');

    const calls = b.dialogCalls.length;
    b.dialogs.open.push({ canceled: false, filePaths: [x] });
    b.dialogs.message.push(2);
    await b.api.fontLibrary.chooseRoot();
    const q = asked(calls);
    expect(q).toHaveLength(1);
    expect(words(q[0])).toContain(`Move your 2 fonts to ${x}?`);
    expect(q[0].buttons).toEqual(['Move them', 'Use the new folder as it is', 'Cancel']);

    expect((await b.api.fontLibrary.status()).root).toBe(root);
    expect(await tree(root)).toEqual(before);
    expect(await readdir(x)).toEqual([]);
  });

  it('"Use the new folder as it is" switches to it, leaving the old fonts where they were', async () => {
    const old = (await b.api.fontLibrary.status()).root;
    const before = await tree(old);
    const x = await b.tempDir('use-as-is');
    await makeFontAt(x, 'Resident', 800);

    b.dialogs.open.push({ canceled: false, filePaths: [x] });
    b.dialogs.message.push(1);
    const status = await b.api.fontLibrary.chooseRoot();
    expect(status.root).toBe(x);
    expect(await tree(old)).toEqual(before);
    expect(existsSync(join(old, 'Mover A'))).toBe(true);
    expect(existsSync(join(old, 'Mover B'))).toBe(true);
    expect(await folders()).toEqual(['Resident']);
  });

  it('"Move them" carries every font with its details, and says "1 font" for one', async () => {
    const old = (await b.api.fontLibrary.status()).root;
    await b.api.fontLibrary.setMeta('Resident', { name: 'The Resident', maker: 'Local Maker', notes: 'lives here' });
    const before = await tree(join(old, 'Resident'));
    const x = await b.tempDir('move-them');

    const calls = b.dialogCalls.length;
    b.dialogs.open.push({ canceled: false, filePaths: [x] });
    b.dialogs.message.push(0);
    const status = await b.api.fontLibrary.chooseRoot();
    expect(words(asked(calls)[0] ?? {})).toContain(`Move your 1 font to ${x}?`);
    expect(status.root).toBe(x);
    expect(existsSync(join(old, 'Resident'))).toBe(false);
    expect(await tree(join(x, 'Resident'))).toEqual(before);
    const listed = await b.api.fontLibrary.list();
    expect(listed.map((f) => f.folder)).toEqual(['Resident']);
    expect(listed[0].meta).toMatchObject({ name: 'The Resident', maker: 'Local Maker', notes: 'lives here' });
  });

  it('a folder already holding a font of the same name: a warning names it, and Cancel moves nothing', async () => {
    await addFont('Wanderer', 900);
    const old = (await b.api.fontLibrary.status()).root;
    const before = await tree(old);
    const x = await b.tempDir('clash-cancel');
    await makeFontAt(x, 'Resident', 1000);
    const theirs = await tree(x);

    const calls = b.dialogCalls.length;
    b.dialogs.open.push({ canceled: false, filePaths: [x] });
    b.dialogs.message.push(0, 1);
    await b.api.fontLibrary.chooseRoot();
    const warning = messagesSince(calls).find((m) => (m.buttons ?? []).includes('Keep the ones already there and move the rest'));
    expect(warning).toBeDefined();
    expect(warning?.buttons).toEqual(['Keep the ones already there and move the rest', 'Cancel']);
    expect(words(warning!)).toContain(`1 of your fonts have the same folder name as a font already in ${x}.`);
    expect(words(warning!)).toContain('Resident');

    expect((await b.api.fontLibrary.status()).root).toBe(old);
    expect(await tree(old)).toEqual(before);
    expect(await tree(x)).toEqual(theirs);
  });

  it('"Keep the ones already there" moves the rest, and renames and replaces nothing', async () => {
    const old = (await b.api.fontLibrary.status()).root;
    const ours = await tree(join(old, 'Resident'));
    const wanderer = await tree(join(old, 'Wanderer'));
    const x = await b.tempDir('clash-keep');
    await makeFontAt(x, 'Resident', 1100);
    const theirs = await tree(join(x, 'Resident'));

    b.dialogs.open.push({ canceled: false, filePaths: [x] });
    b.dialogs.message.push(0, 0);
    const status = await b.api.fontLibrary.chooseRoot();
    expect(status.root).toBe(x);
    expect(await tree(join(x, 'Wanderer'))).toEqual(wanderer);
    expect(existsSync(join(old, 'Wanderer'))).toBe(false);
    expect(await tree(join(old, 'Resident'))).toEqual(ours);
    expect(await tree(join(x, 'Resident'))).toEqual(theirs);
    // Only the two font folders: no renamed copy of ours beside theirs (the details files are not folders).
    expect((await readdir(x, { withFileTypes: true })).filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => d.name).sort()).toEqual(['Resident', 'Wanderer']);
  });

  it('resetting from a chosen folder with fonts leaves them there', async () => {
    const x = (await b.api.fontLibrary.status()).root;
    const before = await tree(x);
    const status = await b.api.fontLibrary.resetRoot();
    expect(status).toMatchObject({ root: defaultRoot(), isDefault: true });
    expect((await b.readJson<{ root?: string }>('fontlibrary.json'))?.root).toBeUndefined();
    expect(await tree(x)).toEqual(before);
  });

  it('a chosen folder that is gone is reported missing, nothing is made there, and another folder can be chosen with no question', async () => {
    const gone = await b.tempDir('gone');
    b.dialogs.open.push({ canceled: false, filePaths: [gone] });
    b.dialogs.message.push(1);
    expect((await b.api.fontLibrary.chooseRoot()).root).toBe(gone);
    await rm(gone, { recursive: true, force: true });

    expect(await b.api.fontLibrary.status()).toMatchObject({ root: gone, missing: true });
    expect(await b.api.fontLibrary.list()).toEqual([]);
    expect(existsSync(gone)).toBe(false);

    const y = await b.tempDir('found-again');
    const calls = b.dialogCalls.length;
    b.dialogs.open.push({ canceled: false, filePaths: [y] });
    const status = await b.api.fontLibrary.chooseRoot();
    expect(status).toMatchObject({ root: y, missing: false });
    expect(messagesSince(calls)).toEqual([]);
    expect(existsSync(gone)).toBe(false);
  });
});
