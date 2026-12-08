import { describe, expect, it, vi } from 'vitest';
import { generateConfig, type FirmwareManifest, type ModelBlade, type SaberConfigModel } from '@hiltwright/core';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cleanFirmware } from '../src/main/firmwareRecord';
import { putBackCompiledColours, recoverCompiledArgs, saberBuildDir } from '../src/main/firmwareColours';

const main: ModelBlade = { id: 'b1', role: 'main', type: 'pixel', pixels: 132, order: 'GRB', extra: [], leds: [], parallel: 1, wiring: { kind: 'own', dataPin: 'bladePin', powerPins: ['bladePowerPin2', 'bladePowerPin3'] } };
const model: SaberConfigModel = { name: 'hiltwright_test', board: 'V2', boardFrom: 'owner', buttons: 2, prop: 'fett263', blades: [main], presets: [{ font: 'common', track: '', name: 'Preset 1' }] };
const record = () => ({ ...generateConfig(model).manifest, os: 'v8.10', at: '2026-09-24T10:00:00.000Z' });

describe('the firmware record a saber keeps', () => {
  it('keeps the board and blades the firmware was built for', () => {
    expect(cleanFirmware(record()).wiring).toEqual({ board: 'V2', blades: [main] });
  });

  it("keeps each look's fingerprint, and drops one that is not a short hex string (style-save-integrity ST2)", () => {
    const r = record();
    expect(r.looks.every((l) => typeof l.hash === 'string')).toBe(true);
    expect(cleanFirmware(r).looks.map((l) => l.hash)).toEqual(r.looks.map((l) => l.hash));
    const bad = { ...r, looks: r.looks.map((l, i) => ({ ...l, hash: i === 0 ? '<script>' : 'z'.repeat(40) })) };
    expect(cleanFirmware(bad).looks.every((l) => l.hash === undefined)).toBe(true);
  });

  it('still accepts a record from before the layout was kept', () => {
    const { wiring: _w, ...old } = record();
    expect(cleanFirmware(old).wiring).toBeUndefined();
  });

  it('refuses a layout that is malformed or too large', () => {
    expect(() => cleanFirmware({ ...record(), wiring: { board: 'V9', blades: [main] } })).toThrow();
    expect(() => cleanFirmware({ ...record(), wiring: { board: 'V2', blades: 'b1' } })).toThrow();
    expect(() => cleanFirmware({ ...record(), wiring: { board: 'V2', blades: [{ pixels: 3 }] } })).toThrow();
    expect(() => cleanFirmware({ ...record(), wiring: { board: 'V2', blades: Array.from({ length: 17 }, (_, i) => ({ ...main, id: `b${i}` })) } })).toThrow();
    expect(() => cleanFirmware({ ...record(), wiring: { board: 'V2', blades: [{ ...main, extra: ['x'.repeat(70000)] }] } })).toThrow(/too large/);
  });

  // HW 2026-12-07: 0.3.1-beta.6 compiled each slot's colours in and then dropped them here, so the record forgot them.
  it('keeps the colours compiled into each slot, and only argument words a config can hold', () => {
    const coloured = { ...record(), ...generateConfig({ ...model, presets: [{ ...model.presets[0], compiledArgs: ['65535,0,0 ~ 0,0,65535'] }] }).manifest, os: 'v8.10', at: '2026-12-07T23:17:47.596Z' };
    expect(cleanFirmware(coloured).presets[0].args).toEqual(['65535,0,0 ~ 0,0,65535']);
    const bad = { ...coloured, presets: [{ ...coloured.presets[0], args: ['");', 5] }] };
    expect(cleanFirmware(bad).presets[0].args).toBeUndefined();
    expect(cleanFirmware(record()).presets[0].args).toBeUndefined();
  });

  it('keeps which slots took the main blade colour, and drops anything that is not a blade number', () => {
    const r = record();
    const follows = { ...r, presets: [{ ...r.presets[0], fromBlade: [1, -1, 2.5, 99, '1'] }] };
    expect(cleanFirmware(follows).presets[0].fromBlade).toEqual([1]);
    expect(cleanFirmware(r).presets[0].fromBlade).toBeUndefined();
  });
});

describe('putting back colours a record was saved without (0.3.1-beta.6)', () => {
  const at = '2026-12-07T23:17:47.596Z';
  const coloured: SaberConfigModel = { ...model, presets: [{ ...model.presets[0], compiledArgs: ['65535,0,0 30069,0,0'] }, { font: 'Two;common', track: '', name: 'Two' }] };
  const lost = (m: SaberConfigModel = coloured) => {
    const r = cleanFirmware({ ...generateConfig(m).manifest, os: 'v8.10', at });
    return { ...r, presets: r.presets.map(({ args: _gone, ...p }) => p) };
  };
  const folder = (files: Record<string, string>, mtime = Date.parse(at) - 120_000) => {
    const dir = mkdtempSync(join(tmpdir(), 'hw-fwcolours-'));
    for (const [name, text] of Object.entries(files)) { writeFileSync(join(dir, name), text); utimesSync(join(dir, name), mtime / 1000, mtime / 1000); }
    return dir;
  };

  it("reads them back from the installed build's config", async () => {
    const dir = folder({ 'hiltwright_test.h': generateConfig(coloured).text });
    try {
      const fixed = await recoverCompiledArgs(lost(), dir);
      expect(fixed?.presets.map((p) => p.args ?? null)).toEqual([['65535,0,0 30069,0,0'], null]);
      expect(fixed?.hash).toBe(lost().hash);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('a library style written after its name is read too', async () => {
    const ember = { id: 'look_ember', name: 'Ember', source: 'pasted' as const, by: 'Hiltwright', code: 'StylePtr<Layers<RgbArg<BASE_COLOR_ARG,Red>>>()', header: null, roles: ['main' as const], args: [1], preview: '#ff0000', description: '' };
    const m: SaberConfigModel = { ...coloured, looks: [ember], presets: [{ ...coloured.presets[0], looks: ['look_ember'] }, coloured.presets[1]] };
    const dir = folder({ 'hiltwright_test.h': generateConfig(m).text });
    try { expect((await recoverCompiledArgs(lost(m), dir))?.presets[0].args).toEqual(['65535,0,0 30069,0,0']); } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('not from a later build, another firmware, or when the record has its colours; nothing when there is no folder', async () => {
    const later = folder({ 'hiltwright_test.h': generateConfig(coloured).text }, Date.parse(at) + 3_600_000);
    const other = folder({ 'hiltwright_test.h': generateConfig({ ...coloured, buttons: 1 }).text });
    try {
      expect(await recoverCompiledArgs(lost(), later)).toBeNull();
      expect(await recoverCompiledArgs(lost(), other)).toBeNull();
      expect(await recoverCompiledArgs(cleanFirmware({ ...generateConfig(coloured).manifest, os: 'v8.10', at }), other)).toBeNull();
      expect(await recoverCompiledArgs(lost(), join(tmpdir(), 'hw-no-such-folder-x'))).toBeNull();
    } finally { rmSync(later, { recursive: true, force: true }); rmSync(other, { recursive: true, force: true }); }
  });

  // What the app does at startup (ipc.ts), over a stand-in for the saber library.
  it('at startup, each saber that lost them gets them back and is saved; the rest are left as they are', async () => {
    const root = mkdtempSync(join(tmpdir(), 'hw-fwroot-'));
    const write = (id: string, text: string) => {
      const dir = saberBuildDir(root, id);
      mkdirSync(dir, { recursive: true });
      const f = join(dir, 'hiltwright_test.h');
      writeFileSync(f, text);
      const t = (Date.parse(at) - 120_000) / 1000;
      utimesSync(f, t, t);
    };
    write('lost', generateConfig(coloured).text);
    write('kept', generateConfig(coloured).text);
    try {
      const sabers = [
        // A broken record is skipped, and the sabers after it still get their colours.
        { id: 'bad', firmware: { ...lost(), presets: 'x' } as unknown as FirmwareManifest },
        { id: 'lost', firmware: lost() },
        { id: 'kept', firmware: cleanFirmware({ ...generateConfig(coloured).manifest, os: 'v8.10', at }) },
        { id: 'planned', firmware: null },
        { id: 'nofolder', firmware: lost() },
      ];
      const update = vi.fn(async () => undefined);
      const lines: string[] = [];
      const done = await putBackCompiledColours({ list: async () => sabers, update }, root, (l) => lines.push(l));
      expect(done).toEqual(['lost']);
      expect(update).toHaveBeenCalledTimes(1);
      const [id, patch] = update.mock.calls[0] as unknown as [string, { firmware: FirmwareManifest }];
      expect(id).toBe('lost');
      expect(patch.firmware.presets.map((p) => p.args ?? null)).toEqual([['65535,0,0 30069,0,0'], null]);
      expect(patch.firmware.hash).toBe(lost().hash);
      expect(lines.some((l) => l.includes('saber lost') && l.includes('1 preset'))).toBe(true);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('a saber whose save fails is reported, and the others are still put right', async () => {
    const root = mkdtempSync(join(tmpdir(), 'hw-fwroot-'));
    for (const id of ['a', 'b']) {
      const dir = saberBuildDir(root, id);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'hiltwright_test.h'), generateConfig(coloured).text);
      const t = (Date.parse(at) - 120_000) / 1000;
      utimesSync(join(dir, 'hiltwright_test.h'), t, t);
    }
    try {
      const update = vi.fn(async (id: string) => { if (id === 'a') throw new Error('disk full'); });
      const lines: string[] = [];
      const done = await putBackCompiledColours({ list: async () => [{ id: 'a', firmware: lost() }, { id: 'b', firmware: lost() }], update }, root, (l) => lines.push(l));
      expect(done).toEqual(['b']);
      expect(lines.some((l) => l.includes('saber a') && l.includes('disk full'))).toBe(true);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});
