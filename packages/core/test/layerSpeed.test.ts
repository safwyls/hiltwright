// How fast a layer moves (layerSpeed.ts), and what is different between two versions of a style (layerList.ts): on any
// style's code, not only on what our own parts write.

import { describe, expect, it } from 'vitest';
import { compareLayers, changeWords, layerSketch, type LayerStack } from '../src/layerList';
import { hasSpeed, setSpeed, speedFollows, type SpeedChange } from '../src/layerSpeed';
import { LIBRARY_LOOKS } from '../src/lookLibrary';
import { checkStyle } from '../src/styleCheck';
import { libraryTree } from '../src/styleLibrary';
import { parseStyle, printStyle } from '../src/styleTree';

const flat = (s: string) => s.replace(/\s+/g, '');
const set = (code: string, to: SpeedChange) => { const n = setSpeed(parseStyle(code), to); return n && flat(printStyle(n)); };

describe('the speed of a layer', () => {
  it('is found where each template keeps it, and scaled there', () => {
    expect(set('AlphaL<Black,Bump<Saw<Int<64>,Int<-9000>,Int<42000>>,Int<20800>>>', { percent: 50 })).toBe('AlphaL<Black,Bump<Saw<Int<32>,Int<-9000>,Int<42000>>,Int<20800>>>');
    expect(set('StripesX<Int<3000>,Int<-900>,Red,Blue>', { percent: 200 })).toBe('StripesX<Int<3000>,Int<-1800>,Red,Blue>');
    expect(set('Mix<Sin<Int<20>>,Red,Blue>', { percent: 200 })).toBe('Mix<Sin<Int<40>>,Red,Blue>');
    expect(set('AlphaL<Red,SlowNoise<Int<3>>>', { percent: 20 })).toBe('AlphaL<Red,SlowNoise<Int<1>>>'); // slower, never stopped
    expect(set('Layers<AlphaL<Red,Bump<Saw<Int<10>>>>,AlphaL<Red,Bump<Saw<Int<30>>>>>', { percent: 200 })).toBe('Layers<AlphaL<Red,Bump<Saw<Int<20>>>>,AlphaL<Red,Bump<Saw<Int<60>>>>>');
  });

  it('follows the saber, goes back to one speed, and is the same on a level or a still blade', () => {
    const saw = (speed: string) => `Bump<Saw<${speed}>>`;
    expect(set(saw('Int<64>'), { follows: 'raise' })).toBe(saw('Scale<BladeAngle<>,Int<16>,Int<112>>'));
    expect(set(saw('Int<64>'), { follows: 'lower' })).toBe(saw('Scale<BladeAngle<>,Int<112>,Int<16>>'));
    expect(set(saw('Int<64>'), { follows: 'swing', percent: 50 })).toBe(saw('Scale<SwingSpeed<450>,Int<32>,Int<160>>'));
    for (const follows of ['raise', 'lower', 'swing'] as const) {
      const on = set(saw('Int<64>'), { follows })!;
      expect(set(on, { follows: 'none' })).toBe(saw('Int<64>'));
      expect(set(on, { follows: 'raise' }), 'one takes the place of the other').toBe(set(saw('Int<64>'), { follows: 'raise' }));
      expect(speedFollows(parseStyle(on))).toBe(follows === 'swing' ? 'swing' : 'angle');
    }
    // Slower, and still following.
    expect(set(saw('Scale<BladeAngle<>,Int<16>,Int<112>>'), { percent: 50 })).toBe(saw('Scale<BladeAngle<>,Int<8>,Int<56>>'));
    expect(speedFollows(parseStyle(saw('Int<64>')))).toBeNull();
  });

  it('may waver by itself, or run downhill, and still follow', () => {
    const cracks = 'StripesX<Int<3000>,Scale<SlowNoise<Int<2500>>,Int<-1000>,Int<-3000>>,Red,Black>';
    const on = set(cracks, { follows: 'raise' })!;
    expect(on).toBe('StripesX<Int<3000>,Scale<BladeAngle<>,Scale<SlowNoise<Int<2500>>,Int<-250>,Int<-750>>,Scale<SlowNoise<Int<2500>>,Int<-1750>,Int<-5250>>>,Red,Black>');
    expect(set(on, { follows: 'none' })).toBe(cracks);
    // Two ends that cancel out have no speed between them to keep.
    expect(set('StripesX<Int<3000>,Scale<BladeAngle<>,Int<-1200>,Int<1200>>,Red,Blue>', { follows: 'none' })).toBe('StripesX<Int<3000>,Int<-1200>,Red,Blue>');
  });

  it('is a function where the template took a bare number, and sound code either way', () => {
    const on = set('Stripes<3000,-900,Red,Blue>', { follows: 'raise' })!;
    expect(on).toBe('StripesX<Int<3000>,Scale<BladeAngle<>,Int<-225>,Int<-1575>>,Red,Blue>');
    for (const l of LIBRARY_LOOKS) {
      const tree = libraryTree(l); const next = setSpeed(tree, { follows: 'swing' });
      if (next) expect(checkStyle(next), l.id).toEqual(checkStyle(tree));
    }
  });

  it('is not there in a layer that has none, and a live setting is left to its owner', () => {
    for (const code of ['Red', 'AlphaL<White,SwingSpeed<400>>', 'ResponsiveClashL<White>', 'Bump<Saw<IntArg<STYLE_OPTION_ARG,60>>>', 'Bump<Saw<BladeAngle<>>>']) { expect(set(code, { percent: 200, follows: 'raise' }), code).toBeNull(); expect(hasSpeed(parseStyle(code)), code).toBe(false); }
  });
});

describe('two versions of a style', () => {
  const END = 'InOutTrL<TrWipe<300>,TrWipeIn<500>>';
  const stack = (layers: string[], labels: (string | null)[] = []): LayerStack => ({ tree: parseStyle(`Layers<${[...layers, END].join(',')}>`), labels });
  const GLOW = 'AlphaL<White,SwingSpeed<400>>'; const SPOT = 'AlphaL<Black,Bump<Saw<Int<60>>>>'; const HIT = 'ResponsiveClashL<White>';
  const was = stack(['Red', SPOT, GLOW, HIT], ['Base', 'Streak', 'Glow', null, 'Power']);
  const is = (now: LayerStack) => { const c = compareLayers(was, now); return [c.changed, c.added, c.gone, c.same]; };

  it('are told apart layer by layer', () => {
    expect(is(stack(['Red', SPOT, GLOW, HIT]))).toEqual([[], [], [], 5]);
    expect(is(stack(['Red', SPOT.replace('60', '90'), GLOW, HIT]))).toEqual([[1], [], [], 4]);
    expect(is(stack(['Red', SPOT, HIT]))).toEqual([[], [], [2], 4]);
    expect(is(stack(['Red', SPOT, GLOW, 'AlphaL<Blue,Bump<Int<9000>>>', HIT]))).toEqual([[], [3], [], 5]);
    // One changed and one new, one job done another way, and a layer that only moved.
    expect(is(stack(['Red', SPOT.replace('60', '90'), GLOW, 'AlphaL<Blue,Bump<Int<9000>>>', HIT]))).toEqual([[1], [3], [], 4]);
    expect(is(stack(['Red', SPOT, 'SimpleClashL<White,40>']))).toEqual([[2], [], [2], 3]);
    expect(is(stack(['Red', GLOW, SPOT, HIT]))).toEqual([[], [], [], 5]);
    expect(compareLayers(was, stack(['Blue', SPOT, HIT])).from).toEqual([0, 1, 3, 4]);
    expect(is(stack(['Red', SPOT, 'AlphaL<Blue,Int<9000>>', GLOW.replace('400', '200'), HIT], ['Base', 'Streak', 'Wash', 'Glow']))).toEqual([[3], [2], [], 4]);
  });

  it('are put in words by name, colour and job', () => {
    const now = stack(['Red', SPOT.replace('60', '90'), HIT], ['Base', 'Streak']);
    expect(changeWords(was, now, compareLayers(was, now))).toBe('Next to the style in the editor. Changed: 1 Streak (black, runs along the blade). Taken out: 2 Glow (#ffffff, answers the swing). The other 3 layers are exactly as before.');
    expect(changeWords(was, was, compareLayers(was, was))).toBe('No layer is different from the style in the editor.');
    const turned = stack(['Red', GLOW, SPOT, HIT]);
    expect(changeWords(was, turned, compareLayers(was, turned))).toBe('Next to the style in the editor. The layers are in another order. The other 5 layers are exactly as before.');
  });

  it('says what a layer is when it has no name', () => {
    const say = (code: string) => layerSketch(parseStyle(code));
    expect(say('Red')).toBe('#ff0000'); expect(say(HIT)).toBe('#ffffff, clash'); expect(say(END)).toBe('ignition and retraction');
    expect(say('AlphaL<White,TwistAngle<>>')).toBe('#ffffff, answers a twist'); expect(say('AlphaL<White,BladeAngle<>>')).toBe('#ffffff, answers the blade\'s angle');
    expect(say('AlphaL<White,Bump<Int<9000>>>')).toBe('#ffffff, on part of the blade');
    expect(say('StripesX<Int<3000>,Scale<SwingSpeed<450>,Int<-500>,Int<-900>>,Red,Blue>')).toBe('#ff0000, bands that run along the blade at a speed that follows the swing');
  });
});
