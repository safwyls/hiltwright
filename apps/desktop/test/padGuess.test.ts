// The soldered pads (padGuess.ts): where they disagree with the wiring, the wiring guessed from them and the questions
// the guess leaves open, and what the drawing says is on each pad.
import { describe, expect, it } from 'vitest';
import { boardPads, buttonPinProblems, buttonPins, validateModel, wiringProblems, type BoardModel, type ButtonModel, type ModelBlade, type SaberConfigModel } from '@hiltwright/core';
import { gapWords, guessWiring, padGaps, solderedOn } from '../src/renderer/src/padGuess';
import { bladeSummary, kindOf, padUses } from '../src/renderer/src/hardwareModel';

const main: ModelBlade = { id: 'b1', role: 'main', type: 'pixel', pixels: 120, order: 'GRBW', extra: [], leds: [], parallel: 1, wiring: { kind: 'own', dataPin: 'bladePin', powerPins: ['bladePowerPin2', 'bladePowerPin3'] } };
const crystal: ModelBlade = { ...main, id: 'b2', role: 'crystal', pixels: 3, order: 'GRB', wiring: { kind: 'own', dataPin: 'blade2Pin', powerPins: ['bladePowerPin1'] } };
const accent: ModelBlade = { id: 'b3', role: 'accent', type: 'simple', pixels: 1, order: '', extra: [], leds: ['CreeXPE2WhiteTemplate<550>', 'NoLED', 'NoLED', 'NoLED'], parallel: 1, wiring: { kind: 'power', pins: ['blade5Pin'] } };
const model = (over: Partial<ButtonModel> = {}): ButtonModel => ({ board: 'V3', buttons: 2, blades: [main], prop: 'fett263', ...over });
/** Pads by the names on the board: every pad of that name. */
const pads = (board: BoardModel, ...labels: string[]) => new Set(labels.flatMap((l) => {
  const p = boardPads(board).filter((x) => x.label === l);
  if (!p.length) throw new Error(`no pad ${l}`);
  return p.map((x) => x.id);
}));
const answered = (m: ButtonModel, answers: Record<string, string>, ...labels: string[]) => {
  const g = guessWiring(pads(m.board, ...labels), m, answers);
  return { ...g, words: g.blades?.map((b) => `${b.role}: ${bladeSummary(g.blades!, b, m.board)}`) ?? null, text: g.notes.join(' '), asked: Object.fromEntries(g.questions.map((q) => [q.id, q.value])) };
};
const says = (m: ButtonModel, ...labels: string[]) => answered(m, {}, ...labels);
const gaps = (m: ButtonModel, ...labels: string[]) => gapWords(padGaps(m, pads(m.board, ...labels))!);
/** The pads of the wiring `model()` has. */
const DEFAULT = ['Data 1', 'LED 2', 'LED 3', 'Button 1', 'Button 2'];

describe('the soldered pads against the wiring', () => {
  it('has nothing to say before a pad is marked, or when they agree', () => {
    expect(padGaps(model(), new Set())).toBeNull();
    expect(gaps(model(), ...DEFAULT)).toEqual([]);
  });

  it('names a soldered pad the wiring does not use, and what one like it usually is', () => {
    expect(gaps(model(), ...DEFAULT, 'Data 2', 'LED 1')).toEqual([
      'Data 2 has solder, but nothing in the wiring uses it. A data pad is usually another pixel strip.',
      'LED 1 has solder, but nothing in the wiring uses it. That is usually an accent.',
    ]);
    expect(gaps(model(), ...DEFAULT, 'LED 4', 'LED 5')).toEqual(['LED 4 and LED 5 have solder, but nothing in the wiring uses them. Those are usually more power for the main blade.']);
    const rest = gaps(model(), ...DEFAULT, 'Button 3', 'Free 1', 'TX', 'RX', 'SDA', 'SCL').join('\n');
    for (const w of ['Button 3 has solder', 'A Free pad can be a button, a small LED or another pixel strip.', 'RX and TX have solder', 'a Bluetooth or serial module', 'SCL and SDA have solder', 'a small display']) expect(rest).toContain(w);
  });

  it('names a pad the wiring uses that has no solder marked, with what is on it', () => {
    expect(gaps(model(), 'Data 1', 'LED 2', 'Button 1')).toEqual(['Button 2 is in the wiring (Aux), but no solder is marked there.', 'LED 3 is in the wiring (Blade 1), but no solder is marked there.']);
    expect(gaps(model({ buttons: 1 }), 'Data 1', 'Button 1')).toEqual(['LED 2 and LED 3 are in the wiring (Blade 1), but no solder is marked there.']);
  });

  it('never calls solder on a power, ground, speaker or debug pad a disagreement', () => {
    for (const board of ['V2', 'V3'] as const) {
      const plain = boardPads(board).filter((p) => !p.pin).map((p) => p.label);
      expect(plain).toContain('BATT +');
      expect(gaps(model({ board }), ...DEFAULT, ...plain)).toEqual([]);
      expect(says(model({ board }), ...DEFAULT, ...plain)).toMatchObject({ same: true, blades: [main] });
    }
  });

  it('counts pads the installer’s settings or a moved button use', () => {
    const m = model({ buttonPins: ['powerButtonPin', 'blade5Pin', 'aux2Pin'], boardDefines: ['BLADE_DETECT_PIN blade4Pin', 'ENABLE_SERIAL', 'ENABLE_SSD1306'] });
    expect(gaps(m, 'Data 1', 'LED 2', 'LED 3', 'Button 1', 'Free 1', 'Data 4', 'RX', 'TX', 'SDA', 'SCL')).toEqual([]);
    expect(gaps(m, 'Data 1', 'LED 2', 'LED 3', 'Button 1', 'Free 1', 'RX', 'TX', 'SDA', 'SCL')).toEqual(['Data 4 is in the wiring (Blade detect), but no solder is marked there.']);
  });

  it('reads the marks only for the board they were made on', () => {
    const m = { board: 'V3' as const, solderedPads: { board: 'V3' as const, pads: ['bladePin'] } };
    expect([...solderedOn(m)]).toEqual(['bladePin']);
    expect(solderedOn({ ...m, board: 'V2' }).size).toBe(0);
    expect(solderedOn({ board: 'V3' }).size).toBe(0);
  });
});

describe('a wiring guessed from the soldered pads', () => {
  it('is the wiring already here when the pads fit it', () => {
    const g = says(model(), ...DEFAULT);
    expect(g.same).toBe(true);
    expect(g.blades).toEqual([main]);
    // Even then a chained strip would not show, so that is asked.
    expect(g.asked).toEqual({ 'chain:bladePin': 'none' });
  });

  it('takes a second strip on a corner LED pad as an accent, and one on a bridged pair as the crystal chamber', () => {
    const corner = says(model(), 'Data 1', 'Data 2', 'LED 1', 'LED 2', 'LED 3', 'Button 1');
    expect(corner.words).toEqual(['main: 120 px · bladePin · LED 2 + LED 3', 'accent: 1 px · blade2Pin · LED 1']);
    expect(corner).toMatchObject({ same: false, buttons: 1, buttonPins: undefined });
    expect(corner.asked['role:blade2Pin']).toBe('accent');
    const pair = says(model(), 'Data 1', 'Data 2', 'LED 2', 'LED 3', 'LED 4', 'LED 5', 'Button 1');
    expect(pair.words).toEqual(['main: 120 px · bladePin · LED 2 + LED 3', 'crystal: 1 px · blade2Pin · LED 4 + LED 5']);
  });

  it('gives a strip the role the owner says it has', () => {
    const say = (role: string) => answered(model(), { 'role:blade2Pin': role }, 'Data 1', 'Data 2', 'LED 1', 'LED 2', 'LED 3', 'Button 1');
    expect(say('side').words![1]).toBe('side: 40 px · blade2Pin · LED 1');
    expect(say('side').asked['role:blade2Pin']).toBe('side');
    // An answer the question does not have is not used.
    expect(say('motor').words![1]).toMatch(/^accent/);
  });

  it('powers the main blade from a bridged pair, whole, wherever its data is', () => {
    const g = says(model(), 'Data 3', 'LED 4', 'LED 5', 'Button 1');
    expect(g.blades).toEqual([{ ...main, wiring: { kind: 'own', dataPin: 'blade3Pin', powerPins: ['bladePowerPin4', 'bladePowerPin5'] } }]);
    // Before a corner pad, even when the corner is first in the row.
    expect(answered(model(), { 'led:bladePowerPin1': 'skip' }, 'Data 3', 'LED 1', 'LED 4', 'LED 5', 'Button 1').blades).toEqual(g.blades);
  });

  it('takes a corner LED pad with no data pad of its own as a pixel accent chained on the main strip, until told otherwise', () => {
    const with1 = [...DEFAULT, 'LED 1'];
    const g = says(model(), ...with1);
    expect(g.asked['led:bladePowerPin1']).toBe('pixel');
    expect(g.words).toEqual(['main: 120 px · bladePin · LED 1 + LED 2 + LED 3', 'accent: 1 px · continues Blade 1\'s wire · pixels 120–120']);
    const say = (value: string) => answered(model(), { 'led:bladePowerPin1': value }, ...with1);
    expect(say('power').words).toEqual(['main: 120 px · bladePin · LED 1 + LED 2 + LED 3']);
    expect(say('led').blades!.map(kindOf)).toEqual(['pixel', 'single']);
    expect(say('motor').blades!.map((b) => [b.role, kindOf(b)])).toEqual([['main', 'pixel'], ['motor', 'motor']]);
    // Leftover solder: the wiring stays, and the pad stays pointed out.
    expect(say('skip')).toMatchObject({ same: true, blades: [main] });
  });

  it('takes a second bridged pair as more power for the main blade, asked once for both pads', () => {
    const four = [...DEFAULT, 'LED 4', 'LED 5'];
    const g = says(model(), ...four);
    expect(g.words).toEqual(['main: 120 px · bladePin · LED 2 + LED 3 + LED 4 + LED 5']);
    expect(g.questions.find((q) => q.id === 'led:bladePowerPin4')!.ask).toBe('LED 4 + LED 5 run');
    expect(answered(model(), { 'led:bladePowerPin4': 'led' }, ...four).blades).toHaveLength(3);
  });

  it('adds what the owner says is chained on a data wire', () => {
    const say = (value: string) => answered(model(), { 'chain:bladePin': value }, ...DEFAULT);
    expect(say('crystal').words).toEqual(['main: 120 px · bladePin · LED 2 + LED 3', 'crystal: 1 px · continues Blade 1\'s wire · pixels 120–120']);
    expect(say('both').blades!.map((b) => b.role)).toEqual(['main', 'crystal', 'accent']);
    expect(say('both').text).toContain('A chained strip is taken to come after the first one on its wire.');
    // Once used, the same pads fit, and what is already chained there stays.
    const used = says(model({ blades: say('both').blades! }), ...DEFAULT);
    expect(used).toMatchObject({ same: true });
    expect(used.questions.find((q) => q.id === 'chain:bladePin')).toMatchObject({ ask: 'Also chained on the Data 1 wire', value: 'none' });
  });

  it('keeps each chained strip with its own data wire when two wires have one', () => {
    const g = answered(model(), { 'chain:bladePin': 'crystal', 'chain:blade2Pin': 'accent' }, 'Data 1', 'Data 2', 'LED 1', 'LED 2', 'LED 3');
    expect(wiringProblems(g.blades!, 'V3')).toEqual([]);
    expect(g.blades!.map((b) => b.role)).toEqual(['main', 'crystal', 'accent', 'accent']);
  });

  it('keeps blades the pads agree with in their places, and drops one whose pads have no solder', () => {
    const m = model({ blades: [crystal, main, accent] });
    expect(says(m, 'Data 1', 'Data 2', 'LED 1', 'LED 2', 'LED 3', 'Free 1', 'Button 1', 'Button 2')).toMatchObject({ same: true, blades: [crystal, main, accent] });
    expect(says(m, 'Data 1', 'Data 2', 'LED 1', 'LED 2', 'LED 3', 'Button 1', 'Button 2').blades).toEqual([crystal, main]);
  });

  it('keeps a blade that continues the strip it is on', () => {
    const chained: ModelBlade = { ...crystal, wiring: { kind: 'chain', after: 'b1' }, order: '' };
    expect(says(model({ blades: [main, chained] }), ...DEFAULT)).toMatchObject({ same: true, blades: [main, chained] });
  });

  it('takes three LED pads with no data pad as a tri-colour LED, and one as a single LED', () => {
    const star = says(model(), 'LED 1', 'LED 2', 'LED 3', 'Button 1');
    expect(star.blades!.map(kindOf)).toEqual(['star']);
    expect(star.text).toContain('LED 1, LED 2 and LED 3 are taken as a tri-colour LED');
    expect(says(model(), 'LED 6', 'Button 1').blades!.map(kindOf)).toEqual(['single']);
  });

  it('guesses no blade from a data pad with nothing to power it, and says what to look for', () => {
    const g = says(model(), 'Data 1', 'Button 1');
    expect(g).toMatchObject({ blades: null, questions: [] });
    expect(g.text).toContain('Data 1 is marked, but no LED pad is free to power it');
  });

  it('shares the main blade’s bridged pair when no LED pad is left for another strip', () => {
    const g = says(model(), 'Data 1', 'Data 2', 'LED 2', 'LED 3', 'Button 1');
    expect(g.words).toEqual(['main: 120 px · bladePin · LED 2 + LED 3', 'crystal: 1 px · blade2Pin · LED 2 + LED 3']);
    expect(g.text).toContain('No LED pad is left for the strip on Data 2');
  });

  it('never guesses a Free, serial or display pad', () => {
    expect(says(model(), ...DEFAULT, 'Free 1', 'TX', 'RX', 'SDA')).toMatchObject({ same: true, blades: [main] });
  });

  it('counts the buttons from the button pads, and leaves them alone when none is marked', () => {
    const g = says(model(), 'Data 1', 'LED 2', 'LED 3', 'Button 1', 'Button 3');
    expect(buttonPins(g)).toEqual(['powerButtonPin', 'aux2Pin']);
    const none = says(model({ buttons: 3 }), 'Data 1', 'LED 2', 'LED 3');
    expect(none).toMatchObject({ buttons: 3, buttonPins: undefined });
    expect(none.text).toContain('No button pad is marked');
  });

  it('leaves a data pad to the button or blade-detect switch that is on it here', () => {
    const moved = model({ buttonPins: ['powerButtonPin', 'blade4Pin', 'aux2Pin'] });
    expect(says(moved, 'Data 1', 'LED 2', 'LED 3', 'Button 1', 'Data 4')).toMatchObject({ same: true, blades: [main] });
    const detect = model({ boardDefines: ['BLADE_DETECT_PIN blade4Pin'] });
    expect(says(detect, ...DEFAULT, 'Data 4')).toMatchObject({ same: true, blades: [main] });
  });

  // Whatever is clicked and answered, what is offered is a wiring the build takes, on soldered pads only.
  const pins = ['bladePin', 'blade2Pin', 'blade3Pin', 'blade4Pin', ...[1, 2, 3, 4, 5, 6].map((n) => `bladePowerPin${n}`), 'powerButtonPin', 'auxPin', 'aux2Pin'];
  const wrongIn = (soldered: Set<string>, m: ButtonModel, answers: Record<string, string>): boolean => {
    const g = guessWiring(soldered, m, answers);
    if (!g.blades) return g.questions.length > 0;
    const next = { ...m, buttons: g.buttons, buttonPins: g.buttonPins, blades: g.blades };
    const used = [...padUses(next).keys()].filter((p) => !soldered.has(p) && !(p.endsWith('uttonPin') || p.startsWith('aux')));
    return wiringProblems(g.blades, m.board).length > 0 || buttonPinProblems(next).length > 0 || g.blades.length > 8 || used.length > 0
      || g.blades.filter((b) => b.role === 'main').length !== 1 || new Set(g.blades.map((b) => b.id)).size !== g.blades.length
      || g.questions.some((q) => !q.options.some((o) => o.value === q.value)) || new Set(g.questions.map((q) => q.id)).size !== g.questions.length;
  };
  it.each(['V2', 'V3'] as const)('offers only wiring that builds, for every set of pads on a %s', (board) => {
    const starts: ButtonModel[] = [model({ board }), model({ board, blades: [crystal, main], buttons: 3 })];
    const wrong: string[] = [];
    for (const m of starts) for (let bits = 0; bits < 1 << pins.length; bits++) {
      const soldered = new Set(pins.filter((_p, i) => bits & (1 << i)));
      if (wrongIn(soldered, m, {})) wrong.push([...soldered].join(' '));
    }
    expect(wrong).toEqual([]);
  });

  it('offers only wiring that builds, for every set of blade pads and each kind of answer', () => {
    const blade = pins.slice(0, 10);
    const chained: ModelBlade = { ...crystal, id: 'b4', wiring: { kind: 'chain', after: 'b1' }, order: '' };
    const starts = [model(), model({ blades: [main, chained, { ...crystal, role: 'side' }] })];
    const wrong: string[] = [];
    for (const m of starts) for (const led of ['pixel', 'power', 'led', 'motor', 'skip']) for (const on of ['none', 'crystal', 'accent', 'both']) {
      const answers = Object.fromEntries([...blade.map((p) => [`led:${p}`, led]), ...blade.map((p) => [`chain:${p}`, on])]);
      for (let bits = 0; bits < 1 << blade.length; bits++) {
        const soldered = new Set(blade.filter((_p, i) => bits & (1 << i)));
        if (wrongIn(soldered, m, answers)) wrong.push(`${led} ${on}: ${[...soldered].join(' ')}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('offers a model the whole build check accepts', () => {
    const g = says(model(), 'Data 1', 'Data 2', 'LED 1', 'LED 2', 'LED 3', 'LED 5', 'LED 6', 'Button 1');
    const m: SaberConfigModel = { name: 'guess', board: 'V3', boardFrom: 'owner', prop: 'fett263', presets: [{ font: 'A', track: '', name: 'One' }], buttons: g.buttons, buttonPins: g.buttonPins, blades: g.blades! };
    expect(validateModel(m)).toEqual([]);
  });
});

describe('what is on each pad', () => {
  const words = (m: ButtonModel) => Object.fromEntries([...padUses(m)].map(([p, u]) => [p, u.bad ? `${u.words} !` : u.words]));

  it('names the blades and buttons on their pads', () => {
    expect(words(model({ blades: [main, crystal, accent] }))).toEqual({ bladePin: 'Blade 1', bladePowerPin2: 'Blade 1', bladePowerPin3: 'Blade 1', blade2Pin: 'Blade 2', bladePowerPin1: 'Blade 2', blade5Pin: 'Blade 3', powerButtonPin: 'Power', auxPin: 'Aux' });
  });

  it('marks a pad the build would refuse', () => {
    expect(words(model({ buttonPins: ['powerButtonPin', 'bladePin', 'aux2Pin'] })).bladePin).toBe('Blade 1 + Aux button !');
  });

  it('shows shared pads, and the pads the installer’s settings take', () => {
    const shared = { ...crystal, wiring: { kind: 'own' as const, dataPin: 'blade2Pin', powerPins: ['bladePowerPin3'] } };
    const w = words(model({ blades: [main, shared], boardDefines: ['BLADE_DETECT_PIN blade4Pin', 'ENABLE_SERIAL', 'ENABLE_SSD1306', 'INCLUDE_SSD1306'] }));
    expect(w).toMatchObject({ bladePowerPin3: 'Blades 1, 2', blade4Pin: 'Blade detect', blade8Pin: 'Serial', blade9Pin: 'Serial', i2cDataPin: 'Display' });
  });
});
