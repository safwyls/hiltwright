// How a font is measured to sound (fontSound.ts), on sounds made here whose pitch, noise and loudness are known, and how
// an owner's words find a font by it.

import { describe, expect, it } from 'vitest';
import { findFonts, fontVoice, measureFont, readWav, soundFilesOf, soundFit, soundWishes, soundWords, type SoundFacts } from '../src/fontSound';

type Wave = (t: number, i: number) => number;
/** A wav file of `seconds` of a wave. `bits`: 32 is floating point. `extra`: a chunk before the sound, as some editors write. */
function wav(wave: Wave, o: { seconds?: number; rate?: number; bits?: 8 | 16 | 24 | 32; channels?: number; extra?: number; extensible?: boolean } = {}): Uint8Array {
  const { seconds = 2, rate = 44100, bits = 16, channels = 1, extra = 0, extensible = false } = o;
  const frames = Math.round(seconds * rate); const wide = bits / 8; const size = frames * channels * wide; const fmt = extensible ? 40 : 16;
  const head = 12 + 8 + fmt + (extra ? 8 + extra : 0) + 8;
  const buf = new Uint8Array(head + size); const dv = new DataView(buf.buffer);
  const tag = (at: number, s: string) => { for (let i = 0; i < 4; i++) buf[at + i] = s.charCodeAt(i); };
  tag(0, 'RIFF'); dv.setUint32(4, buf.length - 8, true); tag(8, 'WAVE'); tag(12, 'fmt '); dv.setUint32(16, fmt, true);
  const format = bits === 32 ? 3 : 1;
  dv.setUint16(20, extensible ? 0xfffe : format, true); dv.setUint16(22, channels, true); dv.setUint32(24, rate, true);
  dv.setUint32(28, rate * channels * wide, true); dv.setUint16(32, channels * wide, true); dv.setUint16(34, bits, true);
  if (extensible) dv.setUint16(44, format, true);
  let at = 20 + fmt;
  if (extra) { tag(at, 'LIST'); dv.setUint32(at + 4, extra, true); at += 8 + extra; }
  tag(at, 'data'); dv.setUint32(at + 4, size, true); at += 8;
  for (let i = 0; i < frames; i++) {
    const v = Math.max(-1, Math.min(1, wave(i / rate, i)));
    for (let c = 0; c < channels; c++, at += wide) {
      if (bits === 8) buf[at] = Math.round(v * 127) + 128;
      else if (bits === 16) dv.setInt16(at, Math.round(v * 32767), true);
      else if (bits === 24) { const n = Math.round(v * 8388607); buf[at] = n & 255; buf[at + 1] = (n >> 8) & 255; buf[at + 2] = (n >> 16) & 255; } else dv.setFloat32(at, v, true);
    }
  }
  return buf;
}
const tone = (hz: number, loud = 0.3): Wave => (t) => loud * Math.sin(2 * Math.PI * hz * t);
/** The same noise every time. */
const hiss = (loud = 0.3): Wave => { let s = 12345; return () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return loud * ((s / 0x3fffffff) - 1); }; };
const both = (...w: Wave[]): Wave => (t, i) => w.reduce((n, f) => n + f(t, i), 0);
const measure = (hum: Wave, clash: Wave = tone(800, 0.6), seconds = 1.5) => measureFont({ hum: [wav(hum)], clash: [wav(clash, { seconds: 0.5 })], ignition: [wav(tone(200), { seconds })] })!;

describe('a wav', () => {
  it('is read the same whatever it was saved as', () => {
    const plain = readWav(wav(tone(440)))!;
    expect(plain.rate).toBe(44100); expect(plain.samples).toHaveLength(88200);
    for (const o of [{ bits: 8 as const }, { bits: 24 as const }, { bits: 32 as const }, { channels: 2 }, { extra: 26 }, { extensible: true }]) {
      const c = readWav(wav(tone(440), o))!;
      expect(c.samples, JSON.stringify(o)).toHaveLength(88200);
      for (const i of [10, 25, 1000, 50001]) expect(c.samples[i], JSON.stringify(o)).toBeCloseTo(plain.samples[i], o.bits === 8 ? 1 : 3);
    }
  });

  it('is read only as far as asked, and from later on when it is long enough', () => {
    const rising = wav((t) => t / 4, { seconds: 4 });
    expect(readWav(rising, 0, 1)!.samples).toHaveLength(44100);
    expect(readWav(rising, 0.5, 1)!.samples[0]).toBeCloseTo(0.125, 3);
    expect(readWav(wav((t) => t, { seconds: 1 }), 0.5, 1)!.samples[0]).toBeCloseTo(0, 3);
  });

  it('that is cut short gives what there is, and one that is no plain sound gives nothing', () => {
    const whole = wav(tone(440));
    expect(readWav(whole.subarray(0, 44 + 2000))!.samples).toHaveLength(1000);
    const packed = wav(tone(440)); new DataView(packed.buffer).setUint16(20, 2, true);
    for (const bad of [packed, new Uint8Array(0), new Uint8Array(200), whole.subarray(0, 40), new TextEncoder().encode('RIFF    WAVEnothing that goes on for a while longer than a header')]) expect(readWav(bad)).toBeNull();
  });
});

describe('a font', () => {
  it('is measured at the pitch it has', () => {
    for (const hz of [120, 400, 1500]) {
      const f = measure(tone(hz));
      expect(f.humMiddle).toBeGreaterThan(hz * 0.93); expect(f.humMiddle).toBeLessThan(hz * 1.07);
    }
    const two = measure(both(tone(150, 0.5), tone(900, 0.2)));
    expect(two.humLow).toBeLessThan(two.humMiddle + 1);
    expect(measure(tone(200), tone(800), 2.5).ignition).toBeCloseTo(2.5, 2);
  });

  it('is told apart by hiss, by a hum that shakes, and by how hard it hits', () => {
    const calm = measure(tone(300)); const noisy = measure(both(tone(300, 0.2), hiss(0.2)));
    expect(noisy.humNoise).toBeGreaterThan(calm.humNoise * 50);
    const shaking = measure((t, i) => tone(300)(t, i) * (1 + 0.6 * Math.sin(2 * Math.PI * 30 * t)));
    expect(shaking.humShake).toBeGreaterThan(calm.humShake + 0.2);
    // A slow swell is not a shake.
    expect(measure((t, i) => tone(300)(t, i) * (1 + 0.6 * Math.sin(2 * Math.PI * 0.4 * t))).humShake).toBeLessThan(shaking.humShake / 3);
    const soft = measure(tone(300, 0.3), tone(800, 0.3)); const loud = measure(tone(300, 0.1), hiss(0.9));
    expect(soft.clashOver!).toBeLessThan(2); expect(loud.clashOver!).toBeGreaterThan(14); expect(loud.clashNoise!).toBeGreaterThan(soft.clashNoise! * 10);
  });

  it('without a hum that can be read is not measured, and one without clashes still is', () => {
    expect(measureFont({ hum: [], clash: [wav(tone(800))], ignition: [] })).toBeNull();
    expect(measureFont({ hum: [wav(() => 0)], clash: [], ignition: [] })).toBeNull();
    expect(measureFont({ hum: [new Uint8Array(99)], clash: [], ignition: [] })).toBeNull();
    const f = measureFont({ hum: [wav(tone(300))], clash: [], ignition: [new Uint8Array(3)] })!;
    expect(f).toMatchObject({ clashNoise: null, clashOver: null, ignition: null });
    expect(soundWords(f)).not.toMatch(/clash|ignition/);
    for (const v of Object.values(fontVoice(f))) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
  });

  it('is measured by a few of its files, never its music', () => {
    const p = soundFilesOf(['hum/hum02.wav', 'hum/hum01.wav', 'tracks/hum.wav', 'tracks/out01.wav', 'tracks/out.wav', ...[1, 2, 3, 4, 5, 6, 10].map((n) => `clsh/clsh${String(n).padStart(2, '0')}.wav`), 'out/out01.wav', 'config.ini', 'font.wav']);
    expect(p).toEqual({ hum: ['hum/hum01.wav'], clash: ['clsh/clsh01.wav', 'clsh/clsh02.wav', 'clsh/clsh03.wav', 'clsh/clsh04.wav'], ignition: ['out/out01.wav'] });
  });
});

const facts = (over: Partial<SoundFacts> = {}): SoundFacts => ({ humLow: 290, humMiddle: 405, humNoise: 0.0088, humShake: 0.215, clashNoise: 0.54, clashOver: 13.2, ignition: 1.51, ...over });
const HARSH = { humNoise: 0.2, humShake: 0.32, clashNoise: 0.7, clashOver: 19 };
const DEEP = { humLow: 120, humMiddle: 260 }; const BRIGHT = { humLow: 900, humMiddle: 1800 };

describe('what it means in words', () => {
  it('says what stands out, and little of a font in the middle', () => {
    expect(soundWords(facts())).toBe('mid-pitched hum');
    expect(soundWords(facts({ ...DEEP, ...HARSH, ignition: 0.8 }))).toBe('very deep, crackling hum, hard clashes, quick ignition');
    expect(soundWords(facts({ ...BRIGHT, humNoise: 0.0002, humShake: 0.1, clashNoise: 0.2, clashOver: 4, ignition: 4 }))).toBe('very bright, very smooth hum, soft clashes, slow ignition');
  });

  it('takes an owner\'s words for a sound, and only those', () => {
    expect(soundWishes('Deep and aggressive!').map((w) => [w.trait, w.much, w.word])).toEqual([['deep', true, 'deep'], ['aggressive', true, 'aggressive']]);
    expect(soundWishes('calm').map((w) => [w.trait, w.much])).toEqual([['aggressive', false]]);
    expect(soundWishes('')).toEqual([]); expect(soundWishes('the one from last week')).toEqual([]);
  });

  it('says which words a font falls short of', () => {
    expect(soundFit(facts({ ...DEEP, ...HARSH }), soundWishes('deep and aggressive')).short).toEqual([]);
    expect(soundFit(facts(DEEP), soundWishes('deep and aggressive')).short).toEqual(['aggressive']);
    // One that is half of both comes before one that is all of the one and none of the other.
    const half = soundFit(facts({ humLow: 200, humMiddle: 330, humNoise: 0.06, humShake: 0.27 }), soundWishes('deep and aggressive')).fit;
    expect(half).toBeGreaterThan(soundFit(facts({ ...BRIGHT, ...HARSH }), soundWishes('deep and aggressive')).fit);
  });
});

describe('finding a font', () => {
  const shelf = [
    { name: 'Plain', notes: '', sound: facts() }, { name: 'Thunder', notes: '', sound: facts({ ...DEEP, ...HARSH }) }, { name: 'Bell', notes: '', sound: facts({ ...BRIGHT, humNoise: 0.0002, humShake: 0.1, clashNoise: 0.2, clashOver: 4 }) },
    { name: 'Deep Space', notes: '', sound: facts(BRIGHT) }, { name: 'Sith Lord', notes: 'from the fair', sound: facts() }, { name: 'Unheard', notes: '', sound: null },
  ];
  const find = (q: string, on = shelf) => findFonts(q, on, (f) => ({ parts: [f.name, '', f.notes], sound: f.sound }));

  it('goes by the sound when that is what was asked for, not by a word in a name', () => {
    expect(find('something deep and aggressive')[0]).toMatchObject({ font: { name: 'Thunder' }, short: [] });
    expect(find('a deep one')[0].font.name).toBe('Thunder');
    expect(find('smooth and calm')[0].font.name).toBe('Bell');
    expect(find('deep and aggressive').map((f) => f.font.name)).not.toContain('Unheard');
  });

  it('goes by the words when they say nothing of the sound, or are a name', () => {
    expect(find('the one from the fair').map((f) => f.font.name)).toEqual(['Sith Lord']);
    expect(find('unheard')[0].font.name).toBe('Unheard');
    expect(find('sith')[0].font.name).toBe('Sith Lord');
    expect(find('zzz')).toEqual([]);
  });

  it('counts what the owner noted, and says when the nearest is not it', () => {
    const others = shelf.filter((f) => f.name !== 'Thunder');
    expect(find('deep and aggressive', others)[0].font.name).toBe('Plain');
    expect(find('deep and aggressive', others.map((f) => (f.name === 'Sith Lord' ? { ...f, notes: 'my deep, aggressive one' } : f)))[0].font.name).toBe('Sith Lord');
    const [best, ...rest] = find('deep', shelf.filter((f) => f.name === 'Bell' || f.name === 'Plain'));
    expect(best).toMatchObject({ font: { name: 'Plain' }, short: ['deep'] }); expect(rest).toEqual([]);
    // Half as deep is not a deep font, so it is not named beside one that is.
    expect(find('deep', shelf.filter((f) => f.name === 'Thunder' || f.name === 'Plain')).map((f) => f.font.name)).toEqual(['Thunder']);
  });
});
