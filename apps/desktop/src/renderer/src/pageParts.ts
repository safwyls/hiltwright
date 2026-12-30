// Finding things on the page and bringing them into view, for the guided tour (Tour.tsx) and for the ring the assistant
// draws around what it means (PointRing.tsx). Parts of a page go by their `data-tour` names; single things in a list, such
// as one style or one font, by `data-item`, which is their kind and their id ("style:hw_fire"); and a button, tab, field
// or heading by the words on it.

import type { ShowKind } from '../../shared/appTools';
import { hidden, nameOf, squash } from './pageText';
import type { Rect } from './tourEngine';

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
export const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

const takesRoom = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
const firstShown = (selector: string): HTMLElement | null => [...document.querySelectorAll<HTMLElement>(selector)].find((el) => !el.closest('.tour') && takesRoom(el)) ?? null;

/** The page's element for a `data-tour` name: the first one that is shown, outside the tour itself. */
export const findPart = (name: string): HTMLElement | null => firstShown(`[data-tour="${CSS.escape(name)}"]`);

/** The `data-item` of one thing in a list. */
export const itemOf = (what: ShowKind, id: string | number): string => `${what}:${id}`;
/** Every thing of a kind the page shows, with its name (`data-name`, or its id) and the words on it. */
export function itemsShown(what: ShowKind): { id: string; name: string; text: string }[] {
  const start = itemOf(what, '');
  return [...document.querySelectorAll<HTMLElement>(`[data-item^="${start}"]`)].filter(takesRoom)
    .map((el) => { const id = el.dataset.item!.slice(start.length); return { id, name: el.dataset.name ?? id, text: squash(el.textContent ?? '') }; });
}

const LABELLED = 'button, [role="button"], [role="tab"], [role="option"], [role="radio"], [role="switch"], input, textarea, select, h1, h2, h3, h4, .label';
/**
 * The button, tab, field or heading under `root` that says `words`: the one that says just that, else the one that says
 * it with the least around it.
 */
export const findLabelled = (words: string, root: Element): HTMLElement | null => labelled(words, root, (el) => takesRoom(el) && !hidden(el));
function labelled(words: string, root: Element, counts: (el: HTMLElement) => boolean): HTMLElement | null {
  const asked = squash(words).toLowerCase();
  if (!asked) return null;
  let best: { el: HTMLElement; extra: number } | null = null;
  for (const el of root.querySelectorAll<HTMLElement>(LABELLED)) {
    if (!counts(el)) continue;
    for (const said of [squash(el.textContent ?? ''), nameOf(el)]) {
      if (!said.toLowerCase().includes(asked)) continue;
      const extra = said.length - asked.length;
      if (!best || extra < best.extra) best = { el, extra };
    }
  }
  if (!best) return null;
  // A field is drawn by the box around it.
  return best.el.closest<HTMLElement>('.field, .input') ?? best.el;
}

/** The tab to open for what says `words`, on a page that keeps what its closed tabs hold, hidden (Settings.tsx). */
export function tabHolding(words: string, root: Element): HTMLElement | null {
  for (const pane of root.querySelectorAll<HTMLElement>('[role="tabpanel"][hidden]')) {
    const tab = document.getElementById(pane.getAttribute('aria-labelledby') ?? '');
    if (tab && labelled(words, pane, () => true)) return tab;
  }
  return null;
}

/** What a ring goes around: a part's `data-tour` name, one thing's `data-item` (which has a colon in it), or an element. */
export type Target = string | HTMLElement;
export const findTarget = (t: Target): HTMLElement | null =>
  (typeof t !== 'string' ? (t.isConnected && takesRoom(t) ? t : null) : t.includes(':') ? firstShown(`[data-item="${CSS.escape(t)}"]`) : findPart(t));

/** Look for something until it is there, or for `ms`. */
export async function waitFor<T>(find: () => T | null, ms: number): Promise<T | null> {
  const until = Date.now() + ms;
  for (;;) {
    const found = find();
    if (found !== null || Date.now() > until) return found;
    await sleep(80);
  }
}
export const waitForPart = (name: string, ms: number): Promise<HTMLElement | null> => waitFor(() => findPart(name), ms);
/**
 * Bring the target into view by scrolling the panels it is in, up or down, and `sideways` too where the page is beside
 * the assistant in a narrow window. `middle`: when it was out of sight, to the middle of its panel, with what is around it.
 * Never a box that hides its overflow: those are the window's own frame, and scrolling them would shift the whole app.
 */
export function reveal(el: HTMLElement, sideways = false, middle = false): void {
  const scrolls = (v: string) => v === 'auto' || v === 'scroll';
  for (let box = el.parentElement; box && box !== document.body; box = box.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(box);
    const b = box.getBoundingClientRect(); const r = el.getBoundingClientRect();
    if (scrolls(overflowY) && box.scrollHeight > box.clientHeight) {
      if (middle && (r.top < b.top || r.bottom > b.bottom) && r.height < b.height) box.scrollTop += (r.top + r.height / 2) - (b.top + b.height / 2);
      else if (r.top < b.top) box.scrollTop -= b.top - r.top + 8;
      else if (r.bottom > b.bottom) box.scrollTop += Math.min(r.bottom - b.bottom + 8, r.top - b.top - 8);
    }
    if (sideways && scrolls(overflowX) && box.scrollWidth > box.clientWidth) {
      if (r.left < b.left) box.scrollLeft -= b.left - r.left + 8;
      else if (r.right > b.right) box.scrollLeft += Math.min(r.right - b.right + 8, r.left - b.left - 8);
    }
  }
}
/** Where an element shows: its box, less what the panels around it cut off. Null while none of it shows. */
export function shownRect(el: HTMLElement): Rect | null {
  let { left, top, right, bottom } = el.getBoundingClientRect();
  for (let box = el.parentElement; box && box !== document.body; box = box.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(box);
    if (!/auto|scroll|hidden|clip/.test(`${overflowX} ${overflowY}`)) continue;
    const b = box.getBoundingClientRect();
    left = Math.max(left, b.left); top = Math.max(top, b.top); right = Math.min(right, b.right); bottom = Math.min(bottom, b.bottom);
  }
  return right - left > 1 && bottom - top > 1 ? { left, top, width: right - left, height: bottom - top } : null;
}
export const rectOf = (el: Element): Rect => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; };
export const sameRect = (a: Rect | null, b: Rect | null) => (!a || !b ? a === b : Math.abs(a.left - b.left) < 1 && Math.abs(a.top - b.top) < 1 && Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1);
