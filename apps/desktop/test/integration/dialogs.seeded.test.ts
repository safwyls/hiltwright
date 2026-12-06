// Integration: a data folder prepared before main starts, as an owner coming from an older version has it. An old
// "font bank" folder named in fontbank.json, a font library settings file that is not a settings object, and makers'
// logos kept in the library from before logos moved to the shared contributors list. Main reads all three as it
// starts; these tests check what the page is then told, and what is on disk.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { openBridge, wav, type Bridge } from './bridge';

let b: Bridge;
let oldBank = '';
/** A few bytes starting like a PNG: the logo is copied, not decoded. */
const kfLogo = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('kyber forge logo')]);

/** Every file under `dir`, by path within it, with a hash of its bytes. */
async function tree(dir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const rel of (await readdir(dir, { recursive: true })).map(String).sort()) {
    const p = join(dir, rel);
    if ((await stat(p)).isFile()) out[rel.replace(/\\/g, '/')] = createHash('sha256').update(await readFile(p)).digest('hex');
  }
  return out;
}

async function makeFontAt(parent: string, name: string, seed: number): Promise<void> {
  const dir = join(parent, name);
  await mkdir(join(dir, 'clsh'), { recursive: true });
  const files: Record<string, Buffer> = {
    'hum01.wav': wav(40, seed), 'out01.wav': wav(12, seed + 1), 'in01.wav': wav(12, seed + 2), 'clsh/001.wav': wav(8, seed + 3), 'swng01.wav': wav(9, seed + 4),
  };
  for (const [rel, data] of Object.entries(files)) await writeFile(join(dir, ...rel.split('/')), data);
}

beforeAll(async () => {
  delete process.env.HILTWRIGHT_DIALOG_FILE;
  delete process.env.HILTWRIGHT_FONT_LIBRARY;
  b = await openBridge({
    seed: async ({ root, userData }) => {
      oldBank = join(root, 'old-bank');
      await makeFontAt(oldBank, 'Old Ember', 10);
      await makeFontAt(oldBank, 'Old Kyber', 20);
      await writeFile(join(userData, 'fontbank.json'), JSON.stringify({ root: oldBank }));
      // Not a settings object: main must set it aside and start from the default.
      await writeFile(join(userData, 'fontlibrary.json'), JSON.stringify(['not', 'settings']));
      const fonts = join(userData, 'fonts');
      await mkdir(join(fonts, 'hiltwright-makers'), { recursive: true });
      await writeFile(join(fonts, 'hiltwright-fonts.json'), JSON.stringify({ version: 1, fonts: {}, makers: { 'Kyber Forge': { logo: 'kf.png' } } }));
      await writeFile(join(fonts, 'hiltwright-makers', 'kf.png'), kfLogo);
    },
  });
});
afterAll(async () => { await b?.close(); });

describe('an old font bank found at start', () => {
  it('is offered once, brings in both fonts as copies, and is not offered again', async () => {
    expect((await b.api.fontLibrary.status()).legacyBank).toBe(oldBank);
    const before = await tree(oldBank);

    const r = await b.api.fontLibrary.importLegacy();
    expect(r?.added.sort()).toEqual(['Old Ember', 'Old Kyber']);
    const listed = (await b.api.fontLibrary.list()).map((f) => f.folder).sort();
    expect(listed).toEqual(['Old Ember', 'Old Kyber']);
    const root = (await b.api.fontLibrary.status()).root;
    expect(await tree(join(root, 'Old Ember'))).toEqual(await tree(join(oldBank, 'Old Ember')));
    expect(await tree(oldBank)).toEqual(before);

    expect((await b.api.fontLibrary.status()).legacyBank).toBeNull();
    expect((await b.readJson<{ legacyDismissed?: boolean }>('fontlibrary.json'))?.legacyDismissed).toBe(true);
  });

  it('dismissing answers a status with no old bank, and the choice stays on disk', async () => {
    const status = await b.api.fontLibrary.dismissLegacy();
    expect(status.legacyBank).toBeNull();
    expect((await b.readJson<{ legacyDismissed?: boolean }>('fontlibrary.json'))?.legacyDismissed).toBe(true);
    expect((await b.api.fontLibrary.status()).legacyBank).toBeNull();
  });
});

describe('a library settings file that is not settings', () => {
  it('is set aside and reported, and the library is at the default folder', async () => {
    const problems = await b.api.app.storeProblems();
    expect(problems.find((p) => p.store === 'font library location')).toMatchObject({ store: 'font library location', place: 'data' });
    const status = await b.api.fontLibrary.status();
    expect(status.root).toBe(join(b.userData, 'fonts'));
    expect(status.isDefault).toBe(true);
  });
});

describe('makers\' logos kept in the library by an older version', () => {
  it('are brought over to the contributors list', async () => {
    const kf = (await b.api.contributors.list()).find((c) => c.name === 'Kyber Forge');
    expect(kf?.logo).toBe(`data:image/png;base64,${kfLogo.toString('base64')}`);
  });
});
