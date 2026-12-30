// @vitest-environment jsdom
// Updates: the hook that follows main's update state and checks by itself, the sidebar chip, and the About panel.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { UpdateChip, UpdatesPanel, useUpdates, type UpdatesView } from '../../src/renderer/src/Updates';
import { BY_HAND_NOTE, CHECK_EVERY_MS, CHECK_ON_START_KEY, FIRST_CHECK_MS, actionLabel, actionsFor, chipText, initialState, networkNote, nextCheckIn, statusText, type UpdateState } from '../../src/shared/updates';

const state = vi.fn();
const check = vi.fn();
const download = vi.fn();
const install = vi.fn();
const openPage = vi.fn();
const unsubscribe = vi.fn();
let push: (s: UpdateState) => void = () => undefined;

const base = (): UpdateState => initialState('1.0.0', true);
const at = (patch: Partial<UpdateState>): UpdateState => ({ ...base(), ...patch });
const checked = (): UpdateState => at({ phase: 'latest', checkedAt: '2026-12-01T10:00:00.000Z' });

function install_(withApi = true) {
  (window as unknown as { hiltwright: unknown }).hiltwright = {
    appVersion: '1.0.0',
    ...(withApi ? { updates: { state, check, download, openPage, install, onChange: (cb: (s: UpdateState) => void) => { push = cb; return unsubscribe; } } } : {}),
  };
}

beforeEach(() => {
  localStorage.clear();
  state.mockReset().mockResolvedValue(base());
  check.mockReset().mockResolvedValue(checked());
  download.mockReset().mockResolvedValue(base());
  install.mockReset().mockResolvedValue({ ok: true, text: '' });
  openPage.mockReset().mockResolvedValue({ ok: true, text: '' });
  unsubscribe.mockReset();
  install_();
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

type Opts = Parameters<typeof useUpdates>[0];
const proceedAtOnce: Opts['beforeRestart'] = (go) => go();
function hook(over: Partial<Opts> = {}) {
  return renderHook(() => useUpdates({ tourOn: false, cardShared: false, beforeRestart: proceedAtOnce, ...over }));
}
/** Let pending promises, and then timers up to `ms`, run. */
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

describe('following main\'s state', () => {
  it('starts from this copy\'s version, then takes the state main has', async () => {
    const found = at({ phase: 'available', version: '1.2.0' });
    state.mockResolvedValue(found);
    const { result } = hook();
    expect(result.current.state.current).toBe('1.0.0');
    await settle();
    expect(result.current.state).toEqual(found);
  });

  it('takes every state main pushes', async () => {
    const { result } = hook();
    await settle();
    act(() => push(at({ phase: 'downloading', version: '1.2.0', percent: 40 })));
    expect(result.current.state.percent).toBe(40);
    act(() => push(at({ phase: 'ready', version: '1.2.0', percent: 100 })));
    expect(result.current.state.phase).toBe('ready');
  });

  it('stops listening when it unmounts', async () => {
    const { unmount } = hook();
    await settle();
    expect(unsubscribe).not.toHaveBeenCalled();
    unmount();
    expect(unsubscribe).toHaveBeenCalled();
  });

  it('copes with an app that has no updates', async () => {
    install_(false);
    const { result } = hook();
    await settle();
    expect(result.current.state.current).toBe('1.0.0');
    await act(async () => { result.current.run('check'); });
    expect(check).not.toHaveBeenCalled();
  });
});

describe('checking by itself', () => {
  it('asks for a check, not as the owner\'s own request, after the first wait', async () => {
    vi.useFakeTimers();
    hook();
    await settle();
    const wait = nextCheckIn({ on: true, phase: 'idle', checkedBefore: false })!;
    expect(wait).toBe(FIRST_CHECK_MS);
    await advance(wait - 1);
    expect(check).not.toHaveBeenCalled();
    await advance(1);
    expect(check).toHaveBeenCalledWith(false);
    expect(check).toHaveBeenCalledTimes(1);
  });

  it('waits the longer time once it has checked before', async () => {
    vi.useFakeTimers();
    state.mockResolvedValue(checked());
    hook();
    await settle();
    const wait = nextCheckIn({ on: true, phase: 'latest', checkedBefore: true })!;
    expect(wait).toBe(CHECK_EVERY_MS);
    await advance(FIRST_CHECK_MS * 2);
    expect(check).not.toHaveBeenCalled();
    await advance(wait - FIRST_CHECK_MS * 2);
    expect(check).toHaveBeenCalledWith(false);
  });

  it('never checks while the guided tour runs', async () => {
    vi.useFakeTimers();
    hook({ tourOn: true });
    await settle();
    await advance(CHECK_EVERY_MS * 2);
    expect(check).not.toHaveBeenCalled();
  });

  it('never checks when checking by itself is off', async () => {
    vi.useFakeTimers();
    localStorage.setItem(CHECK_ON_START_KEY, '0');
    const { result } = hook();
    await settle();
    expect(result.current.auto).toBe(false);
    await advance(CHECK_EVERY_MS * 2);
    expect(check).not.toHaveBeenCalled();
  });

  it('never checks in a copy that is not installed', async () => {
    vi.useFakeTimers();
    state.mockResolvedValue(initialState('1.0.0', false));
    hook();
    await settle();
    await advance(CHECK_EVERY_MS * 2);
    expect(check).not.toHaveBeenCalled();
  });

  it('stops waiting once it is switched off', async () => {
    vi.useFakeTimers();
    const { result } = hook();
    await settle();
    await advance(FIRST_CHECK_MS - 1000);
    act(() => result.current.setAuto(false));
    await advance(CHECK_EVERY_MS);
    expect(check).not.toHaveBeenCalled();
  });

  it('is on unless the owner turned it off, and remembers the choice', async () => {
    const { result } = hook();
    await settle();
    expect(result.current.auto).toBe(true);
    act(() => result.current.setAuto(false));
    expect(result.current.auto).toBe(false);
    expect(localStorage.getItem(CHECK_ON_START_KEY)).toBe('0');
    act(() => result.current.setAuto(true));
    expect(result.current.auto).toBe(true);
    expect(localStorage.getItem(CHECK_ON_START_KEY)).toBe('1');
  });
});

describe('what the owner presses', () => {
  it('"check" asks for a check as the owner\'s own request', async () => {
    const { result } = hook();
    await settle();
    await act(async () => { result.current.run('check'); });
    expect(check).toHaveBeenCalledWith(true);
  });

  it('"download" downloads', async () => {
    state.mockResolvedValue(at({ phase: 'available', version: '1.2.0' }));
    const { result } = hook();
    await settle();
    await act(async () => { result.current.run('download'); });
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('"install" asks before restarting, and only installs once told to go on', async () => {
    state.mockResolvedValue(at({ phase: 'ready', version: '1.2.0', percent: 100 }));
    let proceed: () => void = () => undefined;
    const beforeRestart = vi.fn((go: () => void) => { proceed = go; });
    const { result } = hook({ beforeRestart, cardShared: true });
    await settle();
    await act(async () => { result.current.run('restart'); });
    expect(beforeRestart).toHaveBeenCalledTimes(1);
    expect(install).not.toHaveBeenCalled();
    await act(async () => { proceed(); });
    expect(install).toHaveBeenCalledTimes(1);
    const facts = install.mock.calls[0][0];
    expect(facts.cardShared).toBe(true);
    expect(Array.isArray(facts.work)).toBe(true);
  });

  it('does not install when the page does not let it go on', async () => {
    state.mockResolvedValue(at({ phase: 'ready', version: '1.2.0', percent: 100 }));
    const { result } = hook({ beforeRestart: () => undefined });
    await settle();
    await act(async () => { result.current.run('restart'); });
    expect(install).not.toHaveBeenCalled();
  });

  it('keeps what main said when it refuses to restart, until the phase moves on', async () => {
    state.mockResolvedValue(at({ phase: 'ready', version: '1.2.0', percent: 100 }));
    install.mockResolvedValue({ ok: false, text: 'Wait for the build to finish, then restart to update.' });
    const { result } = hook();
    await settle();
    expect(result.current.refused).toBeFalsy();
    await act(async () => { result.current.run('restart'); });
    expect(result.current.refused).toBe('Wait for the build to finish, then restart to update.');
    act(() => push(at({ phase: 'failed', failedAt: 'install', error: 'it broke', version: '1.2.0' })));
    expect(result.current.refused).toBeFalsy();
  });

  it('keeps the refusal while the phase is still "ready"', async () => {
    state.mockResolvedValue(at({ phase: 'ready', version: '1.2.0', percent: 100 }));
    install.mockResolvedValue({ ok: false, text: 'Wait for the copy to the card to finish, then restart to update.' });
    const { result } = hook();
    await settle();
    await act(async () => { result.current.run('restart'); });
    act(() => push(at({ phase: 'ready', version: '1.2.0', percent: 100 })));
    expect(result.current.refused).toContain('copy to the card');
  });

  it('says why when the restart throws, without Electron\'s prefix', async () => {
    state.mockResolvedValue(at({ phase: 'ready', version: '1.2.0', percent: 100 }));
    install.mockRejectedValue(new Error("Error invoking remote method 'updates:install': Error: the installer has gone"));
    const { result } = hook();
    await settle();
    await act(async () => { result.current.run('restart'); });
    expect(result.current.refused).toContain('the installer has gone');
    expect(result.current.refused).not.toContain('Error invoking');
  });

  it('"page" opens the download page, without asking about unsaved work, since Hiltwright stays open', async () => {
    state.mockResolvedValue(at({ phase: 'available', version: '1.2.0', byHand: true }));
    const beforeRestart = vi.fn();
    const { result } = hook({ beforeRestart });
    await settle();
    await act(async () => { result.current.run('page'); });
    expect(openPage).toHaveBeenCalledTimes(1);
    expect(beforeRestart).not.toHaveBeenCalled();
    expect(result.current.refused).toBeNull();
    openPage.mockResolvedValue({ ok: false, text: 'The download page did not open. In your browser, go to https://example.test' });
    await act(async () => { result.current.run('page'); });
    expect(result.current.refused).toContain('go to https://example.test');
  });

  it('does nothing while the guided tour runs', async () => {
    const { result } = hook({ tourOn: true });
    await settle();
    await act(async () => { result.current.run('check'); result.current.run('download'); result.current.run('page'); result.current.run('restart'); });
    expect(openPage).not.toHaveBeenCalled();
    expect(check).not.toHaveBeenCalled();
    expect(download).not.toHaveBeenCalled();
    expect(install).not.toHaveBeenCalled();
  });
});

function view(s: UpdateState, over: Partial<UpdatesView> = {}): UpdatesView {
  return { state: s, auto: true, setAuto: vi.fn(), run: vi.fn(), refused: null, ...over } as UpdatesView;
}

describe('UpdateChip', () => {
  it('renders nothing when there is nothing to say', () => {
    const s = at({ phase: 'latest' });
    expect(chipText(s) ?? '').toBe('');
    const { container } = render(<UpdateChip view={view(s)} onOpen={() => undefined} />);
    expect(container.firstChild).toBeNull();
  });

  it.each([
    at({ phase: 'downloading', version: '1.2.0', percent: 30 }),
    at({ phase: 'failed', failedAt: 'download', error: 'x' }),
  ])('is a button with the chip\'s words for the $phase state, and opens the About page when pressed', async (s) => {
    const onOpen = vi.fn();
    const v = view(s);
    render(<UpdateChip view={v} onOpen={onOpen} />);
    const button = screen.getByRole('button');
    expect(button.textContent).toContain(chipText(s)!);
    await userEvent.click(button);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(v.run).not.toHaveBeenCalled();
  });

  it.each([
    [at({ phase: 'available', version: '1.2.0' }), 'download'],
    [at({ phase: 'available', version: '1.2.0', byHand: true }), 'page'],
    [at({ phase: 'ready', version: '1.2.0', percent: 100 }), 'restart'],
  ] as const)('does the update itself when pressed: %s.phase runs %s, without opening About', async (s, action) => {
    const onOpen = vi.fn();
    const v = view(s);
    render(<UpdateChip view={v} onOpen={onOpen} />);
    const button = screen.getByRole('button');
    expect(button.textContent).toContain(chipText(s)!);
    await userEvent.click(button);
    expect(v.run).toHaveBeenCalledWith(action);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('opens About, saying why, when a restart was refused', async () => {
    const onOpen = vi.fn();
    const v = view(at({ phase: 'ready', version: '1.2.0', percent: 100 }), { refused: 'Wait for the build to finish, then restart to update.' });
    render(<UpdateChip view={v} onOpen={onOpen} />);
    const button = screen.getByRole('button');
    expect(button.getAttribute('title')).toContain('Wait for the build to finish');
    await userEvent.click(button);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(v.run).not.toHaveBeenCalled();
  });
});

describe('UpdatesPanel', () => {
  it.each([
    at({ phase: 'idle' }),
    at({ phase: 'checking' }),
    at({ phase: 'latest' }),
    at({ phase: 'offline' }),
    at({ phase: 'available', version: '1.2.0' }),
    at({ phase: 'ready', version: '1.2.0', percent: 100 }),
    at({ phase: 'failed', failedAt: 'check', error: 'something went wrong.' }),
    at({ phase: 'off' }),
  ])('says $phase in the words of statusText', (s) => {
    render(<UpdatesPanel view={view(s)} />);
    expect(screen.getByText(statusText(s))).toBeTruthy();
  });

  it('shows download progress while downloading, and not otherwise', () => {
    const downloading = at({ phase: 'downloading', version: '1.2.0', percent: 42 });
    const { unmount } = render(<UpdatesPanel view={view(downloading)} />);
    const bar = screen.getByRole('progressbar', { name: 'Download progress' });
    expect(Number(bar.getAttribute('aria-valuenow'))).toBe(42);
    unmount();
    render(<UpdatesPanel view={view(at({ phase: 'available', version: '1.2.0' }))} />);
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it.each([
    at({ phase: 'idle' }),
    at({ phase: 'available', version: '1.2.0' }),
    at({ phase: 'ready', version: '1.2.0', percent: 100 }),
    at({ phase: 'failed', failedAt: 'download', error: 'x', version: '1.2.0' }),
    at({ phase: 'checking' }),
    at({ phase: 'downloading', version: '1.2.0', percent: 5 }),
  ])('has one button for each action of the $phase state', (s) => {
    render(<UpdatesPanel view={view(s)} />);
    const labels = actionsFor(s).map((a) => actionLabel(a, s));
    // The settings switch is a switch, not a button.
    expect(screen.queryAllByRole('button').map((b) => b.textContent?.trim())).toEqual(labels);
  });

  it('runs the action of the button pressed', async () => {
    const run = vi.fn();
    const s = at({ phase: 'available', version: '1.2.0' });
    render(<UpdatesPanel view={view(s, { run })} />);
    await userEvent.click(screen.getByRole('button', { name: 'Download version 1.2.0' }));
    expect(run).toHaveBeenLastCalledWith('download');
    await userEvent.click(screen.getByRole('button', { name: 'Check now' }));
    expect(run).toHaveBeenLastCalledWith('check');
  });

  it('restarts to update, through the hook, when the restart button is pressed', async () => {
    state.mockResolvedValue(at({ phase: 'ready', version: '1.2.0', percent: 100 }));
    const beforeRestart = vi.fn((go: () => void) => go());
    function Both() {
      const v = useUpdates({ tourOn: false, cardShared: false, beforeRestart });
      return <UpdatesPanel view={v} />;
    }
    render(<Both />);
    await userEvent.click(await screen.findByRole('button', { name: 'Restart to update' }));
    expect(beforeRestart).toHaveBeenCalledTimes(1);
    expect(install).toHaveBeenCalledTimes(1);
  });

  it('on a Mac, has the download page and what to do with the download', async () => {
    const run = vi.fn();
    const s = at({ phase: 'available', version: '1.2.0', byHand: true });
    const { unmount } = render(<UpdatesPanel view={view(s, { run })} />);
    expect(screen.getByText('Version 1.2.0 is available.')).toBeTruthy();
    expect(screen.getByText(BY_HAND_NOTE)).toBeTruthy();
    expect(screen.getByText(networkNote(true))).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Download/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Open the download page' }));
    expect(run).toHaveBeenLastCalledWith('page');
    unmount();
    // Nothing to put in place until a version is found, and never on Windows.
    render(<UpdatesPanel view={view(at({ phase: 'latest', byHand: true }))} />);
    render(<UpdatesPanel view={view(at({ phase: 'available', version: '1.2.0' }))} />);
    expect(screen.queryByText(BY_HAND_NOTE)).toBeNull();
  });

  it('shows the refusal as an alert, and no alert without one', () => {
    const s = at({ phase: 'ready', version: '1.2.0', percent: 100 });
    const { unmount } = render(<UpdatesPanel view={view(s, { refused: 'Wait for the build to finish, then restart to update.' })} />);
    expect(screen.getByRole('alert').textContent).toContain('Wait for the build to finish');
    unmount();
    render(<UpdatesPanel view={view(s)} />);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('has a switch for checking when Hiltwright starts, showing and setting the choice', async () => {
    const setAuto = vi.fn();
    const { unmount } = render(<UpdatesPanel view={view(at({ phase: 'idle' }), { auto: true, setAuto })} />);
    const on = screen.getByRole('switch', { name: 'Check for updates when Hiltwright starts' });
    expect((on as HTMLInputElement).checked || on.getAttribute('aria-checked') === 'true').toBe(true);
    await userEvent.click(on);
    expect(setAuto).toHaveBeenLastCalledWith(false);
    unmount();
    render(<UpdatesPanel view={view(at({ phase: 'idle' }), { auto: false, setAuto })} />);
    const off = screen.getByRole('switch', { name: 'Check for updates when Hiltwright starts' });
    expect((off as HTMLInputElement).checked || off.getAttribute('aria-checked') === 'true').toBe(false);
    await userEvent.click(off);
    expect(setAuto).toHaveBeenLastCalledWith(true);
  });
});
