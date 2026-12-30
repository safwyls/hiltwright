// arduino-cli's progress lines: how much has arrived, and which of the lines are worth keeping in the log.

/** How much a progress line of arduino-cli's says has arrived ("2.19 MiB"), or null for any other line. The words around it are in the computer's language. */
export function downloadedSoFar(line: string): string | null {
  return /(?:^|\s)(\d[\d.,]* (?:[KMGT]i?)?B) \/ (?:\d|\?)/.exec(line)?.[1] ?? null;
}

/** Which lines of a setup belong in the log: all but the progress, which is there once every `everyMs`. A slow download prints thousands. */
export function linesToLog(everyMs = 5000, now: () => number = Date.now): (line: string) => boolean {
  let last = -Infinity;
  return (line) => {
    if (downloadedSoFar(line) === null) return true;
    if (now() - last < everyMs) return false;
    last = now();
    return true;
  };
}
