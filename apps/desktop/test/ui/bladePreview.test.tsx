// @vitest-environment jsdom
// The live blade preview's controls (BladePreview.tsx), with the drawing stubbed: jsdom has no WebGL. What the sliders do
// to the blade itself is the simulator's business, tested in packages/core.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { BladeSim, addParts, defaultTree, evaluateStyle, registerStyleSim, unregisterStyleSim, type Cue } from '@hiltwright/core';
import { installDomStubs } from './L1.fakes';

vi.mock('../../src/renderer/src/bladeRender', async (orig) => ({ ...(await orig<object>()), addPreview: () => () => undefined, bladeRenderer: { unavailable: false, draw: () => true } }));

import { BladePreview } from '../../src/renderer/src/BladePreview';

const ID = 'preview_test';
class NoResize { observe() {} unobserve() {} disconnect() {} }
beforeEach(() => { installDomStubs(); vi.stubGlobal('ResizeObserver', NoResize); vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never); registerStyleSim(ID, evaluateStyle(defaultTree().tree).make); });
afterEach(() => { cleanup(); vi.useRealTimers(); unregisterStyleSim(ID); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const slide = (name: string, value: number) => fireEvent.change(screen.getByRole('slider', { name }), { target: { value: String(value) } });

describe('the preview in the style editor', () => {
  it('can be swung, tilted and twisted, so an effect that answers them can be seen working', () => {
    const swing = vi.spyOn(BladeSim.prototype, 'setSwing'); const angle = vi.spyOn(BladeSim.prototype, 'setAngle'); const twist = vi.spyOn(BladeSim.prototype, 'setTwist');
    render(<BladePreview lookId={ID} controls />);
    slide('Swing speed', 300); slide('Blade tilt, from pointing down to pointing up', 60); slide('Hilt rolled about the blade', -90);
    expect(swing).toHaveBeenLastCalledWith(300); expect(angle).toHaveBeenLastCalledWith(60); expect(twist).toHaveBeenLastCalledWith(-90);
    expect(screen.getByText('up 60°')).toBeTruthy();
  });

  it('keeps the pose when the style changes, as it does each time the assistant puts one in', () => {
    const { rerender } = render(<BladePreview lookId={ID} controls version={1} />);
    slide('Blade tilt, from pointing down to pointing up', -45);
    rerender(<BladePreview lookId={ID} controls version={2} />);
    expect(screen.getByRole('button', { name: 'Hard clash' })).toBeTruthy();
    expect((screen.getByRole('slider', { name: 'Blade tilt, from pointing down to pointing up' }) as HTMLInputElement).value).toBe('-45');
    expect(screen.getAllByRole('slider')).toHaveLength(3);
  });

  describe('switching on and off', () => {
    const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
    const has = (name: string) => screen.queryByRole('button', { name }) !== null;
    const pass = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
    /** The same style with a light for before ignition and one for after retraction. */
    const withLights = () => { const d = defaultTree(); const s = addParts(d.tree, [], [{ part: 'hilt_glow' }, { part: 'cooling_hilt' }]); if ('error' in s) throw new Error(s.error); registerStyleSim(ID, evaluateStyle(s.tree).make); };
    let raised: ReturnType<typeof vi.spyOn>;
    const effects = () => raised.mock.calls.map((c: unknown[]) => c[0]);
    beforeEach(() => { vi.useFakeTimers(); raised = vi.spyOn(BladeSim.prototype, 'doEffect'); });

    it('is at once for a style with no light for a dark blade', () => {
      render(<BladePreview lookId={ID} controls />); press('Retract'); raised.mockClear();
      press('Ignite'); expect(has('Retract')).toBe(true);
      press('Retract'); pass(3000); expect(effects().filter((e) => e !== 'EFFECT_PREON' && e !== 'EFFECT_POSTOFF')).toEqual([]);
    });

    it('plays the light first and then lights the blade, and plays the other once the blade is out', () => {
      withLights(); render(<BladePreview lookId={ID} controls />);
      press('Retract'); raised.mockClear(); pass(900); expect(effects()).toEqual([]);
      pass(200); expect(effects()).toEqual(['EFFECT_POSTOFF']);
      press('Ignite'); expect(effects().at(-1)).toBe('EFFECT_PREON'); expect(has('Cancel preon')).toBe(true);
      pass(900); expect(has('Retract')).toBe(false);
      pass(200); expect(has('Retract')).toBe(true);
    });

    it('stays dark when the button is pressed again during the preon', () => {
      withLights(); render(<BladePreview lookId={ID} controls />); press('Retract'); press('Ignite');
      press('Cancel preon'); pass(3000); expect(has('Ignite')).toBe(true);
    });

    it('shows a layer off on a dark blade when asked, and leaves the blade lit', () => {
      withLights(); const cue = (effect: string, n: number) => ({ effect, n, at: 0 }) as unknown as Cue & { n: number; at: number };
      const { rerender } = render(<BladePreview lookId={ID} controls cue={cue('EFFECT_CLASH', 1)} />);
      raised.mockClear();
      rerender(<BladePreview lookId={ID} controls cue={cue('EFFECT_PREON', 2)} />);
      expect(has('Ignite')).toBe(true); pass(1000); expect(effects()).toContain('EFFECT_PREON'); pass(1100); expect(has('Retract')).toBe(true);
      raised.mockClear();
      rerender(<BladePreview lookId={ID} controls cue={cue('EFFECT_POSTOFF', 3)} />);
      expect(has('Ignite')).toBe(true); pass(1100); expect(effects()).toContain('EFFECT_POSTOFF'); pass(1600); expect(has('Retract')).toBe(true);
    });
  });

  it('has nothing to move for a single LED', () => {
    render(<BladePreview lookId={ID} controls dot />);
    expect(screen.queryByRole('slider')).toBeNull();
  });
});
