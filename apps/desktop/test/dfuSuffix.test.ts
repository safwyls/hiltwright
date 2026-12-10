import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { addDfuSuffix, dfuSuffix, hasDfuSuffix } from '../src/main/dfuSuffix';

/** 1000 bytes, byte i = (i * 7 + 3) & 0xff. */
function payload(): Buffer {
  const b = Buffer.alloc(1000);
  for (let i = 0; i < b.length; i++) b[i] = (i * 7 + 3) & 0xff;
  return b;
}

// What the board support's own dfu-suffix 0.9 wrote for that payload, with the arguments its build step passes
// (`-v 0x1209 -p 0x6668 -d 0xffff -a`), run 2026-12-09 from the pinned core 4.6.
const REFERENCE = 'ffff6866091200015546441042cd4f71';

describe('DFU suffix', () => {
  it('matches the board support\'s dfu-suffix byte for byte', () => {
    expect(dfuSuffix(payload()).toString('hex')).toBe(REFERENCE);
  });

  it('recognises a file that has one, and a file that does not', () => {
    const image = payload();
    expect(hasDfuSuffix(image)).toBe(false);
    expect(hasDfuSuffix(Buffer.concat([image, Buffer.from(REFERENCE, 'hex')]))).toBe(true);
    // One changed byte in the image breaks the CRC.
    const changed = Buffer.concat([image, Buffer.from(REFERENCE, 'hex')]);
    changed[10] ^= 1;
    expect(hasDfuSuffix(changed)).toBe(false);
    expect(hasDfuSuffix(Buffer.alloc(4))).toBe(false);
  });

  describe('on a file', () => {
    let dir: string | null = null;
    afterEach(async () => { if (dir) await rm(dir, { recursive: true, force: true }); dir = null; });

    it('adds the suffix once, and leaves a file that has one as it is', async () => {
      dir = await mkdtemp(join(tmpdir(), 'hw-dfu-'));
      const file = join(dir, 'ProffieOS.ino.dfu');
      await writeFile(file, payload());
      expect(await addDfuSuffix(file)).toBe('added');
      const once = await readFile(file);
      expect(once.length).toBe(1016);
      expect(once.subarray(1000).toString('hex')).toBe(REFERENCE);
      expect(await addDfuSuffix(file)).toBe('present');
      expect((await readFile(file)).equals(once)).toBe(true);
    });
  });
});
