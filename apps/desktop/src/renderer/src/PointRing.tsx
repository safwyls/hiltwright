// The ring the assistant draws around what it means on a page (assistantActions.ts show and point_at). The page under it works
// as usual: the first press anywhere outside the chat, another page, or a while without either takes the ring away.

import { useEffect, useRef, useState } from 'react';
import { findTarget, sameRect, shownRect, type Target } from './pageParts';
import type { Rect } from './tourEngine';

const LASTS_MS = 15_000;
/** Room between the part and the ring. */
const HALO = 5;

/** `n` counts the times something was pointed at, so the same part can be ringed again. */
export interface Pointed { part: Target; n: number }

export function PointRing({ at, page, onEnd }: { at: Pointed; page: string; onEnd: () => void }) {
  const [rect, setRect] = useState<Rect | null>(() => { const el = findTarget(at.part); return el && shownRect(el); });
  const end = useRef(onEnd); end.current = onEnd;
  const from = useRef(page);
  useEffect(() => { if (page !== from.current) end.current(); }, [page]);
  useEffect(() => {
    // The part can move as its page settles, be scrolled away, or go when the owner opens something else.
    const follow = setInterval(() => { const el = findTarget(at.part); const r = el && shownRect(el); setRect((old) => (sameRect(old, r) ? old : r)); }, 200);
    const over = setTimeout(() => end.current(), LASTS_MS);
    const press = (e: PointerEvent) => { if (!(e.target as Element | null)?.closest?.('.assist')) end.current(); };
    window.addEventListener('pointerdown', press, true);
    return () => { clearInterval(follow); clearTimeout(over); window.removeEventListener('pointerdown', press, true); };
  }, [at.part, at.n]);
  if (!rect) return null;
  return <div className="pointring" aria-hidden="true" data-testid="point-ring" style={{ left: rect.left - HALO, top: rect.top - HALO, width: rect.width + 2 * HALO, height: rect.height + 2 * HALO }} />;
}
