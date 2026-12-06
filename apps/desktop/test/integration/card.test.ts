// Integration: fonts onto a card across the bridge. A font folder added to the library through the folder dialog,
// a .hwpack font pack, the card found by sd.locate (HILTWRIGHT_SD_ROOT standing in for a card in a reader), copy
// progress reaching the page, and card roots that only a look can name.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { CardInfo } from '../../src/shared/api';
import { writePack } from '../../src/main/hwpack';
import { openBridge, refusal, wav, type Bridge } from './bridge';

let b: Bridge;
beforeAll(async () => { b = await openBridge(); });
afterAll(async () => { await b?.close(); });

/** Every file under `dir`, by path within it, with a hash of its bytes. */
async function tree(dir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const rel of (await readdir(dir, { recursive: true })).map(String).sort()) {
    const p = join(dir, rel);
    if ((await stat(p)).isFile()) out[rel.replace(/\\/g, '/')] = createHash('sha256').update(await readFile(p)).digest('hex');
  }
  return out;
}

/** A folder laid out like a ProffieOS card: a Vader font, common/ and tracks/. */
async function makeCard(prefix = 'card'): Promise<string> {
  const root = await b.tempDir(prefix);
  await mkdir(join(root, 'Vader'), { recursive: true });
  await writeFile(join(root, 'Vader', 'hum01.wav'), wav(20, 1));
  await writeFile(join(root, 'Vader', 'clsh01.wav'), wav(10, 2));
  await mkdir(join(root, 'common'), { recursive: true });
  await writeFile(join(root, 'common', 'boot.wav'), wav(5, 3));
  await mkdir(join(root, 'tracks'), { recursive: true });
  await writeFile(join(root, 'tracks', 'march.wav'), wav(30, 4));
  return root;
}

/** A polyphonic font folder on this computer, outside the library, with a track inside it. */
async function makeFontSource(name: string, seed: number): Promise<string> {
  const dir = join(await b.tempDir('downloads'), name);
  await mkdir(join(dir, 'clsh'), { recursive: true });
  await mkdir(join(dir, 'tracks'), { recursive: true });
  const files: Record<string, Buffer> = {
    'hum01.wav': wav(40, seed), 'out01.wav': wav(12, seed + 1), 'in01.wav': wav(12, seed + 2),
    'clsh/001.wav': wav(8, seed + 3), 'clsh/002.wav': wav(8, seed + 4), 'swingl01.wav': wav(9, seed + 5), 'swingh01.wav': wav(9, seed + 6),
    'tracks/theme.wav': wav(50, seed + 7),
  };
  for (const [rel, data] of Object.entries(files)) await writeFile(join(dir, ...rel.split('/')), data);
  return dir;
}

/** Look for cards with HILTWRIGHT_SD_ROOT at `root`, as the app does before naming a card, and return that card. */
async function locate(root: string): Promise<CardInfo> {
  process.env.HILTWRIGHT_SD_ROOT = root;
  const cards = await b.api.sd.locate();
  const card = cards.find((c) => c.root === root);
  if (!card) throw new Error(`sd.locate did not find the card at ${root}: ${JSON.stringify(cards)}`);
  return card;
}

/** Add a font folder to the library through the folder dialog, answered with `src`. */
async function addToLibrary(src: string) {
  b.dialogs.open.push({ canceled: false, filePaths: [src] });
  return b.api.fontLibrary.addFolder();
}

describe('card roots come only from a look', () => {
  it('before any look, even the stand-in card\'s own root is refused', async () => {
    const root = await makeCard('unlooked');
    process.env.HILTWRIGHT_SD_ROOT = root;
    const before = await tree(root);
    expect(await refusal(b.api.sd.listFonts(root))).not.toBe('');
    expect(await refusal(b.api.sd.hasFolder(root, 'Vader'))).not.toBe('');
    expect(await tree(root)).toEqual(before);
  });

  it('refuses a folder that holds fonts but was not returned by sd.locate, and writes nothing to it', async () => {
    const card = await locate(await makeCard('looked'));
    const other = await makeCard('elsewhere');
    const before = await tree(other);
    const src = await makeFontSource('Stray', 300);
    expect((await addToLibrary(src))?.added).toEqual(['Stray']);

    expect(await refusal(b.api.sd.listFonts(other))).not.toBe('');
    expect(await refusal(b.api.sd.listTracks(other))).not.toBe('');
    expect(await refusal(b.api.sd.hasFolder(other, 'Vader'))).not.toBe('');
    expect(await refusal(b.api.sd.readFont(other, 'Vader'))).not.toBe('');
    // A write with the looked-at card's volume (the same drive here) is still refused: the root was never looked at.
    expect(await refusal(b.api.fontLibrary.copyToCard('Stray', other, false, card.volumeId))).not.toBe('');
    // A font picked through the dialog, as Fonts & SD does, is still refused for a root no look returned.
    b.dialogs.open.push({ canceled: false, filePaths: [src] });
    expect((await b.api.sd.pickFont())?.name).toBe('Stray');
    expect(await refusal(b.api.sd.copyFont(src, other, false, card.volumeId))).not.toBe('');
    expect(await refusal(b.api.sd.clearPresets(other, '0123456789ab', card.volumeId))).not.toBe('');
    expect(await tree(other)).toEqual(before);
  });

  it('refuses a folder inside the card that was looked at', async () => {
    const card = await locate(await makeCard('parent'));
    const inner = join(card.root, 'Vader');
    expect(await refusal(b.api.sd.listFonts(inner))).not.toBe('');
  });
});

describe('fonts onto a card', () => {
  it('a font folder added from disk is listed in the library and kept in its folder', async () => {
    const src = await makeFontSource('Kyber', 10);
    const lines: string[] = [];
    const off = b.api.fontLibrary.onProgress((l) => lines.push(l));
    const result = await addToLibrary(src);
    off();
    expect(result?.added).toEqual(['Kyber']);
    expect(b.dialogCalls.at(-1)?.kind).toBe('open');
    expect(lines.length).toBeGreaterThan(0);

    const listed = (await b.api.fontLibrary.list()).find((f) => f.folder === 'Kyber');
    expect(listed).toBeDefined();
    expect(listed?.support.smoothSwing).toBe(true);
    const status = await b.api.fontLibrary.status();
    expect(await tree(join(status.root, 'Kyber'))).toEqual(await tree(src));
    // The original stays where it was.
    expect(Object.keys(await tree(src))).toContain('hum01.wav');
  });

  it('a cancelled folder dialog adds nothing', async () => {
    const before = (await b.api.fontLibrary.list()).map((f) => f.folder);
    expect(await b.api.fontLibrary.addFolder()).toBeNull();
    expect((await b.api.fontLibrary.list()).map((f) => f.folder)).toEqual(before);
  });

  it('copies a library font onto the located card byte for byte, with progress reaching the page', async () => {
    const src = await makeFontSource('Ember', 20);
    expect((await addToLibrary(src))?.added).toEqual(['Ember']);
    const card = await locate(await makeCard('ember-card'));
    expect(card.proffie).toBe(true);

    const progress: { name: string; done: number; total: number }[] = [];
    const off = b.api.sd.onCopyProgress((p) => progress.push(p));
    const entry = await b.api.fontLibrary.copyToCard('Ember', card.root, false, card.volumeId);
    off();
    expect(entry.name).toBe('Ember');

    const onCard = await b.api.sd.listFonts(card.root);
    expect(onCard.map((f) => f.name).sort()).toEqual(['Ember', 'Vader']);
    expect(await tree(join(card.root, 'Ember'))).toEqual(await tree(src));
    expect(await b.api.sd.hasFolder(card.root, 'Ember')).toBe(true);

    const files = Object.keys(await tree(src)).length;
    expect(progress.length).toBeGreaterThan(0);
    expect(progress.every((p) => p.name === 'Ember' && p.total === files)).toBe(true);
    expect(Math.max(...progress.map((p) => p.done))).toBe(files);
  });

  it('a progress listener the page has removed hears nothing more', async () => {
    const src = await makeFontSource('Quiet', 40);
    await addToLibrary(src);
    const card = await locate(await makeCard('quiet-card'));
    const heard: unknown[] = [];
    const off = b.api.sd.onCopyProgress((p) => heard.push(p));
    off();
    await b.api.fontLibrary.copyToCard('Quiet', card.root, false, card.volumeId);
    expect(heard).toEqual([]);
  });

  it('copying the same font again without replace is refused, and the card is unchanged', async () => {
    const src = await makeFontSource('Twice', 50);
    await addToLibrary(src);
    const card = await locate(await makeCard('twice-card'));
    await b.api.fontLibrary.copyToCard('Twice', card.root, false, card.volumeId);
    const before = await tree(card.root);
    const said = await refusal(b.api.fontLibrary.copyToCard('Twice', card.root, false, card.volumeId));
    expect(said).toMatch(/Twice/);
    expect(await tree(card.root)).toEqual(before);
    expect((await readdir(card.root)).filter((n) => n.startsWith('.'))).toEqual([]);
  });

  it('with replace, the font on the card becomes the library\'s copy', async () => {
    const src = await makeFontSource('Swap', 60);
    await addToLibrary(src);
    const card = await locate(await makeCard('swap-card'));
    await mkdir(join(card.root, 'Swap'));
    await writeFile(join(card.root, 'Swap', 'hum.wav'), wav(3, 99));
    await b.api.fontLibrary.copyToCard('Swap', card.root, true, card.volumeId);
    expect(await tree(join(card.root, 'Swap'))).toEqual(await tree(src));
  });

  it('a font folder picked in Fonts & SD is copied straight onto the located card', async () => {
    const src = await makeFontSource('Picked', 80);
    const card = await locate(await makeCard('picked-card'));
    b.dialogs.open.push({ canceled: false, filePaths: [src] });
    const picked = await b.api.sd.pickFont();
    expect(picked?.name).toBe('Picked');
    const entry = await b.api.sd.copyFont(src, card.root, false, card.volumeId);
    expect(entry.name).toBe('Picked');
    expect(await tree(join(card.root, 'Picked'))).toEqual(await tree(src));
  });

  it('refuses a copy when the drive holds another card than the one looked at', async () => {
    const src = await makeFontSource('Swapped', 70);
    await addToLibrary(src);
    const card = await locate(await makeCard('swapped-card'));
    const before = await tree(card.root);
    const said = await refusal(b.api.fontLibrary.copyToCard('Swapped', card.root, false, 'DEADBEEF'));
    expect(said).toMatch(/not the one Hiltwright read/);
    expect(await tree(card.root)).toEqual(before);
  });

  it('refuses to copy a font that is not in the library', async () => {
    const card = await locate(await makeCard('missing-card'));
    const before = await tree(card.root);
    // The same plain words for a name that is no font and for a path, never the file system's error with its path.
    expect(await refusal(b.api.fontLibrary.copyToCard('NoSuchFont', card.root, false, card.volumeId))).toBe('Not a font in the library');
    expect(await refusal(b.api.fontLibrary.copyToCard('../Vader', card.root, false, card.volumeId))).toBe('Not a font in the library');
    expect(await tree(card.root)).toEqual(before);
  });
});

describe('a pack font onto a card', () => {
  const packFiles = (seed: number) => ({ 'hum01.wav': wav(30, seed), 'out01.wav': wav(10, seed + 1), 'in01.wav': wav(10, seed + 2), 'clsh/001.wav': wav(6, seed + 3) });

  async function makePack(dir: string, id: string, name: string, copyToCard: boolean, seed: number): Promise<Record<string, Buffer>> {
    const files = packFiles(seed);
    const items = [
      ...Object.entries(files).map(([n, data]) => ({ name: n, kind: 'wav' as const, data })),
      { name: 'config.ini', kind: 'ini' as const, data: Buffer.from('humStart=300\n') },
    ];
    const pack = writePack({ id, kind: 'font', name, creator: 'Test Maker', licence: 'CC0', allow: { copyToCard, demoPlayback: true } }, items);
    await writeFile(join(dir, `${id}.hwpack`), pack);
    return { ...files, 'config.ini': Buffer.from('humStart=300\n') };
  }

  it('a pack in the packs folder is listed, and its font lands on the card byte for byte', async () => {
    const dir = await b.tempDir('packs');
    process.env.HILTWRIGHT_PACKS = dir;
    const files = await makePack(dir, 'test_font_open', 'OpenFont', true, 200);
    const listed = (await b.api.packs.list()).find((p) => p.id === 'test_font_open');
    expect(listed).toMatchObject({ kind: 'font', name: 'OpenFont', creator: 'Test Maker', allow: { copyToCard: true } });
    expect(listed?.sounds).toBe(4);

    const card = await locate(await makeCard('pack-card'));
    const entry = await b.api.packs.copyFontToCard('test_font_open', card.root, { replace: false, volumeId: card.volumeId });
    expect(entry.name).toBe('OpenFont');
    const want: Record<string, string> = {};
    for (const [rel, data] of Object.entries(files)) want[rel] = createHash('sha256').update(data).digest('hex');
    expect(await tree(join(card.root, 'OpenFont'))).toEqual(want);
    expect((await b.api.sd.listFonts(card.root)).map((f) => f.name)).toContain('OpenFont');
  });

  it('refuses a pack whose creator did not allow copying, and writes nothing', async () => {
    const dir = await b.tempDir('packs');
    process.env.HILTWRIGHT_PACKS = dir;
    await makePack(dir, 'test_font_closed', 'ClosedFont', false, 400);
    expect((await b.api.packs.list()).find((p) => p.id === 'test_font_closed')?.allow.copyToCard).toBe(false);

    const card = await locate(await makeCard('closed-card'));
    const before = await tree(card.root);
    const said = await refusal(b.api.packs.copyFontToCard('test_font_closed', card.root, { replace: false, volumeId: card.volumeId }));
    expect(said).toMatch(/not allowed/);
    expect(await tree(card.root)).toEqual(before);
  });

  it('refuses a pack that is not there', async () => {
    const card = await locate(await makeCard('nopack-card'));
    const before = await tree(card.root);
    expect(await refusal(b.api.packs.copyFontToCard('no_such_pack', card.root, { replace: false, volumeId: card.volumeId }))).not.toBe('');
    expect(await tree(card.root)).toEqual(before);
  });
});
