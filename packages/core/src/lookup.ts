// The lookup from everyday words to what makes a blade look that way: our own styles, the parts to build one from, and
// ProffieOS's templates. "Campfire" is not in Fire's name or description, and "melting through a door" is nowhere in
// ProffieOS's notes, so the words owners use are written down here and in styleParts.ts, next to what they mean. The
// search boxes and the assistant's searches all read the same words.
//
// Nothing here runs a model. An assistant that is handed the whole list does the matching better than any word list
// can; this is for whoever types into a search box, and for putting the likely ones first.

import { STYLE_PARTS, partById, type StylePart } from './styleParts';

// ---------------- matching words ----------------

/** Words that say nothing about which style, part, font or preset is meant. */
const EMPTY = new Set('a an and are as at be blade blades but by can choose color colors colour colours effect effects find font fonts for from get gets has have how i in into is it its just layer layers like lightsaber lightsabers look looks make match matches matching me more my of on one ones or pick please preset presets really saber sabers show so some something sounding sounds style styles that the thing things this to very want when with would you your'.split(' '));
/** An owner's words, without the ones that tell nothing. */
export const words = (s: string): string[] => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !EMPTY.has(w));

const ENDINGS = new Set(['', 's', 'es', 'd', 'ed', 'e', 'y', 'ies', 'ly', 'ing', 'er', 'ers', 'or', 'ion', 'ions', 'ive', 'ity', 'al', 'ness', 'ish', 'en']);
/** What is left of a word after `at` letters, without a letter doubled for its ending: "scan" and "scanner" leave "" and "er". */
const ending = (w: string, at: number) => { const rest = w.slice(at); return rest.length > 1 && rest[0] === w[at - 1] ? rest.slice(1) : rest; };
/** Whether two words are forms of one: "flickering" and "flicker", "waves" and "wavy", but not "sparkles" and "spark". */
export function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  let at = 0; while (at < a.length && a[at] === b[at]) at++;
  if (at < 3) return false;
  const [x, y] = [ending(a, at), ending(b, at)];
  if (!ENDINGS.has(x) || !ENDINGS.has(y)) return false;
  if (at > 3) return true;
  // Three letters in common are few: "bar" and "bars", "run" and "running", "move" and "moving", but not "car" and "care".
  if (!x || !y) return x === 's' || y === 's' || a.length - at !== x.length || b.length - at !== y.length;
  const e = (s: string) => s === 'e' || s === 'es';
  const other = e(x) ? y : e(y) ? x : null;
  return other !== null && ['ing', 'ed', 'er', 'y'].includes(other);
}

/** What a word found in a thing's name is worth, in the other words for it, and in what is said about it. */
export const WORTH = [6, 4, 2];
export type Parts<T> = (x: T) => readonly string[];

/** What the words fit and how well, best first. The last word may be half typed, which counts half. */
export function matches<T>(query: string, have: readonly T[], parts: Parts<T>, also: (x: T) => number = () => 0): { x: T; score: number }[] {
  const asked = words(query).slice(0, 12); const typed = asked[asked.length - 1];
  const terms = asked.filter((w, i) => asked.findIndex((v) => sameWord(v, w)) === i);
  const found = have
    .map((x) => {
      const said = parts(x).map(words);
      const worth = (t: string, fits: (w: string) => boolean) => { const i = said.findIndex((list) => list.some(fits)); return i < 0 ? 0 : WORTH[Math.min(i, WORTH.length - 1)]; };
      const score = terms.reduce((n, t) => n + (worth(t, (w) => sameWord(t, w)) || (t === typed ? worth(t, (w) => w.startsWith(t)) / 2 : 0)), 0);
      return { x, score: also(x) + score };
    })
    .filter((f) => f.score > 0)
    .sort((a, b) => b.score - a.score);
  // The tail of a long query is chance matches: keep what comes near the best.
  return found.filter((f) => f.score * 2 >= found[0].score);
}
/**
 * What an owner's words fit, best first. `parts`: what is known of each thing, from its name to what tells least.
 * `also`: what else speaks for it, worth as much as the words that match.
 */
export const bestMatches = <T>(query: string, have: readonly T[], parts: Parts<T>, most = 4, also?: (x: T) => number): T[] => matches(query, have, parts, also).slice(0, most).map((f) => f.x);

// ---------------- our styles ----------------

/** The parts that do what a style of ours does, so the words for one are the words for the other. */
const LIKE: Record<string, readonly string[]> = {
  hw_blade: ['steady'], hw_hum: ['hum'], hw_pulse: ['breathe', 'two_colour_pulse'], hw_unstable: ['cracks'], hw_fire: ['fire'], hw_stripes: ['flow', 'ripple'], hw_swing: ['swing_wash'],
  hw_tip: ['tip', 'two_tone'], hw_rainbow: ['rainbow'], hw_film: ['film'], hw_surge: ['surge'], hw_stardust: ['sparkle'], hw_tree: ['ornaments', 'gold_bulbs'], hw_lava: ['blobs'],
  hw_emitter: ['emitter'], hw_aurora: ['aurora'], hw_current: ['rush'], hw_dark: ['dark_core'], hw_embers: ['embers'], hw_horizon: ['raise', 'lower'], hw_core: ['core'], hw_tracer: ['tracers'],
  hw_split: ['split'], hw_barber: ['candy'], hw_static: ['grain'], hw_resonance: ['loudness'], hw_comet: ['swing_tip'], hw_weave: ['weave'], hw_sparktip: ['spark_tip'], hw_unfold: ['from_middle'],
  hw_liquid: ['pour'], hw_gravity: ['downhill'], hw_twist: ['twist'], hw_heartbeat: ['heartbeat'], hw_scanner: ['scanner'], hw_meter: ['meter'],
};
/** Words owners use for a style that neither its name, its description nor its parts' words have. */
const ALSO: Record<string, string> = {
  hw_swing: 'glow react reacts', hw_stardust: 'stars galaxy night sky space starry twinkling fireflies glitter', hw_comet: 'glow react reacts faster brighter gradual', hw_unfold: 'flower bloom petals wings',
  hw_gravity: 'ripple wave angle speed', hw_stripes: 'sea', hw_tree: 'xmas holiday strings lamps ornaments', hw_static: 'broken screen television', hw_surge: 'laser bolts shooting', hw_dark: 'black outline',
  hw_accent: 'match same copy sync mirror follow', hw_crystal: 'kyber chamber breathing glow alive pulse', hw_spark: 'hit impact clash blaster', hw_battery: 'charge level power gauge fuel loading bar', hw_meter: 'loading bar',
  hw_motor: 'spin spinning vibration vibrate rumble',
};
/** Every everyday word for a style of ours. Empty for anybody else's, whatever its id: an object has words of its own. */
export const wordsForStyle = (id: string): string => (Object.hasOwn(LIKE, id) || Object.hasOwn(ALSO, id) ? [ALSO[id] ?? '', ...(LIKE[id] ?? []).map((p) => partById(p)!.words)].join(' ').trim() : '');

// ---------------- parts ----------------

/** The parts an owner's words mean, best first. */
export const partsMeant = (query: string, most = 12): StylePart[] => bestMatches(query, STYLE_PARTS, (p) => [p.name, p.words, p.description], most);

// ---------------- ProffieOS's templates ----------------

/** ProffieOS's templates by what they do, with the words owners use for it. The likeliest of a group comes first. */
export const TEMPLATE_WORDS: readonly { words: string; templates: readonly string[] }[] = [
  { words: 'hit hits hitting impact strike struck bump crash bang duel', templates: ['ResponsiveClashL', 'SimpleClashL', 'LocalizedClashL', 'TransitionEffectL', 'ClashImpactFX'] },
  { words: 'block blocking deflect deflecting blaster bolt shot laser bullet parry stormtrooper', templates: ['ResponsiveBlastL', 'ResponsiveBlastWaveL', 'ResponsiveBlastFadeL', 'BlastL', 'BlastFadeoutL', 'OriginalBlastL'] },
  { words: 'locked together push pushing struggle duel press pressing cross crossed hold', templates: ['ResponsiveLockupL', 'LockupTrL', 'LockupL'] },
  { words: 'melting molten cut cutting door weld welding burn burning', templates: ['ResponsiveMeltL', 'LockupTrL'] },
  { words: 'dragging ground floor scrape scraping', templates: ['ResponsiveDragL', 'LockupTrL'] },
  { words: 'stabbing thrust poke pierce impale lunge', templates: ['ResponsiveStabL', 'TransitionEffectL'] },
  { words: 'electric electricity shock storm bolt zap strike sidious palpatine', templates: ['ResponsiveLightningBlockL', 'LockupTrL'] },
  { words: 'force button event trigger happens reaction', templates: ['TransitionEffectL', 'MultiTransitionEffectL', 'TimeSinceEffect'] },
  { words: 'dot spot point light middle centre center place position bulb', templates: ['Bump', 'LinearSectionF', 'CircularSectionF', 'HumpFlickerL'] },
  { words: 'tip end edge border blend gradient ombre', templates: ['SmoothStep', 'Gradient', 'AlphaL'] },
  { words: 'transparent see through mask shape opacity', templates: ['AlphaL', 'AlphaMixL'] },
  { words: 'blend between mixture halfway', templates: ['Mix', 'AlphaMixL', 'Gradient'] },
  { words: 'fading slowly slow soft gentle dissolve disappear', templates: ['TrFade', 'TrSmoothFade', 'TrFadeX', 'TrSmoothFadeX'] },
  { words: 'blink blinking flash flashing off warning strobing', templates: ['BlinkingL', 'Blinking', 'BlinkingX', 'BlinkingF', 'StrobeL', 'Strobe', 'StrobeX', 'TrBlink'] },
  { words: 'sparkles glitter stars twinkle twinkling snow dust magic', templates: ['SparkleL', 'Sparkle', 'SparkleF', 'RandomPerLEDFlickerL'] },
  { words: 'randomly chance twinkling unpredictable', templates: ['RandomBlinkL', 'RandomFlicker', 'RandomF', 'RandomPerLEDFlickerL', 'RandomBlink'] },
  { words: 'cycle cycling rotate change changing party disco rgb spectrum turn', templates: ['ColorCycle', 'RotateColorsX', 'TrColorCycle', 'Rainbow', 'ColorSequence', 'ColorChange'] },
  { words: 'pride unicorn spectrum every', templates: ['Rainbow'] },
  { words: 'back forth pendulum oscillate fro swell', templates: ['Sin', 'Cylon', 'PulsingF'] },
  { words: 'scanner knight rider eye sweep sweeping', templates: ['Cylon'] },
  { words: 'drift drifting slowly wander wandering organic smooth', templates: ['SlowNoise', 'ChangeSlowly'] },
  { words: 'bands flow flowing moving river wave waves ripple ripples energy travel stream', templates: ['Stripes', 'StripesX', 'HardStripes', 'HardStripesX'] },
  { words: 'flame flames burning campfire torch', templates: ['StyleFire', 'StaticFire'] },
  { words: 'sound hum audio loud loudness volume music voice', templates: ['AudioFlickerL', 'AudioFlicker', 'NoisySoundLevel', 'SmoothSoundLevel', 'WavLen'] },
  { words: 'flickering shimmer film grain rough jitter', templates: ['AudioFlickerL', 'RandomFlicker', 'BrownNoiseFlickerL', 'HumpFlickerL', 'RandomPerLEDFlickerL'] },
  { words: 'breathe breathing pulse throb heartbeat', templates: ['PulsingL', 'PulsingX', 'Pulsing', 'PulsingF', 'TransitionPulseL'] },
  { words: 'fast faster speed move moving motion react responsive wave', templates: ['SwingSpeed', 'SwingAcceleration'] },
  { words: 'pointing raise lower tilt gravity sky floor up down level', templates: ['BladeAngle', 'BladeAngleX'] },
  { words: 'turn roll rotate wrist twisting', templates: ['TwistAngle', 'TwistAcceleration'] },
  { words: 'charge power fuel gauge', templates: ['BatteryLevel'] },
  { words: 'ignite ignition retract retraction power start stop turn off', templates: ['InOutTrL', 'IgnitionTime', 'RetractionTime', 'IgnitionDelay', 'RetractionDelay'] },
  { words: 'preon postoff before after charge charging windup cooldown dark', templates: ['TransitionEffectL', 'WavLen', 'TrConcat'] },
  { words: 'extend unroll along sweep', templates: ['TrWipe', 'TrWipeIn', 'TrWipeX', 'TrWipeInX', 'TrCenterWipe', 'TrCenterWipeIn'] },
  { words: 'spread spreading outward ring rings shockwave ripple', templates: ['TrWaveX', 'TrCenterWipe', 'ResponsiveBlastWaveL'] },
  { words: 'spark leading racing', templates: ['TrWipeSparkTip', 'TrSparkX', 'TrWipeInSparkTip'] },
  { words: 'bounce bouncy bouncing', templates: ['TrBoing', 'TrBoingX'] },
  { words: 'repeat repeating over again forever', templates: ['TransitionLoopL', 'TrLoop', 'TransitionLoopWhileL', 'TrLoopN'] },
  { words: 'steps order after another sequence then', templates: ['TrConcat', 'EffectSequence', 'TransitionEffectL'] },
  { words: 'wait pause hold stay', templates: ['TrDelay', 'TrExtend', 'TrDelayX', 'TrExtendX'] },
  { words: 'range map convert percent', templates: ['Scale'] },
  { words: 'opposite reverse flip', templates: ['InvertF'] },
  { words: 'setting saved option editable', templates: ['RgbArg', 'IntArg', 'ColorSelect', 'IntSelect'] },
  { words: 'blocky chunky blocks pixels pixel', templates: ['Pixelate', 'PixelateX'] },
];
const BY_TEMPLATE = new Map<string, string[]>();
for (const g of TEMPLATE_WORDS) for (const t of g.templates) BY_TEMPLATE.set(t, [...(BY_TEMPLATE.get(t) ?? []), ...g.words.split(' ')]);

/** The everyday words for a ProffieOS template, or none. */
export const wordsForTemplate = (name: string): readonly string[] => BY_TEMPLATE.get(name) ?? [];

/** The templates an owner's words mean, best first, by the everyday words alone: their names and notes are the caller's to search. */
export function templatesMeant(query: string, most = 14): string[] {
  const asked = words(query); if (!asked.length) return [];
  // More of the words said, then the group whose first choice it is.
  const fit = TEMPLATE_WORDS.map((g) => { const list = g.words.split(' '); return asked.filter((t) => list.some((w) => sameWord(t, w))).length; });
  const best = Math.max(...fit); if (!best) return [];
  const score = new Map<string, number>();
  TEMPLATE_WORDS.forEach((g, i) => { if (fit[i] * 2 >= best) g.templates.forEach((t, k) => score.set(t, Math.max(score.get(t) ?? 0, fit[i] - k / 100))); });
  return [...score].sort(([, a], [, b]) => b - a).slice(0, most).filter(([, s]) => s > 0).map(([t]) => t);
}
