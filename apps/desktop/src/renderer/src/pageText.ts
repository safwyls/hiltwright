// A page as words, for the assistant's read_page: its headings, text, buttons and fields in the order they stand, with
// what each field says and which choices are on. Only what the owner can see, and what a closed tab of the page holds, which
// is said to be there. A drawing is read by its label, when it has one. Other hidden parts, other drawings and passwords are left out, and so are e-mail addresses, port names and folders, which answer nothing.

import { rgbTemplate } from '@hiltwright/core';

const SKIP = new Set(['SCRIPT', 'STYLE', 'CANVAS', 'TEMPLATE', 'NOSCRIPT', 'IMG', 'VIDEO', 'AUDIO', 'DATALIST']);
const INLINE = new Set(['A', 'B', 'I', 'EM', 'STRONG', 'SPAN', 'CODE', 'SMALL', 'LABEL', 'ABBR', 'SUP', 'SUB', 'MARK']);
/** The most of a page that is read: more is cut short, and says so. */
export const PAGE_TEXT_MAX = 8000;

export const squash = (s: string) => s.replace(/\s+/g, ' ').trim();
const plain = (s: string) => s.replace(/[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[a-z]{2,}/gi, '(an e-mail address)').replace(/\bCOM\d{1,3}\b/g, '(a port)').replace(/\/dev\/(?:cu|tty)[\w.-]+/g, '(a port)')
  // A folder's name can hold spaces, so what follows on its line goes with it.
  .replace(/\b[A-Za-z]:[\\/][^\n"\]]*|(?<![\w.])\/(?:Users|home|Volumes|private|Library|Applications)\/[^\n"\]]*/g, '(a folder)');

export function hidden(el: Element): boolean {
  if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') return true;
  const s = getComputedStyle(el);
  return s.display === 'none' || s.visibility === 'hidden';
}

/** The words that name a field: its aria-label, or the label it stands in or is named by. */
export function nameOf(el: Element): string {
  const own = el.getAttribute('aria-label');
  if (own) return squash(own);
  const by = el.getAttribute('aria-labelledby');
  if (by) return squash(by.split(/\s+/).map((id) => el.ownerDocument.getElementById(id)?.textContent ?? '').join(' '));
  const label = el.closest('label') ?? (el.id ? el.ownerDocument.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null);
  return squash(label?.textContent ?? '') || squash(el.getAttribute('placeholder') ?? '');
}

const on = (el: Element, attr: string) => el.getAttribute(attr) === 'true';

function button(el: Element): string {
  const words = squash(el.textContent ?? '');
  const name = squash(el.getAttribute('aria-label') ?? '') || words;
  if (!name) return '';
  const off = (el as HTMLButtonElement).disabled === true || on(el, 'aria-disabled');
  if (el.getAttribute('aria-haspopup') === 'listbox') return `[Choice "${name}": ${words || 'none'}${off ? ', not available now' : ''}]`;
  const role = el.getAttribute('role');
  const chosen = on(el, 'aria-selected') || on(el, 'aria-pressed') || on(el, 'aria-checked') || el.getAttribute('aria-current') === 'page';
  // A row of a list says more than its button's name does.
  const said = role === 'option' && words ? words : name;
  return `[${role === 'tab' ? 'Tab' : role === 'option' || role === 'radio' ? 'Choice' : 'Button'} "${said}"${chosen ? ', chosen' : ''}${off ? ', not available now' : ''}]`;
}

function field(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement): string {
  const name = nameOf(el) || 'no name'; const off = el.disabled ? ', not available now' : '';
  if (el instanceof HTMLSelectElement) return `[Choice "${name}": ${squash(el.selectedOptions[0]?.textContent ?? '') || 'none'}${off}]`;
  const type = el instanceof HTMLInputElement ? el.type : 'text';
  if (type === 'hidden') return '';
  if (type === 'password') return `[Field "${name}": not read${off}]`;
  if (type === 'checkbox' || type === 'radio') return `[Tick box "${name}": ${(el as HTMLInputElement).checked ? 'on' : 'off'}${off}]`;
  if (type === 'button' || type === 'submit') return `[Button "${squash(el.value) || name}"${off}]`;
  // A colour field shows the colour as it looks lit, and says which LED values give it (ColourSwatch.tsx), which the
  // assistant can hand back without the colour drifting.
  const led = type === 'color' ? el.dataset.led : undefined;
  return `[Field "${name}": ${squash(el.value) || 'empty'}${led ? `, LED values ${rgbTemplate(led)}` : ''}${off}]`;
}

/** A drawing that says in words what it shows, such as the board's pads on Wiring, with what is marked in it. */
function drawing(el: Element): string {
  const says = squash(el.getAttribute('aria-label') ?? '');
  if (!says || hidden(el)) return '';
  const marked = [...el.querySelectorAll('[role="checkbox"]')].filter((c) => on(c, 'aria-checked')).map(nameOf);
  return `[Drawing "${says}"${marked.length ? `, marked: ${marked.join(', ')}` : ''}]`;
}

/** The page under `root` in words. */
export function pageText(root: Element, max = PAGE_TEXT_MAX): string {
  const lines: string[] = [];
  let line = '';
  const flush = () => { const t = squash(line); if (t) lines.push(t); line = ''; };
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) { line += (node.nodeValue ?? '').replace(/\s+/g, ' '); return; }
    if (!(node instanceof Element)) return;
    if (node.tagName.toUpperCase() === 'SVG') { line += ` ${drawing(node)} `; return; }
    if (SKIP.has(node.tagName.toUpperCase())) return;
    const closedTab = node.getAttribute('role') === 'tabpanel' && node.hasAttribute('hidden');
    if (hidden(node) && !closedTab) return;
    const tag = node.tagName;
    if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement || node instanceof HTMLSelectElement) { line += ` ${field(node)} `; return; }
    const role = node.getAttribute('role');
    if (tag === 'BUTTON' || role === 'button' || role === 'tab' || role === 'option') { line += ` ${button(node)} `; return; }
    if (/^H[1-6]$/.test(tag)) { flush(); line = squash(node.textContent ?? ''); if (line) line = `# ${line}`; flush(); return; }
    // A note is a line of its own whatever it is made of, or the next one would take its place.
    const inline = INLINE.has(tag) && !/^(alert|status)$/.test(role ?? '') && !node.classList.contains('note');
    if (!inline) flush();
    if (closedTab) { line = `(In the tab "${nameOf(node)}", which is not open:)`; flush(); }
    // The app's notes carry their weight in colour.
    if (node.classList.contains('note')) line = node.classList.contains('red') ? 'Error: ' : node.classList.contains('amber') ? 'Warning: ' : node.classList.contains('green') ? 'Done: ' : 'Note: ';
    for (const c of node.childNodes) walk(c);
    // Pieces side by side are apart on the page, though nothing stands between them in it.
    if (inline) line += ' '; else flush();
  };
  walk(root);
  flush();
  const out = plain(lines.join('\n'));
  return out.length > max ? `${out.slice(0, max)}\n(The rest of the page is left out.)` : out;
}
