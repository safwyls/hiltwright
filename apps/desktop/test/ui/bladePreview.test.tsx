// @vitest-environment jsdom
// The live blade preview's controls (BladePreview.tsx), with the drawing stubbed: jsdom has no WebGL. What the sliders do
// to the blade itself is the simulator's business, tested in packages/core.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { BladeSim, defaultTree, evaluateStyle, registerStyleSim, unregisterStyleSim } from '@hiltwright/core';
import { installDomStubs } from './L1.fakes';

vi.mock('../../src/renderer/src/bladeRender', async (orig) => ({ ...(await orig<object>()), addPreview: () => () => undefined, bladeRenderer: { unavailable: false, draw: () => true } }));

import { BladePreview } from '../../src/renderer/src/BladePreview';

const ID = 'preview_test';
class NoResize { observe() {} unobserve() {} disconnect() {} }
beforeEach(() => { installDomStubs(); vi.stubGlobal('ResizeObserver', NoResize); vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never); registerStyleSim(ID, evaluateStyle(defaultTree().tree).make); });
afterEach(() => { cleanup(); unregisterStyleSim(ID); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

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

  it('has nothing to move for a single LED', () => {
    render(<BladePreview lookId={ID} controls dot />);
    expect(screen.queryByRole('slider')).toBeNull();
  });
});
