// @vitest-environment jsdom
// The saber session (useBoard), changing presets on a simulated ProffieOS saber (board.sim.ts): choosing, editing,
// duplicating, moving and deleting presets, style writes, writes the saber does not confirm, queued writes, a card
// shared with the computer, and console commands.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
import { connected, run, settle, start, startingPresets, tick, until } from './board.sim';

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('choosePreset', () => {
  it('makes the chosen preset current on the saber and in info, and resolves true', async () => {
    const w = await connected();
    expect(await run(() => w.hook.current.choosePreset(2))).toBe(true);
    expect(w.saber.current).toBe(2);
    expect(w.hook.current.info?.currentPreset).toBe(2);
  });
});

describe('editPreset', () => {
  const cases: [string, Record<string, unknown>, (p: ReturnType<typeof startingPresets>[number]) => unknown, unknown][] = [
    ['a new name', { name: 'Ahsoka' }, (p) => p.name, 'Ahsoka'],
    ['a new font', { font: 'TeensySF;common' }, (p) => p.font, 'TeensySF;common'],
    ['a new track', { track: 'tracks/mars.wav' }, (p) => p.track, 'tracks/mars.wav'],
    ['a new style for blade 1', { styles: { 1: 'builtin 0 1 65535,0,0' } }, (p) => p.styles[0], 'builtin 0 1 65535,0,0'],
  ];
  for (const [what, patch, field, value] of cases) {
    it(`writes ${what} to the current preset, shows the read-back and resolves true`, async () => {
      const w = await connected();
      expect(await run(() => w.hook.current.editPreset(patch, `Edit ${what}`))).toBe(true);
      expect(field(w.saber.presets[0])).toBe(value);
      expect(field(w.hook.current.info!.presets[0])).toBe(value);
      expect(w.hook.current.save.kind).toBe('saved');
    });
  }

  it("keeps the saber's record up to date with the presets after the change", async () => {
    const w = await connected();
    const id = w.hook.current.saber!.id;
    await run(() => w.hook.current.editPreset({ name: 'Ahsoka' }, 'Rename preset'));
    const updates = w.main.callsTo('library.update').filter((c) => (c[1] as { presets?: unknown }).presets);
    expect(updates.length).toBeGreaterThanOrEqual(1);
    const [uid, patch] = updates.at(-1)! as [string, { presets: { name: string }[] }];
    expect(uid).toBe(id);
    expect(patch.presets.map((p) => p.name)).toEqual(['Ahsoka', 'Valkyrie', 'Preset: 3']);
  });

  it('saves a snapshot of the presets before the change is sent', async () => {
    const w = await connected();
    const id = w.hook.current.saber!.id;
    const before = w.main.callsTo('snapshots.save').length;
    await run(() => w.hook.current.editPreset({ font: 'TeensySF;common' }, 'Font → TeensySF'));
    const saves = w.main.callsTo('snapshots.save').slice(before);
    expect(saves).toHaveLength(1);
    expect(saves[0][0]).toBe(id);
    expect(saves[0][2]).toEqual(startingPresets());
    const snapAt = w.log.lastIndexOf('api snapshots.save');
    const writeAt = w.log.indexOf('> set_font TeensySF;common');
    expect(snapAt).toBeGreaterThanOrEqual(0);
    expect(snapAt).toBeLessThan(writeAt);
  });

  it('an empty patch resolves false and sends nothing', async () => {
    const w = await connected();
    const sent = w.saber.sent.length;
    expect(await run(() => w.hook.current.editPreset({}, 'Nothing'))).toBe(false);
    await tick(2000);
    expect(w.saber.sent.slice(sent)).toEqual([]);
  });

  it('with no current preset known, resolves false and writes nothing', async () => {
    const w = await connected({ configure: (s) => { s.presetUnknown = true; } });
    expect(w.hook.current.info?.currentPreset ?? null).toBeNull();
    expect(await run(() => w.hook.current.editPreset({ name: 'Ahsoka' }, 'Rename preset'))).toBe(false);
    expect(w.saber.writes()).toEqual([]);
  });
});

describe('list changes', () => {
  it('duplicatePreset: the list read back has the copy, and resolves true', async () => {
    const w = await connected();
    expect(await run(() => w.hook.current.duplicatePreset())).toBe(true);
    expect(w.saber.presets).toHaveLength(4);
    expect(w.hook.current.info?.presets).toEqual(w.saber.presets);
    expect(w.hook.current.info?.presets.map((p) => p.name)).toEqual(['Mara Jade Skywalker', 'Mara Jade Skywalker', 'Valkyrie', 'Preset: 3']);
  });

  it('movePreset: the list read back has the preset in its new place, and resolves true', async () => {
    const w = await connected();
    await run(() => w.hook.current.choosePreset(2));
    expect(await run(() => w.hook.current.movePreset(0))).toBe(true);
    expect(w.hook.current.info?.presets.map((p) => p.name)).toEqual(['Preset: 3', 'Mara Jade Skywalker', 'Valkyrie']);
    expect(w.hook.current.info?.presets).toEqual(w.saber.presets);
  });

  it('deletePreset: the list read back is one shorter, and resolves true', async () => {
    const w = await connected();
    await run(() => w.hook.current.choosePreset(1));
    expect(await run(() => w.hook.current.deletePreset())).toBe(true);
    expect(w.hook.current.info?.presets.map((p) => p.name)).toEqual(['Mara Jade Skywalker', 'Preset: 3']);
  });

  it('a list change the saber does not make resolves false, and info shows the list it does have', async () => {
    const w = await connected({ configure: (s) => { s.ignoreSets = true; } });
    expect(await run(() => w.hook.current.duplicatePreset())).toBe(false);
    expect(w.hook.current.info?.presets).toEqual(startingPresets());
    expect(w.hook.current.save.kind).toBe('failed');
  });
});

describe('setPresetStyles', () => {
  it('selects the preset first when it is not current, then writes the styles, and resolves true', async () => {
    const w = await connected();
    const sent = w.saber.sent.length;
    expect(await run(() => w.hook.current.setPresetStyles(1, { 1: 'builtin 1 1 0,0,65535' }, 'Blue → Valkyrie'))).toBe(true);
    const after = w.saber.sent.slice(sent);
    const select = after.indexOf('set_preset 1');
    const write = after.indexOf('set_style1 builtin 1 1 0,0,65535');
    expect(select).toBeGreaterThanOrEqual(0);
    expect(write).toBeGreaterThan(select);
    expect(w.saber.presets[1].styles[0]).toBe('builtin 1 1 0,0,65535');
    expect(w.hook.current.info?.presets[1].styles[0]).toBe('builtin 1 1 0,0,65535');
  });

  it('on the current preset, writes the styles without choosing another preset', async () => {
    const w = await connected();
    expect(await run(() => w.hook.current.setPresetStyles(0, { 2: 'builtin 0 2 1,2,3' }, 'Accent'))).toBe(true);
    expect(w.saber.presets[0].styles[1]).toBe('builtin 0 2 1,2,3');
    expect(w.saber.sent.filter((c) => /^set_preset [^0]/.test(c))).toEqual([]);
  });
});

describe('writes the saber does not confirm', () => {
  it('a write whose read-back differs resolves false, and save says it failed', async () => {
    const w = await connected({ configure: (s) => { s.ignoreSets = true; } });
    expect(await run(() => w.hook.current.editPreset({ font: 'TeensySF;common' }, 'Font → TeensySF'))).toBe(false);
    const save = w.hook.current.save as { kind: string; error?: string };
    expect(save.kind).toBe('failed');
    expect(save.error).toBeTruthy();
  });

  it('a write the saber refuses (Whut?) resolves false, and save says it failed', async () => {
    const w = await connected({ configure: (s) => { s.rejectSets = true; } });
    expect(await run(() => w.hook.current.editPreset({ name: 'Ahsoka' }, 'Rename preset'))).toBe(false);
    expect(w.hook.current.save).toMatchObject({ kind: 'failed' });
    expect((w.hook.current.save as { error?: string }).error).toBeTruthy();
  });

  it('a write the port will not take resolves false, and save says it failed', async () => {
    const w = await connected();
    w.saber.refuseWrite = true;
    expect(await run(() => w.hook.current.editPreset({ name: 'Ahsoka' }, 'Rename preset'))).toBe(false);
    expect(w.hook.current.save).toMatchObject({ kind: 'failed' });
  });

  it('a saber with no readable card: the change resolves false and save says why', async () => {
    const w = await connected();
    w.saber.noCard = true;
    expect(await run(() => w.hook.current.editPreset({ font: 'TeensySF;common' }, 'Font → TeensySF'))).toBe(false);
    expect(w.hook.current.save).toMatchObject({ kind: 'failed' });
    expect((w.hook.current.save as { error?: string }).error).toMatch(/SD card|card/i);
  });

  it('unplugged during a change: resolves false, and the session goes idle', async () => {
    const w = await connected();
    const edit = await start(() => w.hook.current.editPreset({ font: 'TeensySF;common' }, 'Font → TeensySF'));
    await until(() => w.saber.sent.includes('set_font TeensySF;common'), 'the write to be sent');
    w.saber.unplug();
    expect(await settle(edit.promise)).toBe(false);
    await until(() => w.hook.current.status !== 'connected', 'the unplug to be noticed', 10_000);
    expect(w.hook.current.status).toBe('idle');
    expect(w.hook.current.save).toMatchObject({ kind: 'failed' });
  });
});

describe('writes queue, never drop', () => {
  it('two edits made back to back are both sent, in order, and both confirmed', async () => {
    const w = await connected();
    const a = await start(() => w.hook.current.editPreset({ name: 'First' }, 'Name 1'));
    const b = await start(() => w.hook.current.editPreset({ name: 'Second' }, 'Name 2'));
    expect(await settle(a.promise)).toBe(true);
    expect(await settle(b.promise)).toBe(true);
    const names = w.saber.writes().filter((c) => c.startsWith('set_name '));
    expect(names).toEqual(['set_name First', 'set_name Second']);
    expect(w.saber.presets[0].name).toBe('Second');
    expect(w.hook.current.info?.presets[0].name).toBe('Second');
  });

  it('a preset choice and an edit made back to back run in turn: the edit lands on the chosen preset', async () => {
    const w = await connected();
    const a = await start(() => w.hook.current.choosePreset(1));
    const b = await start(() => w.hook.current.editPreset({ name: 'Valkyrie II' }, 'Rename'));
    expect(await settle(a.promise)).toBe(true);
    expect(await settle(b.promise)).toBe(true);
    expect(w.saber.presets.map((p) => p.name)).toEqual(['Mara Jade Skywalker', 'Valkyrie II', 'Preset: 3']);
  });
});

describe('while the card is shared with the computer', () => {
  const ops: [string, (b: Awaited<ReturnType<typeof connected>>['hook']['current']) => Promise<boolean>][] = [
    ['choosePreset', (b) => b.choosePreset(1)],
    ['editPreset', (b) => b.editPreset({ name: 'Ahsoka' }, 'Rename')],
    ['setPresetStyles', (b) => b.setPresetStyles(1, { 1: 'builtin 1 1 1,2,3' }, 'Style')],
    ['duplicatePreset', (b) => b.duplicatePreset()],
    ['movePreset', (b) => b.movePreset(2)],
    ['deletePreset', (b) => b.deletePreset()],
  ];
  for (const [name, op] of ops) {
    it(`${name} resolves false, sends nothing to the saber, and save says the card is borrowed`, async () => {
      const w = await connected();
      await run(async () => { w.hook.current.cardShared('E:\\'); });
      const sent = w.saber.sent.length;
      expect(await run(() => op(w.hook.current))).toBe(false);
      await tick(1000);
      expect(w.saber.sent.slice(sent)).toEqual([]);
      expect(w.hook.current.save).toMatchObject({ kind: 'failed' });
      expect((w.hook.current.save as { error?: string }).error).toMatch(/card/i);
    });
  }

  it('a saber that said its card is shared refuses changes the same way', async () => {
    const w = await connected({ configure: (s) => { s.sdShared = true; } });
    const sent = w.saber.sent.length;
    expect(await run(() => w.hook.current.editPreset({ name: 'Ahsoka' }, 'Rename'))).toBe(false);
    expect(w.saber.sent.slice(sent)).toEqual([]);
  });

  it('once the card is given back, changes are sent again', async () => {
    const w = await connected();
    await run(async () => { w.hook.current.cardShared('E:\\'); });
    expect(await run(() => w.hook.current.editPreset({ name: 'Ahsoka' }, 'Rename'))).toBe(false);
    await run(async () => { w.hook.current.cardGivenBack(); });
    expect(w.hook.current.card.shared).toBe(false);
    expect(await run(() => w.hook.current.editPreset({ name: 'Ahsoka' }, 'Rename'))).toBe(true);
    expect(w.saber.presets[0].name).toBe('Ahsoka');
  });
});

describe('send', () => {
  it("sends a console command and resolves the saber's answer lines", async () => {
    const w = await connected();
    const r = await run(() => w.hook.current.send('get_volume'));
    expect(r.lines.map((l) => l.trim())).toContain('1400');
    expect(w.saber.sent.at(-1)).toBe('get_volume');
  });

  it('a command the saber does not know comes back as its Whut? answer', async () => {
    const w = await connected();
    const r = await run(() => w.hook.current.send('make_tea'));
    expect(r.lines.some((l) => /^Whut\? :make_tea/.test(l))).toBe(true);
  });

  it('waits its turn behind a change already under way', async () => {
    const w = await connected();
    const edit = await start(() => w.hook.current.editPreset({ name: 'Ahsoka' }, 'Rename'));
    const q = await start(() => w.hook.current.send('get_volume'));
    await settle(edit.promise);
    await settle(q.promise);
    const nameAt = w.saber.sent.indexOf('set_name Ahsoka');
    const volAt = w.saber.sent.lastIndexOf('get_volume');
    expect(nameAt).toBeGreaterThanOrEqual(0);
    expect(volAt).toBeGreaterThan(nameAt);
  });
});
