// What the style editor's Add panel offers. Browsing shows one shelf at a time, since 99 parts and the ProffieOS templates
// make too long a list to read down. A shelf is sorted under short headings. A search looks through all of it at once.

import { RECIPES, newLayer, parseStyle, partById, partsMeant, type CatEntry, type Node, type StylePart } from '@hiltwright/core';
import { describe, friendly, layerPickList } from './treeWords';

/** One thing to add: a part, or a layer made from a recipe or a template. */
export interface Choice { key: string; name: string; says: string; part?: StylePart; layer?: () => Node; doc?: string }
export interface Section { title: string; choices: Choice[] }

export type ShelfId = 'moving' | 'place' | 'swing' | 'angle' | 'hit' | 'hold' | 'base' | 'power' | 'templates';
interface Shelf { id: ShelfId; name: string; about: string; parts: [title: string, ids: string][] }

/** What goes on top first, then what takes the place of the base or the ignition, then ProffieOS's own templates. */
export const SHELVES: readonly Shelf[] = [
  { id: 'moving', name: 'Moving', about: 'Moves over the blade all the time. One or two of these in a style is plenty.', parts: [
    ['Lights that stay put', 'stars ornaments gold_bulbs taking_turns'], ['Running along the blade', 'chase tracers rain surge scanner'],
    ['All over the blade', 'sparkle grain smoke blobs arcs'], ['Pulsing', 'heartbeat core dips'], ['With the sound', 'loudness meter'],
  ] },
  { id: 'place', name: 'One place', about: 'Stays on one stretch of the blade.', parts: [['', 'tip candle_tip emitter spot beacon rings']] },
  { id: 'swing', name: 'Swing', about: 'Shows when you swing the saber.', parts: [['', 'swing_wash swing_fill swing_tip swing_streaks swing_sparks swing_fire swing_shudder swing_trail hard_swing']] },
  { id: 'angle', name: 'Tilt & twist', about: 'Answers where the blade points, or a turn of the hilt.', parts: [['Tilt', 'raise lower pour rolling_ball'], ['Twist', 'twist twist_slide']] },
  { id: 'hit', name: 'Hits', about: 'Shows for a moment when something happens.', parts: [
    ['Clash', 'clash_flash clash_spot clash_sparks clash_shock clash_rings clash_heat'], ['Blaster shot', 'blast_mark blast_ring blast_burn'],
    ['Stab and Force', 'stab_tip stab_flood force_glow force_wave'],
  ] },
  { id: 'hold', name: 'Lockups', about: 'Shows for as long as you hold a lockup, a drag, a melt or a lightning block.', parts: [
    ['Lockup', 'lockup_spot lockup_grind lockup_tremble'], ['Drag and melt', 'drag_tip drag_sparks melt'], ['Lightning block', 'lightning lightning_storm'],
  ] },
  { id: 'base', name: 'Base blade', about: 'The blade under every layer. A style has one, so a new base takes the place of the old one.', parts: [
    ['Calm', 'steady film hum breathe dark_core'], ['More than one colour', 'two_tone three_tone split candy rainbow colour_cycle two_colour_pulse'],
    ['Flowing', 'flow weave ripple rush downhill aurora'], ['Fiery and rough', 'fire embers cracks'],
  ] },
  { id: 'power', name: 'On & off', about: 'Shows as the blade switches on or off, or just before and after.', parts: [
    ['Takes the place of the ignition', 'wipe spark_tip from_middle fade stutter'], ['On top of the ignition', 'ignition_flash hot_hilt'],
    ['Before the blade lights, when the font has a preon sound', 'charge_up hilt_glow drawn_in sputter crackle three_pulses'],
    ['After the blade goes out, when the font has a postoff sound', 'cooling_hilt dying_embers gun_smoke last_gasp'],
  ] },
  { id: 'templates', name: 'ProffieOS templates', about: 'Every layer that comes with ProffieOS, for when no ready-made part does the job.', parts: [] },
];

/** What a part replaces, for the few that are not one more layer. A shelf says so itself, so only a search needs this. */
const swaps = (p: StylePart): string => (p.group === 'base' ? ' Takes the place of the blade underneath.' : p.answers === 'ignition' ? ' Takes the place of the ignition.' : '');

const ofPart = (p: StylePart, says = p.description): Choice => ({ key: p.id, name: p.name, says, part: p });
const ofRecipe = (r: (typeof RECIPES)[number]): Choice => ({ key: r.name, name: r.name, says: r.description, layer: () => parseStyle(r.code) });
const ofTemplate = (e: CatEntry): Choice => ({ key: e.name, name: friendly(e.name), says: describe(e) || '\u00a0', layer: () => newLayer(e.name), doc: e.doc });
const ANY_EFFECT = 'For any effect you pick';

/** What stands on a shelf, under its headings. A shelf of one kind has a single section with no heading. */
export function shelfSections(id: ShelfId): Section[] {
  if (id === 'templates') return layerPickList('').map((g) => ({ title: g.group, choices: g.entries.map(ofTemplate) }));
  const parts = SHELVES.find((s) => s.id === id)!.parts.map(([title, ids]) => ({ title, choices: ids.split(' ').flatMap((i) => { const p = partById(i); return p ? [ofPart(p)] : []; }) }));
  return id === 'hit' ? [...parts, { title: ANY_EFFECT, choices: RECIPES.map(ofRecipe) }] : parts;
}

/** What a search finds on every shelf: parts by what the words mean, then the recipes, then the templates. */
export function foundSections(query: string): Section[] {
  const q = query.trim().toLowerCase();
  return [
    { title: 'Ready-made', choices: partsMeant(query).map((p) => ofPart(p, p.description + swaps(p))) },
    { title: ANY_EFFECT, choices: RECIPES.filter((r) => `${r.name} ${r.description}`.toLowerCase().includes(q)).map(ofRecipe) },
    { title: 'ProffieOS templates', choices: layerPickList(query).flatMap((g) => g.entries).map(ofTemplate) },
  ].filter((s) => s.choices.length);
}
