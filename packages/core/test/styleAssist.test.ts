// The assistant's tools (styleAssist.ts) and the picture they draw (bladePicture.ts): what a model is told, what it can
// look up, what the preview shows and catches, and what may be handed to the owner's editor.

import { describe, expect, it } from 'vitest';
import { SCENES, drawBlade, type BladePicture, type SceneName } from '../src/bladePicture';
import { readLayer } from '../src/layerCard';
import { LIBRARY_LOOKS } from '../src/lookLibrary';
import { BladeSim, registerStyleSim, unregisterStyleSim } from '../src/sim';
import { ASSIST_TOOLS, describeCurrent, findTemplates, runAssistTool, styleGuide, type AssistContext } from '../src/styleAssist';
import { libraryTree } from '../src/styleLibrary';
import { PART_GROUPS, STYLE_PARTS, stackParts, type PartPick } from '../src/styleParts';
import { CATALOGUE, defaultTree, evaluateStyle, parseStyle, printStyle } from '../src/styleTree';
import { checkStyle } from '../src/styleCheck';

const PLAIN = printStyle(defaultTree().tree);
/** The code of a style of these parts. */
const built = (picks: PartPick[]) => { const s = stackParts(picks); if ('error' in s) throw new Error(s.error); return printStyle(s.tree); };
const ctx = (over: Partial<AssistContext> = {}): AssistContext => ({ pixels: 132, current: { name: 'My style', code: PLAIN }, ...over });
/** A style handed over the way a model gets there: code nobody tried is held back once, and then goes by itself. */
const handOver = (args: Record<string, unknown>, c: AssistContext) => {
  const r = runAssistTool('propose_style', args, c);
  return !r.ok && r.built ? runAssistTool('propose_style', { ...args, code: null }, { ...c, built: r.built }) : r;
};
/** The brightest channel values in a column, hilt first. */
const column = (p: BladePicture, x: number): [number, number, number][] =>
  Array.from({ length: p.height }, (_, i) => { const o = ((p.height - 1 - i) * p.width + x) * 3; return [p.rgb[o], p.rgb[o + 1], p.rgb[o + 2]]; });
const lit = (px: [number, number, number]) => Math.max(...px) > 40;
const draw = (code: string, scene: SceneName = 'fight', pixels = 132) => drawBlade(evaluateStyle(parseStyle(code)).make, scene, pixels);

describe('the picture of a run', () => {
  it('draws the blade dark before ignition, lit after it, and dark again after retraction', () => {
    const r = draw(PLAIN);
    expect(r.picture.rgb.length).toBe(r.picture.width * r.picture.height * 3);
    const at = (ms: number) => column(r.picture, Math.floor(ms / SCENES.fight.step) * 2);
    expect(at(100).some(lit)).toBe(false);
    expect(at(1200).every(lit)).toBe(true);
    expect(at(6900).some(lit)).toBe(false);
    expect(r.dark).toBe(false);
    expect(r.stoppedAt).toBeNull();
  });

  it('puts the hilt at the bottom: a wipe on fills from there', () => {
    const r = draw('Layers<Red,InOutTrL<TrWipe<600>,TrWipeIn<600>>>');
    const mid = column(r.picture, Math.floor(500 / SCENES.fight.step) * 2);
    expect(lit(mid[4])).toBe(true);
    expect(lit(mid[mid.length - 5])).toBe(false);
  });

  it('marks each moment at the column where the style answers', () => {
    const r = draw('Layers<Blue,TransitionEffectL<TrConcat<TrInstant,Red,TrFade<300>>,EFFECT_CLASH>,InOutTrL<TrWipe<100>,TrWipeIn<100>>>');
    const clash = r.moments.find((m) => m.what.includes('clash'))!;
    expect(column(r.picture, clash.x - 4)[100][0]).toBe(0);
    expect(column(r.picture, clash.x + 2)[100][0]).toBeGreaterThan(150);
  });

  it('gives the resting colour, and says when nothing lights up', () => {
    expect(draw('Layers<Red,InOutTrL<TrWipe<100>,TrWipeIn<100>>>').rest).toBe('#ff0000');
    expect(draw('Black').dark).toBe(true);
  });

  it('draws every scene, and stops a style that takes too long', () => {
    for (const s of Object.keys(SCENES) as SceneName[]) expect(draw(PLAIN, s).dark, s).toBe(false);
    let t = 0;
    const r = drawBlade(evaluateStyle(parseStyle(PLAIN)).make, 'fight', 132, () => (t += 400));
    expect(r.stoppedAt).toBeGreaterThan(0);
    expect(r.stoppedAt).toBeLessThan(200);
  });

  it('keeps an odd blade length within bounds', () => {
    expect(draw(PLAIN, 'fight', 5000).picture.height).toBe(288);
    expect(draw(PLAIN, 'fight', Number.NaN).picture.height).toBe(264);
  });
});

describe('what is measured in a run', () => {
  const END = 'InOutTrL<TrWipe<300>,TrWipeIn<500>>';
  /** The five colours of a line of the table, hilt first, as numbers. */
  const row = (r: { readings: string[] }, what: string): number[][] => {
    const line = r.readings.find((l) => l.startsWith(`- ${what}: `));
    expect(line, `${what} in ${r.readings.join(' | ')}`).toBeTruthy();
    const found = [...line!.matchAll(/#([0-9a-f]{6})/g)].map((m) => [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)));
    return line!.includes('all along') ? Array.from({ length: 5 }, () => found[0]) : found;
  };

  it('tells a blade that flickers as one from one that flickers in patches, in grains, or not at all', () => {
    const pattern = (base: string) => draw(`Layers<${base},${END}>`, 'idle').pattern;
    expect(pattern('Red')).toBe('The blade holds still.');
    expect(pattern('RandomFlicker<Green,Rgb<0,60,0>>')).toMatch(/^The whole blade changes at once/);
    expect(pattern('Layers<Red,BrownNoiseFlickerL<Rgb<90,0,0>,Int<6400>>>')).toMatch(/^Patches or bands along the blade/);
    expect(pattern('RandomPerLEDFlicker<Red,Black>')).toMatch(/^Single LEDs change on their own/);
  });

  it('shows a swing building up: a tip glow grows step by step, and the hilt stays as it was', () => {
    const line = styleGuide().split('\n').find((l) => l.startsWith('AlphaL<'))!;
    const r = draw(`Layers<Red,${line},${END}>`, 'swing');
    const pale = ['still', '100 degrees a second', '300 degrees a second', '450 degrees a second', '600 degrees a second'].map((w) => row(r, w).reduce((n, c) => n + c[1], 0));
    expect(pale[0]).toBe(0);
    for (let i = 1; i < pale.length; i++) expect(pale[i], `step ${i}`).toBeGreaterThanOrEqual(pale[i - 1]);
    expect(pale[4]).toBeGreaterThan(pale[1] + 200);
    expect(row(r, '300 degrees a second')[0]).toEqual([255, 0, 0]);
    expect(r.readings.some((l) => l.startsWith('- light swing: ')) && r.readings.some((l) => l.startsWith('- hard swing: '))).toBe(true);
  });

  it('shows angle and twist apart from each other', () => {
    const angle = draw(`Layers<Red,AlphaL<Blue,BladeAngle<>>,${END}>`, 'tilt');
    expect(row(angle, 'pointing up')[2][2]).toBeGreaterThan(200);
    expect(row(angle, 'pointing down')[2][2]).toBeLessThan(60);
    expect(row(angle, 'twisted half a turn')).toEqual(row(angle, 'level'));
  });

  describe('how fast light travels', () => {
    const spot = (rpm: string) => `Layers<Rgb<0,60,0>,AlphaL<Rgb<0,190,55>,Bump<Saw<${rpm}>,Int<6000>>>,${END}>`;
    /** The travel line as numbers, above 0 toward the tip, or null when there is none. */
    const travel = (code: string, scene: SceneName = 'tilt'): { speeds: number[]; same: boolean } | null => {
      const line = draw(code, scene).readings.find((l) => l.includes('how fast light travels'));
      return line ? { speeds: [...line.matchAll(/(\d+\.\d) toward the (tip|hilt)/g)].map((m) => Number(m[1]) * (m[2] === 'tip' ? 1 : -1)), same: line.includes('does NOT change') } : null;
    };

    it('measures a ripple whose speed follows the angle, and says so when it does not', () => {
      const [down, level, up] = travel(spot('Scale<BladeAngle<>,Int<10>,Int<120>>'))!.speeds;
      expect(Math.abs(down - 0.17)).toBeLessThan(0.1); expect(Math.abs(level - 1.08)).toBeLessThan(0.15); expect(Math.abs(up - 2)).toBeLessThan(0.15);
      expect(travel(spot('Int<60>'))).toEqual({ speeds: [1, 1, 1], same: true });
      expect(travel(spot('Int<-60>'))).toEqual({ speeds: [-1, -1, -1], same: true });
    });

    it('says nothing about travel where nothing travels', () => {
      expect(travel(`Layers<Red,${END}>`)).toBeNull();
      expect(travel(`Layers<Red,BrownNoiseFlickerL<Black,Int<6400>>,${END}>`)).toBeNull();
      expect(travel(`Layers<Red,AlphaL<White,SmoothStep<Scale<SwingSpeed<500>,Int<38000>,Int<12000>>,Int<9000>>>,${END}>`, 'swing')).toBeNull();
    });

    it('the ripple runs to the tip, several bands at once, and faster pointing up when it follows the angle', () => {
      const code = built([{ part: 'ripple', follows: 'raise' }]);
      expect(checkStyle(parseStyle(code))).toEqual([]);
      expect(travel(built([{ part: 'ripple' }]))!.same).toBe(true);
      const { speeds, same } = travel(code)!;
      expect(same).toBe(false);
      expect(speeds[0]).toBeGreaterThan(0.1); expect(speeds[1]).toBeGreaterThan(speeds[0] + 0.4); expect(speeds[2]).toBeGreaterThan(speeds[1] + 0.4);
    });
  });

  it('names the colours on the blade, and tells sparks that come and go from lights that stay', () => {
    const idle = (base: string, more = '') => draw(`Layers<${base},${more}InOutTrL<TrWipe<100>,TrWipeIn<100>>>`, 'idle').pattern;
    // As the assistant once made a Christmas tree: red and blue sparks fading over green are mostly neither.
    const sparks = idle('Rgb<0,105,3>', 'SparkleL<Rgb<255,0,0>,100,1024>,SparkleL<Rgb<1,18,255>,100,1024>,');
    expect(sparks).toMatch(/Colours on the blade: green \d+%, yellow-green \d+%, cyan \d+%/);
    expect(sparks).toMatch(/There are about [3-6] spots at a time, .*They do NOT stay in one place: each is there for about \d+ ms\./);
    // Bulbs on a dark blade have nothing behind them, and one that dims to nothing and comes back is still in its place.
    expect(idle('StripesX<Int<900>,Int<0>,Red,Black,Mix<Sin<Int<30>>,Black,Blue>,Black>')).toMatch(/There are 11 separate lights, and they stay in their places\. From the hilt: red, blue, red/);
    // One colour needs no list, one patch is no light, and what travels has no place to keep.
    expect(idle('Red')).not.toContain('Colours on the blade');
    expect(idle('Gradient<Blue,Blue,Blue,White>')).toMatch(/Colours on the blade: blue \d+%, white \d+%\.$/);
    const bands = idle('StripesX<Int<900>,Int<-900>,Red,Black,Blue,Black>');
    expect(bands).toContain('Light travels toward the tip'); expect(bands).not.toMatch(/separate lights|spots at a time/);
  });

  it('says how strong a hit is and how long it lasts, and when there is nothing to see', () => {
    const clash = (ms: number) => {
      const r = draw(`Layers<Blue,TransitionEffectL<TrConcat<TrInstant,White,TrFade<${ms}>>,EFFECT_CLASH>,${END}>`, 'hits');
      expect(r.readings.find((l) => l.startsWith('- blaster shot'))).toBe('- blaster shot: no change to see');
      return Number(/gone after (\d+) ms/.exec(r.readings.find((l) => l.startsWith('- clash: '))!)![1]);
    };
    expect(clash(400)).toBeGreaterThan(clash(120) + 100);
  });

  it('times ignition and retraction, and says where they start', () => {
    const r = draw('Layers<Red,InOutTrL<TrWipe<600>,TrWipeIn<300>>>', 'power');
    const [on, off] = ['ignition', 'retraction'].map((w) => r.readings.find((l) => l.startsWith(`- ${w}: `))!);
    expect(on).toMatch(/fully lit after \d+ ms, from the hilt/); expect(off).toMatch(/dark after \d+ ms, from the tip/);
    expect(Math.abs(Number(/after (\d+)/.exec(on)![1]) - 600)).toBeLessThan(60);
    expect(Math.abs(Number(/after (\d+)/.exec(off)![1]) - 300)).toBeLessThan(60);
  });

  it('measures nothing in a scene that was cut short, and does not throw', () => {
    let t = 0;
    const r = drawBlade(evaluateStyle(parseStyle(PLAIN)).make, 'swing', 132, () => (t += 400));
    expect(r.stoppedAt).not.toBeNull();
    expect(r.readings).toEqual([]);
  });

  it('is given to the model with the picture', () => {
    const text = runAssistTool('preview_style', { code: `Layers<Red,AlphaL<White,SwingSpeed<500>>,${END}>`, scene: 'swing' }, ctx()).text;
    expect(text).toContain('The blade holds still.');
    expect(text).toContain('Colours as lit, at the hilt, 1/4, middle, 3/4, tip:');
    expect(text).toContain('- 450 degrees a second: ');
  });
});

describe('what the model is told an owner means', () => {
  /** The parts a line of the guide names: "the parts ripple and flow". */
  const partsNamed = (line: string) => { const said = /the parts? ([a-z_]+(?:(?:, | and )[a-z_]+)*)/.exec(line)![1].split(/, | and /); return STYLE_PARTS.filter((p) => said.includes(p.id)).map((p) => p.id); };
  const lineOf = (start: string) => styleGuide().split('\n').find((l) => l.startsWith(start))!;

  it('has a part for unstable that is like our own style: cracks racing to the tip, in the blade\'s own colour', () => {
    expect(partsNamed(lineOf('- Unstable, crackling'))).toEqual(['cracks']);
    const recipe = built([{ part: 'cracks' }]);
    const ours = printStyle(libraryTree(LIBRARY_LOOKS.find((l) => l.id === 'hw_unstable')!));
    for (const code of [recipe, ours]) {
      const r = draw(code, 'idle');
      expect(r.pattern).toMatch(/^Patches or bands/);
      expect(Number(/Light travels toward the tip at (\d+\.\d) blade lengths a second/.exec(r.pattern)?.[1])).toBeGreaterThan(1.5);
      expect(r.rest).toMatch(/^#[a-f][0-9a-f]0000$/); // bright, with no green in it
    }
  });

  it('has parts for lights: in their places, in their own colours, and unlike sparks', () => {
    const lights = partsNamed(lineOf('- Lights, bulbs').split('over a base')[0]);
    expect([...lights].sort()).toEqual(['gold_bulbs', 'ornaments', 'stars', 'taking_turns']);
    for (const part of lights) for (const pixels of [132, 110, 144]) {
      const { pattern } = draw(built([{ part: 'steady', colours: ['Black'] }, { part }]), 'idle', pixels);
      expect(pattern, `${part} ${pixels}`).toMatch(/There are [3-9] separate lights, and they stay in their places/);
      expect(pattern, part).not.toMatch(/Light travels/);
    }
    expect(partsNamed(lineOf('- Sparkle, glitter'))).toEqual(['sparkle']);
    expect(draw(built([{ part: 'sparkle' }]), 'idle').pattern).toMatch(/do NOT stay in one place/);
  });

  it('refuses a bare number where our own styles need Int<>, and lists the slot as a function', () => {
    const code = 'Layers<Red,BrownNoiseFlickerL<Black,6400>,InOutTrL<TrWipe<300>,TrWipeIn<500>>>';
    expect(runAssistTool('preview_style', { code, scene: 'idle' }, ctx())).toMatchObject({ ok: false, text: expect.stringContaining('BrownNoiseFlickerL needs Int<6400> for “grade”') });
    expect(runAssistTool('propose_style', { code, name: null, layer_names: [], summary: 'Rough.', new_style: false }, ctx()).ok).toBe(false);
    expect(runAssistTool('preview_style', { code: code.replace('6400', 'Int<6400>'), scene: 'idle' }, ctx()).ok).toBe(true);
    expect(runAssistTool('describe_templates', { names: ['BrownNoiseFlickerL'] }, ctx()).text).toContain('GRADE: FUNCTION');
  });
});

describe('the tools a model is given', () => {
  it('are only these six: nothing saves, builds, installs, or touches a card or a board', () => {
    expect(ASSIST_TOOLS.map((t) => t.name)).toEqual(['find_styles', 'build_style', 'find_templates', 'describe_templates', 'preview_style', 'propose_style']);
  });

  it('come with a list of what every scene is for', () => {
    const said = ASSIST_TOOLS.find((t) => t.name === 'preview_style')!.description;
    for (const [name, scene] of Object.entries(SCENES)) expect(said).toContain(`"${name}" is ${scene.about}`);
    for (const name of Object.keys(SCENES)) expect(styleGuide(), name).toContain(`"${name}"`);
  });

  it('require every property and allow no others, as strict tool schemas must, all the way down', () => {
    type Schema = { type?: unknown; properties?: Record<string, Schema>; required?: string[]; additionalProperties?: boolean; items?: Schema };
    const strict = (s: Schema, at: string): void => {
      if (s.items) strict(s.items, `${at}[]`);
      if (!s.properties) return;
      expect(s.required, at).toEqual(Object.keys(s.properties));
      expect(s.additionalProperties, at).toBe(false);
      for (const [k, v] of Object.entries(s.properties)) strict(v, `${at}.${k}`);
    };
    for (const t of ASSIST_TOOLS) strict(t.parameters as Schema, t.name);
  });

  it('come with instructions whose example style is sound', () => {
    const text = styleGuide();
    expect(text).toContain(PLAIN);
    expect(checkStyle(parseStyle(PLAIN))).toEqual([]);
    for (const name of ['InOutTrL', 'TrWipeX', 'TrWipeInX', 'IgnitionTime', 'RetractionTime', 'RgbArg', 'DeepSkyBlue']) expect(CATALOGUE[name], name).toBeTruthy();
  });
});

describe('looking templates up', () => {
  it('finds a template by what it does and by its name', () => {
    expect(findTemplates('blast wave').map((e) => e.name).slice(0, 4).join(' ')).toMatch(/BlastWave/);
    expect(findTemplates('AudioFlicker')[0].name).toBe('AudioFlicker');
    expect(findTemplates('swing speed', 'FUNCTION')[0].name).toMatch(/^SwingSpeed/);
    expect(findTemplates('wipe', 'TRANSITION').every((e) => e.kind === 'TRANSITION')).toBe(true);
  });

  it('answers a search for nothing, and for something there is not', () => {
    for (const q of ['', '  ', '!!', 'zzxqj']) expect(runAssistTool('find_templates', { query: q, kind: null }, ctx()).text).toMatch(/No template matches/);
  });

  it('describes templates with their defaults, and says when one does not exist', () => {
    const r = runAssistTool('describe_templates', { names: ['ResponsiveClashL', 'LavaLamp', 'constructor'] }, ctx());
    expect(r.text).toContain('TR2: TRANSITION, default TrFade<200>');
    expect(r.text).toContain('LavaLamp: not a ProffieOS template');
    expect(r.text).toContain('constructor: not a ProffieOS template');
  });
});

describe('trying a style', () => {
  it('returns a picture and where each thing happens', () => {
    const r = runAssistTool('preview_style', { code: PLAIN, scene: 'fight' }, ctx({ pixels: 100 }));
    expect(r.ok).toBe(true);
    expect(r.picture!.height).toBe(200);
    expect(r.text).toContain('100 LED blade');
    expect(r.text).toMatch(/- \d+: a clash/);
  });

  it('reads a StylePtr or a using line as the style in it', () => {
    for (const code of [`StylePtr<${PLAIN}>()`, `using MyStyle = ${PLAIN};`]) expect(runAssistTool('preview_style', { code, scene: 'idle' }, ctx()).ok).toBe(true);
  });

  it('takes a colour as it should look on the lit blade, and works out the LED values', () => {
    const code = (c: string) => `Layers<${c},InOutTrL<TrWipe<300>,TrWipeIn<500>>>`;
    const made = (c: string) => handOver({ code: code(c), name: null, layer_names: null, summary: 'A red blade.' }, ctx());
    expect(printStyle(parseStyle(made('#c1121f').proposal!.code))).toContain('Rgb<138,1,2>');
    expect(made('RgbArg<BASE_COLOR_ARG,#C1121F>').proposal!.code).toMatch(/RgbArg<BASE_COLOR_ARG,\s*Rgb<138,1,2>>/);
    // LED values are the owner's own, and stay.
    expect(made('Rgb<193,18,31>').proposal!.code).toContain('Rgb<193,18,31>');
    expect(made('#c1121').ok).toBe(false); expect(made('#c1121fff').ok).toBe(false);
    expect(runAssistTool('preview_style', { code: code('#c1121f'), scene: 'idle' }, ctx()).text).toMatch(/and about #[0-9a-f]{6} at the brightness of a lit one/);
  });

  it('sends a mistake back instead of a picture', () => {
    for (const [code, says] of [
      ['Layers<LavaLamp<Red>,InOutTrL<TrWipe<300>,TrWipeIn<500>>>', /“LavaLamp” is not a ProffieOS template/],
      ['Layers<AudioFlicker<Red,200>,InOutTrL<TrWipe<300>,TrWipeIn<500>>>', /AudioFlicker needs a colour/],
      ['Layers<Red', /does not read as a style/],
      ['', /no style code/],
      ['Red,'.repeat(20000), /too long/],
      [`Layers<${'Red,'.repeat(4500)}Red>`, /too many parts/],
      ['Layers<'.repeat(8000), /does not read as a style/],
    ] as const) {
      const r = runAssistTool('preview_style', { code, scene: 'fight' }, ctx());
      expect(r.ok, code.slice(0, 40)).toBe(false);
      expect(r.picture).toBeUndefined();
      expect(r.text).toMatch(says);
    }
  });

  it('warns of a blade that never lights and of parts the preview skips', () => {
    expect(runAssistTool('preview_style', { code: 'Layers<Black,InOutTrL<TrWipe<300>,TrWipeIn<500>>>', scene: 'fight' }, ctx()).text).toMatch(/never lit up/);
  });

  it('does not hold the owner\'s own unknown names against a change to their style', () => {
    const mine = 'Layers<Blue,FanShadeOfMine<Red>,InOutTrL<TrWipe<300>,TrWipeIn<500>>>';
    const changed = mine.replace('Blue', 'Green');
    const c = ctx({ current: { name: 'Mine', code: mine } });
    expect(runAssistTool('preview_style', { code: changed, scene: 'fight' }, c).text).toMatch(/already had these/);
    expect(handOver({ code: changed, name: null, layer_names: [], summary: 'Green now.', new_style: false }, c).ok).toBe(true);
    // In a style of its own there is nothing the owner had before to excuse.
    expect(runAssistTool('propose_style', { code: changed, name: null, layer_names: [], summary: 'Green now.', new_style: true }, c).ok).toBe(false);
    expect(runAssistTool('propose_style', { code: changed.replace('Green', 'Gren'), name: null, layer_names: [], summary: 'Green now.', new_style: false }, c).ok).toBe(false);
  });
});

describe('what goes in the base and what goes in a layer', () => {
  const END = 'InOutTrL<TrWipe<100>,TrWipeIn<100>>';
  const RED = 'RgbArg<BASE_COLOR_ARG,Rgb<255,0,0>>';
  /** As a model wrote it for "a glow that grows from the tip as you swing". */
  const IN_BASE = `Layers<Mix<SwingSpeed<300>,${RED},Gradient<Rgb<255,0,0>,Rgb<255,80,80>,White>>,ResponsiveClashL<White>,${END}>`;
  const say = (code: string, c = ctx()) => { const r = runAssistTool('preview_style', { code, scene: 'fight' }, c); expect(r.ok, r.text).toBe(true); expect(r.picture).toBeTruthy(); return r.text; };

  it('shows a swing layer that does what the instructions say of it', () => {
    const line = styleGuide().split('\n').find((l) => l.startsWith('AlphaL<'))!;
    const tree = parseStyle(`Layers<${RED},${line},${END}>`);
    expect(checkStyle(tree)).toEqual([]);
    expect(readLayer(tree.args[1])).toMatchObject({ form: 'composed', where: { shape: 'tip' } });
    registerStyleSim('assist_swing_tip', evaluateStyle(tree).make);
    try {
      const blade = (swing: number, base?: string) => {
        const sim = new BladeSim('assist_swing_tip', 132);
        if (base) sim.setArgs(new Map([[1, base]]));
        sim.setOn(true); sim.setSwing(swing);
        let f: ArrayLike<number> = [];
        for (let t = 0; t < 2000; t += 16) f = sim.frame(t);
        return (led: number) => [f[led * 3], f[led * 3 + 1], f[led * 3 + 2]].map((v) => Math.round(v * 100) / 100);
      };
      const still = blade(0); const slow = blade(200); const fast = blade(500);
      for (const led of [0, 66, 131]) expect(still(led), `still, LED ${led}`).toEqual([1, 0, 0]);
      expect(slow(131)[1]).toBeGreaterThan(0.3); expect(slow(66)[1]).toBe(0);
      expect(fast(131)).toEqual([1, 1, 1]); expect(fast(66)[1]).toBeGreaterThan(0.5); expect(fast(8)).toEqual([1, 0, 0]);
      const blue = blade(500, '0,0,65535');
      expect(blue(8)).toEqual([0, 0, 1]); expect(blue(131)).toEqual([1, 1, 1]);
    } finally { unregisterStyleSim('assist_swing_tip'); }
  });

  it('warns when a swing, angle or twist blend was put in the base, and still shows the picture', () => {
    expect(say(IN_BASE)).toMatch(/WARNING: the base changes colour by swing speed\. That belongs in a layer/);
    for (const [base, by] of [
      ['Mix<BladeAngle<>,Red,Blue>', 'blade angle'],
      ['Mix<SmoothStep<Scale<SwingSpeed<400>,Int<16384>,Int<27000>>,Int<5000>>,Red,Blue>', 'swing speed'],
      ['Layers<AudioFlicker<Red,Blue>,AlphaL<White,TwistAngle<>>>', 'twist'],
      ['Mix<SwingSpeed<300>,Red,Mix<BladeAngle<>,Blue,Green>>', 'swing speed and blade angle'],
    ]) expect(say(`Layers<${base},${END}>`), base).toContain(`the base changes colour by ${by}.`);
    expect(say('Mix<SwingSpeed<300>,Red,White>')).toContain('by swing speed.');
  });

  it('warns when a light for a dark blade sits under the ignition, which hides it', () => {
    const glow = 'TransitionEffectL<TrConcat<TrInstant,AlphaL<White,Int<20000>>,TrFadeX<WavLen<EFFECT_PREON>>>,EFFECT_PREON>';
    expect(say(`Layers<Red,${glow},${END}>`)).toMatch(/WARNING: layer 1 plays before ignition, but InOutTrL comes after it/);
    expect(say(`Layers<Red,${END},${glow}>`)).not.toContain('InOutTrL comes after it');
    const seen = runAssistTool('preview_style', { code: `Layers<Red,${END},${glow}>`, scene: 'preon' }, ctx()).text;
    expect(seen).toMatch(/before ignition: strongest #/); expect(seen).toMatch(/after retraction: no change to see/);
  });

  it('warns when the blade is out long before the light for after retraction can start', () => {
    const cool = 'TransitionEffectL<TrConcat<TrInstant,AlphaL<Orange,Int<20000>>,TrFadeX<WavLen<EFFECT_POSTOFF>>>,EFFECT_POSTOFF>';
    expect(say(`Layers<Red,${END},${cool}>`)).toMatch(/WARNING: the blade is out after 100 ms, but the light for after retraction waits .* in layer 1 the time RetractionTime<0>/);
    expect(say(`Layers<Red,InOutTrL<TrWipe<100>,TrWipeInX<RetractionTime<0>>>,${cool}>`)).not.toContain('the blade is out after');
    // And told when a light goes by a time of its own, with what to write instead.
    expect(say(`Layers<Red,${END},TransitionEffectL<TrConcat<TrInstant,White,TrFade<300>>,EFFECT_PREON>>`)).toMatch(/WARNING: layer 2 lasts 300 ms on preon, however long .* TrFadeX<WavLen<EFFECT_PREON>>/);
    expect(say(`Layers<Red,${END},${cool}>`)).not.toContain('Time it by that sound');
  });

  it('has nothing to say about a layer, or about a pattern whose own parts move with the saber', () => {
    for (const code of [
      PLAIN,
      `Layers<Red,AlphaL<White,SwingSpeed<300>>,${END}>`,
      `Layers<StripesX<Int<9000>,Scale<SwingSpeed<450>,Int<-500>,Int<-5000>>,Red,Blue>,${END}>`,
      `Layers<AudioFlicker<Red,Mix<SwingSpeed<300>,Blue,White>>,${END}>`,
      `Layers<Mix<Int<8000>,Red,Blue>,${END}>`,
    ]) expect(say(code), code).not.toContain('the base changes colour');
  });

  it('leaves a base alone that the owner made that way, but not motion added to it', () => {
    const c = ctx({ current: { name: 'Mine', code: IN_BASE } });
    expect(say(IN_BASE.replace('White>>', 'Yellow>>'), c)).not.toContain('the base changes colour');
    expect(say(`Layers<Mix<SwingSpeed<300>,Red,Mix<TwistAngle<>,Blue,Green>>,${END}>`, c)).toContain('the base changes colour by twist.');
  });

  it('is advice: the style can still be handed over', () => {
    expect(handOver({ code: IN_BASE, name: null, layer_names: [], summary: 'A pale swing.', new_style: false }, ctx()).ok).toBe(true);
  });
});

describe('one live setting for two colours', () => {
  const END = 'InOutTrL<TrWipe<100>,TrWipeIn<100>>';
  const LOCKUP = 'ResponsiveLockupL<RgbArg<LOCKUP_COLOR_ARG,Rgb<255,0,0>>>';
  /** The blue lights of a Christmas tree, on the setting the red lockup has. */
  const SHARED = `Layers<Green,AlphaL<RgbArg<11,Rgb<1,18,255>>,Bump<Int<9000>,Int<3000>>>,${LOCKUP},${END}>`;
  const say = (code: string, c = ctx()) => { const r = runAssistTool('preview_style', { code, scene: 'idle' }, c); expect(r.ok, r.text).toBe(true); return r.text; };
  const hand = (code: string, c = ctx({ current: { name: 'Mine', code: 'Red' } }), fresh = false) => handOver({ code, name: null, layer_names: [], summary: 'A tree.', new_style: fresh }, c);

  it('is warned about in the preview, and not handed over', () => {
    expect(say(SHARED)).toContain('WARNING: The live setting 11 is given 2 different colours: Rgb<1,18,255> and Rgb<255,0,0>. A live setting is one colour');
    expect(hand(SHARED)).toMatchObject({ ok: false, text: expect.stringMatching(/^Not handed over\. The live setting 11 is given 2 different colours/) });
  });

  it('is fine for one colour in many places, however it is written, and for a colour with no setting', () => {
    for (const code of [
      PLAIN,
      `Layers<RgbArg<BASE_COLOR_ARG,White>,AlphaL<RgbArg<1,Rgb<255,255,255>>,Bump<Int<9000>>>,${LOCKUP},${END}>`,
      SHARED.replace('RgbArg<11,Rgb<1,18,255>>', 'Rgb<1,18,255>'),
      ...LIBRARY_LOOKS.filter((l) => !l.roles.includes('motor')).map((l) => printStyle(libraryTree(l))),
    ]) { expect(say(code), code).not.toContain('different colours'); expect(hand(code).ok, code).toBe(true); }
  });

  it('does not stop a change to a style that was already so, but says it is', () => {
    const c = ctx({ current: { name: 'Christmas Tree', code: SHARED } });
    const changed = SHARED.replace('Int<9000>', 'Int<20000>');
    expect(say(changed, c)).toContain('is given 2 different colours');
    expect(hand(changed, c).ok).toBe(true);
    expect(hand(changed, c, true).ok).toBe(false); // a style of its own starts clean
  });
});

describe('handing a style over', () => {
  const code = 'Layers<Red,ResponsiveClashL<White>,InOutTrL<TrWipe<300>,TrWipeIn<500>>>';
  const hand = (over: object = {}, c = ctx()) => handOver({ code, name: null, layer_names: ['Red base', null, '  '], summary: 'A red blade.', new_style: false, ...over }, c);

  it('gives the page the style, its layer names and what changed', () => {
    const p = hand().proposal!;
    expect(p).toMatchObject({ name: 'My style', summary: 'A red blade.', labels: ['Red base', null, null], fresh: false });
    expect(parseStyle(p.code)).toEqual(parseStyle(code));
    expect(hand({ name: ' Vader  at\nnight ' }).proposal!.name).toBe('Vader at night');
  });

  it('makes a style of its own when asked for one, or when none is open', () => {
    const open = ctx({ current: { name: 'Vader', code: PLAIN } });
    expect(hand({}, open).proposal).toMatchObject({ name: 'Vader', fresh: false });
    expect(hand({ new_style: true }, open).proposal).toMatchObject({ name: 'My style', fresh: true });
    expect(hand({ new_style: true, name: 'Ember' }, open).proposal).toMatchObject({ name: 'Ember', fresh: true });
    expect(hand({}, ctx({ current: { name: '', code: '' } })).proposal).toMatchObject({ name: 'My style', fresh: true });
  });

  it('has a name for each layer, however many the model sent', () => {
    expect(hand({ layer_names: ['a', 'b', 'c', 'd', 'e'] }).proposal!.labels).toEqual(['a', 'b', 'c']);
    expect(hand({ layer_names: 'none' }).proposal!.labels).toEqual([null, null, null]);
    expect(hand({ code: 'Red', layer_names: ['x'] }).proposal!.labels).toEqual([]);
  });

  it('refuses a style with mistakes, or with no word on what changed', () => {
    expect(hand({ code: code.replace('Red', 'Rde') })).toMatchObject({ ok: false });
    expect(hand({ summary: ' ' }).text).toMatch(/Say in the summary/);
    expect(hand({ code: code.replace('Red', 'Rde') }).proposal).toBeUndefined();
  });

  it('holds back a change to the open style that was written out and never tried, and says which layers it touches', () => {
    const c = ctx({ current: { name: 'Vader', code, labels: ['Sith red', 'Hit', null] } });
    const give = (over: object, on = c) => runAssistTool('propose_style', { code: null, name: null, layer_names: [], summary: 'The clash is blue.', new_style: false, ...over }, on);
    const blue = code.replace('White', 'Blue');
    const held = give({ code: blue });
    expect(held).toMatchObject({ ok: false, text: expect.stringMatching(/^Not handed over yet, .* Changed: 1 Hit \(#[0-9a-f]{6}, clash\)\. The other 2 layers are exactly as before\. .*code null/) });
    expect(held.proposal).toBeUndefined();
    // Asked for again, or previewed first, the style goes, and its layers keep the names they had.
    for (const on of [{ ...c, built: held.built }, { ...c, built: runAssistTool('preview_style', { code: blue, scene: 'hits' }, c).built }]) {
      expect(give({}, on)).toMatchObject({ ok: true, proposal: { labels: ['Sith red', 'Hit', null], name: 'Vader' }, text: expect.stringContaining('Changed: 1 Hit') });
      expect(give({ code: blue }, on).ok).toBe(true);
    }
    // A style of its own is not a change to anything.
    expect(give({ code: blue, new_style: true })).toMatchObject({ ok: true, proposal: { fresh: true } });
  });

  it('does not hand back the style that is open as if something had changed, but does rename it or its layers', () => {
    const c = ctx({ current: { name: 'Vader', code, labels: ['Sith red', null, null] } });
    const give = (over: object) => runAssistTool('propose_style', { code, name: null, layer_names: [], summary: 'Faster.', new_style: false, ...over }, c);
    expect(give({})).toMatchObject({ ok: false, text: expect.stringMatching(/exactly the style in the editor: nothing in it was changed/) });
    expect(give({ name: 'Maul' }).proposal).toMatchObject({ name: 'Maul', labels: ['Sith red', null, null] });
    expect(give({ layer_names: [null, 'White hit'] }).proposal).toMatchObject({ name: 'Vader', labels: ['Sith red', 'White hit', null] });
  });

  it('answers an unknown tool and broken arguments without throwing', () => {
    expect(runAssistTool('install_firmware', {}, ctx())).toMatchObject({ ok: false, text: expect.stringMatching(/no tool called install_firmware/) });
    for (const t of ASSIST_TOOLS) for (const bad of [null, 5, [], { code: 7, names: 3, query: {} }]) expect(() => runAssistTool(t.name, bad, ctx())).not.toThrow();
  });
});

describe('building from parts', () => {
  const FIRE = { part: 'fire', colours: ['#d8000c', null], pace: null, size: null, strength: null, at: null, follows: null, instead_of: null, name: null };
  const part = (id: string, over: object = {}) => ({ ...FIRE, part: id, colours: null, ...over });
  const call = (over: object = {}, c = ctx()) => runAssistTool('build_style', { start: null, parts: [FIRE, part('sparkle'), part('clash_sparks')], change: [], replace: false, bare: false, scene: 'idle', show_code: false, ...over }, c);

  it('is told of every part there is, by when it shows, with its colours and dials', () => {
    const guide = styleGuide();
    for (const p of STYLE_PARTS) {
      const line = guide.split('\n').find((l) => l.startsWith(`- ${p.id} [`) || l.startsWith(`- ${p.id}:`));
      expect(line, p.id).toContain(`${p.description} Also: ${p.words}.`);
      for (const c of p.colours) expect(line, p.id).toContain(c.what);
      for (const d of p.dials) expect(line, p.id).toMatch(new RegExp(`\\b${d}\\b[^\\]]*\\]`));
    }
    for (const g of Object.values(PART_GROUPS)) expect(guide).toContain(`${g.name} (${g.about}):`);
    // Paid for with every step once a style is worked on, cached or not: a token is about four characters.
    expect(guide.length / 4).toBeLessThan(9000);
  });

  it('writes the code, tries it, and keeps the style for the next tool instead of sending the code around', () => {
    const r = call();
    expect(r.ok, r.text).toBe(true);
    expect(r.text).toMatch(/^Built, and kept\. 9 layers, from the bottom: 0 Fire \(#[0-9a-f]{6}\); 1 Sparkle \(#ffffff\); 2 Clash sparks \(#[0-9a-f]{6}, clash\); 3 Blaster ring \(#ffffff, blaster shot\)/);
    expect(r.text).toContain('Added the usual blaster ring');
    expect(r.text).toContain('Colours on the blade: ');
    expect(r.text).not.toMatch(/Layers<|WARNING/);
    expect(r.picture).toBeTruthy();
    expect(r.built).toMatchObject({ from: null, labels: expect.arrayContaining(['Fire', 'Clash sparks', 'Wipe']) });
    // A colour is taken as it should look lit, as everywhere else.
    expect(r.built!.code).toMatch(/BASE_COLOR_ARG,\s*Rgb<\d+,0,0>/);
    expect(call({ show_code: true }).text).toMatch(/The code: Layers<StyleFire</);
  });

  it('hands a built style over by itself, with the names of its layers', () => {
    const { built: kept } = call({ parts: [FIRE, part('sparkle', { name: 'Flying embers' })] });
    const c = ctx({ built: kept });
    const p = runAssistTool('propose_style', { code: null, name: 'Bonfire', layer_names: [], summary: 'A bonfire.', new_style: true }, c).proposal!;
    expect(p).toMatchObject({ name: 'Bonfire', fresh: true, code: kept!.code });
    expect(p.labels.slice(0, 2)).toEqual(['Fire', 'Flying embers']);
    expect(runAssistTool('propose_style', { code: null, name: null, layer_names: ['Bonfire'], summary: 'A bonfire.', new_style: true }, c).proposal!.labels.slice(0, 2)).toEqual(['Bonfire', 'Flying embers']);
    expect(runAssistTool('preview_style', { code: null, scene: 'hits' }, c).text).toMatch(/^Scene "hits"/);
    for (const tool of ['preview_style', 'propose_style']) expect(runAssistTool(tool, { code: null, name: null, layer_names: [], summary: 'x', new_style: false, scene: 'idle' }, ctx())).toMatchObject({ ok: false, text: expect.stringContaining('No style has been built') });
  });

  describe('on "have the speed of the running dark streak change with the angle"', () => {
    // As an owner had it: a base of bands, a dark streak over them, and no layer with a name.
    const made = stackParts([{ part: 'flow', colours: ['Rgb<66,5,196>', null] }, { part: 'surge', colours: ['Rgb<0,0,0>'], pace: 160 }, { part: 'stars' }]);
    if ('error' in made) throw new Error(made.error);
    const pulsar = printStyle(made.tree); const open = ctx({ current: { name: 'Pulsar', code: pulsar } });
    const layers = (code: string) => parseStyle(code).args.map((l) => printStyle(l).replace(/\s+/g, ''));
    const streak = made.labels.indexOf('Power surge');
    const other = { start: 'current', parts: [], scene: 'tilt' };

    it('is told which layer that is, though none has a name', () => {
      expect(describeCurrent(open.current, null)).toContain(`; ${streak} AlphaL (black, runs along the blade); `);
      expect(describeCurrent(open.current, null)).toMatch(/from the bottom: 0 StripesX \(#[0-9a-f]{6}, bands that run along the blade\); /);
    });

    it('changes that speed and nothing else, and measures the streak by itself', () => {
      const r = call({ ...other, change: [{ layer: streak, pace: null, follows: 'raise' }] }, open);
      expect(r.ok, r.text).toBe(true);
      const [was, now] = [layers(pulsar), layers(r.built!.code)];
      expect(now[streak]).toBe(was[streak].replace('Saw<Int<64>', 'Saw<Scale<BladeAngle<>,Int<16>,Int<112>>'));
      expect(now.filter((_, i) => i !== streak)).toEqual(was.filter((_, i) => i !== streak));
      expect(r.text).toContain(`Changed: ${streak} AlphaL (black, runs along the blade at a speed that follows the blade's angle). The other ${was.length - 1} layers are exactly as before.`);
      const [down, level, up] = [.../by itself: how fast .*/.exec(r.text)![0].matchAll(/(\d+\.\d) toward the tip/g)].map((m) => Number(m[1]));
      expect(level).toBeGreaterThan(down * 2); expect(up).toBeGreaterThan(level * 1.4);
      // The bands under it cover more of the blade and keep one speed, which would have been read as the answer.
      expect(r.text).not.toContain('does NOT change');
      const p = runAssistTool('propose_style', { code: null, name: null, layer_names: [], summary: 'The streak follows the angle.', new_style: false }, { ...open, built: r.built });
      expect(p).toMatchObject({ ok: true, text: expect.stringContaining(`Changed: ${streak} AlphaL`) });
    });

    it('is told when another layer was changed instead, and by how much the one in question did not', () => {
      const bands = pulsar.replace('Int<-1800>', 'Scale<BladeAngle<>, Int<-400>, Int<-3200>>'); expect(bands).not.toBe(pulsar);
      for (const tool of ['preview_style', 'propose_style']) {
        const r = runAssistTool(tool, { code: bands, scene: 'tilt', name: null, layer_names: [], summary: 'The dark streak follows the angle.', new_style: false }, open);
        expect(r.text, tool).toMatch(/Changed: 0 StripesX \(#[0-9a-f]{6}, bands that run along the blade at a speed that follows the blade's angle\)\. The other \d+ layers are exactly as before\./);
        expect(r.proposal).toBeUndefined();
      }
    });

    it('puts another part in its place, and says what cannot be done', () => {
      const r = call({ ...other, parts: [part('scanner', { colours: ['#000000'], follows: 'swing', instead_of: streak, name: 'Sweep' })] }, open);
      expect(r.ok, r.text).toBe(true);
      expect(layers(r.built!.code)).toHaveLength(layers(pulsar).length);
      expect(layers(r.built!.code)[streak]).toMatch(/^AlphaL<RgbArg<ALT_COLOR\d?_ARG,Rgb<0,0,0>>,Bump<Sin<Scale<SwingSpeed<450>,Int<32>,Int<160>>>/);
      expect(r.built!.labels[streak]).toBe('Sweep'); expect(r.text).toContain(`Scanner took the place of layer ${streak}`);
      const clash = made.labels.indexOf('Clash spot'); const last = made.labels.length - 1;
      for (const [over, why] of [
        [{ change: [{ layer: 40, pace: 200, follows: null }] }, /no layer 40\. The layers are: 0 StripesX/],
        [{ change: [{ layer: streak, pace: null, follows: null }] }, /Say what to change in layer/],
        [{ change: [{ layer: clash, pace: 200, follows: null }] }, /Nothing in layer \d+ ResponsiveClashL .* moves at a speed/],
        [{ change: 'faster', parts: [part('scanner', { instead_of: 40 })] }, /There is no layer 40: the style has \d+, numbered from 0\. The layers are: /],
        [{ parts: [part('scanner', { instead_of: 0 })] }, /Layer 0 is the base/], [{ parts: [part('fire', { instead_of: streak })] }, /Fire is a base/],
        [{ parts: [part('scanner', { instead_of: last })] }, /switches the blade on and off/],
        [{ parts: [part('scanner', { instead_of: streak }), part('chase', { instead_of: streak })] }, /Two parts cannot both/],
        [{ start: null, change: [{ layer: 0, pace: 200, follows: null }] }, /without a style to start from/],
      ] as const) { const bad = call({ ...other, ...over }, open); expect(bad.ok, String(why)).toBe(false); expect(bad.text).toMatch(why); expect(bad.built).toBeUndefined(); }
    });
  });

  it('adds to the style in the editor, and does not hand that over once the owner has changed it', () => {
    const open = ctx({ current: { name: 'Mine', code: PLAIN, labels: ['My red'] } });
    const r = call({ start: 'current', parts: [part('swing_tip'), part('clash_rings')], replace: true, scene: 'swing' }, open);
    expect(r.ok, r.text).toBe(true);
    expect(r.built!.labels.slice(0, 2)).toEqual(['My red', 'Swing tip']);
    expect(r.text).toMatch(/Took out /);
    const give = (c: AssistContext) => runAssistTool('propose_style', { code: null, name: null, layer_names: [], summary: 'A glow in the swing.', new_style: false }, c);
    expect(give({ ...open, built: r.built }).proposal).toMatchObject({ name: 'Mine', fresh: false });
    expect(give({ ...open, built: r.built, current: { name: 'Mine', code: 'Red' } })).toMatchObject({ ok: false, text: expect.stringContaining('has changed since') });
    expect(call({ start: 'current' }, ctx({ current: { name: '', code: '' } })).text).toMatch(/No style is open/);
  });

  it('starts from one of our own styles by its name, and gives code to change by hand', () => {
    const r = call({ start: 'trimmed tree', parts: [part('clash_flash')], replace: true });
    expect(r.ok, r.text).toBe(true); expect(r.built!.labels[0]).toBe('Trimmed tree'); expect(r.built!.from).toBeNull();
    expect(call({ start: 'Stardust', parts: [], show_code: true }).text).toMatch(/The code: Layers<.*SparkleL/);
    expect(call({ start: 'Nope' }).text).toMatch(/None of Hiltwright's own styles is called "Nope"\. They are: .*Trimmed tree/);
  });

  it('says how much memory the parts take, and how much the board has', () => {
    const heavy = [FIRE, part('swing_fire')];
    expect(call({ parts: heavy }, ctx({ board: 'V2' })).text).toMatch(/The parts take about [\d.]+ KB of the saber's memory\. A Proffieboard V2 has room for about 70 KB of styles in all\./);
    expect(call({ parts: heavy }).text).not.toContain('Proffieboard');
  });

  it('says what is wrong with the picks, and keeps nothing', () => {
    for (const [over, why] of [[{ parts: [] }, /No parts/], [{ parts: [part('laser')] }, /no part called "laser"/], [{ parts: [FIRE, part('aurora')] }, /one base/], [{ parts: 'fire' }, /No parts/], [{ parts: [null, 4] }, /no part called ""/], [{ parts: [part('tip', { colours: ['blueish'] })] }, /not a plain colour/]] as const) {
      const r = call(over); expect(r.ok).toBe(false); expect(r.text).toMatch(why); expect(r.built).toBeUndefined();
    }
  });
});

describe('what the assistant is shown of the owner\'s work', () => {
  it('is the style, its layer names, and the blade: never the saber\'s name or serial', () => {
    const text = describeCurrent({ name: 'Ember', code: 'Red', labels: ['Base', null] }, { pixels: 132, os: 'v8.10', prop: 'Fett263' });
    expect(text).toBe('The style in the editor is called "Ember":\nRed\nIts layers, from the bottom: 0 Base (#ff0000).\nThe owner\'s saber: a 132 LED blade, ProffieOS v8.10, Fett263 buttons.');
    expect(describeCurrent({ name: 'Ember', code: 'Red' }, { pixels: 132, board: 'V2' })).toContain('a 132 LED blade on a Proffieboard V2.');
    expect(describeCurrent({ name: 'Ember', code: 'Red' }, null)).not.toContain('saber');
  });
});
