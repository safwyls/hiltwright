// Packs found on this computer (main/packs.ts): .hwpack files in the owner's packs folder, the app's shipped and
// built-in folders, and HILTWRIGHT_PACKS. Listing them, playing a font pack, showing a hilt pack's mesh, and copying a
// font pack to a card. Every folder, the card included, is a temporary one; Electron's app is a stand-in.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodeMesh, objToMesh, readManifest, writePack, type PackManifest } from '../src/main/hwpack';
import { MAX_UNPACKED_BYTES } from '../src/main/packCopy';

const s = vi.hoisted(() => ({ userData: '', appPath: '' }));
vi.mock('electron', () => {
  const app = { getPath: (name: string) => (name === 'userData' ? s.userData : `${s.userData}/../${name}`), getAppPath: () => s.appPath, isPackaged: false, getVersion: () => '0.3.0' };
  return { app, default: { app } };
});

type Packs = typeof import('../src/main/packs');
let packs: Packs;
let base = '';
let savedEnv: string | undefined;
/** The folders packs are looked for in. */
const dirs = { own: '', shipped: '', repo: '', builtin: '', env: '' };

beforeEach(async () => {
  savedEnv = process.env.HILTWRIGHT_PACKS;
  delete process.env.HILTWRIGHT_PACKS;
  base = await mkdtemp(join(tmpdir(), 'hw-packs-'));
  s.userData = join(base, 'userData');
  s.appPath = join(base, 'apps', 'desktop');
  await mkdir(s.userData, { recursive: true });
  dirs.own = join(s.userData, 'packs');
  dirs.shipped = join(s.appPath, 'resources', 'packs');
  dirs.repo = join(base, 'packs');
  dirs.builtin = join(s.appPath, 'resources', 'builtin');
  dirs.env = join(base, 'extra-packs');
  vi.resetModules();
  const electron = await import('electron');
  // Never the owner's real data folder.
  expect(electron.app.getPath('userData')).toBe(s.userData);
  packs = await import('../src/main/packs');
});

afterEach(async () => {
  if (savedEnv === undefined) delete process.env.HILTWRIGHT_PACKS; else process.env.HILTWRIGHT_PACKS = savedEnv;
  vi.restoreAllMocks();
  await rm(base, { recursive: true, force: true });
});

function wav(extra = 0, fill = 0): Buffer {
  const b = Buffer.alloc(44 + extra, fill);
  b.write('RIFF', 0); b.writeUInt32LE(36 + extra, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(44100, 24); b.writeUInt32LE(88200, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(extra, 40);
  return b;
}

const fontItems = () => [
  { name: 'hum.wav', kind: 'wav' as const, data: wav(64, 1) },
  { name: 'clsh01.wav', kind: 'wav' as const, data: wav(32, 2) },
  { name: 'swing/swng01.wav', kind: 'wav' as const, data: wav(8, 3) },
  { name: 'config.ini', kind: 'file' as const, data: Buffer.from('humStart=100\n') },
  { name: 'license.txt', kind: 'file' as const, data: Buffer.from('CC BY-SA 4.0\n') },
];

function fontPack(id: string, name: string, o: { copy?: boolean; play?: boolean; ini?: Record<string, string>; smoothsw?: Record<string, string>; items?: ReturnType<typeof fontItems> } = {}): Buffer {
  return writePack({
    id, kind: 'font', name, creator: 'Someone', licence: 'CC BY-SA 4.0', allow: { copyToCard: o.copy ?? true, demoPlayback: o.play ?? true },
    ...(o.ini ? { ini: o.ini } : {}), ...(o.smoothsw ? { smoothsw: o.smoothsw } : {}),
  }, o.items ?? fontItems());
}

const OBJ = 'v 0 0 0\nv 1 0 0\nv 0 1 0\nv 1 1 0\nvn 0 0 1\nusemtl Steel\nf 1//1 2//1 3//1\nusemtl Red\nf 2//1 4//1 3//1\n';
const MTL = 'newmtl Steel\nKd 0.7 0.7 0.7\nnewmtl Red\nKd 0.9 0.1 0.1\n';
const mesh = () => objToMesh(OBJ, MTL);
const FIT = { flip: true, rollDeg: 90, lengthCm: 28, seatMm: 4 };

function hiltPack(id: string, name: string): Buffer {
  return writePack({ id, kind: 'hilt', name, creator: 'Maker', licence: 'CC BY 4.0', allow: { copyToCard: false, demoPlayback: true }, fit: FIT }, [{ name: 'mesh', kind: 'mesh', data: encodeMesh(mesh()) }]);
}

/** The same pack with its manifest changed: the items are untouched, so only what the manifest says differs. */
function withManifest(buf: Buffer, edit: (m: PackManifest) => void): Buffer {
  const { manifest, itemsStart } = readManifest(buf);
  edit(manifest);
  const json = Buffer.from(JSON.stringify(manifest), 'utf8');
  const head = Buffer.alloc(9);
  head.write('HWPK', 0); head.writeUInt8(1, 4); head.writeUInt32LE(json.length, 5);
  return Buffer.concat([head, json, buf.subarray(itemsStart)]);
}

async function put(dir: string, file: string, data: Buffer): Promise<string> {
  await mkdir(dir, { recursive: true });
  const p = join(dir, file);
  await writeFile(p, data);
  return p;
}

describe("the owner's packs folder", () => {
  it('is <userData>/packs, created when missing', async () => {
    const dir = await packs.userPacksDir();
    expect(dir).toBe(dirs.own);
    expect((await stat(dir)).isDirectory()).toBe(true);
    // Asking again is fine.
    expect(await packs.userPacksDir()).toBe(dirs.own);
  });
});

describe('listing packs', () => {
  it('lists the packs in every folder, with their manifest, file and number of sounds', async () => {
    process.env.HILTWRIGHT_PACKS = dirs.env;
    const ownFile = await put(dirs.own, 'mine.hwpack', fontPack('font-mine', 'Mine', { ini: { humStart: '100' } }));
    await put(dirs.shipped, 'shipped.hwpack', fontPack('font-shipped', 'Shipped'));
    await put(dirs.repo, 'repo.hwpack', fontPack('font-repo', 'Repo'));
    const hiltFile = await put(dirs.builtin, 'punk.hwpack', hiltPack('punk-saber', 'Punk saber'));
    await put(dirs.env, 'extra.hwpack', fontPack('font-extra', 'Extra'));
    const list = await packs.listPacks();
    expect(list.map((p) => p.id).sort()).toEqual(['font-extra', 'font-mine', 'font-repo', 'font-shipped', 'punk-saber']);
    const mine = list.find((p) => p.id === 'font-mine')!;
    expect(mine).toMatchObject({
      id: 'font-mine', kind: 'font', name: 'Mine', creator: 'Someone', licence: 'CC BY-SA 4.0',
      allow: { copyToCard: true, demoPlayback: true }, ini: { humStart: '100' }, file: ownFile, sounds: 3,
    });
    expect(typeof mine.packed).toBe('string');
    expect('items' in mine).toBe(false);
    const hilt = list.find((p) => p.id === 'punk-saber')!;
    expect(hilt).toMatchObject({ kind: 'hilt', name: 'Punk saber', creator: 'Maker', fit: FIT, file: hiltFile, sounds: 0 });
    expect('items' in hilt).toBe(false);
  });

  it('finds .hwpack files whatever the case of the extension, and ignores other files', async () => {
    await put(dirs.own, 'Upper.HWPACK', fontPack('font-upper', 'Upper'));
    await put(dirs.own, 'Mixed.HwPack', fontPack('font-mixed', 'Mixed'));
    await put(dirs.own, 'old.hwpack.bak', fontPack('font-bak', 'Bak'));
    await put(dirs.own, 'font.zip', fontPack('font-zip', 'Zip'));
    await put(dirs.own, 'readme.txt', Buffer.from('Drop packs here.'));
    const list = await packs.listPacks();
    expect(list.map((p) => p.id).sort()).toEqual(['font-mixed', 'font-upper']);
  });

  it('skips folders that are not there', async () => {
    process.env.HILTWRIGHT_PACKS = join(base, 'no-such-folder');
    expect(await packs.listPacks()).toEqual([]);
    await put(dirs.own, 'mine.hwpack', fontPack('font-mine', 'Mine'));
    expect((await packs.listPacks()).map((p) => p.id)).toEqual(['font-mine']);
  });

  it('skips a damaged pack, says so in the log, and still lists the rest', async () => {
    const lines: string[] = [];
    for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => { lines.push(a.map(String).join(' ')); });
    await put(dirs.own, 'garbage.hwpack', Buffer.from('this is not a pack at all'));
    await put(dirs.own, 'cut.hwpack', fontPack('font-cut', 'Cut').subarray(0, 20));
    await put(dirs.shipped, 'good.hwpack', fontPack('font-good', 'Good'));
    const list = await packs.listPacks();
    expect(list.map((p) => p.id)).toEqual(['font-good']);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.some((l) => /garbage/.test(l))).toBe(true);
  });

  it('lists a pack id found twice once, from the owner\'s own folder first', async () => {
    const own = await put(dirs.own, 'a.hwpack', fontPack('font-same', 'Mine'));
    await put(dirs.shipped, 'b.hwpack', fontPack('font-same', 'Shipped'));
    await put(dirs.builtin, 'c.hwpack', fontPack('font-same', 'Built in'));
    const list = await packs.listPacks();
    expect(list.filter((p) => p.id === 'font-same')).toHaveLength(1);
    expect(list.find((p) => p.id === 'font-same')).toMatchObject({ name: 'Mine', file: own });
  });

  it('a shipped pack wins over the same id in HILTWRIGHT_PACKS', async () => {
    process.env.HILTWRIGHT_PACKS = dirs.env;
    const shipped = await put(dirs.shipped, 'a.hwpack', fontPack('font-same', 'Shipped'));
    await put(dirs.env, 'b.hwpack', fontPack('font-same', 'Extra'));
    const list = await packs.listPacks();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: 'Shipped', file: shipped });
  });

  it('reads HILTWRIGHT_PACKS only when it is set', async () => {
    await put(dirs.env, 'extra.hwpack', fontPack('font-extra', 'Extra'));
    expect(await packs.listPacks()).toEqual([]);
    process.env.HILTWRIGHT_PACKS = dirs.env;
    expect((await packs.listPacks()).map((p) => p.id)).toEqual(['font-extra']);
  });
});

describe('how the font packs sound', () => {
  /** A hum of one pitch, long enough to measure. */
  const hum = (hz: number) => { const b = wav(88200); for (let i = 0; i < 44100; i++) b.writeInt16LE(Math.round(9000 * Math.sin((2 * Math.PI * hz * i) / 44100)), 44 + i * 2); return b; };
  const sounding = (hz: number) => [{ name: 'hum.wav', kind: 'wav' as const, data: hum(hz) }, { name: 'clsh01.wav', kind: 'wav' as const, data: hum(800) }];

  it('is measured by pack, and leaves out a pack with no hum to read, and hilts', async () => {
    await put(dirs.shipped, 'low.hwpack', fontPack('font-low', 'Low', { items: sounding(120) }));
    await put(dirs.own, 'high.hwpack', fontPack('font-high', 'High', { items: sounding(1500) }));
    await put(dirs.own, 'short.hwpack', fontPack('font-short', 'Short')); await put(dirs.own, 'h.hwpack', hiltPack('hilt-x', 'Hilt'));
    const m = await packs.packMeasures();
    expect(Object.keys(m).sort()).toEqual(['font-high', 'font-low']);
    expect(m['font-low'].humMiddle).toBeLessThan(140); expect(m['font-high'].humMiddle).toBeGreaterThan(1400);
  });
});

describe('playing a font pack', () => {
  it('gives its sounds by name, its ini files and the bytes in all', async () => {
    await put(dirs.shipped, 'f.hwpack', fontPack('font-play', 'Player', { ini: { humStart: '100' }, smoothsw: { SwingSharpness: '1.2' } }));
    const font = await packs.packFont('font-play');
    expect(font.name).toBe('Player');
    expect(Object.keys(font.files).sort()).toEqual(['clsh01.wav', 'hum.wav', 'swing/swng01.wav']);
    for (const it of fontItems().filter((i) => i.kind === 'wav')) {
      const got = font.files[it.name];
      expect(got).toBeInstanceOf(ArrayBuffer);
      expect(Buffer.from(got).equals(it.data)).toBe(true);
    }
    expect(font.ini).toEqual({ humStart: '100' });
    expect(font.smoothsw).toEqual({ SwingSharpness: '1.2' });
    const total = Object.values(font.files).reduce((a, b) => a + b.byteLength, 0);
    expect(font.bytes).toBe(total);
  });

  it('gives empty ini maps when the pack has none', async () => {
    await put(dirs.own, 'f.hwpack', fontPack('font-bare', 'Bare'));
    const font = await packs.packFont('font-bare');
    expect(font.ini).toEqual({});
    expect(font.smoothsw).toEqual({});
  });

  it('plays the copy from the folder that wins', async () => {
    await put(dirs.own, 'a.hwpack', fontPack('font-same', 'Mine', { items: [{ name: 'hum.wav', kind: 'wav', data: wav(10, 9) }] }));
    await put(dirs.shipped, 'b.hwpack', fontPack('font-same', 'Shipped'));
    const font = await packs.packFont('font-same');
    expect(font.name).toBe('Mine');
    expect(Object.keys(font.files)).toEqual(['hum.wav']);
  });

  it('is refused when the creator has not allowed playback', async () => {
    await put(dirs.own, 'f.hwpack', fontPack('font-noplay', 'No play', { play: false }));
    await expect(packs.packFont('font-noplay')).rejects.toThrow('The creator has not allowed this font to be played here');
  });

  it('is refused when the pack declares more sound than a font may have', async () => {
    const big = withManifest(fontPack('font-big', 'Big'), (m) => {
      const wavs = m.items.filter((i) => i.kind === 'wav');
      const each = Math.ceil((MAX_UNPACKED_BYTES + 1) / wavs.length);
      for (const i of wavs) i.bytes = each;
    });
    await put(dirs.own, 'big.hwpack', big);
    await expect(packs.packFont('font-big')).rejects.toThrow('That pack is bigger than a sound font should be.');
  });

  it('is refused for an id no pack has', async () => {
    await put(dirs.own, 'f.hwpack', fontPack('font-play', 'Player'));
    await expect(packs.packFont('font-nope')).rejects.toThrow('No pack font-nope');
  });
});

describe("a hilt pack's mesh", () => {
  it('gives the decoded mesh with the pack\'s fit, name and creator', async () => {
    await put(dirs.builtin, 'punk.hwpack', hiltPack('punk-saber', 'Punk saber'));
    const m = await packs.packMesh('punk-saber');
    const want = mesh();
    expect(Array.from(m.positions)).toEqual(Array.from(want.positions));
    expect(Array.from(m.normals)).toEqual(Array.from(want.normals));
    expect(Array.from(m.indices)).toEqual(Array.from(want.indices));
    expect(m.groups.map((g) => [g.name, g.start, g.count])).toEqual(want.groups.map((g) => [g.name, g.start, g.count]));
    expect(m.fit).toEqual(FIT);
    expect(m.name).toBe('Punk saber');
    expect(m.creator).toBe('Maker');
  });

  it('is refused for a pack without a mesh', async () => {
    await put(dirs.own, 'f.hwpack', fontPack('font-play', 'Player'));
    await expect(packs.packMesh('font-play')).rejects.toThrow('That pack has no mesh');
  });

  it('is refused for an id no pack has', async () => {
    await expect(packs.packMesh('hilt-nope')).rejects.toThrow('No pack hilt-nope');
  });
});

describe('copying a font pack to a card', () => {
  const tree = async (dir: string): Promise<string[]> =>
    (await readdir(dir, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name).slice(dir.length + 1).replace(/\\/g, '/')).sort();

  it('puts the whole font folder on the card', async () => {
    await put(dirs.shipped, 'f.hwpack', fontPack('font-copy', 'CopyMe'));
    const card = await mkdtemp(join(base, 'card-'));
    const entry = await packs.copyFontToCard('font-copy', card, { freeBytes: 1e9 });
    expect(entry.name).toBe('CopyMe');
    expect(await tree(card)).toEqual(fontItems().map((i) => `CopyMe/${i.name}`).sort());
    for (const it of fontItems()) expect((await readFile(join(card, 'CopyMe', ...it.name.split('/')))).equals(it.data)).toBe(true);
  });

  it('is refused unless the creator allowed copying to a card, and writes nothing', async () => {
    await put(dirs.own, 'f.hwpack', fontPack('font-keep', 'KeepOff', { copy: false }));
    const card = await mkdtemp(join(base, 'card-'));
    await expect(packs.copyFontToCard('font-keep', card, { freeBytes: 1e9 })).rejects.toThrow('has not allowed it to be copied to a card');
    expect(await readdir(card)).toEqual([]);
  });

  it('leaves a font already on the card alone unless told to replace it', async () => {
    await put(dirs.own, 'f.hwpack', fontPack('font-copy', 'CopyMe'));
    const card = await mkdtemp(join(base, 'card-'));
    await mkdir(join(card, 'CopyMe'));
    await writeFile(join(card, 'CopyMe', 'old.wav'), wav(4));
    await expect(packs.copyFontToCard('font-copy', card, { freeBytes: 1e9 })).rejects.toThrow('already on the card');
    expect(await tree(card)).toEqual(['CopyMe/old.wav']);
    await packs.copyFontToCard('font-copy', card, { replace: true, freeBytes: 1e9 });
    expect(await tree(card)).toEqual(fontItems().map((i) => `CopyMe/${i.name}`).sort());
  });

  it('is refused for an id no pack has', async () => {
    const card = await mkdtemp(join(base, 'card-'));
    await expect(packs.copyFontToCard('font-nope', card, { freeBytes: 1e9 })).rejects.toThrow('No pack font-nope');
    expect(await readdir(card)).toEqual([]);
  });
});
