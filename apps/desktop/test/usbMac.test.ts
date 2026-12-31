// macOS: the USB state read from the system's device registry (flash.ts usbStateFromIoreg). The sample is the shape
// `ioreg -r -c IOUSBHostDevice -l` prints: one block per device, properties as "key" = value, ids in decimal.

import { describe, expect, it } from 'vitest';
import { NATIVE_DRIVER, backAfter, describeBootloader, driverUsable, newBootloaders, usbStateFromIoreg } from '../src/main/flash';
import { parseMacMounts } from '../src/main/sd';

describe('SD cards on macOS', () => {
  const MOUNT = [
    '/dev/disk3s1s1 on / (apfs, sealed, local, read-only, journaled)',
    'devfs on /dev (devfs, local, nobrowse)',
    '/dev/disk3s5 on /System/Volumes/Data (apfs, local, journaled, nobrowse, protect, root data)',
    'map auto_home on /System/Volumes/Data/home (autofs, automounted, nobrowse)',
    '/dev/disk5s1 on /Volumes/SABER (msdos, local, nodev, nosuid, noowners)',
    '/dev/disk6s1 on /Volumes/My Card (exfat, local, nodev, nosuid, noowners)',
    '/dev/disk7s2 on /Volumes/Backup (apfs, local, nodev, nosuid, journaled, noowners)',
    '/dev/disk8s1 on /Volumes/Installer (hfs, local, nodev, nosuid, read-only, noowners, quarantine, mounted by me)',
  ].join('\n');

  it('offers only volumes in a card format, never the Mac\'s own disks', () => {
    expect(parseMacMounts(MOUNT).map((c) => [c.root, c.label, c.fileSystem])).toEqual([
      ['/Volumes/SABER', 'SABER', 'FAT32'],
      ['/Volumes/My Card', 'My Card', 'exFAT'],
    ]);
  });

  it('offers nothing when there is no card', () => {
    expect(parseMacMounts('/dev/disk3s1s1 on / (apfs, sealed, local, read-only, journaled)\n')).toEqual([]);
    expect(parseMacMounts('')).toEqual([]);
  });
});

const device = (name: string, vid: number, pid: number, serial: string | null, depth = '') => [
  `${depth}+-o ${name}@01100000  <class IOUSBHostDevice, id 0x100000a01, registered, matched, active, busy 0 (5 ms), retain 20>`,
  `${depth}  | {`,
  `${depth}  |   "sessionID" = 1234567890`,
  `${depth}  |   "idProduct" = ${pid}`,
  `${depth}  |   "USB Product Name" = "${name}"`,
  ...(serial ? [`${depth}  |   "USB Serial Number" = "${serial}"`, `${depth}  |   "kUSBSerialNumberString" = "${serial}"`] : []),
  `${depth}  |   "idVendor" = ${vid}`,
  `${depth}  | }`,
  `${depth}  | `,
].join('\n');

/** One of a device's interfaces, printed below it: a node of its own that repeats the device's ids and serial. */
const usbInterface = (n: number, vid: number, pid: number, serial: string | null, depth = '') => [
  `${depth}  +-o IOUSBHostInterface@${n}  <class IOUSBHostInterface, id 0x100000b0${n}, registered, matched, active, busy 0 (3 ms), retain 7>`,
  `${depth}  | {`,
  `${depth}  |   "bInterfaceNumber" = ${n}`,
  `${depth}  |   "idProduct" = ${pid}`,
  ...(serial ? [`${depth}  |   "USB Serial Number" = "${serial}"`] : []),
  `${depth}  |   "idVendor" = ${vid}`,
  `${depth}  | }`,
  `${depth}  | `,
].join('\n');

/** A whole board as macOS lists it: the device, then each of its interfaces (the bootloader has one, ProffieOS several). */
const board = (name: string, vid: number, pid: number, serial: string | null, interfaces: number, depth = '') => [
  device(name, vid, pid, serial, depth),
  ...Array.from({ length: interfaces }, (_, n) => usbInterface(n, vid, pid, serial, depth)),
].join('\n');

const HUB = device('USB3.0 Hub', 0x05e3, 0x0612, null);
const RUNNING = board('Proffieboard', 0x1209, 0x6668, '357A38753532', 3);
const BOOT = board('STM32  BOOTLOADER', 0x0483, 0xdf11, '357A38753532', 1, '  ');

describe('USB state on macOS', () => {
  it('sees nothing in an empty listing or one with only other devices', () => {
    expect(usbStateFromIoreg('')).toMatchObject({ runtimePresent: false, bootloaderPresent: false, bootloaders: [], runtimeSerials: [] });
    expect(usbStateFromIoreg(HUB)).toMatchObject({ runtimePresent: false, bootloaderPresent: false });
  });

  it('finds a running board and its serial', () => {
    const s = usbStateFromIoreg(`${HUB}\n${RUNNING}`);
    expect(s).toMatchObject({ runtimePresent: true, bootloaderPresent: false, runtimeSerials: ['357A38753532'], runtimeNoSerial: 0 });
  });

  it('finds a board in its bootloader, under a hub, ready with no driver step', () => {
    const s = usbStateFromIoreg(`${HUB}\n${BOOT}`);
    expect(s.bootloaders).toEqual([{ serial: '357A38753532', driver: NATIVE_DRIVER, problem: null }]);
    expect(s).toMatchObject({ runtimePresent: false, bootloaderPresent: true, bootloaderDriver: NATIVE_DRIVER });
    expect(describeBootloader(s)).toEqual({ ok: true, text: 'Bootloader ready.' });
    expect(driverUsable(s.bootloaderDriver)).toBe(true);
  });

  it('counts a running board that gave no serial, as Windows does', () => {
    const s = usbStateFromIoreg(board('Proffieboard', 0x1209, 0x6668, null, 3));
    expect(s).toMatchObject({ runtimePresent: true, runtimeSerials: [], runtimeNoSerial: 1 });
  });

  // Every install on a Mac stopped with "More than one board is in bootloader mode" (issue #52): the bootloader's one
  // interface was counted as a second board with the same serial.
  it('counts a board once, not once more for each of its interfaces', () => {
    expect(usbStateFromIoreg(BOOT).bootloaders.map((b) => b.serial)).toEqual(['357A38753532']);
    expect(newBootloaders(usbStateFromIoreg(BOOT), [])).toHaveLength(1);
    expect(usbStateFromIoreg(RUNNING).runtimeSerials).toEqual(['357A38753532']);
  });

  it('still sees two boards when two are in their bootloaders', () => {
    const other = board('STM32  BOOTLOADER', 0x0483, 0xdf11, '209133815232', 1);
    expect(usbStateFromIoreg(`${BOOT}\n${other}`).bootloaders.map((b) => b.serial)).toEqual(['357A38753532', '209133815232']);
  });

  it('follows one saber through a reboot into the bootloader and back', () => {
    const before = usbStateFromIoreg(RUNNING);
    const inBoot = usbStateFromIoreg(BOOT);
    expect(newBootloaders(inBoot, before.bootloaders.map((b) => b.serial)).map((b) => b.serial)).toEqual(['357A38753532']);
    expect(backAfter(inBoot, '357A38753532', 0)).toBe(false);
    expect(backAfter(usbStateFromIoreg(RUNNING), '357A38753532', 0)).toBe(true);
  });

  it('still asks Windows for WinUSB, and takes nothing else as a driver', () => {
    expect(driverUsable('WinUSB')).toBe(true);
    expect(driverUsable(null)).toBe(false);
    expect(driverUsable('usbccgp')).toBe(false);
  });
});
