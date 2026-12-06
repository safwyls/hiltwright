// @vitest-environment jsdom
// The saber session (useBoard), connecting and disconnecting: the real hook, Web Serial transport and protocol client,
// talking to a simulated ProffieOS saber (board.sim.ts). Covers the saber list on mount, connect() and its failures,
// what a reading leaves in `info` and the saber library, and disconnect().

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';
import { openFailureText } from '../../src/shared/openFailure';
import { useBoard } from '../../src/renderer/src/board';
import { connected, installMain, mount, removeSerial, run, start, settle, startingPresets, tick, until } from './board.sim';

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const NOT_ANSWERING = 'The saber is not answering. Unplug it and plug it back in.';

/** The words of openFailureText before the browser's own detail in brackets. */
const openWords = (holders: string[]) => openFailureText('detail', holders).replace(/ \(detail\.\)$/, '');

describe('on mount', () => {
  it('reads the saber list, and says when it has', async () => {
    const w = await mount({
      configure: (_s, m) => {
        m.library.push({ id: 'known-1', name: 'Hote', identity: { usbSerial: 'OTHER', configName: 'config/a.h', version: 'v7.8', prop: null, buttons: 2, installed: null, pixelBlades: [], bladeConfig: null }, firstSeen: 'x', lastSeen: 'x', presets: [], fonts: [], tracks: [] });
      },
    });
    expect(w.main.callsTo('library.list').length).toBeGreaterThanOrEqual(1);
    expect(w.hook.current.libraryLoaded).toBe(true);
    expect(w.hook.current.library.map((s) => s.id)).toEqual(['known-1']);
    expect(w.hook.current.status).toBe('idle');
  });
});

describe('connect()', () => {
  it('without Web Serial in the window, fails and says so', async () => {
    const main = installMain();
    removeSerial();
    const { result } = renderHook(() => useBoard());
    await until(() => result.current.libraryLoaded, 'the saber list');
    await run(() => result.current.connect(true));
    expect(result.current.status).toBe('error');
    expect(result.current.error).toBe('Web Serial is not available in this window.');
    expect(main.callsTo('library.upsert')).toEqual([]);
  });

  it('with board access turned off, fails with a message about board access and opens nothing', async () => {
    const w = await mount({ configure: (_s, m) => { m.boardAccess = false; } });
    await run(() => w.hook.current.connect(true));
    expect(w.hook.current.status).toBe('error');
    expect(w.hook.current.error).toMatch(/board access/i);
    expect(w.saber.opens).toBe(0);
    expect(w.saber.sent).toEqual([]);
  });

  it('with no port granted and the port chooser cancelled, says no port and opens nothing', async () => {
    const w = await mount({ granted: false });
    await run(() => w.hook.current.connect(true));
    expect(w.hook.current.status).toBe('no-port');
    expect(w.saber.opens).toBe(0);
    expect(w.saber.sent).toEqual([]);
  });

  it('a port that will not open gives an error saying another program probably has it', async () => {
    const w = await mount({ configure: (s) => { s.failOpen = 'Failed to open serial port.'; } });
    await run(() => w.hook.current.connect(true));
    await until(() => w.hook.current.status === 'error', 'the error');
    expect(w.hook.current.error).toContain(openWords([]));
    expect(w.saber.sent).toEqual([]);
  });

  it('a port that will not open, held by a program main can name, names that program', async () => {
    const w = await mount({ configure: (s, m) => { s.failOpen = 'Failed to open serial port.'; m.holders = ['Arduino IDE']; } });
    await run(() => w.hook.current.connect(true));
    await until(() => w.hook.current.status === 'error', 'the error');
    expect(w.hook.current.error).toContain(openWords(['Arduino IDE']));
    expect(w.hook.current.error).toContain('in use by Arduino IDE');
  });

  it('reads the saber: connecting, then reading, then connected, with what it reported in info', async () => {
    const w = await connected();
    const s = w.statuses;
    expect(s.indexOf('connecting')).toBeGreaterThanOrEqual(0);
    expect(s.indexOf('reading')).toBeGreaterThan(s.indexOf('connecting'));
    expect(s.indexOf('connected')).toBeGreaterThan(s.indexOf('reading'));
    const info = w.hook.current.info!;
    expect(info.version).toMatchObject({ version: 'v7.8', config: 'config/hote2.h', installed: 'Sep 11 2024 17:34:59', major: 7 });
    expect(info.volume).toBe(1400);
    expect(info.battery).toBe(3.5);
    expect(info.currentPreset).toBe(0);
    expect(info.presets).toEqual(startingPresets());
    expect(info.fonts).toEqual(['Mara Jade Skywalker', 'Valkyrie', 'GeneralPrincess', 'TeensySF']);
    expect(info.tracks).toEqual(w.saber.tracks);
    expect(info.pixelBlades).toEqual([140, 2]);
    expect(info.bladeConfig).toBe(0);
    expect(info.sdMissing).toBe(false);
    expect(w.hook.current.error).toBeNull();
    expect(w.saber.opens).toBe(1);
  });

  it('remembers the saber: upserts its identity, presets, fonts and tracks, and holds the record it gets back', async () => {
    const w = await connected();
    const ups = w.main.callsTo('library.upsert');
    expect(ups).toHaveLength(1);
    const input = ups[0][0] as { identity: Record<string, unknown>; presets: unknown; fonts: unknown; tracks: unknown; cardMissing?: boolean };
    expect(input.identity).toMatchObject({ usbSerial: 'SERIAL1', configName: 'config/hote2.h', version: 'v7.8', installed: 'Sep 11 2024 17:34:59', pixelBlades: [140, 2], bladeConfig: 0 });
    expect(input.presets).toEqual(startingPresets());
    expect(input.fonts).toEqual(['Mara Jade Skywalker', 'Valkyrie', 'GeneralPrincess', 'TeensySF']);
    expect(input.tracks).toEqual(w.saber.tracks);
    expect(input.cardMissing ?? false).toBe(false);
    expect(w.hook.current.saber?.id).toBe(w.main.library[0].id);
    expect(w.hook.current.saber?.identity.usbSerial).toBe('SERIAL1');
  });

  it("saves a snapshot labelled 'Connected' with the presets read", async () => {
    const w = await connected();
    const id = w.hook.current.saber!.id;
    expect(w.main.callsTo('snapshots.save')).toEqual([[id, 'Connected', startingPresets()]]);
  });

  it('reads an OS 8 saber that tags its answers the same way', async () => {
    const w = await connected({ configure: (s) => { s.os = 8; s.config = 'config/hiltwright_hote2.h'; } });
    const info = w.hook.current.info!;
    expect(info.version?.major).toBe(8);
    expect(info.version?.config).toBe('config/hiltwright_hote2.h');
    expect(info.volume).toBe(1400);
    expect(info.battery).toBe(3.5);
    expect(info.presets).toEqual(startingPresets());
    expect(info.fonts).toEqual(w.saber.fonts);
  });

  it('a saber that cannot read its SD card: sdMissing, the upsert says the card is missing, and no Connected snapshot', async () => {
    const w = await connected({ configure: (s) => { s.noCard = true; } });
    expect(w.hook.current.info?.sdMissing).toBe(true);
    const input = w.main.callsTo('library.upsert')[0][0] as { cardMissing?: boolean };
    expect(input.cardMissing).toBe(true);
    expect(w.main.callsTo('snapshots.save').filter((c) => c[1] === 'Connected')).toEqual([]);
  });

  it('a saber whose card is shared with the computer gives card.shared', async () => {
    const w = await connected({ configure: (s) => { s.sdShared = true; } });
    expect(w.hook.current.card.shared).toBe(true);
  });

  it('a saber whose card is not shared gives card.shared false', async () => {
    const w = await connected();
    expect(w.hook.current.card.shared).toBe(false);
  });

  it('a saber that answers nothing is let go, with an error saying to unplug it', async () => {
    const w = await mount({ configure: (s) => { s.silent = true; } });
    await run(() => w.hook.current.connect(true), 180_000);
    await until(() => w.hook.current.status === 'error', 'the error', 180_000);
    expect(w.hook.current.error).toBe(NOT_ANSWERING);
    expect(w.saber.isOpen).toBe(false);
    expect(w.main.callsTo('library.upsert')).toEqual([]);
  });

  it('two connect() calls at once open the port once', async () => {
    const w = await mount();
    const a = await start(() => w.hook.current.connect(true));
    const b = await start(() => w.hook.current.connect(true));
    await settle(a.promise);
    await settle(b.promise);
    await until(() => w.hook.current.status === 'connected', 'the connection');
    expect(w.saber.opens).toBe(1);
    expect(w.main.callsTo('library.upsert')).toHaveLength(1);
  });

  it('after expectAfterInstall, the next reading tells the library which saber and config to expect', async () => {
    const w = await mount();
    w.hook.current.expectAfterInstall('saber-9', 'config/hote2.h');
    await run(() => w.hook.current.connect(true));
    await until(() => w.hook.current.status === 'connected', 'the connection');
    const input = w.main.callsTo('library.upsert')[0][0] as { expect?: unknown };
    expect(input.expect).toEqual({ id: 'saber-9', configName: 'config/hote2.h' });
  });

  it('without expectAfterInstall, the reading expects nothing in particular', async () => {
    const w = await connected();
    const input = w.main.callsTo('library.upsert')[0][0] as { expect?: unknown };
    expect(input.expect ?? null).toBeNull();
  });
});

describe('disconnect()', () => {
  it('goes back to idle, with no error and no info, and lets the port go', async () => {
    const w = await connected();
    await run(() => w.hook.current.disconnect());
    expect(w.hook.current.status).toBe('idle');
    expect(w.hook.current.error).toBeNull();
    expect(w.hook.current.info).toBeNull();
    expect(w.saber.isOpen).toBe(false);
  });

  it('with a reason, shows it as an error', async () => {
    const w = await connected();
    await run(() => w.hook.current.disconnect('The saber restarted.'));
    expect(w.hook.current.status).toBe('error');
    expect(w.hook.current.error).toBe('The saber restarted.');
  });

  it('while the card is shared with a known drive, asks main to eject it and remembers the card was lost', async () => {
    const w = await connected();
    await run(async () => { w.hook.current.cardShared('E:\\'); });
    await tick(100);
    expect(w.hook.current.card).toMatchObject({ shared: true, root: 'E:\\' });
    await run(() => w.hook.current.disconnect());
    await tick(100);
    expect(w.main.callsTo('sd.eject')).toEqual([['E:\\']]);
    expect(w.hook.current.cardLostWhileShared).toBe(true);
    expect(w.hook.current.card.shared).toBe(false);
  });

  it('with the card not shared, ejects nothing', async () => {
    const w = await connected();
    await run(() => w.hook.current.disconnect());
    expect(w.main.callsTo('sd.eject')).toEqual([]);
    expect(w.hook.current.cardLostWhileShared).toBe(false);
  });

  it('the cable pulled (the read stream ends) gives idle, not an error', async () => {
    const w = await connected();
    await run(async () => { w.saber.unplug(); });
    await until(() => w.hook.current.status !== 'connected', 'the session to notice', 10_000);
    await tick(500);
    expect(w.hook.current.status).toBe('idle');
    expect(w.hook.current.error).toBeNull();
  });

  it('the device lost (the read stream fails) gives idle, not an error', async () => {
    const w = await connected();
    await run(async () => { w.saber.breakLink(); });
    await until(() => w.hook.current.status !== 'connected', 'the session to notice', 10_000);
    await tick(500);
    expect(w.hook.current.status).toBe('idle');
    expect(w.hook.current.error).toBeNull();
  });
});
