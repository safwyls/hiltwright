// What the assistant is told of the app with a message: the page the owner is on, the saber worked on and how its setup
// stands. Pure: words from what the pages already show. Never a serial number, a port, a folder or an account, and no
// more than an answer needs, since every word counts towards the owner's plan: the rest is there to be looked up
// (assistantActions.ts look_up).

import { wiringConfirmed, type BladeRole, type SaberConfigModel } from '@hiltwright/core';
import { APP_PAGES, type AppPage } from '../../shared/appTools';
import type { Board } from './board';
import { noBattery } from './battery';
import { gapShort, padGaps, padNames, solderedOn } from './padGuess';
import { chosenFonts } from './saberFonts';
import { queuedLookIds } from './slotModel';
import { flowStatus, nextStep, type FlowStep, type Workspace } from './workspace';

/** Names are the owner's or a font maker's own words: kept to one short line, in quotation marks. */
export const quoted = (s: string | null | undefined, max = 60): string => { const t = (s ?? '').replace(/\s+/g, ' ').replace(/"/g, "'").trim(); return `"${t.length > max ? `${t.slice(0, max - 1)}…` : t}"`; };
export const ROLE_WORDS: Record<BladeRole, string> = { main: 'main blade', side: 'side blade', crystal: 'crystal', accent: 'accent', motor: 'motor' };
export const STEP_WORDS: Record<FlowStep, string> = { wiring: 'Wiring', fonts: 'Fonts', presets: 'Presets', card: 'Card', build: 'Build & Flash' };

export type AppState = {
  page: AppPage;
  ws: Pick<Workspace, 'saber' | 'info' | 'live' | 'model' | 'loading'>;
  /** The saber plugged in, when that is not the one picked. */
  other: string | null;
  board: Pick<Board, 'status' | 'error' | 'card' | 'save' | 'library'>;
  /** The style editor holds changes not saved yet. */
  unsavedStyle: boolean;
};

const osOf = (s: AppState): string | null => /\bv?(\d+(?:\.\d+)+)\b/.exec(s.ws.info?.version?.version ?? s.ws.saber?.firmware?.os ?? '')?.[1] ?? null;

/** How the plugged-in saber's card stands, when that is worth a word. */
function cardWords(s: AppState): string | null {
  if (!s.ws.live) return null;
  if (s.ws.info?.sdMissing) return 'The saber says it cannot read its SD card, so its presets cannot be changed now.';
  if (s.board.card.shared) return 'Its card is borrowed by this computer, so nothing can be sent to the saber until the card is given back.';
  return null;
}

/** The wiring is Hiltwright's guess from the soldered pads, until the owner confirms it. Said on every page: installing waits for it. */
const guessWords = (m: SaberConfigModel): string[] => (m.solderedPads?.guessed && !wiringConfirmed(m) ? ['The wiring is a guess Hiltwright made from the pads marked as soldered, and the owner has not checked it yet.'] : []);
/** The pads the owner marked as having solder, and where they and the wiring disagree. Nothing when none are marked. */
export function padWords(m: SaberConfigModel): string[] {
  const marked = solderedOn(m);
  const gaps = m.boardFrom ? padGaps(m, marked) : null;
  return gaps ? [`Pads the owner marked as soldered: ${padNames(m.board, marked).join(', ')}. ${gapShort(gaps).join(' ') || 'They fit the wiring entered here.'}`, ...guessWords(m)] : [];
}

/** The note on the app that goes with a message. */
export function appNote(s: AppState): string {
  const { saber, info, live, model, loading } = s.ws;
  const out = [`The owner is on the page ${APP_PAGES[s.page]}.${s.unsavedStyle ? ' The style in the editor has changes that are not saved.' : ''}`];
  if (!saber) out.push(loading ? 'Hiltwright is still reading the sabers it knows.' : 'Hiltwright knows no saber yet. One appears when it is plugged in, or can be set up ahead in the Armory.');
  else {
    const os = osOf(s);
    const board = model?.boardFrom ? `Proffieboard ${model.board}` : 'board not chosen yet';
    const battery = live && info?.battery != null ? (noBattery(info.battery) ? 'no battery, running on USB power' : `battery ${info.battery.toFixed(1)} V`) : null;
    out.push(`The saber worked on: ${quoted(saber.name)}, ${live ? 'plugged in' : saber.planned ? 'set up ahead and not seen yet' : 'not plugged in'}. ${[board, os ? `ProffieOS ${os}` : null, battery].filter(Boolean).join(', ')}.${info && live && info.currentPreset != null && info.presets[info.currentPreset] ? ` It is on preset ${info.currentPreset + 1}, ${quoted(info.presets[info.currentPreset].name)}.` : ''}`);
    const card = cardWords(s);
    if (card) out.push(card);
    if (model) {
      out.push(`Blades: ${model.blades.map((b, i) => `${i + 1} ${ROLE_WORDS[b.role]}${b.type === 'pixel' ? `, ${b.pixels} pixels` : ''}`).join('; ')}.`);
      out.push(...(s.page === 'wiring' ? padWords(model) : guessWords(model)));
      const next = nextStep(s.ws as Workspace);
      out.push(`Its setup for the next install: ${flowStatus(s.ws as Workspace).map((x, i) => `${i + 1} ${STEP_WORDS[x.step]}: ${x.label}`).join('; ')}. The next step is ${STEP_WORDS[next]}.`);
      const queued = queuedLookIds(model, saber.firmware).length;
      if (queued) out.push(`${queued} ${queued === 1 ? 'style is' : 'styles are'} waiting for a build.`);
    }
  }
  if (s.other) out.push(`Another saber is plugged in, and Live works on that one: ${quoted(s.other)}.`);
  const more = s.board.library.length - (saber ? 1 : 0);
  if (more > 0) out.push(`Hiltwright knows ${more} other ${more === 1 ? 'saber' : 'sabers'}.`);
  if (s.board.status === 'error' && s.board.error) out.push(`The connection says: ${s.board.error}`);
  if (s.board.save.kind === 'failed') out.push(`The last change to the saber did not go through: ${s.board.save.what}: ${s.board.save.error}`);
  return out.join('\n');
}

/** The things about the saber that change what is worth suggesting (assistantIdeas.ts). */
export interface IdeaState { saber: boolean; live: boolean; confirmed: boolean; padsOff: boolean; fonts: number; presets: number; error: boolean }
/** Some pad has a question mark on Wiring: its solder and the wiring disagree. */
const padsOff = (m: SaberConfigModel | null): boolean => { const g = m?.boardFrom ? padGaps(m, solderedOn(m)) : null; return !!g && g.unused.length + g.bare.length > 0; };
export const ideaState = (s: AppState): IdeaState => ({
  saber: !!s.ws.saber, live: s.ws.live, confirmed: wiringConfirmed(s.ws.model), padsOff: padsOff(s.ws.model), fonts: chosenFonts(s.ws.model).length, presets: s.ws.model?.presets.length ?? 0, error: s.board.status === 'error',
});
