// Hiltwright's own styles (lookLibrary.ts) as something to search in plain words and build on. Their descriptions say
// what a blade does the way an owner would, which ProffieOS's template notes do not. A style that leans on the shared
// wrapper is unwrapped here into plain ProffieOS layers, so its parts can go into any other style.

import { LIBRARY_LOOKS, LOOK_FX, type LibraryLook } from './lookLibrary';
import { WORTH, bestMatches, matches, wordsForStyle } from './lookup';
import { cloneNode, parseStyle, type Node } from './styleTree';

const body = (define: string): Node => parseStyle(define.replace(/^\s*using\s+\w+\s*=\s*/, '').replace(/;\s*$/, ''));
/** The body of one of the shared wrappers, read from LOOK_FX so it cannot drift from what is compiled. */
const wrapper = (name: string): Node => {
  const m = new RegExp(`using ${name} = ([^;]*);`).exec(LOOK_FX);
  if (!m) throw new Error(`No ${name} in LOOK_FX`);
  return parseStyle(m[1]);
};
const fill = (n: Node, by: Record<string, Node>): Node => (Object.hasOwn(by, n.name) ? cloneNode(by[n.name]) : { ...n, args: n.args.map((a) => fill(a, by)) });

/** One of our styles as plain ProffieOS layers, with nothing of ours left to look up. */
export function libraryTree(look: LibraryLook): Node {
  let t = body(look.define);
  if (t.name === 'HwFx') t = fill(wrapper('HwFx'), { BASE: t.args[0] });
  if (t.name === 'HwFxTr') t = fill(wrapper('HwFxTr'), { BASE: t.args[0], OUT_TR: t.args[1], IN_TR: t.args[2] });
  // Layers in the base are the same blade as those layers one level up, and up there each can be edited by itself.
  if (t.name === 'Layers' && t.args[0]?.name === 'Layers') t = { ...t, args: [...t.args[0].args, ...t.args.slice(1)] };
  return t;
}

/** How many layers the shared wrapper adds after a style's own: the effects, then ignition and retraction. */
const SHARED = wrapper('HwFxTr').args.length - 1;

export interface LibraryStyle {
  look: LibraryLook;
  /** The base and the layers that make the style what it is, without the shared effects. The whole style when it uses none of them. */
  own: Node[];
  /** Its ignition and retraction layer, when that is not the usual one. */
  ignition: Node | null;
}

export function libraryStyle(look: LibraryLook): LibraryStyle {
  const tree = libraryTree(look);
  if (!look.usesFx) return { look, own: [tree], ignition: null };
  return { look, own: tree.args.slice(0, -SHARED), ignition: body(look.define).name === 'HwFxTr' ? tree.args[tree.args.length - 1] : null };
}

/** What is known of a style, one of ours or the owner's, for bestMatches. */
// "White" is one of the words for a hot tip, and says nothing here: a colour can go on any style.
export const styleParts = (l: { id: string; name: string; description: string; by?: string }): string[] => [l.name, `${wordsForStyle(l.id).replace(COLOUR_WORD, '')} ${l.by ?? ''}`, l.description];

/** Blade colours by name, as they should look lit (#rrggbb, bladeColour.ts). */
const COLOURS: Record<string, string> = {
  red: '#ff0000', orange: '#ff6a00', amber: '#ffa000', gold: '#ffb400', yellow: '#ffd000', green: '#22ff3c', teal: '#00e0b0', cyan: '#00e5ff',
  blue: '#2a6bff', purple: '#9a30ff', violet: '#9a30ff', magenta: '#ff00c8', pink: '#ff4fa8', white: '#ffffff',
};
const COLOUR_WORD = new RegExp(`\\b(?:${Object.keys(COLOURS).join('|')})\\b`, 'g');
/** What is said of a colour, not of the blade: "bright white" is no flare, and "dark red" no dark blade. */
const SHADE = new RegExp(`\\b(?:bright|dark|deep|soft|light|pale|rich|vivid)\\s+(?=(?:${Object.keys(COLOURS).join('|')})\\b)`, 'g');
/** The colour an owner's words name first, as it should look lit. Null when they name none. */
export function colourNamed(said: string): string | null { const m = said.toLowerCase().match(COLOUR_WORD); return m && COLOURS[m[0]]; }

/** The plain blade: what somebody wants who asks for a colour and nothing else. */
const PLAIN = 'hw_blade';
/** The film look, which a saber asked for by whose it is has unless they say more: one colour, with a shiver in it. */
const FILM = 'hw_film';
/** Sabers owners ask for by whose they are: the style of ours that looks like it, and its colour. No style's words would say either. */
const SABERS: { who: string; said: RegExp; style: string; colour: string }[] = [
  { who: 'Obi-Wan Kenobi', said: /\bobi[ -]?wan\b|\bkenobi\b/, style: FILM, colour: COLOURS.blue },
  { who: 'Anakin Skywalker', said: /\banakin\b/, style: FILM, colour: COLOURS.blue },
  { who: 'Luke Skywalker', said: /\bluke\b/, style: FILM, colour: COLOURS.green },
  { who: 'Leia Organa', said: /\bleia\b/, style: FILM, colour: COLOURS.blue },
  { who: 'Rey', said: /\brey\b/, style: FILM, colour: COLOURS.yellow },
  { who: 'Yoda', said: /\byoda\b/, style: FILM, colour: COLOURS.green },
  { who: 'Qui-Gon Jinn', said: /\bqui[ -]?gon\b/, style: FILM, colour: COLOURS.green },
  { who: 'Mace Windu', said: /\bmace\b|\bwindu\b/, style: FILM, colour: COLOURS.purple },
  { who: 'Ahsoka Tano', said: /\bahsoka\b/, style: FILM, colour: COLOURS.white },
  { who: 'Darth Vader', said: /\bvader\b/, style: FILM, colour: COLOURS.red },
  { who: 'Darth Maul', said: /\bmaul\b/, style: FILM, colour: COLOURS.red },
  { who: 'Count Dooku', said: /\bdooku\b/, style: FILM, colour: COLOURS.red },
  { who: 'Darth Sidious', said: /\bsidious\b|\bpalpatine\b/, style: FILM, colour: COLOURS.red },
  { who: 'Kylo Ren', said: /\bkylo\b/, style: 'hw_unstable', colour: COLOURS.red },
  { who: 'the Darksaber', said: /\bdark ?saber\b|\bdin djarin\b/, style: 'hw_dark', colour: COLOURS.white },
];

/**
 * The well-known saber an owner's words name, and what else they say of it. Null when they name none. Its colour is the
 * one they say, when they say one: some of these people have had more than one saber.
 */
export function knownSaber(query: string): { who: string; style: string; colour: string; rest: string } | null {
  const asked = query.toLowerCase();
  const s = SABERS.find((x) => x.said.test(asked));
  // "Old" and "original" say which of somebody's sabers is meant, where of a style they mean a retro flicker.
  return s ? { who: s.who, style: s.style, colour: colourNamed(asked) ?? s.colour, rest: asked.replace(new RegExp(s.said.source, 'g'), ' ').replace(COLOUR_WORD, ' ').replace(/\bdarth\b|\bskywalker\b|\bren\b|\bold\b|\boriginal\b|\bclassic\b|'s\b/g, ' ').trim() } : null;
}

/**
 * The styles an owner's words mean, best first. Words that name a colour or a well-known saber mean a blade that looks
 * like that, and one word that turns up in a description does not outweigh it: "soft white" once brought up Lava lamp,
 * which is soft, and orange. Then it takes a style's name, one of the other words for it, or two words of its description.
 */
export function stylesMeant<T extends Parameters<typeof styleParts>[0]>(query: string, have: readonly T[], most = 4): T[] {
  const known = knownSaber(query);
  if (!known && !colourNamed(query)) return bestMatches(query, have, styleParts, most);
  if (known) {
    // One that is named after that saber is the one they mean.
    const theirs = have.filter((l) => knownSaber(l.name)?.who === known.who);
    if (theirs.length) { const best = bestMatches(query, theirs, styleParts, most); return best.length ? best : theirs.slice(0, most); }
  }
  const found = matches(known ? known.rest : query.toLowerCase().replace(SHADE, ''), have, styleParts).filter((f) => f.score >= WORTH[1]).slice(0, most).map((f) => f.x);
  return found.length ? found : have.filter((l) => l.id === (known?.style ?? PLAIN));
}

/** What a search box shows for what is typed: styles named so or made by them, then those the words mean, best first. */
export function searchStyles<T extends { id: string; name: string; description: string; by?: string }>(query: string, have: readonly T[]): T[] {
  const q = query.trim().toLowerCase(); if (!q) return [...have];
  const named = have.filter((l) => l.name.toLowerCase().includes(q) || (l.by ?? '').toLowerCase().includes(q));
  return [...named, ...bestMatches(q, have.filter((l) => !named.includes(l)), styleParts, 12)];
}

const SEARCHED = LIBRARY_LOOKS.filter((l) => !l.roles.includes('motor'));

/** Our styles that answer an owner's words, best first. */
export const findLibraryStyles = (query: string, most = 4): LibraryStyle[] => stylesMeant(query, SEARCHED, most).map(libraryStyle);

/** One of our styles by its name, in any case. */
export const libraryStyleNamed = (name: string): LibraryLook | null => SEARCHED.find((l) => l.name.toLowerCase() === name.trim().toLowerCase()) ?? null;

/** The names of our styles. */
export const libraryNames = (): string[] => SEARCHED.map((l) => l.name);

/** All our styles, those an owner's words fit first: a model matches ideas to a list better than any word search does. */
export function libraryList(query: string): { likely: LibraryLook[]; rest: LibraryLook[] } {
  const likely = stylesMeant(query, SEARCHED);
  return { likely, rest: SEARCHED.filter((l) => !likely.includes(l)) };
}
