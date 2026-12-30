// A style's layers in words, and what is different between two versions of one. An assistant reads a style as code, where
// "the dark streak" is AlphaL<..., Bump<Saw<...>>> among a dozen others. The list says which layer that is, and the
// comparison says which layers a change really touched, whatever it was meant to touch.

import { SENSORS } from './layerCard';
import { speedFollows } from './layerSpeed';
import { swatchHex } from './bladeColour';
import { layerAnswers, type PartEvent } from './styleParts';
import { firstColour, printStyle, type Node } from './styleTree';

export interface LayerStack { tree: Node; labels: readonly (string | null)[] }
export const layersIn = (tree: Node): Node[] => (tree.name === 'Layers' ? tree.args : [tree]);

const ANSWERS: Record<PartEvent, string> = {
  clash: 'clash', blast: 'blaster shot', stab: 'stab', force: 'Force push', lockup: 'lockup', drag: 'drag', melt: 'melt', lightning: 'lightning block', ignition: 'ignition and retraction',
  preon: 'before ignition, with the preon sound', postoff: 'after retraction, with the postoff sound',
};
const uses = (n: Node, names: readonly string[]): boolean => names.includes(n.name) || n.args.some((a) => uses(a, names));
const BANDS = ['Stripes', 'StripesX', 'HardStripes', 'HardStripesX'];

/** What a layer looks like and does, in a few words: "black, runs along the blade". */
export function layerSketch(layer: Node): string {
  const answers = layerAnswers(layer); const led = firstColour(layer);
  const colour = led && (/^#0{6}$/.test(led) ? 'black' : swatchHex(led));
  const by = speedFollows(layer);
  const does = answers ? ANSWERS[answers]
    : uses(layer, BANDS) ? 'bands that run along the blade'
    : uses(layer, ['Saw']) ? 'runs along the blade'
    : uses(layer, ['TwistAngle']) ? 'answers a twist'
    : by ? 'moves'
    : uses(layer, SENSORS.swing.names) ? 'answers the swing'
    : uses(layer, SENSORS.angle.names) ? 'answers the blade\'s angle'
    : uses(layer, ['Bump', 'SmoothStep', 'LinearSectionF']) ? 'on part of the blade' : null;
  return [colour, does && by ? `${does} at a speed that follows the ${by === 'angle' ? 'blade\'s angle' : 'swing'}` : does].filter(Boolean).join(', ');
}

/** One layer as the assistant is told of it: "3 Dark streak (black, runs along the blade)". */
export function layerLine(stack: LayerStack, i: number): string {
  const layer = layersIn(stack.tree)[i]; const sketch = layerSketch(layer);
  return `${i} ${stack.labels[i] ?? layer.name}${sketch ? ` (${sketch})` : ''}`;
}
export const listLayers = (stack: LayerStack): string => layersIn(stack.tree).map((_, i) => layerLine(stack, i)).join('; ');

export interface LayerChanges {
  /** For each layer now, the one it was before, or null for a new one. */
  from: (number | null)[];
  /** Layers now that are not to the letter what they were. */
  changed: number[];
  added: number[];
  /** Layers there were that are gone. */
  gone: number[];
  /** How many are exactly as they were. */
  same: number;
}

/** Which layer became which. The same code comes first, then the same name, place or job. */
export function compareLayers(was: LayerStack, now: LayerStack): LayerChanges {
  const before = layersIn(was.tree); const after = layersIn(now.tree);
  const old = before.map((l) => printStyle(l)); const code = after.map((l) => printStyle(l));
  const left = new Set(old.keys()); const from: (number | null)[] = after.map(() => null);
  const take = (i: number, j: number | undefined) => { if (j !== undefined) { from[i] = j; left.delete(j); } };
  code.forEach((c, i) => take(i, left.has(i) && old[i] === c ? i : [...left].find((j) => old[j] === c)));
  const same = from.map((j) => j !== null);
  const rest = () => after.map((_, i) => i).filter((i) => from[i] === null);
  // A style has one base, so another one is that base changed.
  if (from[0] === null && left.has(0)) take(0, 0);
  for (const i of rest()) { const name = now.labels[i]; if (name) take(i, [...left].find((j) => was.labels[j] === name)); }
  // Nothing was put in or taken out, so what is left changed where it is.
  if (before.length === after.length) for (const i of rest()) if (left.has(i)) take(i, i);
  for (const i of rest()) { const job = layerAnswers(after[i]); if (job && i) take(i, [...left].find((j) => j > 0 && layerAnswers(before[j]) === job)); }
  for (const i of rest()) { const next = i ? (from[i - 1] ?? -2) + 1 : 0; if (left.has(next) && before[next].name === after[i].name) take(i, next); }
  return { from, changed: from.flatMap((j, i) => (j !== null && !same[i] ? [i] : [])), added: from.flatMap((j, i) => (j === null ? [i] : [])), gone: [...left].sort((a, b) => a - b), same: same.filter(Boolean).length };
}

/** The same in words. */
export function changeWords(was: LayerStack, now: LayerStack, c: LayerChanges): string {
  const say = (what: string, stack: LayerStack, ids: number[]) => (ids.length ? [`${what}: ${ids.map((i) => layerLine(stack, i)).join('; ')}.`] : []);
  const kept = c.from.filter((j) => j !== null); const moved = kept.some((j, i) => i > 0 && j < kept[i - 1]);
  if (!moved && !c.changed.length && !c.added.length && !c.gone.length) return 'No layer is different from the style in the editor.';
  return [
    'Next to the style in the editor.', ...(moved ? ['The layers are in another order.'] : []), ...say('Changed', now, c.changed), ...say('New', now, c.added), ...say('Taken out', was, c.gone),
    c.same ? `The other ${c.same === 1 ? 'layer is' : `${c.same} layers are`} exactly as before.` : 'No layer is as it was.',
  ].join(' ');
}
