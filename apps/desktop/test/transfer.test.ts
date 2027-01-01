import { describe, expect, it } from 'vitest';
import { outputLines } from '../src/main/outputLines';
import { run } from '../src/main/toolchain';
import type { JobEvent } from '../src/shared/api';
import { addToLog, readTransfer } from '../src/shared/transfer';

const bar = (doing: string, pct: number, bytes: number) => `${doing}\t[${'='.repeat(Math.floor(pct / 4)).padEnd(25)}] ${String(pct).padStart(3)}% ${String(bytes).padStart(12)} bytes`;
/** dfu-util 0.9 writing firmware, as a V2.2 had it on 2027-01-01, with most of its progress left out. */
const WRITE = ['Determining device status: state = dfuIDLE, status = 0\r\n', 'DfuSe interface name: "Internal Flash  "\r\n', 'Downloading to address = 0x08000000, size = 233192\r\n',
  ...[[0, 0], [28, 67584], [30, 71680], [48, 112640], [99, 231424], [100, 233192]].map(([p, b]) => `\r${bar('Download', p, b)}`), '\r\nDownload done.\r\nFile downloaded successfully\r\n'].join('');
const WRITTEN = ['Determining device status: state = dfuIDLE, status = 0', 'DfuSe interface name: "Internal Flash  "', 'Downloading to address = 0x08000000, size = 233192',
  bar('Download', 0, 0), bar('Download', 28, 67584), bar('Download', 30, 71680), bar('Download', 48, 112640), bar('Download', 99, 231424), bar('Download', 100, 233192), 'Download done.', 'File downloaded successfully'];
const linesOf = (pieces: string[]) => { const got: string[] = [], o = outputLines((l) => got.push(l)); pieces.forEach((p) => o.read(p)); o.end(); return got; };

describe('dfu-util transfer progress', () => {
  it('is read from a whole line, and from nothing less', () => {
    expect(readTransfer(bar('Download', 68, 151552))).toEqual({ doing: 'Download', pct: 68 });
    expect(readTransfer(`\r${bar('Upload', 100, 262144)}`)).toEqual({ doing: 'Upload', pct: 100 });
    const whole = bar('Download', 71, 159744);
    for (let i = 0; i < whole.length; i++) expect(readTransfer(whole.slice(0, i)), whole.slice(0, i)).toBeNull();
  });

  it('is not seen in any other line', () => {
    for (const line of ['Download done.', 'File downloaded successfully', 'Transitioning to dfuMANIFEST state', 'Erase   \t[====] 100% done', 'Opening DFU capable USB device...']) expect(readTransfer(line), line).toBeNull();
  });
});

describe('a program’s output', () => {
  it('comes out as the same whole lines wherever the pipe cut it', () => {
    expect(linesOf([WRITE])).toEqual(WRITTEN);
    for (let i = 1; i < WRITE.length; i++) expect(linesOf([WRITE.slice(0, i), WRITE.slice(i)]), `cut at ${i}`).toEqual(WRITTEN);
    expect(linesOf([...WRITE])).toEqual(WRITTEN);
  });

  it('shows a whole progress line at once, and waits for the rest of any other', () => {
    const got: string[] = [], o = outputLines((l) => got.push(l));
    o.read('\rDownl'); o.read('oad\t[=======                  ]  30% ');
    expect(got).toEqual([]);
    o.read('       71680 bytes');
    expect(got).toEqual([bar('Download', 30, 71680)]);
    o.read('\r\nRun-t');
    expect(got).toHaveLength(1);
    o.read('ime device DFU version 011a');
    o.end();
    expect(got.slice(1)).toEqual(['Run-time device DFU version 011a']);
  });

  it('keeps what a program writes to its two outputs apart, and has the last line before the program is done', async () => {
    const got: string[] = [];
    const script = `const w = (s, t) => new Promise((r) => s.write(t, () => setTimeout(r, 60)));
      (async () => { await w(process.stdout, 'Downl'); await w(process.stderr, 'a warn'); await w(process.stdout, 'oad done.\\r\\nno line'); await w(process.stderr, 'ing\\n'); await w(process.stdout, ' end'); })()`;
    const r = await run(process.execPath, ['-e', script], { onLine: (l) => got.push(l) });
    expect(got).toEqual(['Download done.', 'a warning', 'no line end']);
    expect([r.code, r.stdout, r.stderr]).toEqual([0, 'Download done.\r\nno line end', 'a warning\n']);
  });
});

describe('the log of Build & Flash', () => {
  const ev = (line: string, job: JobEvent['job'] = 'flash', at = 0): JobEvent => ({ job, line, at });
  const logOf = (lines: string[]) => lines.reduce<JobEvent[]>((log, l, i) => addToLog(log, ev(l, 'flash', i)), []);

  it('has one line of progress, which ends at 100%', () => {
    expect(logOf(WRITTEN).map((e) => e.line)).toEqual([...WRITTEN.slice(0, 3), bar('Download', 100, 233192), ...WRITTEN.slice(-2)]);
    const midway = logOf(WRITTEN.slice(0, 6));
    expect(midway.at(-1)).toEqual(ev(bar('Download', 30, 71680), 'flash', 5));
  });

  it('keeps the progress of the backup when the write starts', () => {
    expect(logOf([bar('Upload', 99, 260096), bar('Upload', 100, 262144), 'Upload done.', bar('Download', 0, 0), bar('Download', 1, 4096)]).map((e) => e.line))
      .toEqual([bar('Upload', 100, 262144), 'Upload done.', bar('Download', 1, 4096)]);
    expect(logOf([bar('Erase', 100, 4096), bar('Download', 0, 0)])).toHaveLength(2);
  });

  it('holds the newest 300 lines, and leaves the other jobs’ lines as they come', () => {
    const many = logOf(Array.from({ length: 320 }, (_, i) => `line ${i}`));
    expect([many.length, many[0].line]).toEqual([300, 'line 20']);
    expect(addToLog([ev(bar('Download', 1, 4096), 'build')], ev(bar('Download', 2, 6144), 'build'))).toHaveLength(2);
  });
});
