// The assistant: what main and the page say to each other about it. The page never sees a token: main signs in, keeps
// the tokens and talks to OpenAI (main/chatgptAuth.ts, chatgptApi.ts, assistant.ts). The page gets words, and what the
// assistant asks to have done in the app (shared/appTools.ts), and answers with what came of it.

import type { AppToolName, AppToolResult } from './appTools';

/** What a style the assistant wrote is credited to (LookDef.madeWith). */
export const ASSISTANT_CREDIT = 'ChatGPT';
/** Longest message the owner can send. */
export const MESSAGE_MAX = 4000;
/** Longest account of the app sent with a message, and longest result of a tool: more is cut short. */
export const CONTEXT_MAX = 8000;
export const RESULT_MAX = 14000;

/**
 * Where the owner's ChatGPT sign-in stands.
 * - signed-out: nothing is ever sent.
 * - signing-in: their browser is open on OpenAI's page.
 * - no-plan: signed in, but Hiltwright was not allowed to use their ChatGPT plan.
 * - ready: signed in, and the plan may be used.
 */
export type AssistantState = 'signed-out' | 'signing-in' | 'no-plan' | 'ready';

export interface AssistantStatus {
  state: AssistantState;
  /** The account signed in, for the owner to recognise. */
  account: { email: string | null; name: string | null } | null;
  /** This is the first sign-in and the owner has not yet read whose plan is used. */
  welcome: boolean;
  /** False when this computer cannot encrypt the sign-in, so it lasts until Hiltwright closes. */
  kept: boolean;
}

export interface AssistantModel { id: string; name: string }

/** What goes with each message. */
export interface AssistantRequest {
  text: string;
  /** Where the owner is in the app and how their saber stands, in words (assistantContext.ts). Never a serial number or an address. */
  app: string;
  /** The style in the style editor, while the editor is open. */
  style: { name: string; code: string; labels: (string | null)[] } | null;
  /** The saber worked on: what a style depends on. */
  saber: { pixels: number; os: string | null; prop: string | null; board: 'V2' | 'V3' | null } | null;
}

/** A style the assistant hands to the editor. `fresh`: a style of its own, not a change to the one that is open. */
export interface AssistantProposal { name: string; code: string; labels: (string | null)[]; summary: string; fresh: boolean }

/** What arrives while the assistant works on a message, in order. */
export type AssistantEvent =
  /** More words of the reply. */
  | { type: 'text'; delta: string }
  /** The words so far were a passing remark before a tool ran: what follows starts a new paragraph. */
  | { type: 'break' }
  /** What the assistant is doing, for the owner. */
  | { type: 'step'; what: string }
  /** A style to put in the editor. The page answers through toolResult with whether it went in. */
  | { type: 'proposal'; id: string; proposal: AssistantProposal }
  /** Something for the page to do in the app. The page answers through toolResult; `args` are the model's, not checked yet. */
  | { type: 'tool'; id: string; name: AppToolName; args: unknown }
  /** The sign-in changed, here or on another page. Not part of an answer. */
  | { type: 'status'; status: AssistantStatus };

/**
 * Why a message got no answer.
 * - limit: the plan's limit, or the limit the owner set for Hiltwright, is reached.
 * - signed-out: the sign-in has ended.
 * - no-plan: the plan may not be used: not allowed at sign-in, or not available for this account.
 * - offline: OpenAI could not be reached.
 * - busy: OpenAI cannot answer just now.
 * - stopped: the owner pressed Stop.
 * - failed: anything else.
 */
export type AssistantFailureKind = 'limit' | 'signed-out' | 'no-plan' | 'offline' | 'busy' | 'stopped' | 'failed';
export type AssistantOutcome = { ok: true } | { ok: false; kind: AssistantFailureKind; text: string };

export interface AssistantApi {
  status(): Promise<AssistantStatus>;
  /** Open OpenAI's sign-in in the system browser and wait for it. `other`: a different account from the last one. `problem`: why it did not work, for the owner. */
  signIn(other: boolean): Promise<{ status: AssistantStatus; problem: string | null }>;
  cancelSignIn(): Promise<void>;
  /** `revoked`: OpenAI confirmed that the sign-in is ended there too. */
  signOut(): Promise<{ status: AssistantStatus; revoked: boolean }>;
  /** The owner has read that their ChatGPT plan is used. */
  welcomed(): Promise<AssistantStatus>;
  /** The models the account may use, in OpenAI's order, and the one in use. */
  models(): Promise<{ models: AssistantModel[]; chosen: string | null }>;
  setModel(id: string): Promise<void>;
  /** Send a message; the reply arrives through onEvent, and this resolves when it is finished. */
  send(request: AssistantRequest): Promise<AssistantOutcome>;
  /** What came of a 'tool' or 'proposal' event. */
  toolResult(id: string, result: AppToolResult): Promise<void>;
  stop(): Promise<void>;
  /** Forget the conversation. */
  reset(): Promise<void>;
  /** Open ChatGPT's usage page in the system browser. */
  openUsage(): Promise<void>;
  onEvent(cb: (e: AssistantEvent) => void): () => void;
}
