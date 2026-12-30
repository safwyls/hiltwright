// Our own styles as the assistant searches them (styleLibrary.ts): each one unwrapped into plain ProffieOS layers that
// draw the same blade, and found by the words an owner would use.

import { describe, expect, it } from 'vitest';
import { LIBRARY_LOOKS } from '../src/lookLibrary';
import { bestMatches } from '../src/lookup';
import { colourNamed, findLibraryStyles, knownSaber, libraryNames, libraryStyle, libraryTree, styleParts, stylesMeant } from '../src/styleLibrary';
import { runAssistTool, type AssistContext } from '../src/styleAssist';
import { checkStyle } from '../src/styleCheck';
import { evaluateStyle, parseStyle, printStyle, type Node } from '../src/styleTree';

const ctx: AssistContext = { pixels: 132, current: { name: 'Mine', code: 'Blue' } };
const names = (q: string) => findLibraryStyles(q).map((s) => s.look.name);
const uses = (n: Node, name: RegExp): boolean => name.test(n.name) || n.args.some((a) => uses(a, name));

describe('our styles unwrapped', () => {
  it('are all plain ProffieOS that passes the check and that the preview can draw whole', () => {
    for (const look of LIBRARY_LOOKS) {
      const tree = libraryTree(look);
      expect(uses(tree, /^Hw|^BASE$|^OUT_TR$|^IN_TR$/), look.id).toBe(false);
      expect(checkStyle(tree), look.id).toEqual([]);
      expect(evaluateStyle(tree).report.unsupported, look.id).toEqual([]);
    }
  });

  it('have their own layers told apart from the shared effects', () => {
    for (const look of LIBRARY_LOOKS) {
      const { own } = libraryStyle(look);
      expect(own.length, look.id).toBeGreaterThan(0);
      if (look.usesFx) for (const n of own) expect(uses(n, /^InOutTrL$|^LockupTrL$|^ResponsiveClashL$/), `${look.id}: ${printStyle(n)}`).toBe(false);
    }
  });

  it('say so when the ignition is their own', () => {
    const by = (id: string) => libraryStyle(LIBRARY_LOOKS.find((l) => l.id === id)!);
    expect(by('hw_sparktip').ignition?.name).toBe('InOutTrL');
    expect(by('hw_comet').ignition).toBeNull();
  });
});

describe('finding one in an owner\'s words', () => {
  it('puts the style they mean first', () => {
    for (const [query, name] of [
      ['unstable green', 'Unstable'], ['kylo ren', 'Unstable'], ['something crackling and cracked', 'Unstable'],
      ['tip glows when I swing', 'Tip comet'], ['a gradual white tip that gets brighter as you swing', 'Tip comet'], ['brighter when swinging', 'Swing flare'],
      ['the blade breathes slowly', 'Pulsing'], ['darksaber', 'Dark blade'], ['flames', 'Fire'], ['Rainbow', 'Rainbow'],
      ['ripples outward, with the speed of the ripple proportionate to the blade angle', 'Downhill'], ['waves flowing', 'Energy flow'],
      ['a christmas tree with lights that twinkle', 'Trimmed tree'], ['fairy lights', 'Trimmed tree'], ['string of old light bulbs', 'Trimmed tree'], ['green blade with red and gold ornaments', 'Trimmed tree'], ['northern lights', 'Aurora'], ['dark red', 'Steady'], ['a deep blue', 'Steady'], ['the dark blade', 'Dark blade'], ['glitter', 'Stardust'],
    ]) expect(names(query)[0], query).toBe(name);
  });

  it('knows a well-known saber by whose it is, whatever else is said around it', () => {
    for (const [query, who, style, colour] of [
      ['a style that matches obi wan', 'Obi-Wan Kenobi', 'Film flicker', /^#2/], ['Obi-Wan\'s saber', 'Obi-Wan Kenobi', 'Film flicker', /^#2/], ['Luke Skywalker', 'Luke Skywalker', 'Film flicker', /^#22ff/],
      ['Darth Vader', 'Darth Vader', 'Film flicker', /^#ff0000$/], ['mace windu', 'Mace Windu', 'Film flicker', /ff$/], ['Kylo Ren', 'Kylo Ren', 'Unstable', /^#ff0000$/], ['the dark saber', 'the Darksaber', 'Dark blade', /^#ffffff$/],
    ] as const) {
      expect(knownSaber(query), query).toMatchObject({ who, colour: expect.stringMatching(colour) });
      expect(names(query)[0], query).toBe(style);
    }
    // What else is said of it goes first, and a word that only looks like a name is no saber.
    expect(names('vader, but on fire')[0]).toBe('Fire');
    for (const q of ['a grey blade', 'lukewarm glow', 'they were here', 'rainbow']) expect(knownSaber(q), q).toBeNull();
    for (const q of ['obi wan', 'kylo', 'darksaber']) expect(LIBRARY_LOOKS.some((l) => l.id === knownSaber(q)!.style), q).toBe(true);
  });

  it('gives a saber the film look and a colour the plain blade, whatever one word of a description says', () => {
    // "Soft" is in Lava lamp's description, which is orange whatever its base colour is; "red" and "green" are in Battery gauge's.
    for (const q of ["ahsoka's redeemed blades", 'Ahsoka Tano, soft white', 'Ahsoka soft white blades', "luke's green saber", "darth vader's red blade", 'yoda green blade', "Ahsoka's old green blades", "Vader's original saber"]) expect(names(q), q).toEqual(['Film flicker']);
    for (const q of ['soft white', 'pure white blade', 'a solid white one', 'bright white lightsabers', 'a red blade']) expect(names(q), q).toEqual(['Steady']);
    // The sabers that are known for more than their colour keep a style of their own.
    for (const q of ['Kylo Ren', "kylo ren's red blade", 'Kylo, soft and deep', "Kylo's old saber"]) expect(names(q), q).toEqual(['Unstable']);
    for (const q of ['the darksaber', 'a white dark saber', "Din Djarin's blade"]) expect(names(q), q).toEqual(['Dark blade']);
    // Whoever does not want the flicker says so.
    for (const q of ['Ahsoka, clean and solid', "Vader's, but steady", 'a plain blade like Luke has']) expect(names(q), q).toEqual(['Steady']);
    // Any more than that is a wish for something else.
    for (const [q, name] of [['Ahsoka with a white tip that grows', 'Tip comet'], ['white flames', 'Fire'], ['blue northern lights', 'Aurora'], ['a white lava lamp', 'Lava lamp'], ['an angry one like Kylo', 'Unstable']]) expect(names(q)[0], q).toBe(name);
    // Without a colour or a saber, what a description says is all there is to go by.
    expect(names('soft')).toContain('Lava lamp');
  });

  it('takes the colour from the words before the one the saber is known for', () => {
    expect(knownSaber("Ahsoka's redeemed blades")!.colour).toBe('#ffffff');
    expect(knownSaber("Ahsoka's old green blades")!.colour).toBe(colourNamed('green'));
    expect(knownSaber("Luke's green saber")!.rest).toBe('saber');
    expect(colourNamed('Red as Vader, not blue')).toBe('#ff0000');
    for (const q of ['', 'tired', 'greenish', 'constructor']) expect(colourNamed(q), q).toBeNull();
  });

  it('finds the owner\'s own style that is named after a saber, and not one that only shares its colour', () => {
    const mine = (name: string) => ({ id: `look_${name}`, name, description: 'Mine.', by: 'you' });
    const have = [...LIBRARY_LOOKS, mine('Unstable Green'), mine('My Obi-Wan')];
    const first = (q: string) => stylesMeant(q, have)[0].name;
    expect(first("yoda's green blade")).toBe('Film flicker'); expect(first('the unstable green one')).toBe('Unstable Green');
    expect(first('kenobi')).toBe('My Obi-Wan'); expect(first('obi wan, please')).toBe('My Obi-Wan');
    expect(first('show me a white blade if you can')).toBe('Steady');
  });

  it('gives a few at most, and none for words that say nothing', () => {
    expect(names('swing tip fire pulse unstable rainbow hum').length).toBeLessThanOrEqual(4);
    for (const q of ['', 'a blade', 'make the saber look more like that', 'zzxqj', '!!']) expect(names(q), q).toEqual([]);
  });

  it('leaves the motor out: it is not a blade', () => {
    for (const look of LIBRARY_LOOKS.filter((l) => l.roles.includes('motor'))) { expect(libraryNames()).not.toContain(look.name); expect(names(look.name)).not.toContain(look.name); }
  });
});

describe('matching an owner\'s words to anything with a name', () => {
  const fonts = [{ n: 'Kylo_Ren', by: 'Forge', about: 'crackling hum' }, { n: 'Crackle', by: 'Anvil', about: 'quiet' }, { n: 'Rain', by: 'Forge', about: '' }];
  const best = (q: string, most?: number) => bestMatches(q, fonts, (f) => [f.n, f.by, f.about], most).map((f) => f.n);

  it('puts a name before what is said about it, and drops chance matches', () => {
    expect(best('crackle')).toEqual(['Crackle']);
    expect(best('the forge font', 9)).toEqual(['Kylo_Ren', 'Rain']);
    expect(best('kylo ren by forge')).toEqual(['Kylo_Ren']);
    expect(best('show me my font')).toEqual([]);
  });

  it('knows the other words for our styles, and finds the owner\'s own by name', () => {
    const mine = { id: 'look_1', name: 'Ember storm', description: 'Mine.', by: 'you' };
    const all = [...LIBRARY_LOOKS, mine];
    expect(bestMatches('kylo ren', all, styleParts)[0].name).toBe('Unstable');
    expect(bestMatches('ember storm', all, styleParts)[0].name).toBe('Ember storm');
    // A saved style may have any id: one of an object's own words is not another word for it.
    expect(styleParts({ ...mine, id: 'constructor' })[1].trim()).toBe('you');
  });
});

describe('the answer a model gets', () => {
  it('is every style we have and what it looks like, the likely ones first, so a model can do the matching itself', () => {
    for (const query of ['tip glows when I swing', 'zzxqj']) {
      const text = runAssistTool('find_styles', { query }, ctx).text; const lines = text.split('\n').filter((l) => l.startsWith('- '));
      expect(lines.map((l) => /^- ([^:]+):/.exec(l)![1]).sort()).toEqual(libraryNames().sort());
      for (const l of LIBRARY_LOOKS.filter((x) => !x.roles.includes('motor'))) expect(text).toContain(`- ${l.name}: ${l.description}`);
      // A token is about four characters: the whole list costs less than one style's code and picture used to.
      expect(text.length / 4).toBeLessThan(1700);
    }
    const best = runAssistTool('find_styles', { query: 'tip glows when I swing' }, ctx).text.split('The rest:')[0];
    expect(best).toMatch(/The words fit these best:\n- Tip comet: /);
  });

  it('says which colour a well-known saber has, which the style alone does not', () => {
    const text = runAssistTool('find_styles', { query: "Ahsoka's redeemed blades" }, ctx).text;
    expect(text).toMatch(/fit these best:\n- Film flicker: [\s\S]*The colour of Ahsoka Tano's blade: #ffffff\. Give it along with the style, which has a colour of its own\.$/);
  });

  it('claims no likely ones when no words match', () => {
    const r = runAssistTool('find_styles', { query: 'zzxqj' }, ctx);
    expect(r.ok).toBe(true); expect(r.text).not.toContain('fit these best');
  });
});
