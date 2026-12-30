// One thing the assistant wants the owner to see (assistantActions.ts show): the style, font, preset or person a page
// should pick out, as if the owner had found it and clicked it. App.tsx hands it to the page it is on. The page clears
// what would hide it, such as a search or a folded group, and selects it; the assistant then scrolls to it and rings it.

import { useEffect, useRef } from 'react';
import { SIMULATED_LOOKS, type LookDef } from '@hiltwright/core';
import type { AppPage, ShowKind } from '../../shared/appTools';

/** `id` empty: no one thing yet, only have the whole list in view. `colour`: a base colour to try on a style in the demo room. */
export interface ToShow { what: ShowKind; id: string; colour?: string | null }
/** `n` counts the times something was shown, so the same thing can be shown again. */
export interface Showing extends ToShow { page: AppPage; n: number }

/** What a page has shown already: a page drawn afresh later does not go back to it. */
const shown = new WeakSet<Showing>();

/** Do what a page does to show a thing, once for each time it is asked to, when `ready` says its lists are read. */
export function useShowing(show: Showing | null | undefined, ready: boolean, act: (s: Showing) => void): void {
  const run = useRef(act); run.current = act;
  useEffect(() => {
    if (!show || !ready || shown.has(show)) return;
    shown.add(show);
    run.current(show);
  }, [show, ready]);
}

/** Whether the demo room lists a style, ours or the owner's. `simulates`: whether the blade simulator can run one of theirs. */
export const inDemoRoom = (l: LookDef, simulates: (id: string) => boolean): boolean =>
  (l.source === 'starter' ? SIMULATED_LOOKS.includes(l.id) && (l.roles.includes('main') || l.roles.includes('side')) : simulates(l.id));
