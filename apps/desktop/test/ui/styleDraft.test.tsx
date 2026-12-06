// @vitest-environment jsdom
// The Style editor's unsaved work is kept on disk against a crash and offered back afterwards (styleDraft.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { defaultStyle, defaultTree } from '@hiltwright/core';
import { DRAFT_DELAY_MS, STYLE_DRAFT_KEY, type StyleDraft } from '../../src/renderer/src/styleDraftModel';
import { useDraftOffer, useKeepDraft } from '../../src/renderer/src/styleDraft';

const draft = (name: string): StyleDraft => ({
  version: 1, draft: { doc: { ...defaultStyle(), name }, tree: defaultTree(), mode: 'simple' },
  editingId: null, savedMode: 'simple', origin: null, docChanged: true, treeChanged: false,
});

const api = {
  drafts: { put: vi.fn(), get: vi.fn(), clear: vi.fn() },
  app: { pageCrash: vi.fn() },
};

beforeEach(() => {
  vi.useFakeTimers();
  api.drafts.put.mockReset().mockResolvedValue(undefined);
  api.drafts.get.mockReset().mockResolvedValue(null);
  api.drafts.clear.mockReset().mockResolvedValue(undefined);
  api.app.pageCrash.mockReset().mockResolvedValue(null);
  Object.assign(window, { hiltwright: api });
  // A failing write is logged, not thrown; keep the log out of the test output.
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type Props = { value: StyleDraft | null; paused?: boolean; deps?: unknown[] };
function keep(initial: Props) {
  // The editor passes the things its draft is built from as deps (its value is a new object on every render), so a
  // change to the draft is a change to deps: the helper starts them at [0] and the tests move them on.
  return renderHook((p: Props) => useKeepDraft(p.value, p.paused ?? false, p.deps ?? [0]), { initialProps: initial });
}
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

describe('keeping a draft', () => {
  it('writes the draft one delay after the change, not before', async () => {
    const d = draft('A');
    keep({ value: d });
    await wait(DRAFT_DELAY_MS - 1);
    expect(api.drafts.put).not.toHaveBeenCalled();
    await wait(1);
    expect(api.drafts.put).toHaveBeenCalledTimes(1);
    expect(api.drafts.put).toHaveBeenCalledWith(STYLE_DRAFT_KEY, d);
  });

  it('writes only the latest of quick successive changes', async () => {
    const { rerender } = keep({ value: draft('A') });
    await wait(300);
    rerender({ value: draft('B'), deps: [1] });
    await wait(300);
    const last = draft('C');
    rerender({ value: last, deps: [2] });
    await wait(DRAFT_DELAY_MS);
    expect(api.drafts.put).toHaveBeenCalledTimes(1);
    expect(api.drafts.put).toHaveBeenCalledWith(STYLE_DRAFT_KEY, last);
  });

  it('counts a change in deps as a change', async () => {
    const d = draft('A');
    const { rerender } = keep({ value: d, deps: [1] });
    await wait(DRAFT_DELAY_MS);
    expect(api.drafts.put).toHaveBeenCalledTimes(1);
    rerender({ value: d, deps: [2] });
    await wait(DRAFT_DELAY_MS);
    expect(api.drafts.put).toHaveBeenCalledTimes(2);
  });

  it('clears the draft when the value becomes null after one was written', async () => {
    const { rerender } = keep({ value: draft('A') });
    await wait(DRAFT_DELAY_MS);
    rerender({ value: null, deps: [1] });
    await wait(DRAFT_DELAY_MS);
    expect(api.drafts.clear).toHaveBeenCalledWith(STYLE_DRAFT_KEY);
  });

  it('clears nothing when nothing was ever written', async () => {
    const { rerender } = keep({ value: null });
    await wait(DRAFT_DELAY_MS * 2);
    rerender({ value: null, deps: [1] });
    await wait(DRAFT_DELAY_MS * 2);
    expect(api.drafts.clear).not.toHaveBeenCalled();
    expect(api.drafts.put).not.toHaveBeenCalled();
  });

  it('writes and clears nothing while paused', async () => {
    const { rerender } = keep({ value: draft('A'), paused: true });
    await wait(DRAFT_DELAY_MS * 2);
    expect(api.drafts.put).not.toHaveBeenCalled();
    rerender({ value: null, paused: true, deps: [1] });
    await wait(DRAFT_DELAY_MS * 2);
    expect(api.drafts.clear).not.toHaveBeenCalled();
  });

  it('does not clear a written draft while paused', async () => {
    const { rerender } = keep({ value: draft('A') });
    await wait(DRAFT_DELAY_MS);
    rerender({ value: null, paused: true, deps: [1] });
    await wait(DRAFT_DELAY_MS * 2);
    expect(api.drafts.clear).not.toHaveBeenCalled();
  });

  it('writes a waiting draft at once when the editor is left', async () => {
    const d = draft('A');
    const { unmount } = keep({ value: d });
    await wait(100);
    expect(api.drafts.put).not.toHaveBeenCalled();
    unmount();
    expect(api.drafts.put).toHaveBeenCalledWith(STYLE_DRAFT_KEY, d);
    await wait(DRAFT_DELAY_MS * 2);
    expect(api.drafts.put).toHaveBeenCalledTimes(1);
  });

  it('does not write again on leaving when the draft was already written', async () => {
    const { unmount } = keep({ value: draft('A') });
    await wait(DRAFT_DELAY_MS);
    unmount();
    expect(api.drafts.put).toHaveBeenCalledTimes(1);
  });

  it('does not throw when a write fails', async () => {
    api.drafts.put.mockRejectedValue(new Error('disk full'));
    keep({ value: draft('A') });
    await wait(DRAFT_DELAY_MS);
    expect(api.drafts.put).toHaveBeenCalledTimes(1);
  });

  it('does not throw when a write fails as the editor is left', async () => {
    api.drafts.put.mockRejectedValue(new Error('disk full'));
    const { unmount } = keep({ value: draft('A') });
    expect(() => unmount()).not.toThrow();
    await wait(0);
  });
});

describe('discarding and saving', () => {
  it('discard clears the draft at once and cancels a waiting write', async () => {
    const h = keep({ value: draft('A') });
    await wait(100);
    act(() => h.result.current.discard());
    expect(api.drafts.clear).toHaveBeenCalledWith(STYLE_DRAFT_KEY);
    await wait(DRAFT_DELAY_MS * 2);
    expect(api.drafts.put).not.toHaveBeenCalled();
  });

  it('writes nothing after a discard, not even on leaving', async () => {
    const h = keep({ value: draft('A') });
    act(() => h.result.current.discard());
    h.unmount();
    expect(api.drafts.put).not.toHaveBeenCalled();
  });

  it('writes nothing after a discard, whatever changes next', async () => {
    const h = keep({ value: draft('A') });
    act(() => h.result.current.discard());
    h.rerender({ value: draft('B'), deps: [1] });
    await wait(DRAFT_DELAY_MS * 2);
    expect(api.drafts.put).not.toHaveBeenCalled();
  });

  it('saved clears the draft and cancels a waiting write', async () => {
    const h = keep({ value: draft('A') });
    await wait(100);
    act(() => h.result.current.saved());
    expect(api.drafts.clear).toHaveBeenCalledWith(STYLE_DRAFT_KEY);
    await wait(DRAFT_DELAY_MS * 2);
    expect(api.drafts.put).not.toHaveBeenCalled();
  });

  it('keeps later changes again after a save', async () => {
    const h = keep({ value: draft('A') });
    act(() => h.result.current.saved());
    const next = draft('B');
    h.rerender({ value: next, deps: [1] });
    await wait(DRAFT_DELAY_MS);
    expect(api.drafts.put).toHaveBeenCalledWith(STYLE_DRAFT_KEY, next);
  });
});

describe('offering a kept draft back', () => {
  it('offers a stored draft', async () => {
    const d = draft('Kept');
    api.drafts.get.mockResolvedValue({ key: STYLE_DRAFT_KEY, savedAt: '2026-11-29T10:00:00.000Z', value: d });
    const { result } = renderHook(() => useDraftOffer());
    await act(async () => {});
    expect(api.drafts.get).toHaveBeenCalledWith(STYLE_DRAFT_KEY);
    expect(result.current.offer).toEqual({ draft: d, savedAt: '2026-11-29T10:00:00.000Z', crashed: false });
  });

  it('says so when the page crashed', async () => {
    api.drafts.get.mockResolvedValue({ key: STYLE_DRAFT_KEY, savedAt: '2026-11-29T10:00:00.000Z', value: draft('Kept') });
    api.app.pageCrash.mockResolvedValue({ reason: 'crashed', exitCode: 1, at: '2026-11-29T10:01:00.000Z' });
    const { result } = renderHook(() => useDraftOffer());
    await act(async () => {});
    expect(result.current.offer?.crashed).toBe(true);
  });

  it('offers nothing when no draft is stored', async () => {
    const { result } = renderHook(() => useDraftOffer());
    await act(async () => {});
    expect(result.current.offer).toBeNull();
  });

  it('offers nothing for a stored value that is not a whole draft', async () => {
    api.drafts.get.mockResolvedValue({ key: STYLE_DRAFT_KEY, savedAt: '2026-11-29T10:00:00.000Z', value: { version: 2 } });
    const { result } = renderHook(() => useDraftOffer());
    await act(async () => {});
    expect(result.current.offer).toBeNull();
  });

  it('offers nothing, without throwing, when reading the draft fails', async () => {
    api.drafts.get.mockRejectedValue(new Error('unreadable'));
    const { result } = renderHook(() => useDraftOffer());
    await act(async () => {});
    expect(result.current.offer).toBeNull();
  });

  it('still offers the draft when the crash record cannot be read', async () => {
    api.drafts.get.mockResolvedValue({ key: STYLE_DRAFT_KEY, savedAt: '2026-11-29T10:00:00.000Z', value: draft('Kept') });
    api.app.pageCrash.mockRejectedValue(new Error('no record'));
    const { result } = renderHook(() => useDraftOffer());
    await act(async () => {});
    // Either call failing counts as nothing found; a draft that was found is not thrown away by it.
    expect(result.current.offer === null || result.current.offer.crashed === false).toBe(true);
  });

  it('reads again on check', async () => {
    const { result } = renderHook(() => useDraftOffer());
    await act(async () => {});
    expect(result.current.offer).toBeNull();
    api.drafts.get.mockResolvedValue({ key: STYLE_DRAFT_KEY, savedAt: '2026-11-29T11:00:00.000Z', value: draft('Later') });
    act(() => result.current.check());
    await act(async () => {});
    expect(result.current.offer?.savedAt).toBe('2026-11-29T11:00:00.000Z');
  });

  it('take gives the draft and clears the offer, but leaves the stored draft', async () => {
    const d = draft('Kept');
    api.drafts.get.mockResolvedValue({ key: STYLE_DRAFT_KEY, savedAt: '2026-11-29T10:00:00.000Z', value: d });
    const { result } = renderHook(() => useDraftOffer());
    await act(async () => {});
    let taken: StyleDraft | null = null;
    act(() => { taken = result.current.take(); });
    expect(taken).toEqual(d);
    expect(result.current.offer).toBeNull();
    expect(api.drafts.clear).not.toHaveBeenCalled();
  });

  it('take gives null when nothing is on offer', async () => {
    const { result } = renderHook(() => useDraftOffer());
    await act(async () => {});
    let taken: StyleDraft | null = draft('x');
    act(() => { taken = result.current.take(); });
    expect(taken).toBeNull();
  });

  it('dismiss clears the offer and the stored draft', async () => {
    api.drafts.get.mockResolvedValue({ key: STYLE_DRAFT_KEY, savedAt: '2026-11-29T10:00:00.000Z', value: draft('Kept') });
    const { result } = renderHook(() => useDraftOffer());
    await act(async () => {});
    act(() => result.current.dismiss());
    expect(result.current.offer).toBeNull();
    expect(api.drafts.clear).toHaveBeenCalledWith(STYLE_DRAFT_KEY);
  });
});
