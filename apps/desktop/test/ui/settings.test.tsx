// @vitest-environment jsdom
// Settings: the theme, favourite fonts first, beta updates, and the page's lock while the guided tour runs.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Settings } from '../../src/renderer/src/Settings';
import { THEMES } from '../../src/shared/themes';
import { CHECK_ON_START_KEY, initialState, type UpdateState } from '../../src/shared/updates';
import { FAVOURITES_FIRST_KEY, favouritesFirst } from '../../src/renderer/src/favouritesFirst';

const themeSet = vi.fn();
const beta = vi.fn();
const setBeta = vi.fn();
const check = vi.fn();

function install(withUpdates = true) {
  (window as unknown as { hiltwright: unknown }).hiltwright = {
    appVersion: '1.0.0',
    theme: { initial: 'station', set: themeSet },
    ...(withUpdates ? { updates: { beta, setBeta, check, state: vi.fn().mockResolvedValue(initialState('1.0.0', true)), onChange: vi.fn(() => () => undefined) } } : {}),
  };
}

const idle = (): UpdateState => initialState('1.0.0', true);
const betaSwitch = () => screen.getByRole('switch', { name: /Get beta updates/i });
const favSwitch = () => screen.getByRole('switch', { name: /Show favourite fonts first/i });

beforeEach(() => {
  localStorage.clear();
  document.documentElement.dataset.theme = 'station';
  themeSet.mockReset().mockImplementation(async (id: string) => id);
  beta.mockReset().mockResolvedValue(false);
  setBeta.mockReset().mockResolvedValue(idle());
  check.mockReset().mockResolvedValue(idle());
  install();
});
afterEach(cleanup);

const checked = (el: HTMLElement) => (el as HTMLInputElement).checked || el.getAttribute('aria-checked') === 'true';

describe('theme', () => {
  it('is a radio group "Theme" with one radio per theme, the current one checked', () => {
    document.documentElement.dataset.theme = 'hull';
    render(<Settings touring={false} />);
    const group = screen.getByRole('radiogroup', { name: 'Theme' });
    const radios = within(group).getAllByRole('radio');
    expect(radios).toHaveLength(THEMES.length);
    for (const t of THEMES) expect(within(group).getByRole('radio', { name: new RegExp(t.name) })).toBeTruthy();
    expect(radios.filter(checked).map((r) => r.getAttribute('aria-label') ?? r.closest('label')?.textContent ?? '')).toHaveLength(1);
    expect(checked(within(group).getByRole('radio', { name: new RegExp(THEMES.find((t) => t.id === 'hull')!.name) }))).toBe(true);
  });

  it('shows the default theme as current when none was chosen', () => {
    delete document.documentElement.dataset.theme;
    render(<Settings touring={false} />);
    expect(checked(screen.getByRole('radio', { name: new RegExp(THEMES[0].name) }))).toBe(true);
  });

  it('saves a chosen theme through the app, shows it, and checks it', async () => {
    const user = userEvent.setup();
    render(<Settings touring={false} />);
    await user.click(screen.getByRole('radio', { name: /Hoth/ }));
    expect(themeSet).toHaveBeenCalledWith('hoth');
    await waitFor(() => expect(checked(screen.getByRole('radio', { name: /Hoth/ }))).toBe(true));
    expect(checked(screen.getByRole('radio', { name: new RegExp(THEMES[0].name) }))).toBe(false);
    expect(document.documentElement.dataset.theme).toBe('hoth');
  });

  it('still shows a theme that could not be saved', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    themeSet.mockRejectedValue(new Error('disk full'));
    const user = userEvent.setup();
    render(<Settings touring={false} />);
    await user.click(screen.getByRole('radio', { name: /Hoth/ }));
    await waitFor(() => expect(checked(screen.getByRole('radio', { name: /Hoth/ }))).toBe(true));
    expect(document.documentElement.dataset.theme).toBe('hoth');
    error.mockRestore();
  });
});

describe('favourite fonts first', () => {
  it('reflects the setting', () => {
    localStorage.setItem(FAVOURITES_FIRST_KEY, '1');
    render(<Settings touring={false} />);
    expect(checked(favSwitch())).toBe(true);
  });

  it('is off by default, and turns on and off with a press', async () => {
    const user = userEvent.setup();
    render(<Settings touring={false} />);
    expect(checked(favSwitch())).toBe(false);
    await user.click(favSwitch());
    expect(favouritesFirst()).toBe(true);
    expect(checked(favSwitch())).toBe(true);
    await user.click(favSwitch());
    expect(favouritesFirst()).toBe(false);
    expect(checked(favSwitch())).toBe(false);
  });
});

describe('updates', () => {
  it('has no updates section when the app has no updates (the website)', () => {
    install(false);
    render(<Settings touring={false} />);
    expect(screen.queryByRole('switch', { name: /beta/i })).toBeNull();
    expect(favSwitch()).toBeTruthy();
  });

  it('keeps the beta switch disabled until the app says what it is, then shows it', async () => {
    let answer!: (v: boolean) => void;
    beta.mockReturnValue(new Promise<boolean>((r) => { answer = r; }));
    render(<Settings touring={false} />);
    expect((betaSwitch() as HTMLInputElement).disabled || betaSwitch().getAttribute('aria-disabled') === 'true').toBe(true);
    await act(async () => { answer(true); });
    await waitFor(() => expect((betaSwitch() as HTMLInputElement).disabled).toBe(false));
    expect(checked(betaSwitch())).toBe(true);
  });

  it('turns betas on through the app', async () => {
    const user = userEvent.setup();
    render(<Settings touring={false} />);
    await waitFor(() => expect((betaSwitch() as HTMLInputElement).disabled).toBe(false));
    await user.click(betaSwitch());
    expect(setBeta).toHaveBeenCalledWith(true);
    await waitFor(() => expect(checked(betaSwitch())).toBe(true));
  });

  it('turns betas off through the app', async () => {
    beta.mockResolvedValue(true);
    const user = userEvent.setup();
    render(<Settings touring={false} />);
    await waitFor(() => expect(checked(betaSwitch())).toBe(true));
    await user.click(betaSwitch());
    expect(setBeta).toHaveBeenCalledWith(false);
  });

  it('checks for updates straight after a change when checks on start are on and nothing was checked yet', async () => {
    const user = userEvent.setup();
    render(<Settings touring={false} />);
    await waitFor(() => expect((betaSwitch() as HTMLInputElement).disabled).toBe(false));
    await user.click(betaSwitch());
    await waitFor(() => expect(check).toHaveBeenCalledWith(false));
  });

  it('does not check straight after a change when checks on start are off', async () => {
    localStorage.setItem(CHECK_ON_START_KEY, '0');
    const user = userEvent.setup();
    render(<Settings touring={false} />);
    await waitFor(() => expect((betaSwitch() as HTMLInputElement).disabled).toBe(false));
    await user.click(betaSwitch());
    await waitFor(() => expect(setBeta).toHaveBeenCalled());
    await act(async () => { await Promise.resolve(); });
    expect(check).not.toHaveBeenCalled();
  });

  it('does not check when the state it gets back is not idle', async () => {
    setBeta.mockResolvedValue({ ...idle(), phase: 'ready', version: '1.1.0', percent: 100 } satisfies UpdateState);
    const user = userEvent.setup();
    render(<Settings touring={false} />);
    await waitFor(() => expect((betaSwitch() as HTMLInputElement).disabled).toBe(false));
    await user.click(betaSwitch());
    await waitFor(() => expect(setBeta).toHaveBeenCalled());
    await act(async () => { await Promise.resolve(); });
    expect(check).not.toHaveBeenCalled();
  });

  it('leaves the switch as it was and says why when the change is refused', async () => {
    setBeta.mockRejectedValue(new Error('Error invoking remote method \'updates:setBeta\': Error: the settings file is read-only'));
    const user = userEvent.setup();
    render(<Settings touring={false} />);
    await waitFor(() => expect((betaSwitch() as HTMLInputElement).disabled).toBe(false));
    await user.click(betaSwitch());
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Not saved: ');
    expect(alert.textContent).toContain('the settings file is read-only');
    expect(checked(betaSwitch())).toBe(false);
    expect(check).not.toHaveBeenCalled();
  });
});

describe('during the guided tour', () => {
  it('disables every choice, and says nothing is saved while the tour runs', () => {
    render(<Settings touring />);
    for (const r of screen.getAllByRole('radio')) expect((r as HTMLInputElement).disabled).toBe(true);
    for (const s of screen.getAllByRole('switch')) expect((s as HTMLInputElement).disabled || s.getAttribute('aria-disabled') === 'true').toBe(true);
    expect(document.body.textContent).toMatch(/nothing is saved/i);
  });

  it('does not change the theme when a theme is pressed', async () => {
    const user = userEvent.setup();
    render(<Settings touring />);
    await user.click(screen.getByRole('radio', { name: /Hoth/ }));
    expect(themeSet).not.toHaveBeenCalled();
    expect(document.documentElement.dataset.theme).toBe('station');
  });

  it('does not change the favourites setting when it is pressed', async () => {
    const user = userEvent.setup();
    render(<Settings touring />);
    await user.click(favSwitch());
    expect(favouritesFirst()).toBe(false);
  });

  it('has no tour note outside the tour', () => {
    render(<Settings touring={false} />);
    expect(document.body.textContent).not.toMatch(/nothing is saved/i);
  });
});
