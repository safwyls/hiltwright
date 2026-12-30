// @vitest-environment jsdom
// Settings: its tabs, the theme, favourite fonts first, updates, and the page's lock while the guided tour runs.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SETTINGS_TAB_KEY, Settings } from '../../src/renderer/src/Settings';
import type { UpdatesView } from '../../src/renderer/src/Updates';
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

const tabs = () => screen.getAllByRole('tab').map((t) => t.textContent);
const openTab = (name: string) => userEvent.setup({ delay: null }).click(screen.getByRole('tab', { name }));

describe('tabs', () => {
  it('shows one subject at a time, starting with Appearance', async () => {
    render(<Settings touring={false} />);
    expect(tabs()).toEqual(['Appearance', 'Fonts', 'Updates']);
    expect(screen.getByRole('tab', { selected: true }).textContent).toBe('Appearance');
    expect(screen.getAllByRole('radio')).toHaveLength(THEMES.length);
    expect(screen.queryAllByRole('switch')).toHaveLength(0);
    await openTab('Updates');
    expect(screen.getByRole('tabpanel', { name: 'Updates' })).toBeTruthy();
    expect(screen.getAllByRole('tabpanel')).toHaveLength(1);
    expect(betaSwitch()).toBeTruthy();
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
  });

  it('comes back to the tab that was open last, also when the page is drawn afresh', async () => {
    const { unmount } = render(<Settings touring={false} />);
    await openTab('Fonts');
    unmount();
    render(<Settings touring={false} />);
    expect(favSwitch()).toBeTruthy();
  });

  it('starts from Appearance in the tour, and leaves the tab remembered alone', async () => {
    localStorage.setItem(SETTINGS_TAB_KEY, 'updates');
    render(<Settings touring />);
    expect(screen.getAllByRole('radio').length).toBeGreaterThan(1);
    await openTab('Fonts');
    expect(localStorage.getItem(SETTINGS_TAB_KEY)).toBe('updates');
  });

  it('falls back to Appearance when the tab remembered is not there', () => {
    install(false); localStorage.setItem(SETTINGS_TAB_KEY, 'updates');
    render(<Settings touring={false} />);
    expect(tabs()).toEqual(['Appearance', 'Fonts']);
    expect(screen.getAllByRole('radio').length).toBeGreaterThan(1);
  });
});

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
  beforeEach(() => localStorage.setItem(SETTINGS_TAB_KEY, 'fonts'));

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
  beforeEach(() => localStorage.setItem(SETTINGS_TAB_KEY, 'updates'));

  it('has the choice About shows as well, to check when Hiltwright starts', async () => {
    const setAuto = vi.fn();
    const view: UpdatesView = { state: idle(), auto: true, setAuto, run: vi.fn(), refused: null };
    const { rerender } = render(<Settings touring={false} checks={view} />);
    const start = () => screen.getByRole('switch', { name: 'Check for updates when Hiltwright starts' });
    expect(checked(start())).toBe(true);
    await userEvent.setup({ delay: null }).click(start());
    expect(setAuto).toHaveBeenCalledWith(false);
    rerender(<Settings touring={false} checks={{ ...view, auto: false }} />);
    expect(checked(start())).toBe(false);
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
  it('disables every choice, and says nothing is saved while the tour runs', async () => {
    render(<Settings touring checks={{ state: idle(), auto: true, setAuto: vi.fn(), run: vi.fn(), refused: null }} />);
    for (const r of screen.getAllByRole('radio')) expect((r as HTMLInputElement).disabled).toBe(true);
    expect(document.body.textContent).toMatch(/nothing is saved/i);
    for (const [name, count] of [['Fonts', 1], ['Updates', 2]] as const) {
      await openTab(name);
      const switches = screen.getAllByRole('switch');
      expect(switches).toHaveLength(count);
      for (const s of switches) expect((s as HTMLInputElement).disabled || s.getAttribute('aria-disabled') === 'true').toBe(true);
    }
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
    await openTab('Fonts');
    await user.click(favSwitch());
    expect(favouritesFirst()).toBe(false);
  });

  it('has no tour note outside the tour', () => {
    render(<Settings touring={false} />);
    expect(document.body.textContent).not.toMatch(/nothing is saved/i);
  });
});
