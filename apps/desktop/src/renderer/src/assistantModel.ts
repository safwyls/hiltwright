// The assistant's chat as the page shows it: what each thing that arrives does to the list. Pure, so it is tested
// under node (test/assistantModel.test.ts). The panel itself is Assistant.tsx.

import { PROPS, type SaberConfigModel } from '@hiltwright/core';
import type { AssistantEvent, AssistantFailureKind, AssistantProposal, AssistantRequest } from '../../shared/assistant';

export type ChatEntry =
  | { id: number; kind: 'you'; text: string }
  | { id: number; kind: 'ai'; text: string }
  /** A style the assistant made. `waiting`: the owner changed theirs meanwhile, so nothing was replaced. */
  | { id: number; kind: 'change'; proposal: AssistantProposal; waiting: boolean }
  /** Something the assistant did in the app. `undo`: whether it can be taken back, and how that stands; `problem`: why it was not. */
  | { id: number; kind: 'done'; key: string; text: string; undo: UndoState; problem: string | null }
  /** Something the assistant may do only once the owner says so. */
  | { id: number; kind: 'ask'; key: string; text: string; yes: string; answer: 'waiting' | 'yes' | 'no' }
  | { id: number; kind: 'problem'; why: AssistantFailureKind; text: string };

export type UndoState = 'none' | 'can' | 'undoing' | 'undone';

export interface Chat {
  entries: ChatEntry[];
  /** What the assistant is doing now, or null when it is not working. */
  working: string | null;
  /** More words join the last entry; otherwise they start a new one. */
  open: boolean;
  next: number;
}

export const THINKING = 'Thinking';
/** While a question to the owner stands open. */
export const WAITING = 'Waiting for you';
export const emptyChat: Chat = { entries: [], working: null, open: false, next: 1 };

export type ChatAction =
  | { type: 'asked'; text: string }
  | { type: 'event'; event: Extract<AssistantEvent, { type: 'text' | 'break' | 'step' }> }
  | { type: 'change'; proposal: AssistantProposal; waiting: boolean }
  /** The owner took a waiting style. */
  | { type: 'taken'; id: number }
  | { type: 'done'; key: string; text: string; undo: boolean }
  | { type: 'undo'; key: string; undo: UndoState; problem?: string }
  | { type: 'ask'; key: string; text: string; yes: string }
  | { type: 'replied'; key: string; yes: boolean }
  | { type: 'answered' }
  | { type: 'problem'; why: AssistantFailureKind; text: string }
  | { type: 'clear' };

type New<T> = T extends unknown ? Omit<T, 'id'> : never;
const add = (c: Chat, e: New<ChatEntry>): Chat => ({ ...c, entries: [...c.entries, { ...e, id: c.next } as ChatEntry], next: c.next + 1, open: false });

/** A question nobody will answer any more was not answered with yes. */
const closed = (c: Chat): Chat => (c.entries.some((e) => e.kind === 'ask' && e.answer === 'waiting') ? { ...c, entries: c.entries.map((e) => (e.kind === 'ask' && e.answer === 'waiting' ? { ...e, answer: 'no' } : e)) } : c);

export function chatReducer(c: Chat, a: ChatAction): Chat {
  switch (a.type) {
    case 'asked': return { ...add(c, { kind: 'you', text: a.text }), working: THINKING };
    case 'event': {
      const e = a.event;
      if (e.type === 'step') return { ...c, working: e.what, open: false };
      if (e.type === 'break') return { ...c, open: false };
      const last = c.entries[c.entries.length - 1];
      if (c.open && last?.kind === 'ai') return { ...c, entries: [...c.entries.slice(0, -1), { ...last, text: last.text + e.delta }] };
      const text = e.delta.trimStart();
      return text ? { ...add(c, { kind: 'ai', text }), working: THINKING, open: true } : c;
    }
    // What finishes after Stop is still told, without setting the chat to work again.
    case 'change': return { ...add(c, { kind: 'change', proposal: a.proposal, waiting: a.waiting }), working: c.working && THINKING };
    case 'taken': return { ...c, entries: c.entries.map((e) => (e.id === a.id && e.kind === 'change' ? { ...e, waiting: false } : e)) };
    case 'done': return { ...add(c, { kind: 'done', key: a.key, text: a.text, undo: a.undo ? 'can' : 'none', problem: null }), working: c.working && THINKING };
    case 'undo': return { ...c, entries: c.entries.map((e) => (e.kind === 'done' && e.key === a.key ? { ...e, undo: a.undo, problem: a.problem ?? null } : e)) };
    case 'ask': return { ...add(c, { kind: 'ask', key: a.key, text: a.text, yes: a.yes, answer: 'waiting' }), working: WAITING };
    case 'replied': return { ...c, working: c.working && THINKING, entries: c.entries.map((e) => (e.kind === 'ask' && e.key === a.key ? { ...e, answer: a.yes ? 'yes' : 'no' } : e)) };
    case 'answered': return { ...closed(c), working: null, open: false };
    case 'problem': return { ...add(closed(c), { kind: 'problem', why: a.why, text: a.text }), working: null };
    case 'clear': return emptyChat;
  }
}

/**
 * What a style depends on, of the saber worked on: the main blade's length, the ProffieOS version, the button layout
 * and the board, which says how much fits. The rest of what the assistant is told is assistantContext.ts.
 */
export function saberForAssistant(model: Pick<SaberConfigModel, 'blades' | 'prop' | 'board'> | null, version: string | null | undefined): AssistantRequest['saber'] {
  const main = model?.blades.find((b) => b.role === 'main' && b.pixels > 0);
  if (!main) return null;
  return { pixels: main.pixels, os: /\bv?(\d+(?:\.\d+)+)\b/.exec(version ?? '')?.[1] ?? null, prop: Object.hasOwn(PROPS, model!.prop) ? PROPS[model!.prop].name : null, board: model!.board ?? null };
}
