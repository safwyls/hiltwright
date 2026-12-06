// @vitest-environment jsdom
// The small screens: the Controls page's live saber settings and effects, About (version, licence, source, updates),
// the hilt, crystal and blade drawings, and the note that says what a style preview leaves out.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { approximateWords, STARTER_LOOKS, type EvalReport, type LookDef } from '@hiltwright/core';
import { SaberControls } from '../../src/renderer/src/Controls';
import { About } from '../../src/renderer/src/About';
import { BladeBar, Crystal, Hilt } from '../../src/renderer/src/Saber';
import { LookPreviewNote, PreviewNote, previewNoteText } from '../../src/renderer/src/PreviewNote';
import type { UpdatesView } from '../../src/renderer/src/Updates';
import { initialState } from '../../src/shared/updates';
import { LICENCE_NAME, STYLE_STATEMENT, sourceUrl } from '../../src/shared/about';
import { friendly } from '../../src/renderer/src/treeWords';
import { boardInfo, deferred, fakeBoard, remoteError, saberRecord, sent } from './cardTestFakes';

afterEach(() => { cleanup(); vi.useRealTimers(); });

/** Let pending promises, then timers up to `ms`, run, in small steps so React commits between them. */
const advance = async (ms = 0) => {
  let left = ms;
  do { const step = Math.min(left, 20); await act(async () => { await vi.advanceTimersByTimeAsync(step); }); left -= step; } while (left > 0);
};
/** A click, then let what it started run (user-event's own waits stall under fake timers here). */
const press = async (el: Element) => { await act(async () => { fireEvent.click(el); }); await advance(0); };

// ---------------------------------------------------------------- Controls

const READS = ['get_volume', 'get_blade_dimming', 'get_clash_threshold', 'get_on'];

/**
 * A connected saber that answers the settings commands from `values` and keeps what a set_ command sets, so a read
 * back gives the new value. A value of null answers nothing; 'throw' makes the send fail.
 */
function settingsBoard(values: Partial<Record<string, string | null>> = {}, o: { shared?: boolean } = {}) {
  const v: Record<string, string | null> = { get_volume: '1800', get_blade_dimming: '16384', get_clash_threshold: '3.5', get_on: '0', ...values };
  const saber = saberRecord({ name: 'Nihilus' });
  const send = async (command: string) => {
    const m = /^set_(volume|blade_dimming|clash_threshold) (.+)$/.exec(command);
    if (m) { v[`get_${m[1]}`] = m[2]; return { lines: [] }; }
    if (command === 'on') { v.get_on = '1'; return { lines: [] }; }
    if (command === 'off') { v.get_on = '0'; return { lines: [] }; }
    const a = v[command];
    if (a === 'throw') throw new Error('the link went away');
    return { lines: a == null ? [] : [a] };
  };
  return fakeBoard({ status: 'connected', saber, info: boardInfo(), card: { shared: !!o.shared, root: o.shared ? 'E:\\' : null }, send });
}

const slider = (name: string) => screen.queryByRole('slider', { name: new RegExp(`^${name}`) });

describe('Controls, unplugged', () => {
  it('says to connect a saber, with Read again disabled and no effects or sliders', () => {
    const { board, send } = fakeBoard({ status: 'idle' });
    render(<SaberControls board={board} />);
    const region = screen.getByRole('region', { name: 'Saber settings' });
    expect(within(region).getByText('Connect a saber to change its settings.')).toBeTruthy();
    expect((screen.getByRole('button', { name: /Read again/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryAllByRole('slider')).toHaveLength(0);
    for (const e of ['Ignite', 'Retract', 'Clash', 'Blast', 'Force', 'Stab']) expect(screen.queryByRole('button', { name: new RegExp(`^${e}`) })).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });
});

describe('Controls, reading', () => {
  beforeEach(() => { vi.useFakeTimers(); });

  it('asks for volume, blade dimming, clash threshold and blade state in that order, each with a 400 ms idle', async () => {
    const { board, send } = settingsBoard();
    render(<SaberControls board={board} />);
    await advance(10);
    expect(sent(send).slice(0, 4)).toEqual(READS);
    for (let i = 0; i < 4; i++) expect((send.mock.calls[i] as unknown[])[1]).toEqual({ idleMs: 400 });
  });

  it("says it is reading the saber's settings while the answers are awaited", async () => {
    const held = deferred<{ lines: string[] }>();
    const saber = saberRecord();
    const { board } = fakeBoard({ status: 'connected', saber, info: boardInfo(), send: () => held.promise });
    render(<SaberControls board={board} />);
    await advance(10);
    expect(screen.getByText("Reading the saber's settings…")).toBeTruthy();
    held.resolve({ lines: ['1800'] });
    await advance(10);
  });

  it('turns numeric answers into the Volume, Blade brightness and Clash sensitivity sliders, in their units', async () => {
    const { board } = settingsBoard({ get_volume: '1800', get_blade_dimming: '8192', get_clash_threshold: '3' });
    const { container } = render(<SaberControls board={board} />);
    await advance(10);
    expect(slider('Volume')).toBeTruthy();
    expect(slider('Blade brightness')).toBeTruthy();
    expect(slider('Clash sensitivity')).toBeTruthy();
    const text = container.textContent ?? '';
    expect(text).toContain('1800');
    expect(text).toContain('50%');
    expect(text).toContain('3.0 g');
    expect(screen.queryByText("Reading the saber's settings…")).toBeNull();
  });

  it('hides the slider of a setting the saber rejects, does not answer with a number, or fails to read', async () => {
    const { board } = settingsBoard({ get_volume: 'Whut? :get_volume', get_blade_dimming: 'about half', get_clash_threshold: 'throw' });
    render(<SaberControls board={board} />);
    await advance(10);
    expect(slider('Volume')).toBeNull();
    expect(slider('Blade brightness')).toBeNull();
    expect(slider('Clash sensitivity')).toBeNull();
  });

  it('keeps the sliders the saber does answer when another is rejected', async () => {
    const { board } = settingsBoard({ get_volume: 'Whut? :get_volume' });
    render(<SaberControls board={board} />);
    await advance(10);
    expect(slider('Volume')).toBeNull();
    expect(slider('Blade brightness')).toBeTruthy();
    expect(slider('Clash sensitivity')).toBeTruthy();
    expect(screen.queryByText('This firmware does not answer the settings commands. Hiltwright firmware does.')).toBeNull();
  });

  it('says the firmware does not answer the settings commands when none of them is answered', async () => {
    const { board } = settingsBoard({ get_volume: 'Whut? :get_volume', get_blade_dimming: 'Whut? :get_blade_dimming', get_clash_threshold: 'Whut? :get_clash_threshold' });
    render(<SaberControls board={board} />);
    await advance(10);
    expect(screen.getByText('This firmware does not answer the settings commands. Hiltwright firmware does.')).toBeTruthy();
    expect(screen.queryAllByRole('slider')).toHaveLength(0);
  });

  it.each([
    ['1', 'Blade on', 'Blade off'],
    ['0', 'Blade off', 'Blade on'],
  ])('shows get_on %s as %s', async (answer, shown, notShown) => {
    const { board } = settingsBoard({ get_on: answer });
    render(<SaberControls board={board} />);
    await advance(10);
    expect(screen.getByText(shown)).toBeTruthy();
    expect(screen.queryByText(notShown)).toBeNull();
  });

  it('shows neither blade state when get_on is rejected', async () => {
    const { board } = settingsBoard({ get_on: 'Whut? :get_on' });
    render(<SaberControls board={board} />);
    await advance(10);
    expect(screen.queryByText('Blade on')).toBeNull();
    expect(screen.queryByText('Blade off')).toBeNull();
  });

  it('reads every setting again on Read again', async () => {
    const { board, send } = settingsBoard();
    render(<SaberControls board={board} />);
    await advance(10);
    send.mockClear();
    await press(screen.getByRole('button', { name: /Read again/ }));
    await advance(10);
    expect(sent(send).slice(0, 4)).toEqual(READS);
  });

  it('clears the settings when the saber disconnects', async () => {
    const b = settingsBoard();
    const { rerender } = render(<SaberControls board={b.board} />);
    await advance(10);
    expect(slider('Volume')).toBeTruthy();
    const gone = { ...b.plain, status: 'idle', info: null, saber: null } as unknown as typeof b.board;
    rerender(<SaberControls board={gone} />);
    await advance(10);
    expect(screen.queryAllByRole('slider')).toHaveLength(0);
    expect(screen.queryByText('Blade off')).toBeNull();
    expect(screen.getByText('Connect a saber to change its settings.')).toBeTruthy();
  });
});

describe('Controls, changing a setting', () => {
  beforeEach(() => { vi.useFakeTimers(); });

  it('shows the new volume with an ellipsis at once, sends it 350 ms after the move, then shows the value read back', async () => {
    const { board, send } = settingsBoard();
    const { container } = render(<SaberControls board={board} />);
    await advance(10);
    send.mockClear();
    fireEvent.change(slider('Volume')!, { target: { value: '2000' } });
    expect(container.textContent).toContain('2000 …');
    await advance(300);
    expect(sent(send)).not.toContain('set_volume 2000');
    await advance(100);
    expect(sent(send)).toContain('set_volume 2000');
    expect(sent(send).slice(sent(send).indexOf('set_volume 2000'))).toContain('get_volume');
    await advance(10);
    expect(container.textContent).toContain('2000');
    expect(container.textContent).not.toContain('…');
  });

  it('sends only the last of several quick moves', async () => {
    const { board, send } = settingsBoard();
    render(<SaberControls board={board} />);
    await advance(10);
    send.mockClear();
    const s = slider('Volume')!;
    fireEvent.change(s, { target: { value: '1000' } });
    await advance(200);
    fireEvent.change(s, { target: { value: '1500' } });
    await advance(200);
    fireEvent.change(s, { target: { value: '2000' } });
    await advance(400);
    expect(sent(send).filter((c) => c.startsWith('set_volume'))).toEqual(['set_volume 2000']);
  });

  it('sends the blade brightness as a blade dimming value', async () => {
    const { board, send } = settingsBoard({ get_blade_dimming: '8192' });
    render(<SaberControls board={board} />);
    await advance(10);
    send.mockClear();
    const s = slider('Blade brightness') as HTMLInputElement;
    // Full brightness, whatever unit the slider counts in, is 16384.
    fireEvent.change(s, { target: { value: s.max } });
    await advance(400);
    expect(sent(send)).toContain('set_blade_dimming 16384');
  });

  it('sends the clash sensitivity in g', async () => {
    const { board, send } = settingsBoard();
    const { container } = render(<SaberControls board={board} />);
    await advance(10);
    send.mockClear();
    fireEvent.change(slider('Clash sensitivity')!, { target: { value: '2.5' } });
    await advance(400);
    expect(sent(send)).toContain('set_clash_threshold 2.5');
    await advance(10);
    expect(container.textContent).toContain('2.5 g');
  });

  it('sends nothing once the page has gone', async () => {
    const { board, send } = settingsBoard();
    const { unmount } = render(<SaberControls board={board} />);
    await advance(10);
    send.mockClear();
    fireEvent.change(slider('Volume')!, { target: { value: '2000' } });
    unmount();
    await advance(1000);
    expect(send).not.toHaveBeenCalled();
  });
});

describe('Controls, effects', () => {
  beforeEach(() => { vi.useFakeTimers(); });

  it.each([
    ['Ignite', 'on'], ['Retract', 'off'], ['Clash', 'clash'], ['Blast', 'blast'], ['Force', 'force'], ['Stab', 'stab'],
  ])('%s sends %s with a 700 ms idle', async (label, command) => {
    // Blade on, so every effect is available.
    const { board, send } = settingsBoard({ get_on: '1' });
    render(<SaberControls board={board} />);
    await advance(10);
    send.mockClear();
    await press(screen.getByRole('button', { name: new RegExp(`^${label}`) }));
    await advance(10);
    const call = send.mock.calls.find((c) => c[0] === command);
    expect(call).toBeTruthy();
    expect((call as unknown[])[1]).toEqual({ idleMs: 700 });
  });

  it('asks the blade state after Ignite and Retract and shows it', async () => {
    const { board, send } = settingsBoard({ get_on: '0' });
    render(<SaberControls board={board} />);
    await advance(10);
    expect(screen.getByText('Blade off')).toBeTruthy();
    send.mockClear();
    await press(screen.getByRole('button', { name: /^Ignite/ }));
    await advance(10);
    expect(sent(send)).toEqual(['on', 'get_on']);
    expect(screen.getByText('Blade on')).toBeTruthy();
    send.mockClear();
    await press(screen.getByRole('button', { name: /^Retract/ }));
    await advance(10);
    expect(sent(send)).toEqual(['off', 'get_on']);
    expect(screen.getByText('Blade off')).toBeTruthy();
  });

  it('disables Clash, Blast, Force and Stab while the blade is known to be off', async () => {
    const { board } = settingsBoard({ get_on: '0' });
    render(<SaberControls board={board} />);
    await advance(10);
    for (const e of ['Clash', 'Blast', 'Force', 'Stab']) expect((screen.getByRole('button', { name: new RegExp(`^${e}`) }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: /^Ignite/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('leaves Clash, Blast, Force and Stab enabled when the blade state is not known', async () => {
    const { board } = settingsBoard({ get_on: 'Whut? :get_on' });
    render(<SaberControls board={board} />);
    await advance(10);
    for (const e of ['Clash', 'Blast', 'Force', 'Stab']) expect((screen.getByRole('button', { name: new RegExp(`^${e}`) }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('says the card is borrowed, and disables effects and sliders, while this computer has the card', async () => {
    const { board } = settingsBoard({ get_on: '1' }, { shared: true });
    render(<SaberControls board={board} />);
    await advance(10);
    expect(screen.getByText(/Nihilus's card is borrowed by this computer/)).toBeTruthy();
    for (const e of ['Ignite', 'Retract', 'Clash', 'Blast', 'Force', 'Stab']) {
      const b = screen.queryByRole('button', { name: new RegExp(`^${e}`) }) as HTMLButtonElement | null;
      if (b) expect(b.disabled).toBe(true);
    }
    for (const s of screen.queryAllByRole('slider')) expect((s as HTMLInputElement).disabled).toBe(true);
  });

  it('shows a heading and the effects hint on its own page', async () => {
    const { board } = settingsBoard();
    render(<SaberControls board={board} />);
    await advance(10);
    expect(screen.queryAllByRole('heading').length).toBeGreaterThan(0);
    expect(screen.getByText(/Try an effect/)).toBeTruthy();
  });

  it('bare: no heading, no Try an effect, and the state row and effects come before the sliders', async () => {
    const { board } = settingsBoard({ get_on: '1' });
    render(<SaberControls board={board} bare />);
    await advance(10);
    expect(screen.queryAllByRole('heading')).toHaveLength(0);
    expect(screen.queryByText(/Try an effect/)).toBeNull();
    const ignite = screen.getByRole('button', { name: /^Ignite/ });
    const state = screen.getByText('Blade on');
    const first = screen.getAllByRole('slider')[0];
    expect(state.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(ignite.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

// ---------------------------------------------------------------- About

function aboutApi(o: { version?: string; legal?: () => Promise<{ licence: string | null; notices: string | null }>; openSource?: () => Promise<void> } = {}) {
  const legal = vi.fn(o.legal ?? (async () => ({ licence: 'GNU GENERAL PUBLIC LICENSE text', notices: 'react: MIT' })));
  const openSource = vi.fn(o.openSource ?? (async () => {}));
  (window as unknown as { hiltwright: unknown }).hiltwright = {
    ...(o.version === undefined ? { appVersion: '1.2.3' } : o.version === '' ? {} : { appVersion: o.version }),
    app: { legal, openSource },
    contributors: { list: vi.fn(async () => []) },
  };
  return { legal, openSource };
}

const view = (): UpdatesView => ({ state: initialState('1.2.3', true), auto: true, setAuto: vi.fn(), run: vi.fn(), refused: null });

describe('About', () => {
  it('names the app with its version, the licence and the style statement', () => {
    aboutApi();
    render(<About updates={null} />);
    expect(screen.getByRole('heading', { name: 'Hiltwright 1.2.3' })).toBeTruthy();
    expect(screen.getByText(new RegExp(`Licensed under ${LICENCE_NAME.replace(/[.]/g, '\\.')}`))).toBeTruthy();
    expect(screen.getByText(STYLE_STATEMENT, { exact: false })).toBeTruthy();
  });

  it('shows a question mark for a missing version', () => {
    aboutApi({ version: '' });
    render(<About updates={null} />);
    expect(screen.getByRole('heading', { name: 'Hiltwright ?' })).toBeTruthy();
  });

  it('shows the licence after reading it, and hides it again', async () => {
    const held = deferred<{ licence: string | null; notices: string | null }>();
    aboutApi({ legal: () => held.promise });
    const user = userEvent.setup();
    render(<About updates={null} />);
    const show = screen.getByRole('button', { name: 'Show the licence' });
    expect(show.getAttribute('aria-pressed')).toBe('false');
    await user.click(show);
    expect(screen.getByText('Reading the licence…')).toBeTruthy();
    await act(async () => { held.resolve({ licence: 'GNU GENERAL PUBLIC LICENSE text', notices: 'react: MIT' }); });
    const region = screen.getByRole('region', { name: 'Licence text' });
    expect(within(region).getByText(/GNU GENERAL PUBLIC LICENSE text/)).toBeTruthy();
    const hide = screen.getByRole('button', { name: 'Hide the licence' });
    expect(hide.getAttribute('aria-pressed')).toBe('true');
    await user.click(hide);
    expect(screen.queryByRole('region', { name: 'Licence text' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Show the licence' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('shows the third-party notices, one panel at a time', async () => {
    aboutApi();
    const user = userEvent.setup();
    render(<About updates={null} />);
    await user.click(screen.getByRole('button', { name: 'Show the licence' }));
    await screen.findByRole('region', { name: 'Licence text' });
    await user.click(screen.getByRole('button', { name: 'Show the third-party notices' }));
    const notices = await screen.findByRole('region', { name: 'Third-party notices' });
    expect(within(notices).getByText(/react: MIT/)).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Licence text' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Show the licence' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'Hide the third-party notices' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('says a file that is missing from this install was not found', async () => {
    aboutApi({ legal: async () => ({ licence: null, notices: 'react: MIT' }) });
    const user = userEvent.setup();
    render(<About updates={null} />);
    await user.click(screen.getByRole('button', { name: 'Show the licence' }));
    const region = await screen.findByRole('region', { name: 'Licence text' });
    expect(within(region).getByText('This file was not found in this install.')).toBeTruthy();
  });

  it('says so when the licence and notices cannot be read', async () => {
    aboutApi({ legal: async () => { throw remoteError('app:legal', 'EACCES'); } });
    const user = userEvent.setup();
    render(<About updates={null} />);
    await user.click(screen.getByRole('button', { name: 'Show the licence' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('The licence and notices could not be read from this install');
  });

  it("links this release's source and opens it", async () => {
    const { openSource } = aboutApi();
    const user = userEvent.setup();
    render(<About updates={null} />);
    expect(screen.getByText(sourceUrl('1.2.3')!)).toBeTruthy();
    const open = screen.getByRole('button', { name: 'Open the source' }) as HTMLButtonElement;
    expect(open.disabled).toBe(false);
    await user.click(open);
    expect(openSource).toHaveBeenCalledTimes(1);
  });

  it('cannot open the source of a version with no release tag', () => {
    const { openSource } = aboutApi({ version: '1.2.3-dev+local.build' });
    expect(sourceUrl('1.2.3-dev+local.build')).toBeNull();
    render(<About updates={null} />);
    const open = screen.getByRole('button', { name: 'Open the source' }) as HTMLButtonElement;
    expect(open.disabled).toBe(true);
    expect(open.getAttribute('title')).toBe('This version has no release tag to link to');
    fireEvent.click(open);
    expect(openSource).not.toHaveBeenCalled();
  });

  it('says why the source could not be opened, without Electron\'s prefix', async () => {
    aboutApi({ openSource: async () => { throw remoteError('app:openSource', 'no browser is set up'); } });
    const user = userEvent.setup();
    render(<About updates={null} />);
    await user.click(screen.getByRole('button', { name: 'Open the source' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Could not open the link: no browser is set up');
    expect(alert.textContent).not.toContain('invoking remote method');
  });

  it('shows the updates panel when given one, and none when not', () => {
    aboutApi();
    const { unmount } = render(<About updates={view()} />);
    expect(screen.getByRole('region', { name: 'Updates' })).toBeTruthy();
    unmount();
    render(<About updates={null} />);
    expect(screen.queryByRole('region', { name: 'Updates' })).toBeNull();
  });
});

// ---------------------------------------------------------------- Saber.tsx

/** A length from an element's attribute or its style, in pixels. */
function px(el: Element, what: 'width' | 'height'): number | null {
  const a = el.getAttribute(what);
  if (a != null && a !== '') return parseFloat(a);
  const s = (el as HTMLElement).style?.[what];
  return s ? parseFloat(s) : null;
}

/** Hidden from assistive tech: under aria-hidden, or with no role, name or text anything could announce. */
function silent(container: HTMLElement) {
  const root = container.firstElementChild!;
  const hidden = !!root.closest('[aria-hidden="true"]') || root.getAttribute('role') === 'presentation' || root.getAttribute('role') === 'none';
  if (hidden) return true;
  return (container.textContent ?? '').trim() === '' && !container.querySelector('title, [aria-label], [role="img"], img[alt]:not([alt=""])');
}

describe('the hilt, crystal and blade drawings', () => {
  it('are hidden from assistive tech, or purely visual', () => {
    for (const el of [<Hilt />, <Hilt crystal="#ff3d3d" />, <Crystal color="#ff3d3d" h={20} />, <BladeBar color="#3d7bff" />]) {
      const { container, unmount } = render(el);
      expect(silent(container)).toBe(true);
      unmount();
    }
  });

  it('draws the crystal in the hilt in the colour given, and none without one', () => {
    const lit = render(<Hilt crystal="#ff3d3d" />);
    expect(lit.container.innerHTML.toLowerCase()).toContain('#ff3d3d');
    lit.unmount();
    const plain = render(<Hilt crystal={null} />);
    expect(plain.container.innerHTML.toLowerCase()).not.toContain('#ff3d3d');
  });

  it.each([20, 33, 9])('makes a crystal %i px tall and six tenths of that wide', (h) => {
    const { container } = render(<Crystal color="#ff3d3d" h={h} />);
    const root = container.firstElementChild!;
    expect(px(root, 'height')).toBe(h);
    expect(px(root, 'width')).toBe(Math.round(h * 0.6));
  });

  it('gives two crystals of different colours, or of different lit states, gradients of their own', () => {
    const pairs = [
      [<Crystal key="a" color="#ff3d3d" h={20} />, <Crystal key="b" color="#3d7bff" h={20} />],
      [<Crystal key="a" color="#ff3d3d" h={20} lit />, <Crystal key="b" color="#ff3d3d" h={20} lit={false} />],
    ];
    for (const pair of pairs) {
      const { container, unmount } = render(<div>{pair}</div>);
      const [a, b] = Array.from(container.firstElementChild!.children);
      const ids = (el: Element) => Array.from(el.querySelectorAll('linearGradient[id], radialGradient[id]')).map((g) => g.id);
      const refs = (el: Element) => Array.from(el.querySelectorAll('[fill^="url("], [stroke^="url("], [style*="url("]'))
        .flatMap((n) => (`${n.getAttribute('fill') ?? ''} ${n.getAttribute('stroke') ?? ''} ${n.getAttribute('style') ?? ''}`.match(/url\(#([^)]+)\)/g) ?? []).map((u) => u.slice(5, -1)));
      // Each crystal points only at gradients it holds, and the two hold none in common.
      for (const el of [a, b]) for (const r of refs(el)) expect(ids(el)).toContain(r);
      const shared = ids(a).filter((i) => ids(b).includes(i));
      expect(shared).toEqual([]);
      if (pair[1].props.lit === false) {
        // Same colour, lit and unlit: whatever they reference must still differ.
        expect(refs(a).filter((r) => refs(b).includes(r))).toEqual([]);
      }
      unmount();
    }
  });

  it('passes the blade colour and timing as its --c and --t style values', () => {
    const { container } = render(<BladeBar color="#3d7bff" ms={450} />);
    const el = container.querySelector<HTMLElement>('[style*="--c"]') ?? (container.firstElementChild as HTMLElement);
    expect(el.style.getPropertyValue('--c').trim()).toBe('#3d7bff');
    expect(el.style.getPropertyValue('--t')).toContain('450');
  });

  it('makes thin blade bars 6 px high and the others 12', () => {
    const height = (thin: boolean) => {
      const { container, unmount } = render(<BladeBar color="#3d7bff" thin={thin} />);
      // The bar, or the box it sits in.
      const el = container.querySelector<HTMLElement>('[style*="--c"]')!;
      const h = px(el, 'height') ?? px(container.firstElementChild!, 'height');
      unmount();
      return h;
    };
    expect(height(true)).toBe(6);
    expect(height(false)).toBe(12);
  });
});

// ---------------------------------------------------------------- PreviewNote

const UNSUPPORTED = 'The preview cannot show %s yet, so they are left out of it. They are kept as written, but only a build shows whether the saber accepts them.';
const APPROXIMATE = 'The preview is only approximate for %s.';
const unsupportedText = (names: string[]) => UNSUPPORTED.replace('%s', names.map(friendly).join(', '));
const approximateText = (names: string[]) => APPROXIMATE.replace('%s', names.map(approximateWords).join(', '));
const has = (v: unknown, text: string) => JSON.stringify(v).includes(JSON.stringify(text).slice(1, -1));

function pasted(code: string): LookDef {
  return { ...STARTER_LOOKS[0], id: `pasted_${Math.random().toString(36).slice(2, 8)}`, name: 'Pasted', source: 'pasted', by: 'unknown', code, define: undefined, style: undefined } as LookDef;
}

describe('what a style preview leaves out', () => {
  it('has nothing to say for no report, or a report with nothing left out or approximate', () => {
    expect(previewNoteText(null)).toBeNull();
    expect(previewNoteText({ unsupported: [], approximate: [] })).toBeNull();
  });

  it('names what the preview cannot show, in friendly words', () => {
    const r: EvalReport = { unsupported: ['NoSuchLayerL', 'TrWipeIn'], approximate: [] };
    expect(has(previewNoteText(r), unsupportedText(r.unsupported))).toBe(true);
  });

  it('names what the preview shows only roughly, in plain words', () => {
    const r: EvalReport = { unsupported: [], approximate: ['Variation', 'SoundLevel'] };
    expect(has(previewNoteText(r), approximateText(r.approximate))).toBe(true);
  });

  it('shows the left-out note as a warning and the approximate one as a hint', () => {
    const r: EvalReport = { unsupported: ['NoSuchLayerL'], approximate: ['Variation'] };
    render(<PreviewNote report={r} />);
    expect(screen.getByText(unsupportedText(r.unsupported))).toBeTruthy();
    expect(screen.getByText(approximateText(r.approximate))).toBeTruthy();
  });

  it('shows nothing for a report with nothing to say', () => {
    const { container } = render(<PreviewNote report={{ unsupported: [], approximate: [] }} />);
    expect((container.textContent ?? '').trim()).toBe('');
  });

  it('compact: one chip, Preview incomplete, named by both texts', () => {
    const r: EvalReport = { unsupported: ['NoSuchLayerL'], approximate: ['Variation'] };
    render(<PreviewNote report={r} compact />);
    const chip = screen.getByText('Preview incomplete');
    const named = chip.closest('[aria-label], [title]')!;
    expect(named.getAttribute('aria-label') ?? named.getAttribute('title')).toBe(`${unsupportedText(r.unsupported)}\n${approximateText(r.approximate)}`);
    expect(screen.queryByText(unsupportedText(r.unsupported))).toBeNull();
  });

  it('compact: Preview approximate when only approximate', () => {
    const r: EvalReport = { unsupported: [], approximate: ['Variation'] };
    render(<PreviewNote report={r} compact />);
    expect(screen.queryByText('Preview incomplete')).toBeNull();
    const chip = screen.getByText('Preview approximate');
    const named = chip.closest('[aria-label], [title]')!;
    expect(named.getAttribute('aria-label') ?? named.getAttribute('title')).toBe(approximateText(r.approximate));
  });

  it("LookPreviewNote shows nothing for no style or for Hiltwright's own", () => {
    const none = render(<LookPreviewNote look={null as unknown as LookDef} />);
    expect((none.container.textContent ?? '').trim()).toBe('');
    none.unmount();
    const own = render(<LookPreviewNote look={STARTER_LOOKS[0]} />);
    expect((own.container.textContent ?? '').trim()).toBe('');
  });

  it('LookPreviewNote shows the note for a pasted style the preview cannot fully show', () => {
    render(<LookPreviewNote look={pasted('StylePtr<Layers<Red, NoSuchLayerL<White>, InOutTrL<TrInstant,TrInstant>>>()')} />);
    expect(screen.getByText(unsupportedText(['NoSuchLayerL']))).toBeTruthy();
  });
});
