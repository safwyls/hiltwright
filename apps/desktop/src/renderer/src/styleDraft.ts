// The Style editor's unsaved work, kept on disk against a crash (main/drafts.ts), and offered back afterwards.
//
// Everything else the owner changes is written within a moment of the change (the saber's model, hilts, the font
// library). A style is the exception: it lives in the editor until Save. So while the editor has unsaved work it
// writes a draft a moment after each change, and clears it when the work is saved or the owner chooses to leave
// without saving. A draft found when Hiltwright starts (or the page reloads, or a page fault is cleared) is work a
// crash took away: a note offers it back.

import { useCallback, useEffect, useState } from 'react';
import { DRAFT_DELAY_MS, STYLE_DRAFT_KEY, asStyleDraft, type StyleDraft } from './styleDraftModel';

export { STYLE_DRAFT_KEY, asStyleDraft, draftName, type EditorDraft, type StyleDraft } from './styleDraftModel';

const api = () => window.hiltwright;

/**
 * Keep `value` on disk while it is not null, a moment after it last changed; clear the draft when it becomes null.
 * `discard()` clears it at once and stops the editor writing it again on the way out (Leave without saving).
 * Paused (an offer of an older draft is still open), nothing is written or cleared.
 */
export function useKeepDraft(value: StyleDraft | null, paused: boolean, deps: unknown[]): { discard: () => void; saved: () => void } {
  const [state] = useState(() => ({ timer: null as ReturnType<typeof setTimeout> | null, pending: null as StyleDraft | null, written: false, discarded: false }));
  const write = useCallback((d: StyleDraft) => {
    state.pending = null; state.written = true;
    void api().drafts.put(STYLE_DRAFT_KEY, d).catch((err: unknown) => console.warn(`[editor] the unsaved style could not be kept against a crash: ${String(err)}`));
  }, [state]);
  useEffect(() => {
    if (paused || state.discarded) return;
    if (state.timer) { clearTimeout(state.timer); state.timer = null; }
    if (!value) {
      state.pending = null;
      if (state.written) { state.written = false; void api().drafts.clear(STYLE_DRAFT_KEY).catch(() => undefined); }
      return;
    }
    state.pending = value;
    state.timer = setTimeout(() => { state.timer = null; write(value); }, DRAFT_DELAY_MS);
  }, [paused, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  // Leaving the editor (another page, a page fault) writes what is waiting, unless the owner threw it away.
  useEffect(() => () => {
    if (state.timer) clearTimeout(state.timer);
    if (state.pending && !state.discarded) write(state.pending);
  }, [state, write]);
  const drop = useCallback((forGood: boolean) => {
    if (forGood) state.discarded = true;
    state.pending = null; state.written = false;
    if (state.timer) { clearTimeout(state.timer); state.timer = null; }
    void api().drafts.clear(STYLE_DRAFT_KEY).catch(() => undefined);
  }, [state]);
  return {
    discard: useCallback(() => drop(true), [drop]),
    // The work is saved: nothing to keep, even if the editor closes before it hears it is no longer unsaved (Save and leave).
    saved: useCallback(() => drop(false), [drop]),
  };
}

export interface DraftOffer { draft: StyleDraft; savedAt: string; crashed: boolean }

/**
 * The offer of a draft left behind: read when the page starts, and again whenever `check()` is called (a page fault
 * was cleared). `take()` hands the draft over for the editor; `dismiss()` throws it away.
 */
export function useDraftOffer(): { offer: DraftOffer | null; check: () => void; take: () => StyleDraft | null; dismiss: () => void } {
  const [offer, setOffer] = useState<DraftOffer | null>(null);
  const check = useCallback(() => {
    void Promise.all([
      api().drafts.get(STYLE_DRAFT_KEY).catch(() => null),
      api().app.pageCrash().catch(() => null),
    ]).then(([found, crash]) => {
      const draft = asStyleDraft(found?.value);
      if (!found || !draft) { setOffer(null); return; }
      console.log(`[editor] found an unsaved style from ${found.savedAt}${crash ? ` (the page stopped: ${crash.reason})` : ''}`);
      setOffer({ draft, savedAt: found.savedAt, crashed: !!crash });
    });
  }, []);
  useEffect(check, [check]);
  const take = useCallback(() => { const d = offer?.draft ?? null; setOffer(null); return d; }, [offer]);
  const dismiss = useCallback(() => { setOffer(null); void api().drafts.clear(STYLE_DRAFT_KEY).catch(() => undefined); console.log('[editor] the unsaved style was discarded'); }, []);
  return { offer, check, take, dismiss };
}
