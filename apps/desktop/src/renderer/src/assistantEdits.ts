// What the assistant's changes come to, worked out before any is made, and the app's lists in words for it: pure
// functions, tested without a page or a saber. assistantActions.ts makes the changes. A request that names something
// the app does not have is refused whole, with what there is instead, so the assistant can put it right.

import { STARTER_LOOKS, argInfo, assistantColour, buttonPins, colorWordToHex, hexToColorWord, lookAtSlot, parseBuiltin, rgbTemplate, swatchHex, wiringConfirmed, type FirmwareManifest, type LookDef, type PresetRecord, type SaberConfigModel } from '@hiltwright/core';
import { PRESET_CHANGES } from '../../shared/appTools';
import { ROLE_WORDS, padWords, quoted } from './assistantContext';
import { bladeSummary, padLabel } from './hardwareModel';
import { joinFont, splitFont } from './presetFields';
import { presetForFont } from './saberFonts';
import { slotArgs } from './styleToSaber';

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const listed = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A few of a long list of what was done, for one line in the chat. */
export function summed(said: string[], most = 3): string {
  const t = said.length > most + 1 ? `${said.slice(0, most).join(', ')} and ${said.length - most} more` : listed(said);
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** The same thing done on several presets, said once: `set Clash colour #ffbf28 on all 7 presets`. `total`: how many there are. */
export function onPresets(acts: { act: string; on: string }[], total: number, most = 3): string[] {
  const by = new Map<string, string[]>();
  for (const { act, on } of acts) by.set(act, [...(by.get(act) ?? []), on]);
  return [...by].map(([act, on]) => `${act} on ${on.length <= most ? listed(on) : on.length === total ? `all ${total} presets` : `${on.slice(0, most).join(', ')} and ${plural(on.length - most, 'more preset')}`}`);
}

/** The one of `have` that a name means: letter case aside, and only when a single one fits. */
export function byName<T>(have: readonly T[], name: string, of: (x: T) => string): T | null {
  const exact = have.filter((x) => same(of(x), name));
  if (exact.length) return exact.length === 1 ? exact[0] : null;
  const part = have.filter((x) => of(x).toLowerCase().includes(name.trim().toLowerCase()));
  return name.trim() && part.length === 1 ? part[0] : null;
}
export const near = (have: readonly string[], name: string): string => {
  const words = name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
  const close = have.filter((h) => words.some((w) => h.toLowerCase().includes(w)));
  return (close.length ? close : have).slice(0, 12).map((h) => quoted(h)).join(', ') || 'none';
};

export type PresetRow = SaberConfigModel['presets'][number];
interface Change { do: (typeof PRESET_CHANGES)[number]; preset: number | null; name: string | null; font: string | null; track: string | null; to: number | null }

const wholeOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) ? v : null);
const wordsOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);
export function readChanges(v: unknown): Change[] {
  if (!Array.isArray(v) || !v.length) throw new Error('Say which changes to make.');
  if (v.length > 40) throw new Error('At most 40 changes at a time.');
  return v.map((x) => {
    const c = (x ?? {}) as Record<string, unknown>;
    if (!PRESET_CHANGES.includes(c.do as Change['do'])) throw new Error(`"do" must be one of ${PRESET_CHANGES.join(', ')}.`);
    return { do: c.do as Change['do'], preset: wholeOrNull(c.preset), name: wordsOrNull(c.name), font: wordsOrNull(c.font), track: wordsOrNull(c.track), to: wholeOrNull(c.to) };
  });
}

const title = (p: PresetRow) => quoted(p.name || splitFont(p.font).folder || 'no name', 40);

/**
 * The preset list after `changes`, made in order, and what each came to in words. `font` gives a font's folder name as
 * the app has it, or null when it has no such font. On the saber itself nothing can be added, only copied, and one
 * preset has to stay.
 */
export function presetsAfter(before: readonly PresetRow[], changes: Change[], opts: { font: (name: string) => string | null; fonts: readonly string[]; onSaber: boolean }): { rows: PresetRow[]; said: string[] } {
  const rows = before.map((p) => ({ ...p })); const said: string[] = [];
  const known = (name: string): string => {
    const f = opts.font(name);
    if (!f) throw new Error(`There is no font called ${quoted(name)}${opts.onSaber ? ' on the saber\'s card' : ''}. Nothing was changed. Fonts there are: ${near(opts.fonts, name)}.`);
    return f;
  };
  const text = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 60);
  changes.forEach((c, k) => {
    const place = (n: number | null, what: string): number => {
      if (n === null || n < 1 || n > rows.length) throw new Error(`Change ${k + 1}: ${what} must be a preset's number, 1 to ${rows.length}. Nothing was changed.`);
      return n - 1;
    };
    if (c.do === 'add') {
      if (opts.onSaber) throw new Error('A new preset cannot be added on the saber itself: ProffieOS can only copy one there. Copy a preset and change the copy, or add the preset to the setup. Nothing was changed.');
      const row: PresetRow = c.font ? presetForFont(known(c.font)) : { name: `Preset ${rows.length + 1}`, font: 'common', track: '' };
      if (c.name && text(c.name)) row.name = text(c.name);
      if (c.track) row.track = c.track.trim();
      rows.push(row); said.push(`added ${title(row)}`);
      return;
    }
    const i = place(c.preset, '"preset"');
    if (c.do === 'edit') {
      const was = title(rows[i]); const parts: string[] = [];
      if (c.name !== null && text(c.name) && text(c.name) !== rows[i].name) { rows[i].name = text(c.name); parts.push(`renamed ${was} to ${title(rows[i])}`); }
      if (c.font !== null) {
        const f = known(c.font); const had = splitFont(rows[i].font);
        if (!same(had.folder, f)) { rows[i].font = joinFont({ ...had, folder: f, common: had.common || !had.folder }); parts.push(`put ${title(rows[i])} on the font ${quoted(f)}`); }
      }
      if (c.track !== null && c.track.trim() !== rows[i].track) { rows[i].track = c.track.trim(); parts.push(rows[i].track ? `gave ${title(rows[i])} the track ${quoted(rows[i].track)}` : `took the track off ${title(rows[i])}`); }
      said.push(...parts);
    } else if (c.do === 'move') {
      const to = place(c.to, '"to"');
      if (to === i) return;
      const [row] = rows.splice(i, 1); rows.splice(to, 0, row); said.push(`moved ${title(row)} to ${to + 1}`);
    } else if (c.do === 'copy') {
      // On the saber the copy keeps the name; in the setup it says that it is one, as the page's own button does.
      const row = { ...structuredClone(rows[i]), name: opts.onSaber ? rows[i].name : `${rows[i].name} copy` };
      rows.splice(i + 1, 0, row); said.push(`copied ${title(rows[i])}`);
    } else {
      if (opts.onSaber && rows.length === 1) throw new Error('The saber has to keep one preset. Nothing was changed.');
      const [row] = rows.splice(i, 1); said.push(`removed ${title(row)}`);
    }
  });
  return { rows, said };
}

/** A style's settings as the assistant gave them, by argument number, as the words the saber takes. */
export function readSettings(v: unknown, look: { name: string; args: readonly number[] }): Map<number, string> {
  const out = new Map<number, string>();
  for (const x of Array.isArray(v) ? v : []) {
    const { setting, value } = (x ?? {}) as { setting?: unknown; value?: unknown };
    const names = look.args.map((n) => argInfo(n));
    const spelt = String(setting ?? '').replace(/color/gi, 'colour');
    const arg = byName(names, spelt, (a) => a.name);
    if (!arg) throw new Error(`${quoted(look.name)} has no live setting called ${quoted(String(setting ?? ''))}. Nothing was changed. ${names.length ? `Its settings are: ${names.map((a) => a.name).join(', ')}.` : 'None of it can be changed without editing the style.'}`);
    const said = String(value ?? '').trim();
    if (arg.kind === 'color') {
      const led = assistantColour(said);
      if (!led) throw new Error(`${arg.name} takes a colour as #rrggbb, not ${quoted(said)}. Nothing was changed.`);
      out.set(arg.n, hexToColorWord(led));
    } else {
      const n = Number(said);
      if (!said || !Number.isFinite(n) || n < 0 || n > 32768) throw new Error(`${arg.name} takes a number from 0 to 32768, not ${quoted(said)}. Nothing was changed.`);
      out.set(arg.n, String(Math.round(n)));
    }
  }
  return out;
}

const inWords = (args: Map<number, string>, colour: (hex: string) => string) => [...args].map(([n, v]) => { const hex = colorWordToHex(v); return `${argInfo(n).name} ${hex ? colour(hex) : v}`; }).join(', ');
/** Settings as the owner reads them, with the colours as the app's own fields show them: "Base colour #ff0000, Ignition time 300". */
export const settingWords = (args: Map<number, string>): string => inWords(args, swatchHex);
/** The same for the assistant, which is told LED values as Rgb<r,g,b>, so one it hands back stays what it was. */
export const settingWordsForAi = (args: Map<number, string>): string => inWords(args, rgbTemplate);

/** Every style there is to choose: ours, the owner's, and ones the setup still carries after they left Styles. */
export function stylesFrom(saved: readonly LookDef[], model: Pick<SaberConfigModel, 'looks'> | null): LookDef[] {
  const out = [...STARTER_LOOKS, ...saved];
  for (const l of model?.looks ?? []) if (!out.some((x) => x.id === l.id)) out.push(l);
  return out;
}
export const styleCalled = (styles: readonly LookDef[], name: string): LookDef | null => styles.find((l) => l.id === name.trim()) ?? byName(styles, name, (l) => l.name);

/** One preset of the setup in words, with each blade's style and settings. */
function presetWords(model: SaberConfigModel, i: number, styles: readonly LookDef[], onSaber: PresetRecord[] | null, firmware: FirmwareManifest | null | undefined): string {
  const p = model.presets[i]; const f = splitFont(p.font);
  const blades = model.blades.map((b, k) => {
    const id = p.looks?.[k] ?? null; const own = id ? styles.find((l) => l.id === id) : null;
    const slot = !id && onSaber?.[i]?.styles[k] ? parseBuiltin(onSaber[i].styles[k]) : null;
    const there = slot && firmware ? lookAtSlot(firmware, slot.preset, slot.blade) : null;
    const args = settingWordsForAi(slotArgs(model, onSaber, i, k + 1, firmware));
    return `${k + 1} ${ROLE_WORDS[b.role]}: ${own ? `${quoted(own.name)} (${own.id})` : there ? `${quoted(there.name)} (${there.id}), as on the saber` : 'the default style'}${args ? ` with ${args}` : ''}`;
  });
  return `${i + 1}. ${quoted(p.name)}, font ${f.folder ? quoted([f.folder, ...f.extra].join(' + ')) : 'none'}${p.track ? `, track ${quoted(p.track)}` : ''}. ${blades.join('; ')}`;
}

export function setupWords(saber: string, model: SaberConfigModel, styles: readonly LookDef[], onSaber: PresetRecord[], firmware: FirmwareManifest | null | undefined, fonts: string[], voice: string | null): string {
  // A list waiting for the next install is not the saber's: nothing is known of the saber at its positions.
  const there = model.presetsFrom ? null : onSaber;
  return [
    `${quoted(saber)}, its setup for the next install${model.presetsFrom ? ', with a preset list of its own that has not been installed yet' : ', with the presets that are on the saber'}.`,
    `Controls: ${model.prop}, ${plural(model.buttons, 'button')}.`,
    `Wiring, ${wiringConfirmed(model) ? 'confirmed by the owner' : 'not confirmed by the owner yet'}, on ${model.boardFrom ? `a Proffieboard ${model.board}` : 'a board not chosen yet'}: ${model.blades.map((b, i) => `blade ${i + 1} ${ROLE_WORDS[b.role]}, ${bladeSummary(model.blades, b, model.board, (pin) => padLabel(model.board, pin))}`).join('; ')}. Buttons on ${buttonPins(model).map((pin) => padLabel(model.board, pin)).join(', ')}.`,
    ...padWords(model),
    `Fonts chosen: ${fonts.map((f) => quoted(f)).join(', ') || 'none'}.${voice ? ` Voice pack: ${quoted(voice)}.` : ''}`,
    `Presets: ${model.presets.length || 'none'}`,
    ...model.presets.map((_p, i) => presetWords(model, i, styles, there, firmware)),
  ].join('\n');
}

/** The presets on the saber itself in words. */
export function saberWords(saber: string, live: boolean, info: { presets: PresetRecord[]; currentPreset: number | null; tracks: string[]; fonts: string[] }, model: SaberConfigModel, styles: readonly LookDef[], firmware: FirmwareManifest | null | undefined): string {
  const own: SaberConfigModel = { ...model, presetsFrom: undefined, presets: info.presets.map((p) => ({ name: p.name, font: p.font, track: p.track })) };
  return [
    `What is on ${quoted(saber)} ${live ? 'now' : 'as last read, since the saber is not plugged in'}.${firmware ? '' : ' Its firmware was not built by Hiltwright, so its styles have no names here.'}`,
    ...own.presets.map((_p, i) => `${presetWords(own, i, styles, info.presets, firmware)}${live && info.currentPreset === i ? ' (the one in use)' : ''}`),
    info.fonts.length ? `Fonts on its card: ${info.fonts.map((f) => quoted(f)).join(', ')}.` : '',
    info.tracks.length ? `Tracks on its card: ${info.tracks.slice(0, 40).map((t) => quoted(t)).join(', ')}.` : '',
  ].filter(Boolean).join('\n');
}

const MOST = 60;
/** The styles there are, in words, narrowed by a word. */
export function stylesWords(styles: readonly LookDef[], search: string | null, firmware: FirmwareManifest | null | undefined): string {
  const asked = (search ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const found = styles.filter((l) => { const t = `${l.name} ${l.by} ${l.description} ${l.roles.map((r) => ROLE_WORDS[r]).join(' ')}`.toLowerCase(); return asked.every((w) => t.includes(w)); });
  if (!found.length) return `No style matches ${quoted(search)}. Try one word, or none for all ${styles.length}.`;
  const has = new Set((firmware?.looks ?? []).map((l) => l.id));
  return [
    ...found.slice(0, MOST).map((l) => `${l.id}: ${quoted(l.name)}, for ${l.roles.map((r) => ROLE_WORDS[r]).join(' or ')}${l.source === 'starter' ? '' : ', the owner\'s'}${has.has(l.id) ? ', in the saber\'s firmware' : ''}. ${l.args.length ? `Settings: ${l.args.map((n) => argInfo(n).name).join(', ')}. ` : ''}${l.description.replace(/\s+/g, ' ').slice(0, 110)}`),
    found.length > MOST ? `And ${found.length - MOST} more: narrow the list with a word.` : '',
  ].filter(Boolean).join('\n');
}
