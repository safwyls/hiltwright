// @vitest-environment jsdom
// Build & Flash: the config the setup makes, the compiler step, building firmware, what stands before the flash, the
// install itself stage by stage (reboot, backup, write, check) over stubbed flash calls and a stubbed board, the
// driver and "which board?" questions, putting a backup back, the log, the card step, and the page during the tour.
// The card check and card trip are mocked as plain objects: they have their own tests (cardCheck, cardTrip).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { voicePackVerdict, wiringConfirmed, type SaberConfigModel } from '@hiltwright/core';
import type { SaberRecord } from '../../src/shared/api';
import type { Board } from '../../src/renderer/src/board';
import type { Workspace } from '../../src/renderer/src/workspace';
import { STOPPED_HINT } from '../../src/renderer/src/installFlow';
import { tourBoard } from '../../src/renderer/src/tourBoard';
import { EXAMPLE_INFO, EXAMPLE_SABER } from '../../src/renderer/src/tourSaber';
import { TOUR_REFUSAL } from '../../src/main/tourGuard';
import { missingFontWarning } from '../../src/renderer/src/fontNeeds';
import { NO_VOICE, card, deferred, remoteError, saberRecord } from './cardTestFakes';
import { advance, backup, buildBoard, buildResult, cardCheckValue, cardTripValue, connected, fakeBuildApi, noToolchain, saberModel, toolchain, usbState, workspace } from './jBuildFakes';

const cardState = vi.hoisted(() => ({ check: null as unknown, trip: null as unknown }));
vi.mock('../../src/renderer/src/useCardCheck', () => ({ useCardCheck: () => cardState.check }));
vi.mock('../../src/renderer/src/cardTrip', () => ({ useCardTrip: () => cardState.trip, presetsClearedOnTrip: () => false }));

import { Build } from '../../src/renderer/src/Build';

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  cardState.check = cardCheckValue();
  cardState.trip = cardTripValue();
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

// ---------------------------------------------------------------- helpers

type Conn = ReturnType<typeof connected>;
interface PageOpts {
  api?: Parameters<typeof fakeBuildApi>[0];
  c?: Conn;
  board?: Board;
  saber?: SaberRecord | null;
  model?: SaberConfigModel | null;
  ws?: Partial<Workspace>;
}

/** The page for a connected saber (fresh id) and a confirmed model, unless said otherwise. */
function page(o: PageOpts = {}) {
  const f = fakeBuildApi(o.api);
  const c = o.c ?? connected();
  const saber = o.saber === undefined ? c.saber : o.saber;
  const m = o.model === undefined ? saberModel() : o.model;
  let ws = workspace(saber, m, { info: c.info, live: c.plain.status === 'connected' && c.plain.saber?.id === saber?.id, ...o.ws });
  const go = vi.fn();
  const board = o.board ?? c.board;
  const r = render(<Build ws={ws} board={board} go={go} />);
  const again = (next: Partial<Workspace> = {}, b: Board = board) => { ws = { ...ws, ...next } as typeof ws; r.rerender(<Build ws={ws} board={b} go={go} />); };
  return { ...r, f, api: f.api, push: f.push, c, saber: saber!, ws: () => ws, saveModel: ws.saveModel, go, m, again };
}

const btn = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const qbtn = (name: string | RegExp) => screen.queryByRole('button', { name }) as HTMLButtonElement | null;
/** The page's words, with typographic apostrophes read as plain ones (the spec writes them plain). */
const text = () => (document.body.textContent ?? '').replace(/’/g, "'");
/** A status chip, which may carry the seconds after its words. */
const chip = (words: string) => screen.getAllByText(new RegExp(`^${words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`)).length > 0;
const press = async (el: Element, ms = 100) => { await act(async () => { fireEvent.click(el); }); await advance(ms); };
const flashBtn = (name = 'Nihilus') => btn(new RegExp(`^Flash ${name}`));
const bar = () => Number(screen.getByRole('progressbar', { name: 'Install progress' }).getAttribute('aria-valuenow'));
const tab = (name: RegExp) => screen.getByRole('tab', { name });

/** Build and let it finish. */
async function built() {
  await advance(100);
  await press(btn(/^Build firmware/));
}

/** The saber's own bootloader appears after its reboot. */
function ownBootloader(p: ReturnType<typeof page>) {
  p.api.flash.waitForBootloader.mockImplementation(async () => ({ ok: true, text: '', serials: [p.saber.identity.usbSerial] }));
}

/** Arm and confirm the flash. */
async function install(p: ReturnType<typeof page>, ms = 100) {
  await press(flashBtn());
  await press(btn(/Yes, write the firmware/), ms);
}

// ---------------------------------------------------------------- 1. No saber

describe('with no saber', () => {
  it('says the sabers are being read while the list loads', async () => {
    const b = buildBoard({ status: 'idle', saber: null, library: [] });
    page({ board: b.board, saber: null, model: null, ws: { loading: true, info: null, live: false } });
    await advance(100);
    expect(screen.getByText('Reading your sabers…')).toBeTruthy();
  });

  it('asks for a saber, and the compiler step still offers its download', async () => {
    const b = buildBoard({ status: 'idle', saber: null, library: [] });
    const p = page({ board: b.board, saber: null, model: null, ws: { loading: false, info: null, live: false }, api: { status: noToolchain() } });
    await advance(100);
    expect(screen.getByRole('heading', { name: 'Connect a saber to begin' })).toBeTruthy();
    const dl = btn(/Download and install/);
    expect(dl.disabled).toBe(false);
    await press(dl);
    expect(p.api.toolchain.install).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------- 2–3. The compiler

describe('the compiler step', () => {
  it('says it is checking until the toolchain status answers', async () => {
    const held = deferred<ReturnType<typeof toolchain>>();
    const p = page();
    p.api.toolchain.status.mockReturnValue(held.promise);
    cleanup();
    render(<Build ws={p.ws()} board={p.c.board} go={p.go} />);
    await advance(100);
    expect(screen.getByText('Checking the compiler…')).toBeTruthy();
    await act(async () => { held.resolve(toolchain()); });
    await advance(50);
    expect(screen.queryByText('Checking the compiler…')).toBeNull();
  });

  it('says when the toolchain status could not be read, and checks again on request', async () => {
    const p = page();
    p.api.toolchain.status.mockRejectedValueOnce(new Error("Error invoking remote method 'toolchain:status': Error: EACCES: permission denied"));
    cleanup();
    render(<Build ws={p.ws()} board={p.c.board} go={p.go} />);
    await advance(100);
    expect(screen.queryByText('Checking the compiler…')).toBeNull();
    expect(text()).toContain('The compiler could not be checked: EACCES: permission denied');
    await press(btn('Check again'));
    expect(p.api.toolchain.status).toHaveBeenCalledTimes(3);
    expect(text()).not.toContain('could not be checked');
  });

  it('names the ProffieOS, arduino-cli and board support versions when ready', async () => {
    page({ api: { status: toolchain() } });
    await advance(100);
    expect(screen.getByText('ProffieOS v8.10 ready')).toBeTruthy();
    expect(screen.getByText('arduino-cli 1.2.0 · board support 4.6.2 · ProffieOS v8.10')).toBeTruthy();
  });

  it('offers the download with its size, the space it needs, the free space and the folder when missing', async () => {
    const p = page({ api: { status: noToolchain({ freeBytes: 10.5 * 1024 ** 3, root: 'D:\\HW\\tc' }) } });
    await advance(100);
    expect(text()).toContain('about 360 MB');
    expect(text()).toContain('about 1.9 GB');
    expect(text()).toContain('10.5 GB');
    expect(text()).toContain('D:\\HW\\tc');
    await press(btn(/Download and install/));
    expect(p.api.toolchain.install).toHaveBeenCalledTimes(1);
  });

  it("on a Mac set up before Arduino's dfu-util, offers only that small download", async () => {
    const p = page({ api: { status: toolchain({ ready: false, dfuUtil: null }) } });
    p.api.platform = 'darwin';
    await advance(100);
    expect(text()).toContain("Arduino's own dfu-util");
    expect(text()).toContain('under 1 MB');
    expect(text()).not.toContain('about 360 MB');
    expect(text()).not.toContain('about 1.9 GB');
    await press(btn(/Download and install/));
    expect(p.api.toolchain.install).toHaveBeenCalledTimes(1);
  });

  it('on Windows, a missing dfu-util is the whole download (it comes with the board support)', async () => {
    page({ api: { status: toolchain({ ready: false, dfuUtil: null }) } });
    await advance(100);
    expect(text()).toContain('about 360 MB');
    expect(text()).not.toContain('under 1 MB');
  });

  it('says the free space is unknown when it is', async () => {
    page({ api: { status: noToolchain({ freeBytes: null }) } });
    await advance(100);
    expect(text()).toContain('unknown');
    expect((btn(/Download and install/)).disabled).toBe(false);
  });

  it('counts the seconds, shows the last six setup lines and can be cancelled while installing', async () => {
    const held = deferred<ReturnType<typeof toolchain>>();
    const p = page({ api: { status: noToolchain() } });
    p.api.toolchain.install.mockReturnValue(held.promise);
    await advance(100);
    await press(btn(/Download and install/));
    await advance(3000);
    for (let i = 1; i <= 8; i++) p.push('toolchain', `setup line 0${i}`);
    await advance(1000);
    const counting = screen.getByText(/installing, \d+ s/);
    expect(counting.textContent).toMatch(/installing, [3-5] s/);
    // The step's own list: the six newest lines, not the two before them.
    let box: HTMLElement | null = counting;
    while (box && !(box.textContent ?? '').includes('setup line 08')) box = box.parentElement;
    expect(box).toBeTruthy();
    for (let i = 3; i <= 8; i++) expect(box!.textContent).toContain(`setup line 0${i}`);
    expect(box!.textContent).not.toContain('setup line 01');
    expect(box!.textContent).not.toContain('setup line 02');
    await press(btn(/^Cancel/));
    expect(p.api.toolchain.cancel).toHaveBeenCalledTimes(1);
  });

  it('shows the compiler ready once the setup finishes', async () => {
    const p = page({ api: { status: noToolchain() } });
    p.api.toolchain.install.mockResolvedValue(toolchain());
    await advance(100);
    await press(btn(/Download and install/));
    expect(screen.getByText('ProffieOS v8.10 ready')).toBeTruthy();
    expect(qbtn(/Download and install/)).toBeNull();
  });

  it("says why the setup failed, without Electron's prefix, with diagnostics and Try again", async () => {
    const p = page({ api: { status: noToolchain() } });
    p.api.toolchain.install.mockRejectedValue(remoteError('toolchain:install', 'The download was cut off.'));
    await advance(100);
    await press(btn(/Download and install/));
    expect(text()).toContain('The download was cut off.');
    expect(text()).not.toContain('invoking remote method');
    expect(btn(/Save diagnostics/)).toBeTruthy();
    expect(btn(/Try again/)).toBeTruthy();
  });
});

describe('what stops the compiler setup', () => {
  it('refuses to start with less than 2.5 GB free', async () => {
    page({ api: { status: noToolchain({ freeBytes: 1.2 * 1024 ** 3 }) } });
    await advance(100);
    expect(screen.getByText('Not enough free space. Free up at least 2.5 GB, then try again.')).toBeTruthy();
    expect(btn(/Download and install/).disabled).toBe(true);
  });

  it('refuses to start in a folder whose path is too long', async () => {
    page({ api: { status: noToolchain({ pathTooLong: true, root: 'C:\\Users\\someone\\a very long folder name for the compiler' }) } });
    await advance(100);
    expect(screen.getByText(/This folder's path is too long/)).toBeTruthy();
    expect(btn(/Download and install/).disabled).toBe(true);
  });

  it.each([
    ['owner', /belongs to another Windows account|another account owns it/i],
    ['writers', /other Windows users .*could change/i],
    ['unknown', /could not check/i],
  ] as const)('explains a folder other accounts can reach (%s), naming it, and offers Repair', async (why, words) => {
    const p = page({ api: { status: noToolchain({ open: true, openWhy: why, root: 'C:\\Shared\\tc' }) } });
    await advance(100);
    expect(text()).toMatch(words);
    expect(text()).toContain('C:\\Shared\\tc');
    expect(btn(/Download and install/).disabled).toBe(true);
    await press(btn(/^Repair/));
    expect(p.api.toolchain.repair).toHaveBeenCalledTimes(1);
  });

  it('takes the status Repair returns', async () => {
    const p = page({ api: { status: noToolchain({ open: true, openWhy: 'owner' }) } });
    p.api.toolchain.repair.mockResolvedValue({ ok: true, text: 'Fixed.', status: toolchain() });
    await advance(100);
    await press(btn(/^Repair/));
    expect(screen.getByText('ProffieOS v8.10 ready')).toBeTruthy();
  });

  it("shows Repair's own words when it could not repair, and the reason when it failed", async () => {
    const p = page({ api: { status: noToolchain({ open: true, openWhy: 'writers' }) } });
    p.api.toolchain.repair.mockResolvedValueOnce({ ok: false, text: 'Windows did not allow the change.', status: noToolchain({ open: true, openWhy: 'writers' }) });
    await advance(100);
    await press(btn(/^Repair/));
    expect(text()).toContain('Windows did not allow the change.');
    expect(btn(/Download and install/).disabled).toBe(true);
    p.api.toolchain.repair.mockRejectedValueOnce(remoteError('toolchain:repair', 'icacls was not found.'));
    await press(btn(/^Repair/));
    expect(text()).toContain('icacls was not found.');
  });

  it('says Repairing and disables Repair while it runs', async () => {
    const held = deferred<{ ok: boolean; text: string; status: ReturnType<typeof toolchain> }>();
    const p = page({ api: { status: noToolchain({ open: true, openWhy: 'owner' }) } });
    p.api.toolchain.repair.mockReturnValue(held.promise);
    await advance(100);
    await press(btn(/^Repair/));
    expect(btn(/Repairing…/).disabled).toBe(true);
    await act(async () => { held.resolve({ ok: true, text: '', status: toolchain() }); });
    await advance(50);
  });
});

// ---------------------------------------------------------------- 4–5. Set up and config

describe('the set up step', () => {
  it('counts blades and presets', async () => {
    page();
    await advance(100);
    expect(screen.getByText(/2 blades, 3 presets/)).toBeTruthy();
  });

  it('says staged when the presets come from a set', async () => {
    page({ model: saberModel({ presetsFrom: { name: 'Bank', at: '2026-11-20T10:00:00.000Z' } }) });
    await advance(100);
    expect(text()).toContain('2 blades, 3 presets (staged)');
  });

  it('counts the styles queued for this build', async () => {
    const m = saberModel();
    m.presets[0] = { ...m.presets[0], looks: ['hw_aurora'] };
    page({ model: m });
    await advance(100);
    expect(text()).toContain('2 blades, 3 presets, 1 new style');
  });

  it.each([
    ['Wiring', 'wiring'], ['Presets', 'presets'], ['Styles', 'looks'], ['Fonts', 'fonts'],
  ] as const)('the %s chip goes to its page', async (label, where) => {
    const p = page();
    await advance(100);
    await press(btn(new RegExp(`^${label}`)));
    expect(p.go).toHaveBeenCalledWith(where);
  });

  it('asks to confirm the wiring while it is not confirmed', async () => {
    page({ model: saberModel({}, false) });
    await advance(100);
    expect(btn(/^Wiring · confirm/)).toBeTruthy();
    expect(screen.getByText('Confirm the wiring on the Wiring page before installing.')).toBeTruthy();
  });

  it('says a planned saber is not connected yet', async () => {
    const planned = saberRecord({ name: 'Nihilus', planned: true });
    const b = buildBoard({ status: 'idle', saber: null, library: [planned] });
    page({ board: b.board, saber: planned, ws: { live: false } });
    await advance(100);
    expect(text()).toContain(' · planned ahead, not connected yet');
  });

  it('shows each config error and disables Build, and each warning as a note', async () => {
    const p = page();
    p.api.build.preview.mockImplementation(async (m: SaberConfigModel) => ({ text: '//', hash: `hash-${m.name}`, warnings: ['Blade 2 draws more than the board can give.'], errors: ['Blade 1 has no data pin.', 'Preset 3 has no font.'] }));
    cleanup();
    render(<Build ws={p.ws()} board={p.c.board} go={p.go} />);
    await advance(100);
    expect(screen.getByText('Blade 1 has no data pin.')).toBeTruthy();
    expect(screen.getByText('Preset 3 has no font.')).toBeTruthy();
    expect(screen.getByText('Blade 2 draws more than the board can give.')).toBeTruthy();
    expect(btn(/^Build firmware/).disabled).toBe(true);
  });
});

describe('the Config tab', () => {
  it('says the config is being written until the preview answers, then shows it', async () => {
    const held = deferred<{ text: string; hash: string; warnings: string[]; errors: string[] }>();
    const p = page();
    p.api.build.preview.mockReturnValue(held.promise);
    cleanup();
    render(<Build ws={p.ws()} board={p.c.board} go={p.go} />);
    await advance(100);
    expect(screen.getByText('Writing the config…')).toBeTruthy();
    await act(async () => { held.resolve({ text: '#define NUM_BLADES 2', hash: 'h', warnings: [], errors: [] }); });
    await advance(50);
    expect(text()).toContain('#define NUM_BLADES 2');
    // For this saber: its colours are compiled in, as its build has them.
    expect(p.api.build.preview).toHaveBeenCalledWith(p.m, p.saber.id);
  });

  it('waits for the wiring when there is no model', async () => {
    page({ model: null });
    await advance(100);
    expect(screen.getByText('The config appears once the wiring is described.')).toBeTruthy();
  });
});

// ---------------------------------------------------------------- 6–10. Building

describe('building', () => {
  it('is possible only with the compiler ready', async () => {
    page({ api: { status: noToolchain() } });
    await advance(100);
    expect(btn(/^Build firmware/).disabled).toBe(true);
  });

  it('is not possible with no model', async () => {
    page({ model: null });
    await advance(100);
    expect(btn(/^Build firmware/).disabled).toBe(true);
  });

  it('builds this saber from its model, counting the seconds, with the log shown', async () => {
    const held = deferred<ReturnType<typeof buildResult>>();
    const p = page();
    p.api.build.run.mockReturnValue(held.promise);
    await advance(100);
    expect(btn(/^Build firmware/).disabled).toBe(false);
    await press(btn(/^Build firmware/));
    expect(p.api.build.run).toHaveBeenCalledWith(p.saber.id, p.m, true);
    expect(btn(/Building…/).disabled).toBe(true);
    await advance(3000);
    expect(text()).toMatch(/Building firmware… ?3 ?s/);
    expect(text()).toMatch(/compiling, 3 s/);
    expect(tab(/^Log/).getAttribute('aria-selected')).toBe('true');
    await act(async () => { held.resolve(buildResult(p.m!)); });
    await advance(50);
  });

  it('shows a good build: its time, its share of flash, and Build again', async () => {
    page();
    await built();
    expect(screen.getByText('Firmware built')).toBeTruthy();
    expect(text()).toContain('built in 42 s');
    expect(text()).toContain('86% of flash');
    expect(text()).toMatch(/219\.7 of 256(\.0)? KB/);
    expect(btn(/^Build again/)).toBeTruthy();
    expect(flashBtn().disabled).toBe(false);
  });

  it('says a build that changed nothing was reused', async () => {
    const p = page();
    p.api.build.run.mockImplementation(async (_id, m) => buildResult(m, { cached: true }));
    await built();
    expect(text()).toContain('unchanged, reused');
  });

  it('lists every problem of a failed compile, keeps Flash off and allows another build', async () => {
    const p = page();
    p.api.build.run.mockImplementation(async (_id, m) => buildResult(m, { ok: false, dfuPath: null, problems: ['config.h:12: error: Red was not declared', 'config.h:20: error: expected ;'] }));
    await built();
    expect(screen.getByText('Stopped')).toBeTruthy();
    expect(screen.getAllByText('config.h:12: error: Red was not declared').length).toBeGreaterThan(0);
    expect(screen.getAllByText('config.h:20: error: expected ;').length).toBeGreaterThan(0);
    expect(btn(/Save diagnostics/)).toBeTruthy();
    expect(btn(/^Build (firmware|again)/).disabled).toBe(false);
    expect(flashBtn().disabled).toBe(true);
    // The bootloader advice is for an install that stopped, not a compile.
    expect(text()).not.toMatch(/hold BOOT, tap RESET/);
  });

  it('says the build failed when the compiler named no problem', async () => {
    const p = page();
    p.api.build.run.mockImplementation(async (_id, m) => buildResult(m, { ok: false, dfuPath: null, problems: [] }));
    await built();
    expect(screen.getByText('The build failed.')).toBeTruthy();
    expect(flashBtn().disabled).toBe(true);
  });

  it("says why a build could not run, without Electron's prefix", async () => {
    const p = page();
    p.api.build.run.mockRejectedValue(remoteError('build:run', 'The disk is full.'));
    await built();
    expect(screen.getByText('Could not build: The disk is full.')).toBeTruthy();
    expect(screen.getByText('Stopped')).toBeTruthy();
    expect(btn(/^Build (firmware|again)/).disabled).toBe(false);
  });
});

describe('a build that no longer matches the setup', () => {
  it('is out of date after a change, and disarms a flash already armed', async () => {
    const p = page();
    await built();
    await press(flashBtn());
    expect(btn(/Yes, write the firmware/)).toBeTruthy();
    p.again({ model: saberModel({ name: 'hiltwright_nihilus_two' }) });
    await advance(100);
    expect(text()).toContain('out of date');
    expect(screen.getAllByText('The setup changed after this build. Build again to install it.').length).toBeGreaterThan(0);
    expect(qbtn(/Yes, write the firmware/)).toBeNull();
    expect(flashBtn().disabled).toBe(true);
  });

  it('is current again when the setup changes back', async () => {
    const p = page();
    await built();
    p.again({ model: saberModel({ name: 'hiltwright_nihilus_two' }) });
    await advance(100);
    p.again({ model: saberModel() });
    await advance(100);
    expect(text()).not.toContain('out of date');
    expect(flashBtn().disabled).toBe(false);
  });
});

describe('builds remembered for the session', () => {
  it("shows this saber's good build when the page opens again", async () => {
    const p = page();
    await built();
    const ws = p.ws();
    cleanup();
    render(<Build ws={ws} board={p.c.board} go={p.go} />);
    await advance(100);
    expect(screen.getByText('Firmware built')).toBeTruthy();
    expect(flashBtn().disabled).toBe(false);
  });

  it("shows it as out of date when the setup changed meanwhile", async () => {
    const p = page();
    await built();
    const ws = { ...p.ws(), model: saberModel({ name: 'hiltwright_changed' }) };
    cleanup();
    render(<Build ws={ws} board={p.c.board} go={p.go} />);
    await advance(100);
    expect(text()).toContain('out of date');
  });

  it("never shows another saber's build", async () => {
    await (async () => { page(); await built(); })();
    cleanup();
    page();
    await advance(100);
    expect(screen.queryByText('Firmware built')).toBeNull();
    expect(btn(/^Build firmware/)).toBeTruthy();
    expect(flashBtn().disabled).toBe(true);
  });
});

// ---------------------------------------------------------------- 11–13. Before the flash

describe('what stands before the flash', () => {
  it('asks for a build first', async () => {
    page();
    await advance(100);
    expect(screen.getByText('Build first.')).toBeTruthy();
  });

  it('asks for a build first, and says the wiring needs confirming too', async () => {
    page({ model: saberModel({}, false) });
    await advance(100);
    expect(screen.getByText('Build first. The wiring also needs confirming before anything is written.')).toBeTruthy();
  });

  it('offers to confirm the wiring once built, saving a confirmed model', async () => {
    const p = page({ model: saberModel({}, false) });
    await built();
    expect(screen.getByText('Confirm the wiring to unlock the install.')).toBeTruthy();
    const flash = qbtn(/^Flash Nihilus/);
    if (flash) expect(flash.disabled).toBe(true);
    await press(screen.getByRole('switch', { name: /I checked every data pin and power pin against the installer's wiring/ }));
    expect(p.saveModel).toHaveBeenCalledTimes(1);
    expect(wiringConfirmed(p.saveModel.mock.calls[0][0])).toBe(true);
  });

  it('offers a look at the wiring', async () => {
    const p = page({ model: saberModel({}, false) });
    await built();
    await press(btn(/Look at the wiring/));
    expect(p.go).toHaveBeenCalledWith('wiring');
  });

  it('asks to plug the saber in when it is not connected', async () => {
    const saber = saberRecord({ name: 'Nihilus' });
    const b = buildBoard({ status: 'idle', saber: null, library: [saber] });
    page({ board: b.board, saber, ws: { live: false } });
    await built();
    expect(screen.getByText('Plug the saber in to install. Everything up to here works without it.')).toBeTruthy();
    expect(flashBtn().disabled).toBe(true);
  });

  it('names the other saber when another one is plugged in', async () => {
    const saber = saberRecord({ name: 'Nihilus' });
    const other = saberRecord({ name: 'Ventress' });
    const b = buildBoard({ status: 'connected', saber: other, info: EXAMPLE_INFO, library: [saber, other] });
    page({ board: b.board, saber, ws: { live: false } });
    await built();
    expect(screen.getByText('Ventress is plugged in, not Nihilus. Plug Nihilus in to install it.')).toBeTruthy();
    expect(flashBtn().disabled).toBe(true);
  });

  it('finds a board waiting in its bootloader while the saber is unplugged, and allows the flash', async () => {
    const saber = saberRecord({ name: 'Nihilus' });
    const b = buildBoard({ status: 'idle', saber: null, library: [saber] });
    const p = page({ board: b.board, saber, ws: { live: false } });
    await built();
    p.api.flash.usb.mockResolvedValue(usbState({ bootloaderPresent: true, bootloaderDriver: 'WinUSB', bootloaders: [{ serial: saber.identity.usbSerial, driver: 'WinUSB', problem: null }] }));
    await advance(2500);
    expect(screen.getByText('The board is in bootloader mode and ready to write.')).toBeTruthy();
    expect(flashBtn().disabled).toBe(false);
  });

  it('says the whole flash is backed up first when ready', async () => {
    page();
    await built();
    expect(screen.getByText('The whole flash is read to a backup file before anything is written.')).toBeTruthy();
  });

  it('calls the step Rebuild for a saber with firmware on record, else Adopt', async () => {
    page();
    await advance(100);
    expect(screen.getByText('Rebuild Nihilus')).toBeTruthy();
    cleanup();
    page({ c: connected({ saber: { firmware: undefined } }) });
    await advance(100);
    expect(screen.getByText('Adopt Nihilus')).toBeTruthy();
  });
});

describe('while this computer has the card', () => {
  it('says to give the card back first, and disables Flash and Put back', async () => {
    const p = page({ c: connected({ card: { shared: true, root: 'E:\\' } }), api: { backups: [backup()] } });
    await built();
    expect(screen.getByText(/Nihilus's card is borrowed by this computer\. Give it back on Live › Card first/)).toBeTruthy();
    expect(flashBtn().disabled).toBe(true);
    await press(tab(/^Backups/));
    expect(btn(/^Put back/).disabled).toBe(true);
    expect(p.c.send).not.toHaveBeenCalled();
    expect(p.c.rebootToBootloader).not.toHaveBeenCalled();
    expect(p.api.flash.write).not.toHaveBeenCalled();
  });
});

describe('arming the flash', () => {
  it('asks before writing, and Cancel goes back with nothing sent', async () => {
    const p = page();
    await built();
    await press(flashBtn());
    expect(btn(/Yes, write the firmware/)).toBeTruthy();
    expect(p.c.rebootToBootloader).not.toHaveBeenCalled();
    await press(btn(/^Cancel/));
    expect(qbtn(/Yes, write the firmware/)).toBeNull();
    expect(flashBtn()).toBeTruthy();
    for (const f of ['waitForBootloader', 'target', 'backup', 'write', 'restore', 'leave'] as const) expect(p.api.flash[f]).not.toHaveBeenCalled();
    expect(p.c.rebootToBootloader).not.toHaveBeenCalled();
  });

  it('turns the Yes off when the card is borrowed after arming, and says to give it back', async () => {
    const p = page();
    await built();
    await press(flashBtn());
    expect(btn(/Yes, write the firmware/).disabled).toBe(false);
    p.c.plain.card = { shared: true, root: 'E:\\' };
    await act(async () => { p.again(); });
    expect(btn(/Yes, write the firmware/).disabled).toBe(true);
    expect(text()).toContain("Give Nihilus's card back on Live › Card to install.");
    expect(p.c.rebootToBootloader).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------- 14–16. The install

describe('the install, stage by stage', () => {
  it('reboots, backs up, writes, waits and checks, saying each stage with its progress', async () => {
    const p = page();
    ownBootloader(p);
    await built();
    const reboot = deferred<boolean>();
    p.c.rebootToBootloader.mockReturnValue(reboot.promise);
    const boot = deferred<{ ok: boolean; text: string; serials: (string | null)[] }>();
    p.api.flash.waitForBootloader.mockReturnValue(boot.promise);
    const bak = deferred<{ ok: boolean; ms: number; detail: string; file?: string; kind?: 'firmware' }>();
    p.api.flash.backup.mockReturnValue(bak.promise);
    const wr = deferred<{ ok: boolean; ms: number; detail: string }>();
    p.api.flash.write.mockReturnValue(wr.promise);
    const back = deferred<boolean>();
    p.api.flash.waitForRuntime.mockReturnValue(back.promise);

    await install(p);
    const leave = 'Leave the saber plugged in until this finishes.';
    expect(chip('Rebooting into bootloader…')).toBeTruthy();
    expect(text()).toContain('Rebooting into the bootloader');
    expect(bar()).toBe(3);
    expect(text()).toContain(leave);
    expect(btn(/^Build (firmware|again)/).disabled).toBe(true);

    await act(async () => { reboot.resolve(true); });
    await advance(5100);
    expect(text()).toContain('Still waiting for the saber to restart in bootloader mode. This can take up to 45 seconds.');

    await act(async () => { boot.resolve({ ok: true, text: '', serials: [p.saber.identity.usbSerial] }); });
    await advance(100);
    expect(chip('Backing up the saber…')).toBeTruthy();
    expect(text()).toContain('Reading the backup');
    expect(bar()).toBeGreaterThanOrEqual(5);
    expect(bar()).toBeLessThanOrEqual(45);
    expect(text()).toContain(leave);

    await act(async () => { bak.resolve({ ok: true, ms: 10, detail: '', file: 'C:\\bk\\before-install-9.bin', kind: 'firmware' }); });
    await advance(100);
    expect(chip('Writing firmware…')).toBeTruthy();
    expect(bar()).toBeGreaterThanOrEqual(45);
    expect(bar()).toBeLessThanOrEqual(92);
    expect(p.api.flash.write).toHaveBeenCalledWith(p.saber.id, 'C:\\b\\firmware.dfu', p.saber.identity.usbSerial);
    expect(p.api.flash.write.mock.calls[0]).toHaveLength(3);

    await act(async () => { wr.resolve({ ok: true, ms: 10, detail: '' }); });
    await advance(100);
    expect(chip('Waiting for the saber…')).toBeTruthy();
    expect(bar()).toBe(94);
    expect(p.c.updateSaber).toHaveBeenCalledWith({ model: p.m, firmware: expect.objectContaining({ hash: 'hash-hiltwright_nihilus', os: 'v8.10' }) }, p.saber.id);

    await act(async () => { back.resolve(true); });
    await advance(12_000);
    expect(screen.getByText('Installed')).toBeTruthy();
    expect(text()).toContain('Installed and checked: the saber reports ');
    expect(text()).toContain('Backup of the previous firmware: C:\\bk\\before-install-9.bin');
  });

  it('keeps Build and Put back off while it runs', async () => {
    const p = page({ api: { backups: [backup()] } });
    ownBootloader(p);
    await built();
    const reboot = deferred<boolean>();
    p.c.rebootToBootloader.mockReturnValue(reboot.promise);
    await install(p);
    expect(btn(/^Build (firmware|again)/).disabled).toBe(true);
    await press(tab(/^Backups/));
    expect(btn(/^Put back/).disabled).toBe(true);
    await act(async () => { reboot.resolve(false); });
    await advance(100);
  });
});

describe('transfer progress', () => {
  it('moves the bar on dfu-util progress, and keeps one line of it up to date in the log', async () => {
    const p = page();
    ownBootloader(p);
    await built();
    const wr = deferred<{ ok: boolean; ms: number; detail: string }>();
    p.api.flash.write.mockReturnValue(wr.promise);
    await install(p, 300);
    expect(chip('Writing firmware…')).toBeTruthy();
    const before = bar();
    p.push('flash', 'Opening DFU capable USB device...');
    p.push('flash', 'Download\t[============              ]  50%       131072 bytes');
    await advance(100);
    expect(bar()).toBeGreaterThan(before);
    expect(bar()).toBeLessThanOrEqual(92);
    await press(tab(/^Log/));
    expect(text()).toContain('Opening DFU capable USB device...');
    expect(text()).toContain('131072 bytes');
    const halfway = bar();
    p.push('flash', 'Download\t[==================       ]  75%       196608 bytes');
    await advance(100);
    expect(bar()).toBeGreaterThan(halfway);
    expect(text()).toContain('196608 bytes');
    expect(text()).not.toContain('131072 bytes');
    await act(async () => { wr.resolve({ ok: true, ms: 10, detail: '' }); });
    await advance(12_000);
  });
});

describe('an install that stops', () => {
  it('says how to reboot by hand when the saber will not reboot', async () => {
    const p = page();
    await built();
    p.c.rebootToBootloader.mockResolvedValue(false);
    await install(p);
    expect(screen.getByText('Could not reboot the saber into bootloader mode. Hold BOOT, tap RESET, release BOOT, then press Install again.')).toBeTruthy();
    expect(screen.getByText('Stopped')).toBeTruthy();
    expect(p.api.flash.write).not.toHaveBeenCalled();
  });

  it('names the backup when the write fails, with diagnostics and the stopped hint', async () => {
    const p = page();
    ownBootloader(p);
    p.api.flash.backup.mockResolvedValue({ ok: true, ms: 1, detail: '', file: 'C:\\bk\\just-now.bin', kind: 'firmware' });
    p.api.flash.write.mockResolvedValue({ ok: false, ms: 1, detail: 'LIBUSB_ERROR_PIPE' });
    await built();
    await install(p, 500);
    expect(screen.getByText('Writing failed. The backup from just now is at C:\\bk\\just-now.bin. LIBUSB_ERROR_PIPE')).toBeTruthy();
    expect(btn(/Save diagnostics/)).toBeTruthy();
    expect(text()).toContain(STOPPED_HINT);
  });

  it('says the firmware was written when the saber does not come back', async () => {
    const p = page();
    ownBootloader(p);
    p.api.flash.waitForRuntime.mockResolvedValue(false);
    await built();
    await install(p, 500);
    expect(screen.getByText(/^The firmware was written but the saber has not reappeared yet/)).toBeTruthy();
  });

  it('keeps the build current and offers the flash again after a stop', async () => {
    const p = page();
    await built();
    p.c.rebootToBootloader.mockResolvedValue(false);
    await install(p);
    expect(text()).not.toContain('out of date');
    expect(text()).toContain('press Install again');
    expect(flashBtn().disabled).toBe(false);
  });
});

// ---------------------------------------------------------------- 17–19. Questions on the way

describe('the driver step', () => {
  async function toDriver(p: ReturnType<typeof page>) {
    p.api.flash.waitForBootloader.mockResolvedValueOnce({ ok: false, text: 'no driver', serials: [p.saber.identity.usbSerial] });
    await built();
    await install(p, 300);
  }

  it('says Windows needs a driver for the bootloader', async () => {
    const p = page();
    await toDriver(p);
    expect(screen.getByText('Windows needs a driver')).toBeTruthy();
    expect(text()).toContain('Windows has no driver for the bootloader yet.');
    expect(p.api.flash.write).not.toHaveBeenCalled();
  });

  it('installs the driver and carries on from the bootloader', async () => {
    const p = page();
    await toDriver(p);
    const held = deferred<{ ok: boolean; text: string }>();
    p.api.flash.installDriver.mockReturnValue(held.promise);
    p.api.flash.usb.mockResolvedValue(usbState({ bootloaderPresent: true, bootloaderDriver: 'WinUSB', bootloaders: [{ serial: p.saber.identity.usbSerial, driver: 'WinUSB', problem: null }] }));
    await press(btn(/Install the driver/));
    expect(p.api.flash.installDriver).toHaveBeenCalledTimes(1);
    expect(text()).toContain('Installing the driver…');
    await act(async () => { held.resolve({ ok: true, text: 'Driver installed.' }); });
    await advance(12_000);
    expect(p.api.flash.backup).toHaveBeenCalled();
    expect(p.api.flash.write).toHaveBeenCalled();
    expect(p.api.flash.write.mock.calls[0][0]).toBe(p.saber.id);
  });

  it("shows the installer's words when the driver did not install", async () => {
    const p = page();
    await toDriver(p);
    p.api.flash.installDriver.mockResolvedValue({ ok: false, text: 'The driver installer was cancelled.' });
    await press(btn(/Install the driver/));
    expect(text()).toContain('The driver installer was cancelled.');
    expect(p.api.flash.write).not.toHaveBeenCalled();
  });

  it('checks again for five seconds and carries on when the driver is there', async () => {
    const p = page();
    await toDriver(p);
    p.api.flash.waitForBootloader.mockResolvedValue({ ok: true, text: '', serials: [p.saber.identity.usbSerial] });
    p.api.flash.usb.mockResolvedValue(usbState({ bootloaderPresent: true, bootloaders: [{ serial: p.saber.identity.usbSerial, driver: 'WinUSB', problem: null }] }));
    await press(btn(/Check again/), 12_000);
    expect(p.api.flash.waitForBootloader.mock.calls.at(-1)![0]).toBe(5000);
    expect(p.api.flash.write).toHaveBeenCalled();
  });

  it('says what Windows reports when there is still no driver', async () => {
    const p = page();
    await toDriver(p);
    p.api.flash.waitForBootloader.mockResolvedValue({ ok: false, text: 'no driver', serials: [p.saber.identity.usbSerial] });
    p.api.flash.usb.mockResolvedValue(usbState({ bootloaderPresent: true, bootloaderDriver: 'usbser', bootloaders: [{ serial: p.saber.identity.usbSerial, driver: 'usbser', problem: 28 }] }));
    await press(btn(/Check again/), 500);
    expect(text()).toContain('Still no driver (Windows reports usbser)');
    p.api.flash.usb.mockResolvedValue(usbState({ bootloaderPresent: true, bootloaders: [{ serial: p.saber.identity.usbSerial, driver: null, problem: 28 }] }));
    await press(btn(/Check again/), 500);
    expect(text()).toContain('Still no driver (Windows reports none)');
    expect(p.api.flash.write).not.toHaveBeenCalled();
  });

  it('says the board has left bootloader mode when it is gone', async () => {
    const p = page();
    await toDriver(p);
    p.api.flash.waitForBootloader.mockResolvedValue({ ok: false, text: 'nothing', serials: [] });
    p.api.flash.usb.mockResolvedValue(usbState());
    await press(btn(/Check again/), 500);
    expect(text()).toContain('The board is no longer in bootloader mode');
  });

  it('Cancel goes back to the flash with nothing written', async () => {
    const p = page();
    await toDriver(p);
    await press(btn(/^Cancel/));
    expect(flashBtn()).toBeTruthy();
    expect(screen.queryByText('Windows needs a driver')).toBeNull();
    expect(p.api.flash.write).not.toHaveBeenCalled();
    expect(p.api.flash.backup).not.toHaveBeenCalled();
  });

  it('opens the ProffieOS setup page', async () => {
    const p = page();
    await toDriver(p);
    const link = screen.getByRole('button', { name: /open the ProffieOS setup page/ }) ?? screen.getByRole('link', { name: /open the ProffieOS setup page/ });
    await press(link);
    expect(p.api.app.openHelp).toHaveBeenCalledWith('https://pod.hubbe.net/proffieboard-setup.html');
  });
});

describe('a board Hiltwright cannot place', () => {
  async function toQuestion(p: ReturnType<typeof page>) {
    // The bootloader that appears shows a serial no saber has, and this saber is not running any more.
    p.api.flash.waitForBootloader.mockResolvedValue({ ok: true, text: '', serials: ['STRANGER-1'] });
    p.api.flash.usb.mockResolvedValue(usbState());
    await built();
    await install(p, 300);
  }

  it('asks which saber it is, and carries on when the owner says it is this one', async () => {
    const p = page();
    await toQuestion(p);
    expect(text()).toContain('Hiltwright cannot tell which saber this board is.');
    expect(p.api.flash.backup).not.toHaveBeenCalled();
    await press(btn(/Yes, it is Nihilus/), 12_000);
    expect(p.api.flash.backup).toHaveBeenCalled();
    expect(p.api.flash.write).toHaveBeenCalledWith(p.saber.id, 'C:\\b\\firmware.dfu', 'STRANGER-1');
  });

  it('Cancel goes back to the build with nothing read or written', async () => {
    const p = page();
    await toQuestion(p);
    await press(btn(/^Cancel/));
    expect(flashBtn()).toBeTruthy();
    expect(p.api.flash.backup).not.toHaveBeenCalled();
    expect(p.api.flash.write).not.toHaveBeenCalled();
  });
});

describe('a board that cannot be backed up', () => {
  it.each(['unusable', 'partial'] as const)('asks before installing without a backup (%s read)', async (kind) => {
    const p = page();
    ownBootloader(p);
    p.api.flash.backup.mockResolvedValue({ ok: false, ms: 1, detail: 'The read stopped at 120 KB.', kind });
    await built();
    await install(p, 300);
    expect(text()).toContain("The firmware on Nihilus's board cannot be backed up.");
    expect(text()).toContain('The read stopped at 120 KB.');
    expect(p.api.flash.write).not.toHaveBeenCalled();
    await press(btn(/Install without a backup/), 12_000);
    expect(p.api.flash.write).toHaveBeenCalledWith(p.saber.id, 'C:\\b\\firmware.dfu', p.saber.identity.usbSerial, { noBackup: true });
  });

  it('stops with nothing written on Cancel', async () => {
    const p = page();
    ownBootloader(p);
    p.api.flash.backup.mockResolvedValue({ ok: false, ms: 1, detail: 'The read stopped at 120 KB.', kind: 'unusable' });
    await built();
    await install(p, 300);
    await press(btn(/^Cancel/), 2000);
    expect(screen.getByText('Stopped')).toBeTruthy();
    expect(p.api.flash.write).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------- 20–21. Backups and log

describe('the Backups tab', () => {
  it('counts the backups and reads them for this saber', async () => {
    const p = page({ api: { backups: [backup(), backup({ file: 'C:\\bk\\2.bin' })] } });
    await advance(100);
    expect(tab(/^Backups/).textContent).toContain('2');
    expect(p.api.flash.listBackups).toHaveBeenCalledWith(p.saber.id);
  });

  it('says it is reading the backups until they answer, then that there are none', async () => {
    const held = deferred<ReturnType<typeof backup>[]>();
    const p = page();
    p.api.flash.listBackups.mockReturnValue(held.promise);
    cleanup();
    render(<Build ws={p.ws()} board={p.c.board} go={p.go} />);
    await advance(100);
    await press(tab(/^Backups/));
    expect(screen.getByText('Reading the backups…')).toBeTruthy();
    await act(async () => { held.resolve([]); });
    await advance(50);
    expect(screen.getByText("None yet. Every install reads the saber's whole firmware to a file first.")).toBeTruthy();
  });

  it('lists each backup with its label and size, and marks one that is not a usable image', async () => {
    page({ api: { backups: [backup({ label: 'before-install' }), backup({ file: 'C:\\bk\\bad.bin', label: 'before-restore', valid: false, bytes: 131_072 })] } });
    await advance(100);
    await press(tab(/^Backups/));
    expect(text()).toContain('before-install');
    expect(text()).toContain('256 KB');
    expect(text()).toContain('before-restore');
    expect(text()).toContain('128 KB, not a usable image');
    const puts = screen.getAllByRole('button', { name: /^Put back/ }) as HTMLButtonElement[];
    expect(puts).toHaveLength(2);
    expect(puts[0].disabled).toBe(false);
    expect(puts[1].disabled).toBe(true);
  });

  it('asks before putting a backup back, and Cancel does nothing', async () => {
    const p = page({ api: { backups: [backup()] } });
    await advance(100);
    await press(tab(/^Backups/));
    await press(btn(/^Put back/));
    expect(btn(/Yes, put it back/)).toBeTruthy();
    await press(btn(/^Cancel/));
    expect(qbtn(/Yes, put it back/)).toBeNull();
    expect(p.api.flash.restore).not.toHaveBeenCalled();
    expect(p.c.rebootToBootloader).not.toHaveBeenCalled();
  });

  it('puts the backup back through the bootloader and says so', async () => {
    const b = backup({ file: 'C:\\bk\\old.bin' });
    const p = page({ api: { backups: [b] } });
    ownBootloader(p);
    await advance(100);
    await press(tab(/^Backups/));
    await press(btn(/^Put back/));
    const reads = p.api.flash.listBackups.mock.calls.length;
    await press(btn(/Yes, put it back/), 12_000);
    expect(p.api.flash.restore).toHaveBeenCalledWith(p.saber.id, 'C:\\bk\\old.bin', p.saber.identity.usbSerial);
    expect(text()).toContain('Restored the backup from ');
    expect(p.api.flash.listBackups.mock.calls.length).toBeGreaterThan(reads);
  });

  it('keeps Put back off while the saber cannot be installed to', async () => {
    const saber = saberRecord({ name: 'Nihilus' });
    const bb = buildBoard({ status: 'idle', saber: null, library: [saber] });
    page({ board: bb.board, saber, ws: { live: false }, api: { backups: [backup()] } });
    await advance(100);
    await press(tab(/^Backups/));
    expect(btn(/^Put back/).disabled).toBe(true);
  });
});

describe('the Log tab', () => {
  it('says where output will appear while there is none', async () => {
    page();
    await advance(100);
    await press(tab(/^Log/));
    expect(screen.getByText('Build and install output appears here.')).toBeTruthy();
  });

  it('shows each job line with its job, keeping only the last 300', async () => {
    const p = page();
    await advance(100);
    await press(tab(/^Log/));
    for (let i = 1; i <= 305; i++) p.push('build', `compile line ${String(i).padStart(3, '0')}`);
    await advance(100);
    expect(text()).toContain('compile line 305');
    expect(text()).toContain('compile line 006');
    expect(text()).not.toContain('compile line 005');
    const row = screen.getByText(/compile line 305/);
    let el: HTMLElement | null = row;
    while (el && !/build/.test((el.textContent ?? '').replace(/compile line \d+/g, ''))) el = el.parentElement;
    expect(el).toBeTruthy();
  });

  it('stops listening and stops asking for USB boards once the page has gone', async () => {
    const saber = saberRecord({ name: 'Nihilus' });
    const bb = buildBoard({ status: 'idle', saber: null, library: [saber] });
    const p = page({ board: bb.board, saber, ws: { live: false } });
    await advance(4100);
    expect(p.api.flash.usb).toHaveBeenCalled();
    p.unmount();
    expect(p.f.unsubscribe).toHaveBeenCalled();
    const asked = p.api.flash.usb.mock.calls.length;
    await advance(6000);
    expect(p.api.flash.usb.mock.calls.length).toBe(asked);
  });
});

// ---------------------------------------------------------------- 22–24. The card, the voice pack, staged presets

describe('the card step', () => {
  it('asks for the card when it has not been read', async () => {
    cardState.check = cardCheckValue({ cardCheck: null });
    cardState.trip = cardTripValue({ cardKnown: false, cardReady: false, onCardNow: null });
    page();
    await advance(100);
    expect(text()).toContain('not read yet');
    expect(text()).toContain("Put Nihilus's card in a card reader, or plug the saber in");
  });

  it('says it is checking the card, with Look again off meanwhile', async () => {
    cardState.check = cardCheckValue({ cardCheck: null, cardChecking: true });
    cardState.trip = cardTripValue({ cardKnown: false, cardReady: false });
    page();
    await advance(100);
    expect(text()).toContain('checking the card');
    expect(btn(/Look again/).disabled).toBe(true);
  });

  it('says the card is ready', async () => {
    page();
    await advance(100);
    expect(screen.getByText('ready')).toBeTruthy();
    expect(btn(/Install › Card/)).toBeTruthy();
  });

  it('says what the card still needs, and sends the owner to get it ready', async () => {
    cardState.trip = cardTripValue({ copyWork: true, cardReady: false, fontsToCopy: [{ folder: 'Graflex', bytes: 40_000_000, from: 'library' }, { folder: 'Kylo', bytes: 25_000_000, from: 'library' }], copyBytes: 65_000_000 });
    const p = page();
    await advance(100);
    expect(text()).toContain('2 fonts, ');
    expect(text()).toContain('before the flash. Do it with the card in a card reader.');
    await press(btn(/Get the card ready/));
    expect(p.go).toHaveBeenCalledWith('card');
  });

  it('names a font that is not in the library, with a way to Fonts', async () => {
    cardState.trip = cardTripValue({ notInLibrary: ['Starkiller'], cardReady: false });
    const p = page();
    await advance(100);
    expect(text()).toContain('Starkiller is not in your font library, so it cannot be copied.');
    const fonts = screen.getAllByRole('button', { name: /^Fonts/ });
    await press(fonts[fonts.length - 1]);
    expect(p.go).toHaveBeenCalledWith('fonts');
  });

  it('says the old presets file goes during the flash', async () => {
    cardState.trip = cardTripValue({ presetsAtFlash: true, clearPresets: true });
    page({ model: saberModel({ presetsFrom: { name: 'Bank', at: '2026-11-20T10:00:00.000Z' } }) });
    await advance(100);
    expect(text()).toContain("The card's old presets file is removed during the flash");
  });

  it('looks again on Look again', async () => {
    page();
    await advance(100);
    await press(btn(/Look again/));
    expect((cardState.check as { again: ReturnType<typeof vi.fn> }).again).toHaveBeenCalled();
  });

  it('says the card in the reader was checked, and offers to remember it as this saber\'s', async () => {
    const reader = { source: 'reader', root: 'F:\\', by: 'presets', card: card({ root: 'F:\\', volumeSerial: '1234ABCD' }), fonts: ['common', 'Graflex', 'Kylo', 'Rey'] };
    cardState.check = cardCheckValue({ cardCheck: reader });
    cardState.trip = cardTripValue({ inReader: true });
    page();
    await advance(100);
    expect(text()).toContain("Fonts and the voice pack were checked on Nihilus's card in the card reader (F:\\)");
    await press(btn(/Remember it as Nihilus['’]s card/));
    expect((cardState.check as { linkReaderCard: ReturnType<typeof vi.fn> }).linkReaderCard).toHaveBeenCalled();
  });

  it('says the card is out of the saber, and gives no voice pack verdict', async () => {
    cardState.check = cardCheckValue({ cardCheck: { source: 'out' }, voice: null });
    cardState.trip = cardTripValue({ cardKnown: false, cardReady: false, onCardNow: null });
    page();
    await advance(100);
    expect(text()).toContain("Nihilus's SD card is out of the saber");
    // None of voicePackVerdict's sentences.
    expect(text()).not.toMatch(/Voice pack version|No voice pack found|could not check the voice pack|this firmware needs version|menu sounds \(mnum\)/);
  });
});

describe('the voice pack and the fonts', () => {
  it('shows the verdict, and sends the owner to the card when the pack is missing', async () => {
    cardState.check = cardCheckValue({ voice: NO_VOICE });
    const p = page();
    await advance(100);
    expect(text()).toContain(voicePackVerdict('fett263', NO_VOICE)!.text);
    await press(btn(/Put it on the card/));
    expect(p.go).toHaveBeenCalledWith('card');
  });

  it('sends the owner to Presets when presets leave out common', async () => {
    const m = saberModel({ presets: [{ name: 'Graflex', font: 'Graflex', track: '' }, { name: 'Kylo', font: 'Kylo;common', track: '' }] });
    const p = page({ model: m });
    await advance(100);
    expect(text()).toMatch(/do(es)? not use the common folder/);
    expect(qbtn(/Put it on the card/)).toBeNull();
    const presets = screen.getAllByRole('button', { name: /^Presets/ });
    await press(presets[presets.length - 1]);
    expect(p.go).toHaveBeenCalledWith('presets');
  });

  it('warns of fonts the presets name that the card lacks, with a way to copy them', async () => {
    cardState.check = cardCheckValue({ cardCheck: { source: 'saber', fonts: ['common', 'Graflex'] } });
    const p = page();
    await advance(100);
    const w = missingFontWarning(p.m!.presets, ['common', 'Graflex'])!;
    expect(text()).toContain(w.text);
    await press(btn(/Copy them onto the card/));
    expect(p.go).toHaveBeenCalledWith('card');
  });
});

describe('staged presets', () => {
  const staged = (o: Partial<NonNullable<SaberConfigModel['presetsFrom']>> = {}) => saberModel({ presetsFrom: { name: 'Bank', at: '2026-11-20T10:00:00.000Z', ...o } });

  it('says the staged presets replace the saber\'s once the new firmware is on', async () => {
    page({ model: staged(), c: connected({ info: { presets: [1, 2, 3, 4].map((i) => ({ name: `P${i}`, font: 'Old;common', track: '', styles: [], variation: 0 })) } }) });
    await advance(100);
    expect(text()).toContain('The staged presets replace the 4 on the saber once the new firmware is on and checked');
  });

  it('puts staged presets the firmware already carries on a connected saber', async () => {
    const m = staged();
    const c = connected({ saber: { firmware: { hash: 'f', os: 'v8.10', at: '2026-11-21T10:00:00.000Z', looks: [], presets: m.presets.map((x) => ({ name: x.name, looks: [] })) } } });
    const held = deferred<boolean>();
    c.restartSaber.mockReturnValue(held.promise);
    const p = page({ model: m, c });
    await advance(100);
    await press(btn(/Use the staged presets/));
    expect(text()).toContain('Putting them on…');
    expect(p.api.snapshots.save).toHaveBeenCalled();
    await act(async () => { held.resolve(false); });
    await advance(100);
    expect(text()).not.toContain('Putting them on…');
  });

  it('asks to connect the saber to put them on when it is unplugged', async () => {
    const m = staged();
    const saber = saberRecord({ name: 'Nihilus', firmware: { hash: 'f', os: 'v8.10', at: '2026-11-21T10:00:00.000Z', looks: [], presets: m.presets.map((x) => ({ name: x.name, looks: [] })) } });
    const bb = buildBoard({ status: 'idle', saber: null, library: [saber] });
    page({ model: m, board: bb.board, saber, ws: { live: false } });
    await advance(100);
    expect(text()).toContain('Connect the saber to put them on.');
    expect(qbtn(/Use the staged presets/)).toBeNull();
  });

  it('says the saber changed since the list was made, with a way to bring the changes in', async () => {
    const m = staged({ base: [{ name: 'Old', font: 'Old;common' }, { name: 'Gone', font: 'Gone;common' }] });
    const p = page({ model: m });
    await advance(100);
    expect(text()).toMatch(/Nihilus has changed since your preset list was made: 1 preset differs/);
    await press(btn(/Bring them in on Presets/));
    expect(p.go).toHaveBeenCalledWith('presets');
  });
});

// ---------------------------------------------------------------- 25. During the tour

describe('during the tour', () => {
  function tourPage(status = toolchain()) {
    const f = fakeBuildApi({ status });
    f.api.build.run.mockRejectedValue(remoteError('build:run', TOUR_REFUSAL));
    f.api.toolchain.install.mockRejectedValue(remoteError('toolchain:install', TOUR_REFUSAL));
    const board = tourBoard({ library: [], refreshLibrary: vi.fn(async () => {}), isPresetBlockEnd: () => false } as unknown as Parameters<typeof tourBoard>[0]);
    const ws = workspace(EXAMPLE_SABER, EXAMPLE_SABER.model!, { info: EXAMPLE_INFO, live: true });
    render(<Build ws={ws} board={board} go={vi.fn()} />);
    return { api: f.api, ws };
  }

  it('shows the refusal when Build is pressed, and writes nothing', async () => {
    const { api, ws } = tourPage();
    await advance(100);
    await press(btn(/^Build firmware/));
    expect(screen.getByText(`Could not build: ${TOUR_REFUSAL}`)).toBeTruthy();
    expect(api.flash.write).not.toHaveBeenCalled();
    expect(ws.saveModel).not.toHaveBeenCalled();
  });

  it('shows the refusal when the compiler download is pressed', async () => {
    const { api } = tourPage(noToolchain());
    await advance(100);
    await press(btn(/Download and install/));
    expect(text()).toContain(TOUR_REFUSAL);
    expect(api.flash.write).not.toHaveBeenCalled();
  });
});
