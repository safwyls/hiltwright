// What happens when part of Hiltwright stops: the evidence it leaves, and getting the owner's window back.
//
// Native crashes (the page's process, the GPU process, main itself) write a minidump through Electron's crashReporter,
// kept on this computer and never uploaded; the diagnostics file lists them. When the page's process ends without
// being asked to, the window would otherwise sit blank: it is reloaded, a few times at most, and the page is told so
// it can offer back the work it had not saved (drafts.ts).

import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** Every minidump under the crash folder (Crashpad keeps them in reports/ and pending/), newest first. */
export function listCrashReports(dir: string): { name: string; at: Date; bytes: number }[] {
  const out: { name: string; at: Date; bytes: number }[] = [];
  const walk = (d: string, depth: number) => {
    if (depth > 3) return;
    let names: string[] = [];
    try { names = readdirSync(d); } catch { return; }
    for (const n of names) {
      const p = join(d, n);
      try {
        const s = statSync(p);
        if (s.isDirectory()) walk(p, depth + 1);
        else if (/\.dmp$/i.test(n)) out.push({ name: n, at: s.mtime, bytes: s.size });
      } catch { /* gone while listing */ }
    }
  };
  walk(dir, 0);
  return out.sort((a, b) => b.at.getTime() - a.at.getTime());
}

/** The last time this run's page stopped on its own, for the reloaded page to mention. */
let lastPageCrash: { reason: string; exitCode: number; at: string } | null = null;
export function notePageCrash(reason: string, exitCode: number, at = new Date()): void { lastPageCrash = { reason, exitCode, at: at.toISOString() }; }
export const pageCrash = () => lastPageCrash;

/** Reasons the page's process ends that are not a crash: the window closing, or Hiltwright quitting. */
const NOT_A_CRASH = new Set(['clean-exit']);

/**
 * Whether to reload the window after the page's process ended, and remember the reload. A page that keeps crashing
 * is not reloaded for ever: at most `max` times in `windowMs`, after which the window is left as it is (and the log
 * says why).
 */
export function reloadPolicy(max = 3, windowMs = 60_000, now: () => number = Date.now) {
  const times: number[] = [];
  return (reason: string): 'reload' | 'leave' | 'not-a-crash' => {
    if (NOT_A_CRASH.has(reason)) return 'not-a-crash';
    const t = now();
    while (times.length && t - times[0] > windowMs) times.shift();
    if (times.length >= max) return 'leave';
    times.push(t);
    return 'reload';
  };
}
