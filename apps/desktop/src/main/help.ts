/// <reference types="vite/types/importMeta.d.ts" />
// Hiltwright's own help pages, for the assistant to answer from (assistant.ts). They are the website's
// (site/content/docs), built into the app as text, so an answer matches the version the owner has and needs no
// connection. A question is matched to the sections that share its rarer words, and only those are read.

import type { AppPage } from '../shared/appTools';

export interface HelpSection { page: string; title: string; heading: string; text: string }

/** How much of the help one question brings back, in characters, and from how many sections. */
const MAX_TEXT = 6500;
const MAX_SECTIONS = 4;

/** The help page about each page of the app. */
export const HELP_FOR: Record<AppPage, string> = {
  armory: 'armory', wiring: 'wiring', fonts: 'fonts', presets: 'presets', display: 'display', card: 'card', build: 'build-and-install',
  'live-presets': 'live-presets', diag: 'diagnostics', 'live-card': 'fonts-and-sd',
  looks: 'styles', editor: 'style-editor', library: 'font-library', visualizers: 'visualizers', 'viz-editor': 'visualizers', contributors: 'contributors', demo: 'demo-room', settings: 'settings', about: 'settings',
};

/** A page of the help as its sections. Pictures go, and a link keeps only its words. */
export function helpSections(page: string, markdown: string): HelpSection[] {
  const head = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(markdown);
  const title = /^title:\s*(.+)$/m.exec(head?.[1] ?? '')?.[1].trim() ?? page;
  const body = markdown.slice(head?.[0].length ?? 0).replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  const out: HelpSection[] = [];
  for (const part of body.split(/^(?=#{2,4} )/m)) {
    const h = /^#{2,4} (.+)$/m.exec(part);
    const heading = part.startsWith('#') && h ? h[1].trim() : '';
    const text = (heading ? part.slice(part.indexOf('\n') + 1) : part).replace(/\n{3,}/g, '\n\n').trim();
    if (text) out.push({ page, title, heading, text });
  }
  return out;
}

const COMMON = new Set('a an and are as at be but by can do does for from get how i if in is it its like me my no not of on one or so that the then there this to up use what when where which who why will with you your hiltwright saber'.split(' '));
/** Words an owner may use for what the help calls something else, each group read as one word. Without their endings, as `words` leaves them. */
const ALIKE = ['connect connection detect plug plugg recognis recogniz unplugg', 'backup restore restor undo revert putback', 'volume loud loudnes quiet', 'delete delet remove remov erase eras', 'color colour', 'favourite favorite', 'price free cost pay', 'guess gues suggest'];
const SAME = new Map(ALIKE.flatMap((g) => { const ws = g.split(' '); return ws.map((w) => [w, ws[0]] as const); }));
/** The words that say what a text is about, each once, without plural endings. */
function words(text: string): Set<string> {
  const all = text.toLowerCase().replace(/\bput(?:ting)? ((?:\w+ ){0,3})back\b/g, '$1 putback').match(/[a-z0-9]+/g) ?? [];
  return new Set(all.filter((w) => !COMMON.has(w) && w.length > 1).map((w) => (w.length > 3 ? w.replace(/(?:ies|es|s|ing|ed)$/, '') : w)).map((w) => SAME.get(w) ?? w));
}

/** The sections of the help that answer a question best, best first. `near`: the help page of where the owner is. */
export function searchHelp(sections: readonly HelpSection[], question: string, near: string | null = null): HelpSection[] {
  const asked = words(question);
  const read = sections.map((s) => ({ s, text: words(s.text), head: words(`${s.title} ${s.heading}`) }));
  const rare = new Map([...asked].map((w) => [w, Math.log(1 + read.length / (1 + read.filter((r) => r.text.has(w) || r.head.has(w)).length))]));
  const scored = read.map((r) => {
    let score = 0;
    for (const w of asked) score += (r.head.has(w) ? 2.5 : r.text.has(w) ? 1 : 0) * rare.get(w)!;
    return { s: r.s, score: score * (r.s.page === near ? 1.4 : 1) };
  }).filter((r) => r.score > 0).sort((a, b) => b.score - a.score);
  // Nothing in common with the question: how the page the owner is on begins.
  if (!scored.length) return sections.filter((s) => s.page === near).slice(0, 1);
  return scored.slice(0, MAX_SECTIONS).filter((r) => r.score >= scored[0].score * 0.35).map((r) => r.s);
}

let pages: HelpSection[] | null = null;
function allHelp(): HelpSection[] {
  if (pages) return pages;
  const files = import.meta.glob<string>('../../../../site/content/docs/*.md', { query: '?raw', import: 'default', eager: true });
  return pages = Object.entries(files).flatMap(([path, text]) => helpSections(/([\w-]+)\.md$/.exec(path)![1], text));
}

/** What the help says about a question, for the model. */
export function readHelp(question: unknown, page: AppPage | null): { ok: boolean; text: string } {
  if (typeof question !== 'string' || !question.trim()) return { ok: false, text: 'Say what to look for.' };
  const found = searchHelp(allHelp(), question.slice(0, 400), page ? HELP_FOR[page] : null);
  if (!found.length) return { ok: true, text: 'The help says nothing about that. Say so, and do not guess at how Hiltwright does it.' };
  let room = MAX_TEXT;
  const parts: string[] = [];
  for (const s of found) {
    if (room < 200) break;
    const text = s.text.length > room ? `${s.text.slice(0, room)}…` : s.text;
    parts.push(`## ${s.title}${s.heading ? ` › ${s.heading}` : ''}\n${text}`);
    room -= text.length;
  }
  // Something that went wrong has many names: what else the help says about trouble is listed, to be asked for by name.
  const more = allHelp().filter((s) => s.page === 'troubleshooting' && s.heading && !found.includes(s)).map((s) => s.heading);
  return { ok: true, text: `${parts.join('\n\n')}\n\nIf that does not answer it, ask again in other words. The help on problems also has: ${more.join('; ')}.` };
}
