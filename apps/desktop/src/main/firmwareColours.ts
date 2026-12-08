// The colours compiled into a saber's installed firmware, read back from the config its build wrote. 0.3.1-beta.6
// compiled them in but saved its firmware records without them (HW 2026-12-07), so Hiltwright showed every look's
// placeholder colours, and the next build would have compiled none in. Kept apart from ipc.ts to test without Electron.

import { readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { defaultArgs, parseConfig, presetArrays, readGeneratedHeader, type FirmwareManifest } from '@hiltwright/core';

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
