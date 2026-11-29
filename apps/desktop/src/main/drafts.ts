// Work in progress the owner has not saved yet, kept on disk so a crash does not lose it.
//
// The page writes a draft a moment after each change while there is unsaved work, and clears it when the work is
// saved or deliberately thrown away. A draft still here when Hiltwright starts is work a crash (or a power cut, or a
// killed process) took away, and the page offers it back. One small JSON file per kind of work, in <userData>/drafts,
// written to a temporary file, flushed and renamed into place, so a crash mid-write leaves the last good draft.

import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeSync } from 'node:fs';
import { join } from 'node:path';

/** What a draft may be called: a short word, so a key can never reach outside the drafts folder. */
const KEY = /^[a-z][a-z0-9-]{0,39}$/;
/** A draft larger than this is refused: a style with its undo history is a few hundred KB at most. */
export const MAX_DRAFT_BYTES = 4 * 1024 * 1024;

export interface Draft { key: string; savedAt: string; value: unknown }

export function draftStore(dir: string) {
  const file = (key: string) => { if (!KEY.test(key)) throw new Error(`Not a draft name: ${JSON.stringify(key).slice(0, 60)}`); return join(dir, `${key}.json`); };
  let n = 0;
  return {
    put(key: string, value: unknown, now = new Date()): void {
      const target = file(key);
      const text = JSON.stringify({ key, savedAt: now.toISOString(), value } satisfies Draft);
      if (Buffer.byteLength(text) > MAX_DRAFT_BYTES) throw new Error(`The ${key} draft is too large to keep (${(Buffer.byteLength(text) / 1048576).toFixed(1)} MB)`);
      mkdirSync(dir, { recursive: true });
      const tmp = `${target}.${process.pid}.${n++}.tmp`;
      const fd = openSync(tmp, 'w');
      try { writeSync(fd, text); fsyncSync(fd); } finally { closeSync(fd); }
      renameSync(tmp, target);
    },
    get(key: string): Draft | null {
      try {
        const d = JSON.parse(readFileSync(file(key), 'utf8')) as Draft;
        return d && d.key === key && typeof d.savedAt === 'string' ? d : null;
      } catch { return null; }
    },
    clear(key: string): void { rmSync(file(key), { force: true }); },
  };
}
