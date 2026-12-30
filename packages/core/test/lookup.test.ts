// The lookup from everyday words (lookup.ts): what people call an effect, and the styles, parts and templates any of
// which is a right answer. These are phrases somebody might type or say, so one that stops working is somebody who no
// longer finds what we have. Add the next one that fails here, with its words in lookup.ts or styleParts.ts.

import { describe, expect, it } from 'vitest';
import { LIBRARY_LOOKS } from '../src/lookLibrary';
import { CATALOGUE } from '../src/styleTree';
import { TEMPLATE_WORDS, partsMeant, sameWord, templatesMeant, wordsForStyle, wordsForTemplate } from '../src/lookup';
import { findTemplates } from '../src/styleAssist';
import { findLibraryStyles, searchStyles } from '../src/styleLibrary';
import { STYLE_PARTS } from '../src/styleParts';

const list = (s: string) => s.split(' ');

/** Phrase, then the styles of ours that answer it (without hw_), any of which has to be among the first four. */
const STYLES: [string, string][] = [
  ['campfire', 'fire embers'], ['molten metal', 'lava embers'], ['magma', 'lava embers fire stripes'], ['volcano', 'lava embers fire'], ['candy cane', 'barber'], ['barbershop pole', 'barber'], ['zebra', 'barber stripes'],
  ['galaxy', 'stardust aurora'], ['night sky', 'stardust'], ['falling snow', 'stardust static'], ['fireflies', 'stardust'], ['glitter bomb', 'stardust'],
  ['ocean waves', 'stripes current gravity weave'], ['river', 'current stripes'], ['water sloshing around', 'liquid'], ['heart monitor', 'heartbeat'], ['knight rider', 'scanner'], ['cylon eye', 'scanner'],
  ['old tv', 'static'], ['broken screen glitching', 'static'], ['pride flag', 'rainbow'], ['unicorn', 'rainbow'], ['laser bolts shooting up', 'surge tracer'], ['bullet trails', 'tracer surge'],
  ['hot metal fresh from the forge', 'tip emitter embers'], ['broken crystal about to explode', 'unstable'], ['sith rage', 'unstable'], ['reacts to how fast i move', 'swing comet current'],
  ['wakes up when i move', 'swing comet current'], ['changes when i point at the sky', 'horizon'], ['turn my wrist to change it', 'twist'], ['music visualizer', 'meter resonance hum'], ['equalizer', 'meter resonance'],
  ['two tone', 'split tip aurora'], ['half and half', 'split'], ['vintage movie', 'film'], ['1977', 'film'], ['sunset', 'horizon aurora tip'], ['opens like a flower', 'unfold'], ['loading bar', 'meter battery'],
];

/** Phrase, then the parts that answer it, any of which has to be among the first four. */
const PARTS: [string, string][] = [
  ['christmas lights', 'ornaments gold_bulbs'], ['police lights', 'taking_turns'], ['thunderstorm', 'arcs lightning_storm'], ['tesla coil', 'arcs'], ['matrix code', 'rain'], ['blood dripping', 'rain'], ['iron man reactor', 'core'],
  ['haunted fog', 'smoke'], ['poison gas', 'smoke'], ['loose wire', 'dips'], ['a dying light bulb', 'dips'], ['hyperspace', 'tracers swing_streaks'], ['shooting stars', 'tracers'], ['airport runway', 'chase'], ['theatre marquee', 'chase'],
  ['matchstick', 'tip candle_tip'], ['candle', 'candle_tip'], ['jet engine', 'emitter'], ['bamboo', 'rings'], ['lighthouse', 'beacon'], ['leaves a trail', 'swing_trail'], ['ghost rider', 'swing_fire'], ['magic wand', 'swing_sparks sparkle'],
  ['only when i swing hard', 'hard_swing'], ['pointing up', 'raise'], ['pointing at the floor', 'lower'], ['a marble rolling around', 'rolling_ball'], ['potion bottle', 'pour'], ['roll my wrist', 'twist twist_slide'],
  ['sparks when i hit something', 'clash_sparks clash_spot'], ['shockwave on impact', 'clash_rings'], ['leaves a scorch mark', 'clash_heat blast_burn'], ['deflecting blaster bolts', 'blast_ring blast_mark blast_burn'], ['stabbing', 'stab_tip stab_flood'],
  ['force push', 'force_wave'], ['healing', 'force_glow'], ['blades locked together', 'lockup_spot lockup_grind lockup_tremble'], ['dragging it on the ground', 'drag_tip drag_sparks'], ['cutting through a blast door', 'melt'],
  ['icy frost', 'sparkle'], ['a sun setting over the desert', 'two_tone three_tone'], ['halloween pumpkin', 'candle_tip'], ['a buzzing neon sign', 'dips'], ['stutters like it got knocked around', 'clash_shock'], ['shrinks back into the hilt', 'wipe'], ['whip crack in a swing', 'swing_streaks'],
  ['blocking palpatine', 'lightning lightning_storm'], ['sputters when it turns on', 'stutter'], ['unfolds from the centre', 'from_middle'], ['fades in like a ghost', 'fade'], ['overcharged ignition', 'ignition_flash'], ['exhaust heat', 'hot_hilt emitter'],
  ['powering up', 'charge_up'], ['cooling down', 'cooling_hilt'], ['an engine that will not start', 'sputter'], ['embers dying out', 'dying_embers'], ['countdown', 'three_pulses'],
];

/** Phrase, then the ProffieOS templates that answer it, any of which has to be among the first six. */
const TEMPLATES: [string, string][] = [
  ['lightning strike', 'ResponsiveLightningBlockL'], ['melting through a door', 'ResponsiveMeltL'], ['dragging the tip on the ground', 'ResponsiveDragL'], ['blocking a blaster', 'BlastL ResponsiveBlastL ResponsiveBlastWaveL ResponsiveBlastFadeL BlastFadeoutL'],
  ['blades locked together', 'ResponsiveLockupL LockupTrL LockupL'], ['flash when i hit something', 'ResponsiveClashL SimpleClashL LocalizedClashL'], ['stabbing', 'ResponsiveStabL'], ['a dot in the middle', 'Bump'], ['fade out slowly', 'TrFade TrFadeX TrSmoothFade'],
  ['blink on and off', 'Blinking BlinkingX BlinkingF BlinkingL Strobe StrobeL StrobeX'], ['sparkles', 'SparkleL Sparkle'], ['cycle through colors', 'ColorCycle RotateColorsX TrColorCycle Rainbow ColorChange ColorSequence'], ['back and forth', 'Sin Cylon'], ['drifting slowly', 'SlowNoise'],
  ['how fast i swing', 'SwingSpeed'], ['turn my wrist', 'TwistAngle'], ['pointing up', 'BladeAngle'], ['loudness of the font', 'AudioFlickerL NoisySoundLevel SmoothSoundLevel'], ['a wave spreading outward', 'TrWaveX'],
];

/** Which phrases find none of their answers, with what they found instead. */
const missed = (phrases: [string, string][], find: (q: string) => string[]) =>
  phrases.flatMap(([q, want]) => { const got = find(q); return got.some((g) => list(want).includes(g)) ? [] : [`${q} → ${got.join(', ') || 'nothing'}`]; });

describe('the lookup from everyday words', () => {
  it('finds a style of ours for what people call it', () => {
    expect(missed(STYLES, (q) => findLibraryStyles(q).map((s) => s.look.id.replace(/^hw_/, '')))).toEqual([]);
  });

  it('finds a part', () => {
    expect(missed(PARTS, (q) => partsMeant(q, 4).map((p) => p.id))).toEqual([]);
  });

  it('puts what plays on a dark blade first when that is what was asked for', () => {
    for (const [said, group] of [['preon', 'preon'], ['before it lights', 'preon'], ['before ignition', 'preon'], ['postoff', 'postoff'], ['after it goes out', 'postoff'], ['gun smoke', 'postoff']] as const) expect(partsMeant(said)[0]?.group, said).toBe(group);
  });

  it('finds a ProffieOS template', () => {
    expect(missed(TEMPLATES, (q) => findTemplates(q).slice(0, 6).map((e) => e.name))).toEqual([]);
  });

  it('puts a style, a part and a template named so first', () => {
    for (const l of LIBRARY_LOOKS.filter((x) => !x.roles.includes('motor'))) expect(findLibraryStyles(l.name)[0]?.look.name, l.name).toBe(l.name);
    for (const p of STYLE_PARTS) expect(partsMeant(p.name)[0]?.name, p.name).toBe(p.name);
    for (const name of ['SwingSpeed', 'Bump', 'ResponsiveLockupL', 'TrWipe']) expect(findTemplates(name)[0].name).toBe(name);
  });

  it('has only templates and styles that exist, and says nothing about what it does not know', () => {
    for (const g of TEMPLATE_WORDS) for (const t of g.templates) { expect(CATALOGUE[t], t).toBeTruthy(); expect(CATALOGUE[t].internal, t).toBeFalsy(); }
    for (const l of LIBRARY_LOOKS) expect(wordsForStyle(l.id), l.id).not.toBe('');
    expect(wordsForStyle('look_1')).toBe(''); expect(wordsForStyle('constructor')).toBe(''); expect(wordsForTemplate('toString')).toEqual([]);
    for (const q of ['', 'zzxqj', 'show me some styles', '!!']) { expect(partsMeant(q), q).toEqual([]); expect(templatesMeant(q), q).toEqual([]); }
  });
});

describe('telling words apart', () => {
  it('takes the forms of a word for one word', () => {
    for (const [a, b] of [['flickering', 'flicker'], ['waves', 'wavy'], ['wave', 'waves'], ['scanner', 'scan'], ['running', 'run'], ['moving', 'move'], ['stars', 'star'], ['party', 'parties'], ['electric', 'electricity'], ['twinkle', 'twinkling'], ['glow', 'glowing']]) {
      expect(sameWord(a, b), `${a} ${b}`).toBe(true); expect(sameWord(b, a), `${b} ${a}`).toBe(true);
    }
  });

  it('and keeps words apart that only start alike', () => {
    for (const [a, b] of [['sparkles', 'spark'], ['star', 'start'], ['candle', 'candy'], ['car', 'care'], ['stab', 'stable'], ['bar', 'barber'], ['hit', 'hilt'], ['tip', 'tie']]) {
      expect(sameWord(a, b), `${a} ${b}`).toBe(false); expect(sameWord(b, a), `${b} ${a}`).toBe(false);
    }
  });

  it('finds things while the word is still being typed', () => {
    expect(partsMeant('campf')[0].id).toBe('fire'); expect(partsMeant('glit').map((p) => p.id)).toContain('sparkle');
  });
});

describe('the search box on the Styles page', () => {
  const mine = { id: 'look_1', name: 'Campfire night', description: 'Mine.', by: 'you' };
  const all = [...LIBRARY_LOOKS, mine];
  const names = (q: string) => searchStyles(q, all).map((l) => l.name);

  it('shows a style named so first, then what the words mean', () => {
    expect(names('campfire').slice(0, 2)).toEqual(['Campfire night', 'Fire']);
    expect(names('police')).toEqual([]);
    expect(names('knight rider')).toEqual(['Scanner']);
  });

  it('shows everything for an empty box, and a maker\'s styles for their name', () => {
    expect(names('  ')).toHaveLength(all.length);
    expect(names('you')).toContain('Campfire night');
  });
});
