// Main's IPC surface, continued (main/ipc.ts registerIpc): card roots the page names must come from main's own last
// look for cards, only ProffieOS help pages and app data folders are opened, and firmware requests are checked
// before anything reaches a board. A temporary folder stands in for the card (HILTWRIGHT_SD_ROOT); no real drive,
// board or browser is touched.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CardInfo, FontSounds, SaberRecord } from '../src/shared/api';
import { caller, identity, preset, refusalOf, wav, type IpcState } from './ipc.harness';

const s = vi.hoisted(() => ({
  handlers: new Map(), userData: '', appPath: '', version: '0.3.0',
  openExternal: vi.fn(async () => undefined), openPath: vi.fn(async () => ''), showItemInFolder: vi.fn(),
})) as IpcState;
vi.mock('electron', async () => (await import('./ipc.harness')).electronStub(s));

const ENV = ['HILTWRIGHT_USER_DATA', 'HILTWRIGHT_SD_ROOT', 'HILTWRIGHT_SD_SERIAL', 'HILTWRIGHT_BUILD_ROOT', 'HILTWRIGHT_PACKS', 'HILTWRIGHT_NO_BOARD', 'HILTWRIGHT_TOOLCHAIN_DIR'];
let saved: Record<string, string | undefined> = {};
let root = '';
let card = '';
const call = caller(s);

const PRESETS_INI = 'installed=Dec  1 2026 10:00:00\nnew_preset\nfont=Kyber\ntrack=\nstyle=builtin 0 1\nname=One\nvariation=0\nend\n';

async function makeCard(dir: string): Promise<void> {
  await mkdir(join(dir, 'Kyber'), { recursive: true });
  await writeFile(join(dir, 'Kyber', 'hum.wav'), wav(64, 1));
  await writeFile(join(dir, 'Kyber', 'clsh01.wav'), wav(32, 2));
  await writeFile(join(dir, 'Kyber', 'config.ini'), 'humStart=100\n');
  await writeFile(join(dir, 'presets.ini'), PRESETS_INI);
}

beforeEach(async () => {
  saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
  root = await mkdtemp(join(tmpdir(), 'hw-ipc-cards-'));
  s.userData = join(root, 'userData');
  s.appPath = join(root, 'app');
  card = join(root, 'card');
  await mkdir(s.userData, { recursive: true });
  await makeCard(card);
  for (const k of ENV) delete process.env[k];
  process.env.HILTWRIGHT_USER_DATA = s.userData;
  process.env.HILTWRIGHT_SD_ROOT = card;
  process.env.HILTWRIGHT_SD_SERIAL = '1A2B3C4D';
  process.env.HILTWRIGHT_BUILD_ROOT = join(root, 'builds');
  s.handlers.clear();
  s.openExternal.mockClear(); s.openPath.mockClear(); s.showItemInFolder.mockClear();
  vi.resetModules();
  const electron = await import('electron');
  expect(electron.app.getPath('userData')).toBe(s.userData);
  const { registerIpc } = await import('../src/main/ipc');
  registerIpc();
});

afterEach(async () => {
  for (const k of ENV) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  vi.restoreAllMocks();
  await rm(root, { recursive: true, force: true });
});

const locate = () => call('sd:locate') as Promise<CardInfo[]>;
const connect = () => call('library:upsert', { identity: identity(), presets: [preset('One')], fonts: ['Kyber'], tracks: [] }) as Promise<SaberRecord>;

describe('card roots must come from main\'s own look for cards', () => {
  it('a card root is refused before any look', async () => {
    await expect(call('sd:listFonts', card)).rejects.toThrow('Unknown card');
  });

  it('the card the look found can be read', async () => {
    const cards = await locate();
    expect(cards.map((c) => c.root)).toEqual([card]);
    const fonts = await call('sd:listFonts', card) as { name: string }[];
    expect(fonts.map((f) => f.name)).toContain('Kyber');
    expect(await call('sd:hasFolder', card, 'Kyber')).toBe(true);
    expect(await call('sd:hasFolder', card, 'Nothing')).toBe(false);
  });

  it('every card request naming a folder the look did not return is refused', async () => {
    await locate();
    const elsewhere = await mkdtemp(join(root, 'elsewhere-'));
    await makeCard(elsewhere);
    const src = join(root, 'src', 'Kyber');
    await mkdir(src, { recursive: true });
    await writeFile(join(src, 'hum.wav'), wav(16));
    const saber = await connect();
    // A font folder is copied only once the owner has picked it (sd:pickFont); pick this one, so only the card is wrong.
    const electron = await import('electron');
    vi.mocked(electron.dialog.showOpenDialog).mockResolvedValueOnce({ canceled: false, filePaths: [src] } as never);
    expect((await call('sd:pickFont') as { name: string } | null)?.name).toBe('Kyber');
    const requests: [string, unknown[]][] = [
      ['sd:listFonts', [elsewhere]],
      ['sd:hasFolder', [elsewhere, 'Kyber']],
      ['sd:readFont', [elsewhere, 'Kyber']],
      ['sd:listTracks', [elsewhere]],
      ['sd:voicePack', [elsewhere]],
      ['sd:displayOnCard', [elsewhere, ['Kyber']]],
      ['sd:writeDisplay', [elsewhere, null, null]],
      ['sd:configFiles', [elsewhere]],
      ['sd:clearPresets', [elsewhere, saber.id, null]],
      ['sd:copyFont', [src, elsewhere, false, null]],
      ['sd:removeFont', [elsewhere, 'Kyber', null]],
      ['sd:eject', [elsewhere]],
    ];
    for (const [channel, args] of requests) {
      await expect(call(channel, ...args), channel).rejects.toThrow('Unknown card');
    }
    // Nothing was changed on the folder that was named.
    await expect(stat(join(elsewhere, 'presets.ini'))).resolves.toBeTruthy();
  });

  it('a font taken off the card is in the font library, and another card in its place is refused', async () => {
    const [found] = await locate();
    await expect(call('sd:removeFont', card, 'Kyber', 'FFFF0000')).rejects.toThrow();
    await expect(stat(join(card, 'Kyber', 'hum.wav'))).resolves.toBeTruthy();
    expect(await call('sd:removeFont', card, 'Kyber', found.volumeId)).toEqual({ folder: 'Kyber', had: false });
    await expect(stat(join(card, 'Kyber'))).rejects.toThrow();
    expect((await call('fontlib:list') as { folder: string }[]).map((f) => f.folder)).toEqual(['Kyber']);
    // The presets file, and with it every edit made on the saber, is not the fonts' business.
    await expect(stat(join(card, 'presets.ini'))).resolves.toBeTruthy();
    for (const bad of [null, 42, '', '../card/Kyber', 'x'.repeat(300)]) await expect(call('sd:removeFont', card, bad, found.volumeId), String(bad).slice(0, 20)).rejects.toThrow();
  });

  it('a parent of the card, a folder inside it, or a path that climbs out of it is not the card', async () => {
    await locate();
    for (const p of [root, join(card, 'Kyber'), `${card}/../elsewhere`, tmpdir()]) {
      await expect(call('sd:listFonts', p), p).rejects.toThrow('Unknown card');
    }
  });

  it('a root that is not text is refused', async () => {
    await locate();
    for (const bad of [null, 42, { root: card }, [card]]) {
      await expect(call('sd:listFonts', bad)).rejects.toThrow();
    }
  });

  it('only the last look counts: a card no longer returned is refused', async () => {
    await locate();
    const second = join(root, 'second');
    await makeCard(second);
    process.env.HILTWRIGHT_SD_ROOT = second;
    expect((await locate()).map((c) => c.root)).toEqual([second]);
    expect(await call('sd:hasFolder', second, 'Kyber')).toBe(true);
    await expect(call('sd:listFonts', card)).rejects.toThrow('Unknown card');
  });

  describe('reading a font from the card', () => {
    it('gives its sounds', async () => {
      await locate();
      const font = await call('sd:readFont', card, 'Kyber') as FontSounds;
      expect(Object.keys(font.files).sort()).toEqual(['clsh01.wav', 'hum.wav']);
      expect(font.files['hum.wav'].byteLength).toBe(44 + 64);
    });

    it('refuses a font name with a character no folder name may have', async () => {
      await locate();
      for (const name of ['a/b', 'a\\b', 'C:Kyber', 'Ky*ber', 'Ky?ber', 'Ky"ber', 'Ky<ber', 'Ky>ber', 'Ky|ber', '../Kyber', '..\\userData', '..', '.']) {
        await expect(call('sd:readFont', card, name), name).rejects.toThrow('Bad font name');
      }
    });
  });

  describe('clearing the presets on a card', () => {
    it('refuses a saber id that is not plain letters and digits', async () => {
      const [found] = await locate();
      for (const id of ['../x', 'a/b', 'a b', 'abc-def', '', 'a\\b', 'x.y']) {
        await expect(call('sd:clearPresets', card, id, found.volumeId), id).rejects.toThrow('Unknown saber');
      }
      await expect(stat(join(card, 'presets.ini'))).resolves.toBeTruthy();
    });

    it('removes the presets file from the card that was looked at', async () => {
      const saber = await connect();
      const [found] = await locate();
      const removed = await call('sd:clearPresets', card, saber.id, found.volumeId) as string[];
      expect(removed).toEqual(['presets.ini']);
      await expect(stat(join(card, 'presets.ini'))).rejects.toThrow();
    });
  });
});

describe('opening help pages', () => {
  it('opens https pages on pod.hubbe.net and fredrik.hubbe.net', async () => {
    await call('app:openHelp', 'https://pod.hubbe.net/config/the-config-file.html');
    await call('app:openHelp', 'https://fredrik.hubbe.net/lightsaber/style_editor.html');
    expect(s.openExternal.mock.calls.map((c) => c[0])).toEqual([
      'https://pod.hubbe.net/config/the-config-file.html',
      'https://fredrik.hubbe.net/lightsaber/style_editor.html',
    ]);
  });

  it('refuses every other address, and opens nothing', async () => {
    for (const url of [
      'http://pod.hubbe.net/config/the-config-file.html',
      'https://example.com/',
      'https://pod.hubbe.net.example.com/',
      'https://evilpod.hubbe.net/',
      'https://hubbe.net/',
      'https://pod.hubbe.net@example.com/',
      'https://example.com/?u=https://pod.hubbe.net/',
      'javascript:alert(1)',
      'file:///C:/Windows/System32/calc.exe',
    ]) {
      await expect(call('app:openHelp', url), url).rejects.toThrow('Only ProffieOS help pages can be opened');
    }
    for (const notText of [42, null, { href: 'https://pod.hubbe.net/' }]) {
      await expect(call('app:openHelp', notText)).rejects.toThrow();
    }
    expect(s.openExternal).not.toHaveBeenCalled();
  });

  it('refuses text that is not an address at all with the same plain message', async () => {
    for (const url of ['pod.hubbe.net/config', '']) {
      await expect(call('app:openHelp', url), url).rejects.toThrow('Only ProffieOS help pages can be opened');
    }
    expect(s.openExternal).not.toHaveBeenCalled();
  });
});

describe('opening folders', () => {
  it('opens a folder inside the app\'s data folder', async () => {
    const logs = join(s.userData, 'logs');
    await mkdir(logs, { recursive: true });
    await call('app:openPath', logs);
    expect(s.openPath).toHaveBeenCalledTimes(1);
    expect(s.openPath.mock.calls[0][0]).toBe(logs);
  });

  it('refuses anything outside it, however the path is written', async () => {
    const outside = [
      tmpdir(),
      root,
      join(root, 'card'),
      `${s.userData}-other`,
      `${s.userData}/../card`,
      `${s.userData}\\logs\\..\\..\\card`,
      'C:\\Windows\\System32',
    ];
    for (const p of outside) {
      await expect(call('app:openPath', p), p).rejects.toThrow('Only app data paths can be opened');
    }
    for (const notText of [42, null, { path: s.userData }]) {
      await expect(call('app:openPath', notText)).rejects.toThrow();
    }
    expect(s.openPath).not.toHaveBeenCalled();
    expect(s.openExternal).not.toHaveBeenCalled();
  });
});

describe('opening the source', () => {
  it('opens the tagged source of this version', async () => {
    await call('app:openSource');
    expect(s.openExternal.mock.calls.map((c) => c[0])).toEqual(['https://github.com/safwyls/hiltwright/tree/v0.3.0']);
  });

  it('never opens an address the page sends', async () => {
    await call('app:openSource', 'https://example.com/');
    expect(s.openExternal.mock.calls.map((c) => c[0])).toEqual(['https://github.com/safwyls/hiltwright/tree/v0.3.0']);
  });
});

describe('firmware requests', () => {
  it('lists no backups for an id that is not a known saber', async () => {
    expect(await call('flash:listBackups', 'abcdef012345')).toEqual([]);
    expect(await call('flash:listBackups', '../..')).toEqual([]);
  });

  it('refuses to restore to a saber it does not know', async () => {
    expect(await refusalOf(call('flash:restore', 'abcdef012345', '2026-12-01T10-00-00-000Z-before.bin', null))).toContain('Unknown saber');
  });

  it('refuses a backup name that is not a plain .bin file name', async () => {
    const saber = await connect();
    for (const file of ['../x.bin', 'a/b.bin', 'a\\b.bin', '..\\x.bin', 'x.dfu', 'x.bin.txt']) {
      expect(await refusalOf(call('flash:restore', saber.id, file, null)), file).toContain('Not a backup file name');
    }
  });

  it('refuses to write firmware from outside Hiltwright\'s own build folder', async () => {
    const saber = await connect();
    const builds = join(root, 'builds');
    await mkdir(join(root, 'evil'), { recursive: true });
    const evil = join(root, 'evil', 'firmware.dfu');
    await writeFile(evil, Buffer.alloc(16));
    for (const p of [evil, `${builds}/../evil/firmware.dfu`, `${builds}-other/firmware.dfu`, join(tmpdir(), 'firmware.dfu')]) {
      expect(await refusalOf(call('flash:write', saber.id, p, null)), p).toContain('Only firmware built by Hiltwright can be written');
    }
  });
});
