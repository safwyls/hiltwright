// @vitest-environment jsdom
// NumControl, NumberBox and AngleGauge: a number on a style editor layer card, fixed or following a sensor.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { SENSORS, numView, parseStyle, type Node } from '@hiltwright/core';
import { AngleGauge, NumControl, NumberBox } from '../../src/renderer/src/NumControl';

afterEach(cleanup);
beforeAll(() => { Element.prototype.scrollIntoView = vi.fn(); });

type Unit = 'pos' | 'size' | 'strength' | 'raw';

/** A NumControl that keeps the node it is given back, as the layer card does. */
function Harness({ start, unit = 'pos', label = 'Position', bare, def, seen }: { start: Node | undefined; unit?: Unit; label?: string; bare?: boolean; def?: string; seen: (n: Node) => void }) {
  const [node, setNode] = useState<Node | undefined>(start);
  return <NumControl node={node} def={def} unit={unit} bare={bare} label={label} onChange={(n) => { setNode(n); seen(n); }} />;
}

const slider = (name: string) => screen.getByRole('slider', { name });
// The choice of sensor is named "What <label> reacts to"; the page writes the label in lower case, mid-sentence.
const reactsTo = (label: string) => screen.getByRole('combobox', { name: new RegExp(`^What ${label} reacts to$`, 'i') });

describe('a fixed number', () => {
  it.each([
    ['pos', 'Int<0>', 'at the hilt'],
    ['pos', 'Int<32768>', 'at the tip'],
    ['pos', 'Int<16384>', '50% up'],
    ['size', 'Int<8192>', '25% of the blade'],
    ['size', 'Int<32768>', '100% of the blade'],
    ['strength', 'Int<16384>', '50%'],
    ['strength', 'Int<32768>', '100%'],
  ] as const)('says a %s of %s in words: "%s"', (unit, text, words) => {
    render(<NumControl node={parseStyle(text)} unit={unit} label="Amount" onChange={() => undefined} />);
    expect(slider('Amount').getAttribute('aria-valuetext')).toBe(words);
  });

  it('uses the template default when there is no node', () => {
    render(<NumControl node={undefined} def="Int<16384>" unit="pos" label="Position" onChange={() => undefined} />);
    expect(slider('Position').getAttribute('aria-valuetext')).toBe('50% up');
  });

  it('calls onChange with a fixed node of the new value when the slider moves', () => {
    const onChange = vi.fn();
    render(<NumControl node={parseStyle('Int<16384>')} unit="pos" label="Position" onChange={onChange} />);
    const s = slider('Position') as HTMLInputElement;
    fireEvent.change(s, { target: { value: s.max } });
    expect(numView(onChange.mock.calls.at(-1)![0])).toEqual({ mode: 'fixed', value: 32768 });
    fireEvent.change(s, { target: { value: s.min } });
    expect(numView(onChange.mock.calls.at(-1)![0])).toEqual({ mode: 'fixed', value: 0 });
  });

  it('keeps a bare INTEGER a bare number', () => {
    const onChange = vi.fn();
    render(<NumControl node={parseStyle('16384')} bare unit="pos" label="Position" onChange={onChange} />);
    const s = slider('Position') as HTMLInputElement;
    fireEvent.change(s, { target: { value: s.max } });
    const n: Node = onChange.mock.calls.at(-1)![0];
    expect(n.args).toHaveLength(0);
    expect(numView(n)).toEqual({ mode: 'fixed', value: 32768 });
  });

  it('is a plain number input for a raw number', () => {
    render(<NumControl node={parseStyle('Int<300>')} unit="raw" label="Width" onChange={() => undefined} />);
    expect(screen.queryByRole('slider', { name: 'Width' })).toBeNull();
    expect((screen.getByRole('spinbutton', { name: 'Width' }) as HTMLInputElement).value).toBe('300');
  });

  it.each(['Int<40000>', 'Int<-5>'])('is a plain number input for %s, outside the blade\'s 0 to 32768', (text) => {
    render(<NumControl node={parseStyle(text)} unit="pos" label="Position" onChange={() => undefined} />);
    expect(screen.queryByRole('slider', { name: 'Position' })).toBeNull();
    expect(screen.getByRole('spinbutton', { name: 'Position' })).toBeTruthy();
  });

  it('gives onChange the typed value from a plain number input', () => {
    const onChange = vi.fn();
    render(<NumControl node={parseStyle('Int<300>')} unit="raw" label="Width" onChange={onChange} />);
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Width' }), { target: { value: '450' } });
    expect(numView(onChange.mock.calls.at(-1)![0])).toEqual({ mode: 'fixed', value: 450 });
  });
});

describe('a number that follows a sensor', () => {
  it('offers "Reacts to…" on a fixed number, and not when bare', () => {
    const { unmount } = render(<NumControl node={parseStyle('Int<16384>')} unit="pos" label="Position" onChange={() => undefined} />);
    expect(screen.getByText(/Reacts to/)).toBeTruthy();
    unmount();
    render(<NumControl node={parseStyle('16384')} bare unit="pos" label="Position" onChange={() => undefined} />);
    expect(screen.queryByText(/Reacts to/)).toBeNull();
  });

  it('turns a position into one that follows the blade angle, from the old value to another', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<NumControl node={parseStyle('Int<16384>')} unit="pos" label="Position" onChange={onChange} />);
    await user.click(screen.getByText(/Reacts to/));
    const v = numView(onChange.mock.calls.at(-1)![0]);
    expect(v.mode).toBe('follow');
    if (v.mode !== 'follow') return;
    expect(v.sensor).toBe('angle');
    expect(v.from).toBe(16384);
    expect(v.to).not.toBe(16384);
  });

  it.each(['size', 'strength'] as const)('turns a %s into one that follows swing speed', async (unit) => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<NumControl node={parseStyle('Int<8192>')} unit={unit} label="Amount" onChange={onChange} />);
    await user.click(screen.getByText(/Reacts to/));
    const v = numView(onChange.mock.calls.at(-1)![0]);
    expect(v.mode === 'follow' && v.sensor).toBe('swing');
    expect(v.mode === 'follow' && v.from).toBe(8192);
  });

  it('shows the sensor, and both ends named after its range, for a number following the blade angle', () => {
    render(<NumControl node={parseStyle('Scale<BladeAngle<>, Int<0>, Int<32768>>')} unit="pos" label="Position" onChange={() => undefined} />);
    expect(reactsTo('Position').textContent?.toLowerCase()).toContain(SENSORS.angle.name.toLowerCase());
    expect(screen.getByLabelText(new RegExp(SENSORS.angle.lo, 'i'))).toBeTruthy();
    expect(screen.getByLabelText(new RegExp(SENSORS.angle.hi, 'i'))).toBeTruthy();
    // It is no longer one fixed value.
    expect(screen.queryByRole('slider', { name: 'Position' })).toBeNull();
  });

  it('names the ends by tilt when the window is narrower than the full range', () => {
    // BladeAngle<8192,32768>: starts changing 45 degrees below level.
    render(<NumControl node={parseStyle('Scale<BladeAngle<8192,32768>, Int<0>, Int<32768>>')} unit="pos" label="Position" onChange={() => undefined} />);
    expect(screen.getByText(/At 45° down or lower/)).toBeTruthy();
  });

  it('goes back to one fixed value, the first end\'s, with "Stop reacting: use one fixed value"', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<NumControl node={parseStyle('Scale<BladeAngle<>, Int<8192>, Int<32768>>')} unit="pos" label="Position" onChange={onChange} />);
    await user.click(screen.getByRole('button', { name: 'Stop reacting: use one fixed value' }));
    expect(numView(onChange.mock.calls.at(-1)![0])).toEqual({ mode: 'fixed', value: 8192 });
  });

  it('changes the sensor it follows, keeping the two values', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<NumControl node={parseStyle('Scale<BladeAngle<>, Int<4096>, Int<20000>>')} unit="pos" label="Position" onChange={onChange} />);
    await user.click(reactsTo('Position'));
    await user.click(screen.getByRole('option', { name: new RegExp(`^${SENSORS.twist.name}$`, 'i') }));
    const v = numView(onChange.mock.calls.at(-1)![0]);
    expect(v.mode).toBe('follow');
    if (v.mode !== 'follow') return;
    expect(v.sensor).toBe('twist');
    expect([v.from, v.to]).toEqual([4096, 20000]);
  });

  it('names the ends of a swing, and asks for the speed that gives the full effect', () => {
    render(<NumControl node={parseStyle('Scale<SwingSpeed<400>, Int<0>, Int<32768>>')} unit="strength" label="Amount" onChange={() => undefined} />);
    expect(screen.getByLabelText(new RegExp(SENSORS.swing.lo, 'i'))).toBeTruthy();
    // Two value controls: one per end of the range.
    expect(screen.getAllByRole('slider')).toHaveLength(2);
    expect(document.body.textContent).toMatch(/full effect at/i);
    expect((screen.getByRole('spinbutton') as HTMLInputElement).value).toBe('400');
  });

  it('changes the speed that gives the full effect', () => {
    const onChange = vi.fn();
    render(<NumControl node={parseStyle('Scale<SwingSpeed<400>, Int<0>, Int<32768>>')} unit="strength" label="Amount" onChange={onChange} />);
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '250' } });
    const v = numView(onChange.mock.calls.at(-1)![0]);
    expect(v.mode === 'follow' && v.window).toEqual([0, 250]);
  });

  it('shows the blade-angle gauge with its two sliders', () => {
    render(<NumControl node={parseStyle('Scale<BladeAngle<>, Int<0>, Int<32768>>')} unit="pos" label="Position" onChange={() => undefined} />);
    expect(slider('Starts changing at')).toBeTruthy();
    expect(slider('Stops changing at')).toBeTruthy();
  });
});

describe('any other function', () => {
  it('is shown as a node card, not as a number', () => {
    const { container } = render(<NumControl node={parseStyle('Sin<Int<10>>')} unit="pos" label="Position" onChange={() => undefined} />);
    expect(screen.queryByRole('slider', { name: 'Position' })).toBeNull();
    expect(screen.queryByText(/Reacts to/)).toBeNull();
    expect(container.textContent).toContain('Sin');
  });
});

describe('the angle gauge', () => {
  const FULL: [number, number] = [0, 32768];
  const degrees = (raw: number) => (raw / 32768) * 180 - 90;

  function GaugeHarness({ start = FULL, seen }: { start?: [number, number]; seen: (w: [number, number]) => void }) {
    const [w, setW] = useState(start);
    return <AngleGauge window={w} onChange={(next) => { setW(next); seen(next); }} />;
  }

  it('has two sliders from -90 to 90 degrees', () => {
    render(<AngleGauge window={FULL} onChange={() => undefined} />);
    const a = slider('Starts changing at'); const b = slider('Stops changing at');
    expect(Number(a.getAttribute('aria-valuemin'))).toBe(-90);
    expect(Number(a.getAttribute('aria-valuemax'))).toBe(90);
    expect(Number(a.getAttribute('aria-valuenow'))).toBe(-90);
    expect(Number(b.getAttribute('aria-valuenow'))).toBe(90);
  });

  it('moves a mark 5 degrees with an arrow key', async () => {
    const user = userEvent.setup();
    const seen = vi.fn();
    render(<GaugeHarness seen={seen} />);
    slider('Starts changing at').focus();
    await user.keyboard('{ArrowRight}');
    expect(degrees(seen.mock.calls.at(-1)![0][0])).toBeCloseTo(-85, 0);
    expect(seen.mock.calls.at(-1)![0][1]).toBe(32768);
    slider('Stops changing at').focus();
    await user.keyboard('{ArrowLeft}');
    expect(degrees(seen.mock.calls.at(-1)![0][1])).toBeCloseTo(85, 0);
  });

  it('does not move the starting mark below -90 degrees', async () => {
    const user = userEvent.setup();
    const seen = vi.fn();
    render(<GaugeHarness seen={seen} />);
    slider('Starts changing at').focus();
    await user.keyboard('{ArrowLeft}{ArrowDown}');
    for (const [w] of seen.mock.calls) expect(w[0]).toBeGreaterThanOrEqual(0);
  });

  it('keeps the two marks at least 5 degrees apart', async () => {
    const user = userEvent.setup();
    const seen = vi.fn();
    render(<GaugeHarness seen={seen} />);
    slider('Starts changing at').focus();
    await user.keyboard('{ArrowRight}'.repeat(60));
    const [lo, hi] = seen.mock.calls.at(-1)![0] as [number, number];
    expect(degrees(hi) - degrees(lo)).toBeGreaterThanOrEqual(4.9);
    // The other mark was not pushed.
    expect(hi).toBe(32768);
    slider('Stops changing at').focus();
    await user.keyboard('{ArrowLeft}'.repeat(60));
    const [lo2, hi2] = seen.mock.calls.at(-1)![0] as [number, number];
    expect(degrees(hi2) - degrees(lo2)).toBeGreaterThanOrEqual(4.9);
  });
});

describe('NumberBox', () => {
  const box = (name = 'Amount') => screen.getByRole('spinbutton', { name }) as HTMLInputElement;

  it('clamps what is typed to the unit\'s range', () => {
    const onChange = vi.fn();
    render(<NumberBox value={100} unit={{ kind: 'channel', min: 0, max: 255 }} label="Amount" onChange={onChange} />);
    fireEvent.change(box(), { target: { value: '300' } });
    expect(onChange).toHaveBeenLastCalledWith(255);
    fireEvent.change(box(), { target: { value: '-4' } });
    expect(onChange).toHaveBeenLastCalledWith(0);
    fireEvent.change(box(), { target: { value: '200' } });
    expect(onChange).toHaveBeenLastCalledWith(200);
  });

  it('shows the unit\'s words beside the number', () => {
    const { container, unmount } = render(<NumberBox value={300} unit={{ kind: 'ms' }} label="Amount" onChange={() => undefined} />);
    expect(box().value).toBe('300');
    expect(container.textContent).toContain('ms');
    unmount();
    const second = render(<NumberBox value={500} unit={{ kind: 'promille' }} label="Amount" onChange={() => undefined} />);
    expect(second.container.textContent).toContain('‰ (out of 1000)');
  });

  it('shows a fraction as a slider and a percentage', () => {
    const { container } = render(<NumberBox value={16384} unit={{ kind: 'fraction' }} label="Amount" onChange={() => undefined} />);
    expect(screen.getByRole('slider')).toBeTruthy();
    expect(container.textContent).toContain('50%');
  });

  it('says "past full" for a fraction beyond 32768', () => {
    const { container } = render(<NumberBox value={40000} unit={{ kind: 'fraction' }} label="Amount" onChange={() => undefined} />);
    expect(container.textContent).toContain('past full');
  });

  it.each([
    [16384, 'level'],
    [32768, 'pointing up'],
    [8192, '45° down'],
  ])('says an angle of %s as "%s"', (value, words) => {
    const { container } = render(<NumberBox value={value} unit={{ kind: 'angle' }} label="Tilt" onChange={() => undefined} />);
    expect(container.textContent).toContain(words);
  });

  it('is not a slider for a plain unit', () => {
    render(<NumberBox value={300} unit={{ kind: 'ms' }} label="Amount" onChange={() => undefined} />);
    expect(within(document.body).queryByRole('slider')).toBeNull();
  });
});
