// What the assistant does in the app, one function for each tool in shared/appTools.ts. Each goes through the same
// paths as the page's own buttons (saving the setup, writing to the saber, saving a style), so what holds the owner
// back holds the assistant back too: the tour, a borrowed card, a style not saved yet, a job that is running.
//
// Three rules. A change to the setup happens at once, says what it did, and can be undone in the chat. Anything written
// to a plugged-in saber, and saving over a style that is saved already, waits for the owner's yes. And a request that
// does not fit what the app has changes nothing, and says why.

import { anotherColour, assistantColour, bestMatches, canSimulateLook, colourNamed, findFonts, followerStyles, formatBuiltin, formatStyleArgs, knownSaber, lookAtSlot, parseBuiltin, registerLookSim, rgbTemplate, soundWishes, soundWords, starterLookFor, styleParts, stylesMeant, swatchHex, wasRejected, type KnownFont, type LookDef, type SaberConfigModel, type SoundFacts } from '@hiltwright/core';
import { APP_PAGES, APP_PARTS, LOOK_UPS, SABER_EFFECTS, SHOW_ON, isAppPage, isShowKind, type AppPage, type AppPart, type AppToolName, type AppToolResult, type ShowKind } from '../../shared/appTools';
import type { AssistantProposal } from '../../shared/assistant';
import { THEMES } from '../../shared/themes';
import { ROLE_WORDS, quoted } from './assistantContext';
import { stepTitle } from './installSteps';
import { byName, near, onPresets, plural, presetsAfter, readChanges, readSettings, saberWords, setupWords, settingWords, settingWordsForAi, stylesFrom, stylesWords, styleCalled, summed, type PresetRow } from './assistantEdits';
import type { Board } from './board';
import { SABER_SETTINGS } from './Controls';
import { errorText } from './errorText';
import { favouritesFirst, setFavouritesFirst } from './favouritesFirst';
import { movesFor } from './flourish';
import { findLabelled, findPart, findTarget, frame, itemOf, itemsShown, reveal, sleep, tabHolding, waitFor, waitForPart, type Target } from './pageParts';
import { pageText } from './pageText';
import { chosenFonts, presetsUsing, withFontChosen, withFontDropped, withPresetFonts } from './saberFonts';
import { draftModel, guessBlades, presetBase, withPresetRenamed } from './saberModel';
import { splitFont } from './presetFields';
import { fontLibraryList, fontMeasures, packList, voicePackList } from './sharedLists';
import { inDemoRoom, type ToShow } from './showing';
import { withSlotChoice } from './slotModel';
import type { EditorHandle } from './StyleEditor';
import { mergeArgs, modelAfterPutIn, planPutIn, slotArgs, type PutInPlan } from './styleToSaber';
import { chooseTheme, currentTheme } from './theme';
import { tourLocked } from './tourLock';
import { workNow } from './work';
import { flowStatus, nextStep, type Workspace } from './workspace';

/** The app as it stands at this instant (App.tsx makes one each time it draws). */
export interface AppHandle {
  page: AppPage;
  ws: Workspace;
  /** The same for the saber that is plugged in, whichever is picked. */
  liveWs: Workspace;
  board: Board;
  /** The open style editor, or null on every other page. */
  editor: EditorHandle | null;
  /** Open a page. False: the owner stayed where a style is not saved yet. */
  go(page: AppPage): Promise<boolean>;
  /** Open a page and have it pick one thing out (showing.ts). False as above. */
  show(page: AppPage, item: ToShow): Promise<boolean>;
  /** Open the style editor on a saved style, or a new one. False as above. */
  openEditor(look: LookDef | null): Promise<boolean>;
  /** Ring something on the page. */
  point(at: Target): void;
  /** Have the page that is open read its values again. */
  refresh(): void;
}
/** How an action speaks with the owner: the chat (Assistant.tsx). */
export interface ActionUi {
  /** Say what was done. `undo` takes it back, and gives why not when it cannot. */
  done(text: string, undo?: () => Promise<string | null>): void;
  /** Ask first. */
  ask(text: string, yes: string): Promise<boolean>;
  /** The owner pressed Stop: nothing more is begun. */
  stopped(): boolean;
}
type App = () => AppHandle;

const api = () => window.hiltwright;
const good = (text: string): AppToolResult => ({ ok: true, text });
const bad = (text: string): AppToolResult => ({ ok: false, text });
const STAYED = 'The owner stayed with the style they have open, which is not saved yet. Nothing was changed.';
const NOT_NOW = 'The owner pressed "Not now", so nothing was changed.';

/** Wait for the app to show a change, as it does a moment after one is made. */
async function settle(there: () => boolean, ms = 1500): Promise<boolean> {
  const until = Date.now() + ms;
  while (!there()) { if (Date.now() > until) return false; await sleep(20); }
  return true;
}
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const listOf = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()) : []);

// ---------- the setup: the list for the next install ----------

function setup(app: App): { ws: Workspace; saber: NonNullable<Workspace['saber']>; model: SaberConfigModel } {
  const { ws } = app();
  if (!ws.saber || !ws.model) throw new Error(ws.loading ? 'Hiltwright is still reading the sabers it knows. Try again in a moment.' : 'There is no saber to set up yet. One appears when it is plugged in, or change_saber can plan one.');
  return { ws, saber: ws.saber, model: ws.model };
}
const recordOf = (app: App, id: string) => { const { board } = app(); return board.saber?.id === id ? board.saber : board.library.find((s) => s.id === id) ?? null; };

/** A list for the next install, begun from what the saber has now where there is none yet (as Presets does). */
const listStarted = (ws: Workspace, next: SaberConfigModel): SaberConfigModel => (next.presetsFrom ? next : { ...next, presetsFrom: { name: 'edits made here', at: new Date().toISOString(), ...(presetBase(ws.info) ? { base: presetBase(ws.info) } : {}) } });

/** Save a changed setup, and say so with a way back. */
async function saveSetup(app: App, ui: ActionUi, next: SaberConfigModel, said: string): Promise<void> {
  const busy = workNow();
  if (busy.length) throw new Error('Hiltwright is busy with a job that uses the setup, such as a build or a copy. Nothing was changed. Try again when it has finished.');
  const { ws, saber } = setup(app);
  const before = saber.model; const id = saber.id;
  await ws.saveModel(next);
  await settle(() => recordOf(app, id)?.model !== before);
  const after = JSON.stringify(recordOf(app, id)?.model ?? null);
  ui.done(said, async () => {
    const now = recordOf(app, id);
    if (!now) return 'That saber is no longer in Hiltwright.';
    if (JSON.stringify(now.model ?? null) !== after) return `The setup of ${now.name} has changed again since. Undo the later change first.`;
    if (workNow().length) return 'Hiltwright is busy with a job that uses the setup. Try again when it has finished.';
    await app().board.updateSaber({ model: before ?? null }, id);
    await settle(() => JSON.stringify(recordOf(app, id)?.model ?? null) !== after);
    return null;
  });
}

/** Every font there is to name: in the library, with Hiltwright, on the list already, or on the saber's card. */
async function fontsKnown(model: SaberConfigModel | null, onCard: readonly string[]): Promise<string[]> {
  const [lib, packs] = await Promise.all([fontLibraryList.load().catch(() => []), packList.load().catch(() => [])]);
  const out: string[] = [];
  for (const f of [...lib.map((x) => x.folder), ...packs.filter((p) => p.kind === 'font' && p.allow.copyToCard).map((p) => p.name), ...chosenFonts(model), ...onCard]) {
    if (f && f !== 'common' && !out.some((o) => o.toLowerCase() === f.toLowerCase())) out.push(f);
  }
  return out;
}

async function stylesKnown(model: SaberConfigModel | null): Promise<LookDef[]> {
  const saved = await api().looks.list();
  for (const l of saved) registerLookSim(l);
  return stylesFrom(saved, model);
}

async function chooseFonts(a: Record<string, unknown>, app: App, ui: ActionUi): Promise<AppToolResult> {
  const { ws, model } = setup(app);
  const known = await fontsKnown(model, ws.info?.fonts ?? []);
  let next = model; const said: string[] = [];
  for (const name of listOf(a.add)) {
    const f = byName(known, name, (x) => x);
    if (!f) throw new Error(`There is no single font called ${quoted(name)}. Nothing was changed. look_up fonts lists what there is.`);
    if (chosenFonts(next).some((x) => x.toLowerCase() === f.toLowerCase())) continue;
    next = withFontChosen(next, f); said.push(`added the font ${quoted(f)}`);
  }
  for (const name of listOf(a.drop)) {
    const f = byName(chosenFonts(next), name, (x) => x);
    if (!f) throw new Error(`${quoted(name)} is not among the fonts chosen. Nothing was changed.`);
    const without = withFontDropped(next, f);
    if (!without) throw new Error(`${quoted(f)} is still used by ${presetsUsing(next, f).map((i) => `preset ${i + 1}`).join(', ')}, so it stays until those have another font. Nothing was changed.`);
    next = without; said.push(`took off the font ${quoted(f)}`);
  }
  const voice = str(a.voice_pack);
  if (voice) {
    const { packs } = await voicePackList.load();
    const p = packs.find((x) => x.id === voice) ?? byName(packs, voice, (x) => x.name);
    if (!p) throw new Error(`There is no single voice pack called ${quoted(voice)}. Nothing was changed. The voice packs are: ${packs.map((x) => x.name).join(', ')}.`);
    if (p.id !== model.voicePack) { next = { ...next, voicePack: p.id }; said.push(`chose the voice ${quoted(p.name)}`); }
  }
  if (!said.length) return good('The setup has all of that already, so nothing was changed.');
  await saveSetup(app, ui, next, `${summed(said)}.`);
  return good(`Done: ${said.join('; ')}. The fonts go onto the card on Install › Card, which the owner starts. Fonts chosen now: ${chosenFonts(next).join(', ') || 'none'}.`);
}

async function changeSetupPresets(a: Record<string, unknown>, app: App, ui: ActionUi): Promise<AppToolResult> {
  const { ws, model } = setup(app);
  const fonts = await fontsKnown(model, ws.info?.fonts ?? []);
  const { rows, said } = presetsAfter(model.presets, readChanges(a.changes), { font: (n) => byName(fonts, n, (x) => x), fonts, onSaber: false });
  if (!said.length) return good('The presets are like that already, so nothing was changed.');
  await saveSetup(app, ui, withPresetFonts(listStarted(ws, { ...model, presets: rows })), `${summed(said)}.`);
  return good(`Done, in the setup for the next install: ${said.join('; ')}. The list is now: ${rows.map((p, i) => `${i + 1} ${quoted(p.name)}`).join(', ') || 'empty'}.`);
}

/** The presets and the blade a put_style means, checked. */
function slotsAsked(a: Record<string, unknown>, model: SaberConfigModel, count: number): { presets: number[]; blade: number } {
  const presets = [...new Set((Array.isArray(a.presets) ? a.presets : []).filter((n): n is number => Number.isInteger(n)))];
  if (!presets.length) throw new Error('Say which presets, by number.');
  for (const n of presets) if (n < 1 || n > count) throw new Error(`There is no preset ${n}: there ${count === 1 ? 'is 1 preset' : `are ${count} presets`}. Nothing was changed.`);
  const main = model.blades.findIndex((b) => b.role === 'main');
  const blade = Number.isInteger(a.blade) ? (a.blade as number) : (main < 0 ? 0 : main) + 1;
  if (!model.blades[blade - 1]) throw new Error(`There is no blade ${blade}. The blades are: ${model.blades.map((b, i) => `${i + 1} ${ROLE_WORDS[b.role]}`).join(', ')}. Nothing was changed.`);
  return { presets, blade };
}
function styleAsked(a: Record<string, unknown>, styles: LookDef[], role: SaberConfigModel['blades'][number]['role']): LookDef | null {
  const id = str(a.style);
  if (!id) return null;
  const look = styleCalled(styles, id);
  if (!look) throw new Error(`There is no single style called ${quoted(id)}. Nothing was changed. look_up styles lists them.`);
  if (!look.roles.includes(role)) throw new Error(`${quoted(look.name)} is for the ${look.roles.map((r) => ROLE_WORDS[r]).join(' or ')}, not the ${ROLE_WORDS[role]}. Nothing was changed.`);
  return look;
}
/** One thing done, and the preset it was done on. */
type Act = Parameters<typeof onPresets>[0][number];
const presetName = (p: { name: string } | undefined, n: number) => `${quoted(p?.name || `preset ${n}`, 40)}`;

async function putStyleInSetup(a: Record<string, unknown>, app: App, ui: ActionUi): Promise<AppToolResult> {
  const { ws, saber, model } = setup(app);
  const styles = await stylesKnown(model);
  const { presets, blade } = slotsAsked(a, model, model.presets.length);
  const role = model.blades[blade - 1].role;
  const chosen = styleAsked(a, styles, role);
  // Positions on the saber mean this list only while no list of its own waits for the next install.
  const there = model.presetsFrom ? null : ws.info?.presets ?? null;
  let next = model; const said: string[] = []; const acts: Act[] = [];
  for (const n of presets) {
    const i = n - 1; const p = model.presets[i];
    const onSaber = there?.[i]?.styles[blade - 1] ? parseBuiltin(there[i].styles[blade - 1]) : null;
    const wasId = p.looks?.[blade - 1] ?? (onSaber && saber.firmware ? lookAtSlot(saber.firmware, onSaber.preset, onSaber.blade)?.id : null) ?? null;
    const was = wasId ? styles.find((l) => l.id === wasId) ?? null : null;
    if (!chosen && wasId && !was) throw new Error(`The style on ${presetName(p, n)} is not in Styles any more, so its settings cannot be changed here. Choose a style for it.`);
    const look = chosen ?? was ?? starterLookFor(role);
    const tried = readSettings(a.settings, look);
    const had = slotArgs(model, there, i, blade, saber.firmware);
    const merged = mergeArgs(look, had, tried);
    if (look.id === wasId && merged.args === mergeArgs(look, had, new Map()).args) continue;
    next = withSlotChoice(next, i, blade, look, merged.args);
    said.push(look.id === wasId ? `changed ${quoted(look.name)} on ${presetName(p, n)} to ${settingWordsForAi(tried)}` : `put ${quoted(look.name)} on ${presetName(p, n)}${tried.size ? ` with ${settingWordsForAi(tried)}` : ''}`);
    acts.push({ act: chosen && look.id !== wasId ? `put ${quoted(look.name)}${tried.size ? ` with ${settingWords(tried)}` : ''}` : `set ${settingWords(tried)}`, on: presetName(p, n) });
  }
  if (!said.length) return good('Those presets have that already, so nothing was changed.');
  const on = blade === 1 && role === 'main' ? '' : `, blade ${blade} (${ROLE_WORDS[role]})`;
  await saveSetup(app, ui, listStarted(ws, next), `${summed(onPresets(acts, model.presets.length))}${on}.`);
  return good(`Done, in the setup for the next install${on}: ${said.join('; ')}. The saber shows this after the owner builds and installs.`);
}

// ---------- the saber that is plugged in ----------

function live(app: App): { ws: Workspace; saber: NonNullable<Workspace['saber']>; info: NonNullable<Workspace['info']>; model: SaberConfigModel; staged: boolean } {
  const { liveWs: ws, board } = app();
  if (!ws.live || !ws.saber || !ws.info || !ws.model) throw new Error('No saber is plugged in and answering, so nothing can be changed on it now. The setup can still be changed.');
  if (ws.info.sdMissing) throw new Error(`${ws.saber.name} says it cannot read its SD card, so nothing can be changed on it now.`);
  if (board.card.shared) throw new Error(`The card of ${ws.saber.name} is borrowed by this computer, so nothing can be sent to the saber. The owner can give the card back on Live › Card.`);
  if (workNow().length) throw new Error('Hiltwright is busy with a job. Nothing was sent to the saber. Try again when it has finished.');
  const staged = !!ws.model.presetsFrom;
  // The saber's own list, while another waits for the next install (as Live › Presets works it out).
  const { presetsFrom: _waiting, ...own } = ws.saber.model ?? ws.model;
  return { ws, saber: ws.saber, info: ws.info, staged, model: staged ? draftModel(ws.info, { ...ws.saber, model: own }) : ws.model };
}
/** Why the last write to the saber failed, as the page says it. */
const whyNot = (board: Board) => (board.save.kind === 'failed' ? board.save.error : 'the saber did not confirm it');
/** What a write taught about the saber's own list is kept with its setup, unless a list for the next install is waiting there. */
async function keepLive(app: App, change: (m: SaberConfigModel) => SaberConfigModel | null, staged: boolean, was: SaberConfigModel): Promise<void> {
  const next = staged ? null : change(was);
  if (next) await app().liveWs.saveModel(next);
}

async function changeSaberPresets(a: Record<string, unknown>, app: App, ui: ActionUi): Promise<AppToolResult> {
  const { saber, info } = live(app);
  const changes = readChanges(a.changes);
  const fonts = info.fonts.filter((f) => f !== 'common');
  const opts = { font: (n: string) => byName(fonts, n, (x) => x), fonts, onSaber: true };
  const list = (): PresetRow[] => (app().liveWs.info?.presets ?? []).map((p) => ({ name: p.name, font: p.font, track: p.track }));
  const shown = JSON.stringify(list());
  const { said } = presetsAfter(list(), changes, opts);
  if (!said.length) return good('The presets on the saber are like that already, so nothing was changed.');
  if (!(await ui.ask(`Change the presets on ${saber.name} now? ${summed(said, 6)}.`, 'Change them'))) return bad(NOT_NOW);
  live(app);
  if (app().liveWs.saber?.id !== saber.id || JSON.stringify(list()) !== shown) return bad('The presets on the saber changed while the owner was being asked. Nothing was changed. Look them up again.');
  const did: string[] = [];
  const end = (why: string) => { if (did.length) ui.done(`${summed(did)} on ${saber.name}.`); return bad(`${did.length ? `Done: ${did.join('; ')}. The rest was not done: ` : 'Nothing was changed: '}${why}`); };
  for (const c of changes) {
    if (ui.stopped()) return end('the owner pressed Stop.');
    const now = list();
    const step = presetsAfter(now, [c], opts);
    if (!step.said.length) continue;
    const i = c.preset! - 1; const { board, liveWs } = app();
    const was = liveWs.model!; const waits = !!was.presetsFrom;
    if (liveWs.info?.currentPreset !== i && !(await board.choosePreset(i))) return end(whyNot(app().board));
    let ok = false;
    if (c.do === 'edit') {
      const [had, has] = [now[i], step.rows[i]];
      const patch = { ...(has.name !== had.name ? { name: has.name } : {}), ...(has.font !== had.font ? { font: has.font } : {}), ...(has.track !== had.track ? { track: has.track } : {}) };
      ok = await board.editPreset(patch, `Assistant: ${step.said.join(', ')}`);
      // A rename keeps the preset's chosen styles under its new name, as on Live › Presets.
      if (ok && patch.name !== undefined) await keepLive(app, (m) => withPresetRenamed(m, i, patch.name!), waits, was);
    } else if (c.do === 'move') ok = await board.movePreset(c.to! - 1);
    else if (c.do === 'copy') ok = await board.duplicatePreset();
    else ok = await board.deletePreset();
    // The next change counts from the list this one left, so the app has to show that first.
    const want = JSON.stringify(step.rows.map((p) => p.name));
    if (ok) await settle(() => JSON.stringify(list().map((p) => p.name)) === want);
    if (!ok) return end(whyNot(app().board));
    did.push(...step.said);
  }
  ui.done(`${summed(did)} on ${saber.name}. History on Live › Presets has the list as it was.`);
  return good(`Done on the saber, which confirmed it: ${did.join('; ')}.`);
}

async function putStyleOnSaber(a: Record<string, unknown>, app: App, ui: ActionUi): Promise<AppToolResult> {
  const { saber, info, model, staged } = live(app);
  const styles = await stylesKnown(model);
  const { presets, blade } = slotsAsked(a, model, info.presets.length);
  const role = model.blades[blade - 1].role;
  const chosen = styleAsked(a, styles, role);
  const firmware = saber.firmware;
  if (!firmware) return bad(`Hiltwright did not build the firmware on ${saber.name}, so it does not know which styles are in it, and cannot change them on the saber. A style can be put in the setup for the next install.`);
  type Write = { i: number; style: string; look: LookDef | null; plan: PutInPlan | null; words: string; act: Act };
  const writes: Write[] = [];
  for (const n of presets) {
    const i = n - 1; const rec = info.presets[i]; const slot = rec.styles[blade - 1] ? parseBuiltin(rec.styles[blade - 1]) : null;
    if (!chosen) {
      const had = slot ? lookAtSlot(firmware, slot.preset, slot.blade) : null;
      if (!slot || !had) throw new Error(`Hiltwright does not know the style on ${presetName(rec, n)}, blade ${blade}. Nothing was changed. Choose a style for it.`);
      const tried = readSettings(a.settings, had);
      if (!tried.size) throw new Error('Say which style to put on, or which settings to change.');
      const look = styles.find((l) => l.id === had.id) ?? null;
      const args = new Map([...slotArgs(model, info.presets, i, blade, firmware)].filter(([k]) => had.args.includes(k)));
      for (const [k, v] of tried) args.set(k, v);
      writes.push({ i, look, plan: null, style: formatBuiltin({ preset: slot.preset, blade: slot.blade, args: formatStyleArgs(args) || null }), words: `${settingWordsForAi(tried)} for ${quoted(had.name)} on ${presetName(rec, n)}`, act: { act: settingWords(tried), on: presetName(rec, n) } });
      continue;
    }
    const tried = readSettings(a.settings, chosen);
    const plan = planPutIn({ model, firmware, saberPresets: info.presets, live: true, locked: null, look: chosen, preset: i, blade, tried });
    if (plan.kind === 'already') continue;
    if (plan.kind !== 'live') throw new Error(`${quoted(chosen.name)} is not in the firmware on ${saber.name}${firmware.looks.some((l) => l.id === chosen.id) ? ' as it is now, since it was changed after the last install' : ''}, so it cannot go on the saber itself. Nothing was changed. Put it in the setup: it reaches the saber with the next install.`);
    const act = (inWords: typeof settingWords) => `${quoted(chosen.name)}${tried.size ? ` with ${inWords(tried)}` : ''}`;
    writes.push({ i, look: chosen, plan, style: plan.style, words: `${act(settingWordsForAi)} on ${presetName(rec, n)}`, act: { act: act(settingWords), on: presetName(rec, n) } });
  }
  if (!writes.length) return good('The saber has that already, so nothing was changed.');
  if (!(await ui.ask(`Put this on ${saber.name} now? ${summed(onPresets(writes.map((w) => w.act), info.presets.length, 6), 6)}.`, 'Put it on'))) return bad(NOT_NOW);
  const did: string[] = []; const doneSo = () => `Put ${summed(onPresets(writes.slice(0, did.length).map((w) => w.act), info.presets.length))} on ${saber.name}.`;
  const end = (why: string) => { if (did.length) ui.done(doneSo()); return bad(`${did.length ? `Done: ${did.join('; ')}. The rest was not done: ` : 'Nothing was changed: '}${why}`); };
  const main = model.blades.findIndex((b) => b.role === 'main');
  for (const w of writes) {
    if (ui.stopped()) return end('the owner pressed Stop.');
    const now = live(app); const rec = now.info.presets[w.i];
    if (now.saber.id !== saber.id || !rec || rec.styles[blade - 1] !== info.presets[w.i].styles[blade - 1]) return end('the presets on the saber changed in the meantime. Look them up again.');
    // Blades that follow the main blade's colour change with it, as they do on Live › Presets.
    const followers = blade === main + 1 ? followerStyles(firmware, rec, main, w.style) : {};
    if (!(await app().board.setPresetStyles(w.i, { ...followers, [blade]: w.style }, `Assistant: ${w.words}`))) return end(whyNot(app().board));
    await keepLive(app, (m) => (w.look ? (w.plan ? modelAfterPutIn(m, w.plan, w.look, w.i, blade) : withSlotChoice(m, w.i, blade, w.look, null)) : null), staged, now.model);
    await settle(() => app().liveWs.info?.presets[w.i]?.styles[blade - 1] === w.style, 600);
    did.push(w.words);
  }
  ui.done(`${doneSo()} History on Live › Presets has the list as it was.`);
  return good(`Done on the saber, which confirmed it: ${did.join('; ')}. A blade that is on shows a colour change once it has been off.`);
}

async function adjustSaber(a: Record<string, unknown>, app: App, ui: ActionUi): Promise<AppToolResult> {
  const { saber } = live(app);
  const numberFrom = (v: unknown, what: string, min: number, max: number): number | null => {
    if (v === null || v === undefined) return null;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw new Error(`${what} goes from ${min} to ${max}. Nothing was changed.`);
    return v;
  };
  const percent = numberFrom(a.brightness, 'Brightness', 10, 100);
  const wanted: [key: string, value: number][] = ([['volume', numberFrom(a.volume, 'Volume', 0, 3000)], ['dimming', percent === null ? null : Math.max(1638, Math.round((percent / 100) * 16384))], ['clash', numberFrom(a.clash, 'Clash sensitivity', 1, 8)]] as [string, number | null][])
    .filter((x): x is [string, number] => x[1] !== null);
  const effect = SABER_EFFECTS.find((e) => e === a.effect) ?? null;
  if (!wanted.length && !effect) throw new Error('Say what to change, or which effect to play.');
  const ask = async (cmd: string): Promise<number | null> => {
    const r = await app().board.send(cmd, { idleMs: 400 });
    const line = r.lines.find((l) => /^-?\d+(\.\d+)?$/.test(l.trim()));
    return wasRejected(r.lines) || !line ? null : Number(line);
  };
  const rows: { s: (typeof SABER_SETTINGS)[number]; value: number; was: number }[] = [];
  for (const [key, value] of wanted) {
    const s = SABER_SETTINGS.find((x) => x.key === key)!; const was = await ask(s.get);
    if (was === null) throw new Error(`The firmware on ${saber.name} cannot change its ${s.label.toLowerCase()} from the app. Nothing was changed.`);
    rows.push({ s, value, was });
  }
  const shown = (r: (typeof rows)[number], v: number) => `${r.s.show(v)}${r.s.unit}`;
  const PLAY: Record<(typeof SABER_EFFECTS)[number], string> = { on: 'ignite the blade', off: 'retract the blade', clash: 'play a clash', blast: 'play a blaster shot', force: 'play the Force effect', stab: 'play a stab' };
  if (effect && effect !== 'on' && effect !== 'off' && (await ask('get_on')) === 0) throw new Error('That effect needs the blade on, and it is off. Ignite it first. Nothing was changed.');
  const parts = [...rows.map((r) => `set the ${r.s.label.toLowerCase()} to ${shown(r, r.value)} (now ${shown(r, r.was)})`), ...(effect ? [PLAY[effect]] : [])];
  const text = `${summed(parts, 6)} on ${saber.name}?${effect === 'on' ? ' Keep the blade clear of people and anything breakable.' : ''}`;
  if (!(await ui.ask(text, effect === 'on' ? 'Ignite it' : 'Do it'))) return bad(NOT_NOW);
  if (live(app).saber.id !== saber.id) return bad('Another saber is plugged in now. Nothing was changed.');
  const said: string[] = [];
  for (const r of rows) {
    await app().board.send(r.s.set(r.value), { idleMs: 400 });
    const has = await ask(r.s.get);
    if (has === null) { app().refresh(); return bad(`The saber did not say what its ${r.s.label.toLowerCase()} is now. ${said.length ? `Done before that: ${said.join('; ')}.` : ''}`); }
    said.push(`the ${r.s.label.toLowerCase()} is ${shown(r, has)}, and was ${shown(r, r.was)}`);
  }
  if (effect) {
    const r = await app().board.send(effect, { idleMs: 700 });
    if (wasRejected(r.lines)) return bad(`The saber does not know the command for that effect.${said.length ? ` Done: ${said.join('; ')}.` : ''}`);
    said.push(`the saber was told to ${PLAY[effect]}`);
  }
  app().refresh();
  ui.done(`${summed(said, 6)}.`, rows.length ? async () => {
    if (app().liveWs.saber?.id !== saber.id) return `${saber.name} is not plugged in now.`;
    try { live(app); } catch (err) { return errorText(err); }
    for (const r of rows) await app().board.send(r.s.set(r.was), { idleMs: 400 });
    app().refresh();
    return null;
  } : undefined);
  return good(`Done on ${saber.name}: ${said.join('; ')}.`);
}

// ---------- pages, and showing things on them ----------

const BEFORE: Partial<Record<AppPart, string>> = {
  'build-workspace': 'build-tab-backups', 'demo-panel': 'demo-tab-blade',
  'settings-theme': 'settings-tab-appearance', 'settings-fonts': 'settings-tab-fonts', 'settings-assistant': 'settings-tab-assistant', 'settings-updates': 'settings-tab-updates',
};

async function goTo(a: Record<string, unknown>, app: App): Promise<AppToolResult> {
  const { page } = a;
  if (!isAppPage(page)) throw new Error(`There is no page called ${quoted(str(page))}.`);
  if (app().page === page) return good(`${APP_PAGES[page]} is open already.`);
  if (!(await app().go(page))) return bad(STAYED);
  await settle(() => app().page === page);
  return good(`${APP_PAGES[page]} is open.`);
}

/** One thing that could be shown. `parts`: what is known of it, for matching the owner's words, its name first. */
interface Thing { id: string; name: string; parts: readonly string[] }

const calledThat = <T extends Thing>(things: readonly T[], asked: string): T[] => things.filter((t) => [t.name, t.id].some((x) => x.trim().toLowerCase() === asked.toLowerCase()));
/** The things an owner's words mean, best first: the one called that, else those whose words fit. */
function meant(things: readonly Thing[], asked: string): Thing[] {
  const called = calledThat(things, asked);
  return called.length ? called : bestMatches(asked, things, (t) => t.parts);
}

/** A font, how it was measured to sound, and the pages that can show it. */
interface FontThing extends Thing, KnownFont { on: Set<AppPage> }
/** Where a font goes when the page that is open cannot show it. */
const FONT_PAGES: readonly AppPage[] = ['library', 'fonts', 'demo', 'card', 'live-card'];

/** Every font that can be shown somewhere: in the library, with Hiltwright, chosen for the saber, or on its card. */
async function fontThings(app: App): Promise<FontThing[]> {
  const [lib, packs, heard] = await Promise.all([fontLibraryList.load().catch(() => []), packList.load().catch(() => []), fontMeasures.load().catch(() => null)]);
  const { ws, liveWs } = app(); const things: FontThing[] = [];
  const add = (id: string, on: readonly (AppPage | false)[], more: Partial<Thing> & { sound?: SoundFacts | null } = {}) => {
    let t = things.find((x) => x.id.toLowerCase() === id.toLowerCase());
    if (!t) things.push(t = { id, name: more.name || id, parts: more.parts ?? [id], sound: more.sound ?? null, on: new Set() });
    for (const p of on) if (p) t.on.add(p);
  };
  for (const f of lib) {
    add(f.folder, ['library', 'demo', !!ws.model && 'fonts'], {
      name: f.meta.name, sound: heard?.library[f.folder],
      parts: [`${f.meta.name} ${f.folder}`, `${f.meta.maker} ${f.meta.bundle ?? ''} ${f.support.smoothSwing ? 'smooth swing' : ''} ${f.support.tracks ? 'music tracks' : ''} ${f.meta.favourite ? 'favourite' : ''}`, f.meta.notes],
    });
  }
  for (const p of packs) if (p.kind === 'font') add(p.name, [p.allow.demoPlayback && 'demo', p.allow.copyToCard && !!ws.model && 'fonts'], { sound: heard?.packs[p.id] });
  for (const f of chosenFonts(ws.model)) add(f, ['card', 'fonts']);
  for (const f of liveWs.info?.fonts ?? []) if (f && f !== 'common') add(f, ['live-card']);
  return things.filter((t) => t.on.size);
}

/** The fonts an owner's words mean, best first: from the page that is open when it has one that will do, else from any. */
function fontsMeant(things: readonly FontThing[], asked: string, page: AppPage): { font: FontThing; short: string[] }[] {
  const called = calledThat(things, asked);
  if (called.length) return called.sort((a, b) => Number(b.on.has(page)) - Number(a.on.has(page))).map((font) => ({ font, short: [] }));
  const here = findFonts(asked, things.filter((t) => t.on.has(page)), (t) => t);
  if (here.length && !here[0].short.length) return here;
  const anywhere = findFonts(asked, things, (t) => t);
  return here.length && anywhere[0]?.short.length ? here : anywhere;
}
const measuredAs = (s: SoundFacts | null) => (s ? soundWords(s) : '');

function presetMeant(app: App, page: AppPage, asked: string): Thing[] {
  const ws = page === 'live-presets' ? app().liveWs : setup(app).ws;
  const rows = ws.model?.presets ?? [];
  if (!rows.length) throw new Error('There are no presets there yet.');
  const n = /^(?:preset|number|#)?\s*#?(\d{1,3})$/i.exec(asked);
  if (n && !rows[Number(n[1]) - 1]) throw new Error(`There is no preset ${n[1]}: the list has ${rows.length}.`);
  const things = rows.map((p, i): Thing => { const font = splitFont(p.font).folder; return { id: String(i), name: p.name.replace(/\s+/g, ' ').trim() || font || `Preset ${i + 1}`, parts: [p.name, font] }; });
  const found = n ? [things[Number(n[1]) - 1]] : meant(things, asked);
  return found.length ? found : things.length === 1 ? things : [];
}

async function show(a: Record<string, unknown>, app: App): Promise<AppToolResult> {
  const { what } = a; const asked = str(a.name).slice(0, 200);
  if (!isShowKind(what)) throw new Error(`"what" must be one of ${Object.keys(SHOW_ON).join(', ')}.`);
  if (!asked) throw new Error('Say what to show: its name, or what the owner said about it.');
  let colour = str(a.colour) ? assistantColour(str(a.colour)) : null;
  if (str(a.colour) && !colour) throw new Error('A colour is written as #rrggbb.');
  const pages: readonly AppPage[] = SHOW_ON[what];
  // The page that is open, when it has such things. The demo room, when they want one lit or heard. Else its usual page.
  let page = a.play === true && pages.includes('demo') ? 'demo' : pages.includes(app().page) ? app().page : pages[0];
  if (what === 'layer' && !app().editor) return bad('No style is open in the style editor, so there is no layer to show. open_style opens one.');

  let things: Thing[] = []; let found: Thing[]; let aside = ''; let moves = false; let told = (t: Thing) => quoted(t.name);
  if (what === 'style') {
    const styles = await stylesKnown(app().ws.model);
    const thing = (l: LookDef): Thing => ({ id: l.id, name: l.name, parts: styleParts(l) });
    things = styles.map(thing);
    const plays = (l: LookDef) => inDemoRoom(l, canSimulateLook);
    const called = calledThat(things, asked);
    // On a blade, one that plays there comes before one that does not, unless that one was asked for by its name.
    const here = page === 'demo' && !called.length ? stylesMeant(asked, styles.filter(plays)) : [];
    found = called.length ? called : (here.length ? here : stylesMeant(asked, styles)).map(thing);
    const look = styles.find((l) => l.id === found[0]?.id);
    // The colour their words ask for, or the well-known saber's. A style that is named after either has it already.
    const known = knownSaber(asked); const meantColour = known?.colour ?? colourNamed(asked);
    const named = !!look && (called.length > 0 || !!knownSaber(look.name) || colourNamed(look.name) === meantColour);
    const wanted = named ? null : meantColour;
    if (page === 'demo' && look && !plays(look)) { page = 'looks'; aside = ' The demo room cannot play this one, so it is on Styles instead.'; }
    if (page === 'demo' && look) {
      // What is on the blade is always said, the style's own colour too: else a model says "white" of a blade that is not.
      colour ??= wanted && assistantColour(wanted);
      const base = colour ?? look.defaults?.[1] ?? look.preview; const second = look.args.includes(2) ? look.defaults?.[2] ?? look.preview2 : null;
      if (!look.args.includes(1)) aside = colour ? ' It has no base colour to change, so the colour asked for is not on it.' : '';
      else {
        aside = ` Its base colour there is ${colour ? '' : 'its own, '}${rgbTemplate(base)}, which looks about ${swatchHex(base)} with the glow.`;
        if (colour && second && anotherColour(base, second)) aside += ` Its second colour is still its own, ${rgbTemplate(second)}, which looks about ${swatchHex(second)}, so the blade is not all one colour.`;
      }
    } else if (known && !named) aside += ` The colour of ${known.who}'s blade is ${known.colour}.`;
    moves = !!look && movesFor(look).length > 0;
  } else if (what === 'font') {
    const fonts = await fontThings(app); things = fonts;
    const fit = fontsMeant(fonts, asked, page); const best = fit[0];
    found = fit.map((f) => f.font);
    if (best) {
      const words = measuredAs(best.font.sound);
      if (words) aside = ` Measured from its sounds: ${words}.`;
      if (best.short.length) aside += ` None of the ${plural(fonts.filter((f) => f.sound).length, 'font')} that could be measured is really ${best.short.join(' or ')}: this one comes nearest.`;
      if (!best.font.on.has(page)) { const was = page; page = FONT_PAGES.find((p) => best.font.on.has(p))!; if (was === app().page) aside += ` ${APP_PAGES[was]} does not have it, so ${APP_PAGES[page]} was opened.`; }
      if (soundWishes(asked).length) told = (t) => { const w = measuredAs(fonts.find((f) => f.id === t.id)?.sound ?? null); return w ? `${quoted(t.name)} (${w})` : quoted(t.name); };
    }
  } else if (what === 'preset') {
    found = presetMeant(app, page, asked);
    things = found;
  } else {
    // The page itself knows best who and what is on it.
    if (!(await app().show(page, { what, id: '' }))) return bad(STAYED);
    await settle(() => app().page === page);
    await waitFor(() => (itemsShown(what).length ? true : null), 4000); await sleep(80);
    things = itemsShown(what).map((x) => ({ id: x.id, name: x.name, parts: [x.name, x.text] }));
    found = meant(things, asked);
  }
  const [it, ...others] = found;
  if (!it) return bad(`Nothing fits ${quoted(asked)}, so nothing was shown. There are: ${near([...new Set(things.map((t) => t.name))], asked)}.`);
  if (!(await app().show(page, { what, id: it.id, colour: page === 'demo' ? colour : null }))) return bad(STAYED);
  await settle(() => app().page === page);
  await sleep(80); // the page picks it out once it has drawn
  const name = what === 'preset' ? `preset ${Number(it.id) + 1}, ${quoted(it.name)}` : `${KIND_WORDS[what]} ${quoted(it.name)}`;
  const also = others.length ? ` Others that fit: ${others.map(told).join(', ')}.` : '';
  const r = page === 'demo' ? await seenInDemo(what, it.id, name, moves, app) : await seenOnPage(what, it.id, name, page, app);
  return r.ok ? good(`${r.text}${aside}${also}`) : r;
}
const KIND_WORDS: Record<Exclude<ShowKind, 'preset'>, string> = { style: 'the style', font: 'the font', saber: 'the saber', contributor: 'the contributor', theme: 'the theme', layer: 'the layer' };
const opening = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

async function seenOnPage(what: ShowKind, id: string, name: string, page: AppPage, app: App): Promise<AppToolResult> {
  const item = itemOf(what, id);
  const el = await waitFor(() => findTarget(item), 4000);
  if (!el) return bad(`${opening(name)} is not on ${APP_PAGES[page]} as it stands now. read_page says what is there.`);
  reveal(el, true, true); await frame();
  app().point(item);
  return good(`${opening(name)} is in view on ${APP_PAGES[page]}, with a ring around it.${what === 'theme' || what === 'saber' || page === 'live-presets' ? ' It was not chosen, only shown.' : ''}`);
}

/** The demo room does it at a pace the owner can follow (Demo.tsx): this waits until the blade is on. */
async function seenInDemo(what: ShowKind, id: string, name: string, moves: boolean, app: App): Promise<AppToolResult> {
  const panel = await waitForPart('demo-panel', 10_000);
  if (!panel) return bad('The demo room did not open. read_page says why.');
  reveal(panel, true); await frame();
  app().point('demo-panel');
  await sleep(300);
  if (!(await waitFor(() => findTarget(itemOf(what, id)), what === 'font' ? 40_000 : 14_000))) return bad(`${opening(name)} could not be put on in the demo room. read_page says what is there.`);
  const lit = await waitFor(() => (findPart('demo-deck')?.dataset.lit === 'true' ? true : null), 1000);
  const does = lit ? 'the blade has ignited' : 'the blade has not come on yet';
  return good(what === 'font'
    ? `${opening(name)} is loaded in the demo room, on the Sound tab, and ${does}. The saber swings by itself so the owner hears it.`
    : `${opening(name)} is on the blade in the demo room, chosen on the Blade tab, and ${does}.${moves ? ' The saber moves by itself to show what the style answers to.' : ''} The owner can drag the saber, and try hits with the buttons under the tabs.`);
}

async function pointAt(a: Record<string, unknown>, app: App): Promise<AppToolResult> {
  const label = str(a.label);
  if (a.part === null || a.part === undefined) return label ? pointAtLabel(label, null, app) : bad('Say which part of the page, or the words on it.');
  const part = str(a.part) as AppPart;
  if (!Object.hasOwn(APP_PARTS, part)) throw new Error('There is no part with that name.');
  const page = APP_PARTS[part];
  if (page && app().page !== page) { if (!(await app().go(page))) return bad(STAYED); await settle(() => app().page === page); }
  const first = BEFORE[part];
  if (first && !findPart(part)) { (await waitForPart(first, 1500))?.click(); await sleep(250); }
  const el = await waitForPart(part, 2000);
  if (!el) return bad(`That part is not on ${APP_PAGES[app().page]} as it stands now. read_page says what is there.`);
  if (label) return pointAtLabel(label, el, app);
  reveal(el, true); await frame();
  app().point(part);
  return good(`Ringed for the owner on ${APP_PAGES[app().page]}. The ring goes when they click.`);
}

/** Ring the one button, tab, field or heading that says `label`, in a part of the page or anywhere on it. */
async function pointAtLabel(label: string, part: HTMLElement | null, app: App): Promise<AppToolResult> {
  const main = document.querySelector('main.main');
  const find = () => (part && findLabelled(label, part)) ?? (main && findLabelled(label, main));
  // Not in sight, but in a tab of this page that is closed: that tab is opened first.
  const behind = main && !find() ? tabHolding(label, main) : null;
  if (behind) { behind.click(); await sleep(150); }
  const el = await waitFor(find, 1000);
  const where = APP_PAGES[app().page];
  if (!el) return bad(`Nothing on ${where} says ${quoted(label)} as it stands now. read_page gives the words that are there.`);
  // Opening a tab changes only what is in view. Every other button is left for the owner to press.
  const opens = el.getAttribute('role') === 'tab' && el.getAttribute('aria-selected') !== 'true';
  if (opens) { el.click(); await sleep(150); }
  reveal(el, true, true); await frame();
  app().point(el);
  return good(`Ringed ${quoted(label)} for the owner on ${where}${opens ? ', and opened that tab' : behind ? `, in the tab ${quoted((behind.textContent ?? '').trim())}, which was opened` : ''}. The ring goes when they click.`);
}

function readPage(app: App): AppToolResult {
  const main = document.querySelector('main.main');
  if (!main) return bad('The page could not be read.');
  return good(`${APP_PAGES[app().page]}, as the owner sees it now:\n${pageText(main)}`);
}

const MOST_FONTS = 80;
async function lookUp(a: Record<string, unknown>, app: App): Promise<AppToolResult> {
  const what = LOOK_UPS.find((x) => x === a.what); const search = str(a.search) || null;
  switch (what) {
    case 'setup': {
      const { ws, saber, model } = setup(app); const styles = await stylesKnown(model);
      const voice = model.voicePack ? (await voicePackList.load().catch(() => null))?.packs.find((p) => p.id === model.voicePack)?.name ?? null : null;
      return good(setupWords(saber.name, model, styles, ws.info?.presets ?? [], saber.firmware, chosenFonts(model), voice));
    }
    case 'saber': {
      const { liveWs: ws } = app();
      if (!ws.saber || !ws.info || !ws.model) return bad('Hiltwright has not read a saber yet.');
      if (!ws.info.presets.length) return good(`${ws.saber.name} has not been read yet, so nothing is known of its presets.`);
      return good(saberWords(ws.saber.name, ws.live, ws.info, ws.model, await stylesKnown(ws.model), ws.saber.firmware));
    }
    case 'sabers': {
      const { board, ws } = app();
      if (!board.library.length) return good('Hiltwright knows no saber yet.');
      return good(board.library.map((s) => {
        const here = board.status === 'connected' && board.saber?.id === s.id;
        const port = !!s.identity.usbSerial && board.plugged.some((p) => p.serial === s.identity.usbSerial);
        return `${quoted(s.name)}: ${here ? 'plugged in and connected' : port ? 'plugged in, not connected' : s.planned ? 'set up ahead, not seen yet' : 'not plugged in'}, ${plural(s.planned ? s.model?.presets.length ?? 0 : s.presets.length, 'preset')}${s.id === ws.saber?.id ? ', the one being worked on' : ''}`;
      }).join('\n'));
    }
    case 'fonts': {
      const [lib, packs, voices, heard] = await Promise.all([fontLibraryList.load(), packList.load().catch(() => []), voicePackList.load().catch(() => null), fontMeasures.load().catch(() => null)]);
      const chosen = new Set(chosenFonts(app().ws.model).map((f) => f.toLowerCase()));
      const rows = [
        ...lib.map((f) => ({ folder: f.folder, sound: heard?.library[f.folder] ?? null, text: `${quoted(f.folder)}${f.meta.name && f.meta.name !== f.folder ? `, called ${quoted(f.meta.name)}` : ''}${f.meta.maker ? `, by ${f.meta.maker}` : ''}${f.meta.favourite ? ', a favourite' : ''}${f.support.smoothSwing ? ', smooth swing' : ''}${f.support.tracks ? `, ${plural(f.support.tracks, 'music track')}` : ''}${f.meta.notes ? `. Notes: ${quoted(f.meta.notes, 100)}` : ''}` })),
        ...packs.filter((p) => p.kind === 'font' && p.allow.copyToCard && !lib.some((f) => f.folder.toLowerCase() === p.name.toLowerCase())).map((p) => ({ folder: p.name, sound: heard?.packs[p.id] ?? null, text: `${quoted(p.name)}, comes with Hiltwright` })),
      ].map((r) => ({ ...r, text: `${r.text}${r.sound ? `. Sound: ${soundWords(r.sound)}` : ''}${chosen.has(r.folder.toLowerCase()) ? ' (chosen for this saber)' : ''}` }));
      const asked = (search ?? '').toLowerCase().split(/\s+/).filter(Boolean); const bySound = soundWishes(search ?? '').length > 0;
      const nearest = bySound ? findFonts(search ?? '', rows, (r) => ({ parts: [r.text], sound: r.sound }), 12) : [];
      const found = nearest.length ? nearest.map((f) => f.font) : rows.filter((r) => asked.every((w) => r.text.toLowerCase().includes(w)));
      return good([
        nearest.length ? `By how they were measured, the nearest first${nearest[0].short.length ? `, though none is really ${nearest[0].short.join(' or ')}` : ''}:` : '',
        found.length ? found.slice(0, MOST_FONTS).map((r) => r.text).join('\n') : `No font matches ${quoted(search)}. There are ${rows.length} in all.`,
        found.length > MOST_FONTS ? `And ${found.length - MOST_FONTS} more: narrow the list with a word.` : '',
        voices ? `Voice packs: ${voices.packs.map((p) => p.name).join(', ')}.` : '',
      ].filter(Boolean).join('\n'));
    }
    case 'styles': {
      const { ws } = app();
      return good(stylesWords(await stylesKnown(ws.model), search, ws.saber?.firmware));
    }
    case 'check': {
      const { ws, saber, model } = setup(app);
      const r = await api().build.preview(model, saber.id);
      const say = (title: string, xs: string[]) => (xs.length ? `${title}\n${xs.map((x) => `- ${x}`).join('\n')}` : '');
      return good([
        say('These stop a build:', r.errors), say('Worth fixing or knowing:', r.warnings),
        r.errors.length || r.warnings.length ? '' : 'Nothing in the setup stops a build. Only a build proves that everything compiles.',
        `The steps: ${flowStatus(ws).map((s) => `${stepTitle(s.step)}: ${s.label}`).join('; ')}. The next one is ${stepTitle(nextStep(ws))}.`,
      ].filter(Boolean).join('\n'));
    }
    default: throw new Error(`"what" must be one of ${LOOK_UPS.join(', ')}.`);
  }
}

// ---------- styles, sabers and settings ----------

async function openStyle(a: Record<string, unknown>, app: App): Promise<AppToolResult> {
  const name = str(a.style);
  let look: LookDef | null = null;
  if (name) {
    const all = await stylesKnown(app().ws.model);
    look = styleCalled(all.filter((l) => l.source === 'built'), name);
    if (!look) return bad(styleCalled(all, name) ? `${quoted(name)} was not made in the style editor, so it cannot be opened there. propose_style with new_style can make one like it.` : `The owner has no single style called ${quoted(name)}. look_up styles lists them.`);
  }
  const old = app().editor;
  if (!(await app().openEditor(look))) return bad(STAYED);
  await settle(() => !!app().editor && app().editor !== old, 4000);
  const open = app().editor;
  if (!open) return bad('The style editor did not open.');
  const s = open.style();
  return good(look ? `${quoted(look.name)} is open in the style editor. Its code:\n${s.code}` : 'A new style is open in the style editor.');
}

async function saveStyle(app: App, ui: ActionUi): Promise<AppToolResult> {
  const { editor } = app();
  if (!editor) return bad('No style is open in the style editor, so there is nothing to save.');
  const name = editor.style().name;
  if (!editor.unsaved && editor.savedAs) return good(`${quoted(name)} is saved already. Its id is ${editor.savedAs}.`);
  if (editor.savedAs && !(await ui.ask(`Save the changes to ${quoted(name)}? The version saved before is replaced, and sabers set up with this style get the new one with their next install.`, 'Save it'))) return bad(NOT_NOW);
  if (app().editor !== editor) return bad('The style editor was closed in the meantime. Nothing was saved.');
  const look = await editor.save();
  ui.done(`Saved ${quoted(look.name)} to Styles.`);
  return good(`Saved to Styles as ${quoted(look.name)}. Its id is ${look.id}.`);
}

async function changeSaber(a: Record<string, unknown>, app: App, ui: ActionUi): Promise<AppToolResult> {
  const name = str(a.name).slice(0, 60);
  if (!name) throw new Error('Say the name.');
  const { board, ws } = app();
  if (a.do === 'pick') {
    const s = byName(board.library, name, (x) => x.name);
    if (!s) throw new Error(`There is no single saber called ${quoted(name)}. The sabers are: ${board.library.map((x) => quoted(x.name)).join(', ') || 'none'}.`);
    const from = ws.saber?.id;
    if (from !== s.id) { ws.choose(s.id); await settle(() => app().ws.saber?.id === s.id); }
    // One that is plugged in but not connected is connected to, as when it is picked in the Armory.
    const serial = s.identity.usbSerial; const here = board.status === 'connected' && board.saber?.id === s.id;
    const why = serial && !here && board.plugged.some((p) => p.serial === serial) ? await board.switchTo(serial, s.name) : null;
    if (from !== s.id) ui.done(`Picked ${s.name} to work on.`, from ? async () => { app().ws.choose(from); return null; } : undefined);
    return good(`${quoted(s.name)} is the saber worked on now.${why ? ` It is plugged in, but was not connected: ${why}` : ''}`);
  }
  if (a.do === 'rename') {
    const { saber } = setup(app); const old = saber.name; const { id } = saber;
    if (old === name) return good('The saber has that name already.');
    const rename = async (to: string) => {
      if (app().board.saber?.id === id) await app().board.renameSaber(to);
      else { await api().library.rename(id, to); await app().board.refreshLibrary(); }
      await settle(() => recordOf(app, id)?.name === to);
    };
    await rename(name);
    ui.done(`Renamed ${old} to ${name}.`, async () => { await rename(old); return null; });
    return good(`Renamed ${quoted(old)} to ${quoted(name)}. The name is Hiltwright's: nothing on the saber changed.`);
  }
  if (a.do === 'plan') {
    if (board.library.some((s) => s.name.toLowerCase() === name.toLowerCase())) throw new Error(`There is a saber called ${quoted(name)} already. Choose another name.`);
    const rec = await board.planSaber(name, { name: `hiltwright_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'saber'}`, board: 'V2', buttons: 2, prop: 'fett263', blades: guessBlades([132]), presets: [], looks: [], generator: `hiltwright ${api().appVersion}` });
    ws.choose(rec.id);
    await settle(() => app().ws.saber?.id === rec.id);
    ui.done(`Started a setup for ${name}.`);
    return good(`A setup for ${quoted(name)} is started, and is the one worked on now. Its board, blades and pins are the owner's to fill in on Install › Wiring. Fonts and presets can be chosen before that.`);
  }
  throw new Error('"do" must be pick, rename or plan.');
}

async function changeApp(a: Record<string, unknown>, app: App, ui: ActionUi): Promise<AppToolResult> {
  const said: string[] = []; const back: (() => Promise<void>)[] = [];
  const wanted = str(a.theme);
  const theme = wanted ? THEMES.find((t) => t.id === wanted) ?? byName(THEMES, wanted, (t) => t.name) : null;
  if (wanted && !theme) throw new Error(`There is no single theme called ${quoted(wanted)}. Nothing was changed. The themes are: ${THEMES.map((t) => `${t.name} (${t.about})`).join(' ')}`);
  if (theme && currentTheme().id !== theme.id) {
    const old = currentTheme().id;
    await chooseTheme(theme.id);
    said.push(`switched to the theme ${theme.name}`); back.push(async () => { await chooseTheme(old); });
  }
  if (typeof a.favourites_first === 'boolean' && favouritesFirst() !== a.favourites_first) {
    const to = a.favourites_first;
    setFavouritesFirst(to);
    said.push(to ? 'put favourite fonts first in lists' : 'put fonts back in their own order'); back.push(async () => setFavouritesFirst(!to));
  }
  if (!said.length) return good('The settings are like that already, so nothing was changed.');
  // Settings shows what it read when it opened.
  if (app().page === 'settings') app().refresh();
  ui.done(`${summed(said)}.`, async () => { for (const f of back) await f(); if (app().page === 'settings') app().refresh(); return null; });
  return good(`Done: ${said.join('; ')}.`);
}

const TOOLS: Record<AppToolName, (a: Record<string, unknown>, app: App, ui: ActionUi) => Promise<AppToolResult> | AppToolResult> = {
  go_to: goTo,
  show,
  point_at: pointAt,
  read_page: (_a, app) => readPage(app),
  look_up: lookUp,
  choose_fonts: chooseFonts,
  change_presets: (a, app, ui) => (a.where === 'saber' ? changeSaberPresets(a, app, ui) : changeSetupPresets(a, app, ui)),
  put_style: (a, app, ui) => (a.where === 'saber' ? putStyleOnSaber(a, app, ui) : putStyleInSetup(a, app, ui)),
  open_style: openStyle,
  save_style: (_a, app, ui) => saveStyle(app, ui),
  change_saber: changeSaber,
  adjust_saber: adjustSaber,
  change_app: changeApp,
};

/** Do one thing the assistant asked for. Never throws: what went wrong is the result. */
export async function runAppTool(name: AppToolName, args: unknown, app: App, ui: ActionUi): Promise<AppToolResult> {
  if (tourLocked()) return bad('The guided tour is running on an example saber, so nothing can be done until it ends.');
  try { return await TOOLS[name]((args && typeof args === 'object' ? args : {}) as Record<string, unknown>, app, ui); } catch (err) { return bad(errorText(err)); }
}

/**
 * Put a style the assistant made in the editor. A change to the open style goes in there, unless the owner changed it
 * meanwhile (`waiting`: theirs is left, and the chat offers the swap). A new style opens an editor of its own first.
 * `anyway`: the owner said to swap it in.
 */
export async function placeStyle(p: AssistantProposal, app: App, anyway = false): Promise<{ result: AppToolResult; waiting: boolean }> {
  if (tourLocked()) return { result: bad('The guided tour is running, so the style was not put in the editor.'), waiting: true };
  try {
    const open = app().editor;
    if (open && !p.fresh) {
      return open.take(p, anyway) ? { result: good('The style is in the editor as an unsaved change. The owner can undo it, edit it or save it.'), waiting: false }
        : { result: bad('The owner changed the style while you worked, so theirs was left in the editor. Yours is kept in the chat, where they can swap it in.'), waiting: true };
    }
    if (!(await app().openEditor(null))) return { result: bad('The owner stayed with the style they have open, which is not saved yet. Yours is kept in the chat, where they can open it.'), waiting: true };
    await settle(() => !!app().editor && app().editor !== open, 4000);
    const fresh = app().editor;
    if (!fresh || fresh === open || !fresh.take(p, true)) return { result: bad('The style editor did not open. Your style is kept in the chat.'), waiting: true };
    return { result: good('The new style is open in the style editor, not saved yet. The owner can edit it or save it.'), waiting: false };
  } catch (err) { return { result: bad(errorText(err)), waiting: true }; }
}
