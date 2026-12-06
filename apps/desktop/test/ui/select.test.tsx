// @vitest-environment jsdom
// Select, the app's drop-down in place of <select>: opening, choosing, the keyboard, the search box on long lists.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Select } from '../../src/renderer/src/Select';

afterEach(cleanup);
// jsdom has no layout, so it has no scrollIntoView; the list scrolls the active option into view.
beforeAll(() => { Element.prototype.scrollIntoView = vi.fn(); });

const FRUIT = ['apple', 'banana', 'blueberry', 'cherry', 'damson'];

function Fruit({ value = 'banana', onChange = vi.fn(), disabled = false }: { value?: string; onChange?: (e: { target: { value: string }; currentTarget: { value: string } }) => void; disabled?: boolean }) {
  return (
    <Select value={value} onChange={onChange} aria-label="Fruit" disabled={disabled}>
      {FRUIT.map((f) => <option key={f} value={f}>{f[0].toUpperCase() + f.slice(1)}</option>)}
    </Select>
  );
}

const combo = () => screen.getByRole('combobox', { name: 'Fruit' });
const names = () => within(screen.getByRole('listbox')).getAllByRole('option').map((o) => o.textContent);

async function open(user: ReturnType<typeof userEvent.setup>) { await user.click(combo()); return screen.getByRole('listbox'); }

describe('the closed control', () => {
  it('is a combobox named by aria-label and shows the chosen option\'s text', () => {
    render(<Fruit value="cherry" />);
    expect(combo().textContent).toContain('Cherry');
    expect(combo().getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('joins an option\'s several text pieces, as in "2. Beta"', () => {
    render(<Select value="b" onChange={() => undefined} aria-label="Preset">{['Alpha', 'Beta'].map((n, i) => <option key={n} value={n[0].toLowerCase()}>{i + 1}. {n}</option>)}</Select>);
    expect(screen.getByRole('combobox', { name: 'Preset' }).textContent).toContain('2. Beta');
  });

  it('takes options inside fragments', () => {
    render(<Select value="y" onChange={() => undefined} aria-label="Frag"><><option value="x">Ex</option><option value="y">Why</option></></Select>);
    expect(screen.getByRole('combobox', { name: 'Frag' }).textContent).toContain('Why');
  });

  it('does not open when disabled', async () => {
    const user = userEvent.setup();
    render(<Fruit disabled />);
    await user.click(combo());
    expect(screen.queryByRole('listbox')).toBeNull();
    await user.keyboard('{ArrowDown}');
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});

describe('opening and choosing with the pointer', () => {
  it('opens a listbox in the page body with one option per choice, the current one selected', async () => {
    const user = userEvent.setup();
    const { container } = render(<Fruit />);
    const list = await open(user);
    expect(combo().getAttribute('aria-expanded')).toBe('true');
    expect(document.body.contains(list)).toBe(true);
    expect(container.contains(list)).toBe(false);
    expect(names()).toEqual(['Apple', 'Banana', 'Blueberry', 'Cherry', 'Damson']);
    const selected = within(list).getAllByRole('option').filter((o) => o.getAttribute('aria-selected') === 'true');
    expect(selected.map((o) => o.textContent)).toEqual(['Banana']);
  });

  it('closes on choosing an option and tells onChange its value as a string', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Fruit onChange={onChange} />);
    await open(user);
    await user.click(screen.getByRole('option', { name: 'Cherry' }));
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onChange).toHaveBeenCalledTimes(1);
    const e = onChange.mock.calls[0][0];
    expect(e.target.value).toBe('cherry');
    expect(e.currentTarget.value).toBe('cherry');
  });

  it('gives numeric option values to onChange as strings', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Select value="1" onChange={onChange} aria-label="Count">{[1, 2, 3].map((n) => <option key={n} value={n}>{n} blades</option>)}</Select>);
    await user.click(screen.getByRole('combobox', { name: 'Count' }));
    await user.click(screen.getByRole('option', { name: '3 blades' }));
    expect(onChange.mock.calls[0][0].target.value).toBe('3');
  });

  it('closes without calling onChange when the option already chosen is chosen again', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Fruit onChange={onChange} />);
    await open(user);
    await user.click(screen.getByRole('option', { name: 'Banana' }));
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('will not choose a disabled option', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Select value="a" onChange={onChange} aria-label="Fruit"><option value="a">A</option><option value="b" disabled>B (no)</option></Select>);
    await user.click(combo());
    const b = screen.getByRole('option', { name: 'B (no)' });
    expect(b.getAttribute('aria-disabled')).toBe('true');
    await user.click(b);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('shows an option group\'s name and how many of its options are shown', async () => {
    const user = userEvent.setup();
    render(
      <Select value="a" onChange={() => undefined} aria-label="Fruit">
        <optgroup label="Citrus"><option value="a">Lemon</option><option value="b">Lime</option></optgroup>
        <optgroup label="Stone"><option value="c">Plum</option></optgroup>
      </Select>,
    );
    await user.click(combo());
    const list = screen.getByRole('listbox');
    expect(list.textContent).toMatch(/Citrus\D*2/);
    expect(list.textContent).toMatch(/Stone\D*1/);
    expect(within(list).getAllByRole('option')).toHaveLength(3);
  });

  it('closes on a press outside the list', async () => {
    const user = userEvent.setup();
    render(<div><Fruit /><p>elsewhere</p></div>);
    await open(user);
    await user.click(screen.getByText('elsewhere'));
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('closes when the window is resized', async () => {
    const user = userEvent.setup();
    render(<Fruit />);
    await open(user);
    fireEvent(window, new Event('resize'));
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});

describe('the keyboard', () => {
  it.each(['{ArrowDown}', '{ArrowUp}', '{Enter}', ' '])('opens the closed control with %s', async (key) => {
    const user = userEvent.setup();
    render(<Fruit />);
    combo().focus();
    await user.keyboard(key);
    expect(screen.getByRole('listbox')).toBeTruthy();
  });

  it('moves the active option with the arrow keys and chooses it with Enter', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Fruit onChange={onChange} />);
    await open(user);
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowUp}{ArrowDown}{Enter}');
    expect(onChange.mock.calls.at(-1)![0].target.value).toBe('cherry');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('stops at the ends instead of wrapping round', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Fruit value="apple" onChange={onChange} />);
    await open(user);
    await user.keyboard('{ArrowUp}{ArrowUp}{ArrowDown}{ArrowUp}{Enter}');
    // Up from the first stays on the first; no change to report.
    expect(onChange).not.toHaveBeenCalled();
    await open(user);
    await user.keyboard('{ArrowDown}'.repeat(12) + '{Enter}');
    expect(onChange.mock.calls.at(-1)![0].target.value).toBe('damson');
  });

  it('skips disabled options', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Select value="a" onChange={onChange} aria-label="Fruit"><option value="a">A</option><option value="b" disabled>B</option><option value="c">C</option></Select>);
    await user.click(combo());
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onChange.mock.calls[0][0].target.value).toBe('c');
  });

  it('goes to the first and last options with Home and End', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Fruit value="cherry" onChange={onChange} />);
    await open(user);
    await user.keyboard('{Home}{Enter}');
    expect(onChange.mock.calls.at(-1)![0].target.value).toBe('apple');
    await open(user);
    await user.keyboard('{End}{Enter}');
    expect(onChange.mock.calls.at(-1)![0].target.value).toBe('damson');
  });

  it('moves about seven options at a time with PageDown and PageUp', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const items = Array.from({ length: 12 }, (_, i) => `item${String(i).padStart(2, '0')}`);
    render(<Select value="item00" onChange={onChange} aria-label="Fruit">{items.map((v) => <option key={v} value={v}>{v}</option>)}</Select>);
    await user.click(combo());
    await user.keyboard('{PageDown}{Enter}');
    const down = Number(onChange.mock.calls.at(-1)![0].target.value.slice(4));
    expect(down).toBeGreaterThanOrEqual(6);
    expect(down).toBeLessThanOrEqual(8);
    cleanup();
    onChange.mockClear();
    render(<Select value="item11" onChange={onChange} aria-label="Fruit">{items.map((v) => <option key={v} value={v}>{v}</option>)}</Select>);
    await user.click(combo());
    await user.keyboard('{PageUp}{Enter}');
    const up = Number(onChange.mock.calls.at(-1)![0].target.value.slice(4));
    expect(up).toBeGreaterThanOrEqual(3);
    expect(up).toBeLessThanOrEqual(5);
  });

  it('closes on Escape without choosing, and gives focus back to the control', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Fruit onChange={onChange} />);
    await open(user);
    await user.keyboard('{ArrowDown}{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(combo());
  });

  it('closes on Tab', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Fruit onChange={onChange} />);
    await open(user);
    await user.keyboard('{Tab}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('jumps to the first option starting with the letters typed', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Fruit value="apple" onChange={onChange} />);
    await open(user);
    await user.keyboard('ch{Enter}');
    expect(onChange.mock.calls.at(-1)![0].target.value).toBe('cherry');
  });

  it('adds up letters typed within 0.7 seconds, and starts again after a pause', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Fruit value="apple" onChange={onChange} />);
    await open(user);
    // "bl" quickly: the first starting with "bl" is Blueberry, not Banana.
    await user.keyboard('bl{Enter}');
    expect(onChange.mock.calls.at(-1)![0].target.value).toBe('blueberry');
    await open(user);
    // "b", a pause, then "d": two separate tries, so "d" is not "bd" and jumps to Damson.
    await user.keyboard('b');
    await new Promise((r) => setTimeout(r, 800));
    await user.keyboard('d{Enter}');
    expect(onChange.mock.calls.at(-1)![0].target.value).toBe('damson');
  });

  it('keeps the keys it uses from reaching the page while it is open', async () => {
    const user = userEvent.setup();
    const seen = vi.fn();
    render(<div onKeyDown={(e) => seen(e.key)}><Fruit /></div>);
    await open(user);
    seen.mockClear();
    await user.keyboard('{ArrowDown}{ArrowUp}{Escape}');
    expect(seen).not.toHaveBeenCalled();
  });
});

describe('a long list', () => {
  const MANY = Array.from({ length: 13 }, (_, i) => ({ v: `v${i}`, label: i < 7 ? `Red ${i}` : `Blue ${i}`, group: i < 7 ? 'Warm' : 'Cool' }));
  const Many = ({ onChange = vi.fn() }: { onChange?: (e: { target: { value: string } }) => void }) => (
    <Select value="v0" onChange={onChange} aria-label="Colour">
      <optgroup label="Warm">{MANY.filter((m) => m.group === 'Warm').map((m) => <option key={m.v} value={m.v}>{m.label}</option>)}</optgroup>
      <optgroup label="Cool">{MANY.filter((m) => m.group === 'Cool').map((m) => <option key={m.v} value={m.v}>{m.label}</option>)}</optgroup>
    </Select>
  );
  const search = () => screen.queryByPlaceholderText(/type to search/i);

  it('has a search box once there are more than 12 options', async () => {
    const user = userEvent.setup();
    render(<Many />);
    await user.click(screen.getByRole('combobox', { name: 'Colour' }));
    expect(search()).not.toBeNull();
  });

  it('has no search box with 12 options', async () => {
    const user = userEvent.setup();
    render(<Select value="v0" onChange={() => undefined} aria-label="Colour">{Array.from({ length: 12 }, (_, i) => <option key={i} value={`v${i}`}>Item {i}</option>)}</Select>);
    await user.click(screen.getByRole('combobox', { name: 'Colour' }));
    expect(search()).toBeNull();
  });

  it('filters options by name, ignoring case', async () => {
    const user = userEvent.setup();
    render(<Many />);
    await user.click(screen.getByRole('combobox', { name: 'Colour' }));
    await user.type(search()!, 'bLUE');
    const shown = within(screen.getByRole('listbox')).getAllByRole('option').map((o) => o.textContent);
    expect(shown).toHaveLength(6);
    expect(shown.every((t) => /^Blue/.test(t ?? ''))).toBe(true);
  });

  it('shows the options of a group whose name matches when no option name does', async () => {
    const user = userEvent.setup();
    render(<Many />);
    await user.click(screen.getByRole('combobox', { name: 'Colour' }));
    await user.type(search()!, 'warm');
    const shown = within(screen.getByRole('listbox')).getAllByRole('option').map((o) => o.textContent);
    expect(shown).toHaveLength(7);
    expect(shown.every((t) => /^Red/.test(t ?? ''))).toBe(true);
  });

  it('says "Nothing matches." when nothing does, and lets Enter choose nothing', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Many onChange={onChange} />);
    await user.click(screen.getByRole('combobox', { name: 'Colour' }));
    await user.type(search()!, 'zzzz');
    expect(screen.getByText('Nothing matches.')).toBeTruthy();
    expect(within(screen.getByRole('listbox')).queryAllByRole('option')).toHaveLength(0);
    await user.keyboard('{Enter}');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('chooses a filtered option', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Many onChange={onChange} />);
    await user.click(screen.getByRole('combobox', { name: 'Colour' }));
    await user.type(search()!, 'blue 9');
    await user.click(screen.getByRole('option', { name: 'Blue 9' }));
    expect(onChange.mock.calls[0][0].target.value).toBe('v9');
  });
});
