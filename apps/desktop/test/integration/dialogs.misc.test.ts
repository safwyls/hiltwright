// Integration: the smaller dialog-driven handlers, through the real preload and handlers. Makers' and authors' logos
// and links, the theme, opening app data paths, the diagnostics file, and the refusals main gives before any board or
// compiler is involved (a value that is not a model, an unknown saber, firmware from outside the build folder, a
// bootloader or card serial, a USB serial that is no serial, a font's details). The toolchain and build folders are
// fresh temporary ones, so nothing reads this computer's real toolchain.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import type { LookDef, SaberConfigModel } from '@hiltwright/core';
import type { ConnectionSnapshot } from '../../src/shared/api';
import { THEMES } from '../../src/shared/themes';
import { openBridge, refusal, wav, type Bridge } from './bridge';

let b: Bridge;
let toolchainParent = '';
let buildRoot = '';
beforeAll(async () => {
  delete process.env.HILTWRIGHT_DIALOG_FILE;
  delete process.env.HILTWRIGHT_FONT_LIBRARY;
  toolchainParent = await mkdtemp(join(tmpdir(), 'hw-g-toolchain-'));
  buildRoot = await mkdtemp(join(tmpdir(), 'hw-g-builds-'));
  process.env.HILTWRIGHT_TOOLCHAIN_DIR = join(toolchainParent, 'not-there');
  process.env.HILTWRIGHT_BUILD_ROOT = buildRoot;
  b = await openBridge();
});
afterAll(async () => {
  vi.useRealTimers();
  await b?.close();
  delete process.env.HILTWRIGHT_TOOLCHAIN_DIR;
  delete process.env.HILTWRIGHT_BUILD_ROOT;
  await rm(toolchainParent, { recursive: true, force: true });
  await rm(buildRoot, { recursive: true, force: true });
});
beforeEach(() => { b.dialogs.open.length = 0; b.dialogs.save.length = 0; b.dialogs.message.length = 0; });

const starter = (name = 'hiltwright_saber_1', looks: LookDef[] = []): SaberConfigModel => ({
  name, board: 'V2', buttons: 2, prop: 'fett263', presets: [], looks, generator: 'hiltwright test',
  blades: [{ id: 'b1', role: 'main', type: 'pixel', pixels: 132, order: 'GRB', extra: [], leds: [], parallel: 1, wiring: { kind: 'own', dataPin: 'bladePin', powerPins: ['bladePowerPin2', 'bladePowerPin3'] } }],
});

const pickPath = (p: string) => b.dialogs.open.push({ canceled: false, filePaths: [p] });
async function fileWith(name: string, data: string | Buffer): Promise<string> {
  const p = join(await b.tempDir('files'), name);
  await writeFile(p, data);
  return p;
}
/** The start of a PNG and a few bytes: the store copies pictures, it does not decode them. */
const png = (n = 1) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(`logo ${n}`)]);
const logosDir = () => join(b.userData, 'contributors');
const logoFiles = async () => (existsSync(logosDir()) ? (await readdir(logosDir())).sort() : []);

describe('contributors', () => {
  it('a picked PNG becomes the person\'s logo, kept as a copy in the data folder', async () => {
    const image = await fileWith('forge.png', png(1));
    pickPath(image);
    const r = await b.api.contributors.setLogo('Saber Smith');
    expect((b.dialogCalls.filter((c) => c.kind === 'open').at(-1)?.options as { title?: string }).title).toBe('Choose a logo for Saber Smith');
    expect(r).toEqual({ name: 'Saber Smith', logo: `data:image/png;base64,${png(1).toString('base64')}`, url: null });
    expect((await b.api.contributors.list()).find((c) => c.name === 'Saber Smith')?.logo).toBe(r?.logo);
    const kept = await logoFiles();
    expect(kept).toHaveLength(1);
    expect(await readFile(join(logosDir(), kept[0]))).toEqual(png(1));
    expect(existsSync(image)).toBe(true);
  });

  it('a cancelled dialog answers null and stores nothing', async () => {
    const before = await b.api.contributors.list();
    const files = await logoFiles();
    expect(await b.api.contributors.setLogo('Nobody Yet')).toBeNull();
    expect(await b.api.contributors.list()).toEqual(before);
    expect(await logoFiles()).toEqual(files);
  });

  it('refuses a file that is not a picture, and a picture over 2 MB', async () => {
    const before = await b.api.contributors.list();
    pickPath(await fileWith('logo.bmp', png(2)));
    expect(await refusal(b.api.contributors.setLogo('Too Odd'))).toBe('A logo must be a PNG, JPEG, WebP, GIF or SVG image');
    pickPath(await fileWith('huge.png', Buffer.alloc(2 * 1024 * 1024 + 1, 1)));
    expect(await refusal(b.api.contributors.setLogo('Too Big'))).toBe('That image is over 2 MB. A small logo is plenty.');
    expect(await b.api.contributors.list()).toEqual(before);
  });

  it('a link is stored as a full web address, removed with an empty one, and only http or https is kept', async () => {
    await b.api.contributors.setUrl('Link Person', 'example.com');
    expect((await b.api.contributors.list()).find((c) => c.name === 'Link Person')?.url).toBe('https://example.com/');
    await b.api.contributors.setUrl('Link Person', '');
    expect((await b.api.contributors.list()).some((c) => c.name === 'Link Person')).toBe(false);
    expect(await refusal(b.api.contributors.setUrl('Link Person', 'ftp://x'))).toBe('Only web addresses (http or https) can be saved');
    expect((await b.api.contributors.list()).some((c) => c.name === 'Link Person')).toBe(false);
  });

  it('matches names whatever their case, keeping the first spelling', async () => {
    await b.api.contributors.setUrl('Kyber Forge', 'kyberforge.example');
    pickPath(await fileWith('kf.png', png(3)));
    const r = await b.api.contributors.setLogo('kyber forge');
    expect(r?.name).toBe('Kyber Forge');
    const entries = (await b.api.contributors.list()).filter((c) => c.name.toLowerCase() === 'kyber forge');
    expect(entries).toEqual([{ name: 'Kyber Forge', logo: `data:image/png;base64,${png(3).toString('base64')}`, url: 'https://kyberforge.example/' }]);
  });

  it('opens a stored link in the browser, and opens nothing for a name with none', async () => {
    b.external.length = 0;
    await b.api.contributors.open('Kyber Forge');
    expect(b.external).toEqual(['https://kyberforge.example/']);
    await b.api.contributors.open('No Link Here');
    expect(b.external).toEqual(['https://kyberforge.example/']);
  });

  it('copies a logo and link to a new name, each with its own picture', async () => {
    const before = await logoFiles();
    expect(await b.api.contributors.copy('Kyber Forge', 'Kyber Forge Studio')).toBe(true);
    const people = await b.api.contributors.list();
    const from = people.find((c) => c.name === 'Kyber Forge');
    const to = people.find((c) => c.name === 'Kyber Forge Studio');
    expect(to).toEqual({ name: 'Kyber Forge Studio', logo: from?.logo, url: 'https://kyberforge.example/' });
    expect(from).toMatchObject({ url: 'https://kyberforge.example/', logo: `data:image/png;base64,${png(3).toString('base64')}` });
    expect((await logoFiles()).length).toBe(before.length + 1);
  });

  it('refuses a copy onto a name already listed, and answers false when the first has nothing', async () => {
    expect(await refusal(b.api.contributors.copy('Saber Smith', 'kyber forge studio'))).toMatch(/already has a logo or link$/);
    expect(await refusal(b.api.contributors.copy('Saber Smith', 'Kyber Forge Studio'))).toBe('Kyber Forge Studio already has a logo or link');
    expect(await b.api.contributors.copy('Never Credited', 'Someone New')).toBe(false);
    expect((await b.api.contributors.list()).some((c) => c.name === 'Someone New')).toBe(false);
  });
});

describe('the theme', () => {
  it('saves the theme chosen', async () => {
    expect(await b.api.theme.set('hoth')).toBe('hoth');
    expect((await b.readJson<{ theme?: string }>('appearance.json'))?.theme).toBe('hoth');
  });

  it('an unknown id saves the default', async () => {
    expect(await b.api.theme.set('no-such-theme')).toBe(THEMES[0].id);
    expect((await b.readJson<{ theme?: string }>('appearance.json'))?.theme).toBe(THEMES[0].id);
  });

  it('an old id answers its new one', async () => {
    expect(await b.api.theme.set('saberbench')).toBe('original');
    expect((await b.readJson<{ theme?: string }>('appearance.json'))?.theme).toBe('original');
  });
});

describe('opening paths', () => {
  it('opens the data folder and paths inside it', async () => {
    const inner = join(b.userData, 'support-test');
    await mkdir(inner, { recursive: true });
    await expect(b.api.app.openPath(b.userData)).resolves.toBeUndefined();
    await expect(b.api.app.openPath(inner)).resolves.toBeUndefined();
  });

  it('refuses paths outside the data folder, however they are written', async () => {
    const sibling = `${b.userData}-other`;
    await mkdir(sibling, { recursive: true });
    for (const p of [b.root, join(b.userData, '..', 'elsewhere'), `${b.userData}/../elsewhere`, sibling, tmpdir()]) {
      expect(await refusal(b.api.app.openPath(p)), p).toBe('Only app data paths can be opened');
    }
  });

  it('refuses a value that is not a path', async () => {
    expect(await refusal(b.api.app.openPath(42 as unknown as string))).not.toBe('');
    expect(await refusal(b.api.app.openPath(null as unknown as string))).not.toBe('');
  });
});

describe('refusals before any board or compiler', () => {
  it('previews a starter model\'s config, and refuses a value that is not a model', async () => {
    const r = await b.api.build.preview(starter('hiltwright_preview'));
    expect(typeof r.text).toBe('string');
    expect(r.text.length).toBeGreaterThan(0);
    expect(typeof r.hash).toBe('string');
    expect(Array.isArray(r.warnings)).toBe(true);
    expect(Array.isArray(r.errors)).toBe(true);
    expect(await refusal(b.api.build.preview('not a model' as unknown as SaberConfigModel))).toBe('Expected a saber model');
    expect(await refusal(b.api.build.preview(null as unknown as SaberConfigModel))).toBe('Expected a saber model');
  });

  it('refuses to build a value that is not a model', async () => {
    const plan = await b.api.library.plan('Unbuilt', starter('hiltwright_unbuilt'));
    expect(await refusal(b.api.build.run(plan.id, 'not a model' as unknown as SaberConfigModel, false))).toBe('Expected a saber model');
  });

  it('refuses flashing work for a saber it does not know, and lists no backups for one with none', async () => {
    expect(await refusal(b.api.flash.backup('nosuchsaber', 'before install'))).toBe('Unknown saber');
    expect(await refusal(b.api.flash.write('nosuchsaber', join(buildRoot, 'x.dfu')))).toBe('Unknown saber');
    expect(await refusal(b.api.flash.restore('nosuchsaber', 'x.bin'))).toBe('Unknown saber');
    expect(await b.api.flash.listBackups('nosuchsaber')).toEqual([]);
    const plan = await b.api.library.plan('No Backups', starter('hiltwright_no_backups'));
    expect(await b.api.flash.listBackups(plan.id)).toEqual([]);
  });

  it('writes only firmware from the build folder, and with no board says it is not in bootloader mode', async () => {
    const plan = await b.api.library.plan('Writer', starter('hiltwright_writer'));
    const outside = await fileWith('firmware.dfu', Buffer.alloc(64, 1));
    expect(await refusal(b.api.flash.write(plan.id, outside))).toBe('Only firmware built by Hiltwright can be written');

    const inside = join(buildRoot, 'hiltwright_writer', 'firmware.dfu');
    await mkdir(join(buildRoot, 'hiltwright_writer'), { recursive: true });
    await writeFile(inside, Buffer.alloc(64, 2));
    const calls = b.processCalls.length;
    const r = await b.api.flash.write(plan.id, inside);
    expect(r).toMatchObject({ ok: false, refused: true });
    expect(r.detail).toMatch(/not in bootloader mode/i);
    expect(b.processCalls.slice(calls).filter((c) => /dfu/i.test(c))).toEqual([]);
  });

  it('restores only a plain backup file name, and with no board says it is not in bootloader mode', async () => {
    const plan = await b.api.library.plan('Restorer', starter('hiltwright_restorer'));
    expect(await refusal(b.api.flash.restore(plan.id, '../x.bin'))).toBe('Not a backup file name');
    const r = await b.api.flash.restore(plan.id, 'x.bin');
    expect(r.ok).toBe(false);
    expect(r.detail).toMatch(/not in bootloader mode/i);
  });

  it('notes a bootloader\'s board from its flash size, and its serial belongs to one saber at a time', async () => {
    const first = await b.api.library.plan('Boot One', starter('hiltwright_boot_one'));
    const second = await b.api.library.plan('Boot Two', starter('hiltwright_boot_two'));
    expect((await b.api.library.noteBootloader(first.id, { serial: 'ABC123', flashBytes: 262144 })).bootloader).toMatchObject({ serial: 'ABC123', flashBytes: 262144, board: 'V2' });
    expect(await refusal(b.api.library.noteBootloader(first.id, { serial: 'ABC123', flashBytes: 1048576 }))).not.toBe('');
    expect((await b.api.library.noteBootloader(second.id, { serial: 'ABC123', flashBytes: 524288 })).bootloader).toMatchObject({ serial: 'ABC123', board: 'V3' });
    const listed = await b.api.library.list();
    expect(listed.find((s) => s.id === first.id)?.bootloader?.serial).not.toBe('ABC123');
    expect(listed.find((s) => s.id === second.id)?.bootloader?.serial).toBe('ABC123');
  });

  it('links a card to one saber at a time, upper-casing its serial, and refuses a serial too long', async () => {
    const first = await b.api.library.plan('Card One', starter('hiltwright_card_one'));
    const second = await b.api.library.plan('Card Two', starter('hiltwright_card_two'));
    const r = await b.api.library.linkCard(first.id, { serial: '5a1c3f0e', label: 'SABER' });
    expect(r.cards?.map((c) => c.serial)).toEqual(['5A1C3F0E']);
    await b.api.library.linkCard(second.id, { serial: '5a1c3f0e', label: 'SABER' });
    const listed = await b.api.library.list();
    expect(listed.find((s) => s.id === first.id)?.cards ?? []).toEqual([]);
    expect(listed.find((s) => s.id === second.id)?.cards?.map((c) => c.serial)).toEqual(['5A1C3F0E']);
    expect(await refusal(b.api.library.linkCard(first.id, { serial: '0123456789ABCDEF0', label: null }))).not.toBe('');
  });

  it('wanting no serial, or one that is no serial, answers 0 and runs nothing', async () => {
    const calls = b.processCalls.length;
    expect(await b.api.usb.wantSerial(null)).toBe(0);
    expect(await b.api.usb.wantSerial('not a serial!')).toBe(0);
    expect(b.processCalls.length).toBe(calls);
  });

  it('a font\'s blank name falls back to its folder, the heart comes and goes, and an unknown folder or a path is refused', async () => {
    const src = join(await b.tempDir('downloads'), 'Heart_Font');
    await mkdir(src, { recursive: true });
    for (const [n, s] of [['hum01.wav', 1], ['out01.wav', 2], ['in01.wav', 3], ['clsh01.wav', 4], ['swng01.wav', 5]] as const) await writeFile(join(src, n), wav(10, s));
    pickPath(src);
    expect((await b.api.fontLibrary.addFolder())?.added).toEqual(['Heart_Font']);

    const named = await b.api.fontLibrary.setMeta('Heart_Font', { name: '  ' });
    expect(named.meta.name.trim()).not.toBe('');
    expect(['Heart_Font', 'Heart Font']).toContain(named.meta.name);
    expect((await b.api.fontLibrary.setMeta('Heart_Font', { favourite: true })).meta.favourite).toBe(true);
    expect((await b.api.fontLibrary.list()).find((f) => f.folder === 'Heart_Font')?.meta.favourite).toBe(true);
    expect((await b.api.fontLibrary.setMeta('Heart_Font', { favourite: false })).meta.favourite).toBeUndefined();
    expect((await b.api.fontLibrary.list()).find((f) => f.folder === 'Heart_Font')?.meta.favourite).toBeUndefined();

    expect(await refusal(b.api.fontLibrary.setMeta('No_Such_Font', { notes: 'x' }))).not.toBe('');
    expect(await refusal(b.api.fontLibrary.setMeta('../Heart_Font', { notes: 'x' }))).not.toBe('');
    expect(await refusal(b.api.fontLibrary.setMeta(join(b.userData, 'fonts', 'Heart_Font'), { notes: 'x' }))).not.toBe('');
  });
});

describe('the diagnostics file', () => {
  const supportDir = () => join(b.userData, 'support');
  const snapshot = (saberId: string | null): ConnectionSnapshot => ({ status: 'disconnected', error: null, port: null, board: null, pauses: 0, saberId });
  const pad = (n: number) => String(n).padStart(2, '0');
  const stampOf = (d: Date) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  const textOf = async (file: string) => readFile(join(supportDir(), basename(file)), 'utf8');

  // The redactor asks Windows for the home folder's 8.3 short name with spawnSync. So the diagnostics file never names
  // this computer's real home folder, these tests use one whose name holds a '%', which the redactor never asks about.
  const savedHome = { USERPROFILE: process.env.USERPROFILE, HOME: process.env.HOME };
  beforeAll(async () => {
    const home = join(b.root, 'home%test');
    await mkdir(home, { recursive: true });
    process.env.USERPROFILE = home;
    process.env.HOME = home;
  });
  afterAll(() => {
    for (const [k, v] of Object.entries(savedHome)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  });

  it('is written into the support folder under a dated name, with CRLF line ends; a second in the same second gets -2', async () => {
    const at = new Date(2026, 10, 5, 14, 30, 15);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(at);
    try {
      const first = await b.api.support.save(snapshot(null));
      const second = await b.api.support.save(snapshot(null));
      expect(basename(first.file)).toBe(`hiltwright-diagnostics-${stampOf(at)}.txt`);
      expect(basename(second.file)).toBe(`hiltwright-diagnostics-${stampOf(at)}-2.txt`);
      const text = await textOf(first.file);
      expect(text).toContain('\r\n');
      expect(/[^\r]\n/.test(text)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('names the planned saber the snapshot names, and says no saber was chosen for an unknown id or none', async () => {
    const plan = await b.api.library.plan('Diagnostic Ember', starter('hiltwright_diag_ember'));
    expect(await textOf((await b.api.support.save(snapshot(plan.id))).file)).toContain('Diagnostic Ember');
    const unknown = await textOf((await b.api.support.save(snapshot('0123456789ab'))).file);
    expect(unknown).toMatch(/no saber (was )?chosen/i);
    expect(unknown).not.toContain('Diagnostic Ember');
    expect(await textOf((await b.api.support.save(snapshot(null))).file)).toMatch(/no saber (was )?chosen/i);
  });

  it('cleans a snapshot of the wrong shape instead of refusing it', async () => {
    const r = await b.api.support.save(null as unknown as ConnectionSnapshot);
    expect(existsSync(join(supportDir(), basename(r.file)))).toBe(true);
    const odd = await b.api.support.save({ status: 42, saberId: { x: 1 }, board: 'yes' } as unknown as ConnectionSnapshot);
    expect(existsSync(join(supportDir(), basename(odd.file)))).toBe(true);
  });

  it('after a refused build, the last build section names the problem', async () => {
    const plan = await b.api.library.plan('Refused Build', starter('hiltwright_refused_build'));
    await refusal(b.api.build.run(plan.id, 'not a model' as unknown as SaberConfigModel, false));
    const text = await textOf((await b.api.support.save(snapshot(plan.id))).file);
    const at = text.indexOf('Last build');
    expect(at).toBeGreaterThanOrEqual(0);
    const next = text.indexOf('==', text.indexOf('==', at) + 2);
    expect(text.slice(at, next < 0 ? undefined : next)).toContain('Expected a saber model');
  });

  it('keeps no more than ten diagnostics files', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      for (let i = 0; i < 12; i++) {
        vi.setSystemTime(new Date(2026, 10, 6, 9, 0, i));
        await b.api.support.save(snapshot(null));
      }
    } finally {
      vi.useRealTimers();
    }
    const kept = (await readdir(supportDir())).filter((n) => /^hiltwright-diagnostics-/.test(n));
    expect(kept.length).toBeLessThanOrEqual(10);
    // The newest is among them.
    expect(kept).toContain(`hiltwright-diagnostics-${stampOf(new Date(2026, 10, 6, 9, 0, 11))}.txt`);
  });
});
