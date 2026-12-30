// How a sound font sounds, measured from its own files: how deep its hum is, how rough, how hard its clashes hit. A
// helper that cannot listen (the assistant) can then find "something deep and aggressive", where a font's name and
// maker say nothing about it. Pure: bytes in, numbers out. What the numbers mean in words is in the second half.

import { classifyFontFile, isTrackPath, parseWavHeader } from './fonts';
import { bestMatches } from './lookup';

/** Sound as numbers from -1 to 1, one channel. */
export interface Clip { rate: number; samples: Float32Array }

/** The most of one file that is measured, in seconds: a hum is the same all through, and an effect is over by then. */
const MOST_SECONDS = 3;

/**
 * A wav's sound, mixed down to one channel, or null when it is not plain sound this can read. Only the first `seconds`
 * are read, after `skip` seconds of a file that is long enough to spare them.
 */
export function readWav(bytes: Uint8Array, skip = 0, seconds = MOST_SECONDS): Clip | null {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o: number) => String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
  if (bytes.length < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  let format = 0; let channels = 0; let rate = 0; let bits = 0;
  for (let pos = 12; pos + 8 <= bytes.length;) {
    const id = tag(pos); const size = dv.getUint32(pos + 4, true); const at = pos + 8;
    if (id === 'fmt ' && at + 16 <= bytes.length) {
      format = dv.getUint16(at, true); channels = dv.getUint16(at + 2, true); rate = dv.getUint32(at + 4, true); bits = dv.getUint16(at + 14, true);
      // WAVE_FORMAT_EXTENSIBLE keeps the real format in the first two bytes of its long name.
      if (format === 0xfffe && at + 26 <= bytes.length) format = dv.getUint16(at + 24, true);
    } else if (id === 'data') {
      const wide = bits / 8;
      if (!((format === 1 && [1, 2, 3, 4].includes(wide)) || (format === 3 && wide === 4)) || channels < 1 || channels > 8 || rate < 4000 || rate > 200000) return null;
      const frames = Math.floor(Math.min(size, bytes.length - at) / (wide * channels));
      const want = Math.floor(seconds * rate);
      const from = frames >= want + skip * rate ? Math.floor(skip * rate) : 0;
      const samples = new Float32Array(Math.min(want, frames - from));
      const one = (o: number) => (format === 3 ? dv.getFloat32(o, true) : wide === 2 ? dv.getInt16(o, true) / 32768 : wide === 1 ? (bytes[o] - 128) / 128
        : wide === 3 ? ((bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16)) << 8 >> 8) / 8388608 : dv.getInt32(o, true) / 2147483648);
      for (let i = 0; i < samples.length; i++) {
        let sum = 0;
        for (let c = 0; c < channels; c++) sum += one(at + ((from + i) * channels + c) * wide);
        samples[i] = Number.isFinite(sum) ? sum / channels : 0;
      }
      return { rate, samples };
    }
    pos = at + size + (size % 2);
  }
  return null;
}

/** The turns a spectrum of `n` samples is worked out with. A font takes hundreds of spectra, so they are kept. */
const turns = new Map<number, { cos: Float64Array; sin: Float64Array }>();
const turnsOf = (n: number) => {
  let t = turns.get(n);
  if (!t) { t = { cos: Float64Array.from({ length: n / 2 }, (_, k) => Math.cos((-2 * Math.PI * k) / n)), sin: Float64Array.from({ length: n / 2 }, (_, k) => Math.sin((-2 * Math.PI * k) / n)) }; turns.set(n, t); }
  return t;
};

/** In place: the spectrum of `re` + i `im`, whose length is a power of two. */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length; const { cos, sin } = turnsOf(n);
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1; const skip = n / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0, a = i; k < half; k++, a++) {
        const j = a + half; const wr = cos[k * skip]; const wi = sin[k * skip];
        const tr = re[j] * wr - im[j] * wi; const ti = re[j] * wi + im[j] * wr;
        re[j] = re[a] - tr; im[j] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
  }
}

/** How strongly an ear hears a pitch, as a share of power: the A curve, which plays down the lowest and highest. */
const heard = (hz: number): number => {
  const f2 = hz * hz;
  const a = (12194 ** 2 * f2 * f2) / ((f2 + 20.6 ** 2) * Math.sqrt((f2 + 107.7 ** 2) * (f2 + 737.9 ** 2)) * (f2 + 12194 ** 2));
  return a * a * 1.585;
};

interface Spectrum { /** Hertz a bin. */ step: number; power: Float64Array }

/** The average spectrum of a clip, or null for silence. */
function spectrum({ rate, samples }: Clip): Spectrum | null {
  // About a tenth of a second at a time, which tells pitches 11 Hz apart.
  const n = rate > 30000 ? 4096 : rate > 15000 ? 2048 : 1024;
  const power = new Float64Array(n / 2);
  const re = new Float64Array(n); const im = new Float64Array(n);
  const fade = Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
  let total = 0;
  for (let from = 0; from === 0 || from + n <= samples.length; from += n) {
    im.fill(0);
    for (let i = 0; i < n; i++) re[i] = (samples[from + i] ?? 0) * fade[i];
    fft(re, im);
    for (let i = 1; i < n / 2; i++) { const p = re[i] * re[i] + im[i] * im[i]; power[i] += p; total += p; }
  }
  return total > 1e-9 ? { step: rate / n, power } : null;
}

const LOWEST = 40; const HIGHEST = 10000;

/** The pitch in hertz with this share of what is heard below it: 0.5 is the middle of the sound, 0.25 its lower end. */
function pitchAt({ step, power }: Spectrum, share: number): number {
  const first = Math.max(1, Math.ceil(LOWEST / step)); const last = Math.min(power.length - 1, Math.floor(HIGHEST / step));
  let all = 0; for (let i = first; i <= last; i++) all += power[i] * heard(i * step);
  let sum = 0;
  for (let i = first; i <= last; i++) {
    const w = power[i] * heard(i * step);
    if (sum + w >= all * share) return (i - 0.5 + (w ? (all * share - sum) / w : 0)) * step;
    sum += w;
  }
  return 0;
}

/** How much of a sound is noise rather than notes, 0 to 1, between 200 and 6000 Hz. */
function noise({ step, power }: Spectrum): number {
  let logs = 0; let sum = 0; let n = 0;
  for (let i = Math.ceil(200 / step); i * step <= 6000 && i < power.length; i++) { const p = power[i] + 1e-12; logs += Math.log(p); sum += p; n++; }
  return n ? Math.exp(logs / n) / (sum / n) : 0;
}

/** Loudness every `ms` milliseconds. */
function loudness({ rate, samples }: Clip, ms: number): number[] {
  const n = Math.max(1, Math.round((rate * ms) / 1000)); const out: number[] = [];
  for (let from = 0; from + n <= samples.length; from += n) { let s = 0; for (let i = from; i < from + n; i++) s += samples[i] ** 2; out.push(Math.sqrt(s / n)); }
  return out;
}

/** How much the loudness shakes from moment to moment, 0 for a steady tone: slow swells are left out. */
function shake(clip: Clip): number {
  const env = loudness(clip, 8); const around = 12;
  let sum = 0; let n = 0;
  for (let i = around; i + around < env.length; i++) {
    let mean = 0; for (let k = -around; k <= around; k++) mean += env[i + k] / (2 * around + 1);
    if (mean > 1e-5) { sum += (env[i] / mean - 1) ** 2; n++; }
  }
  return n ? Math.sqrt(sum / n) : 0;
}

const rms = (c: Clip): number => Math.sqrt(c.samples.reduce((s, v) => s + v * v, 0) / Math.max(1, c.samples.length));
const middle = (xs: number[]): number => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const some = (xs: (number | null)[]): number | null => { const has = xs.filter((x): x is number => x !== null && Number.isFinite(x)); return has.length ? middle(has) : null; };

/** What was measured of a font. Null where it has no such sound. */
export interface SoundFacts {
  /** The hum: the lower end and the middle of what is heard of it, in hertz; how much of it is noise; how much it shakes. */
  humLow: number; humMiddle: number; humNoise: number; humShake: number;
  /** The clashes: how noisy they are, and how much louder than the hum, in decibels. */
  clashNoise: number | null; clashOver: number | null;
  /** The ignition, in seconds. */
  ignition: number | null;
}

/** The sounds of a font that tell how it sounds, as bytes of wav files. */
export interface SoundFiles { hum: Uint8Array[]; clash: Uint8Array[]; ignition: Uint8Array[] }

/** Which of a font's files to measure, from their paths within it: enough of each to be fair, and no more to read. */
export function soundFilesOf(paths: readonly string[]): Record<keyof SoundFiles, string[]> {
  const of = (effect: string, most: number) => paths.filter((p) => !isTrackPath(p) && classifyFontFile(p).effect === effect).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).slice(0, most);
  return { hum: of('hum', 1), clash: of('clash', 4), ignition: of('ignition', 3) };
}

/** Measure a font, or null when it has no hum that can be read. */
export function measureFont(files: SoundFiles): SoundFacts | null {
  // The start of a hum can fade in, so a long one is measured from half a second on.
  const hum = files.hum.map((b) => readWav(b, 0.5)).find((c) => c && c.samples.length > c.rate / 5);
  const hums = hum ? spectrum(hum) : null;
  if (!hum || !hums) return null;
  const quiet = rms(hum);
  const hit = (b: Uint8Array) => {
    const c = readWav(b, 0, 1); if (!c || !c.samples.length) return null;
    const s = spectrum({ rate: c.rate, samples: c.samples.subarray(0, Math.round(c.rate * 0.4)) }); if (!s) return null;
    return { noise: noise(s), over: 20 * Math.log10(Math.max(...loudness(c, 30), 1e-6) / Math.max(quiet, 1e-6)) };
  };
  const clashes = files.clash.map(hit);
  return {
    humLow: pitchAt(hums, 0.25), humMiddle: pitchAt(hums, 0.5), humNoise: noise(hums), humShake: shake(hum),
    clashNoise: some(clashes.map((c) => c?.noise ?? null)), clashOver: some(clashes.map((c) => c?.over ?? null)),
    ignition: some(files.ignition.map((b) => parseWavHeader(b)?.seconds ?? null)),
  };
}

// ---------------- what it means in words ----------------

/**
 * Where a number stands among fonts, 0 to 1. `at`: what a tenth, a half and nine tenths of fonts lie below, from 136
 * real ones measured on 2026-12-29. Pitches and noise are compared by how many times, as an ear does, not how much.
 */
const place = (v: number, at: readonly [number, number, number], times = true): number => {
  const [x, a, b, c] = [v, ...at].map((n) => (times ? Math.log(Math.max(n, 1e-7)) : n));
  return Math.max(0, Math.min(1, x <= b ? 0.1 + (0.4 * (x - a)) / (b - a) : 0.5 + (0.4 * (x - b)) / (c - b)));
};
const mean = (...xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

/** A font's character, each from 0 to 1 with 0.5 in the middle of real fonts. */
export interface FontVoice {
  deep: number; bright: number;
  /** A hum that shakes and hisses rather than holding a steady note. `crackle`: the hiss alone. */
  rough: number; crackle: number;
  /** Clashes that are loud and noisy next to the hum. */
  hard: number;
  /** Rough, with hard clashes. */
  aggressive: number;
  /** A short ignition. */
  quick: number;
}

export function fontVoice(f: SoundFacts): FontVoice {
  const crackle = place(f.humNoise, [0.00046, 0.0088, 0.2]);
  const rough = mean(crackle, place(f.humShake, [0.128, 0.215, 0.314], false));
  const hard = f.clashOver === null || f.clashNoise === null ? 0.5 : mean(place(f.clashOver, [6.7, 13.2, 17.6], false), place(f.clashNoise, [0.33, 0.54, 0.68], false));
  const middle = place(f.humMiddle, [299, 405, 1230]);
  return {
    deep: 1 - (0.7 * place(f.humLow, [189, 290, 694]) + 0.3 * middle), bright: middle,
    rough, crackle, hard, aggressive: 0.6 * rough + 0.4 * hard,
    quick: f.ignition === null ? 0.5 : 1 - place(f.ignition, [1.04, 1.51, 2.43]),
  };
}

/** How a font sounds in a few words: "very deep, rough hum, soft clashes". */
export function soundWords(f: SoundFacts): string {
  const v = fontVoice(f);
  const pitch = v.deep >= 0.85 ? 'very deep' : v.deep >= 0.62 ? 'deep' : v.deep <= 0.12 ? 'very bright' : v.deep <= 0.35 ? 'bright' : 'mid-pitched';
  const texture = v.crackle >= 0.85 ? 'crackling' : v.rough >= 0.62 ? 'rough' : v.rough <= 0.2 ? 'very smooth' : v.rough <= 0.38 ? 'smooth' : '';
  const clashes = f.clashOver === null ? '' : v.hard >= 0.62 ? 'hard clashes' : v.hard <= 0.35 ? 'soft clashes' : '';
  const start = f.ignition === null ? '' : v.quick >= 0.85 ? 'quick ignition' : v.quick <= 0.12 ? 'slow ignition' : '';
  return [`${[pitch, texture].filter(Boolean).join(', ')} hum`, clashes, start].filter(Boolean).join(', ');
}

/** Something an owner wants a font to be, or not to be. */
export interface SoundWish { trait: keyof FontVoice; much: boolean; word: string }
const yes = (...trait: (keyof FontVoice)[]) => trait.map((t) => ({ trait: t, much: true }));
const no = (...trait: (keyof FontVoice)[]) => trait.map((t) => ({ trait: t, much: false }));
/** The words owners use for how a font sounds. */
const SOUNDS: [string, Omit<SoundWish, 'word'>[]][] = [
  ['deep deeper deepest low lower bass bassy heavy rumble rumbling rumbly booming thick', yes('deep')],
  ['bright brighter high higher thin sharp airy shrill', yes('bright')],
  ['growl growling growly snarling', yes('deep', 'rough')],
  ['rough gritty raw harsh distorted dirty', yes('rough')],
  ['crackle crackling crackly unstable static electric buzzing buzzy fuzzy noisy hissing kylo crossguard', yes('crackle')],
  ['aggressive angry brutal fierce mean violent vicious savage intense', yes('aggressive')],
  ['dark darker evil menacing sinister sith villain', yes('deep', 'aggressive')],
  ['calm calmer gentle soft softer mellow peaceful serene quiet elegant warm jedi', no('aggressive')],
  ['smooth smoother clean cleaner steady pure', no('rough')],
  ['punchy hard hits powerful impact', yes('hard')],
  ['quick fast snappy instant', yes('quick')],
  ['slow dramatic', no('quick')],
];

/** Of those, the ones a font may well be named after. */
const NAMES = new Set(['sith', 'jedi', 'kylo', 'crossguard', 'unstable']);

/** What an owner's words ask of the sound. Empty when they say nothing about it. */
export function soundWishes(query: string): SoundWish[] {
  const out: SoundWish[] = [];
  for (const word of query.toLowerCase().split(/[^a-z]+/)) {
    for (const [said, wishes] of SOUNDS) if (word && said.split(' ').includes(word)) for (const w of wishes) if (!out.some((o) => o.trait === w.trait)) out.push({ ...w, word });
  }
  return out;
}

/** How near a font comes to what is wanted, 0 to 1, and the words it falls short of. One trait far off counts double. */
export function soundFit(f: SoundFacts, wishes: readonly SoundWish[]): { fit: number; short: string[] } {
  if (!wishes.length) return { fit: 0, short: [] };
  const v = fontVoice(f);
  const near = wishes.map((w) => ({ word: w.word, by: w.much ? v[w.trait] : 1 - v[w.trait] }));
  return { fit: mean(mean(...near.map((n) => n.by)), Math.min(...near.map((n) => n.by))), short: [...new Set(near.filter((n) => n.by < 0.58).map((n) => n.word))] };
}

/** What is known of a font: its words, from its name to what tells least, and how it was measured to sound. */
export interface KnownFont { parts: readonly string[]; sound: SoundFacts | null }

/**
 * The fonts an owner's words mean, best first, with the words each falls short of. Words for a sound are answered by
 * what was measured, and the owner's own notes on a font count for it too; every other word is looked for in what is
 * known of the font.
 */
export function findFonts<T>(query: string, have: readonly T[], of: (x: T) => KnownFont, most = 4): { font: T; short: string[] }[] {
  const wishes = soundWishes(query);
  if (!wishes.length) return bestMatches(query, have, (x) => of(x).parts, most).map((font) => ({ font, short: [] }));
  const said = [...new Set(wishes.map((w) => w.word))];
  const rest = query.toLowerCase().split(/[^a-z0-9]+/).filter((w) => !said.includes(w) || NAMES.has(w)).join(' ');
  const all = have.map((font) => { const { parts, sound } = of(font); const text = parts.join(' ').toLowerCase(); return { font, parts, noted: said.filter((w) => text.includes(w)).length, ...(sound ? soundFit(sound, wishes) : { fit: 0, short: said }) }; });
  const best = bestMatches(rest, all, (x) => x.parts, most, (x) => 10 * x.fit + 2 * x.noted);
  // The rest are worth naming only when they come close: half as deep is not a deep font.
  return best.filter((x, i) => i === 0 || !x.short.length || x.fit >= best[0].fit - 0.1).map(({ font, short }) => ({ font, short }));
}
