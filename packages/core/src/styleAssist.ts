// What an AI assistant can do with a style, whichever assistant it is: look templates up, try a style on a virtual
// blade, and hand a finished style to the owner. Nothing here saves, builds, installs or touches a card or a board:
// what the assistant may do elsewhere in the app is the app's to decide (apps/desktop/src/shared/appTools.ts). Pure,
// with no word about who is asking, so the app's chat uses it now and another way in could use it later.

import { ledColour } from './bladeColour';
import { SCENES, drawBlade, travelAlone, type BladePicture, type SceneName } from './bladePicture';
import { SENSORS, colourHex, setTimeLight } from './layerCard';
import { checkStyle } from './styleCheck';
import { sameWord, templatesMeant, words as wordsOf, wordsForTemplate } from './lookup';
import { knownSaber, libraryList, libraryNames, libraryStyleNamed, libraryTree } from './styleLibrary';
import { changeWords, compareLayers, layerLine, layersIn, listLayers, type LayerStack } from './layerList';
import { FOLLOW_CHOICES, followWords, hasSpeed, setSpeed, speedFollows, type Follows } from './layerSpeed';
import { DIAL_RANGE, PART_GROUPS, STYLE_PARTS, addParts, hiddenByIgnition, partCanFollow, retractsAhead, stackParts, type Dial, type PartGroup, type PartPick, type StylePart } from './styleParts';
import { CATALOGUE, defaultTree, evaluateStyle, firstColour, fixedNumber, parseStyle, printStyle, APPROXIMATE_WORDS, type CatEntry, type Kind, type Node } from './styleTree';

/** One tool as a model is told about it. `parameters` is JSON Schema with every property required (null where optional). */
export interface AssistTool { name: AssistToolName; description: string; parameters: Record<string, unknown> }
export type AssistToolName = 'find_styles' | 'build_style' | 'find_templates' | 'describe_templates' | 'preview_style' | 'propose_style';

/** A style the assistant hands over. The page puts it in the editor as an unsaved change. */
export interface StyleProposal {
  name: string;
  /** The style as printStyle writes it. */
  code: string;
  /** A name per layer, by position in Layers<> (the base is 0). */
  labels: (string | null)[];
  /** What changed, in a sentence, for the owner. */
  summary: string;
  /** A style of its own, not a change to the one that is open. */
  fresh: boolean;
}

/**
 * The style that was built or tried last. Kept by whoever runs the tools, so the model can try it in another scene or hand
 * it over without writing out thousands of characters of code, and without a chance to get one wrong.
 */
export interface BuiltStyle {
  code: string;
  labels: (string | null)[];
  /** The code of the owner's style it is a change to, when it is. */
  from: string | null;
}

export interface AssistResult { ok: boolean; text: string; picture?: BladePicture; proposal?: StyleProposal; built?: BuiltStyle }

/** What the tools need to know about the work in hand. */
export interface AssistContext {
  /** LEDs in the main blade. */
  pixels: number;
  /** The style in the editor, as code, and its name. The code is empty when none is open. */
  current: { name: string; code: string; labels?: readonly (string | null)[] };
  /** What was built or tried last, if anything. */
  built?: BuiltStyle | null;
  /** The saber's board, which says how much room there is. */
  board?: 'V2' | 'V3' | null;
}

const object = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const KINDS = ['COLOR', 'FUNCTION', 'TRANSITION'] as const;
const dial = (what: string, d: Dial) => ({ type: ['integer', 'null'], description: `${what}, ${DIAL_RANGE[d][0]} to ${DIAL_RANGE[d][1]}. Null leaves it as the part comes.` });
const FOLLOW_WORDS = '"raise": faster the higher the blade points. "lower": faster the lower it points. "swing": faster the harder the swing.';
const SCENE_CHOICE = { type: 'string', enum: Object.keys(SCENES), description: 'The one that shows what the owner asked about.' };

export const ASSIST_TOOLS: readonly AssistTool[] = [
  {
    name: 'find_styles',
    description: 'List Hiltwright\'s own finished styles and what each looks like, those that fit the owner\'s words first. Start here for a new look or effect.',
    parameters: object({ query: { type: 'string', description: 'What the owner wants to see, such as "tip glows when I swing" or "crackling unstable".' } }),
  },
  {
    name: 'build_style',
    description: 'Put a style together from Hiltwright\'s tested parts, check it, and run it on a virtual blade. The app writes the code, puts the layers in order and keeps each colour on a live setting of its own. Returns the layers, the size and what preview_style returns. The built style is kept: hand it over with propose_style, or try it in another scene with preview_style, both with code null.',
    parameters: object({
      start: { type: ['string', 'null'], description: 'Null to build a whole style from the parts. "current" to add the parts to the style in the editor. The name of one of Hiltwright\'s own styles to add them to that.' },
      parts: {
        type: 'array', description: 'The parts, in any order. A base or an ignition takes the place of the one the style has.',
        items: object({
          part: { type: 'string', description: 'The id of a part.' },
          colours: { type: ['array', 'null'], items: { type: ['string', 'null'] }, description: 'As #rrggbb, in the part\'s own order. Null for the colours it comes with.' },
          pace: dial('How fast, in percent: 200 is twice as fast', 'pace'),
          size: dial('How wide or how far, in percent', 'size'),
          strength: dial('How strong, in percent', 'strength'),
          at: dial('Where, in percent of the way from the hilt to the tip', 'at'),
          follows: { type: ['string', 'null'], enum: [...FOLLOW_CHOICES, null], description: `For a part with pace*: what the speed it moves at follows. ${FOLLOW_WORDS} Null for one speed.` },
          instead_of: { type: ['integer', 'null'], description: 'The number of the layer this part takes the place of, in the style you start from. Null to add it.' },
          name: { type: ['string', 'null'], description: 'The layer\'s name in the editor, when the part\'s own name would not tell the owner what it is.' },
        }),
      },
      change: {
        type: 'array', description: 'Layers of the style you start from that should move faster or slower, or follow the saber. All else in them stays. Empty for none.',
        items: object({
          layer: { type: 'integer', description: 'Its number, from 0 for the base.' },
          pace: { type: ['integer', 'null'], description: `Its speed in percent of what it is now, ${DIAL_RANGE.pace[0]} to ${DIAL_RANGE.pace[1]}. Null to keep it.` },
          follows: { type: ['string', 'null'], enum: [...FOLLOW_CHOICES, 'none', null], description: `What its speed follows. ${FOLLOW_WORDS} "none": one speed again. Null to leave that as it is.` },
        }),
      },
      replace: { type: 'boolean', description: 'With a style to start from: take out its layers that answer the same thing as a new part, such as its clash when a clash part is added. True when the owner wants that effect changed.' },
      bare: { type: 'boolean', description: 'Leave out the usual clash, blaster, lockup, lightning, drag and stab effects that are added when no part answers them. Only when the owner wants a blade without them.' },
      scene: SCENE_CHOICE,
      show_code: { type: 'boolean', description: 'Return the style\'s code too. True only to change by hand what no part or dial can.' },
    }),
  },
  {
    name: 'find_templates',
    description: 'Search the ProffieOS style templates, the building blocks, by part of their name or notes. The notes are written for programmers. Use it before relying on a template you are not sure of.',
    parameters: object({
      query: { type: 'string', description: 'A few technical words, such as "blast wave", "noise flicker" or "swing speed".' },
      kind: { type: ['string', 'null'], enum: [...KINDS, null], description: 'Only colours and layers (COLOR), changing numbers (FUNCTION) or transitions (TRANSITION). Null for all.' },
    }),
  },
  {
    name: 'describe_templates',
    description: 'The full parameter list, defaults and notes for up to 8 templates by exact name.',
    parameters: object({ names: { type: 'array', items: { type: 'string' }, description: 'At most 8 names.' } }),
  },
  {
    name: 'preview_style',
    description: `Check a style and run it on a virtual blade. Returns any mistakes, or measurements and a picture of the run. The picture is a film laid out flat, not one moment: time goes left to right, and each column is the whole blade at that moment with the hilt at the bottom. Scenes: ${(Object.keys(SCENES) as SceneName[]).map((s) => `"${s}" is ${SCENES[s].about}`).join('; ')}.`,
    parameters: object({
      code: { type: ['string', 'null'], description: 'The whole style, such as Layers<...>, without StylePtr or a using line. The code is kept, so it is never sent twice. Null for the style you built or previewed last.' },
      scene: SCENE_CHOICE,
    }),
  },
  {
    name: 'propose_style',
    description: 'Put a finished style in the owner\'s editor as an unsaved change, which the owner can undo, edit or save. Build or preview it first, and read which layers are different.',
    parameters: object({
      code: { type: ['string', 'null'], description: 'Null for the style you built or previewed last, which is nearly always right. Otherwise the whole style.' },
      name: { type: ['string', 'null'], description: 'A new name for the style, or null to keep the one it has. Only rename a style the owner asked to rename, or one still called "My style".' },
      layer_names: { type: 'array', items: { type: ['string', 'null'] }, description: 'A short plain name for each entry in Layers<...> in order, the base first, such as "Ocean base", "White clash". Null for the name a layer has already. Empty when all of them have names.' },
      summary: { type: 'string', description: 'What changed, in one plain sentence for the owner.' },
      new_style: { type: 'boolean', description: 'True for a style of its own, opened as a new one in the editor: the owner asked to make or create one, or none is open. False to change the style that is open.' },
    }),
  },
];

// ---------------- limits: the arguments are a model's text ----------------

const MAX_CODE = 60000;
const MAX_NODES = 4000;
const MAX_FOUND = 14;
const NAME_LENGTH = 60;

const signature = (e: CatEntry): string => {
  const params = e.params.map((p) => `${p.kind} ${p.name}${p.default !== null ? ` = ${p.default}` : ''}`).join(', ');
  return `${e.name}${e.params.length ? `<${params}${e.variadic ? ', ...' : ''}>` : ''}`;
};
const oneLine = (s: string, max: number) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t; };

/** `ResponsiveBlastWaveL` as words, so "blast wave" finds it. */
const nameWords = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').toLowerCase();

const INDEX: { e: CatEntry; name: string; words: string; doc: string }[] = Object.values(CATALOGUE)
  .filter((e) => !e.internal)
  .map((e) => ({ e, name: e.name.toLowerCase(), words: nameWords(e.name), doc: `${e.doc} ${e.params.map((p) => `${p.name} ${p.doc}`).join(' ')}`.toLowerCase() }));

/** Templates that match the words, best first: the name counts for more than the everyday words for it (lookup.ts), and those for more than the notes. */
export function findTemplates(query: string, kind: Kind | null = null): CatEntry[] {
  // ProffieOS writes "color". Words that say nothing are left out, unless there are no others.
  const said = query.toLowerCase().replace(/colour/g, 'color'); const telling = wordsOf(said);
  const terms = (telling.length ? telling : said.split(/[^a-z0-9]+/).filter((t) => t.length > 1)).slice(0, 8);
  const likely = templatesMeant(said);
  const whole = query.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!terms.length) return [];
  return INDEX
    .filter((x) => !kind || x.e.kind === kind)
    .map((x) => {
      let score = x.name === whole ? 40 : 0;
      const everyday = wordsForTemplate(x.e.name);
      for (const t of terms) score += x.words.split(' ').some((w) => sameWord(t, w)) ? 8 : x.name.includes(t) ? 5 : everyday.some((w) => sameWord(t, w)) ? 4 : x.doc.includes(t) ? 2 : 0;
      // The first choice for what the words say goes before the ones that share a word with it.
      if (likely.includes(x.e.name)) score += 3 - (3 * likely.indexOf(x.e.name)) / likely.length;
      return { x, score };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.x.name.length - b.x.name.length)
    .slice(0, MAX_FOUND)
    .map((r) => r.x.e);
}

function count(n: Node): number { let c = 1; for (const a of n.args) c += count(a); return c; }

/** The style as a tree, or why it cannot be read. */
function read(code: unknown): { tree: Node } | { error: string } {
  if (typeof code !== 'string' || !code.trim()) return { error: 'There is no style code.' };
  if (code.length > MAX_CODE) return { error: `The style is too long: ${code.length} characters, and at most ${MAX_CODE} fit.` };
  try {
    const using = /^\s*using\s+\w+\s*=\s*([\s\S]*?);\s*$/.exec(code);
    // #rrggbb is how a colour should look (bladeColour.ts). ProffieOS has no such thing, so the LED values take its place.
    const tree = parseStyle((using ? using[1] : code).replace(/#[0-9a-f]{6}\b/gi, (c) => `Rgb<${ledColour(c)!.join(',')}>`));
    return count(tree) > MAX_NODES ? { error: `The style has too many parts: at most ${MAX_NODES}.` } : { tree };
  } catch (err) {
    return { error: `The code does not read as a style. ${err instanceof RangeError ? 'It is nested too deep.' : (err as Error).message}` };
  }
}

const problemLines = (tree: Node): string[] => checkStyle(tree).map((p) => `${p.where}: ${p.text}`);

/** Problems in `tree` that the owner's own style did not have already: a pasted style can use names the check does not know. */
function newProblems(tree: Node, current: string): string[] {
  const now = read(current);
  const had = new Set('tree' in now ? checkStyle(now.tree).map((p) => p.text) : []);
  return checkStyle(tree).filter((p) => !had.has(p.text)).map((p) => `${p.where}: ${p.text}`);
}

// ---------------- what belongs in a layer ----------------

/** A glow that runs down from the tip with the swing, as a layer: what the assistant is shown to copy. */
const SWING_TIP = 'AlphaL<RgbArg<SWING_COLOR_ARG,Rgb<255,255,255>>,SmoothStep<Scale<SwingSpeed<500>,Int<38000>,Int<12000>>,Int<9000>>>';

/** The functions that read how the saber moves, by what they read. */
const MOTION: Record<string, readonly string[]> = {
  'swing speed': [...SENSORS.swing.names, 'SwingAcceleration', 'SwingAccelerationX'],
  'blade angle': SENSORS.angle.names,
  twist: [...SENSORS.twist.names, 'TwistAcceleration'],
};
/** The templates that blend colours by a number, and which argument the number is. */
const BLENDS: Record<string, number> = { Mix: 0, AlphaMixL: 0, ColorSelect: 0, AlphaL: 1 };

const uses = (n: Node, names: readonly string[]): boolean => names.includes(n.name) || n.args.some((a) => uses(a, names));

/**
 * What the base of a style blends its colours by, of MOTION's keys: Mix<SwingSpeed<300>,Red,White> as the base says
 * "swing speed". Only the base's own blends count, not those inside a pattern: stripes that speed up with a swing, or
 * a flicker with one colour that shifts, are still one pattern and cannot be lifted out as a layer.
 */
function baseMotion(tree: Node): string[] {
  const found = new Set<string>();
  const walk = (n: Node): void => {
    const by = Object.hasOwn(BLENDS, n.name) ? BLENDS[n.name] : null;
    if (by === null && n.name !== 'Layers') return;
    n.args.forEach((a, i) => {
      if (i !== by) walk(a);
      else for (const [word, names] of Object.entries(MOTION)) if (uses(a, names)) found.add(word);
    });
  };
  const base = tree.name === 'Layers' ? tree.args[0] : tree;
  if (base) walk(base);
  return [...found];
}

/** The motion the assistant put in the base. The owner's own base may work that way already, and is theirs to keep. */
function addedBaseMotion(tree: Node, current: string): string[] {
  const now = read(current);
  const had = 'tree' in now ? baseMotion(now.tree) : [];
  return baseMotion(tree).filter((m) => !had.includes(m));
}

/**
 * Live settings that a style gives to two different colours: a line each, by the setting. The saber keeps one value for
 * a setting, so changing it there turns both parts the same colour. The build takes it, so checkStyle has no say.
 */
function sharedSettings(tree: Node): Map<number, string> {
  const held = new Map<number, { name: string; colours: Map<string, string> }>();
  const walk = (n: Node): void => {
    const arg = n.name === 'RgbArg' && n.args.length === 2 ? fixedNumber(n.args[0]) : null;
    if (arg !== null) {
      const seen = held.get(arg) ?? { name: n.args[0].name, colours: new Map<string, string>() }; held.set(arg, seen);
      const said = printStyle(n.args[1]).replace(/\s+/g, ' '); const key = colourHex(n.args[1]) ?? said;
      if (!seen.colours.has(key)) seen.colours.set(key, oneLine(said, 60));
    }
    n.args.forEach(walk);
  };
  walk(tree);
  return new Map([...held].filter(([, s]) => s.colours.size > 1).map(([arg, s]) => [arg, `The live setting ${s.name} is given ${s.colours.size} different colours: ${[...s.colours.values()].slice(0, 4).join(' and ')}. A live setting is one colour, so when the owner changes it all of those parts turn the same. Keep it on the part it is named after, and write the other colours plainly, as #rrggbb.`]));
}

/** The same, less what the owner's own style did already. */
function newlyShared(tree: Node, current: string): string[] {
  const now = read(current);
  const had = 'tree' in now ? sharedSettings(now.tree) : new Map<number, string>();
  return [...sharedSettings(tree)].filter(([arg]) => !had.has(arg)).map(([, line]) => line);
}

/** The style a call is about: the code it gives, or what build_style made last when it gives none. */
function meant(code: unknown, ctx: AssistContext): { tree: Node; built: BuiltStyle | null } | { error: string } {
  if (code !== null && code !== undefined) { const r = read(code); return 'error' in r ? r : { ...r, built: null }; }
  const built = ctx.built ?? null;
  if (!built) return { error: 'No style has been built or previewed. Make one with build_style, or give the code.' };
  if (built.from !== null && built.from !== ctx.current.code) return { error: 'The style in the editor has changed since this was built on it. Build it again.' };
  const r = read(built.code); return 'error' in r ? r : { ...r, built };
}

/** The style in the editor, layer by layer. Null when none is open, or it cannot be read. */
function openStyle(ctx: AssistContext): LayerStack | null {
  const r = ctx.current.code ? read(ctx.current.code) : { error: '' };
  return 'error' in r ? null : { tree: r.tree, labels: ctx.current.labels ?? [] };
}

/**
 * A style given as code, with the names its layers have: a model that writes the code out again seldom gives those. `from`
 * is the style in the editor when this is that style with a change, which half of its layers being the same tells.
 */
function withNames(tree: Node, ctx: AssistContext): BuiltStyle {
  const code = printStyle(tree); const none = layersIn(tree).map(() => null);
  if (ctx.built?.code === code) return ctx.built;
  const open = openStyle(ctx); const names: (string | null)[] = [...none]; let from: string | null = null;
  if (open) {
    const c = compareLayers(open, { tree, labels: none });
    if (c.same * 2 >= layersIn(open.tree).length) { from = ctx.current.code; c.from.forEach((j, i) => { if (j !== null) names[i] = open.labels[j] ?? null; }); }
  }
  const last = ctx.built ? read(ctx.built.code) : null;
  if (last && 'tree' in last) compareLayers({ tree: last.tree, labels: ctx.built!.labels }, { tree, labels: none }).from.forEach((j, i) => { if (j !== null) names[i] ??= ctx.built!.labels[j] ?? null; });
  return { code, labels: names, from };
}

/**
 * How fast each layer that matters travels, on a blade with nothing else on it: the layers that are different from the
 * style in the editor, and those whose speed follows the saber. A few at most, since each is a run of its own.
 */
function travelsAlone(now: LayerStack, different: readonly number[], scene: SceneName, pixels: number): string[] {
  if (!SCENES[scene].held) return [];
  const layers = layersIn(now.tree);
  const which = layers.map((_, i) => i).filter((i) => (different.includes(i) ? hasSpeed(layers[i]) : speedFollows(layers[i]) !== null));
  return which.slice(0, 3).flatMap((i) => {
    const on: Node = i ? { name: 'Layers', args: [parseStyle(/^#0{6}$/.test(firstColour(layers[i]) ?? '') ? 'White' : 'Black'), layers[i]] } : layers[i];
    const words = travelAlone(evaluateStyle(on).make, scene, pixels);
    return words ? [`- Layer ${layerLine(now, i)} by itself: ${words}`] : [];
  });
}

function preview(args: Record<string, unknown>, ctx: AssistContext): AssistResult {
  const r = meant(args.code, ctx);
  if ('error' in r) return { ok: false, text: r.error };
  const scene: SceneName = typeof args.scene === 'string' && Object.hasOwn(SCENES, args.scene) ? (args.scene as SceneName) : 'fight';
  const problems = problemLines(r.tree);
  const fresh = newProblems(r.tree, ctx.current.code);
  if (fresh.length) return { ok: false, text: `Not previewed. The style has mistakes that would probably stop the build:\n${fresh.map((p) => `- ${p}`).join('\n')}` };
  const { make, report } = evaluateStyle(r.tree);
  const run = drawBlade(make, scene, ctx.pixels);
  const built = r.built ?? withNames(r.tree, ctx); const now = { tree: r.tree, labels: built.labels };
  const open = built.from === null ? null : openStyle(ctx); const c = open && compareLayers(open, now);
  const alone = travelsAlone(now, c ? [...c.changed, ...c.added] : [], scene, ctx.pixels);
  const out = [
    ...(open && c ? [changeWords(open, now, c)] : []),
    `Scene "${scene}" on a ${Math.round(run.picture.height / 2)} LED blade, ${(run.picture.width / 2 * SCENES[scene].step / 1000).toFixed(1)} seconds over ${run.picture.width} pixels.${run.moments.length ? ' What happens, by column:' : ''}`,
    ...run.moments.map((m) => `- ${m.x}: ${m.what}`),
    `With nothing happening to it the blade averages ${run.rest}, and about ${run.glow} at the brightness of a lit one. ${run.pattern}`,
    // For the whole blade it is the speed of whatever shows most, which may not be the layer in question.
    ...(alone.length ? [...run.readings.filter((l) => !l.startsWith('- how fast light travels')), ...alone] : run.readings),
  ];
  if (run.dark) out.push('WARNING: the blade never lit up. Something hides it, or the style has no base colour.');
  if (run.stoppedAt !== null) out.push(`WARNING: the style is so heavy that the preview stopped ${run.stoppedAt} ms in. A saber may struggle to run it too.`);
  const moved = addedBaseMotion(r.tree, ctx.current.code);
  if (moved.length) out.push(`WARNING: the base changes colour by ${moved.join(' and ')}. That belongs in a layer of its own, which the owner can edit, hide or remove: keep the resting colour or pattern in the base, paint the change over it with AlphaL<COLOUR, STRENGTH>, and preview again. Leave it in the base only when the owner asked for that, or when the colours are one pattern that makes no sense apart.`);
  for (const h of hiddenByIgnition(r.tree)) out.push(`WARNING: layer ${h.at} plays ${h.answers === 'preon' ? 'before ignition' : 'after retraction'}, but InOutTrL comes after it and keeps a dark blade black, so nobody would see it. Move that layer behind InOutTrL.`);
  r.tree.args.forEach((l, i) => {
    const set = setTimeLight(l); const sound = `WavLen<EFFECT_${set?.plays.toUpperCase()}>`;
    if (set) out.push(`WARNING: layer ${i} lasts ${set.ms} ms on ${set.plays}, however long the font's ${set.plays} sound is. Time it by that sound, as in TrFadeX<${sound}>, or TrFadeX<Mult<${sound},Int<16384>>> for half of it.`);
  });
  const ahead = retractsAhead(r.tree);
  if (ahead) out.push(`WARNING: the blade is out after ${ahead.ms} ms, but the light for after retraction waits for the font's retraction sound to end, often a second or more, and the blade is dark in between. Unless the owner asked for a quick retraction, give the one in layer ${ahead.at} the time RetractionTime<0>, as in TrWipeInX<RetractionTime<0>>: it lasts as long as that sound.`);
  for (const line of sharedSettings(r.tree).values()) out.push(`WARNING: ${line}`);
  if (report.unsupported.length) out.push(`The preview skips these parts, so the picture does not show them: ${report.unsupported.join(', ')}. If one is a plain number or a colour, it is probably in the wrong place.`);
  if (report.approximate.length) out.push(`Shown roughly: ${report.approximate.map((k) => APPROXIMATE_WORDS[k] ?? k).join(', ')}.`);
  if (problems.length) out.push(`The owner's style already had these, and they are still there:\n${problems.map((p) => `- ${p}`).join('\n')}`);
  return { ok: true, text: out.join('\n'), picture: run.picture, built };
}

/** Room for styles on each board beside the firmware itself, in KB: measured on a saber with one plain style. */
const ROOM: Record<'V2' | 'V3', number> = { V2: 70, V3: 300 };

const DIALS = Object.keys(DIAL_RANGE) as Dial[];
/** What a model picked, as parts to stack. Whatever is not of the right kind is as if it was left out. */
const picksOf = (v: unknown): PartPick[] => (Array.isArray(v) ? v : []).slice(0, 60).map((p) => {
  const given = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>;
  return {
    part: typeof given.part === 'string' ? given.part : '',
    colours: Array.isArray(given.colours) ? given.colours.map((c) => (typeof c === 'string' && c.trim() ? c.trim().replace(/^#[0-9a-f]{6}$/i, (h) => `Rgb<${ledColour(h)!.join(',')}>`) : null)) : null,
    name: plain(given.name, NAME_LENGTH),
    follows: FOLLOW_CHOICES.find((f) => f === given.follows) ?? null,
    insteadOf: Number.isInteger(given.instead_of) ? (given.instead_of as number) : null,
    ...Object.fromEntries(DIALS.map((d) => [d, typeof given[d] === 'number' ? given[d] : null])),
  };
});

/** The style that parts are added to: null for none, or why there is none. */
function startOf(v: unknown, ctx: AssistContext): { tree: Node; labels: (string | null)[]; from: string | null } | { error: string } | null {
  const said = plain(v, 80); if (!said) return null;
  if (said.toLowerCase() === 'current') {
    if (!ctx.current.code) return { error: 'No style is open in the editor. Build one with start null.' };
    const r = read(ctx.current.code); return 'error' in r ? r : { tree: r.tree, labels: [...(ctx.current.labels ?? [])], from: ctx.current.code };
  }
  const look = libraryStyleNamed(said); if (!look) return { error: `None of Hiltwright's own styles is called "${said}". They are: ${libraryNames().join(', ')}.` };
  return { tree: libraryTree(look), labels: [look.name], from: null };
}

/** Layers sped up, slowed down or set to follow the saber, where they are. */
function changeSpeeds(start: LayerStack, v: unknown): { tree: Node; notes: string[] } | { error: string } {
  const layers = [...layersIn(start.tree)]; const notes: string[] = [];
  for (const given of (Array.isArray(v) ? v : []).slice(0, 60)) {
    const c = (given && typeof given === 'object' ? given : {}) as Record<string, unknown>;
    const i = Number.isInteger(c.layer) ? (c.layer as number) : -1;
    if (!layers[i]) return { error: `There is no layer ${oneLine(String(c.layer), 20)}. The layers are: ${listLayers(start)}.` };
    const percent = typeof c.pace === 'number' && Number.isFinite(c.pace) ? Math.min(DIAL_RANGE.pace[1], Math.max(DIAL_RANGE.pace[0], c.pace)) : null;
    const follows: Follows | 'none' | null = c.follows === 'none' ? 'none' : FOLLOW_CHOICES.find((f) => f === c.follows) ?? null;
    if (percent === null && follows === null) return { error: `Say what to change in layer ${i}: its pace, or what its speed follows.` };
    const next = setSpeed(layers[i], { percent, follows });
    if (!next) return { error: `Nothing in layer ${layerLine(start, i)} moves at a speed that can be changed. If that is the layer the owner means, put a part that moves in its place with instead_of. The layers are: ${listLayers(start)}.` };
    notes.push(`Layer ${layerLine(start, i)}: its speed is ${percent === null || percent === 100 ? 'what it was' : `${percent}% of what it was`}${follows === 'none' ? ', and follows nothing' : follows ? `, and follows the saber: ${followWords(follows)}` : ''}.`);
    layers[i] = next;
  }
  return { tree: start.tree.name === 'Layers' ? { ...start.tree, args: layers } : layers[0], notes };
}

function build(args: Record<string, unknown>, ctx: AssistContext): AssistResult {
  const start = startOf(args.start, ctx); if (start && 'error' in start) return { ok: false, text: `Not built. ${start.error}` };
  const picks = picksOf(args.parts); const changes = Array.isArray(args.change) ? args.change : [];
  if (!start && changes.length) return { ok: false, text: 'Not built. There is no layer to change without a style to start from: set start, or set the part\'s own pace and follows.' };
  const paced = start && changeSpeeds(start, changes); if (paced && 'error' in paced) return { ok: false, text: `Not built. ${paced.error}` };
  const made = !start || !paced ? stackParts(picks, args.bare === true) : picks.length ? addParts(paced.tree, start.labels, picks, args.replace === true) : { tree: paced.tree, labels: start.labels, kb: 0, notes: [] };
  if ('error' in made) return { ok: false, text: `Not built. ${made.error}${start ? ` The layers are: ${listLayers(start)}.` : ''}` };
  const layers = layersIn(made.tree);
  const built: BuiltStyle = { code: printStyle(made.tree), labels: layers.map((_, i) => made.labels[i] ?? null), from: start?.from ?? null };
  const r = preview({ code: null, scene: args.scene }, { ...ctx, built }); if (!r.ok) return r;
  return {
    ...r, built,
    text: [
      `Built, and kept. ${layers.length} layers, from the bottom: ${listLayers({ tree: made.tree, labels: built.labels })}.`,
      ...(paced ? paced.notes : []), ...made.notes,
      ...(made.kb ? [`The parts take about ${made.kb} KB of the saber's memory.${ctx.board ? ` A Proffieboard ${ctx.board} has room for about ${ROOM[ctx.board]} KB of styles in all.` : ''}`] : []),
      ...(args.show_code === true ? [`The code: ${compact(made.tree)}`] : []),
      r.text,
    ].join('\n'),
  };
}

const plain = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() ? oneLine(v, max) : null);

function propose(args: Record<string, unknown>, ctx: AssistContext): AssistResult {
  const r = meant(args.code, ctx);
  if ('error' in r) return { ok: false, text: `Not handed over. ${r.error}` };
  // A style of its own is held to all of the checks; a change to one that had mistakes already, only to its new ones.
  const fresh = args.new_style === true || !ctx.current.code;
  const wrong = newProblems(r.tree, fresh ? '' : ctx.current.code);
  if (wrong.length) return { ok: false, text: `Not handed over. The style has mistakes that would probably stop the build:\n${wrong.map((p) => `- ${p}`).join('\n')}` };
  const shared = newlyShared(r.tree, fresh ? '' : ctx.current.code);
  if (shared.length) return { ok: false, text: `Not handed over. ${shared.join(' ')}` };
  const summary = plain(args.summary, 300);
  if (!summary) return { ok: false, text: 'Not handed over. Say in the summary what changed.' };
  const layers = r.tree.name === 'Layers' ? r.tree.args.length : 0;
  const given = Array.isArray(args.layer_names) ? args.layer_names : [];
  const built = r.built ?? withNames(r.tree, ctx);
  const labels = Array.from({ length: layers }, (_, i) => plain(given[i], NAME_LENGTH) ?? built.labels[i] ?? null);
  const name = plain(args.name, NAME_LENGTH) ?? (fresh ? 'My style' : ctx.current.name);
  const open = fresh ? null : openStyle(ctx); const now = { tree: r.tree, labels };
  const words = open && changeWords(open, now, compareLayers(open, now));
  if (open && name === ctx.current.name && built.code === printStyle(open.tree) && labels.every((l, i) => l === (open.labels[i] ?? null))) return { ok: false, text: 'Not handed over. This is exactly the style in the editor: nothing in it was changed. Do not tell the owner that something was.' };
  // Code that was written out and never tried: the one time a change can land on another layer than the model thinks.
  if (words && built !== ctx.built && built.code !== printStyle(open.tree)) return { ok: false, built, text: `Not handed over yet, since this code was not previewed. ${words} If that is the layer the owner meant, and all they asked for, call propose_style again with code null. To see it first, call preview_style with code null.` };
  return { ok: true, text: words ? `${words} Tell the owner about that and nothing else.` : 'The style is ready for the owner\'s editor.', proposal: { name, code: built.code, labels, summary, fresh } };
}

/** A style's code without the line breaks, which a model pays for. */
const compact = (n: Node) => printStyle(n).replace(/\s+/g, ' ').replace(/< /g, '<').replace(/, /g, ',');

/** One of our styles for the model: what it looks like. */
const libraryText = (l: { name: string; description: string; usesFx: boolean }) => `- ${l.name}: ${l.description}${l.usesFx ? '' : ' Made for a crystal or accent LEDs.'}`;

/** Run one tool. Never throws: whatever is wrong with the arguments is said in the result, for the model to put right. */
export function runAssistTool(name: string, args: unknown, ctx: AssistContext): AssistResult {
  const a = (args && typeof args === 'object' ? args : {}) as Record<string, unknown>;
  try {
    switch (name as AssistToolName) {
      case 'find_styles': {
        const query = typeof a.query === 'string' ? a.query.slice(0, 400) : '';
        const { likely, rest } = libraryList(query); const known = knownSaber(query);
        return { ok: true, text: `Hiltwright's own styles, all of them. Give a name to build_style as start to build on one; with show_code that also returns its code.${likely.length ? `\nThe words fit these best:\n${likely.map(libraryText).join('\n')}\nThe rest:` : ''}\n${rest.map(libraryText).join('\n')}${known ? `\nThe colour of ${known.who}'s blade: ${known.colour}. Give it along with the style, which has a colour of its own.` : ''}` };
      }
      case 'find_templates': {
        const kind = (KINDS as readonly unknown[]).includes(a.kind) ? (a.kind as Kind) : null;
        const found = findTemplates(typeof a.query === 'string' ? a.query : '', kind);
        if (!found.length) return { ok: true, text: 'No template matches. Try other words, or fewer.' };
        return { ok: true, text: found.map((e) => `${signature(e)}\n  ${e.kind}. ${oneLine(e.doc, 180) || 'No notes.'}`).join('\n') };
      }
      case 'describe_templates': {
        const names = Array.isArray(a.names) ? a.names.filter((n): n is string => typeof n === 'string').slice(0, 8) : [];
        if (!names.length) return { ok: false, text: 'Name at least one template.' };
        return {
          ok: true,
          text: names.map((n) => {
            const e = Object.hasOwn(CATALOGUE, n) ? CATALOGUE[n] : null;
            if (!e) return `${oneLine(n, 60)}: not a ProffieOS template Hiltwright knows.`;
            const params = e.params.map((p) => `  - ${p.name}: ${p.kind}${p.default !== null ? `, default ${p.default}` : ''}${p.doc ? `. ${oneLine(p.doc, 200)}` : ''}`);
            return [`${signature(e)}\n  ${e.kind}. ${oneLine(e.doc, 600) || 'No notes.'}`, ...params].join('\n');
          }).join('\n\n'),
        };
      }
      case 'build_style': return build(a, ctx);
      case 'preview_style': return preview(a, ctx);
      case 'propose_style': return propose(a, ctx);
      default: return { ok: false, text: `There is no tool called ${oneLine(String(name), 60)}.` };
    }
  } catch (err) {
    return { ok: false, text: `That did not work: ${err instanceof Error ? err.message : String(err)}` };
  }
}

/**
 * A part for the model: its id, its colours in order, its dials, what it does, what owners call it (lookup.ts) and what
 * suits it. The everyday words cost a third more, and a small model matched 54 of 60 phrases with them and 48 without.
 */
const partLine = (p: StylePart) => {
  const own = p.group === 'base' || p.group === 'pattern' || p.group === 'place';
  const has = [p.colours.map((c) => c.what).join(', '), p.dials.map((d) => (d === 'pace' && own && partCanFollow(p) ? 'pace*' : d)).join(', ')];
  return `- ${p.id}${has.some(Boolean) ? ` [${has.join(' | ')}]` : ''}: ${p.description} Also: ${p.words}.${p.with ? ` Goes with ${p.with.join(', ')}.` : ''}`;
};
/** Every part, by when it shows: the list the model picks from, instead of a search that has to guess at its words. */
const PART_LIST = (Object.keys(PART_GROUPS) as PartGroup[]).map((g) => `${PART_GROUPS[g].name} (${PART_GROUPS[g].about}):\n${STYLE_PARTS.filter((p) => p.group === g).map(partLine).join('\n')}`).join('\n');

/** What an assistant is told before it makes or changes a style. */
export function styleGuide(): string {
  return `Making or changing a blade style
- When the owner asks for a look or a change, make it. Build it from parts, or write what no part does, and hold what comes back against the owner's words. Fix what is off, then call propose_style with the same style. Do not ask permission to start. When a word could mean two things, make the likelier one and say how you took it; ask first only when a wrong guess would throw away the owner's work.
- Parts come first, below. Our own finished styles (find_styles) help when the owner names one, or wants to see what there is. Write code by hand only for what no part or dial does: build the rest, ask for its code with show_code, and change that.
- Preview in the scene that shows what the owner asked about: "swing" for whatever answers a swing, "tilt" for angle and twist, "hits" and "holds" for effects, "force" for the Force button, "power" for ignition, "preon" for what shows just before ignition or after retraction, "idle" for a pattern, "fight" for a whole new style. Judge by the measurements as much as by the picture. Something gradual has clear steps from a slow swing to a fast one, and a change to the tip leaves the middle as it was. "idle" also names the colours on the blade, says how much of it each one has, and says whether separate lights keep their places: a colour the owner did not ask for means that two are mixing. One preview is usually enough, and each one uses some of the owner's ChatGPT plan: preview again only after changing something, and when a request needs two scenes, ask for both in the same step.
- When the owner says something is not right, work out which part they mean, change that part, and leave the rest. Change a number by enough to see: by a third or more, not a tenth.
- To change the style in the editor, use build_style with start "current", and leave alone what the owner did not ask to change. First find the layer they mean in the list of layers, by its name, its colour and what it does: a dark streak running over the blade is a black layer that runs, not the bands of the base. How fast a layer moves, and whether that follows the blade's angle or the swing, is "change". Another part in a layer's place is "instead_of", and a new effect is one more part. For a colour or another number inside a layer, change the code and preview it; no parts, no change and show_code gives the code when you have not seen it. When the owner asks for a new style, or no style is open, build a new one and set new_style, so the style they have open is left as it is.
- Never put style code in a reply. The code goes to propose_style, and the owner sees it in the editor.
- What comes back from a change starts with the layers that are different from the style in the editor. Hold those against the layer the owner meant. When another one changed, that is a mistake: put it right before you hand the style over, and never say that a layer changed when it is not among them.
- When the owner only asks a question about a style, answer it and leave the style alone.
- The preview is a simulation. Only a build proves that a style compiles, and only the saber shows its true colours. Say that something speeds up, grows or follows the saber only when the measurements show that.
- Styles from other makers carry their maker's credit. Do not reproduce another maker's named style from memory, and do not claim one as your own.
- When you had to guess what a word meant, say in one sentence how you took it and what else it could be, such as: "I took unstable as cracks racing along the blade. If you meant the whole blade flickering, tell me." When nothing was in doubt, leave that out.
- Templates you are not sure of: look them up. Never invent one.

Building from parts
- A part is one tested layer. Pick parts, colour them, turn a dial or two, and the app writes the code. The usual effects and ignition are added for whatever your parts do not answer.
- Go deep. The styles owners love are 8 to 14 layers, each with one job at its own moment: a base, something that always moves, something in one place, one or two answers to the swing, then a clash, a blaster shot, a lockup, a drag and an ignition that suit the rest. Unless the owner asks for something plain, or for one change, pick a part from most of the groups instead of leaving them to the usual ones.
- Parts for different moments never get in each other's way, so stack those freely. Parts that show all the time do: one or two over the base read well, and more turn to mush.
- Let one idea run through all of it. Fire has sparks on a clash, a clash that cools slowly and flames in a swing. Water has rings on a clash, a force wave and a lockup in its own blue. A broken blade stutters when it lights.
- Two or three colours that belong together, and one accent, usually white or a pale shade for hits. A layer in the colour of the blade under it does not show.
- The parts for before it lights and after it goes out are timed by the font's preon and postoff sounds, and a font without the sound shows none of the light. Add one when the owner asks for it, or when it completes the idea of a whole new style, and then tell the owner that the font needs that sound. Neither is the ignition: a style keeps its own. The light for after starts when the retraction sound ends, so with one the blade goes out in RetractionTime<0>, which is as long as that sound.
- Dials are percent of how the part comes. Change one by a third or more, or nobody sees it. Where it says pace*, the speed can also follow the blade's angle or the swing: "follows".
The parts, each as id [its colours, in order | its dials]: what it does. Also: other words owners use for it.
${PART_LIST}

How a style is built
- A style is one colour, usually Layers<BASE, LAYER, LAYER, ...>. The base is painted first and each layer over the ones before it. Over those goes the ignition and retraction (InOutTrL), which keeps the blade black while it is off. What shows on a dark blade, on EFFECT_PREON or EFFECT_POSTOFF, goes after InOutTrL, and nothing else does. Its times are shares of WavLen<> of that effect, so it lasts as long as the font's sound.
- The base is the blade at rest: its colour, or a pattern that is always there, such as a flicker, fire or stripes. Whatever answers something (a swing, the blade's angle, a twist, a hit) or covers only part of the blade is a layer of its own, so the owner can edit, hide or remove that part without touching the blade's colour. A pattern in the base may still change pace with the swing, such as stripes that speed up.
- A layer paints only its own colour. Never repeat the base colour in a layer: the copy would stay as it is when the owner changes the base. AlphaL<COLOUR, STRENGTH> lets the base show through. This layer is clear at rest, and in a swing lights the tip and reaches further down the blade the faster the swing:
${SWING_TIP}
- Write a new colour in the code as #rrggbb, the way it should look on the blade, and the app puts in the LED values for it. Rgb<r,g,b> and the ProffieOS names (Red, DeepSkyBlue, White) are LED values already: leave those as they are unless that colour is to change.
- Colours that meet or fade into each other mix like light: red into green goes yellow, blue into green goes cyan. To keep both clean, put Black between them along the blade, and fade a light through Black with Mix<STRENGTH, Black, COLOUR>.
- A slot that takes a FUNCTION needs a template such as Int<16384>, never a bare number. A slot that takes an INTEGER needs a bare number. Strengths run from 0 to 32768, and positions from 0 at the hilt to 32768 at the tip.
- Colours the owner may want to change later without a rebuild go in a live setting: RgbArg<BASE_COLOR_ARG, #0030ff>, and the same with CLASH_COLOR_ARG, BLAST_COLOR_ARG and LOCKUP_COLOR_ARG. A live setting is one colour, so give each to the part it is named after and to nothing else. A second colour of the blade's own goes in ALT_COLOR_ARG, and any more are written plainly, as #rrggbb. Keep IgnitionTime<300> and RetractionTime<500> inside the ignition's TrWipeX and TrWipeInX for the same reason.
- Every style should answer a clash, a blaster shot and a lockup unless the owner wants it bare. This is a complete plain one:
${printStyle(defaultTree().tree)}

What owners usually mean
- Unstable, crackling, cracked, Kylo Ren: a solid blade with dark cracks racing from the hilt to the tip, each one deepening and fading as it goes, as the base: the part cracks. Cracks that open and close at random spots look like raindrops, and the whole blade changing at once is a flicker. Stay within the blade's own colour, darker: an unstable red is a deep red, and goes toward orange only when the owner asks.
- Deep, dark, rich: a purer colour, not a dimmer one. A lit blade is far brighter than a colour on a page, and its middle goes nearly white, so keep the lesser channels at or near 0: #d8000c is a deep red, #0024e0 a deep blue. A dark swatch such as #400000 only gives a dim blade.
- Ripple, wave, flow, stream: several soft bands that travel along the whole blade one after another, as the base: the parts ripple and flow, or rush to follow the swing. One lone spot is not a ripple. They run outward, from the hilt to the tip. In StripesX that is a speed below 0, and above 0 runs toward the hilt.
- Preon, charging, powering up, warming up, before it lights: the parts for before it lights. Postoff, cooling down, dying out, after it goes out: the parts for after. How the blade lights or goes out is the ignition.
- Flicker, shimmer, hum, alive: the whole blade at once and gently, usually with the sound (AudioFlicker). Pulse, breathe: the whole blade slowly, over two or three seconds.
- Lights, bulbs, ornaments, fairy lights, a Christmas tree, dots or gems along the blade: separate lights that stay where they are: the parts ornaments, gold_bulbs, taking_turns and stars, over a base of the tree's or the sky's colour, or over black for lights on a dark blade.
- Sparkle, glitter, snow: the part sparkle, which throws short sparks at random places that smear as they fade. They never stay put, so they cannot be lights or bulbs.
- Gradual, smooth, soft: either a wide soft edge along the blade, or a change that builds up slowly as the swing gets faster.
- Grow, spread, reach: the edge moves along the blade. Brighter, stronger: the strength changes and the edge stays where it is.
- Angry, aggressive: faster and with more contrast, in the same colour.
- The tip is the last fifth of the blade, and the emitter is the hilt end.`;
}

/** The style in the editor, as the assistant is shown it with a message. */
export function describeCurrent(current: { name: string; code: string; labels?: readonly (string | null)[] }, saber: { pixels: number; os?: string | null; prop?: string | null; board?: 'V2' | 'V3' | null } | null): string {
  const r = current.code ? read(current.code) : null;
  return [
    `The style in the editor is called "${oneLine(current.name, NAME_LENGTH)}":`, current.code,
    ...(r && 'tree' in r ? [`Its layers, from the bottom: ${listLayers({ tree: r.tree, labels: current.labels ?? [] })}.`] : []),
    ...(saber ? [`The owner's saber: a ${saber.pixels} LED blade${saber.board ? ` on a Proffieboard ${saber.board}` : ''}${saber.os ? `, ProffieOS ${oneLine(saber.os, 40)}` : ''}${saber.prop ? `, ${oneLine(saber.prop, 40)} buttons` : ''}.`] : []),
  ].join('\n');
}
