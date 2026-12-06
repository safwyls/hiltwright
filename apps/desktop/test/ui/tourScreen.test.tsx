// @vitest-environment jsdom
// The guided tour's overlay (Tour.tsx): the card for each step once its page is open, the buttons and keys that move
// through the steps, the clicks it makes first so a step's target is on screen, and how it holds every key so
// nothing on the page underneath is pressed by accident. The step order and card placement have their own tests
// (test/tour.test.ts); here the overlay runs over plain page markup with `data-tour` attributes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Tour, waitForStep } from '../../src/renderer/src/Tour';
import { flattenTour, type TourChapter } from '../../src/renderer/src/tourEngine';

const EXAMPLE_NOTE = 'Example saber: nothing is sent to a real saber or saved during the tour.';

const CHAPTERS: TourChapter[] = [
  {
    id: 'first', name: 'First chapter', page: 'one', steps: [
      { title: 'The first thing', text: ['This is the first thing.', 'It does a first job.'], target: 'one-target' },
      { title: 'The second thing', text: ['This is the second thing.'], target: 'one-other' },
    ],
  },
  { id: 'second', name: 'Second chapter', page: 'two', steps: [{ title: 'The only thing here', text: ['A step alone in its chapter.'], target: 'two-target' }] },
  {
    id: 'third', name: 'Third chapter', page: 'two', steps: [
      { title: 'Nearly done', text: ['The fourth step.'] },
      { title: 'All done', text: ['The last step.'] },
    ],
  },
];
const STEPS = flattenTour(CHAPTERS);

/**
 * Let pending promises, then timers up to `ms`, run, in small steps so React commits what each timer changed (and
 * its effects start their own timers) before the clock moves on.
 */
const advance = async (ms = 0) => {
  let left = ms;
  do { const step = Math.min(left, 20); await act(async () => { await vi.advanceTimersByTimeAsync(step); }); left -= step; } while (left > 0);
};

const pageKey = vi.fn();
const windowKey = vi.fn();
const clicked: string[] = [];

/** Plain page markup for each test page, with the tour's targets. */
function Page({ page, extra }: { page: string; extra?: React.ReactNode }) {
  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div onKeyDown={pageKey}>
      <button type="button" data-testid="page-button">A page button</button>
      {page === 'one' && <div data-tour="one-target">The first target</div>}
      {page === 'one' && <div data-tour="one-other">The other target</div>}
      {page === 'two' && <div data-tour="two-target">The second page's target</div>}
      {extra}
    </div>
  );
}

interface Props { index: number; page: string; steps?: typeof STEPS; extra?: React.ReactNode; tour?: boolean }
function setup(p: Props) {
  const onIndex = vi.fn();
  const onEnd = vi.fn();
  const view = (q: Props) => (
    <>
      <Page page={q.page} extra={q.extra} />
      {q.tour !== false && <Tour steps={q.steps ?? STEPS} index={q.index} page={q.page} onIndex={onIndex} onEnd={onEnd} />}
    </>
  );
  const r = render(view(p));
  return { ...r, onIndex, onEnd, again: (q: Props) => r.rerender(view(q)) };
}

const card = () => screen.queryByRole('dialog');
const button = (name: string | RegExp) => within(screen.getByRole('dialog')).getByRole('button', { name });

let realRect: typeof Element.prototype.getBoundingClientRect;
beforeEach(() => {
  vi.useFakeTimers();
  pageKey.mockReset(); windowKey.mockReset(); clicked.length = 0;
  window.addEventListener('keydown', windowKey);
  // jsdom gives every element a zero-size box, which the tour takes as not on screen: give the targets a real one.
  realRect = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function (this: Element) {
    if (this.hasAttribute('data-tour')) return { left: 100, top: 100, right: 220, bottom: 140, width: 120, height: 40, x: 100, y: 100, toJSON() { return this; } } as DOMRect;
    return realRect.call(this);
  };
  const g = globalThis as unknown as { CSS?: { escape?: (s: string) => string } };
  if (!g.CSS) g.CSS = {};
  if (!g.CSS.escape) g.CSS.escape = (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, (c) => `\\${c}`);
  // Testing Library's wrapper around user-event waits on a timer it advances only through a global `jest`: without
  // one, under fake timers, every key press waits for ever.
  (globalThis as unknown as { jest?: unknown }).jest = { advanceTimersByTime: (ms: number) => vi.advanceTimersByTime(ms) };
});
afterEach(() => {
  delete (globalThis as unknown as { jest?: unknown }).jest;
  cleanup();
  window.removeEventListener('keydown', windowKey);
  Element.prototype.getBoundingClientRect = realRect;
  vi.useRealTimers();
});

describe('the card', () => {
  it("shows nothing until the step's page is open", async () => {
    const t = setup({ index: 0, page: 'two' });
    await advance(3000);
    expect(card()).toBeNull();
    t.again({ index: 0, page: 'one' });
    await advance(300);
    expect(card()).toBeTruthy();
  });

  it('is a modal dialog named by the step title and described by its text', async () => {
    setup({ index: 0, page: 'one' });
    await advance(300);
    const d = screen.getByRole('dialog', { name: 'The first thing' });
    expect(d.getAttribute('aria-modal')).toBe('true');
    const described = (d.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
    expect(described).toContain('This is the first thing.');
    expect(described).toContain('It does a first job.');
  });

  it('shows the chapter, the step counter, each paragraph and the example saber note', async () => {
    setup({ index: 1, page: 'one' });
    await advance(300);
    const d = screen.getByRole('dialog');
    expect(within(d).getByText('First chapter')).toBeTruthy();
    expect(within(d).getByText('Step 2 of 5')).toBeTruthy();
    expect(within(d).getByText('This is the second thing.')).toBeTruthy();
    expect(within(d).getByText(EXAMPLE_NOTE)).toBeTruthy();
  });

  it('says the step in a live region', async () => {
    setup({ index: 0, page: 'one' });
    await advance(300);
    const live = Array.from(document.querySelectorAll('[aria-live], [role="status"]')).map((e) => e.textContent ?? '');
    expect(live.some((t) => t.includes('Step 1 of 5, First chapter. The first thing. This is the first thing.') && t.includes('It does a first job.'))).toBe(true);
  });

  it('shows the card anyway when the target does not appear within 2 s', async () => {
    const chapters: TourChapter[] = [{ id: 'x', name: 'Lost', page: 'one', steps: [{ title: 'Nowhere', text: ['Its target is not on the page.'], target: 'not-there' }] }];
    setup({ index: 0, page: 'one', steps: flattenTour(chapters) });
    await advance(1500);
    expect(card()).toBeNull();
    // Past the 2 s search, plus a frame.
    await advance(700);
    expect(screen.getByRole('dialog', { name: 'Nowhere' })).toBeTruthy();
  });

  it('clicks each element of the before list in order first, skipping one that is missing', async () => {
    const chapters: TourChapter[] = [{ id: 'x', name: 'Tabs', page: 'one', steps: [{ title: 'Behind a tab', text: ['Two tabs first.'], target: 'one-target', before: ['tab-a', 'tab-missing', 'tab-b'] }] }];
    const extra = (
      <>
        <button type="button" data-tour="tab-a" onClick={() => clicked.push('tab-a')}>Tab A</button>
        <button type="button" data-tour="tab-b" onClick={() => clicked.push('tab-b')}>Tab B</button>
      </>
    );
    setup({ index: 0, page: 'one', steps: flattenTour(chapters), extra });
    await advance(5000);
    expect(clicked).toEqual(['tab-a', 'tab-b']);
    expect(screen.getByRole('dialog', { name: 'Behind a tab' })).toBeTruthy();
  });

  it('keeps the previous card while the next step waits for its page', async () => {
    const t = setup({ index: 1, page: 'one' });
    await advance(300);
    t.again({ index: 2, page: 'one' });
    await advance(1000);
    expect(screen.getByRole('dialog', { name: 'The second thing' })).toBeTruthy();
    t.again({ index: 2, page: 'two' });
    await advance(300);
    expect(screen.getByRole('dialog', { name: 'The only thing here' })).toBeTruthy();
  });
});

describe('the buttons', () => {
  it('Next moves to the next step', async () => {
    const t = setup({ index: 0, page: 'one' });
    await advance(300);
    fireEvent.click(button(/^Next/));
    expect(t.onIndex).toHaveBeenCalledWith(1);
    expect(t.onEnd).not.toHaveBeenCalled();
  });

  it('reads Finish on the last step and ends the tour', async () => {
    const t = setup({ index: 4, page: 'two' });
    await advance(300);
    expect(within(screen.getByRole('dialog')).queryByRole('button', { name: /^Next/ })).toBeNull();
    fireEvent.click(button(/^Finish/));
    expect(t.onEnd).toHaveBeenCalledTimes(1);
    expect(t.onIndex).not.toHaveBeenCalled();
  });

  it('Back moves to the step before, and is disabled on the first step', async () => {
    const t = setup({ index: 1, page: 'one' });
    await advance(300);
    fireEvent.click(button(/^Back/));
    expect(t.onIndex).toHaveBeenCalledWith(0);
    t.again({ index: 0, page: 'one' });
    await advance(300);
    expect((button(/^Back/) as HTMLButtonElement).disabled).toBe(true);
  });

  it('End the tour ends it', async () => {
    const t = setup({ index: 2, page: 'two' });
    await advance(300);
    fireEvent.click(button(/End the tour/));
    expect(t.onEnd).toHaveBeenCalledTimes(1);
  });

  it('Skip chapter goes to the first step of the next chapter', async () => {
    const t = setup({ index: 0, page: 'one' });
    await advance(300);
    fireEvent.click(button(/Skip chapter/));
    expect(t.onIndex).toHaveBeenCalledWith(2);
  });

  it('offers no Skip chapter in a chapter of one step, or in the last chapter', async () => {
    const t = setup({ index: 2, page: 'two' });
    await advance(300);
    expect(within(screen.getByRole('dialog')).queryByRole('button', { name: /Skip chapter/ })).toBeNull();
    t.again({ index: 3, page: 'two' });
    await advance(300);
    expect(screen.getByRole('dialog', { name: 'Nearly done' })).toBeTruthy();
    expect(within(screen.getByRole('dialog')).queryByRole('button', { name: /Skip chapter/ })).toBeNull();
  });
});

describe('the keys', () => {
  it('ArrowRight moves on, ArrowLeft back, Escape ends', async () => {
    const t = setup({ index: 1, page: 'one' });
    await advance(300);
    const user = userEvent.setup({ delay: null });
    await user.keyboard('{ArrowRight}');
    expect(t.onIndex).toHaveBeenLastCalledWith(2);
    await user.keyboard('{ArrowLeft}');
    expect(t.onIndex).toHaveBeenLastCalledWith(0);
    await user.keyboard('{Escape}');
    expect(t.onEnd).toHaveBeenCalledTimes(1);
  });

  it('Enter outside a button moves on', async () => {
    const t = setup({ index: 1, page: 'one' });
    await advance(300);
    const d = screen.getByRole('dialog');
    fireEvent.keyDown(d, { key: 'Enter', code: 'Enter' });
    expect(t.onIndex).toHaveBeenCalledWith(2);
  });

  it('a held arrow moves once', async () => {
    const t = setup({ index: 1, page: 'one' });
    await advance(300);
    const at = document.activeElement ?? document.body;
    fireEvent.keyDown(at, { key: 'ArrowRight', code: 'ArrowRight' });
    for (let i = 0; i < 4; i++) fireEvent.keyDown(at, { key: 'ArrowRight', code: 'ArrowRight', repeat: true });
    expect(t.onIndex).toHaveBeenCalledTimes(1);
  });

  it('Enter on a focused card button presses that button only', async () => {
    const t = setup({ index: 1, page: 'one' });
    await advance(300);
    const back = button(/^Back/);
    back.focus();
    const user = userEvent.setup({ delay: null });
    await user.keyboard('{Enter}');
    expect(t.onIndex.mock.calls).toEqual([[0]]);
    expect(t.onEnd).not.toHaveBeenCalled();
  });

  it("Tab and Shift+Tab stay among the card's buttons, going round", async () => {
    setup({ index: 1, page: 'one' });
    await advance(300);
    const d = screen.getByRole('dialog');
    const buttons = within(d).getAllByRole('button').filter((b) => !(b as HTMLButtonElement).disabled);
    const user = userEvent.setup({ delay: null });
    buttons[buttons.length - 1].focus();
    await user.keyboard('{Tab}');
    expect(document.activeElement).toBe(buttons[0]);
    for (let i = 0; i < buttons.length * 2; i++) {
      await user.keyboard('{Tab}');
      expect(d.contains(document.activeElement)).toBe(true);
    }
    buttons[0].focus();
    await user.keyboard('{Shift>}{Tab}{/Shift}');
    expect(document.activeElement).toBe(buttons[buttons.length - 1]);
  });

  it('keeps every key from the page and the window while the tour shows', async () => {
    const t = setup({ index: 1, page: 'one' });
    await advance(300);
    const user = userEvent.setup({ delay: null });
    // An App-style shortcut: Ctrl+2 switches pages.
    await user.keyboard('{Control>}2{/Control}');
    await user.keyboard('a');
    await user.keyboard('{ArrowRight}');
    fireEvent.keyDown(screen.getByTestId('page-button'), { key: '2', code: 'Digit2', ctrlKey: true });
    fireEvent.keyDown(screen.getByTestId('page-button'), { key: 'ArrowLeft', code: 'ArrowLeft' });
    expect(windowKey).not.toHaveBeenCalled();
    expect(pageKey).not.toHaveBeenCalled();
    expect(t.onIndex).toHaveBeenCalled();
  });
});

describe('focus', () => {
  it('moves to Next when a step shows', async () => {
    setup({ index: 1, page: 'one' });
    await advance(300);
    expect(document.activeElement).toBe(button(/^Next/));
  });

  it('goes back to what had focus once the tour has gone', async () => {
    const t = setup({ index: 0, page: 'one', tour: false });
    const before = screen.getByTestId('page-button');
    before.focus();
    t.again({ index: 0, page: 'one' });
    await advance(300);
    expect(document.activeElement).not.toBe(before);
    t.again({ index: 0, page: 'one', tour: false });
    await advance(50);
    expect(document.activeElement).toBe(before);
  });
});

describe('waitForStep', () => {
  // No key presses here, so no stand-in `jest` either.
  beforeEach(() => { delete (globalThis as unknown as { jest?: unknown }).jest; });

  it('says shown once the step is on screen', async () => {
    const t = setup({ index: 0, page: 'one' });
    await advance(300);
    const done = waitForStep(1, 5000);
    let said: string | null = null;
    void done.then((s) => { said = s; });
    await advance(100);
    expect(said).toBeNull();
    t.again({ index: 1, page: 'one' });
    await advance(500);
    expect(said).toBe('shown');
  });

  it('says timed out when the step does not show in time', async () => {
    setup({ index: 0, page: 'one' });
    await advance(300);
    let said: string | null = null;
    void waitForStep(3, 1000).then((s) => { said = s; });
    await advance(900);
    expect(said).toBeNull();
    await advance(200);
    expect(said).toBe('timed out');
  });
});
