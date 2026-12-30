// The assistant's conversation. A message from the owner goes to the model with a note on where they are in the app; the
// model answers in words or asks for a tool, the tool runs, and its result goes back, until the model has nothing more
// to ask. Tools about styles and the help run here. Tools that read or change the app run in the page, through the same
// functions its own buttons use (shared/appTools.ts), and are waited for. No tool builds or installs firmware, confirms
// wiring, reaches a file, or deletes anything from a card.
//
// OpenAI is sent the whole conversation with every step, and counts far less for the part it has just read, as long as
// that part is the same to the letter. So a conversation is only ever added to: the tools it opens with never change,
// what comes up later is told where it came up, and nothing said before is shortened or taken out.

import { randomUUID } from 'node:crypto';
import { ASSIST_TOOLS, SCENES, describeCurrent, runAssistTool, styleGuide, type AssistToolName, type BuiltStyle } from '@hiltwright/core';
import { APP_PAGES, APP_TOOLS, APP_TOOL_WORDS, isAppPage, isAppTool, type AppToolResult } from '../shared/appTools';
import { CONTEXT_MAX, MESSAGE_MAX, RESULT_MAX, type AssistantEvent, type AssistantModel, type AssistantOutcome, type AssistantRequest } from '../shared/assistant';
import { APP_GUIDE } from './appGuide';
import { ChatGptError, type ChatGptAuth } from './chatgptAuth';
import type { ChatGptApi, Item } from './chatgptApi';
import { readHelp } from './help';
import { png } from './png';
import { redactAddresses } from './redact';

/** Steps one message may take. A style is usually done in four to eight, and setting up several presets in about as many. */
export const MAX_STEPS = 20;
/** The conversation in characters. Past this the owner is asked to start again. */
const MAX_TALK = 400_000;
/** What a picture of a blade counts for in that: about 350 tokens. */
const PICTURE = ' '.repeat(1400);
const DEFAULT_PIXELS = 132;

const STYLE_WORDS: Record<AssistToolName, string> = {
  find_styles: 'Looking through Hiltwright\'s own styles',
  build_style: 'Building it from parts',
  find_templates: 'Looking through the style templates',
  describe_templates: 'Reading how the templates work',
  preview_style: 'Trying it on a virtual blade',
  propose_style: 'Putting it in the editor',
};
const isStyleTool = (v: string): v is AssistToolName => Object.hasOwn(STYLE_WORDS, v);

const HELP_TOOL = {
  name: 'read_help',
  description: 'Look something up in Hiltwright\'s own help, in the owner\'s words. Use it for how something works, what a word means, how to do something, and what to do when something goes wrong.',
  parameters: {
    type: 'object', additionalProperties: false, required: ['question', 'page'],
    properties: {
      question: { type: 'string', description: 'What to look for, such as "blade stays dark after install".' },
      page: { type: ['string', 'null'], enum: [...Object.keys(APP_PAGES), null], description: 'The page of the app it is about, or null.' },
    },
  },
};

type Tool = { name: string; description: string; parameters: Record<string, unknown> };
/** OpenAI takes an app's own tools only in a group. */
const group = (name: string, description: string, tools: readonly Tool[]) => [{
  type: 'namespace', name, description,
  tools: tools.map((t) => ({ type: 'function', name: t.name, description: t.description, parameters: t.parameters, strict: true })),
}];
// Until a style is worked on, the only style tool offered is the one that starts it: the others and the guide to them
// would be paid for with every question about something else.
const FIND = ASSIST_TOOLS.filter((t) => t.name === 'find_styles').map((t) => ({ ...t, description: `${t.description} Call this first for anything about making, changing or explaining a style: how to do that, and the tools for it, come with the answer.` }));
const TOOLS = group('hiltwright', 'Read and change what the owner has in Hiltwright, look things up in its help, and find blade styles.', [HELP_TOOL, ...APP_TOOLS, ...FIND]);
const STYLE_TOOLS = group('hiltwright_styles', 'Make and change blade styles.', ASSIST_TOOLS.filter((t) => t.name !== 'find_styles'));

/** The page's request, checked: main takes nothing from the page on trust. */
export function readRequest(v: unknown): AssistantRequest {
  const r = (v ?? {}) as Partial<AssistantRequest>;
  if (typeof r.text !== 'string' || !r.text.trim()) throw new Error('Type a message first.');
  if (r.text.length > MESSAGE_MAX) throw new Error(`The message is too long: at most ${MESSAGE_MAX} characters.`);
  if (typeof r.app !== 'string') throw new Error('Expected where the owner is in the app');
  const s = r.style as Partial<NonNullable<AssistantRequest['style']>> | null | undefined;
  if (s && (typeof s.name !== 'string' || typeof s.code !== 'string' || s.code.length > 200_000)) throw new Error('Expected the style in the editor');
  const word = (x: unknown) => (typeof x === 'string' && x.trim() ? x.slice(0, 60) : null);
  const pixels = Number(r.saber?.pixels);
  return {
    text: r.text.trim(),
    app: r.app.slice(0, CONTEXT_MAX),
    style: s ? { name: s.name!.slice(0, 120), code: s.code!, labels: Array.isArray(s.labels) ? s.labels.slice(0, 200).map(word) : [] } : null,
    saber: r.saber && Number.isInteger(pixels) && pixels > 0 && pixels <= 1000 ? { pixels, os: word(r.saber.os), prop: word(r.saber.prop), board: r.saber.board === 'V2' || r.saber.board === 'V3' ? r.saber.board : null } : null,
  };
}

const says = (text: string, role: 'user' | 'developer' = 'user'): Item => ({ role, content: [{ type: 'input_text', text }] });
const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}\n(Cut short here.)` : text);

/** How to make styles, and the tools for it: told once in a conversation, where a style first comes up. */
const withStyles = (talk: Item[]): Item[] => (talk.some((it) => it.type === 'additional_tools') ? talk
  : [...talk, says(styleGuide(), 'developer'), { type: 'additional_tools', role: 'developer', tools: STYLE_TOOLS }]);
/** How long a conversation is, without what Hiltwright itself tells. */
const talkSize = (items: Item[]) => items.reduce((n, it) => (it.role === 'developer' ? n : n + JSON.stringify(it, (k, v: unknown) => (k === 'image_url' ? PICTURE : v)).length), 0);

/**
 * One conversation. `app` and `style`: the note on the app and the style as the model last saw them, not sent again
 * while they are unchanged. `built`: the style last built from parts, kept so its code need not go back and forth.
 */
interface Chat { talk: Item[]; app: string | null; style: string | null; built: BuiltStyle | null }
const newChat = (): Chat => ({ talk: [says(APP_GUIDE, 'developer')], app: null, style: null, built: null });
const MODELS_MS = 10 * 60 * 1000;
const STOPPED: AppToolResult = { ok: false, text: 'The owner pressed Stop before the app said what came of this. Look at how things stand before doing it again.' };

export class Assistant {
  /** Replaced by a new one on reset, so an answer still on its way can only add to the old. */
  private chat: Chat = newChat();
  private running: AbortController | null = null;
  private listed: { at: number; models: AssistantModel[] } | null = null;
  /** What the page has been asked to do and has not answered yet. */
  private readonly asked = new Map<string, (r: AppToolResult) => void>();
  private count = 0;
  /** Leads OpenAI back to what it read last (chatgptApi.ts). Kept from chat to chat, since each opens with the same guide. */
  private session = randomUUID();

  constructor(private readonly auth: ChatGptAuth, private readonly api: ChatGptApi, private readonly log: (line: string) => void = (l) => console.log(l)) {}

  /** The models on offer, and the one in use: the owner's choice while the account still has it, or OpenAI's first. */
  async models(): Promise<{ models: AssistantModel[]; chosen: string | null }> {
    if (!this.listed || Date.now() - this.listed.at > MODELS_MS) this.listed = { at: Date.now(), models: await this.api.models() };
    const { models } = this.listed; const wanted = await this.auth.model();
    return { models, chosen: models.find((m) => m.id === wanted)?.id ?? models[0]?.id ?? null };
  }

  stop(): void { this.running?.abort(); }
  reset(): void { this.stop(); this.running = null; this.chat = newChat(); }
  /** Someone else may be signed in now: nothing said or listed for the last account is used for the next. */
  accountChanged(): void { this.reset(); this.listed = null; this.session = randomUUID(); }

  /** The page's answer to a 'tool' or 'proposal' event. An answer nobody waits for any more is let go. */
  toolResult(id: string, v: unknown): void {
    const r = v as Partial<AppToolResult> | null;
    this.asked.get(id)?.({ ok: r?.ok === true, text: typeof r?.text === 'string' ? cut(redactAddresses(r.text), RESULT_MAX) : 'The app did not say what came of this.' });
  }

  /** Have the page do something, and wait for what came of it. There is no time limit: the owner may be asked first. */
  private inPage(event: (id: string) => AssistantEvent, tell: (e: AssistantEvent) => void, signal: AbortSignal): Promise<AppToolResult> {
    if (signal.aborted) return Promise.resolve(STOPPED);
    const id = `t${++this.count}`;
    return new Promise((resolve) => {
      const done = (r: AppToolResult) => { this.asked.delete(id); signal.removeEventListener('abort', stopped); resolve(r); };
      const stopped = () => done(STOPPED);
      signal.addEventListener('abort', stopped, { once: true });
      this.asked.set(id, done);
      tell(event(id));
    });
  }

  /** Answer one message. What arrives on the way goes to `tell`; failures come back in words, never thrown. */
  async send(req: AssistantRequest, tell: (e: AssistantEvent) => void): Promise<AssistantOutcome> {
    if (this.running) return { ok: false, kind: 'failed', text: 'Still working on your last message. Wait for it, or press Stop.' };
    const run = this.running = new AbortController();
    const from = Date.now(); let steps = 0; let model = 'no model'; const used: string[] = [];
    const took = { input: 0, cached: [] as number[], output: 0, strayed: 0 };
    const where = () => `at step ${steps} with ${/^[\w.:-]{1,80}$/.test(model) ? model : 'a model'}`;
    const emit = (e: AssistantEvent) => { if (!run.signal.aborted) tell(e); };
    // Worked on apart from the kept conversation, and kept only as far as it is whole.
    const chat = this.chat; const before = { ...chat }; let talk = chat.talk.slice();
    const keep = () => { chat.talk = talk; };
    try {
      const { chosen } = await this.models();
      if (!chosen) throw new ChatGptError('no-plan', 'This ChatGPT account has no models Hiltwright can use.');
      model = chosen;
      let current: { name: string; code: string; labels: (string | null)[] } = req.style ?? { name: '', code: '', labels: [] };
      const app = redactAddresses(req.app);
      const style = req.style ? describeCurrent(req.style, req.saber) : null;
      const notes = [app === chat.app ? null : app, style === chat.style ? null : style].filter((s) => s !== null);
      if (style !== null) { chat.style = style; talk = withStyles(talk); }
      talk.push(says(notes.length ? `${notes.join('\n\n')}\n\nThe owner says:\n${req.text}` : req.text));
      chat.app = app;
      while (steps < MAX_STEPS) {
        if (talkSize(talk) > MAX_TALK) throw new ChatGptError('failed', 'This chat has grown too long. Start a new chat to carry on.');
        let spoke = false;
        steps++;
        const added = await this.api.step({ model: chosen, tools: TOOLS, input: talk, session: this.session }, (delta) => { spoke = true; emit({ type: 'text', delta }); }, run.signal, () => emit({ type: 'step', what: 'OpenAI is busy, trying again' }),
          (u) => { took.input += u.input; took.cached.push(u.cached); took.output += u.output; took.strayed += Number(u.strayed); });
        const calls = added.filter((i) => i.type === 'function_call' && typeof i.call_id === 'string');
        // Reasoning that came without its sealed text cannot be sent back: OpenAI kept no copy to match it to.
        talk = [...talk, ...added.filter((i) => i.type !== 'reasoning' || typeof i.encrypted_content === 'string')];
        if (!calls.length) { keep(); this.log(`[assistant] answered in ${steps} ${steps === 1 ? 'step' : 'steps'} with ${/^[\w.:-]{1,80}$/.test(model) ? model : 'a model'}, ${Math.round((Date.now() - from) / 1000)} s${took.input ? `, ${took.input} tokens in (${took.cached.reduce((n, c) => n + c, 0)} of them cached, by step ${took.cached.join(' ')}${took.strayed ? `; ${took.strayed} kept under another key` : ''}) and ${took.output} out` : ''}${used.length ? `, using ${used.join(', ')}` : ''}`); return { ok: true }; }
        if (spoke) emit({ type: 'break' });
        let styled = false;
        for (const call of calls) {
          const name = String(call.name ?? '');
          const answer = (output: unknown) => { talk.push({ type: 'function_call_output', call_id: call.call_id, output }); };
          // Every call gets a result, stopped or not: a conversation with an open call would be refused.
          if (run.signal.aborted) { answer('The owner pressed Stop, so this was not done.'); continue; }
          let args: unknown = null;
          try { args = JSON.parse(String(call.arguments ?? '')); } catch { /* the tool says what is missing */ }
          if (name === HELP_TOOL.name) {
            const a = args as { question?: unknown; page?: unknown } | null;
            used.push(name); emit({ type: 'step', what: 'Looking in the help' });
            answer(readHelp(a?.question, isAppPage(a?.page) ? a.page : null).text);
            continue;
          }
          if (isAppTool(name)) {
            used.push(name); emit({ type: 'step', what: APP_TOOL_WORDS[name] });
            answer((await this.inPage((id) => ({ type: 'tool', id, name, args }), emit, run.signal)).text);
            continue;
          }
          // The scene is logged only when it is one of ours: everything else in the arguments is about the owner's style.
          const scene = name === 'preview_style' || name === 'build_style' ? (args as { scene?: unknown } | null)?.scene : null;
          if (isStyleTool(name)) { styled = true; used.push(typeof scene === 'string' && Object.hasOwn(SCENES, scene) ? `${name} (${scene})` : name); emit({ type: 'step', what: STYLE_WORDS[name] }); }
          const r = runAssistTool(name, args, { pixels: req.saber?.pixels ?? DEFAULT_PIXELS, board: req.saber?.board, current, built: chat.built });
          if (r.built) chat.built = r.built;
          const { proposal } = r;
          if (proposal) {
            const put = await this.inPage((id) => ({ type: 'proposal', id, proposal }), emit, run.signal);
            if (put.ok) {
              // The model wrote this, or built it and can ask for the code: either way there is nothing to tell it.
              current = { name: proposal.name, code: proposal.code, labels: proposal.labels };
              chat.style = describeCurrent(current, req.saber);
              // What was built is what is open now, so it can still be tried in another scene.
              if (chat.built?.code === proposal.code) chat.built = { code: proposal.code, labels: proposal.labels, from: proposal.code };
            }
            // What is different, once more: the reply to the owner comes next, and is about that.
            answer(put.ok && !proposal.fresh ? `${put.text} ${r.text}` : put.text);
            continue;
          }
          answer(r.picture ? [{ type: 'input_text', text: r.text }, { type: 'input_image', image_url: `data:image/png;base64,${png(r.picture).toString('base64')}`, detail: 'high' }] : r.text);
        }
        if (styled) talk = withStyles(talk);
        keep();
        if (run.signal.aborted) throw new ChatGptError('stopped', 'Stopped.');
      }
      this.log(`[assistant] stopped after ${steps} steps without an answer`);
      return { ok: false, kind: 'failed', text: 'That took too many tries, so the assistant stopped. Say it another way, or ask for one thing at a time.' };
    } catch (err) {
      // A message that got nowhere is taken back whole, so sending it again does not say it twice.
      if (chat.talk === before.talk) { chat.app = before.app; chat.style = before.style; chat.built = before.built; }
      if (err instanceof ChatGptError) { this.log(`[assistant] no answer: ${err.kind} ${where()}`); return { ok: false, kind: err.kind, text: err.message }; }
      this.log(`[assistant] no answer: ${err instanceof Error ? err.name : 'error'} ${where()}`);
      return { ok: false, kind: 'failed', text: 'Something went wrong in Hiltwright while answering. Try again.' };
    } finally {
      if (this.running === run) this.running = null;
    }
  }
}
