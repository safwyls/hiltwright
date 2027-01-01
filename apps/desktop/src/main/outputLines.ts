// A program's output arrives in pieces that can be cut anywhere, in the middle of a word too. This puts them back together
// and passes on whole lines.

import { readTransfer } from '../shared/transfer';

/**
 * Passes the text it is given on to `onLine` a whole line at a time, without the empty ones. A carriage return ends a line
 * as well: progress is drawn over itself with one. `end` passes on what is left once the program has finished.
 */
export function outputLines(onLine: (line: string) => void): { read(text: string): void; end(): void } {
  let rest = '';
  const say = (line: string) => { if (line.trim()) onLine(line); };
  const end = () => { const line = rest; rest = ''; say(line); };
  return {
    read(text) {
      const lines = (rest + text).split(/[\r\n]+/);
      rest = lines.pop() ?? '';
      lines.forEach(say);
      // dfu-util ends a progress line only when it starts the next, which would leave what is shown one step behind.
      if (readTransfer(rest)) end();
    },
    end,
  };
}
