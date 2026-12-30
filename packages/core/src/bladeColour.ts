// A colour on a screen and the same colour on a blade are different numbers. An LED value is how much light a channel
// gives, and ProffieOS sends it on as it is, so a channel at half looks far brighter than half does on a screen, and
// a colour copied over from a screen comes out pale. This works out both ways: how an LED value looks lit, and which
// LED value looks like a colour somebody has in mind.

const HEX = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;
const bytesOf = (hex: string): [number, number, number] | null => { const m = HEX.exec(hex.trim()); return m && [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)]; };
const toHex = (c: readonly number[]) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/**
 * How a blade's light becomes a picture, the way a film camera takes it in: strong light is brought down to what a screen
 * can show, each colour as a whole, and pales towards white only where it is strongest. `exposure`: how fast it nears
 * full. `pale`: how white it gets, over the strengths `from` to `to`, where 1 is a screen's white.
 */
export const FILM = { exposure: 1.25, pale: 0.96, from: 3, to: 7.5 } as const;
/** Light of any strength (linear) as a screen shows it (linear, 0 to 1). The app's shaders do the same (bladeFilm.ts). */
export function onFilm(light: readonly number[]): [number, number, number] {
  const peak = Math.max(...light);
  if (!(peak > 0)) return [0, 0, 0];
  const shown = 1 - Math.exp(-peak * FILM.exposure);
  const t = Math.max(0, Math.min(1, (peak - FILM.from) / (FILM.to - FILM.from)));
  const white = FILM.pale * t * t * (3 - 2 * t);
  return light.map((v) => shown * ((v / peak) * (1 - white) + white)) as [number, number, number];
}

/**
 * How bright the small blade previews draw an LED around their core (the app's bladeRender.ts), against 1 for a screen's
 * white: as bright as one gets before it pales. The demo room draws one three times brighter all the way across. At a few
 * pixels that would hide the colours and the pattern the previews are there to show, so theirs is only a thin core.
 */
export const PREVIEW_POWER = FILM.from;
/**
 * The colour those previews paint around the core for one LED value (linear 0..1). It is also the colour of the glow in
 * the demo room. The colour swatches show the same (swatchHex).
 */
export function litColour(rgb: readonly number[]): string {
  // Duty runs 0 to 1: anything outside it (a sum that overshoots, a negative from a subtraction) is taken as its end.
  const led = [0, 1, 2].map((i) => Math.max(0, Math.min(1, Number(rgb[i]) || 0)));
  const facing = 1 - (1 - 0.75) ** 2;
  return toHex(onFilm(led.map((v) => v * PREVIEW_POWER * (0.05 + 0.95 * facing))).map((v) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)));
}

/** litColour for LED values as #rrggbb, the way the app keeps a colour. */
export const litHex = (hex: string): string => litColour((bytesOf(hex) ?? [255, 255, 255]).map((v) => v / 255));

/** How fast the previews' glow nears full with an LED's duty, and how near a full one gets: litColour, worked backwards. */
const NEARS = FILM.exposure * PREVIEW_POWER * (0.05 + 0.95 * (1 - (1 - 0.75) ** 2));
const FULLEST = 1 - Math.exp(-NEARS);
const toScreen = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const fromScreen = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
/**
 * The colour a swatch or a picker shows for LED values (both #rrggbb): the glow of a blade lit with them, as litHex,
 * with an LED at full shown as a screen's full. swatchToLed is the way back, so what is picked is what the blade shows.
 */
export function swatchHex(led: string): string {
  const c = bytesOf(led); if (!c) return led;
  const top = Math.max(...c); if (!top) return '#000000';
  const shown = (1 - Math.exp((-NEARS * top) / 255)) / FULLEST;
  return toHex(c.map((v) => 255 * toScreen((shown * v) / top)));
}
/** The LED values whose glow is the colour picked on a screen (both #rrggbb). */
export function swatchToLed(hex: string): string {
  const c = bytesOf(hex)?.map((v) => fromScreen(v / 255)); if (!c) return hex;
  const top = Math.max(...c); if (!top) return '#000000';
  const duty = -Math.log(1 - top * FULLEST) / NEARS;
  return toHex(c.map((v) => (255 * duty * v) / top));
}

/**
 * From a screen's number to an LED's. ProffieOS's own colour names are made this way: DeepSkyBlue is #00bfff on a
 * screen and Rgb<0,135,255> in colors.h. onFilm keeps a colour's hue, so litColour turns the LED values back into the
 * colour asked for, as bright as a blade.
 */
const SCREEN = 2.2;
/** The least the strongest channel is given. A blade is a lamp: a dark shade makes it dimmer, but should not put it out. */
const DIMMEST = 0.35;
/**
 * Where white ends: the least channel against the strongest. SCREEN draws every colour away from white, which is right
 * for a colour and wrong for a white: #fff4e6 would become Rgb<255,231,203>, a peach. Down to WHITE the channels are left
 * as near each other as they were, and from TINTED on it is a colour like any other.
 */
const WHITE = 0.9;
const TINTED = 0.75;

/** The LED values, 0 to 255, that look on a lit blade like #rrggbb does on a screen. Null when that is not a colour. */
export function ledColour(hex: string): [number, number, number] | null {
  const c = bytesOf(hex);
  if (!c) return null;
  const top = Math.max(...c);
  if (!top) return [0, 0, 0];
  const strongest = Math.max(DIMMEST, (top / 255) ** SCREEN);
  const tint = Math.max(0, Math.min(1, (WHITE - Math.min(...c) / top) / (WHITE - TINTED)));
  return c.map((v) => Math.round(255 * strongest * (v / top) ** (1 + (SCREEN - 1) * tint))) as [number, number, number];
}

/** The hue of a colour in degrees, and how far it is from a grey (0 to 1). */
function hueOf(hex: string): { hue: number; tint: number } {
  const [r, g, b] = bytesOf(hex) ?? [0, 0, 0]; const top = Math.max(r, g, b); const d = top - Math.min(r, g, b);
  if (!d) return { hue: 0, tint: 0 };
  return { hue: 60 * (top === r ? ((g - b) / d + 6) % 6 : top === g ? (b - r) / d + 2 : (r - g) / d + 4), tint: d / top };
}
/** Whether a blade of colour `a` with `b` in it is seen as two colours: `b` is no white or grey, and no shade of `a`. */
export function anotherColour(a: string, b: string): boolean {
  const [x, y] = [hueOf(a), hueOf(b)]; const apart = Math.abs(x.hue - y.hue);
  return y.tint > 0.25 && (x.tint <= 0.25 || Math.min(apart, 360 - apart) > 30);
}

/** LED values the way a style writes them, from the #rrggbb the app keeps them as. */
export const rgbTemplate = (hex: string): string => { const c = bytesOf(hex); return c ? `Rgb<${c.join(',')}>` : hex; };

/**
 * An assistant's colour as the LED values the app keeps, #rrggbb. #rrggbb from an assistant is how the colour should
 * look, and is worked out; Rgb<r,g,b> is LED values already, as the app and the style code give them, and is kept.
 * With the two written differently, a colour that is read and handed back never drifts. Null for anything else.
 */
export function assistantColour(said: string): string | null {
  const led = /^Rgb<\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*>$/i.exec(said.trim());
  if (led) { const c = led.slice(1).map(Number); return c.every((v) => v <= 255) ? toHex(c) : null; }
  const c = ledColour(said);
  return c && toHex(c);
}
