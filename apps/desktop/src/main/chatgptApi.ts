// The two OpenAI requests the assistant makes with the owner's ChatGPT sign-in: which models the account has, and one
// step of a conversation, streamed. OpenAI keeps nothing between steps (store: false), so every request carries the
// conversation so far. Errors are turned into plain words here; the log gets a status and a code, never what was said.

import { ChatGptError, type ChatGptAuth } from './chatgptAuth';
import type { AssistantModel } from '../shared/assistant';

/** One entry of a conversation as the Responses API takes and gives it. */
export type Item = { type?: string; [k: string]: unknown };

/**
 * Tokens OpenAI counted for one step. `cached`: the part of the input it had seen just before. `strayed`: OpenAI kept
 * what it read under another name than the session's, so the next step will not find it.
 */
export interface StepUsage { input: number; cached: number; output: number; strayed: boolean }
const usageOf = (response: unknown, session: string): StepUsage | null => {
  const r = response as { prompt_cache_key?: unknown; usage?: { input_tokens?: unknown; output_tokens?: unknown; input_tokens_details?: { cached_tokens?: unknown } | null } | null } | null | undefined;
  const u = r?.usage; const key = r?.prompt_cache_key;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);
  return u ? { input: n(u.input_tokens), cached: n(u.input_tokens_details?.cached_tokens), output: n(u.output_tokens), strayed: typeof key === 'string' && key !== session } : null;
};

export interface ApiOptions {
  fetch?: typeof fetch;
  userAgent?: string;
  log?: (line: string) => void;
  /** Tests only: the waits before another try when OpenAI is briefly unavailable. */
  waits?: number[];
  /** Tests only: how long a stream may be silent. */
  silentMs?: number;
}

const LIST_MS = 20 * 1000;
/** A step can think for a while before its first word, but not this long. */
const SILENT_MS = 3 * 60 * 1000;
/** More than any reply: a stream that goes on past this is stopped. */
const STREAM_MAX = 20 * 1024 * 1024;

const stopped = () => new ChatGptError('stopped', 'Stopped.');
const busy = () => new ChatGptError('busy', 'OpenAI cannot answer just now. Wait a minute and try again.');
/** OpenAI's words for "no room at the moment": they pass by themselves. */
const OVERLOADED = new Set(['server_is_overloaded', 'slow_down']);
const PASSING = new Set([...OVERLOADED, 'server_error', 'subscription_sharing_usage_unavailable', 'subscription_sharing_user_unavailable']);
/** OpenAI took a message and then gave up on it, with this code. */
class GaveUp extends Error { constructor(readonly code: string) { super('gave up'); } }
/** Wait, or until `signal`. */
const pause = (ms: number, signal: AbortSignal) => new Promise<void>((ok) => {
  const done = () => { clearTimeout(timer); signal.removeEventListener('abort', done); ok(); };
  const timer = setTimeout(done, ms); signal.addEventListener('abort', done);
});

/** What went wrong, from the status and OpenAI's own code (errors-and-recovery in their documentation). */
export function failure(status: number, code: string): ChatGptError {
  switch (code) {
    case 'subscription_sharing_usage_limit_exceeded':
      return new ChatGptError('limit', 'You have reached a ChatGPT usage limit: your plan\'s, or one set for Hiltwright.');
    case 'subscription_sharing_user_not_eligible':
      return new ChatGptError('no-plan', 'This ChatGPT account cannot be used in other apps. The plan or the workspace does not allow it.');
    case 'subscription_sharing_invalid_user':
      return new ChatGptError('signed-out', 'OpenAI did not accept your sign-in. Sign in again.');
    case 'chatpass_v2_scope_not_authorized': case 'chatpass_v2_invalid_authorization_context': case 'subscription_sharing_route_not_supported':
      return new ChatGptError('no-plan', 'OpenAI did not let Hiltwright use your ChatGPT plan.');
    case 'context_length_exceeded':
      return new ChatGptError('failed', 'This chat has grown too long. Start a new chat to carry on.');
  }
  if (OVERLOADED.has(code)) return new ChatGptError('busy', 'This ChatGPT model is overloaded at OpenAI just now. Wait a minute and send the message again, or try another model.');
  if (status === 401) return new ChatGptError('signed-out', 'OpenAI did not accept your sign-in. Sign in again.');
  if (status === 403) return new ChatGptError('no-plan', 'OpenAI refused this request. Your account, workspace or region may not allow ChatGPT plan use in other apps.');
  if (status === 429 || status >= 500 || PASSING.has(code) || code === 'rate_limit_exceeded') return busy();
  return new ChatGptError('failed', `OpenAI could not answer this${code ? ` (${code})` : status ? ` (error ${status})` : ''}. Try again, or start a new chat.`);
}

/** A code from an error body: a short word of OpenAI's, or nothing. */
const codeOf = (v: unknown): string => { const c = (v as { code?: unknown } | null)?.code; return typeof c === 'string' && /^[\w.-]{1,80}$/.test(c) ? c : ''; };

/** Server-sent events, one parsed object at a time. */
export async function* events(body: AsyncIterable<Uint8Array>): AsyncGenerator<Record<string, unknown>> {
  const decoder = new TextDecoder(); let held = ''; let total = 0;
  const parse = (block: string): Record<string, unknown> | null => {
    const data = block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, '')).join('\n');
    if (!data || data === '[DONE]') return null;
    try { const v = JSON.parse(data) as unknown; return v && typeof v === 'object' ? (v as Record<string, unknown>) : null; } catch { return null; }
  };
  for await (const chunk of body) {
    total += chunk.byteLength;
    if (total > STREAM_MAX) throw new ChatGptError('failed', 'OpenAI\'s answer went on too long and was stopped.');
    held = (held + decoder.decode(chunk, { stream: true })).replace(/\r\n/g, '\n');
    for (let i = held.indexOf('\n\n'); i >= 0; i = held.indexOf('\n\n')) { const e = parse(held.slice(0, i)); held = held.slice(i + 2); if (e) yield e; }
  }
  const last = parse(held + decoder.decode());
  if (last) yield last;
}

/**
 * One step. There are no `instructions` in it: newer models put those after the conversation and read them anew each
 * time, so what the assistant is told goes at the start of `input` as a developer message.
 *
 * `session`: a random id, the same for requests that follow on each other. OpenAI keeps what it has read on the server
 * that read it, and for a ChatGPT sign-in only the `session-id` header leads the next request back there: without one it
 * makes up a new `prompt_cache_key` each time, whatever the body says. Their own Codex sends both, so we do too.
 */
export interface StepRequest { model: string; tools: unknown[]; input: Item[]; session: string }

export class ChatGptApi {
  constructor(private readonly auth: ChatGptAuth, private readonly o: ApiOptions = {}) {}

  private log(line: string): void { (this.o.log ?? ((l) => console.log(l)))(`[assistant] ${line}`); }

  /** One request with the owner's sign-in. A token OpenAI turns down is renewed and tried once more. */
  private async ask(path: string, init: { method: string; body?: string; accept: string; signal: AbortSignal; session?: string }, wanted?: AbortSignal): Promise<Response> {
    const call = async (token: string): Promise<Response> => {
      try {
        return await (this.o.fetch ?? fetch)(`${this.auth.api}${path}`, {
          method: init.method, body: init.body, signal: init.signal, redirect: 'error',
          headers: { Authorization: `Bearer ${token}`, Accept: init.accept, ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.session ? { 'session-id': init.session } : {}), ...(this.o.userAgent ? { 'User-Agent': this.o.userAgent } : {}) },
        });
      } catch {
        if (wanted?.aborted) throw stopped();
        throw new ChatGptError('offline', 'OpenAI could not be reached. Check the internet connection and try again.');
      }
    };
    const token = await this.auth.token();
    const res = await call(token);
    if (res.status !== 401) return res;
    await res.body?.cancel().catch(() => undefined);
    return call(await this.auth.token(token));
  }

  private async refusal(res: Response, what: string): Promise<{ status: number; code: string }> {
    const body = await res.json().catch(() => null) as { error?: unknown } | null;
    const code = codeOf(body?.error);
    const param = (body?.error as { param?: unknown } | null)?.param;
    this.log(`${what} refused: ${res.status}${code ? ` ${code}` : ''}${typeof param === 'string' && /^[\w.[\]-]{1,80}$/.test(param) ? ` at ${param}` : ''}${res.headers.get('x-request-id') ? ` (request ${res.headers.get('x-request-id')})` : ''}`);
    return { status: res.status, code };
  }

  /** The models this account may use, in OpenAI's order. */
  async models(): Promise<AssistantModel[]> {
    const res = await this.ask('/models', { method: 'GET', accept: 'application/json', signal: AbortSignal.timeout(LIST_MS) });
    if (!res.ok) { const r = await this.refusal(res, 'the model list'); throw failure(r.status, r.code); }
    const body = await res.json().catch(() => null) as { models?: unknown } | null;
    return (Array.isArray(body?.models) ? body.models : [])
      .filter((m: { visibility?: unknown; slug?: unknown }) => m?.visibility === 'list' && typeof m.slug === 'string' && m.slug.length > 0 && m.slug.length <= 200)
      .map((m: { slug: string; display_name?: unknown }) => ({ id: m.slug, name: typeof m.display_name === 'string' && m.display_name ? m.display_name.slice(0, 80) : m.slug }));
  }

  /**
   * One step: send the conversation, pass the words on as they come, and return what the model added to it (its words,
   * its tool calls and its sealed reasoning, which goes back with the next step). Only a finished answer counts.
   * `onWait`: OpenAI has no room just now, and the message is about to be tried again. `onUsage`: what the step took.
   */
  async step({ session, ...req }: StepRequest, onText: (delta: string) => void, signal: AbortSignal, onWait?: () => void, onUsage?: (u: StepUsage) => void): Promise<Item[]> {
    const body = JSON.stringify({ ...req, prompt_cache_key: session, store: false, stream: true });
    const waits = this.o.waits ?? [2000, 5000, 12000];
    let spoke = false;
    const heard = (delta: string) => { spoke = true; onText(delta); };
    for (let i = 0; ; i++) {
      if (signal.aborted) throw stopped();
      const quiet = new AbortController();
      const res = await this.withSilence(quiet, (touch) => { touch(); return this.ask('/responses', { method: 'POST', body, session, accept: 'text/event-stream', signal: AbortSignal.any([signal, quiet.signal]) }, signal); });
      let r: { status: number; code: string };
      if (res.ok && res.body) {
        try { return await this.read(res.body, session, heard, signal, quiet, onUsage); } catch (err) {
          if (!(err instanceof GaveUp)) throw err;
          r = { status: 0, code: err.code };
        }
      } else r = await this.refusal(res, 'a message');
      // A fault that passes by itself is tried again, but only while nothing has been said: words are never said twice.
      if (spoke || i >= waits.length || !(r.status === 503 || PASSING.has(r.code))) throw failure(r.status, r.code);
      onWait?.();
      await pause(waits[i], signal);
    }
  }

  /** Run `work`, and abort `quiet` when nothing has called `touch` for too long. */
  private async withSilence<T>(quiet: AbortController, work: (touch: () => void) => Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const touch = () => { clearTimeout(timer); timer = setTimeout(() => quiet.abort(), this.o.silentMs ?? SILENT_MS); timer.unref(); };
    try { return await work(touch); } finally { clearTimeout(timer); }
  }

  private read(stream: ReadableStream<Uint8Array>, session: string, onText: (delta: string) => void, signal: AbortSignal, quiet: AbortController, onUsage?: (u: StepUsage) => void): Promise<Item[]> {
    return this.withSilence(quiet, async (touch) => {
      const added: Item[] = [];
      touch();
      try {
        for await (const e of events(stream as unknown as AsyncIterable<Uint8Array>)) {
          touch();
          if (e.type === 'response.output_text.delta' || e.type === 'response.refusal.delta') { if (typeof e.delta === 'string') onText(e.delta); }
          else if (e.type === 'response.output_item.done') { if (e.item && typeof e.item === 'object') added.push(e.item as Item); }
          else if (e.type === 'response.completed') {
            const used = usageOf(e.response, session); if (used) onUsage?.(used);
            const output = (e.response as { output?: unknown } | undefined)?.output;
            return added.length || !Array.isArray(output) ? added : (output as Item[]);
          } else if (e.type === 'response.failed' || e.type === 'error') {
            const code = codeOf((e.response as { error?: unknown } | undefined)?.error) || codeOf(e.error) || codeOf(e);
            this.log(`a message failed on the way: ${code || 'no code'}`);
            throw new GaveUp(code);
          } else if (e.type === 'response.incomplete') {
            this.log('a message was cut short');
            throw new ChatGptError('failed', 'The answer was cut short. Try again, or ask for something smaller.');
          }
        }
      } catch (err) {
        if (err instanceof ChatGptError || err instanceof GaveUp) throw err;
        if (signal.aborted) throw stopped();
      }
      this.log('a message ended without finishing');
      throw new ChatGptError('offline', 'The connection to OpenAI was lost before the answer finished. Try again.');
    });
  }
}
