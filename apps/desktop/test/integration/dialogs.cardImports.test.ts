// Integration: what the page brings onto a card through a dialog, through the real preload and handlers. Voice packs
// (the catalogue beside the app, a zip the owner picks, installing onto a located card), a Xenopixel card's fonts
// converted onto a ProffieOS card, a font folder for Fonts & SD, and config and prop files read from this computer.
// Paths a handler acts on must have come from its own dialog or look; anything else is refused.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { basename, join } from 'node:path';
import type { CardInfo, VoicePackCatalogue, VoicePackCataloguePack } from '../../src/shared/api';
import { writeZip } from '../../src/main/zip';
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

/** A folder laid out like a ProffieOS card: a Vader font, common/ with a boot sound and an old menu sound, tracks/. */
async function makeCard(prefix = 'card'): Promise<string> {
  const root = await b.tempDir(prefix);
  await mkdir(join(root, 'Vader'), { recursive: true });
  await writeFile(join(root, 'Vader', 'hum01.wav'), wav(20, 1));
  await writeFile(join(root, 'Vader', 'clsh01.wav'), wav(10, 2));
  await mkdir(join(root, 'common'), { recursive: true });
  await writeFile(join(root, 'common', 'boot.wav'), wav(5, 3));
  await writeFile(join(root, 'common', 'mup.wav'), wav(6, 4));
  await mkdir(join(root, 'tracks'), { recursive: true });
  await writeFile(join(root, 'tracks', 'march.wav'), wav(30, 4));
  return root;
}

/** Look for cards with HILTWRIGHT_SD_ROOT at `root`, as the app does before naming a card. */
async function locate(root: string): Promise<CardInfo> {
  process.env.HILTWRIGHT_SD_ROOT = root;
  const card = (await b.api.sd.locate()).find((c) => c.root === root);
  if (!card) throw new Error(`sd.locate did not find the card at ${root}`);
  return card;
}

const pickPath = (p: string) => b.dialogs.open.push({ canceled: false, filePaths: [p] });

/** A file in a fresh folder of its own. */
async function fileWith(name: string, data: string | Buffer): Promise<string> {
  const p = join(await b.tempDir('files'), name);
  await writeFile(p, data);
  return p;
}

// ---- voice packs ----

/** A version 2 Fett263 voice pack zip, wrapped the way the downloads are: a folder, then common/. */
async function voiceZip(at: string, stem = 'ProffieOS_V2_Voicepack_Test', version = 2): Promise<string> {
  const file = join(at, `${stem}.zip`);
  await writeZip(file, [
    { name: `${stem}/a_ReadMe.txt`, data: 'Test voice pack - Somebody 2024\r\n\r\nthanks' },
    { name: `${stem}/common/voicepack.ini`, data: `voice_pack_version=${version}\n` },
    { name: `${stem}/common/mnum/mnum1.wav`, data: wav(4, 11) },
    { name: `${stem}/common/mnum/mnum2.wav`, data: wav(4, 12) },
    { name: `${stem}/common/mup.wav`, data: wav(4, 13) },
    { name: `${stem}/common/LICENSE.txt`, data: 'Menu prompts (c) 2024 Somebody, CC BY 4.0' },
  ]);
  return file;
}

const catDir = () => join(b.root, 'app', 'resources', 'voicepack');
const cacheDir = () => join(b.userData, 'voice-packs');

async function catPack(id: string, data: Buffer): Promise<VoicePackCataloguePack> {
  return {
    id, name: `Pack ${id}`, group: 'Characters', author: 'Somebody', year: 2024, about: 'a test pack', version: 2, files: 5, bytes: data.length,
    asset: `${id}.zip`, assetBytes: data.length, sha256: createHash('sha256').update(data).digest('hex'), picture: null,
  };
}

/** Write the catalogue beside the app: a bundled pack (its zip there too), one downloaded before, one only on the release. */
async function writeCatalogue(over: Partial<VoicePackCatalogue> = {}): Promise<VoicePackCatalogue> {
  await mkdir(catDir(), { recursive: true });
  await mkdir(cacheDir(), { recursive: true });
  const scratch = await b.tempDir('zips');
  const bundled = await readFile(await voiceZip(scratch, 'Bundled_Pack'));
  const cached = await readFile(await voiceZip(scratch, 'Cached_Pack'));
  const remote = await readFile(await voiceZip(scratch, 'Remote_Pack'));
  await writeFile(join(catDir(), 'bundled-pack.zip'), bundled);
  await writeFile(join(cacheDir(), 'cached-pack.zip'), cached);
  const cat: VoicePackCatalogue = {
    release: 'voicepacks-test', baseUrl: 'https://releases.example/voicepacks/', bundled: 'bundled-pack',
    credit: 'Voice packs by Somebody', support: 'https://support.example/somebody', source: 'https://forum.example/thread/1',
    packs: [await catPack('bundled-pack', bundled), await catPack('cached-pack', cached), await catPack('remote-pack', remote)],
    ...over,
  };
  await writeFile(join(catDir(), 'catalogue.json'), JSON.stringify(cat, null, 2));
  return cat;
}

describe('voice packs', () => {
  it('with no catalogue: no packs, no links, and installing by id is refused', async () => {
    await rm(catDir(), { recursive: true, force: true });
    expect(await b.api.sd.voicePacks()).toEqual({ packs: [], support: null, source: null, credit: null });
    const card = await locate(await makeCard('nocat-card'));
    const before = await tree(card.root);
    expect(await refusal(b.api.sd.installVoicePack(card.root, { pack: 'bundled-pack' }, card.volumeId))).toBe('This copy of Hiltwright has no voice pack list. Choose a voice pack zip instead.');
    expect(await refusal(b.api.sd.openVoicePackLink('support'))).toBe('No such link');
    expect(b.external).toEqual([]);
    expect(await tree(card.root)).toEqual(before);
  });

  it('lists each catalogue pack with whether this computer has it, and the catalogue\'s links and credit', async () => {
    const cat = await writeCatalogue();
    const r = await b.api.sd.voicePacks();
    expect(r.support).toBe(cat.support);
    expect(r.source).toBe(cat.source);
    expect(r.credit).toBe(cat.credit);
    expect(r.packs.map((p) => [p.id, p.have])).toEqual([['bundled-pack', 'bundled'], ['cached-pack', 'downloaded'], ['remote-pack', null]]);
    expect(r.packs[0]).toMatchObject({ name: 'Pack bundled-pack', asset: 'bundled-pack.zip', assetBytes: cat.packs[0].assetBytes });
  });

  it('a bundled zip of the wrong size is not counted as here', async () => {
    await writeCatalogue();
    await writeFile(join(catDir(), 'bundled-pack.zip'), 'too short');
    expect((await b.api.sd.voicePacks()).packs.find((p) => p.id === 'bundled-pack')?.have).toBeNull();
  });

  it('opens exactly the catalogue\'s support and source addresses, and nothing else', async () => {
    const cat = await writeCatalogue();
    b.external.length = 0;
    await b.api.sd.openVoicePackLink('support');
    await b.api.sd.openVoicePackLink('source');
    expect(b.external).toEqual([cat.support, cat.source]);

    b.external.length = 0;
    expect(await refusal(b.api.sd.openVoicePackLink('credit' as 'support'))).toBe('No such link');
    expect(await refusal(b.api.sd.openVoicePackLink('release' as 'support'))).toBe('No such link');
    await writeCatalogue({ support: 'http://insecure.example/somebody', source: 'javascript:alert(1)' });
    expect(await refusal(b.api.sd.openVoicePackLink('support'))).toBe('No such link');
    expect(await refusal(b.api.sd.openVoicePackLink('source'))).toBe('No such link');
    expect(b.external).toEqual([]);
  });

  it('picking a zip: cancelled is null; a pack is checked and described; a zip with no pack is refused', async () => {
    expect(await b.api.sd.pickVoicePack()).toBeNull();

    const zip = await voiceZip(await b.tempDir('picked'));
    pickPath(zip);
    const info = await b.api.sd.pickVoicePack();
    expect(info).toEqual({ file: zip, name: 'ProffieOS V2 Voicepack Test', version: 2, files: 5, bytes: expect.any(Number), credit: 'Menu prompts (c) 2024 Somebody, CC BY 4.0' });
    expect(Object.keys(info!).sort()).toEqual(['bytes', 'credit', 'file', 'files', 'name', 'version']);
    expect(info!.bytes).toBeGreaterThan(0);

    const empty = join(await b.tempDir('picked'), 'not_a_pack.zip');
    await writeZip(empty, [{ name: 'readme.txt', data: 'no sounds here' }]);
    pickPath(empty);
    expect(await refusal(b.api.sd.pickVoicePack())).toMatch(/^That zip has no voice pack in it/);
  });

  it('refuses to install a zip that was not picked, and leaves the card unchanged', async () => {
    const card = await locate(await makeCard('unpicked-card'));
    const before = await tree(card.root);
    const stray = await voiceZip(await b.tempDir('stray'), 'Stray_Pack');
    expect(await refusal(b.api.sd.installVoicePack(card.root, { file: stray }, card.volumeId))).toBe('Choose the voice pack zip first');
    expect(await tree(card.root)).toEqual(before);
  });

  it('installs a picked zip into the card\'s common folder, keeping a copy of what it replaces, with progress named after the zip', async () => {
    const zip = await voiceZip(await b.tempDir('install'));
    pickPath(zip);
    const info = await b.api.sd.pickVoicePack();
    const card = await locate(await makeCard('voice-card'));
    const oldMup = await readFile(join(card.root, 'common', 'mup.wav'));

    const progress: { name: string; done: number; total: number }[] = [];
    const off = b.api.sd.onCopyProgress((p) => progress.push(p));
    const r = await b.api.sd.installVoicePack(card.root, { file: info!.file }, card.volumeId);
    off();

    expect(r.status).toMatchObject({ ini: true, version: 2, menuSounds: true });
    expect(r.replaced).toBe(1);
    expect(r.backup).not.toBeNull();
    expect(await readFile(join(r.backup!, 'mup.wav'))).toEqual(oldMup);
    expect((await readdir(join(card.root, 'common'))).sort()).toEqual(['LICENSE.txt', 'boot.wav', 'mnum', 'mup.wav', 'voicepack.ini']);
    expect((await readdir(join(card.root, 'common', 'mnum'))).sort()).toEqual(['mnum1.wav', 'mnum2.wav']);
    expect(await readFile(join(card.root, 'common', 'voicepack.ini'), 'utf8')).toContain('voice_pack_version=2');

    expect(progress.length).toBeGreaterThan(0);
    const names = new Set(progress.map((p) => p.name));
    expect(names.size).toBe(1);
    expect([basename(zip), basename(zip, '.zip'), info!.name]).toContain([...names][0]);
    expect(Math.max(...progress.map((p) => p.done))).toBe(progress[0].total);
  });

  it('refuses a card root that no look returned', async () => {
    const zip = await voiceZip(await b.tempDir('unknown-root'));
    pickPath(zip);
    await b.api.sd.pickVoicePack();
    const other = await makeCard('unlooked-voice');
    const card = await locate(await makeCard('looked-voice'));
    const before = await tree(other);
    expect(await refusal(b.api.sd.installVoicePack(other, { file: zip }, card.volumeId))).toBe('Unknown card');
    expect(await tree(other)).toEqual(before);
  });

  it('installs the bundled pack by id with no download', async () => {
    await writeCatalogue();
    const card = await locate(await makeCard('bundled-card'));
    const r = await b.api.sd.installVoicePack(card.root, { pack: 'bundled-pack' }, card.volumeId);
    expect(r.status).toMatchObject({ ini: true, version: 2, menuSounds: true });
    expect((await readdir(join(card.root, 'common', 'mnum'))).sort()).toEqual(['mnum1.wav', 'mnum2.wav']);
  });

  it('refuses an id it does not know, and a pack that would need downloading, leaving the card unchanged', async () => {
    await writeCatalogue();
    const card = await locate(await makeCard('refused-voice'));
    const before = await tree(card.root);
    expect(await refusal(b.api.sd.installVoicePack(card.root, { pack: 'no-such-pack' }, card.volumeId))).toBe('Hiltwright does not know that voice pack');
    expect(await refusal(b.api.sd.installVoicePack(card.root, { pack: 'remote-pack' }, card.volumeId))).not.toBe('');
    expect(await tree(card.root)).toEqual(before);
  });
});

// ---- Xenopixel ----

/** A Xenopixel card: slot 1 named in fontconfig.ini, slot 3 with no fontconfig.ini, slot 12 with no sounds. */
async function makeXenoCard(prefix: string): Promise<string> {
  const card = await b.tempDir(prefix);
  for (const s of ['1', '3', '12', 'setting']) await mkdir(join(card, s));
  await writeFile(join(card, '1', 'fontconfig.ini'), '"Proffie Gold=(255,165,0),1,0,1,0,0,0,200,500"\r\n');
  for (const f of ['hum (1).wav', 'in (1).wav', 'out (1).wav', 'clash (1).wav', 'clash (2).wav', 'swing (1).wav', 'blaster (1).wav', 'track (1).wav']) await writeFile(join(card, '1', f), wav(30));
  for (const f of ['hum (1).wav', 'out (1).wav']) await writeFile(join(card, '3', f), wav(30));
  await writeFile(join(card, '12', 'readme.txt'), 'empty slot');
  await writeFile(join(card, 'setting', 'config.ini'), 'volume=50');
  return card;
}

describe('a Xenopixel card', () => {
  let xeno = '';
  let gold = '';

  it('refuses a conversion before any card was chosen', async () => {
    const src = await makeXenoCard('xeno-early');
    const card = await locate(await makeCard('xeno-early-dest'));
    const before = await tree(card.root);
    expect(await refusal(b.api.importer.xenoFont(join(src, '1'), card.root, 'Proffie Gold', false, card.volumeId))).toBe('Choose the Xenopixel card first');
    expect(await tree(card.root)).toEqual(before);
  });

  it('a cancelled folder dialog answers null', async () => {
    expect(await b.api.importer.pickXeno()).toBeNull();
  });

  it('lists one entry per slot with sounds, in slot order, named from fontconfig.ini or by slot', async () => {
    xeno = await makeXenoCard('xeno');
    pickPath(xeno);
    const r = await b.api.importer.pickXeno();
    expect(r?.root).toBe(xeno);
    expect(r?.fonts.map((f) => f.slot)).toEqual(['1', '3']);
    expect(r?.fonts[0]).toMatchObject({ slot: '1', path: join(xeno, '1'), name: 'Proffie Gold', folder: 'Proffie Gold', hex: '#ffa500', colorWord: '65535,42405,0', sounds: 7, tracks: 1 });
    expect(r?.fonts[0].bytes).toBeGreaterThan(0);
    expect(r?.fonts[1]).toMatchObject({ slot: '3', name: 'Font 3', sounds: 2, tracks: 0 });
    gold = r!.fonts[0].path;
  });

  it('a folder with no numbered slots lists no fonts', async () => {
    const plain = await b.tempDir('not-xeno');
    await mkdir(join(plain, 'Ember'));
    await writeFile(join(plain, 'Ember', 'hum01.wav'), wav(10));
    pickPath(plain);
    expect(await b.api.importer.pickXeno()).toEqual({ root: plain, fonts: [] });
    // Back to the real card for the conversions below.
    pickPath(xeno);
    expect((await b.api.importer.pickXeno())?.fonts).toHaveLength(2);
  });

  it('converts a scanned font onto a located card with ProffieOS names, leaving the Xenopixel folder as it was', async () => {
    const source = await tree(xeno);
    const card = await locate(await makeCard('xeno-dest'));
    const entry = await b.api.importer.xenoFont(gold, card.root, 'Proffie Gold', false, card.volumeId);
    expect(entry.name).toBe('Proffie Gold');
    expect((await readdir(join(card.root, 'Proffie Gold'))).sort()).toEqual(['blst01.wav', 'clsh01.wav', 'clsh02.wav', 'hum01.wav', 'in01.wav', 'out01.wav', 'swng01.wav', 'tracks']);
    expect(await readdir(join(card.root, 'Proffie Gold', 'tracks'))).toEqual(['track01.wav']);
    expect(await tree(xeno)).toEqual(source);

    const after = await tree(card.root);
    expect(await refusal(b.api.importer.xenoFont(gold, card.root, 'Proffie Gold', false, card.volumeId))).toBe('Proffie Gold is already on the card');
    expect(await tree(card.root)).toEqual(after);
  });

  it('refuses a path not in the scan, a card no look returned, and folder names the card cannot use', async () => {
    const card = await locate(await makeCard('xeno-refusals'));
    const before = await tree(card.root);
    const elsewhere = await makeXenoCard('xeno-unscanned');
    expect(await refusal(b.api.importer.xenoFont(join(elsewhere, '1'), card.root, 'Elsewhere', false, card.volumeId))).toBe('Choose the Xenopixel card first');

    const unlooked = await makeCard('xeno-unlooked');
    const unlookedBefore = await tree(unlooked);
    expect(await refusal(b.api.importer.xenoFont(gold, unlooked, 'Proffie Gold', false, card.volumeId))).toBe('Unknown card');
    expect(await tree(unlooked)).toEqual(unlookedBefore);

    for (const bad of ['a\\b', 'a/b', 'a:b', 'a*b', 'a?b', 'a"b', 'a<b', 'a>b', 'a|b', 'a;b', 'a,b', '..']) {
      expect(await refusal(b.api.importer.xenoFont(gold, card.root, bad, false, card.volumeId)), bad).toBe('That folder name cannot be used on the card');
    }
    expect(await tree(card.root)).toEqual(before);
  });

  it('after another card is chosen, the first card\'s fonts are refused', async () => {
    const second = await makeXenoCard('xeno-second');
    pickPath(second);
    expect((await b.api.importer.pickXeno())?.root).toBe(second);
    const card = await locate(await makeCard('xeno-after-second'));
    const before = await tree(card.root);
    expect(await refusal(b.api.importer.xenoFont(gold, card.root, 'Proffie Gold', false, card.volumeId))).toBe('Choose the Xenopixel card first');
    expect(await tree(card.root)).toEqual(before);
    // The new card's own font is accepted.
    await b.api.importer.xenoFont(join(second, '1'), card.root, 'Second Gold', false, card.volumeId);
    expect(existsSync(join(card.root, 'Second Gold', 'hum01.wav'))).toBe(true);
  });
});

// ---- a font folder for Fonts & SD ----

describe('a font folder for a card', () => {
  it('a cancelled pick answers null, and a font folder that was never picked is not copied', async () => {
    expect(await b.api.sd.pickFont()).toBeNull();
    const src = join(await b.tempDir('never-picked'), 'Unpicked');
    await mkdir(src);
    await writeFile(join(src, 'hum01.wav'), wav(20, 5));
    await writeFile(join(src, 'out01.wav'), wav(10, 6));
    await writeFile(join(src, 'in01.wav'), wav(10, 7));
    await writeFile(join(src, 'clsh01.wav'), wav(10, 8));
    const card = await locate(await makeCard('unpicked-font'));
    const before = await tree(card.root);
    expect(await refusal(b.api.sd.copyFont(src, card.root, false, card.volumeId))).toBe('Pick the font folder first');
    expect(await tree(card.root)).toEqual(before);
  });
});

// ---- config and prop files ----

describe('a config file from this computer', () => {
  it('answers the picked file\'s name and text', async () => {
    const text = '#ifdef CONFIG_TOP\n#include "proffieboard_v2_config.h"\n#endif\n';
    pickPath(await fileWith('my_saber.h', text));
    expect(await b.api.sd.pickConfig()).toEqual({ name: 'my_saber.h', text });
  });

  it('a cancelled dialog answers null', async () => {
    expect(await b.api.sd.pickConfig()).toBeNull();
  });

  it('refuses a file over 512 KB', async () => {
    pickPath(await fileWith('huge_config.h', Buffer.alloc(512 * 1024 + 1, 0x20)));
    expect(await refusal(b.api.sd.pickConfig())).toBe('huge_config.h is far bigger than a config file should be.');
  });
});

describe('a prop file from this computer', () => {
  it('checks a prop header and keeps a copy under its hash', async () => {
    const text = '// my prop\n#define PROP_TYPE SaberFett263Buttons\nclass SaberFett263Buttons {};\n';
    pickPath(await fileWith('my_prop.h', text));
    const r = await b.api.build.pickProp();
    const sha256 = createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');
    expect(r).toEqual({ file: 'my_prop.h', sha256, propType: 'SaberFett263Buttons', like: 'fett263' });
    expect(await readFile(join(b.userData, 'custom-props', `${sha256}.h`), 'utf8')).toBe(text);
  });

  it('refuses a file that is not a .h header', async () => {
    pickPath(await fileWith('my_prop.txt', '#define PROP_TYPE SaberFett263Buttons\n'));
    expect(await refusal(b.api.build.pickProp())).toBe('A prop file is a .h header file.');
  });

  it('refuses a header with no PROP_TYPE', async () => {
    pickPath(await fileWith('not_a_prop.h', '#define NUM_BLADES 1\n'));
    expect(await refusal(b.api.build.pickProp())).toMatch(/^not_a_prop\.h has no "#define PROP_TYPE"/);
  });

  it('refuses a binary file', async () => {
    pickPath(await fileWith('binary.h', Buffer.from([0x23, 0x64, 0x00, 0x01, 0x02, 0xff, 0x00])));
    expect(await refusal(b.api.build.pickProp())).toBe('binary.h is not a text file.');
  });

  it('a cancelled dialog answers null', async () => {
    expect(await b.api.build.pickProp()).toBeNull();
  });
});
