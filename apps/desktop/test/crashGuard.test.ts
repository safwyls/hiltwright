import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { listCrashReports, reloadPolicy } from '../src/main/crashGuard';

describe('crash guard', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'hw-crash-')); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('lists the minidumps in the crash folder and its subfolders, newest first, and nothing else', () => {
    mkdirSync(join(dir, 'reports')); mkdirSync(join(dir, 'pending'));
    writeFileSync(join(dir, 'reports', 'a.dmp'), 'x'.repeat(2048));
    writeFileSync(join(dir, 'pending', 'b.dmp'), 'y');
    writeFileSync(join(dir, 'settings.dat'), 'z');
    utimesSync(join(dir, 'reports', 'a.dmp'), new Date(2026, 10, 1), new Date(2026, 10, 1));
    utimesSync(join(dir, 'pending', 'b.dmp'), new Date(2026, 10, 2), new Date(2026, 10, 2));
    expect(listCrashReports(dir).map((r) => [r.name, r.bytes])).toEqual([['b.dmp', 1], ['a.dmp', 2048]]);
  });

  it('a missing crash folder is no crash reports, not an error', () => {
    expect(listCrashReports(join(dir, 'nope'))).toEqual([]);
  });

  it('reloads after a crash, three times a minute at most, and never for a clean exit', () => {
    let t = 0;
    const policy = reloadPolicy(3, 60_000, () => t);
    expect(policy('clean-exit')).toBe('not-a-crash');
    expect(policy('crashed')).toBe('reload');
    t = 1000; expect(policy('oom')).toBe('reload');
    t = 2000; expect(policy('crashed')).toBe('reload');
    t = 3000; expect(policy('crashed')).toBe('leave');
    t = 62_500; expect(policy('crashed')).toBe('reload'); // the first two have aged out
  });
});
