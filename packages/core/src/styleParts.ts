// Hiltwright's parts: tested pieces of a blade style, each doing one thing, that stack into a whole one. Whoever builds
// with them (the style editor's Add, or an assistant) picks parts, colours them and turns a few dials, and the code is
// written here (stackParts, addParts). So a style of ten layers is ten short choices rather than ten chances to get
// ProffieOS's C++ wrong: the layers go in an order that works, and no two of them fight over one live setting.
//
// Every part is our own, written from ProffieOS's building blocks. All of them are run in the simulator by the tests, and
// compiled for real by apps/desktop/test/partSizes.test.ts, which is where the sizes come from.

import { crackedCpp } from './cracks';
import { argInfo } from './looks';
import { colourHex, trNode, trView } from './layerCard';
import { hasSpeed, setSpeed, type Follows } from './layerSpeed';
import { CATALOGUE, cloneNode, fixedNumber, parseStyle, printStyle, type Node } from './styleTree';
import { reachOf, tipGlowCpp } from './tipGlow';
import { BULB_GOLD, bulbsCpp, ornamentsCpp, type Led } from './trimmedTree';

/** Where a part goes in the stack, from the bottom up, which is also when it shows. */
export type PartGroup = 'base' | 'pattern' | 'place' | 'swing' | 'angle' | 'hit' | 'hold' | 'power' | 'preon' | 'postoff';

export const PART_GROUPS: Record<PartGroup, { name: string; about: string }> = {
  base: { name: 'The blade itself', about: 'the blade at rest: exactly one, under everything else' },
  pattern: { name: 'Always moving', about: 'moves over the blade all the time' },
  place: { name: 'In one place', about: 'stays on one stretch of the blade' },
  swing: { name: 'When you swing', about: 'answers how fast the blade moves' },
  angle: { name: 'When you tilt or twist', about: 'answers where the blade points, or a turn of the hilt' },
  hit: { name: 'When something happens', about: 'a clash, a blaster shot, a stab or a Force push' },
  hold: { name: 'While you hold it', about: 'a lockup, a drag, a melt or a lightning block' },
  power: { name: 'Switching on and off', about: 'ignition and retraction' },
  preon: { name: 'Before it lights', about: 'plays with the font\'s preon sound, just before the blade lights. A font without that sound shows none of it' },
  postoff: { name: 'After it goes out', about: 'plays with the font\'s postoff sound, once the blade is out. A font without that sound shows none of it' },
};
const RANK = Object.keys(PART_GROUPS) as PartGroup[];

/** What a part answers, where a style has one answer as a rule: adding another can take the first one's place. */
export type PartEvent = 'clash' | 'blast' | 'stab' | 'force' | 'lockup' | 'drag' | 'melt' | 'lightning' | 'ignition' | 'preon' | 'postoff';

/** What can be turned on a part. All but `at` are percentages of how the part comes, so 100 leaves it as it is. */
export type Dial = 'pace' | 'size' | 'strength' | 'at';
export type Dials = Record<Dial, number>;

export interface PartColour {
  /** What the colour is, in the owner's words. */
  what: string;
  /** The colour it has until somebody picks one, as LED values. */
  led: Led;
  /** The live setting made for it. Any other colour takes a free one of the "alt" settings. */
  setting?: string;
}

export interface StylePart {
  id: string;
  name: string;
  group: PartGroup;
  description: string;
  /** Words owners use for it that its name and description do not (lookup.ts). */
  words: string;
  colours: readonly PartColour[];
  dials: readonly Dial[];
  /** Where it sits until somebody moves it, in percent of the way from the hilt to the tip. */
  at?: number;
  answers?: PartEvent;
  /** Parts that go well with it. */
  with?: readonly string[];
  /** Flash it adds to a style on a V2, in KB. Measured. */
  kb: number;
  /** The layer as ProffieOS C++. `c`: a colour's code for each of `colours`. */
  code: (c: readonly string[], d: Dials) => string;
}

const FULL = 32768;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v)));
const by = (v: number, percent: number) => Math.round((v * percent) / 100);
/** A time in ms that gets shorter as the pace goes up. */
const ms = (v: number, d: Dials) => Math.max(1, Math.round((v * 100) / d.pace));
/** A strength of 0 to 32768, or a share of the blade. */
const strong = (v: number, d: Dials) => clamp(by(v, d.strength), 0, FULL);
const wide = (v: number, d: Dials) => clamp(by(v, d.size), 300, 60000);
/** How fast a swing has to be for the full effect: a higher pace answers sooner. */
const swing = (v: number, d: Dials) => `SwingSpeed<${clamp((v * 100) / d.pace, 60, 2000)}>`;
const at = (d: Dials) => clamp((d.at * FULL) / 100, 0, FULL);
const dim = (c: string, share: number) => `Mix<Int<${share}>, Black, ${c}>`;
const NOTHING = 'AlphaL<Black, Int<0>>';
/** Where ProffieOS's own clash and lockup go: high on a level blade, sliding down as the blade is raised. */
const HIT = 'Scale<BladeAngle<>, Scale<BladeAngle<0, 16000>, Int<4000>, Int<26000>>, Int<6000>>';

const BLADE: PartColour = { what: 'the blade', led: [0, 0, 255], setting: 'BASE_COLOR_ARG' };
const blade = (led: Led): PartColour => ({ ...BLADE, led });
const second = (what: string, led: Led): PartColour => ({ what, led, setting: 'ALT_COLOR_ARG' });
const WHITE: Led = [255, 255, 255];
const AMBER: Led = [255, 90, 0];
const CHARGE: PartColour = { what: 'the light', led: [140, 200, 255], setting: 'PREON_COLOR_ARG' };
const after = (what: string, led: Led): PartColour => ({ what, led, setting: 'POSTOFF_COLOR_ARG' });
/**
 * A share of the font's preon or postoff sound, as a time. Everything in those layers is timed by it, so the light is over
 * when the sound is, and a font that has no such sound (a length of 0) leaves no flicker behind.
 */
const ofPreon = (share: number) => `Mult<WavLen<EFFECT_PREON>, Int<${Math.round(share * FULL)}>>`;
const ofPostoff = (share: number) => `Mult<WavLen<EFFECT_POSTOFF>, Int<${Math.round(share * FULL)}>>`;
/** A glow at the hilt end, reaching about this far up the blade. */
const hiltGlow = (c: string, reach: number, d: Dials) => `AlphaL<${c}, SmoothStep<Int<${clamp(by(reach, d.size), 1000, 32000)}>, Int<-7000>>>`;

export const STYLE_PARTS: readonly StylePart[] = [
  // ---------------- the blade itself ----------------
  {
    id: 'steady', name: 'Steady', group: 'base', kb: 0, colours: [BLADE], dials: [],
    description: 'One clean, even colour. Black makes a dark blade to hang lights on.', words: 'plain solid clean simple constant dark black off unlit',
    code: ([c]) => c,
  },
  {
    id: 'film', name: 'Film flicker', group: 'base', kb: 0.2, colours: [BLADE], dials: ['strength'],
    description: 'One colour that shivers many times a second, like a hand-painted blade on old film.', words: 'movie films original classic retro vintage 1977 trilogy cinema flickering jittery shiver obi-wan vader luke anakin',
    code: ([c], d) => `RandomFlicker<${c}, ${dim(c, FULL - strong(FULL - 21000, d))}>`,
  },
  {
    id: 'hum', name: 'Humming', group: 'base', kb: 0.2, colours: [BLADE], dials: ['strength'],
    description: 'One colour that dips and swells with the sound of the font.', words: 'alive shimmer audio sound reactive buzz vibrate subtle',
    code: ([c], d) => `AudioFlicker<${c}, ${dim(c, FULL - strong(22000, d))}>`,
  },
  {
    id: 'breathe', name: 'Breathing', group: 'base', kb: 0.3, colours: [BLADE], dials: ['pace', 'strength'],
    description: 'One colour that slowly dims and swells, about twenty times a minute.', words: 'breathing pulse pulsing throb calm meditate slow glow sleeping',
    code: ([c], d) => `Mix<Sin<Int<${clamp(by(20, d.pace), 1, 600)}>, Int<${FULL - strong(24000, d)}>, Int<32768>>, Black, ${c}>`,
  },
  {
    id: 'two_colour_pulse', name: 'Two-colour pulse', group: 'base', kb: 0.3, colours: [BLADE, second('the colour it swells to', [0, 255, 255])], dials: ['pace'],
    description: 'The whole blade swells slowly from one colour to another and back.', words: 'fade between shift alternate mood blend pulsing',
    code: ([a, b], d) => `Mix<Sin<Int<${clamp(by(24, d.pace), 1, 600)}>>, ${a}, ${b}>`,
  },
  {
    id: 'colour_cycle', name: 'Colour cycle', group: 'base', kb: 0.6, colours: [blade([255, 0, 0]), second('the second colour', [0, 255, 0]), { what: 'the third colour', led: [0, 0, 255] }], dials: ['pace'],
    description: 'The whole blade fades through three colours in turn, three seconds each.', words: 'party disco rgb changing colours cycle rotate mood club rave',
    code: ([a, b, c], d) => `Layers<${a}, TransitionLoopL<TrConcat<TrFade<${ms(3000, d)}>, ${b}, TrFade<${ms(3000, d)}>, ${c}, TrFade<${ms(3000, d)}>>>>`,
  },
  {
    id: 'cracks', name: 'Unstable', group: 'base', kb: 2.7, colours: [blade([255, 0, 0])], dials: ['pace', 'strength'],
    description: 'A solid blade with dark cracks racing from the hilt to the tip, each deepening and fading as it goes.', words: 'kylo ren crackle crackling cracked crossguard angry rough raw sith splintering broken crystal', with: ['emitter', 'clash_sparks', 'lockup_grind', 'stutter'],
    code: ([c], d) => crackedCpp(c, d.pace, Math.min(100, d.strength)),
  },
  {
    id: 'fire', name: 'Fire', group: 'base', kb: 0.6, colours: [blade([255, 0, 0]), second('the hottest licks', [255, 200, 0])], dials: ['pace'],
    description: 'Flames climbing the blade. The heaviest part to run.', words: 'flame flames burning burn campfire torch inferno hell dragon hot blaze', with: ['swing_streaks', 'clash_sparks', 'sparkle'],
    code: ([a, b], d) => `StyleFire<${a}, ${b}, 0, ${clamp(by(6, d.pace), 2, 12)}, FireConfig<10,1000,2>, FireConfig<2,1000,5>, FireConfig<0,0,10>, FireConfig<0,0,10>>`,
  },
  {
    id: 'embers', name: 'Embers', group: 'base', kb: 0.2, colours: [blade([255, 20, 0]), second('the hot patches', [255, 110, 0])], dials: ['size'],
    description: 'A glowing coal: a hot patch jumps about so fast that the whole blade smoulders.', words: 'coal coals smoulder smolder ash hot metal glowing iron volcanic', with: ['sparkle', 'clash_heat'],
    code: ([a, b], d) => `HumpFlicker<${b}, ${a}, ${clamp(by(45, d.size), 5, 140)}>`,
  },
  {
    id: 'ripple', name: 'Ripple', group: 'base', kb: 0.5, colours: [BLADE], dials: ['pace', 'size', 'strength'],
    description: 'One colour in soft bands of light and shade that flow from the hilt to the tip.', words: 'wave waves flow flowing stream water ocean outward travel energy current',
    code: ([c], d) => `StripesX<Int<${wide(3000, d)}>, Int<${-by(900, d.pace)}>, ${c}, ${dim(c, FULL - strong(22000, d))}, ${c}>`,
  },
  {
    id: 'flow', name: 'Energy flow', group: 'base', kb: 0.6, colours: [BLADE, second('the bright bands', [0, 160, 255])], dials: ['pace', 'size'],
    description: 'Bright and dark bands of two colours streaming from the hilt to the tip.', words: 'energy plasma power stream river lava magma flowing electric waves', with: ['swing_tip', 'emitter'],
    code: ([a, b], d) => `StripesX<Int<${wide(3500, d)}>, Int<${-by(1800, d.pace)}>, ${a}, ${dim(a, 11000)}, ${b}>`,
  },
  {
    id: 'rush', name: 'Rushing bands', group: 'base', kb: 0.6, colours: [blade([0, 80, 255]), second('the bright bands', [0, 255, 255])], dials: ['pace', 'size'],
    description: 'Wide bands that drift lazily at rest and rush to the tip the harder you swing.', words: 'current river faster speed swing responsive waterfall wind jet',
    code: ([a, b], d) => `StripesX<Int<${wide(9000, d)}>, Scale<SwingSpeed<450>, Int<${-by(500, d.pace)}>, Int<${-by(5000, d.pace)}>>, ${a}, ${dim(a, 14000)}, ${b}>`,
  },
  {
    id: 'downhill', name: 'Downhill bands', group: 'base', kb: 0.6, colours: [BLADE, second('the bright bands', [0, 160, 255])], dials: ['pace', 'size'],
    description: 'Bands that always run to the lower end, faster the steeper the blade, and stand still when level.', words: 'gravity pour falling hourglass sand tilt',
    code: ([a, b], d) => `StripesX<Int<${wide(6000, d)}>, Scale<BladeAngle<>, Int<${-by(1200, d.pace)}>, Int<${by(1200, d.pace)}>>, ${a}, ${dim(a, 11000)}, ${b}>`,
  },
  {
    id: 'candy', name: 'Candy stripes', group: 'base', kb: 0.4, colours: [blade([255, 0, 0]), second('the other stripes', WHITE)], dials: ['pace', 'size'],
    description: 'Stripes of two colours creeping up the blade.', words: 'barber pole candy cane striped christmas bands bee tiger zebra', with: ['sparkle'],
    code: ([a, b], d) => `StripesX<Int<${wide(5000, d)}>, Int<${-by(700, d.pace)}>, ${a}, ${b}>`,
  },
  {
    id: 'weave', name: 'Interference', group: 'base', kb: 0.8, colours: [BLADE, second('the bands running back', [0, 255, 255])], dials: ['pace', 'size'],
    description: 'Two sets of bands running through each other, so bright knots form and dissolve.', words: 'plasma chaotic turbulent swirl braid energy storm nebula galaxy',
    code: ([a, b], d) => `Layers<StripesX<Int<${wide(7000, d)}>, Int<${-by(1500, d.pace)}>, ${a}, ${dim(a, 8000)}>, AlphaL<StripesX<Int<${wide(9000, d)}>, Int<${by(1900, d.pace)}>, ${b}, ${a}>, Int<14000>>>`,
  },
  {
    id: 'two_tone', name: 'Two-tone', group: 'base', kb: 0.2, colours: [BLADE, second('the tip', WHITE)], dials: [],
    description: 'One colour at the hilt blending into another at the tip.', words: 'gradient fade ombre blend sunset sunrise setting sun evening dual',
    code: ([a, b]) => `Gradient<${a}, ${b}>`,
  },
  {
    id: 'three_tone', name: 'Three-tone', group: 'base', kb: 0.3, colours: [blade([255, 0, 40]), second('the middle', [255, 60, 0]), { what: 'the tip', led: [255, 160, 0] }], dials: [],
    description: 'Three colours blending into each other from the hilt to the tip.', words: 'gradient sunset sunrise flag tricolour tropical blend dusk dawn',
    code: ([a, b, c]) => `Gradient<${a}, ${b}, ${c}>`,
  },
  {
    id: 'split', name: 'Split', group: 'base', kb: 0.2, at: 50, colours: [BLADE, second('the half toward the tip', [255, 0, 0])], dials: ['at', 'size'],
    description: 'Two colours that meet at a seam. The seam can go anywhere.', words: 'half halves dual two sided divided balance light dark',
    code: ([a, b], d) => `Mix<SmoothStep<Int<${at(d)}>, Int<${wide(3000, d)}>>, ${a}, ${b}>`,
  },
  {
    id: 'aurora', name: 'Aurora', group: 'base', kb: 0.4, colours: [blade([0, 255, 90]), second('the other colour', [140, 0, 255])], dials: ['pace'],
    description: 'Two colours share the blade across a wide, soft border that drifts from end to end.', words: 'northern lights sky dream calm drift ocean underwater galaxy nebula space ethereal magic', with: ['stars', 'sparkle'],
    code: ([a, b], d) => `Mix<SmoothStep<Scale<Sin<Int<${clamp(by(7, d.pace), 1, 300)}>>, Int<-6000>, Int<38000>>, Int<26000>>, ${a}, ${b}>`,
  },
  {
    id: 'rainbow', name: 'Rainbow', group: 'base', kb: 0.1, colours: [], dials: [],
    description: 'The whole spectrum rolling along the blade.', words: 'pride unicorn party multicolour multicolor every colour spectrum',
    code: () => 'Rainbow',
  },
  {
    id: 'dark_core', name: 'Dark blade', group: 'base', kb: 0.8, colours: [blade(WHITE)], dials: ['pace'],
    description: 'A pale blade shot through with fast, uneven shadows and a fine grain.', words: 'darksaber black mandalorian moff gideon ancient outline shadow', with: ['clash_flash', 'lockup_grind', 'arcs'],
    code: ([c], d) => `Layers<StripesX<Int<2600>, Int<${-by(3400, d.pace)}>, ${c}, ${dim(c, 9000)}, ${c}, ${dim(c, 18000)}>, RandomPerLEDFlickerL<AlphaL<Black, Int<9000>>>>`,
  },

  // ---------------- always moving ----------------
  {
    id: 'sparkle', name: 'Sparkle', group: 'pattern', kb: 0.2, colours: [{ what: 'the sparks', led: WHITE }], dials: ['pace', 'strength'],
    description: 'Pinpoints flare up at random places and melt away.', words: 'glitter stardust fairy dust magic frost ice icy snow snowfall champagne bubbles twinkle disney pixie',
    code: ([c], d) => `SparkleL<${c}, ${clamp(by(300, d.pace), 10, 1000)}, ${clamp(by(1024, d.strength), 100, 4000)}>`,
  },
  {
    id: 'stars', name: 'Stars', group: 'pattern', kb: 1.5, colours: [{ what: 'the stars', led: WHITE }], dials: ['pace', 'size', 'strength'],
    description: 'Seven small lights that keep their places and twinkle, each at its own pace.', words: 'night sky galaxy space constellation starry twinkling fireflies diamonds gems fixed dots cosmos', with: ['aurora', 'tracers'],
    code: ([c], d) => `AlphaL<${c}, LayerFunctions<${STARS.map(([p, pace]) => `Mult<Bump<Int<${p}>, Int<${wide(1300, d)}>>, Scale<SlowNoise<Int<${clamp(by(pace, d.pace), 50, 9000)}>>, Int<0>, Int<${strong(FULL, d)}>>>`).join(', ')}>>`,
  },
  {
    id: 'ornaments', name: 'Ornaments', group: 'pattern', kb: 2.5, colours: [{ what: 'the first ornaments', led: [255, 0, 0] }, { what: 'the second', led: [255, 105, 0] }, { what: 'the third', led: [0, 20, 255] }], dials: ['pace', 'size'],
    description: 'Six round lights in three colours that stay in their places and shimmer, each in a dark ring.', words: 'christmas tree lights baubles gems jewels infinity stones dots buttons traffic candy fixed', with: ['gold_bulbs', 'steady'],
    code: ([a, b, c], d) => ornamentsCpp([a, b, c, a, b, c], { pace: d.pace, size: clamp(d.size, 30, 180) }),
  },
  {
    id: 'gold_bulbs', name: 'Warm bulbs', group: 'pattern', kb: 3, colours: [{ what: 'the bulbs', led: BULB_GOLD }], dials: ['pace'],
    description: 'Five small bulbs that click off at random and come back, like old lights that get warm.', words: 'christmas fairy string lights lightbulbs blinking twinkling old filament festive gold on off', with: ['ornaments', 'steady'],
    code: ([c], d) => bulbsCpp(c, d.pace),
  },
  {
    id: 'taking_turns', name: 'Taking turns', group: 'pattern', kb: 2.5, colours: [{ what: 'the first set', led: [255, 0, 0] }, { what: 'the second set', led: [0, 40, 255] }], dials: ['pace', 'size'],
    description: 'Two sets of fixed lights that fade up and down in turn.', words: 'alternating police siren emergency blinking lights christmas swap back forth',
    code: ([a, b], d) => { const set = (c: string, places: readonly number[], lo: number, hi: number) => { const sections = (w: number) => `LayerFunctions<${places.map((p) => `LinearSectionF<Int<${p}>, Int<${clamp(by(w, d.size), 400, 5000)}>>`).join(', ')}>`; const turn = (from: number, to: number) => `Sin<Int<${clamp(by(28, d.pace), 1, 600)}>, Int<${from}>, Int<${to}>>`; const away = turn(hi, lo); return `AlphaL<Mix<Mult<${sections(1500)}, ${turn(lo, hi)}>, Black, ${c}>, Mult<${sections(2700)}, Scale<Mult<Mult<${away}, ${away}>, ${away}>, Int<32768>, Int<0>>>>`; }; return `Layers<${set(a, [3300, 9900, 16500, 23100, 29700], 0, FULL)}, ${set(b, [6600, 13200, 19800, 26400], FULL, 0)}>`; },
  },
  {
    id: 'chase', name: 'Chase lights', group: 'pattern', kb: 0.8, colours: [{ what: 'the lights', led: WHITE }], dials: ['pace', 'size'],
    description: 'Five evenly spaced lights marching from the hilt to the tip.', words: 'chaser marquee cinema theatre runway landing marching beads train cars traffic pac-man',
    code: ([c], d) => `AlphaL<${c}, LayerFunctions<${[0, 1, 2, 3, 4].map((i) => `Bump<ModF<Sum<Saw<Int<${clamp(by(14, d.pace), 1, 600)}>>, Int<${Math.round((i * FULL) / 5)}>>, Int<32768>>, Int<${wide(3200, d)}>>`).join(', ')}>>`,
  },
  {
    id: 'tracers', name: 'Tracers', group: 'pattern', kb: 0.6, colours: [{ what: 'the streaks', led: WHITE }], dials: ['pace', 'size'],
    description: 'Three streaks chasing to the tip at different speeds, overtaking each other.', words: 'shooting stars comet comets meteor highway neon city hyperspace warp speed bullets laser lines racing jump lightspeed',
    code: ([c], d) => `AlphaL<${c}, LayerFunctions<${([[38, 5000], [23, 8000], [61, 3500]] as const).map(([rpm, w]) => `Bump<Saw<Int<${clamp(by(rpm, d.pace), 1, 900)}>>, Int<${wide(w, d)}>>`).join(', ')}>>`,
  },
  {
    id: 'rain', name: 'Rain', group: 'pattern', kb: 0.8, colours: [{ what: 'the drops', led: [150, 200, 255] }], dials: ['pace', 'size'],
    description: 'Four thin drops falling from the tip to the hilt at different speeds.', words: 'raining drops drip dripping blood matrix code falling waterfall tears storm down',
    code: ([c], d) => `AlphaL<${c}, LayerFunctions<${([[41, 2600], [29, 3400], [67, 2000], [53, 2400]] as const).map(([rpm, w]) => `Bump<Saw<Int<${clamp(by(rpm, d.pace), 1, 900)}>, Int<34000>, Int<-1500>>, Int<${wide(w, d)}>>`).join(', ')}>>`,
  },
  {
    id: 'surge', name: 'Power surge', group: 'pattern', kb: 0.3, colours: [{ what: 'the surge', led: [140, 200, 255] }], dials: ['pace', 'size'],
    description: 'One broad pulse after another running from the hilt to the tip.', words: 'pulse energy charge charging power up wave cannon push heartbeat pump',
    code: ([c], d) => `AlphaL<${c}, Bump<Saw<Int<${clamp(by(40, d.pace), 1, 900)}>, Int<-9000>, Int<42000>>, Int<${wide(13000, d)}>>>`,
  },
  {
    id: 'scanner', name: 'Scanner', group: 'pattern', kb: 0.3, colours: [{ what: 'the eye', led: [255, 0, 0] }], dials: ['pace', 'size'],
    description: 'One soft light sweeping from end to end and back.', words: 'knight rider kitt cylon battlestar eye sweep sweeping back and forth larson radar',
    code: ([c], d) => `AlphaL<${c}, Bump<Sin<Int<${clamp(by(32, d.pace), 1, 600)}>>, Int<${wide(9000, d)}>>>`,
  },
  {
    id: 'blobs', name: 'Lava blobs', group: 'pattern', kb: 0.8, colours: [{ what: 'the blobs', led: [255, 100, 0] }], dials: ['pace', 'size'],
    description: 'Three soft blobs drifting up and down, passing through each other.', words: 'lava lamp magma molten bubbles slime ooze jelly underwater drifting volcano',
    code: ([c], d) => `AlphaL<${c}, LayerFunctions<${([[5, 3000, 29000, 18000], [8, 30000, 6000, 12000], [3, 10000, 24000, 9000]] as const).map(([rpm, lo, hi, w]) => `Bump<Sin<Int<${clamp(by(rpm, d.pace), 1, 300)}>, Int<${lo}>, Int<${hi}>>, Int<${wide(w, d)}>>`).join(', ')}>>`,
  },
  {
    id: 'smoke', name: 'Drifting smoke', group: 'pattern', kb: 0.7, colours: [{ what: 'the smoke', led: [0, 0, 0] }], dials: ['pace', 'size', 'strength'],
    description: 'Two wide, soft patches that wander and thin out. Black makes shadows, white makes mist.', words: 'fog mist haze cloud clouds shadow shadows steam ghost ghostly poison spooky',
    code: ([c], d) => `AlphaL<${c}, LayerFunctions<${([[420, 21000, 600], [560, 15000, 750]] as const).map(([go, w, fade]) => `Mult<Bump<SlowNoise<Int<${clamp(by(go, d.pace), 20, 5000)}>>, Int<${wide(w, d)}>>, Scale<SlowNoise<Int<${clamp(by(fade, d.pace), 20, 5000)}>>, Int<${strong(11000, d)}>, Int<${strong(31000, d)}>>>`).join(', ')}>>`,
  },
  {
    id: 'grain', name: 'Grain', group: 'pattern', kb: 0.2, colours: [{ what: 'the grain', led: [0, 0, 0] }], dials: ['strength'],
    description: 'Every LED flickers on its own, for a rough, noisy blade.', words: 'static noise tv snow television grainy rough sand glitchy fuzzy unstable texture',
    code: ([c], d) => `RandomPerLEDFlickerL<AlphaL<${c}, Int<${strong(26000, d)}>>>`,
  },
  {
    id: 'arcs', name: 'Electric arcs', group: 'pattern', kb: 0.4, colours: [{ what: 'the arcs', led: [190, 215, 255] }], dials: ['pace', 'size'],
    description: 'Bursts of short bright arcs that jump about the blade, with calm in between.', words: 'lightning electricity electric tesla shock storm thunderstorm thunder zap crackle sparks thor taser voltage',
    code: ([c], d) => `AlphaL<${c}, Mult<Bump<RandomF, Int<${wide(5000, d)}>>, IsLessThan<Int<19000>, SlowNoise<Int<${clamp(by(3000, d.pace), 50, 9000)}>>>>>`,
  },
  {
    id: 'dips', name: 'Power dips', group: 'pattern', kb: 0.6, colours: [], dials: ['pace', 'strength'],
    description: 'Every few seconds the blade cuts out for a blink, like a loose wire.', words: 'broken damaged neon sign glitch failing faulty flickering light bulb horror short circuit dying unstable old',
    code: (_c, d) => { const dark = (v: number) => `AlphaL<Black, Int<${strong(v, d)}>>`; return `TransitionLoopL<TrConcat<TrDelayX<Scale<RandomF, Int<${ms(500, d)}>, Int<${ms(4200, d)}>>>, ${dark(28000)}, TrDelay<60>, ${dark(5000)}, TrDelay<55>, ${dark(31000)}, TrDelay<90>>>`; },
  },
  {
    id: 'heartbeat', name: 'Heartbeat', group: 'pattern', kb: 0.8, colours: [{ what: 'the beat', led: WHITE }], dials: ['pace', 'strength'],
    description: 'Two quick beats over the whole blade and a rest, about fifty a minute.', words: 'heart beat pulse love valentine alive thump',
    code: ([c], d) => { const beat = `AlphaL<${c}, Int<${strong(24000, d)}>>`; return `TransitionLoopL<TrConcat<TrFade<${ms(70, d)}>, ${beat}, TrFade<${ms(170, d)}>, ${NOTHING}, TrFade<${ms(70, d)}>, ${beat}, TrFade<${ms(300, d)}>, ${NOTHING}, TrDelay<${ms(650, d)}>>>`; },
  },
  {
    id: 'core', name: 'Core pulse', group: 'pattern', kb: 0.4, colours: [{ what: 'the core', led: WHITE }], dials: ['pace', 'size'],
    description: 'A glow in the middle that swells toward both ends and draws back.', words: 'arc reactor iron man heart centre center middle swell reactor',
    code: ([c], d) => `AlphaL<${c}, Bump<Int<16384>, Sin<Int<${clamp(by(20, d.pace), 1, 300)}>, Int<${wide(3000, d)}>, Int<${wide(26000, d)}>>>>`,
  },
  {
    id: 'loudness', name: 'Loudness glow', group: 'pattern', kb: 0.2, colours: [{ what: 'the glow', led: WHITE }], dials: ['strength'],
    description: 'The whole blade takes on a colour with the loudness of the saber.', words: 'sound reactive music audio volume speaker hum voice',
    code: ([c], d) => `AlphaL<${c}, Scale<NoisySoundLevel, Int<0>, Int<${strong(28000, d)}>>>`,
  },
  {
    id: 'meter', name: 'Sound meter', group: 'pattern', kb: 0.2, colours: [{ what: 'the level', led: [0, 255, 0] }], dials: ['size'],
    description: 'A colour climbs from the hilt with the loudness of the saber.', words: 'equalizer equaliser vu level bar music audio visualizer volume sound reactive',
    code: ([c], d) => `AlphaL<${c}, SmoothStep<Scale<NoisySoundLevel, Int<-3000>, Int<${wide(38000, d)}>>, Int<-4000>>>`,
  },

  // ---------------- in one place ----------------
  {
    id: 'tip', name: 'Glowing tip', group: 'place', kb: 0.2, colours: [{ what: 'the tip', led: WHITE }], dials: ['size', 'strength'],
    description: 'A colour over the last stretch of the blade, always on.', words: 'hot tip end point top white hot match matchstick candle',
    code: ([c], d) => { const reach = clamp(by(6500, d.size), 800, 30000); return `AlphaL<${c}, Scale<SmoothStep<Int<${FULL - reach}>, Int<${clamp(reach * 0.9, 600, 20000)}>>, Int<0>, Int<${strong(FULL, d)}>>>`; },
  },
  {
    id: 'candle_tip', name: 'Candle tip', group: 'place', kb: 0.3, colours: [{ what: 'the flame', led: AMBER }], dials: ['pace', 'size'],
    description: 'A tip that wavers like a candle flame.', words: 'torch flame flickering match lighter wick candle pumpkin halloween lantern',
    code: ([c], d) => `AlphaL<${c}, SmoothStep<Scale<SlowNoise<Int<${clamp(by(2600, d.pace), 50, 9000)}>>, Int<${FULL - clamp(by(3500, d.size), 500, 15000)}>, Int<${FULL - clamp(by(11000, d.size), 1500, 30000)}>>, Int<7000>>>`,
  },
  {
    id: 'emitter', name: 'Emitter flare', group: 'place', kb: 0.2, colours: [{ what: 'the flare', led: WHITE, setting: 'EMITTER_COLOR_ARG' }], dials: ['size'],
    description: 'A hot glow where the blade leaves the hilt that swells with the sound.', words: 'hilt base bottom start hot white exhaust jet engine plasma torch crossguard', with: ['cracks', 'flow'],
    code: ([c], d) => `AlphaL<${c}, SmoothStep<Scale<NoisySoundLevel, Int<${wide(1200, d)}>, Int<${wide(5200, d)}>>, Int<-5000>>>`,
  },
  {
    id: 'spot', name: 'Spot', group: 'place', kb: 0.2, at: 50, colours: [{ what: 'the spot', led: WHITE }], dials: ['at', 'size', 'strength'],
    description: 'One soft light that stays where you put it.', words: 'dot point middle centre center ring band place position single light',
    code: ([c], d) => `AlphaL<${c}, Scale<Bump<Int<${at(d)}>, Int<${wide(8000, d)}>>, Int<0>, Int<${strong(FULL, d)}>>>`,
  },
  {
    id: 'beacon', name: 'Beacon', group: 'place', kb: 0.3, at: 95, colours: [{ what: 'the beacon', led: [255, 0, 0] }], dials: ['at', 'pace', 'size'],
    description: 'One light that fades up and down in its place, about once a second.', words: 'blinking warning aircraft tower lighthouse alarm rudolph nose signal',
    code: ([c], d) => `AlphaL<${c}, Mult<Bump<Int<${at(d)}>, Int<${wide(7000, d)}>>, Sin<Int<${clamp(by(55, d.pace), 1, 900)}>>>>`,
  },
  {
    id: 'rings', name: 'Dark rings', group: 'place', kb: 0.5, colours: [{ what: 'the rings', led: [0, 0, 0] }], dials: ['size'],
    description: 'Four narrow rings at even places that cut the blade into five lengths.', words: 'segments sections bamboo joints gaps bars cut divided whip katana staff',
    code: ([c], d) => `AlphaL<${c}, LayerFunctions<${[6554, 13107, 19661, 26214].map((p) => `LinearSectionF<Int<${p}>, Int<${clamp(by(900, d.size), 300, 5000)}>>`).join(', ')}>>`,
  },

  // ---------------- when you swing ----------------
  {
    id: 'swing_wash', name: 'Swing wash', group: 'swing', kb: 0.2, colours: [{ what: 'the wash', led: WHITE, setting: 'SWING_COLOR_ARG' }], dials: ['pace', 'strength'],
    description: 'The whole blade turns toward a colour the harder you swing.', words: 'brighter flare faster speed responsive change colour moving',
    code: ([c], d) => `AlphaL<${c}, Scale<${swing(500, d)}, Int<0>, Int<${strong(28000, d)}>>>`,
  },
  {
    id: 'swing_tip', name: 'Swing tip', group: 'swing', kb: 0.2, colours: [{ what: 'the glow', led: WHITE, setting: 'SWING_COLOR_ARG' }], dials: ['pace', 'size'],
    description: 'Clear at rest. A swing lights the tip, and the glow runs down the blade the faster you go.', words: 'comet tip gradient grow growing responsive trail friction reentry heat',
    code: ([c], d) => `AlphaL<${c}, SmoothStep<Scale<${swing(500, d)}, Int<38000>, Int<${clamp(FULL - by(20768, d.size), 500, 30000)}>>, Int<9000>>>`,
  },
  {
    id: 'swing_fill', name: 'Swing fill', group: 'swing', kb: 0.2, colours: [{ what: 'the fill', led: WHITE, setting: 'SWING_COLOR_ARG' }], dials: ['pace', 'size'],
    description: 'A colour climbs from the hilt the faster you swing.', words: 'rise climb speedometer grow bottom up fill thermometer',
    code: ([c], d) => `AlphaL<${c}, SmoothStep<Scale<${swing(500, d)}, Int<-6000>, Int<${clamp(by(36000, d.size), 4000, 45000)}>>, Int<-9000>>>`,
  },
  {
    id: 'swing_trail', name: 'Swing afterglow', group: 'swing', kb: 0.3, colours: [{ what: 'the glow', led: [140, 200, 255], setting: 'SWING_COLOR_ARG' }], dials: ['pace', 'strength'],
    description: 'A swing leaves a colour on the blade that takes a second to fade.', words: 'trail linger lingering ghost residual fade after motion blur slow',
    code: ([c], d) => `AlphaL<${c}, Scale<HoldPeakF<SwingSpeed<450>, Int<${ms(250, d)}>, Int<${clamp(by(26000, d.pace), 500, 200000)}>>, Int<0>, Int<${strong(27000, d)}>>>`,
  },
  {
    id: 'swing_sparks', name: 'Swing sparks', group: 'swing', kb: 0.3, colours: [{ what: 'the sparks', led: [255, 200, 120], setting: 'SWING_COLOR_ARG' }], dials: ['pace', 'strength'],
    description: 'Sparks fly off the blade while you swing, and none at rest.', words: 'glitter sparkle embers grinder sparkler magic wand dust',
    code: ([c], d) => `AlphaL<${c}, Mult<SparkleF<700, ${clamp(by(1600, d.strength), 100, 5000)}>, ${swing(300, d)}>>`,
  },
  {
    id: 'swing_streaks', name: 'Swing streaks', group: 'swing', kb: 0.5, colours: [{ what: 'the streaks', led: WHITE, setting: 'SWING_COLOR_ARG' }], dials: ['pace', 'size'],
    description: 'Two streaks tear up the blade while you swing.', words: 'slash wind speed lines racing hyperspace whoosh hiss whip cut',
    code: ([c], d) => `AlphaL<${c}, Mult<LayerFunctions<Bump<Saw<Int<${clamp(by(110, d.pace), 1, 1500)}>>, Int<${wide(7000, d)}>>, Bump<Saw<Int<${clamp(by(170, d.pace), 1, 1500)}>>, Int<${wide(5000, d)}>>>, ${swing(350, d)}>>`,
  },
  {
    id: 'swing_fire', name: 'Swing flames', group: 'swing', kb: 0.7, colours: [{ what: 'the flames', led: [255, 0, 0], setting: 'SWING_COLOR_ARG' }, { what: 'the hottest licks', led: [255, 200, 0] }], dials: ['pace'],
    description: 'The blade catches fire while you swing and goes out at rest. Heavy to run.', words: 'ignite burst fire burning flame ghost rider',
    code: ([a, b], d) => `AlphaL<StyleFire<${a}, ${b}, 0, 6, FireConfig<10,1000,2>, FireConfig<2,1000,5>, FireConfig<0,0,10>, FireConfig<0,0,10>>, ${swing(400, d)}>`,
  },
  {
    id: 'swing_shudder', name: 'Swing shudder', group: 'swing', kb: 0.2, colours: [], dials: ['pace', 'strength'],
    description: 'The blade shudders between bright and dark the harder you swing.', words: 'shake tremble flutter flicker rattle unstable strobe',
    code: (_c, d) => `AlphaL<AlphaL<Black, RandomF>, Scale<${swing(450, d)}, Int<0>, Int<${strong(26000, d)}>>>`,
  },
  {
    id: 'hard_swing', name: 'Hard swing flash', group: 'swing', kb: 0.2, colours: [{ what: 'the flash', led: WHITE, setting: 'SWING_COLOR_ARG' }], dials: ['pace', 'strength'],
    description: 'Nothing in a gentle swing. Only a hard one lights the blade.', words: 'power strong strike smash threshold only fast slash finisher',
    // Below 0 until a swing is fast enough, and held at 0 there. ClampF would say it in a word, but around a swing speed it does not compile (ProffieOS 8.10).
    code: ([c], d) => { const full = strong(FULL, d); const from = Math.ceil((60000 * FULL) / (60000 + full)); return `AlphaL<${c}, Mult<IsLessThan<Int<${from}>, ${swing(650, d)}>, Scale<${swing(650, d)}, Int<-60000>, Int<${full}>>>>`; },
  },

  // ---------------- when you tilt or twist ----------------
  {
    id: 'raise', name: 'Raise to change', group: 'angle', kb: 0.2, colours: [{ what: 'the colour pointing up', led: [255, 0, 0] }], dials: ['strength'],
    description: 'A colour comes in as you raise the blade above level, and fills it pointing straight up.', words: 'up sky raised salute angle point tilt heaven',
    code: ([c], d) => `AlphaL<${c}, Scale<BladeAngle<16384, 32768>, Int<0>, Int<${strong(FULL, d)}>>>`,
  },
  {
    id: 'lower', name: 'Lower to change', group: 'angle', kb: 0.1, colours: [{ what: 'the colour pointing down', led: [255, 0, 0] }], dials: ['strength'],
    description: 'A colour comes in as the blade drops below level, and fills it pointing straight down.', words: 'down ground floor angle point tilt reverse grip',
    code: ([c], d) => `AlphaL<${c}, Scale<BladeAngle<0, 16384>, Int<${strong(FULL, d)}>, Int<0>>>`,
  },
  {
    id: 'rolling_ball', name: 'Rolling light', group: 'angle', kb: 0.3, colours: [{ what: 'the light', led: WHITE }], dials: ['size'],
    description: 'A light that rolls to whichever end is lower, and sits in the middle when level.', words: 'ball marble bubble spirit level gravity bead slide tilt',
    code: ([c], d) => `AlphaL<${c}, Bump<Scale<BladeAngle<>, Int<30500>, Int<2200>>, Int<${wide(7000, d)}>>>`,
  },
  {
    id: 'pour', name: 'Pour', group: 'angle', kb: 0.4, colours: [{ what: 'the liquid', led: [0, 255, 200] }], dials: [],
    description: 'Half the blade is full of a colour that runs to the lower end, and spreads thin when level.', words: 'liquid water fill hourglass potion bottle pour gravity sand slosh tilt',
    code: ([c]) => `AlphaL<${c}, LayerFunctions<Mult<SmoothStep<Int<18000>, Int<5000>>, Scale<BladeAngle<9000, 23768>, Int<32768>, Int<0>>>, Mult<SmoothStep<Int<14700>, Int<-5000>>, BladeAngle<9000, 23768>>>>`,
  },
  {
    id: 'twist', name: 'Twist to change', group: 'angle', kb: 0.1, colours: [{ what: 'the colour turned a quarter', led: [255, 0, 200] }], dials: ['strength'],
    description: 'Roll your wrist to bring in another colour, full at a quarter turn either way.', words: 'rotate roll wrist turn dial knob switch',
    code: ([c], d) => `AlphaL<${c}, Scale<TwistAngle<>, Int<0>, Int<${strong(FULL, d)}>>>`,
  },
  {
    id: 'twist_slide', name: 'Twist slide', group: 'angle', kb: 0.2, colours: [{ what: 'the light', led: WHITE }], dials: ['size'],
    description: 'A light that slides along the blade as you roll your wrist.', words: 'rotate roll wrist control move slider focus aim',
    code: ([c], d) => `AlphaL<${c}, Bump<Scale<TwistAngle<>, Int<2500>, Int<30500>>, Int<${wide(8000, d)}>>>`,
  },

  // ---------------- when something happens ----------------
  {
    id: 'clash_spot', name: 'Clash spot', group: 'hit', kb: 0.1, answers: 'clash', colours: [{ what: 'the clash', led: WHITE, setting: 'CLASH_COLOR_ARG' }], dials: ['pace'],
    description: 'A flash where the blade is hit, placed by how you hold it. The usual clash.', words: 'hit impact strike bump flash local',
    code: ([c], d) => `ResponsiveClashL<${c}, TrInstant, TrFade<${ms(250, d)}>>`,
  },
  {
    id: 'clash_flash', name: 'Clash flash', group: 'hit', kb: 0.3, answers: 'clash', colours: [{ what: 'the flash', led: WHITE, setting: 'CLASH_COLOR_ARG' }], dials: ['pace', 'strength'],
    description: 'The whole blade flashes on a clash.', words: 'hit impact strike full bright whole duel movie',
    code: ([c], d) => `TransitionEffectL<TrConcat<TrInstant, AlphaL<${c}, Int<${strong(30000, d)}>>, TrFade<${ms(220, d)}>>, EFFECT_CLASH>`,
  },
  {
    id: 'clash_rings', name: 'Clash rings', group: 'hit', kb: 0.7, answers: 'clash', colours: [{ what: 'the rings', led: WHITE, setting: 'CLASH_COLOR_ARG' }], dials: ['pace', 'size'],
    description: 'A clash sends a ring of light both ways along the blade.', words: 'ripple shockwave wave impact spread echo gong bell',
    code: ([c], d) => `ResponsiveBlastWaveL<${c}, Int<${ms(700, d)}>, Int<${clamp(10000 / d.size, 20, 400)}>, Int<${ms(500, d)}>, Int<28000>, Int<8000>, EFFECT_CLASH>`,
  },
  {
    id: 'clash_sparks', name: 'Clash sparks', group: 'hit', kb: 0.4, answers: 'clash', colours: [{ what: 'the sparks', led: [255, 190, 90], setting: 'CLASH_COLOR_ARG' }], dials: ['pace', 'strength'],
    description: 'A clash throws a burst of sparks along the blade.', words: 'metal grinder burst explosion shower embers flint',
    code: ([c], d) => `AlphaL<${c}, Mult<SparkleF<1000, ${clamp(by(2600, d.strength), 200, 6000)}>, Trigger<EFFECT_CLASH, Int<10>, Int<${ms(250, d)}>, Int<${ms(700, d)}>>>>`,
  },
  {
    id: 'clash_heat', name: 'Clash heat', group: 'hit', kb: 0.4, answers: 'clash', colours: [{ what: 'the heat', led: AMBER, setting: 'CLASH_COLOR_ARG' }], dials: ['pace', 'size'],
    description: 'A clash leaves a hot patch that takes two seconds to cool.', words: 'scorch burn linger lingering molten metal cool cooling glow scar',
    code: ([c], d) => `TransitionEffectL<TrConcat<TrInstant, AlphaL<${c}, Bump<${HIT}, Int<${wide(9000, d)}>>>, TrFade<${ms(2000, d)}>>, EFFECT_CLASH>`,
  },
  {
    id: 'clash_shock', name: 'Clash shock', group: 'hit', kb: 0.3, answers: 'clash', colours: [], dials: ['pace', 'strength'],
    description: 'A clash makes the whole blade stutter in and out for a second.', words: 'damage unstable stagger stutter knocked dazed glitch flicker short circuit disrupted',
    code: (_c, d) => `AlphaL<AlphaL<Black, RandomPerLEDF>, Scale<Trigger<EFFECT_CLASH, Int<10>, Int<${ms(500, d)}>, Int<${ms(700, d)}>>, Int<0>, Int<${strong(31000, d)}>>>`,
  },
  {
    id: 'blast_ring', name: 'Blaster ring', group: 'hit', kb: 0, answers: 'blast', colours: [{ what: 'the ring', led: WHITE, setting: 'BLAST_COLOR_ARG' }], dials: ['pace', 'size'],
    description: 'A ring spreads from where a bolt lands and fades. The usual blaster block.', words: 'bolt deflect shot laser stormtrooper block parry bullet',
    code: ([c], d) => `BlastL<${c}, ${ms(200, d)}, ${clamp(10000 / d.size, 20, 400)}, ${ms(400, d)}>`,
  },
  {
    id: 'blast_mark', name: 'Blaster mark', group: 'hit', kb: 0.8, answers: 'blast', colours: [{ what: 'the mark', led: WHITE, setting: 'BLAST_COLOR_ARG' }], dials: ['pace', 'size'],
    description: 'A spot where a bolt lands that fades in place.', words: 'bolt deflect shot laser block spot dot impact bullet hole',
    code: ([c], d) => `ResponsiveBlastFadeL<${c}, Int<${wide(7000, d)}>, Int<${ms(500, d)}>>`,
  },
  {
    id: 'blast_burn', name: 'Blaster burn', group: 'hit', kb: 1.1, answers: 'blast', colours: [{ what: 'the hit', led: WHITE, setting: 'BLAST_COLOR_ARG' }, { what: 'the burn it leaves', led: AMBER }], dials: ['pace', 'size'],
    description: 'A bolt flashes where it lands and leaves a burn that cools for over a second.', words: 'bolt deflect scorch molten hot mark shot laser linger',
    code: ([a, b], d) => `MultiTransitionEffectL<TrConcat<TrInstant, AlphaL<${a}, Bump<Scale<BladeAngle<>, Int<28000>, Int<8000>>, Int<${wide(7000, d)}>>>, TrFade<${ms(180, d)}>, AlphaL<${b}, Bump<Scale<BladeAngle<>, Int<28000>, Int<8000>>, Int<${wide(5500, d)}>>>, TrFade<${ms(1300, d)}>>, EFFECT_BLAST>`,
  },
  {
    id: 'stab_tip', name: 'Stab tip', group: 'hit', kb: 0, answers: 'stab', colours: [{ what: 'the glow', led: [255, 120, 0], setting: 'STAB_COLOR_ARG' }], dials: ['pace', 'size'],
    description: 'The tip lights when the blade is thrust, and the glow slides back.', words: 'thrust poke pierce impale lunge',
    code: ([c], d) => tipGlowCpp('stab', c, clamp(by(reachOf(20), d.size), 800, 16000), ms(600, d), ms(600, d)),
  },
  {
    id: 'stab_flood', name: 'Stab flood', group: 'hit', kb: 0.2, answers: 'stab', colours: [{ what: 'the flood', led: [255, 120, 0], setting: 'STAB_COLOR_ARG' }], dials: ['pace', 'strength'],
    description: 'A thrust floods the whole blade with a colour from the tip down.', words: 'thrust pierce impale lunge drain blood finishing',
    code: ([c], d) => `TransitionEffectL<TrConcat<TrWipeIn<${ms(200, d)}>, AlphaL<${c}, Int<${strong(30000, d)}>>, TrFade<${ms(800, d)}>>, EFFECT_STAB>`,
  },
  {
    id: 'force_wave', name: 'Force wave', group: 'hit', kb: 0.5, answers: 'force', colours: [{ what: 'the wave', led: [160, 200, 255] }], dials: ['pace', 'size'],
    description: 'The Force button sends a wide wave from the hilt to the tip.', words: 'force push pull button power jedi blast wave telekinesis',
    code: ([c], d) => `TransitionEffectL<TrWaveX<${c}, Int<${ms(1300, d)}>, Int<${clamp(4500 / d.size, 10, 300)}>, Int<${ms(800, d)}>, Int<0>>, EFFECT_FORCE>`,
  },
  {
    id: 'force_glow', name: 'Force glow', group: 'hit', kb: 0.7, answers: 'force', colours: [{ what: 'the glow', led: [160, 200, 255] }], dials: ['pace', 'strength'],
    description: 'The Force button makes the blade glow in another colour for a second and a half.', words: 'force button calm heal healing meditation power charge',
    code: ([c], d) => { const glow = `AlphaL<${c}, Int<${strong(27000, d)}>>`; return `TransitionEffectL<TrConcat<TrFade<${ms(350, d)}>, ${glow}, TrDelay<${ms(600, d)}>, ${glow}, TrFade<${ms(800, d)}>>, EFFECT_FORCE>`; },
  },

  // ---------------- while you hold it ----------------
  {
    id: 'lockup_spot', name: 'Lockup', group: 'hold', kb: 0, answers: 'lockup', colours: [{ what: 'the lockup', led: WHITE, setting: 'LOCKUP_COLOR_ARG' }], dials: ['pace'],
    description: 'A held glow where the blades meet, wider the harder you push. The usual lockup.', words: 'blades locked together push struggle duel press cross',
    code: ([c], d) => `ResponsiveLockupL<${c}, TrInstant, TrFade<${ms(300, d)}>>`,
  },
  {
    id: 'lockup_grind', name: 'Grinding lockup', group: 'hold', kb: 0.9, answers: 'lockup', colours: [{ what: 'the hot middle', led: WHITE, setting: 'LOCKUP_COLOR_ARG' }, { what: 'the glow around it', led: AMBER }], dials: ['size'],
    description: 'A lockup that grinds: a flickering hot spot inside a wider glow of another colour.', words: 'blades locked together sparks struggle duel intense flicker fight press', with: ['clash_sparks'],
    code: ([a, b], d) => `LockupTrL<Layers<AlphaL<${b}, Bump<${HIT}, Scale<NoisySoundLevel, Int<${wide(12000, d)}>, Int<${wide(22000, d)}>>>>, AlphaL<${a}, Bump<${HIT}, Scale<RandomF, Int<${wide(4500, d)}>, Int<${wide(10500, d)}>>>>>, TrInstant, TrFade<350>, SaberBase::LOCKUP_NORMAL>`,
  },
  {
    id: 'lockup_tremble', name: 'Trembling lockup', group: 'hold', kb: 0.5, answers: 'lockup', colours: [{ what: 'the lockup', led: WHITE, setting: 'LOCKUP_COLOR_ARG' }], dials: ['strength'],
    description: 'In a lockup the whole blade trembles in another colour.', words: 'blades locked together shake whole full strobe flicker',
    code: ([c], d) => `LockupTrL<AlphaL<${c}, Scale<RandomF, Int<${strong(3000, d)}>, Int<${strong(26000, d)}>>>, TrInstant, TrFade<300>, SaberBase::LOCKUP_NORMAL>`,
  },
  {
    id: 'drag_tip', name: 'Drag', group: 'hold', kb: 0, answers: 'drag', colours: [{ what: 'the glow', led: [255, 180, 60], setting: 'DRAG_COLOR_ARG' }], dials: ['size'],
    description: 'The tip glows while it is dragged along the ground.', words: 'dragging floor ground scrape scraping wall tip',
    code: ([c], d) => tipGlowCpp('drag', c, clamp(by(reachOf(5), d.size), 700, 16000)),
  },
  {
    id: 'drag_sparks', name: 'Drag sparks', group: 'hold', kb: 0.4, answers: 'drag', colours: [{ what: 'the glow', led: AMBER, setting: 'DRAG_COLOR_ARG' }, { what: 'the sparks', led: [255, 220, 150] }], dials: ['size'],
    description: 'Dragging the tip lights it and throws sparks up the blade.', words: 'dragging floor ground scrape scraping metal grinder wall maul',
    code: ([a, b], d) => { const reach = clamp(by(4500, d.size), 800, 16000); return `LockupTrL<Layers<AlphaL<${a}, SmoothStep<Int<${FULL - reach}>, Int<${reach}>>>, AlphaL<${b}, Mult<SparkleF<1000, 2600>, SmoothStep<Int<${FULL - Math.min(28000, reach * 3)}>, Int<9000>>>>>, TrInstant, TrFade<300>, SaberBase::LOCKUP_DRAG>`; },
  },
  {
    id: 'melt', name: 'Melt', group: 'hold', kb: 0.7, answers: 'melt', colours: [{ what: 'the cooler end', led: [255, 0, 0] }, { what: 'the hotter end', led: [255, 140, 0], setting: 'STAB_COLOR_ARG' }], dials: ['size'],
    description: 'The tip heats up as you cut through a door, hotter as you turn the hilt.', words: 'cut cutting door metal molten blast door burn through weld welding qui-gon',
    code: ([a, b], d) => `ResponsiveMeltL<Mix<TwistAngle<>, ${b}, ${a}>, TrWipeIn<600>, TrWipe<600>, Int<4000>, Int<10000>, Int<${FULL - clamp(by(5500, d.size), 800, 16000)}>>`,
  },
  {
    id: 'lightning', name: 'Lightning block', group: 'hold', kb: 0, answers: 'lightning', colours: [{ what: 'the lightning', led: [160, 200, 255], setting: 'LB_COLOR_ARG' }], dials: [],
    description: 'Crackles wander along the blade while it blocks Force lightning. The usual one.', words: 'sidious palpatine emperor dooku electricity block catch',
    code: ([c]) => `ResponsiveLightningBlockL<${c}>`,
  },
  {
    id: 'lightning_storm', name: 'Lightning storm', group: 'hold', kb: 1.2, answers: 'lightning', colours: [{ what: 'the lightning', led: [160, 200, 255], setting: 'LB_COLOR_ARG' }, { what: 'the glow under it', led: [70, 0, 255] }], dials: ['size'],
    description: 'Blocking lightning covers the blade in arcs that jump over a second colour.', words: 'sidious palpatine emperor dooku electricity storm block catch intense',
    code: ([a, b], d) => `LockupTrL<Layers<AlphaL<${b}, Scale<NoisySoundLevel, Int<6000>, Int<24000>>>, AlphaL<${a}, LayerFunctions<Bump<RandomF, Int<${wide(6500, d)}>>, Bump<RandomF, Int<${wide(4500, d)}>>, Bump<RandomF, Int<${wide(3000, d)}>>>>>, TrFade<80>, TrFade<250>, SaberBase::LOCKUP_LIGHTNING_BLOCK>`,
  },

  // ---------------- switching on and off ----------------
  {
    id: 'wipe', name: 'Wipe', group: 'power', kb: 0, answers: 'ignition', colours: [], dials: ['pace'],
    description: 'Lights from the hilt to the tip and goes out from the tip back down. The usual way.', words: 'normal standard ignite extend shrink shrinks slide snap slow fast',
    code: (_c, d) => power(`TrWipeX<${times(d)[0]}>`, `TrWipeInX<${times(d)[1]}>`),
  },
  {
    id: 'spark_tip', name: 'Spark tip', group: 'power', kb: 1.3, answers: 'ignition', colours: [{ what: 'the spark on the way out', led: WHITE, setting: 'IGNITION_COLOR_ARG' }, { what: 'the spark on the way back', led: WHITE, setting: 'RETRACTION_COLOR_ARG' }], dials: ['pace'],
    description: 'A bright spark leads the blade out and home again.', words: 'ignite fuse comet racing leading edge fire cap',
    code: ([a, b], d) => power(`TrWipeSparkTipX<${a}, ${times(d)[0]}>`, `TrWipeInSparkTipX<${b}, ${times(d)[1]}>`),
  },
  {
    id: 'from_middle', name: 'From the middle', group: 'power', kb: 1, answers: 'ignition', colours: [], dials: ['pace'],
    description: 'Opens from the middle toward both ends, and closes back to the middle.', words: 'centre center unfold both ends open split',
    code: (_c, d) => power(`TrCenterWipeX<${times(d)[0]}>`, `TrCenterWipeInX<${times(d)[1]}>`),
  },
  {
    id: 'fade', name: 'Fade', group: 'power', kb: 0.6, answers: 'ignition', colours: [], dials: ['pace'],
    description: 'The whole blade fades up and down at once.', words: 'soft gentle dim appear ghost materialise slow',
    code: (_c, d) => power(`TrFadeX<${times(d)[0]}>`, `TrFadeX<${times(d)[1]}>`),
  },
  {
    id: 'stutter', name: 'Stutter', group: 'power', kb: 1.9, answers: 'ignition', colours: [], dials: ['pace'],
    description: 'The blade lights, cuts out twice before it holds, and stutters again on the way out.', words: 'broken faulty sputter sputtering damaged old rusty glitch unstable failing kylo cough', with: ['cracks', 'dips'],
    code: (_c, d) => {
      const dark = (v: number) => `AlphaL<Black, Int<${v}>>`; const [on, off] = times(d);
      return power(`TrConcat<TrWipeX<${on}>, ${dark(0)}, TrDelay<70>, ${dark(28000)}, TrDelay<60>, ${dark(3000)}, TrDelay<110>, ${dark(31000)}, TrDelay<80>>`, `TrConcat<TrDelay<60>, ${dark(28000)}, TrDelay<60>, ${dark(4000)}, TrDelay<90>, ${dark(24000)}, TrDelay<50>, ${dark(0)}, TrWipeInX<${off}>>`);
    },
  },
  {
    id: 'ignition_flash', name: 'Ignition flash', group: 'power', kb: 0.6, colours: [{ what: 'the flash', led: WHITE, setting: 'IGNITION_COLOR_ARG' }], dials: ['pace', 'strength'],
    description: 'The blade comes out in a bright colour that settles into its own. Goes with any ignition.', words: 'power up burst bright hot ignite settle overcharge',
    code: ([c], d) => `TransitionEffectL<TrConcat<TrInstant, AlphaL<${c}, Int<${strong(30000, d)}>>, TrDelayX<IgnitionTime<300>>, AlphaL<${c}, Int<${strong(30000, d)}>>, TrFade<${ms(700, d)}>>, EFFECT_IGNITION>`,
  },
  {
    id: 'hot_hilt', name: 'Hot hilt', group: 'power', kb: 0.4, colours: [{ what: 'the glow', led: AMBER }], dials: ['pace', 'size'],
    description: 'On ignition the hilt end glows hot and cools over two seconds. Goes with any ignition.', words: 'power up emitter burst heat cool exhaust ignite base',
    code: ([c], d) => `TransitionEffectL<TrConcat<TrInstant, ${hiltGlow(c, 7000, d)}, TrFade<${ms(2000, d)}>>, EFFECT_IGNITION>`,
  },

  // ---------------- before it lights ----------------
  {
    id: 'charge_up', name: 'Charge up', group: 'preon', kb: 0.7, answers: 'preon', colours: [CHARGE], dials: ['strength'],
    description: 'Light creeps up the whole blade, snaps back into the hilt, and then the blade lights.', words: 'charging power up energy build building wind winding windup fill filling capacitor preon pre-on before lights ignites ignition',
    code: ([c], d) => `TransitionEffectL<TrConcat<TrWipeX<${ofPreon(0.85)}>, AlphaL<${c}, Int<${strong(FULL, d)}>>, TrWipeInX<${ofPreon(0.15)}>>, EFFECT_PREON>`,
  },
  {
    id: 'hilt_glow', name: 'Hilt glow', group: 'preon', kb: 0.7, answers: 'preon', colours: [CHARGE], dials: ['size'],
    description: 'The hilt end warms up slowly until the blade lights.', words: 'warm warming heat ember emitter crystal kyber waking wake idle calm preon pre-on before lights ignites ignition',
    code: ([c], d) => `TransitionEffectL<TrConcat<TrFadeX<${ofPreon(0.9)}>, ${hiltGlow(c, 6000, d)}, TrFadeX<${ofPreon(0.1)}>>, EFFECT_PREON>`,
  },
  {
    id: 'drawn_in', name: 'Drawn in', group: 'preon', kb: 1.2, answers: 'preon', colours: [CHARGE], dials: ['pace', 'size'],
    description: 'Streaks race from the tip down into the hilt, as if the saber were pulling power in.', words: 'gather gathering suck sucked inward absorb collect force converge streaks implode preon pre-on before lights ignites ignition',
    code: ([c], d) => `TransitionEffectL<TrConcat<TrFadeX<${ofPreon(0.2)}>, AlphaL<${c}, LayerFunctions<${([[90, 4200], [130, 3000], [170, 2400]] as const).map(([rpm, w]) => `Bump<Saw<Int<${clamp(by(rpm, d.pace), 1, 900)}>, Int<34000>, Int<-1500>>, Int<${wide(w, d)}>>`).join(', ')}>>, TrDelayX<${ofPreon(0.8)}>>, EFFECT_PREON>`,
  },
  {
    id: 'sputter', name: 'Sputter', group: 'preon', kb: 0.6, answers: 'preon', colours: [{ ...CHARGE, led: AMBER }], dials: ['pace', 'size'],
    description: 'Short tongues of light spit out of the hilt, like an engine that will not catch, until the blade does.', words: 'broken faulty cough coughing choke old rusty damaged unstable kylo engine start starting misfire preon pre-on before lights ignites ignition', with: ['stutter', 'cracks'],
    code: ([c], d) => `TransitionEffectL<TrConcat<TrInstant, AlphaL<${c}, SmoothStep<Scale<SlowNoise<Int<${clamp(by(9000, d.pace), 50, 20000)}>>, Int<-9000>, Int<${wide(15000, d)}>>, Int<-3000>>>, TrDelayX<${ofPreon(1)}>>, EFFECT_PREON>`,
  },
  {
    id: 'crackle', name: 'Crackle', group: 'preon', kb: 0.7, answers: 'preon', colours: [CHARGE], dials: ['pace', 'size'],
    description: 'Bright arcs jump about the dark blade until it lights.', words: 'electricity electric static sparks sparking lightning tesla zap arc arcing dark preon pre-on before lights ignites ignition', with: ['arcs'],
    code: ([c], d) => `TransitionEffectL<TrConcat<TrInstant, AlphaL<${c}, Mult<Bump<RandomF, Int<${wide(5000, d)}>>, IsLessThan<Int<14000>, SlowNoise<Int<${clamp(by(6000, d.pace), 50, 20000)}>>>>>, TrDelayX<${ofPreon(1)}>>, EFFECT_PREON>`,
  },
  {
    id: 'three_pulses', name: 'Three pulses', group: 'preon', kb: 1.3, answers: 'preon', colours: [CHARGE], dials: ['strength'],
    description: 'The whole blade swells three times, brighter each time, and lights on the last.', words: 'countdown count heartbeat beat throb pulse build 3 2 1 ready preon pre-on before lights ignites ignition',
    code: ([c], d) => { const lit = (v: number) => `AlphaL<${c}, Int<${strong(v, d)}>>`; const go = (s: number) => `TrFadeX<${ofPreon(s)}>`; return `TransitionEffectL<TrConcat<${go(0.15)}, ${lit(8000)}, ${go(0.15)}, ${NOTHING}, ${go(0.15)}, ${lit(18000)}, ${go(0.15)}, ${NOTHING}, ${go(0.3)}, ${lit(FULL)}, ${go(0.1)}>, EFFECT_PREON>`; },
  },

  // ---------------- after it goes out ----------------
  {
    id: 'cooling_hilt', name: 'Cooling hilt', group: 'postoff', kb: 0.7, answers: 'postoff', colours: [after('the glow', AMBER)], dials: ['size'],
    description: 'The hilt end is left glowing hot and cools to dark.', words: 'cool down cooldown heat metal molten emitter fade fading warm postoff post-off after off',
    code: ([c], d) => `TransitionEffectL<TrConcat<TrFadeX<${ofPostoff(0.08)}>, ${hiltGlow(c, 6000, d)}, TrFadeX<${ofPostoff(0.92)}>>, EFFECT_POSTOFF>`,
  },
  {
    id: 'dying_embers', name: 'Dying embers', group: 'postoff', kb: 0.6, answers: 'postoff', colours: [after('the embers', AMBER)], dials: ['strength'],
    description: 'Embers glint along the dark blade, fewer and fainter until none are left.', words: 'ember fire campfire ash ashes sparks cinders burnt out glitter twinkle postoff post-off after off', with: ['fire', 'embers'],
    code: ([c], d) => `TransitionEffectL<TrConcat<TrInstant, AlphaL<${c}, SparkleF<600, ${clamp(by(2600, d.strength), 200, 6000)}>>, TrFadeX<${ofPostoff(1)}>>, EFFECT_POSTOFF>`,
  },
  {
    id: 'gun_smoke', name: 'Gun smoke', group: 'postoff', kb: 1, answers: 'postoff', colours: [after('the smoke', [60, 66, 74])], dials: ['pace', 'size'],
    description: 'Faint wisps drift up the dark blade and thin out.', words: 'steam vapour vapor mist fog haze wisp drifting smoking barrel postoff post-off after off',
    code: ([c], d) => `TransitionEffectL<TrConcat<TrFadeX<${ofPostoff(0.15)}>, AlphaL<${c}, LayerFunctions<${([[38, 13000], [27, 9000]] as const).map(([rpm, w]) => `Bump<Saw<Int<${clamp(by(rpm, d.pace), 1, 900)}>, Int<-3000>, Int<36000>>, Int<${wide(w, d)}>>`).join(', ')}>>, TrFadeX<${ofPostoff(0.85)}>>, EFFECT_POSTOFF>`,
  },
  {
    id: 'last_gasp', name: 'Last gasp', group: 'postoff', kb: 1.3, answers: 'postoff', colours: [after('the light', AMBER)], dials: ['size'],
    description: 'The blade tries to come back three times, shorter each time, and gives up.', words: 'dying die sputter sputtering broken faulty unstable flicker relight gasp breath postoff post-off after off', with: ['stutter', 'sputter'],
    code: ([c], d) => { const wait = (s: number) => `TrDelayX<${ofPostoff(s)}>`; const out = `TrFadeX<${ofPostoff(0.16)}>`; return `TransitionEffectL<TrConcat<${wait(0.1)}, ${hiltGlow(c, 18000, d)}, ${out}, ${NOTHING}, ${wait(0.18)}, ${hiltGlow(c, 11000, d)}, ${out}, ${NOTHING}, ${wait(0.24)}, ${hiltGlow(c, 5000, d)}, ${out}>, EFFECT_POSTOFF>`; },
  },
];

/** Where each star sits, and how fast it twinkles. Not evenly, so they read as stars and not as a string of lights. */
const STARS: readonly (readonly [number, number])[] = [[2300, 520], [6900, 380], [10300, 640], [15900, 440], [20700, 580], [24100, 360], [30100, 540]];

/** The layer that switches the blade on and off. */
const power = (out: string, back: string) => `InOutTrL<${out}, ${back}>`;
/** How long that takes, which the owner can change on the saber. */
const times = (d: Dials): [string, string] => [`IgnitionTime<${ms(300, d)}>`, `RetractionTime<${ms(500, d)}>`];

const BY_ID = new Map(STYLE_PARTS.map((p) => [p.id, p]));
export const partById = (id: string): StylePart | null => BY_ID.get(id) ?? null;
/** The part an owner's or a model's name for it means: its id or its name, however it is written. */
export function partNamed(said: string): StylePart | null {
  const plain = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');
  return BY_ID.get(said) ?? STYLE_PARTS.find((p) => plain(p.id) === plain(said) || plain(p.name) === plain(said)) ?? null;
}

// ---------------- stacking ----------------

/** One part as it was picked. What is left out is as the part comes. */
export interface PartPick {
  part: string;
  /** Colours in the part's own order, each as ProffieOS code (Rgb<255,0,0>, Red). */
  colours?: readonly (string | null | undefined)[] | null;
  pace?: number | null; size?: number | null; strength?: number | null; at?: number | null;
  /** What the speed it moves at follows, where it has one (partCanFollow). */
  follows?: Follows | null;
  /** On a style that is there already: the number of the layer it takes the place of. */
  insteadOf?: number | null;
  /** The owner's name for the layer. */
  name?: string | null;
}

export interface PartStack {
  tree: Node;
  /** A name for each entry in Layers<>, the base first. */
  labels: string[];
  /** The flash the parts add to a plain style, in KB: a rough sum, since parts share code. */
  kb: number;
  /** What was done that nobody asked for in so many words. */
  notes: string[];
}

/** What a dial can be turned to, in percent. */
export const DIAL_RANGE: Record<Dial, readonly [number, number]> = { pace: [20, 400], size: [25, 400], strength: [10, 150], at: [0, 100] };

const dialsOf = (part: StylePart, pick: PartPick): Dials => {
  const one = (k: Dial, usual: number) => { const v = pick[k]; return typeof v === 'number' && Number.isFinite(v) ? clamp(v, ...DIAL_RANGE[k]) : usual; };
  return { pace: one('pace', 100), size: one('size', 100), strength: one('strength', 100), at: one('at', part.at ?? 50) };
};

/** The settings any part may use for a colour that has none of its own, in the order they are given out. */
const SPARE = ['ALT_COLOR_ARG', 'ALT_COLOR2_ARG', 'ALT_COLOR3_ARG'];

/** Which live settings a style has given out, and the colour of each. The saber keeps one colour for a setting. */
class Settings {
  private readonly held = new Map<number, string>();
  constructor(trees: readonly Node[] = []) { trees.forEach((t) => this.read(t)); }
  private read(n: Node): void {
    const arg = n.name === 'RgbArg' && n.args.length === 2 ? fixedNumber(n.args[0]) : null;
    if (arg !== null) this.held.set(arg, this.key(n.args[1]));
    n.args.forEach((a) => this.read(a));
  }
  private key(colour: Node): string { return colourHex(colour) ?? printStyle(colour); }
  /** A colour behind the first setting that is free for it, or written plainly when none is. */
  give(colour: string, wanted: string | undefined): string {
    const key = this.key(parseStyle(colour));
    for (const name of wanted ? [wanted, ...SPARE] : SPARE) {
      const arg = fixedNumber(parseStyle(name)); if (arg === null) continue;
      const has = this.held.get(arg);
      if (has !== undefined && has !== key) continue;
      // An "alt" setting that something else of the same colour uses is that thing's: sharing it would tie the two together.
      if (has !== undefined && name !== wanted) continue;
      this.held.set(arg, key);
      return `RgbArg<${name}, ${colour}>`;
    }
    return colour;
  }
}

const rgb = (c: Led) => `Rgb<${c.join(',')}>`;

/** One part's layer, with its colours behind live settings that `used` has free. */
function layerOf(part: StylePart, pick: PartPick, used: Settings): Node {
  const colours = part.colours.map((c, i) => used.give(pick.colours?.[i] || rgb(c.led), c.setting));
  const layer = parseStyle(part.code(colours, dialsOf(part, pick)));
  return (pick.follows && setSpeed(layer, { follows: pick.follows })) || layer;
}

/** One part as a layer to put on `tree`, as the style editor's Add does. */
export const partLayer = (part: StylePart, tree: Node | null = null, pick: Omit<PartPick, 'part'> = {}): Node => layerOf(part, { ...pick, part: part.id }, new Settings(tree ? [tree] : []));

/** Whether a part moves at a speed, which can then follow the blade's angle or the swing. */
export const partCanFollow = (part: StylePart): boolean => hasSpeed(partLayer(part));

/** What every style answers unless it is asked to be bare: the effects of our own library's styles, in their order. */
const USUAL: readonly { part: string; event: PartEvent }[] = [
  { part: 'blast_ring', event: 'blast' }, { part: 'clash_spot', event: 'clash' }, { part: 'lockup_spot', event: 'lockup' },
  { part: 'lightning', event: 'lightning' }, { part: 'drag_tip', event: 'drag' }, { part: 'stab_tip', event: 'stab' },
];

const MAX_PARTS = 24;

type Picked = { part: StylePart; pick: PartPick };
/** The picks as parts, or what is wrong with them. */
function readPicks(picks: readonly PartPick[]): Picked[] | { error: string } {
  if (!picks.length) return { error: 'No parts were picked.' };
  if (picks.length > MAX_PARTS) return { error: `That is ${picks.length} parts. At most ${MAX_PARTS} fit in a style.` };
  const out: Picked[] = [];
  for (const pick of picks) {
    const part = partNamed(pick.part);
    if (!part) return { error: `There is no part called "${pick.part.slice(0, 40)}".` };
    if ((pick.colours?.length ?? 0) > part.colours.length) return { error: `${part.name} takes ${part.colours.length === 0 ? 'no colours' : part.colours.length === 1 ? 'one colour' : `${part.colours.length} colours`}, and was given ${pick.colours!.length}.` };
    for (const c of pick.colours ?? []) {
      if (!c) continue;
      let hex: string | null = null;
      try { hex = colourHex(parseStyle(c)); } catch { /* said below */ }
      if (!hex) return { error: `"${c.slice(0, 40)}" is not a plain colour. ${part.name} takes one as #rrggbb.` };
    }
    out.push({ part, pick });
  }
  const bases = out.filter((p) => p.part.group === 'base');
  if (bases.length > 1) return { error: `A style has one base, and ${bases.map((b) => b.part.name).join(' and ')} are both bases. Pick one, and paint the rest over it with parts that are layers.` };
  const ways = out.filter((p) => p.part.answers === 'ignition');
  if (ways.length > 1) return { error: `A blade lights in one way, and ${ways.map((b) => b.part.name).join(' and ')} are both ignitions. Pick one.` };
  return out;
}

/** The order that works, whatever order they were picked in: within a group, the picker's own. */
const inOrder = (parts: readonly Picked[]): Picked[] => parts.map((p, i) => ({ p, i })).sort((a, b) => place(a.p.part) - place(b.p.part) || a.i - b.i).map(({ p }) => p);
/** What a layer has to answer to be seen on a blade that is off: these go above the ignition, which hides whatever is under it then. */
const WHILE_OFF: readonly (PartEvent | null)[] = ['preon', 'postoff'];
const showsOff = (answers: PartEvent | null | undefined) => WHILE_OFF.includes(answers ?? null);
/** The ignition goes over everything that shows on a lit blade, and under what shows on a dark one. */
const place = (p: StylePart) => (showsOff(p.answers) ? RANK.length + RANK.indexOf(p.group) : p.answers === 'ignition' ? RANK.length : RANK.indexOf(p.group));

/** Dials that were turned on a part that has none of the kind: said, since nothing came of it. */
const lost = (parts: readonly Picked[]): string[] => parts.flatMap(({ part, pick }) => {
  const none = (Object.keys(DIAL_RANGE) as Dial[]).filter((k) => typeof pick[k] === 'number' && pick[k] !== 100 && !part.dials.includes(k));
  return [
    ...(none.length ? [`${part.name} has no ${none.join(' or ')} to set, so that was left out.`] : []),
    ...(pick.follows && !partCanFollow(part) ? [`${part.name} does not move at a speed, so nothing in it follows the saber.`] : []),
  ];
});

const labelOf = ({ part, pick }: Picked) => pick.name?.trim() || part.name;
const sumKb = (parts: readonly StylePart[]) => Math.round(parts.reduce((n, p) => n + p.kb, 0) * 10) / 10;

/** A whole style from parts. `bare`: without the usual answers to a clash, a blaster shot and so on. */
export function stackParts(picks: readonly PartPick[], bare = false): PartStack | { error: string } {
  const read = readPicks(picks); if ('error' in read) return read;
  const chosen = read.slice(); const notes = lost(read);
  const add = (id: string) => chosen.push({ part: BY_ID.get(id)!, pick: { part: id } });
  if (!chosen.some((p) => p.part.group === 'base')) { add('steady'); notes.push('No base was picked, so the blade is one steady colour.'); }
  if (!bare) {
    const missing = USUAL.filter((u) => !chosen.some((p) => p.part.answers === u.event));
    missing.forEach((u) => add(u.part));
    if (missing.length) notes.push(`Added the usual ${missing.map((u) => BY_ID.get(u.part)!.name.toLowerCase()).join(', ')}.`);
  }
  if (!chosen.some((p) => p.part.answers === 'ignition')) add('wipe');
  const stack = inOrder(chosen); const used = new Settings();
  const tree: Node = { name: 'Layers', args: stack.map((p) => layerOf(p.part, p.pick, used)) };
  const ahead = retractsAhead(tree);
  if (ahead) { tree.args[ahead.at] = retractWithSound(tree.args[ahead.at]); notes.push('The blade goes out for as long as the font\'s retraction sound, so the light after it follows straight on.'); }
  return { tree, labels: stack.map(labelOf), kb: sumKb(stack.map((p) => p.part)), notes };
}

const LOCKUPS: Record<string, PartEvent> = { LOCKUP_NORMAL: 'lockup', LOCKUP_DRAG: 'drag', LOCKUP_MELT: 'melt', LOCKUP_LIGHTNING_BLOCK: 'lightning' };
const EFFECTS_OF: Record<string, PartEvent> = { EFFECT_CLASH: 'clash', EFFECT_BLAST: 'blast', EFFECT_STAB: 'stab', EFFECT_FORCE: 'force', EFFECT_PREON: 'preon', EFFECT_POSTOFF: 'postoff' };
/** Templates that answer one thing without naming it. */
const BY_NAME: readonly [RegExp, PartEvent][] = [[/^InOut(Tr|Helper)/, 'ignition'], [/^ResponsiveLockupL$|^LockupL?$/, 'lockup'], [/^ResponsiveDragL$/, 'drag'], [/^ResponsiveMeltL$/, 'melt'], [/^ResponsiveLightningBlockL$/, 'lightning'], [/^ResponsiveStabL$/, 'stab'], [/^(ResponsiveClashL|SimpleClashL?|LocalizedClashL?)$/, 'clash'], [/^(BlastL?|ResponsiveBlast(Wave|Fade)?L)$/, 'blast']];

/** What a layer answers, one of ours or anyone's: null for one that is always there or follows a movement. */
export function layerAnswers(n: Node): PartEvent | null {
  // A name in full comes first: ResponsiveBlastWaveL<.., EFFECT_CLASH> is a clash.
  const named = (function scan(x: Node): PartEvent | null {
    const plain = x.name.replace(/^SaberBase::/, '');
    if (Object.hasOwn(LOCKUPS, plain)) return LOCKUPS[plain];
    if (Object.hasOwn(EFFECTS_OF, plain)) return EFFECTS_OF[plain];
    for (const a of x.args) { const f = scan(a); if (f) return f; }
    return null;
  })(n);
  if (named && !/^InOut/.test(n.name)) return named;
  return BY_NAME.find(([r]) => r.test(n.name))?.[1] ?? null;
}

/** Where the layer is that switches the blade on and off, or -1. Of two, the upper one decides what is seen. */
export const ignitionAt = (tree: Node): number => (tree.name === 'Layers' ? tree.args.reduce((at, l, i) => (i > 0 && layerAnswers(l) === 'ignition' ? i : at), -1) : -1);

/**
 * The layers for before ignition or after retraction that sit under the ignition, by their place in the stack. The blade is
 * off when they play, and the ignition paints an off blade black, so nobody would ever see them.
 */
export function hiddenByIgnition(tree: Node): { at: number; answers: 'preon' | 'postoff' }[] {
  const lit = ignitionAt(tree);
  return lit < 0 ? [] : tree.args.slice(0, lit).flatMap((l, at) => { const a = at ? layerAnswers(l) : null; return a === 'preon' || a === 'postoff' ? [{ at, answers: a }] : []; });
}

/** The set times in the layer that switches the blade off, in ms. A RetractionTime of 0 is as long as the sound. */
const retractionTimes = (ignition: Node): number[] => {
  const named = (function find(n: Node): number[] { return n.name === 'RetractionTime' ? [n.args[0] ? fixedNumber(n.args[0]) ?? 0 : 0] : n.args.flatMap(find); })(ignition);
  if (named.length) return named;
  const out = ignition.name === 'InOutTrL' ? trView(ignition.args[1]) : null;
  return out?.ms && CATALOGUE[out.base + 'X'] ? [out.ms] : [];
};

/**
 * A style whose blade is out before its light for after retraction can start: where its ignition is, and the ms the blade
 * takes to go out. ProffieOS raises EFFECT_POSTOFF when the font's retraction sound ends, often a second or more after
 * the saber is switched off, and the blade is dark in between. Null when there is nothing to put right.
 */
export function retractsAhead(tree: Node): { at: number; ms: number } | null {
  const at = ignitionAt(tree);
  if (at < 0 || !tree.args.some((l, i) => i > at && layerAnswers(l) === 'postoff')) return null;
  const ms = Math.max(0, ...retractionTimes(tree.args[at]));
  return ms > 0 ? { at, ms } : null;
}

/** The layer that switches the blade on and off, going out for as long as the font's retraction sound. */
export function retractWithSound(ignition: Node): Node {
  const swap = (n: Node): Node => (n.name === 'RetractionTime' ? { name: n.name, args: [{ name: '0', args: [] }] } : { ...n, args: n.args.map(swap) });
  const swapped = swap(ignition); const out = ignition.name === 'InOutTrL' ? trView(ignition.args[1]) : null;
  if (!out?.ms || out.live || !retractionTimes(ignition).length) return swapped;
  return { ...swapped, args: swapped.args.map((a, i) => (i === 1 ? trNode({ ...out, live: 'retraction', ms: 0 }, { ...out, live: 'retraction' }) : cloneNode(a))) };
}

/**
 * Parts put on a style that is there already, ours or anyone's. A base or an ignition takes the old one's place, and the
 * rest go in as layers: under whatever answers a hit or a hold, or on top when they do that themselves, and over the
 * ignition when they show on a blade that is off. `replace`: take
 * out the layers that answer what a new part answers. A part with `insteadOf` goes where that layer was.
 */
export function addParts(tree: Node, labels: readonly (string | null)[], picks: readonly PartPick[], replace = false): (Omit<PartStack, 'labels'> & { labels: (string | null)[] }) | { error: string } {
  const read = readPicks(picks); if ('error' in read) return read;
  const from = tree.name === 'Layers' ? tree.args : [tree];
  let layers = from.map((node, i) => ({ node, label: tree.name === 'Layers' ? labels[i] ?? null : null, answers: i ? layerAnswers(node) : null }));
  const notes = lost(read); const stack = inOrder(read);
  // Whatever a part takes the place of is emptied first, and so gives its live settings back for the part to use.
  const spots = new Map<Picked, (typeof layers)[number]>(); const switchAt = ignitionAt({ name: 'Layers', args: from });
  for (const p of stack) {
    const n = p.pick.insteadOf; if (n === null || n === undefined || p.part.answers === 'ignition') continue;
    const old = layers[n];
    if (!old) return { error: `There is no layer ${n}: the style has ${layers.length}, numbered from 0.` };
    if ((n === 0) !== (p.part.group === 'base')) return { error: n === 0 ? `Layer 0 is the base, and ${p.part.name} is not a base.` : `${p.part.name} is a base, and takes the place of layer 0 only.` };
    if (old.answers === 'ignition') return { error: `Layer ${n} switches the blade on and off. Only another ignition can take its place.` };
    if (n && switchAt > 0 && n > switchAt !== showsOff(p.part.answers)) return { error: showsOff(p.part.answers) ? `${p.part.name} shows while the blade is off, and layer ${n} is under the ignition, which hides it then. Leave out instead_of: it goes above the ignition.` : `Layer ${n} is above the ignition, for a blade that is off. ${p.part.name} belongs under it, so leave out instead_of.` };
    if ([...spots.values()].includes(old)) return { error: `Two parts cannot both take the place of layer ${n}.` };
    if (n) { notes.push(`${p.part.name} took the place of layer ${n}, ${old.label ?? old.node.name}.`); old.node = { name: 'Black', args: [] }; old.answers = null; spots.set(p, old); }
  }
  if (replace) {
    const events = new Set(stack.map((p) => p.part.answers).filter((e) => e && e !== 'ignition'));
    const gone = layers.filter((l, i) => i && l.answers && events.has(l.answers));
    if (gone.length) notes.push(`Took out ${gone.map((l) => l.label ?? l.node.name).join(', ')}.`);
    layers = layers.filter((l) => !gone.includes(l));
  }
  // What is replaced gives its settings back, so the new base gets the setting that the old one had.
  const base = stack.find((p) => p.part.group === 'base'); const way = stack.find((p) => p.part.answers === 'ignition');
  if (base) { layers[0] = { node: { name: 'Black', args: [] }, label: null, answers: null }; notes.push('The base was replaced.'); }
  // The new ignition goes where the old one was, or under the first layer that has to stay above it.
  const lit = layers.findIndex((l, i) => i > 0 && l.answers === 'ignition'); const off = layers.findIndex((l, i) => i > 0 && showsOff(l.answers));
  const wayAt = lit >= 0 ? layers[lit + 1] : layers[off];
  if (way) layers = layers.filter((l) => l.answers !== 'ignition');
  const used = new Settings(layers.map((l) => l.node));
  for (const p of stack) {
    const made = { node: layerOf(p.part, p.pick, used), label: labelOf(p), answers: p.part.answers ?? null };
    if (p === base) { layers[0] = made; continue; }
    if (p === way) { const next = wayAt ? layers.indexOf(wayAt) : -1; layers.splice(next < 0 ? layers.length : next, 0, made); continue; }
    const spot = spots.get(p); if (spot) { layers[layers.indexOf(spot)] = made; continue; }
    if (showsOff(p.part.answers)) { layers.push(made); continue; }
    const last = layers.findIndex((l, i) => i > 0 && l.answers === 'ignition'); const end = last < 0 ? layers.length : last;
    const quiet = RANK.indexOf(p.part.group) < RANK.indexOf('hit');
    const first = quiet ? layers.findIndex((l, i) => i > 0 && l.answers !== null) : -1;
    layers.splice(first < 0 ? end : first, 0, made);
  }
  return { tree: { name: 'Layers', args: layers.map((l) => l.node) }, labels: layers.map((l) => l.label), kb: sumKb(stack.map((p) => p.part)), notes };
}

/** What a live setting is called where the owner changes it. */
export const settingName = (setting: string): string => { const n = fixedNumber(parseStyle(setting)); return n === null ? setting : argInfo(n).name; };
