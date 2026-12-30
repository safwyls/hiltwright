// Removing a font from a card (sd.ts removeFont, fontLibrary.ts keepFromCard): the font library has the whole font
// before anything on the card changes, and whatever goes wrong leaves the font whole in one place or the other.
// Temporary folders stand in for the card and the library.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, open, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FontLibrary } from '../src/main/fontLibrary';
import { listFonts, removeFont } from '../src/main/sd';

/** A minimal 16-bit PCM wav holding `samples` samples of `level`, so two sounds of one length can differ. */
function wav(samples = 4, level = 0): Buffer {
  const b = Buffer.alloc(44 + samples * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(44100, 24); b.writeUInt32LE(88200, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) b.writeInt16LE(level, 44 + i * 2);
  return b;
}

let base = '';
let card = '';
let lib: FontLibrary;

const FONT = { 'hum01.wav': wav(8, 1), 'clsh01.wav': wav(6, 2), 'tracks/theme.wav': wav(20, 3), 'config.ini': Buffer.from('humStart=100\n') };
async function put(root: string, name: string, files: Record<string, Buffer> = FONT): Promise<void> {
  for (const [f, data] of Object.entries(files)) { const p = join(root, name, ...f.split('/')); await mkdir(join(p, '..'), { recursive: true }); await writeFile(p, data); }
}
const filesIn = async (dir: string): Promise<Record<string, string>> => {
  const out: Record<string, string> = {};
  for (const e of await readdir(dir, { recursive: true, withFileTypes: true })) if (e.isFile()) { const p = join(e.parentPath, e.name); out[p.slice(dir.length + 1).replace(/\\/g, '/')] = (await readFile(p)).toString('base64'); }
  return out;
};
const whole = Object.fromEntries(Object.entries(FONT).map(([k, v]) => [k, v.toString('base64')]));
const names = async (dir: string) => (await readdir(dir)).sort();
const remove = (name: string, o: Parameters<FontLibrary['keepFromCard']>[1] = {}) => removeFont(card, name, (dir) => lib.keepFromCard(dir, o));

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  base = await mkdtemp(join(tmpdir(), 'hw-remove-'));
  card = join(base, 'card');
  await mkdir(join(base, 'library'), { recursive: true });
  lib = new FontLibrary(join(base, 'library'), async () => undefined);
  await put(card, 'Kylo');
  await put(card, 'Grey_Jedi', { 'hum.wav': wav(4, 9) });
  await put(card, 'common', { 'hum01.wav': wav(), 'voicepack.ini': Buffer.from('version=2\n') });
  await put(card, 'tracks', { 'mars.wav': wav() });
  await writeFile(join(card, 'presets.ini'), 'installed=1\nend\n');
});
afterEach(async () => { vi.restoreAllMocks(); await rm(base, { recursive: true, force: true }); });

describe('a font removed from the card', () => {
  it('is in the library first, whole, and is the only thing gone from the card', async () => {
    const seen: [number, number][] = [];
    expect(await remove('Kylo', { from: 'SD card', onProgress: (d, t) => seen.push([d, t]) })).toEqual({ folder: 'Kylo', had: false });
    expect(await names(card)).toEqual(['Grey_Jedi', 'common', 'presets.ini', 'tracks']);
    expect(await filesIn(join(lib.root, 'Kylo'))).toEqual(whole);
    expect((await lib.list()).map((f) => [f.folder, f.meta.name, f.meta.from])).toEqual([['Kylo', 'Kylo', 'SD card']]);
    expect(seen.at(-1)).toEqual([4, 4]);
    expect((await names(lib.root)).filter((n) => n.startsWith('.'))).toEqual([]);
  });

  it('is gone from the card\'s own font list', async () => {
    await remove('Kylo');
    expect((await listFonts(card)).map((f) => f.name)).not.toContain('Kylo');
  });

  it('is not copied twice when the library has the same font, whatever the case of its names', async () => {
    await put(lib.root, 'kylo', { 'HUM01.wav': FONT['hum01.wav'], 'clsh01.wav': FONT['clsh01.wav'], 'tracks/theme.wav': FONT['tracks/theme.wav'], 'config.ini': FONT['config.ini'] });
    expect(await remove('Kylo')).toEqual({ folder: 'kylo', had: true });
    expect((await lib.list()).map((f) => f.folder)).toEqual(['kylo']);
    expect(existsSync(join(card, 'Kylo'))).toBe(false);
  });

  it('is kept beside a different font of the same name, and found there the next time', async () => {
    // Same files, same sizes, one sound different: a name or size check alone would take it for the same font.
    await put(lib.root, 'Kylo', { ...FONT, 'clsh01.wav': wav(6, 5) });
    const theirs = await filesIn(join(lib.root, 'Kylo'));
    expect(await remove('Kylo')).toEqual({ folder: 'Kylo-2', had: false });
    expect(await filesIn(join(lib.root, 'Kylo-2'))).toEqual(whole);
    expect(await filesIn(join(lib.root, 'Kylo'))).toEqual(theirs);
    await put(card, 'Kylo');
    expect(await remove('Kylo')).toEqual({ folder: 'Kylo-2', had: true });
  });

  it('keeps an extra file the library\'s copy lacks', async () => {
    await put(lib.root, 'Kylo');
    await put(card, 'Kylo', { 'swng01.wav': wav(5, 7) });
    expect((await remove('Kylo')).folder).toBe('Kylo-2');
    expect(Object.keys(await filesIn(join(lib.root, 'Kylo-2')))).toContain('swng01.wav');
  });
});

describe('a font that cannot be kept stays on the card', () => {
  const untouched = async () => { expect(await filesIn(join(card, 'Kylo'))).toEqual(whole); expect((await names(card)).filter((n) => n.startsWith('.'))).toEqual([]); };

  it('with no room on this computer', async () => {
    await expect(remove('Kylo', { freeBytes: 1000 })).rejects.toThrow(/no room to keep Kylo on this computer.*still on the card/);
    await untouched();
    expect(await names(lib.root)).toEqual([]);
  });

  it('when a file does not arrive whole: nothing half copied is left in the library', async () => {
    const h = await open(join(base, 'probe'), 'w');
    const proto = Object.getPrototypeOf(h) as { writeFile: (d: Buffer) => Promise<void> };
    await h.close();
    const real = proto.writeFile;
    let n = 0;
    vi.spyOn(proto, 'writeFile').mockImplementation(function (this: unknown, d: Buffer) { n += 1; return real.call(this, n === 2 ? Buffer.alloc(d.length) : d); });
    await expect(remove('Kylo')).rejects.toThrow(/Kylo could not be copied to your font library, so it was not removed/);
    await untouched();
    expect((await names(lib.root)).filter((x) => x !== 'hiltwright-fonts.json')).toEqual([]);
  });

  it('when the library is on a drive that is not here', async () => {
    lib = new FontLibrary(join(base, 'gone', 'library'), async () => undefined);
    await expect(remove('Kylo')).rejects.toThrow();
    await untouched();
  });

  it('when the library is on the card itself: that is no second copy', async () => {
    await mkdir(join(card, 'library'), { recursive: true });
    lib = new FontLibrary(join(card, 'library'), async () => undefined);
    await expect(remove('Kylo')).rejects.toThrow(/font library is on this card/);
    await untouched();
    // The card's root as the library would find the very font being removed.
    lib = new FontLibrary(card, async () => undefined);
    await expect(remove('Kylo')).rejects.toThrow(/font library is on this card/);
    expect(await filesIn(join(card, 'Kylo'))).toEqual(whole);
  });
});

describe('only a font at the top of the card can be named', () => {
  it('refuses the shared sounds, the tracks, files, paths and hidden folders, and changes nothing', async () => {
    await put(card, '.hidden');
    await put(card, 'notes', { 'readme.txt': Buffer.from('hello') });
    const before = await names(card);
    const keep = vi.fn(async () => undefined);
    for (const bad of ['common', 'tracks', 'presets.ini', '.hidden', 'notes', '..', '.', '', 'Kylo/tracks', 'Kylo\\tracks', '../card/Kylo', join(card, 'Kylo'), 'kylo', 'Nowhere']) {
      await expect(removeFont(card, bad, keep), bad).rejects.toThrow();
    }
    expect(keep).not.toHaveBeenCalled();
    expect(await names(card)).toEqual(before);
    expect(await filesIn(join(card, 'Kylo'))).toEqual(whole);
  });
});

describe('a removal cut short', () => {
  it('leaves no half font under its name, and the next one clears what was left', async () => {
    await put(card, '.hiltwright-gone-Old', { 'hum.wav': wav() });
    expect((await listFonts(card)).map((f) => f.name)).not.toContain('.hiltwright-gone-Old');
    await remove('Grey_Jedi');
    expect(await names(card)).toEqual(['Kylo', 'common', 'presets.ini', 'tracks']);
  });
});
