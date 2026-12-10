// The DFU suffix: 16 bytes at the end of a .dfu file that name the USB device it is for and carry a CRC of the whole
// file (USB DFU 1.1, appendix B). The board support adds it with its own dfu-suffix program as the last step of a
// build, but on macOS that program is Intel-only and needs Rosetta on Apple silicon, so there Hiltwright skips that
// step (build.ts) and adds the suffix here instead, byte for byte as dfu-suffix 0.9 writes it. dfu-util checks it
// before it writes anything to the board. Electron-free.

import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { crc32 } from 'node:zlib';

export const DFU_SUFFIX_LENGTH = 16;

/** The ids the suffix names. The Proffieboard V2 and V3 both use these (boards.txt: build.vid, build.pid, build.did). */
export interface DfuIds { vendor: number; product: number; device: number }
export const PROFFIE_DFU_IDS: DfuIds = { vendor: 0x1209, product: 0x6668, device: 0xffff };

/** bcdDFU as dfu-suffix writes it when no other is asked for: DFU 1.0. */
const BCD_DFU = 0x0100;

/** The suffix's CRC: CRC-32 over every byte before the CRC field, without the final inversion. */
export function dfuCrc(bytes: Uint8Array): number {
  return ~crc32(bytes) >>> 0;
}

/** The 16 bytes to put after `image`. */
export function dfuSuffix(image: Uint8Array, ids: DfuIds = PROFFIE_DFU_IDS): Buffer {
  const s = Buffer.alloc(DFU_SUFFIX_LENGTH);
  s.writeUInt16LE(ids.device, 0);
  s.writeUInt16LE(ids.product, 2);
  s.writeUInt16LE(ids.vendor, 4);
  s.writeUInt16LE(BCD_DFU, 6);
  s.write('UFD', 8, 'latin1');
  s[11] = DFU_SUFFIX_LENGTH;
  s.writeUInt32LE(dfuCrc(Buffer.concat([image, s.subarray(0, 12)])), 12);
  return s;
}

/** True when `file` already ends in a DFU suffix whose CRC matches the file. */
export function hasDfuSuffix(file: Uint8Array): boolean {
  if (file.length < DFU_SUFFIX_LENGTH) return false;
  const b = Buffer.from(file.buffer, file.byteOffset, file.byteLength);
  const s = b.subarray(b.length - DFU_SUFFIX_LENGTH);
  if (s.toString('latin1', 8, 11) !== 'UFD' || s[11] !== DFU_SUFFIX_LENGTH) return false;
  return s.readUInt32LE(12) === dfuCrc(b.subarray(0, b.length - 4));
}

/**
 * Add the suffix to the .dfu file at `path`, unless it already has a valid one. The file is written beside itself and
 * renamed into place, so it is never left half written.
 */
export async function addDfuSuffix(path: string, ids: DfuIds = PROFFIE_DFU_IDS): Promise<'added' | 'present'> {
  const image = await readFile(path);
  if (hasDfuSuffix(image)) return 'present';
  const tmp = `${path}.suffix`;
  try {
    await writeFile(tmp, Buffer.concat([image, dfuSuffix(image, ids)]));
    await rename(tmp, path);
  } catch (err) {
    await rm(tmp, { force: true }).catch(() => undefined);
    throw err;
  }
  return 'added';
}
