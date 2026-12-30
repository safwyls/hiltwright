// The parts library (styleParts.ts): every part is sound ProffieOS code, does something to see at the moment it claims
// to, and leaves the blade alone otherwise; and a stack of them comes out in an order that works, with no two colours on
// one live setting. That they compile, and how big they are, is apps/desktop/test/partSizes.test.ts.

import { describe, expect, it } from 'vitest';
import { drawBlade, type SceneName } from '../src/bladePicture';
import { colourHex } from '../src/layerCard';
import { checkStyle } from '../src/styleCheck';
import { LIBRARY_LOOKS } from '../src/lookLibrary';
import { libraryTree } from '../src/styleLibrary';
import { DIAL_RANGE, PART_GROUPS, STYLE_PARTS, addParts, hiddenByIgnition, ignitionAt, layerAnswers, partById, partCanFollow, partLayer, partNamed, retractWithSound, retractsAhead, settingName, stackParts, type Dial, type PartGroup, type PartPick, type PartStack, type StylePart } from '../src/styleParts';
import { TR_CHOICES } from '../src/layerCard';
import { BladeSim, registerStyleSim, showsWhileOff, unregisterStyleSim, type OffEffect } from '../src/sim';
import { evaluateStyle, fixedNumber, parseStyle, printStyle, type Node } from '../src/styleTree';

const BLUE = parseStyle('RgbArg<BASE_COLOR_ARG,Rgb<0,0,255>>');
const WIPE = parseStyle('InOutTrL<TrWipe<300>,TrWipeIn<500>>');
/** It plays while the blade is off, so it goes over the ignition. */
const offPart = (p: StylePart) => p.group === 'preon' || p.group === 'postoff';
/** One part on a plain blue blade. */
const alone = (p: StylePart, pick: Omit<PartPick, 'part'> = {}): Node => {
  const layer = partLayer(p, BLUE, pick);
  return { name: 'Layers', args: p.group === 'base' ? [layer, WIPE] : p.answers === 'ignition' ? [BLUE, layer] : offPart(p) ? [BLUE, WIPE, layer] : [BLUE, layer, WIPE] };
};
const PLAIN: Node = { name: 'Layers', args: [BLUE, WIPE] };
const draw = (tree: Node, scene: SceneName, pixels = 60) => drawBlade(evaluateStyle(tree).make, scene, pixels);
const sceneOf = (p: StylePart): SceneName => (p.answers === 'force' ? 'force' : ({ base: 'idle', pattern: 'idle', place: 'idle', swing: 'swing', angle: 'tilt', hit: 'hits', hold: 'holds', power: 'power', preon: 'preon', postoff: 'preon' } as const)[p.group]);
/** The share of a run's picture that differs from a plain blue blade's. */
const differs = (tree: Node, scene: SceneName): number => {
  const a = draw(tree, scene).picture.rgb; const b = draw(PLAIN, scene).picture.rgb; let n = 0;
  for (let i = 0; i < a.length; i += 3) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 24) n++;
  return n / (a.length / 3);
};
const ok = <T extends object>(r: T | { error: string }): T => { if ('error' in r) throw new Error(r.error as string); return r as T; };
/** A style's code on one line. */
const flat = (n: Node) => printStyle(n).replace(/\s+/g, '');
/** Every colour each live setting stands for in a style. */
function settings(tree: Node): Map<number, Set<string>> {
  const out = new Map<number, Set<string>>();
  (function walk(n: Node): void {
    if (n.name === 'RgbArg') { const arg = fixedNumber(n.args[0])!; out.set(arg, (out.get(arg) ?? new Set()).add(colourHex(n.args[1]) ?? printStyle(n.args[1]))); }
    n.args.forEach(walk);
  })(tree);
  return out;
}
const oneColourEach = (tree: Node) => [...settings(tree).values()].every((s) => s.size === 1);

describe('every part', () => {
  it('has a name of its own, words to find it by, and friends that exist', () => {
    expect(new Set(STYLE_PARTS.map((p) => p.id)).size).toBe(STYLE_PARTS.length);
    expect(new Set(STYLE_PARTS.map((p) => p.name.toLowerCase())).size).toBe(STYLE_PARTS.length);
    for (const p of STYLE_PARTS) {
      expect(p.words.split(' ').length, p.id).toBeGreaterThan(3);
      for (const w of p.with ?? []) expect(partById(w), `${p.id} with ${w}`).not.toBeNull();
      expect(p.description, p.id).toMatch(/^[A-Z].*\.$/);
      expect(p.description, p.id).not.toMatch(/^Its? |\blook\b|—/);
      if (p.dials.includes('at')) expect(p.at, p.id).toBeTypeOf('number');
    }
    for (const g of Object.keys(PART_GROUPS)) expect(STYLE_PARTS.filter((p) => p.group === g).length, g).toBeGreaterThan(3);
  });

  // A test for each part: as one test, they took 37 s together on a slow GitHub runner (pause.ts says why that matters).
  it.each(STYLE_PARTS)('is sound code that the preview runs in full, on any length of blade, at both ends of every dial: $id', (p) => {
    const least = Object.fromEntries(p.dials.map((d) => [d, DIAL_RANGE[d][0]])); const most = Object.fromEntries(p.dials.map((d) => [d, DIAL_RANGE[d][1]]));
    for (const pick of [{}, least, most]) {
      const tree = alone(p, pick);
      expect(checkStyle(tree).map((x) => x.text), JSON.stringify(pick)).toEqual([]);
      const { report } = evaluateStyle(tree);
      expect(report.unsupported).toEqual([]);
      expect(report.approximate.filter((a) => a !== 'SoundLevel' && !(offPart(p) && a === 'WavLen'))).toEqual([]);
      const run = draw(tree, sceneOf(p), pick === most ? 144 : 20);
      expect(run.dark).toBe(false); expect(run.stoppedAt).toBeNull();
    }
  });

  it('shows, at the moment its group is for', () => {
    // These two are the plain blade it is compared with, or as good as.
    const plain = ['steady', 'wipe'];
    for (const p of STYLE_PARTS) if (!plain.includes(p.id)) expect(differs(alone(p, { colours: p.colours.map((c, i) => (i || p.group !== 'base' || !c ? null : 'Rgb<0,0,255>')) }), sceneOf(p)), p.id).toBeGreaterThan(0.004);
  }, 60_000);

  it('leaves a blade alone that is held still, unless it is a part that always shows', () => {
    // Force and the two ignition extras are quiet at rest too, once the blade has been on for a while.
    for (const p of STYLE_PARTS) if ((['swing', 'hit', 'hold', 'preon', 'postoff'] as PartGroup[]).includes(p.group)) expect(differs(alone(p), 'idle'), p.id).toBe(0);
  }, 60_000);

  it('uses every colour it asks for, and every dial it offers and no other', () => {
    for (const p of STYLE_PARTS) {
      const odd = p.colours.map((_, i) => `Rgb<${11 + i},${22 + i},${33 + i}>`);
      const code = printStyle(partLayer(p, null, { colours: odd }));
      odd.forEach((c, i) => expect(code, `${p.id}: ${p.colours[i].what}`).toContain(c));
      p.colours.forEach((c) => { if (c.setting) expect(settingName(c.setting), p.id).not.toBe(c.setting); });
      const at = (d: Dial, v: number) => printStyle(partLayer(p, null, { [d]: v }));
      for (const d of Object.keys(DIAL_RANGE) as Dial[]) expect(at(d, d === 'at' ? 10 : 50) !== at(d, d === 'at' ? 70 : 95), `${p.id} ${d}`).toBe(p.dials.includes(d));
    }
  });

  it('is known by its id or its name, however that is written', () => {
    expect(partNamed('knight rider')).toBeNull();
    for (const said of ['gold_bulbs', 'Warm bulbs', 'warm-bulbs', 'WARM BULBS']) expect(partNamed(said)?.id, said).toBe('gold_bulbs');
  });
});

describe('a part for a dark blade', () => {
  const off = STYLE_PARTS.filter(offPart);
  /** The columns of the preon scene, 10 ms each, in which a part changes anything. */
  const shows = (p: StylePart): number[] => {
    const a = draw(alone(p), 'preon').picture; const b = draw(PLAIN, 'preon').picture; const cols = new Set<number>();
    for (let i = 0; i < a.rgb.length; i += 3) if (Math.abs(a.rgb[i] - b.rgb[i]) + Math.abs(a.rgb[i + 1] - b.rgb[i + 1]) + Math.abs(a.rgb[i + 2] - b.rgb[i + 2]) > 24) cols.add(Math.floor(((i / 3) % a.width) / 2));
    return [...cols].sort((x, y) => x - y);
  };

  it('is over when the font\'s sound is, and leaves the lit blade alone', () => {
    for (const p of off) {
      const cols = shows(p); const [from, to] = p.group === 'preon' ? [20, 120] : [320, 420];
      expect(cols[0], p.id).toBeGreaterThanOrEqual(from); expect(cols.at(-1), p.id).toBeLessThanOrEqual(to + 2);
      // Enough of the sound has light in it to be seen.
      expect(cols.length, p.id).toBeGreaterThan(40);
    }
  }, 60_000);

  it('lasts as long as the sound whatever its length, and is skipped when the font has none', () => {
    for (const p of off) {
      const effect = `EFFECT_${p.group.toUpperCase()}` as OffEffect; const id = `sound_length_${p.id}`;
      registerStyleSim(id, evaluateStyle(alone(p)).make);
      // ProffieOS raises EFFECT_PREON for a font with no preon sound too, with a length of nothing.
      expect(showsWhileOff(id, effect), p.id).toBe(true); expect(showsWhileOff(id, effect, 0), p.id).toBe(false);
      for (const seconds of [0.4, 2.5]) {
        const [quiet, asked] = [new BladeSim(id, 30, 3), new BladeSim(id, 30, 3)]; for (const s of [quiet, asked]) s.frame(0);
        asked.doEffect(effect, 0, -1, seconds); let last = 0;
        for (let t = 10; t <= seconds * 1000 + 800; t += 10) { const [a, b] = [quiet.frame(t), asked.frame(t)]; if (a.some((v, i) => Math.abs(v - b[i]) > 0.004)) last = t; }
        // Each step of a light ends a frame late, on a saber too: a light of several is over a few frames after the sound.
        expect(last, `${p.id}, ${seconds} s`).toBeLessThanOrEqual(seconds * 1000 + 60); expect(last, `${p.id}, ${seconds} s`).toBeGreaterThan(seconds * 600);
      }
      unregisterStyleSim(id);
    }
  }, 60_000);

  it('takes every time in it from the sound, so a font without one shows nothing', () => {
    for (const p of off) {
      const code = flat(partLayer(p, null));
      expect(code, p.id).toMatch(new RegExp(`,EFFECT_${p.group.toUpperCase()}>$`));
      expect(code, p.id).not.toMatch(/Tr(Fade|Delay|Wipe|WipeIn)<\d/);
      expect(code, p.id).toContain(`WavLen<EFFECT_${p.group.toUpperCase()}>`);
    }
  });

  it('goes over the ignition however it is added, and is found out when it sits under it', () => {
    const s = ok(stackParts([{ part: 'cooling_hilt' }, { part: 'charge_up' }, { part: 'steady' }, { part: 'ignition_flash' }]));
    expect(s.labels.slice(-3)).toEqual(['Wipe', 'Charge up', 'Cooling hilt']);
    expect(ignitionAt(s.tree)).toBe(s.tree.args.length - 3); expect(hiddenByIgnition(s.tree)).toEqual([]);
    const added = ok(addParts(PLAIN, [null, 'On and off'], [{ part: 'hilt_glow' }, { part: 'stars' }]));
    expect(added.labels).toEqual([null, 'Stars', 'On and off', 'Hilt glow']);
    // Another ignition takes the old one's place, and stays under them.
    const relit = ok(addParts(added.tree, added.labels, [{ part: 'stutter' }]));
    expect(relit.labels).toEqual([null, 'Stars', 'Stutter', 'Hilt glow']);
    const [blue, stars, wipe, glow] = added.tree.args;
    expect(hiddenByIgnition({ name: 'Layers', args: [blue, glow, stars, wipe] })).toEqual([{ at: 1, answers: 'preon' }]);
    expect(addParts(added.tree, added.labels, [{ part: 'tip', insteadOf: 3 }])).toEqual({ error: expect.stringContaining('belongs under it') });
    expect(addParts(added.tree, added.labels, [{ part: 'gun_smoke', insteadOf: 1 }])).toEqual({ error: expect.stringContaining('goes above the ignition') });
    // The other one for the same moment steps aside when asked.
    expect(ok(addParts(added.tree, added.labels, [{ part: 'crackle' }], true)).labels).toEqual([null, 'Stars', 'On and off', 'Crackle']);
  });

  /** When the blade is out, in ms after it is switched off, with a retraction sound of this many seconds. */
  const outAfter = (tree: Node, seconds: number): number => {
    const id = 'parts_out_test'; registerStyleSim(id, evaluateStyle(tree).make); const sim = new BladeSim(id, 30, 1);
    sim.setOn(true); for (let t = 0; t < 1500; t += 10) sim.frame(t);
    sim.setOn(false, seconds); let last = 0; for (let t = 0; t <= 4000; t += 10) if (sim.frame(1500 + t).some((v) => v > 0.02)) last = t;
    unregisterStyleSim(id); return last;
  };

  it('is not left waiting on a dark blade: the blade can go out for as long as the retraction sound', () => {
    const cool = partLayer(partById('cooling_hilt')!, null); const style = (out: string): Node => ({ name: 'Layers', args: [BLUE, parseStyle(`InOutTrL<TrWipe<300>,${out}>`), cool] });
    expect(retractsAhead(style('TrWipeIn<500>'))).toEqual({ at: 1, ms: 500 });
    // Nothing to put right: no light after, the light under the ignition, a blade that already follows the sound, and one that is out at once.
    expect(retractsAhead(PLAIN)).toBeNull(); expect(retractsAhead({ name: 'Layers', args: [BLUE, cool, WIPE] })).toBeNull();
    for (const out of ['TrWipeInX<RetractionTime<0>>', 'TrWipeInX<RetractionTime<>>', 'TrInstant']) expect(retractsAhead(style(out)), out).toBeNull();
    // Every timed transition the editor offers, in each of the ways its time is written.
    for (const [tr] of TR_CHOICES.filter(([t]) => t !== 'TrInstant')) for (const out of [`${tr}<400>`, `${tr}X<Int<400>>`, `${tr}X<RetractionTime<400>>`]) {
      const was = style(out); expect(retractsAhead(was), out).toEqual({ at: 1, ms: 400 });
      const now: Node = { ...was, args: was.args.map((l, i) => (i === 1 ? retractWithSound(l) : l)) };
      expect(flat(now.args[1]), out).toBe(`InOutTrL<TrWipe<300>,${tr}X<RetractionTime<0>>>`); expect(retractsAhead(now), out).toBeNull(); expect(checkStyle(now), out).toEqual([]);
      expect(flat(was.args[1]), out).toContain(out);
    }
  });

  it('follows straight on in a style made of parts, whichever ignition it has', () => {
    for (const p of STYLE_PARTS.filter((x) => x.answers === 'ignition')) {
      const s = ok(stackParts([{ part: p.id }, { part: 'gun_smoke' }])); expect(retractsAhead(s.tree), p.id).toBeNull(); expect(checkStyle(s.tree), p.id).toEqual([]);
      const out = outAfter(s.tree, 1.4); expect(out, p.id).toBeGreaterThan(1150);
      // Stutter flickers first, so its last bit of blade goes out under the light. The rest are out as the sound ends.
      expect(out, p.id).toBeLessThanOrEqual(p.id === 'stutter' ? 1750 : 1420);
      // Without such a light a style keeps its own time.
      expect(outAfter(ok(stackParts([{ part: p.id }])).tree, 1.4), p.id).toBeLessThan(850);
    }
  });
});

describe('a stack of parts', () => {
  const deep: PartPick[] = [
    { part: 'clash_sparks' }, { part: 'swing_tip', colours: ['Rgb<255,120,0>'] }, { part: 'tracers' }, { part: 'cracks', colours: ['Rgb<255,0,0>'] }, { part: 'emitter' }, { part: 'stutter' },
    { part: 'lockup_grind' }, { part: 'blast_burn' }, { part: 'force_wave' }, { part: 'swing_trail' }, { part: 'melt' }, { part: 'dips' }, { part: 'hot_hilt' },
  ];

  it('goes in an order that works, whatever order it was picked in', () => {
    const s = ok(stackParts(deep));
    expect(s.labels[0]).toBe('Unstable');
    expect(s.labels.at(-1)).toBe('Stutter');
    const at = (name: string) => s.labels.indexOf(name);
    expect(at('Tracers')).toBeLessThan(at('Emitter flare'));
    expect(at('Emitter flare')).toBeLessThan(at('Swing tip'));
    expect(at('Swing tip')).toBeLessThan(at('Clash sparks'));
    expect(at('Clash sparks')).toBeLessThan(at('Grinding lockup'));
    expect(at('Grinding lockup')).toBeLessThan(at('Hot hilt'));
    expect(s.tree.args).toHaveLength(s.labels.length);
    expect(checkStyle(s.tree)).toEqual([]);
    expect(evaluateStyle(s.tree).report.unsupported).toEqual([]);
    expect(draw(s.tree, 'fight').stoppedAt).toBeNull();
  });

  it('answers what every style of ours answers, and only once', () => {
    const s = ok(stackParts(deep)); const answers = s.tree.args.slice(1).map(layerAnswers).filter(Boolean);
    expect([...answers].sort()).toEqual(['blast', 'clash', 'drag', 'force', 'ignition', 'lightning', 'lockup', 'melt', 'stab', ...(answers.includes('ignition') ? [] : ['x'])].sort());
    expect(s.notes.join(' ')).toBe('Added the usual lightning block, drag, stab tip.');
    const bare = ok(stackParts([{ part: 'aurora' }], true));
    expect(bare.labels).toEqual(['Aurora', 'Wipe']);
    expect(ok(stackParts([{ part: 'stars' }])).labels.slice(0, 2)).toEqual(['Steady', 'Stars']);
  });

  it('never puts two colours on one live setting, however many parts want the same one', () => {
    expect(oneColourEach(ok(stackParts(deep)).tree)).toBe(true);
    const many = ok(stackParts([{ part: 'flow' }, ...['stars', 'tracers', 'rain', 'surge', 'scanner', 'spot', 'tip'].map((part, i) => ({ part, colours: [`Rgb<${i * 30},200,10>`] }))]));
    expect(oneColourEach(many.tree)).toBe(true);
    // The settings ran out, and the rest of the colours are still there, written plainly.
    expect(flat(many.tree)).toContain('AlphaL<Rgb<180,200,10>');
    const swings = ok(stackParts([{ part: 'swing_wash', colours: ['Rgb<255,0,0>'] }, { part: 'swing_tip', colours: ['Rgb<0,255,0>'] }]));
    expect(settings(swings.tree).get(18)).toEqual(new Set(['#ff0000']));
  });

  it('is refused in plain words when the picks make no sense', () => {
    const says = (picks: PartPick[]) => { const r = stackParts(picks); return 'error' in r ? r.error : 'fine'; };
    expect(says([])).toMatch(/No parts/);
    expect(says([{ part: 'warp core' }])).toMatch(/no part called "warp core"/);
    expect(says([{ part: 'fire' }, { part: 'aurora' }])).toMatch(/one base, and Fire and Aurora/);
    expect(says([{ part: 'wipe' }, { part: 'stutter' }])).toMatch(/lights in one way/);
    expect(says([{ part: 'tip', colours: ['Red', 'Blue'] }])).toMatch(/takes one colour, and was given 2/);
    expect(says([{ part: 'tip', colours: ['Rainbow'] }])).toMatch(/not a plain colour/);
    expect(says(Array.from({ length: 30 }, () => ({ part: 'spot' })))).toMatch(/30 parts/);
  });

  it('says when a dial was turned that a part does not have, and keeps to the range of one it has', () => {
    const s = ok(stackParts([{ part: 'steady', size: 200 }, { part: 'spot', at: 900, size: 100000 }]));
    expect(s.notes.join(' ')).toContain('Steady has no size to set');
    expect(flat(s.tree)).toContain('Bump<Int<32768>,Int<32000>>');
  });

  it('takes the owner\'s names for the layers', () => {
    expect(ok(stackParts([{ part: 'steady', name: 'Tree green' }, { part: 'stars', name: ' ' }])).labels.slice(0, 2)).toEqual(['Tree green', 'Stars']);
  });
});

describe('a part whose speed follows the saber', () => {
  const follow = STYLE_PARTS.filter(partCanFollow);
  it('is sound code that keeps its own speed on a level or a still blade, and is any part that moves', () => {
    for (const id of ['ripple', 'flow', 'cracks', 'surge', 'chase', 'tracers', 'scanner', 'stars', 'breathe']) expect(follow.map((p) => p.id)).toContain(id);
    for (const id of ['steady', 'fire', 'sparkle', 'tip', 'clash_spot', 'wipe']) expect(follow.map((p) => p.id)).not.toContain(id);
    for (const p of follow) for (const follows of ['raise', 'lower', 'swing'] as const) {
      const tree = alone(p, { follows }); expect(checkStyle(tree), `${p.id} ${follows}`).toEqual([]);
      expect(printStyle(tree), p.id).not.toBe(printStyle(alone(p)));
    }
  });
  it('says so when it has none', () => {
    expect(ok(stackParts([{ part: 'steady', follows: 'raise' }])).notes).toContain('Steady does not move at a speed, so nothing in it follows the saber.');
  });
});

describe('parts put on a style that is there already', () => {
  const mine = ok(stackParts([{ part: 'film', colours: ['Rgb<0,255,0>'] }]));
  const names = (s: Omit<PartStack, 'labels'> & { labels: (string | null)[] }) => s.labels;

  it('go under the hits and holds when they always show, and on top of them when they are one', () => {
    const s = ok(addParts(mine.tree, mine.labels, [{ part: 'force_wave' }, { part: 'swing_tip' }, { part: 'stars' }]));
    expect(names(s)).toEqual(['Film flicker', 'Stars', 'Swing tip', ...mine.labels.slice(1, -1), 'Force wave', 'Wipe']);
    expect(printStyle({ name: 'Layers', args: s.tree.args.filter((_, i) => !['Stars', 'Swing tip', 'Force wave'].includes(names(s)[i]!)) })).toBe(printStyle(mine.tree));
    expect(oneColourEach(s.tree)).toBe(true);
  });

  it('take the place of the old base, with its colour setting, and of the old ignition', () => {
    const s = ok(addParts(mine.tree, mine.labels, [{ part: 'fire' }, { part: 'fade' }]));
    expect(names(s)).toEqual(['Fire', ...mine.labels.slice(1, -1), 'Fade']);
    expect(flat(s.tree.args[0])).toContain('StyleFire<RgbArg<BASE_COLOR_ARG,Rgb<255,0,0>>');
    expect(s.tree.args.filter((l) => l.name === 'InOutTrL')).toHaveLength(1);
  });

  it('take out what answered the same thing only when asked to', () => {
    const both = ok(addParts(mine.tree, mine.labels, [{ part: 'clash_rings' }]));
    expect(both.tree.args.map(layerAnswers).filter((a) => a === 'clash')).toHaveLength(2);
    const one = ok(addParts(mine.tree, mine.labels, [{ part: 'clash_rings' }], true));
    expect(one.tree.args.map(layerAnswers).filter((a) => a === 'clash')).toHaveLength(1);
    expect(one.notes).toEqual(['Took out Clash spot.']);
  });

  it('take the place of one layer when told which, with the live setting it had', () => {
    const three = ok(stackParts([{ part: 'film' }, { part: 'surge', colours: ['Rgb<0,0,0>'] }, { part: 'swing_tip' }]));
    const s = ok(addParts(three.tree, three.labels, [{ part: 'tracers', insteadOf: 1 }, { part: 'stars' }]));
    expect(names(s).slice(0, 4)).toEqual(['Film flicker', 'Tracers', 'Swing tip', 'Stars']);
    expect(flat(three.tree.args[1])).toContain('RgbArg<ALT_COLOR_ARG,Rgb<0,0,0>>'); expect(flat(s.tree.args[1])).toContain('RgbArg<ALT_COLOR_ARG,Rgb<255,255,255>>');
    expect(oneColourEach(s.tree)).toBe(true); expect(s.notes).toEqual(['Tracers took the place of layer 1, Power surge.']);
  });

  it('works on any of our own styles, and on a style that is not a stack', () => {
    for (const n of LIBRARY_LOOKS) {
      const tree = libraryTree(n);
      const had = checkStyle(tree).length;
      const s = ok(addParts(tree, [], [{ part: 'tracers' }, { part: 'lockup_grind' }], true));
      expect(checkStyle(s.tree).length, n.id).toBe(had);
      expect(s.tree.args.length, n.id).toBe(s.labels.length);
    }
    const s = ok(addParts(parseStyle('Red'), [], [{ part: 'stars' }]));
    expect(flat(s.tree)).toMatch(/^Layers<Red,AlphaL</);
  });

  it('knows what a layer answers, ours or anyone\'s', () => {
    const is = (code: string) => layerAnswers(parseStyle(code));
    expect(is('ResponsiveBlastWaveL<White,Int<700>,Int<100>,Int<500>,Int<28000>,Int<8000>,EFFECT_CLASH>')).toBe('clash');
    expect(is('BlastL<White>')).toBe('blast');
    expect(is('LockupTrL<White,TrInstant,TrFade<300>,SaberBase::LOCKUP_MELT>')).toBe('melt');
    expect(is('TransitionEffectL<TrConcat<TrInstant,Red,TrFade<300>>,EFFECT_FORCE>')).toBe('force');
    expect(is('AlphaL<White,SwingSpeed<400>>')).toBeNull();
    for (const p of STYLE_PARTS) if (p.answers) expect(layerAnswers(partLayer(p)), p.id).toBe(p.answers);
  });
});
