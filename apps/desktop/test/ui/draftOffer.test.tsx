// @vitest-environment jsdom
// DraftOfferNote: the alert that offers back a style the editor kept against a crash.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DraftOfferNote } from '../../src/renderer/src/DraftOffer';
import type { DraftOffer, StyleDraft } from '../../src/renderer/src/styleDraft';

// Only the style's name matters to the note, so the rest of a draft is left out.
const draft = (mode: 'simple' | 'tree', simple: string, tree = ''): StyleDraft => ({ version: 1, draft: { mode, doc: { name: simple }, tree: { name: tree } }, editingId: null, savedMode: mode, origin: null, docChanged: true, treeChanged: false } as unknown as StyleDraft);
const offer = (over: Partial<DraftOffer> = {}): DraftOffer => ({ draft: draft('simple', 'Ember'), savedAt: new Date(2026, 11, 5, 9, 5).toISOString(), crashed: true, ...over });

function show(o: DraftOffer) {
  const onRestore = vi.fn(); const onDiscard = vi.fn();
  render(<DraftOfferNote offer={o} onRestore={onRestore} onDiscard={onDiscard} />);
  // Straight or curly quotes round the name are the same to the reader.
  const alert = screen.getByRole('alert');
  return { onRestore, onDiscard, alert: { textContent: (alert.textContent ?? '').replace(/[“”]/g, '"') } };
}

// Now is the afternoon of 5 December 2026, so "today" is well defined.
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 5, 15, 30)); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('what it says', () => {
  it('says Hiltwright stopped before the style was saved when the page crashed', () => {
    expect(show(offer({ crashed: true })).alert.textContent).toContain('Hiltwright stopped before "Ember" was saved.');
  });

  it('says Hiltwright closed when it was not a crash', () => {
    const { alert } = show(offer({ crashed: false }));
    expect(alert.textContent).toContain('Hiltwright closed');
    expect(alert.textContent).toContain('"Ember"');
    expect(alert.textContent).not.toContain('stopped');
  });

  it('names the style from whichever editor was showing', () => {
    expect(show(offer({ draft: draft('tree', 'Simple name', 'Tree name') })).alert.textContent).toContain('"Tree name"');
  });

  it('calls an unnamed style "your new style"', () => {
    expect(show(offer({ draft: draft('simple', '   ') })).alert.textContent).toContain('"your new style"');
  });
});

// Times and dates are written the way this computer's own locale writes them ("21:47" and "28 Nov" in the UK, "09:47 PM"
// and "Nov 28" in the US), so the expected words are made the same way rather than fixed to one locale.
const time = (d: Date) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const day = (d: Date) => d.toLocaleDateString([], { day: 'numeric', month: 'short' });

describe('when it was kept', () => {
  it('gives only the time when it was today', () => {
    const at = new Date(2026, 11, 5, 13, 5);
    const { alert } = show(offer({ savedAt: at.toISOString() }));
    expect(alert.textContent).toContain(`at ${time(at)}`);
    expect(alert.textContent).not.toContain(`on ${day(at)}`);
  });

  it('gives the day and month, then the time, when it was earlier', () => {
    const at = new Date(2026, 10, 28, 21, 47);
    const { alert } = show(offer({ savedAt: at.toISOString() }));
    expect(alert.textContent).toContain(`on ${day(at)} at ${time(at)}`);
  });

  it('counts yesterday as earlier, with its day and month', () => {
    const at = new Date(2026, 11, 4, 23, 59);
    const { alert } = show(offer({ savedAt: at.toISOString() }));
    expect(alert.textContent).toContain(`on ${day(at)} at ${time(at)}`);
  });

  it('says nothing of when for a date that is not valid', () => {
    const { alert } = show(offer({ savedAt: 'not a date' }));
    expect(alert.textContent).not.toMatch(/NaN|Invalid/);
    expect(alert.textContent).not.toMatch(/\bat \d|\bon \d/);
    expect(alert.textContent).toContain('"Ember"');
  });
});

describe('what can be done', () => {
  it('restores the style', async () => {
    const { onRestore, onDiscard } = show(offer());
    await userEvent.click(screen.getByRole('button', { name: 'Restore the style' }));
    expect(onRestore).toHaveBeenCalledTimes(1);
    expect(onDiscard).not.toHaveBeenCalled();
  });

  it('discards the changes', async () => {
    const { onRestore, onDiscard } = show(offer());
    await userEvent.click(screen.getByRole('button', { name: 'Discard the changes' }));
    expect(onDiscard).toHaveBeenCalledTimes(1);
    expect(onRestore).not.toHaveBeenCalled();
  });
});
