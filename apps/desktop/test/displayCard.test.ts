// A display's pictures on a card (displayCard.ts): what is written, what of the owner's is kept, and a run cut short.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { contentHash, displayCard, displayFiles, displayMark, presetFiles, type DisplayCard, type DisplaySetup } from '@hiltwright/core';
import { DISPLAY_NOTE, readDisplayOnCard, writeDisplay } from '../src/main/displayCard';
import { cleanVisualizers } from '../src/main/visualizersStore';
import { cleanOwnVisualizer } from '../src/shared/visualizerFiles';

let dir = ''; let root = ''; let common = ''; let backupDir = '';
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'hw-display-')); root = join(dir, 'card'); common = join(root, 'common'); backupDir = join(dir, 'kept'); await mkdir(common, { recursive: true }); });
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

const cardOf = (shows: DisplaySetup['shows'], fps?: number): DisplayCard => displayCard({ type: 'oled-128x32', shows, ...(fps ? { fps } : {}) }, []).card!;
const names = async () => (await readdir(common)).sort();
const text = (n: string) => readFile(join(common, n), 'latin1');
const put = (n: string, body: string) => writeFile(join(common, n), body, 'latin1');
const write = (c: DisplayCard | null, over = {}) => writeDisplay(root, c, { backupDir, freeBytes: null, ...over });

describe('a display’s pictures on a card', () => {
  it('go in common with the config.ini lines they play by, and the card then has their mark', async () => {
    const c = cardOf({ on: 'hwv_hum', clsh: 'hwv_shock' });
    expect(await readDisplayOnCard(root, [])).toEqual({ mark: null, ours: false, fonts: [] });
    expect(await write(c)).toEqual({ mark: displayMark(c, contentHash), backup: null, files: 2 });
    expect(await names()).toEqual([DISPLAY_NOTE, 'clsh.pbm', 'config.ini', 'on.pbm']);
    expect(new Uint8Array(await readFile(join(common, 'on.pbm')))).toEqual(displayFiles(c).find((f) => f.name === 'on.pbm')!.bytes);
    expect(await text('config.ini')).toBe('ProffieOSAnimationFrameRate=15\nProffieOSOnImageDuration=3600000\n');
    expect(existsSync(backupDir)).toBe(false);
    expect(await readDisplayOnCard(root, [])).toEqual({ mark: displayMark(c, contentHash), ours: true, fonts: [] });
  });

  it('take the place of the owner’s own for the same moment, which are kept on this computer, and leave everything else', async () => {
    await put('on.bmp', 'their on'); await put('ON2.pbm', 'their second'); await put('idle.bmp', 'their idle'); await put('mup.wav', 'menu'); await put('font.wav', 'sound');
    await mkdir(join(common, 'on')); await put('on/on3.bmp', 'their third'); await put('on/on1.wav', 'a sound in the same folder');
    await put('config.ini', '# caf\xe9\r\nvolume=1800\r\nProffieOSAnimationFrameRate=4\r\n');
    const r = await write(cardOf({ on: 'hwv_hum' }));
    expect(r.backup).toBe(backupDir);
    expect(await names()).toEqual([DISPLAY_NOTE, 'config.ini', 'font.wav', 'idle.bmp', 'mup.wav', 'on', 'on.pbm']);
    expect(await readdir(join(common, 'on'))).toEqual(['on1.wav']);
    expect(await text('config.ini')).toBe('# caf\xe9\r\nvolume=1800\r\nProffieOSAnimationFrameRate=15\r\nProffieOSOnImageDuration=3600000\r\n');
    const kept = join(backupDir, 'common');
    expect(await readFile(join(kept, 'on.bmp'), 'latin1')).toBe('their on');
    expect(await readFile(join(kept, 'ON2.pbm'), 'latin1')).toBe('their second');
    expect(await readFile(join(kept, 'on', 'on3.bmp'), 'latin1')).toBe('their third');
    expect(await readFile(join(kept, 'config.ini'), 'latin1')).toContain('ProffieOSAnimationFrameRate=4');
    expect(existsSync(join(kept, 'idle.bmp'))).toBe(false);
  });

  it('of an earlier set go when they are no longer wanted, and the config.ini lines go back to what they were', async () => {
    await put('config.ini', 'volume=1800\nProffieOSAnimationFrameRate=4\n');
    await write(cardOf({ on: 'hwv_hum', clsh: 'hwv_shock' }));
    await rm(backupDir, { recursive: true });
    await write(cardOf({ clsh: 'hwv_shock' }, 20));
    expect(await names()).toEqual([DISPLAY_NOTE, 'clsh.pbm', 'config.ini']);
    expect(await text('config.ini')).toBe('volume=1800\nProffieOSAnimationFrameRate=20\n');
    await write(null);
    expect(await names()).toEqual(['config.ini']);
    expect(await text('config.ini')).toBe('volume=1800\nProffieOSAnimationFrameRate=4\n');
    expect(await readDisplayOnCard(root, [])).toEqual({ mark: null, ours: false, fonts: [] });
  });

  it('leave no config.ini behind when there was none', async () => {
    await write(cardOf({ on: 'hwv_hum' }));
    await write(null);
    expect(await names()).toEqual([]);
  });

  it('the owner has changed since are theirs: kept on this computer when replaced, and left when ours go', async () => {
    await write(cardOf({ on: 'hwv_hum', clsh: 'hwv_shock' }));
    await put('on.pbm', 'their own drawing'); await put('config.ini', 'ProffieOSAnimationFrameRate=9\nProffieOSOnImageDuration=3600000\n');
    await write(null);
    expect(await names()).toEqual(['config.ini', 'on.pbm']);
    expect(await text('config.ini')).toBe('ProffieOSAnimationFrameRate=9\n');
    await write(cardOf({ on: 'hwv_levels' }));
    expect(await readFile(join(backupDir, 'common', 'on.pbm'), 'latin1')).toBe('their own drawing');
  });

  it('written again change nothing and copy nothing', async () => {
    const c = cardOf({ on: 'hwv_hum' });
    await write(c);
    const before = await text('on.pbm');
    expect((await write(c)).backup).toBeNull();
    expect(await text('on.pbm')).toBe(before);
    expect(await names()).toEqual([DISPLAY_NOTE, 'config.ini', 'on.pbm']);
  });

  it('cut short say so, do not pass for finished, and the next run puts them right', async () => {
    await put('clsh.bmp', 'their clash');
    let n = 0;
    await expect(write(cardOf({ on: 'hwv_hum', clsh: 'hwv_shock', idle: 'hwv_embers' }), { moveIn: async (a: string, b: string) => { if (++n === 2) throw Object.assign(new Error('EIO: i/o error'), { code: 'EIO' }); await rename(a, b); } })).rejects.toThrow(/only partly written \(EIO\).*kept in/);
    expect(await readDisplayOnCard(root, [])).toMatchObject({ mark: null, ours: true });
    expect((await names()).filter((x) => x.startsWith('.hiltwright-new-'))).toEqual([]);
    // The owner's clash picture was copied before anything moved, and what did land is known as ours.
    expect(await readFile(join(backupDir, 'common', 'clsh.bmp'), 'latin1')).toBe('their clash');
    const c = cardOf({ on: 'hwv_hum' });
    expect((await write(c, { backupDir: join(dir, 'second') })).mark).toBe(displayMark(c, contentHash));
    expect(await names()).toEqual([DISPLAY_NOTE, 'config.ini', 'on.pbm']);
    expect(existsSync(join(dir, 'second'))).toBe(false);
  });

  it('are not started on a card without room, or one whose old files cannot be kept', async () => {
    await put('on.bmp', 'theirs');
    await expect(write(cardOf({ on: 'hwv_hum' }), { freeBytes: 1000 })).rejects.toThrow(/Nothing was copied/);
    await writeFile(join(dir, 'kept'), 'a file where the folder should go');
    await expect(write(cardOf({ on: 'hwv_hum' }))).rejects.toThrow(/the card was not changed/);
    expect(await names()).toEqual(['on.bmp']);
  });

  it('a font brings for itself are found, with its sounds left out', async () => {
    await mkdir(join(root, 'Kylo', 'font'), { recursive: true }); await mkdir(join(root, 'Rey'));
    await writeFile(join(root, 'Kylo', 'on.bmp'), 'x'); await writeFile(join(root, 'Kylo', 'font', 'font1.wav'), 'x'); await writeFile(join(root, 'Rey', 'font.wav'), 'x');
    expect((await readDisplayOnCard(root, ['Kylo', 'Rey', 'Gone'])).fonts).toEqual([{ font: 'Kylo', moments: ['on'] }]);
  });

  describe('for single presets', () => {
    const KYLO = 'common/hw-kylo;Kylo;common', REY = 'common/hw-rey;Rey;common';
    const named = (shows: DisplaySetup['shows'], presets: { name: string; font: string; picture?: string }[]) => displayCard({ type: 'oled-128x32', shows }, [], presets).card!;
    const inside = async (folder: string) => (await readdir(join(common, folder))).sort();
    const bring = async (font: string, file: string) => { await mkdir(join(root, font), { recursive: true }); await writeFile(join(root, font, file), 'the font’s'); };

    it('go in the folder each font names, with the speed beside them, and a preset with none has its folder too', async () => {
      const c = named({ font: 'hwv_shuffle' }, [{ name: 'Kylo', font: KYLO, picture: 'hwv_namelock' }, { name: 'Rey', font: REY }]);
      expect(await write(c)).toEqual({ mark: displayMark(c, contentHash), backup: null, files: 2 });
      expect(await names()).toEqual([DISPLAY_NOTE, 'config.ini', 'font.pbm', 'hw-kylo', 'hw-rey']);
      expect(await inside('hw-kylo')).toEqual(['config.ini', 'font.pbm']);
      expect(await inside('hw-rey')).toEqual([]);
      expect(await text('hw-kylo/config.ini')).toBe('ProffieOSAnimationFrameRate=15\n');
      expect(new Uint8Array(await readFile(join(common, 'hw-kylo', 'font.pbm')))).toEqual(presetFiles(c, c.presets![0], new Set())[0].bytes);
      expect((await readDisplayOnCard(root, [])).mark).toBe(displayMark(c, contentHash));
    });

    it('picked for every preset give way to a font’s own, and picked for the one do not', async () => {
      await bring('Kylo', 'font.bmp'); await bring('Rey', 'font.bmp');
      await write(named({ font: 'hwv_namelock', bladein: 'hwv_namelock' }, [{ name: 'Kylo', font: KYLO, picture: 'hwv_jump' }, { name: 'Rey', font: REY }]));
      expect(await inside('hw-kylo')).toEqual(['bladein.pbm', 'config.ini', 'font.pbm']);
      expect(await inside('hw-rey')).toEqual(['bladein.pbm', 'config.ini']);
      expect(await readFile(join(root, 'Kylo', 'font.bmp'), 'utf8')).toBe('the font’s');
    });

    it('go when they are no longer wanted, and their folders stay for the fonts that name them', async () => {
      const at = [{ name: 'Kylo', font: KYLO }, { name: 'Rey', font: REY }];
      await write(named({ font: 'hwv_namelock' }, at));
      const c = named({}, at);
      expect(await write(c)).toMatchObject({ mark: displayMark(c, contentHash), files: 0 });
      expect([await inside('hw-kylo'), await inside('hw-rey')]).toEqual([[], []]);
      await write(named({ font: 'hwv_namelock' }, [at[0]]));
      await write(null);
      expect(await names()).toEqual(['hw-kylo', 'hw-rey']);
      expect(await inside('hw-kylo')).toEqual([]);
      expect(existsSync(backupDir)).toBe(false);
    });

    it('replace what the owner put in a folder, and keep that on this computer', async () => {
      await mkdir(join(common, 'hw-kylo')); await put('hw-kylo/font.bmp', 'their drawing'); await put('hw-kylo/notes.txt', 'their notes');
      await write(named({ font: 'hwv_namelock' }, [{ name: 'Kylo', font: KYLO }]));
      expect(await inside('hw-kylo')).toEqual(['config.ini', 'font.pbm', 'notes.txt']);
      expect(await readFile(join(backupDir, 'common', 'hw-kylo', 'font.bmp'), 'latin1')).toBe('their drawing');
    });

    it('cut short are put right by the next run', async () => {
      const c = named({ font: 'hwv_namelock' }, [{ name: 'Kylo', font: KYLO }, { name: 'Rey', font: REY }]);
      let n = 0;
      await expect(write(c, { moveIn: async (a: string, b: string) => { if (++n === 3) throw Object.assign(new Error('EIO: i/o error'), { code: 'EIO' }); await rename(a, b); } })).rejects.toThrow(/only partly written/);
      expect(await readDisplayOnCard(root, [])).toMatchObject({ mark: null, ours: true });
      expect((await write(c)).mark).toBe(displayMark(c, contentHash));
      expect(await inside('hw-rey')).toEqual(['config.ini', 'font.pbm']);
      expect(existsSync(backupDir)).toBe(false);
    });
  });

  it('a note that names files outside common is not followed', async () => {
    await writeFile(join(root, 'presets.ini'), 'keep me');
    await put(DISPLAY_NOTE, JSON.stringify({ version: 1, mark: 'x', files: [{ name: '../presets.ini', sha256: 'x' }, { name: 'hw-a/../../presets.ini', sha256: 'x' }], ini: { 'volume': { set: '1', was: null }, 'ProffieOSOnImageDuration': { set: '5', was: 'a\nb=1' } } }));
    await put('config.ini', 'volume=1\nProffieOSOnImageDuration=5\n');
    await write(null);
    expect(await readFile(join(root, 'presets.ini'), 'utf8')).toBe('keep me');
    expect(await text('config.ini')).toBe('volume=1\nProffieOSOnImageDuration=5\n');
  });
});

describe('the owner’s own visualizers', () => {
  const mine = { id: 'viz_mine', name: 'Mine', by: '', about: '', play: 'loop', seconds: 1, for: [], elements: [] };
  it('are kept in form, never under one of ours', () => {
    expect(cleanOwnVisualizer(mine)).toEqual(mine);
    expect(cleanOwnVisualizer({ ...mine, id: 'hwv_hum' })).toBeNull();
    expect(cleanVisualizers({ version: 1, visualizers: [mine, { id: 1 }] })).toEqual({ value: { version: 1, visualizers: [mine] }, dropped: 1 });
    expect(cleanVisualizers([])).toBeNull();
  });
});
