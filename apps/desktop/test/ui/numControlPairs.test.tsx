// @vitest-environment jsdom
// Pairs, curves and poses on a layer card: two parameters shown as the two ends of one reading (PairControl), a
// position that follows the tilt twice over shown as "Where it lands" (CurveControl), and the saber posed in the
// preview to match the number being touched (the PreviewPose context of NumControl, and drags on the AngleGauge).
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactNode } from 'react';
import { SENSORS, curvePoints, pairEnds, parseStyle, printStyle, readLayer, setCurvePoints, setPairEnds, type Node, type Pair, type Pose } from '@hiltwright/core';
import { AngleGauge, CurveControl, NumControl, PairControl, PreviewPose } from '../../src/renderer/src/NumControl';

afterEach(cleanup);
beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  // jsdom has no pointer capture and, in some versions, no PointerEvent: without one the coordinates are lost.
  if (!Element.prototype.setPointerCapture) Element.prototype.setPointerCapture = vi.fn();
  if (!Element.prototype.releasePointerCapture) Element.prototype.releasePointerCapture = vi.fn();
  if (!Element.prototype.hasPointerCapture) Element.prototype.hasPointerCapture = vi.fn(() => false);
  if (typeof window.PointerEvent === 'undefined') {
    class PointerEventShim extends MouseEvent {
      pointerId: number; pointerType: string;
      constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerId = init.pointerId ?? 0; this.pointerType = init.pointerType ?? 'mouse'; }
    }
    (window as unknown as { PointerEvent: unknown }).PointerEvent = PointerEventShim;
  }
});

const pairOf = (text: string, n = 0): { layer: Node; pair: Pair } => {
  const layer = parseStyle(text);
  const card = readLayer(layer);
  if (card.form !== 'template') throw new Error(`${text} is not read as a template`);
  return { layer, pair: card.pairs[n] };
};
const slider = (name: string | RegExp) => screen.getByRole('slider', { name }) as HTMLInputElement;
/** Give an element a box, as jsdom has no layout. */
const box = (el: Element, r: { left: number; top: number; width: number; height: number }) => {
  el.getBoundingClientRect = () => ({ ...r, x: r.left, y: r.top, right: r.left + r.width, bottom: r.top + r.height, toJSON: () => r }) as DOMRect;
};
const pointer = (x: number, y: number) => ({ clientX: x, clientY: y, pointerId: 1, button: 0, buttons: 1, isPrimary: true });
/** A blade position in the words a slider uses: 'N% up', 'at the hilt', 'at the tip'. */
const where = (v: number) => (v <= 0 ? 'at the hilt' : v >= 32768 ? 'at the tip' : `${Math.round((v / 32768) * 100)}% up`);
const posed = (poses: ReturnType<typeof vi.fn>) => poses.mock.calls.at(-1)?.[0] as Pose | undefined;

function withPose(pose: (p?: Pose) => void, children: ReactNode) {
  return <PreviewPose.Provider value={pose}>{children}</PreviewPose.Provider>;
}

describe('a pair: two parameters that are the ends of one reading', () => {
  it('shows ResponsiveDragL\'s size as two sliders, untwisted and twisted, at the ends as they stand', () => {
    const { layer, pair } = pairOf('ResponsiveDragL<White>');
    render(<PairControl layer={layer} pair={pair} unit="size" onChange={() => undefined} />);
    const ends = pairEnds(layer, pair);
    const pct = (v: number) => `${Math.round((v / 32768) * 100)}% of the blade`;
    expect(slider('Size, untwisted').getAttribute('aria-valuetext')).toBe(pct(ends.from));
    expect(slider('Size, twisted').getAttribute('aria-valuetext')).toBe(pct(ends.to));
  });

  it('moves one end and keeps the other as it was', () => {
    const { layer, pair } = pairOf('ResponsiveDragL<White>');
    const onChange = vi.fn();
    render(<PairControl layer={layer} pair={pair} unit="size" onChange={onChange} />);
    const ends = pairEnds(layer, pair);
    const a = slider('Size, untwisted');
    fireEvent.change(a, { target: { value: a.max } });
    expect(printStyle(onChange.mock.calls.at(-1)![0])).toBe(printStyle(setPairEnds(layer, pair, 32768, ends.to)));
    const b = slider('Size, twisted');
    fireEvent.change(b, { target: { value: b.min } });
    expect(printStyle(onChange.mock.calls.at(-1)![0])).toBe(printStyle(setPairEnds(layer, pair, ends.from, 0)));
  });

  it('names the ends of a blade-angle pair over the whole range pointing down and pointing up', () => {
    const { layer, pair } = pairOf('ResponsiveStabL<Red>');
    render(<PairControl layer={layer} pair={pair} unit="size" onChange={() => undefined} />);
    expect(slider(/pointing down/i)).toBeTruthy();
    expect(slider(/pointing up/i)).toBeTruthy();
  });

  it('names the ends of a swing pair held still and swinging at the full-effect speed or faster', () => {
    const { layer, pair } = pairOf('ResponsiveDragL<White>');
    const swing: Pair = { ...pair, sensor: 'swing', window: [0, 400] };
    render(<PairControl layer={layer} pair={swing} unit="size" onChange={() => undefined} />);
    expect(slider(/held still/i)).toBeTruthy();
    expect(slider(/swinging 400°\/s or faster/i)).toBeTruthy();
  });
});

describe('the pill that says what a pair reacts to', () => {
  it('reads "Reacts to twist" with no choice when it cannot be unlocked', () => {
    const { layer, pair } = pairOf('ResponsiveDragL<White>');
    render(<PairControl layer={layer} pair={pair} unit="size" onChange={() => undefined} />);
    expect(screen.getByText(/Reacts to twist/)).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: /reacts to/i })).toBeNull();
  });

  it('offers every sensor when it can be unlocked, and picking another calls onUnlock with its key', async () => {
    const user = userEvent.setup();
    const { layer, pair } = pairOf('ResponsiveDragL<White>');
    const onUnlock = vi.fn();
    render(<PairControl layer={layer} pair={pair} unit="size" onChange={() => undefined} onUnlock={onUnlock} />);
    await user.click(screen.getByRole('combobox', { name: 'What size reacts to' }));
    for (const s of Object.values(SENSORS)) expect(screen.getByRole('option', { name: new RegExp(`^${s.name}$`, 'i') })).toBeTruthy();
    await user.click(screen.getByRole('option', { name: new RegExp(`^${SENSORS.angle.name}$`, 'i') }));
    expect(onUnlock).toHaveBeenCalledWith('angle');
  });
});

describe('a curve: where an effect lands at three tilts', () => {
  const clash = () => pairOf('ResponsiveClashL<White>');

  it('draws the curve as an image named by where it lands pointing down, level and pointing up', () => {
    const { layer, pair } = clash();
    expect(pair.shape).toBe('curve');
    render(<CurveControl layer={layer} pair={pair} onChange={() => undefined} />);
    const p = curvePoints(layer, pair);
    expect(screen.getByRole('img', { name: `Where it lands: pointing down ${where(p.down)}, level ${where(p.level)}, pointing up ${where(p.up)}` })).toBeTruthy();
    expect(slider('Where it lands, pointing down')).toBeTruthy();
    expect(slider('Where it lands, level')).toBeTruthy();
    expect(slider('Where it lands, pointing up')).toBeTruthy();
  });

  it('reads "Reacts to blade angle" without onUnlock, and offers a choice with it', () => {
    const { layer, pair } = clash();
    const { unmount } = render(<CurveControl layer={layer} pair={pair} onChange={() => undefined} />);
    expect(screen.getByText(/Reacts to blade angle/)).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'What where it lands reacts to' })).toBeNull();
    unmount();
    render(<CurveControl layer={layer} pair={pair} onChange={() => undefined} onUnlock={() => undefined} />);
    expect(screen.getByRole('combobox', { name: 'What where it lands reacts to' })).toBeTruthy();
  });

  it.each([
    ['pointing down', 'down', -90],
    ['level', 'level', 0],
    ['pointing up', 'up', 90],
  ] as const)('sets the %s checkpoint to a multiple of 328 and poses the saber at that tilt', (words, key, tilt) => {
    const { layer, pair } = clash();
    const onChange = vi.fn(); const pose = vi.fn();
    render(withPose(pose, <CurveControl layer={layer} pair={pair} onChange={onChange} />));
    fireEvent.change(slider(`Where it lands, ${words}`), { target: { value: '10000' } });
    const pts = { ...curvePoints(layer, pair), [key]: 9840 }; // 10000 / 328 = 30.5, so 30 * 328
    expect(printStyle(onChange.mock.calls.at(-1)![0])).toBe(printStyle(setCurvePoints(layer, pair, pts)));
    expect(posed(pose)).toEqual({ tilt });
  });

  it('keeps a checkpoint on the blade: the tip is 32768, not the 32800 that rounding to 328 would give', () => {
    const { layer, pair } = clash();
    const onChange = vi.fn();
    render(<CurveControl layer={layer} pair={pair} onChange={onChange} />);
    fireEvent.change(slider('Where it lands, pointing up'), { target: { value: '32768' } });
    expect(printStyle(onChange.mock.calls.at(-1)![0])).toBe(printStyle(setCurvePoints(layer, pair, { ...curvePoints(layer, pair), up: 32768 })));
    fireEvent.change(slider('Where it lands, pointing up'), { target: { value: '0' } });
    expect(printStyle(onChange.mock.calls.at(-1)![0])).toBe(printStyle(setCurvePoints(layer, pair, { ...curvePoints(layer, pair), up: 0 })));
  });
});

describe('dragging on the curve', () => {
  function CurveHarness({ seen }: { seen: (n: Node) => void }) {
    const [layer, setLayer] = useState(() => parseStyle('ResponsiveClashL<White>'));
    const card = readLayer(layer);
    const pair = card.form === 'template' ? card.pairs.find((p) => p.shape === 'curve') : undefined;
    if (!pair) return <span>no curve</span>;
    return <CurveControl layer={layer} pair={pair} onChange={(n) => { setLayer(n); seen(n); }} />;
  }
  const curveOf = (n: Node) => {
    const card = readLayer(n);
    if (card.form !== 'template') throw new Error('not a template');
    return curvePoints(n, card.pairs.find((p) => p.shape === 'curve')!);
  };
  const theCurve = () => {
    const img = screen.getByRole('img', { name: /^Where it lands:/ });
    const r = { left: 0, top: 0, width: 170, height: 112 };
    box(img, r);
    if (img.parentElement) box(img.parentElement, r);
    return img;
  };

  it('picks the checkpoint by x and sets it from y, and keeps setting that one while the pointer moves', () => {
    const seen = vi.fn();
    render(<CurveHarness seen={seen} />);
    const start = curveOf(parseStyle('ResponsiveClashL<White>'));
    const img = theCurve();
    fireEvent.pointerDown(img, pointer(30, 8)); // left of 62: pointing down; y 8 is the tip
    expect(curveOf(seen.mock.calls.at(-1)![0])).toEqual({ ...start, down: 32768 });
    fireEvent.pointerMove(img, pointer(150, 92)); // still the down checkpoint, though x is now over "up"; y 92 is the hilt
    expect(curveOf(seen.mock.calls.at(-1)![0])).toEqual({ ...start, down: 0 });
    fireEvent.pointerMove(img, pointer(150, 50));
    expect(curveOf(seen.mock.calls.at(-1)![0])).toEqual({ ...start, down: 16400 });
    fireEvent.pointerUp(img, pointer(150, 50));
    const calls = seen.mock.calls.length;
    fireEvent.pointerMove(img, pointer(150, 8));
    fireEvent.pointerMove(window, pointer(150, 8));
    expect(seen.mock.calls.length).toBe(calls);
  });

  it.each([
    [100, 'level'],
    [140, 'up'],
  ] as const)('a press at x %s picks the %s checkpoint', (x, key) => {
    const seen = vi.fn();
    render(<CurveHarness seen={seen} />);
    const start = curveOf(parseStyle('ResponsiveClashL<White>'));
    fireEvent.pointerDown(theCurve(), pointer(x, 92));
    expect(curveOf(seen.mock.calls.at(-1)![0])).toEqual({ ...start, [key]: 0 });
  });
});

describe('the saber posed to match the number being touched', () => {
  /** The two end sliders of a reacting number, without the gauge's two marks. */
  const ends = () => {
    const gauge = screen.queryAllByRole('slider', { name: /^(Starts|Stops) changing at$/ });
    return screen.getAllByRole('slider').filter((s) => !gauge.includes(s));
  };

  function numUnderPose(text: string, pose: (p?: Pose) => void, unit: 'pos' | 'size' | 'strength' = 'pos') {
    return render(withPose(pose, <NumControl node={parseStyle(text)} unit={unit} label="Position" onChange={() => undefined} />));
  }

  it('poses nothing for a fixed number', () => {
    const pose = vi.fn();
    numUnderPose('Int<16384>', pose);
    fireEvent.change(slider('Position'), { target: { value: '20000' } });
    expect(pose).toHaveBeenCalled();
    expect(posed(pose)).toBeUndefined();
  });

  it('poses the blade pointing down and pointing up for the two ends of a full blade-angle number', () => {
    const pose = vi.fn();
    numUnderPose('Scale<BladeAngle<>,Int<0>,Int<32768>>', pose);
    fireEvent.change(screen.getByRole('slider', { name: new RegExp(SENSORS.angle.lo, 'i') }), { target: { value: '1000' } });
    expect(posed(pose)).toEqual({ tilt: -90 });
    fireEvent.change(screen.getByRole('slider', { name: new RegExp(SENSORS.angle.hi, 'i') }), { target: { value: '1000' } });
    expect(posed(pose)).toEqual({ tilt: 90 });
  });

  it('poses the ends of a narrower blade-angle window at that window\'s tilts', () => {
    const pose = vi.fn();
    numUnderPose('Scale<BladeAngle<8192,32768>,Int<0>,Int<32768>>', pose);
    const [lo, hi] = ends();
    fireEvent.change(lo, { target: { value: '1000' } });
    expect(posed(pose)).toEqual({ tilt: -45 });
    fireEvent.change(hi, { target: { value: '1000' } });
    expect(posed(pose)).toEqual({ tilt: 90 });
  });

  it('poses a swing number held still and at the full-effect speed', () => {
    const pose = vi.fn();
    numUnderPose('Scale<SwingSpeed<400>,Int<0>,Int<32768>>', pose, 'strength');
    const [lo, hi] = screen.getAllByRole('slider');
    fireEvent.change(lo, { target: { value: '1000' } });
    expect(posed(pose)).toEqual({ swing: 0 });
    fireEvent.change(hi, { target: { value: '1000' } });
    expect(posed(pose)).toEqual({ swing: 400 });
  });

  it('poses the speed typed for the full effect', () => {
    const pose = vi.fn();
    numUnderPose('Scale<SwingSpeed<400>,Int<0>,Int<32768>>', pose, 'strength');
    fireEvent.change(screen.getByRole('spinbutton', { name: /Swing speed for the full effect/ }), { target: { value: '250' } });
    expect(posed(pose)).toEqual({ swing: 250 });
  });

  it('poses a twist number untwisted and twisted a quarter turn', () => {
    const pose = vi.fn();
    numUnderPose('Scale<TwistAngle<>,Int<0>,Int<32768>>', pose);
    const [lo, hi] = screen.getAllByRole('slider');
    fireEvent.change(lo, { target: { value: '1000' } });
    expect(posed(pose)).toEqual({ twist: 0 });
    fireEvent.change(hi, { target: { value: '1000' } });
    expect(posed(pose)).toEqual({ twist: 90 });
  });

  it.each(['Scale<SmoothSoundLevel,Int<0>,Int<32768>>', 'Scale<BatteryLevel,Int<0>,Int<32768>>'])('poses nothing for the ends of %s, which no pose can show', (text) => {
    const pose = vi.fn();
    numUnderPose(text, pose);
    for (const s of screen.getAllByRole('slider')) {
      fireEvent.change(s, { target: { value: '1000' } });
      expect(pose).toHaveBeenCalled();
      expect(posed(pose)).toBeUndefined();
    }
  });

  it('poses the tilt of a gauge mark as it moves', async () => {
    const user = userEvent.setup();
    const pose = vi.fn();
    numUnderPose('Scale<BladeAngle<>,Int<0>,Int<32768>>', pose);
    slider('Starts changing at').focus();
    await user.keyboard('{ArrowRight}');
    expect(posed(pose)).toEqual({ tilt: -85 });
  });
});

describe('dragging the marks on the angle gauge', () => {
  const FULL: [number, number] = [0, 32768];
  const degrees = (raw: number) => (raw / 32768) * 180 - 90;

  function GaugeHarness({ seen }: { seen: (w: [number, number]) => void }) {
    const [w, setW] = useState<[number, number]>(FULL);
    return <AngleGauge window={w} onChange={(next) => { setW(next); seen(next); }} />;
  }
  const theGauge = () => {
    const g = screen.getByLabelText('The stretch of blade tilt it changes over');
    box(g, { left: 0, top: 0, width: 100, height: 140 });
    return g;
  };

  it('moves the nearer mark to the pressed tilt, the start mark on a tie, and follows the pointer', () => {
    const seen = vi.fn();
    render(<GaugeHarness seen={seen} />);
    const g = theGauge();
    fireEvent.pointerDown(g, pointer(80, 70)); // level: as far from -90 as from 90
    expect(seen.mock.calls.at(-1)![0]).toEqual([16384, 32768]);
    fireEvent.pointerMove(g, pointer(65, 35)); // 45 degrees up
    expect(seen.mock.calls.at(-1)![0]).toEqual([24576, 32768]);
  });

  it('stops a mark 5 degrees short of the other one', () => {
    const seen = vi.fn();
    render(<GaugeHarness seen={seen} />);
    const g = theGauge();
    fireEvent.pointerDown(g, pointer(80, 70));
    fireEvent.pointerMove(g, pointer(30, 20)); // pointing up, where the other mark is
    const [lo, hi] = seen.mock.calls.at(-1)![0] as [number, number];
    expect(hi).toBe(32768);
    expect(degrees(lo)).toBeCloseTo(85, 0);
  });

  it('moves the stop mark when the press is nearer to it, and clamps to pointing down', () => {
    const seen = vi.fn();
    render(<GaugeHarness seen={seen} />);
    const g = theGauge();
    fireEvent.pointerDown(g, pointer(65, 35)); // 45 up: nearer the stop mark at 90
    expect(seen.mock.calls.at(-1)![0]).toEqual([0, 24576]);
    fireEvent.pointerMove(g, pointer(30, 120)); // pointing down: stops 5 degrees above the start mark
    const [lo, hi] = seen.mock.calls.at(-1)![0] as [number, number];
    expect(lo).toBe(0);
    expect(degrees(hi)).toBeCloseTo(-85, 0);
  });

  it('changes nothing once the pointer is released', () => {
    const seen = vi.fn();
    render(<GaugeHarness seen={seen} />);
    const g = theGauge();
    fireEvent.pointerDown(g, pointer(80, 70));
    fireEvent.pointerUp(g, pointer(80, 70));
    const calls = seen.mock.calls.length;
    fireEvent.pointerMove(g, pointer(65, 35));
    fireEvent.pointerMove(window, pointer(65, 35));
    expect(seen.mock.calls.length).toBe(calls);
  });
});
