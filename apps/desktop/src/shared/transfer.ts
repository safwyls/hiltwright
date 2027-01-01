// dfu-util's progress, as Build & Flash shows it. It draws one line over and over while it reads the saber ("Upload") or
// writes to it ("Download"), going back to the start of that line each time.

import type { JobEvent } from './api';

/** "Download	[=====                    ]  20%        47104 bytes", and nothing less: one cut short does not say "bytes" yet. */
const PROGRESS = /^\s*([A-Za-z]+)\s+\[[=\s]*\]\s*(\d{1,3})%\s+\d+ bytes$/;

/** What a whole progress line says: what dfu-util is doing, in its own word, and how far it is. Null for any other line. */
export function readTransfer(line: string): { doing: string; pct: number } | null {
  const m = PROGRESS.exec(line);
  return m ? { doing: m[1], pct: Math.min(100, Number(m[2])) } : null;
}

/** How many lines the log keeps. */
const LOG_LINES = 300;
/** The log with a line added. Progress takes the place of the progress before it, as it does in a terminal. */
export function addToLog(log: readonly JobEvent[], e: JobEvent): JobEvent[] {
  const now = e.job === 'flash' ? readTransfer(e.line) : null, last = log.at(-1);
  const same = !!now && last?.job === 'flash' && readTransfer(last.line)?.doing === now.doing;
  return [...(same ? log.slice(0, -1) : log), e].slice(-LOG_LINES);
}
