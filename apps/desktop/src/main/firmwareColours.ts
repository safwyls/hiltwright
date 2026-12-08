// The colours compiled into a saber's installed firmware, read back from the config its build wrote. 0.3.1-beta.6
// compiled them in but saved its firmware records without them (HW 2026-12-07), so Hiltwright showed every look's
// placeholder colours, and the next build would have compiled none in. Kept apart from ipc.ts to test without Electron.

import { readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { defaultArgs, parseConfig, presetArrays, readGeneratedHeader, type FirmwareManifest } from '@hiltwright/core';
import { cleanFirmware } from './firmwareRecord';

/** The folder a saber builds in, as buildFirmware names it. */
export const saberBuildDir = (buildRoot: string, saberId: string) => join(buildRoot, saberId.replace(/[^A-Za-z0-9_-]/g, '_'));

/** A config written after the install is a later build, not the one on the saber. */
const SLACK_MS = 60_000;

/**
 * The firmware record with each slot's compiled colours put back, from the config of the build that was installed: its
 * header carries the record's hash, it was written before the install, and it has the record's presets. Null: the
 * record already has colours, or no such config is there, or it compiled none in.
 */
export async function recoverCompiledArgs(firmware: FirmwareManifest, saberDir: string): Promise<FirmwareManifest | null> {
  if (firmware.presets.some((p) => p.args?.some(Boolean))) return null;
  const installed = Date.parse(firmware.at);
  let names: string[];
  try { names = (await readdir(saberDir)).filter((n) => n.endsWith('.h')); } catch { return null; }
  for (const name of names) {
    const path = join(saberDir, name);
    try {
      if (Number.isFinite(installed) && (await stat(path)).mtimeMs > installed + SLACK_MS) continue;
      const text = await readFile(path, 'utf8');
      if (readGeneratedHeader(text)?.hash !== firmware.hash) continue;
      const list = presetArrays(parseConfig(text))[0]?.presets ?? [];
      if (list.length !== firmware.presets.length) continue;
      const presets = firmware.presets.map((p, i) => {
        const args = p.looks.map((_id, k) => {
          const s = list[i].styles[k];
          if (s?.kind === 'styleptr') return s.args ? defaultArgs(s.args) : null;
          // A library look is written after a comment naming it: `/* Name */ StylePtr<…>("…")`.
          return s?.kind === 'raw' ? defaultArgs(/StylePtr<[\s\S]*>\s*\(\s*"([^"\\]*)"\s*\)\s*$/.exec(s.code)?.[1]) : null;
        });
        return args.some(Boolean) ? { ...p, args } : p;
      });
      return presets.some((p) => p.args) ? { ...firmware, presets } : null;
    } catch { /* not readable, or not a config: try the next */ }
  }
  return null;
}

/** What putBackCompiledColours needs of the saber library. */
export interface SaberStore {
  list(): Promise<{ id: string; firmware?: FirmwareManifest | null }[]>;
  update(id: string, patch: { firmware: FirmwareManifest }): Promise<unknown>;
}

/**
 * At startup: every saber whose firmware record lost its compiled colours gets them back from its build folder, checked
 * as any record is before it is stored. One saber that fails is skipped; the rest still get theirs. Returns the sabers
 * put right.
 */
export async function putBackCompiledColours(store: SaberStore, buildRoot: string, log: (line: string) => void = () => undefined): Promise<string[]> {
  const done: string[] = [];
  for (const s of await store.list()) {
    if (!s.firmware) continue;
    try {
      const fixed = await recoverCompiledArgs(s.firmware, saberBuildDir(buildRoot, s.id));
      if (!fixed) continue;
      await store.update(s.id, { firmware: cleanFirmware(fixed) });
      done.push(s.id);
      log(`[library] saber ${s.id}: the colours compiled into its firmware put back from its build's config (${fixed.presets.filter((p) => p.args).length} preset(s))`);
    } catch (err) {
      log(`[library] saber ${s.id}: putting back compiled colours failed: ${String(err)}`);
    }
  }
  return done;
}
