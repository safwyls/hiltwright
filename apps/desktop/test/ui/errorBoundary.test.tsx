// @vitest-environment jsdom
// ErrorBoundary: a page that fails while drawing shows a message with a way back, instead of a blank window.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ErrorBoundary } from '../../src/renderer/src/ErrorBoundary';

let broken = true;
function Fragile({ message = 'the preset list is missing' }: { message?: string }) {
  if (broken) throw new Error(message);
  return <p>All is well</p>;
}

let logged: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  broken = true;
  // React and the boundary both report a render failure; keep the test output clean, and look at what was reported.
  logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); logged.mockRestore(); });

const reportedText = () => logged.mock.calls.flat().map((a: unknown) => (a instanceof Error ? a.message : String(a))).join('\n');

describe('when nothing goes wrong', () => {
  it('shows its children and no alert', () => {
    render(<ErrorBoundary what="the Presets page" onReset={() => undefined}><p>Hello presets</p></ErrorBoundary>);
    expect(screen.getByText('Hello presets')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('when a child fails while drawing', () => {
  it('says something went wrong in the named part, with the error\'s message', () => {
    render(<ErrorBoundary what="the Presets page" onReset={() => undefined}><Fragile /></ErrorBoundary>);
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Something went wrong in the Presets page');
    expect(alert.textContent).toContain('the preset list is missing');
    expect(screen.queryByText('All is well')).toBeNull();
  });

  it('reports the error with console.error', () => {
    render(<ErrorBoundary what="the Presets page" onReset={() => undefined}><Fragile message="a very particular failure" /></ErrorBoundary>);
    expect(reportedText()).toContain('a very particular failure');
  });

  it('offers "Try again" and "Reload the window"', () => {
    render(<ErrorBoundary what="Hiltwright" onReset={() => undefined}><Fragile /></ErrorBoundary>);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reload the window' })).toBeTruthy();
  });

  it('draws the children again on "Try again", and tells onReset', async () => {
    const onReset = vi.fn();
    render(<ErrorBoundary what="the Presets page" onReset={onReset}><Fragile /></ErrorBoundary>);
    broken = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(screen.getByText('All is well')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the message again when the children still fail after "Try again"', async () => {
    const onReset = vi.fn();
    render(<ErrorBoundary what="the Presets page" onReset={onReset}><Fragile message="still broken" /></ErrorBoundary>);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('alert').textContent).toContain('still broken');
  });

  it('reloads the window on "Reload the window"', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    render(<ErrorBoundary what="Hiltwright" onReset={() => undefined}><Fragile /></ErrorBoundary>);
    await userEvent.click(screen.getByRole('button', { name: 'Reload the window' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('catches a failure that is not an Error object', () => {
    function Throws(): never { throw 'a plain string'; }
    render(<ErrorBoundary what="the Presets page" onReset={() => undefined}><Throws /></ErrorBoundary>);
    expect(screen.getByRole('alert').textContent).toContain('Something went wrong in the Presets page');
  });
});
