// The assistant's conversation (main/assistant.ts, chatgptApi.ts), against a stand-in for OpenAI that is as strict as its
// documentation: what a message sends, how tools are answered, here and by the page, what the page is told, and what
// every failure comes to. Nothing here may log what the owner said.

import { inflateSync } from 'node:zlib';
import { mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultTree, printStyle, styleGuide } from '@hiltwright/core';
import { APP_GUIDE } from '../src/main/appGuide';
import { Assistant, MAX_STEPS, readRequest } from '../src/main/assistant';
import { ChatGptApi, events, failure, type ApiOptions } from '../src/main/chatgptApi';
import { ChatGptAuth, endpointsFor } from '../src/main/chatgptAuth';
import { png } from '../src/main/png';
import { rememberSerials } from '../src/main/redact';
import { APP_TOOLS, type AppToolResult } from '../src/shared/appTools';
import { RESULT_MAX, type AssistantEvent, type AssistantRequest } from '../src/shared/assistant';
import { FakeOpenAi, call, message, reasoning } from './fakeOpenAi';

const PLAIN = printStyle(defaultTree().tree);
const GREEN = 'Layers<Green,ResponsiveClashL<White>,InOutTrL<TrWipe<300>,TrWipeIn<500>>>';
const HERE = 'The owner is on the page Style editor.';
const ask = (text = 'Make it green', over: Partial<AssistantRequest> = {}): AssistantRequest => ({ text, app: HERE, style: { name: 'My style', code: PLAIN, labels: [] }, saber: { pixels: 100, os: 'v8.10', prop: 'Fett263', board: 'V2' }, ...over });
/** A message from a page with no style on it. */
const elsewhere = (text = 'What is a preset?', app = 'The owner is on the page Armory.') => ask(text, { app, style: null });
const propose = (code = GREEN, id?: string) => call('propose_style', { code, name: null, layer_names: ['Green base', 'White clash', null], summary: 'A green blade.', new_style: false }, id);

let openai: FakeOpenAi; let dir: string; let logged: string[]; let auth: ChatGptAuth; let assistant: Assistant;
const build = (over: ApiOptions = {}) => {
  const log = (l: string) => { logged.push(l); };
  return new Assistant(auth, new ChatGptApi(auth, { log, waits: [1, 1], ...over }), log);
};
/** What the page does with what it is asked: it says that it is done, unless a test says otherwise. */
type Page = (e: Extract<AssistantEvent, { type: 'tool' | 'proposal' }>) => AppToolResult | null;
const done: Page = () => ({ ok: true, text: 'Done.' });
const say = async (req = ask(), a = assistant, page = done) => { const got: AssistantEvent[] = []; const outcome = await a.send(req, (e) => { got.push(e); if (e.type === 'tool' || e.type === 'proposal') { const r = page(e); if (r) a.toolResult(e.id, r); } }); return { outcome, got, text: got.map((e) => (e.type === 'text' ? e.delta : e.type === 'break' ? '|' : '')).join('') }; };
/** A request's conversation, without what Hiltwright itself tells. */
const talk = (i: number) => openai.asked[i].input.filter((x: { role?: string }) => x.role !== 'developer');
/** What Hiltwright tells in it: its words, and the names of tools it adds. */
const told = (i: number): string[] => openai.asked[i].input.filter((x: { role?: string }) => x.role === 'developer').map((x: { type?: string; content?: { text: string }[]; tools?: { tools: { name: string }[] }[] }) => (x.type === 'additional_tools' ? x.tools!.flatMap((g) => g.tools.map((t) => t.name)).join() : x.content![0].text));
const outputs = (i: number) => openai.asked[i].input.filter((x: { type?: string }) => x.type === 'function_call_output');

beforeEach(async () => {
  openai = await new FakeOpenAi().start(); dir = await mkdtemp(join(tmpdir(), 'hw-ai-')); logged = [];
  auth = new ChatGptAuth({ file: join(dir, 'a.json'), openBrowser: openai.browser, endpoints: endpointsFor(openai.origin), sealer: { available: async () => true, seal: async (t) => t, open: async (t) => t } });
  await auth.signIn(); assistant = build();
});
afterEach(async () => {
  // Whatever happened, the log holds no message, style or token.
  expect(logged.join('\n')).not.toMatch(/Make it|green|Layers<|at_|rt_|owner@/i);
  await openai.stop(); await rm(dir, { recursive: true, force: true });
});

describe('a message', () => {
  it('goes with the style in the editor, the blade and the tools, and asks OpenAI to keep nothing', async () => {
    openai.replies = [{ items: [reasoning(), message('Your blade is blue.')] }];
    const r = await say(ask('What colour is this?'));
    expect(r.outcome).toEqual({ ok: true });
    expect(r.text).toBe('Your blade is blue.');
    const q = openai.asked[0];
    expect(Object.keys(q).sort()).toEqual(['input', 'model', 'prompt_cache_key', 'store', 'stream', 'tools']);
    expect(q).toMatchObject({ model: 'gpt-test-sol', store: false, stream: true });
    expect(q.tools).toHaveLength(1);
    expect(q.tools[0]).toMatchObject({ type: 'namespace', name: 'hiltwright' });
    expect(q.tools[0].tools.map((t: { name: string; strict: boolean }) => [t.name, t.strict])).toEqual(['read_help', ...APP_TOOLS.map((t) => t.name), 'find_styles'].map((n) => [n, true]));
    expect(told(0)).toEqual([APP_GUIDE, styleGuide(), 'build_style,find_templates,describe_templates,preview_style,propose_style']);
    const said = talk(0)[0].content[0].text as string;
    expect(said.startsWith(HERE)).toBe(true);
    expect(said).toContain(PLAIN);
    expect(said).toContain('100 LED blade on a Proffieboard V2, ProffieOS v8.10, Fett263 buttons');
    expect(said).toMatch(/What colour is this\?$/);
  });

  it('from another page says where the owner is, and pays for nothing about making styles', async () => {
    await say(elsewhere()); await say(elsewhere('And here?', 'The owner is on the page Install › Presets.')); await say(elsewhere('Thanks', 'The owner is on the page Install › Presets.'));
    const [q, moved, same] = openai.asked;
    const names = (x: typeof q) => x.tools[0].tools.map((t: { name: string }) => t.name) as string[];
    expect(names(q)).toEqual(['read_help', ...APP_TOOLS.map((t) => t.name), 'find_styles']);
    expect(told(2)).toEqual([APP_GUIDE]);
    expect(talk(0)[0].content[0].text).toBe('The owner is on the page Armory.\n\nThe owner says:\nWhat is a preset?');
    expect(moved.input.at(-1).content[0].text).toBe('The owner is on the page Install › Presets.\n\nThe owner says:\nAnd here?');
    expect(same.input.at(-1).content[0].text).toBe('Thanks');
  });

  it('that turns to styles gets the guide and the tools for them from then on', async () => {
    openai.replies = [{ items: [call('find_styles', { query: 'crackle' })] }, { items: [message('There.')] }, { items: [message('Yes.')] }];
    await say(elsewhere('Something that crackles')); await say(elsewhere('And now?'));
    expect([0, 1, 2].map((i) => told(i).length)).toEqual([1, 3, 3]);
    expect(told(1)[1]).toBe(styleGuide()); expect(told(1)[2]).toContain('propose_style');
    // Told where the style came up, after the answer to the tool that started it.
    expect(openai.asked[1].input.slice(-3).map((i: { type?: string; role?: string }) => i.type ?? i.role)).toEqual(['function_call_output', 'developer', 'additional_tools']);
  });

  it('is only ever added to, so OpenAI can use again what it has read', async () => {
    const look = (scene: string) => ({ items: [reasoning(), call('preview_style', { code: GREEN, scene })] });
    openai.replies = [
      { items: [message('A setup.')] }, { items: [call('read_help', { question: 'presets', page: null })] }, { items: [message('Like so.')] },
      { items: [reasoning(), call('find_styles', { query: 'crackle' })] }, look('fight'), look('swing'), look('idle'), look('hits'), { items: [propose()] }, { items: [message('There.')] },
      { items: [message('Yes.')] },
    ];
    await say(elsewhere()); await say(elsewhere('How do I add one?')); await say(elsewhere('Something that crackles'));
    await say(ask('And a white tip?', { app: 'The owner is on the page Styles.', style: { name: 'Mine', code: 'Red', labels: [] } }));
    expect(openai.asked).toHaveLength(11);
    for (let i = 1; i < openai.asked.length; i++) {
      const [was, now] = [openai.asked[i - 1], openai.asked[i]];
      expect(now.input.slice(0, was.input.length), `request ${i + 1}`).toEqual(was.input);
      const rest = (q: typeof was) => ({ ...q, input: null });
      expect(rest(now)).toEqual(rest(was));
    }
    // And each asks for the same place, or OpenAI would not find what it read.
    expect(new Set(openai.sessions).size).toBe(1);
    // Every picture is still there: taking one out would have the rest read again.
    expect(JSON.stringify(openai.asked[10].input).match(/data:image\/png/g)).toHaveLength(4);
  });

  it('names a random session, the same from chat to chat and another for each account', async () => {
    await say(); assistant.reset(); await say(); assistant.accountChanged(); await say();
    const [one, two, other] = openai.sessions;
    expect(one).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
    expect(two).toBe(one); expect(other).toMatch(/^[0-9a-f-]{36}$/); expect(other).not.toBe(one);
    expect(openai.asked.map((q) => q.prompt_cache_key)).toEqual(openai.sessions);
    expect(await build().models()).toBeTruthy();
    expect(logged.join('\n')).not.toContain(one);
    // The log says when OpenAI kept it somewhere else after all.
    openai.ownCacheKey = true; await say();
    expect(logged.at(-1)).toMatch(/\(600 of them cached, by step 600; 1 kept under another key\)/);
  });

  it('keeps the session when a sign-in is renewed on the way', async () => {
    await say(); openai.live.clear(); expect((await say()).outcome).toEqual({ ok: true });
    expect(openai.sessions).toHaveLength(2); expect(openai.sessions[1]).toBe(openai.sessions[0]);
  });

  it('remembers the conversation, and sends the style again only when it changed', async () => {
    openai.replies = [{ items: [reasoning(), reasoning(null), message('Blue.')] }, { items: [message('Yes.')] }, { items: [message('Red now.')] }];
    await say(ask('One')); await say(ask('Two'));
    expect(talk(1).map((i: { type?: string; role?: string }) => i.type ?? i.role)).toEqual(['user', 'reasoning', 'message', 'user']);
    expect(talk(1)[3].content[0].text).toBe('Two');
    await say(ask('Three', { style: { name: 'My style', code: 'Red', labels: [] } }));
    expect(openai.asked[2].input.at(-1).content[0].text).toContain('called "My style":\nRed');
    assistant.reset();
    await say(ask('Four'));
    expect(talk(3)).toHaveLength(1);
  });

  it('uses the model the owner chose, while the account has it', async () => {
    expect(await assistant.models()).toEqual({ models: [{ id: 'gpt-test-sol', name: 'GPT Test Sol' }, { id: 'gpt-test-mini', name: 'GPT Test Mini' }], chosen: 'gpt-test-sol' });
    await auth.setModel('gpt-test-mini'); await say();
    await auth.setModel('gpt-gone'); await say();
    expect(openai.asked.map((q) => q.model)).toEqual(['gpt-test-mini', 'gpt-test-sol']);
    openai.models = []; assistant.accountChanged();
    expect((await say()).outcome).toMatchObject({ ok: false, kind: 'no-plan' });
  });
});

describe('a look, from words to the editor', () => {
  it('holds back a change nobody tried, tells the model which layers it touches, and then lets it through', async () => {
    const again = { code: null, name: null, layer_names: [], summary: 'A green blade.', new_style: false };
    openai.replies = [{ items: [propose()] }, { items: [call('propose_style', again, 'c2')] }, { items: [call('preview_style', { code: null, scene: 'hits' }, 'c3')] }, { items: [call('propose_style', again, 'c4')] }, { items: [message('Green.')] }];
    const r = await say();
    expect(r.got.filter((e) => e.type === 'proposal')).toHaveLength(1);
    expect(outputs(1)[0].output).toMatch(/^Not handed over yet, .*Changed: /);
    // What is different comes with the answer, just before the model says what it did.
    expect(outputs(2)[1].output).toMatch(/^Done\. Next to the style in the editor\. Changed: /);
    // The style in the editor is now the one that was built: it can be tried again, and has nothing new to hand over.
    expect(outputs(3)[2].output[0].text).toContain('No layer is different from the style in the editor.');
    expect(outputs(4)[3].output).toMatch(/nothing in it was changed/);
  });

  it('previews, shows the model the picture, and hands the style over', async () => {
    openai.replies = [
      { items: [reasoning(), message('Let me try that.'), call('find_templates', { query: 'clash', kind: null }, 'c1'), call('preview_style', { code: GREEN, scene: 'fight' }, 'c2')] },
      { items: [reasoning(), propose()] },
      { items: [message('Your blade is green now.')] },
    ];
    const r = await say();
    expect(r.outcome).toEqual({ ok: true });
    expect(r.text).toBe('Let me try that.|Your blade is green now.');
    expect(logged.at(-1)).toMatch(/answered in 3 steps with gpt-test-sol, \d+ s, 3000 tokens in \(1800 of them cached, by step 600 600 600\) and 150 out, using find_templates, preview_style \(fight\), propose_style$/);
    expect(r.got.flatMap((e) => (e.type === 'step' ? [e.what] : []))).toEqual(['Looking through the style templates', 'Trying it on a virtual blade', 'Putting it in the editor']);
    const [found, tried] = outputs(1);
    expect(found).toMatchObject({ call_id: 'c1', output: expect.stringContaining('ResponsiveClashL') });
    expect(tried.output[1]).toMatchObject({ type: 'input_image', image_url: expect.stringMatching(/^data:image\/png;base64,iVBORw0KGgo/) });
    const p = r.got.find((e) => e.type === 'proposal');
    expect(p).toMatchObject({ proposal: { name: 'My style', labels: ['Green base', 'White clash', null], summary: 'A green blade.', fresh: false } });
    // The next message comes with the proposed style in the editor: nothing new to say about it.
    await say(ask('Thanks', { style: { name: 'My style', code: (p as { proposal: { code: string } }).proposal.code, labels: ['Green base', 'White clash', null] } }));
    expect(openai.asked[3].input.at(-1).content[0].text).toBe('Thanks');
  });

  it('builds from parts, and hands that over without the code ever going to OpenAI', async () => {
    const pick = (part: string) => ({ part, colours: null, pace: null, size: null, strength: null, at: null, follows: null, instead_of: null, name: null });
    const parts = (ids: string[]) => ({ start: null, parts: ids.map(pick), change: [], replace: false, bare: false, scene: 'idle', show_code: false });
    const give = { code: null, name: 'Bonfire', layer_names: [], summary: 'A bonfire.', new_style: true };
    openai.replies = [{ items: [call('build_style', parts(['fire', 'sparkle']), 'c1')] }, { items: [call('propose_style', give, 'c2')] }, { items: [message('A bonfire.')] }, { items: [message('Yes.')] }];
    const r = await say(elsewhere('Make me a bonfire'));
    expect(r.got.flatMap((e) => (e.type === 'step' ? [e.what] : []))).toEqual(['Building it from parts', 'Putting it in the editor']);
    expect(logged.at(-1)).toMatch(/using build_style \(idle\), propose_style$/);
    const p = r.got.find((e) => e.type === 'proposal') as { proposal: { code: string; labels: (string | null)[] } };
    expect(p.proposal).toMatchObject({ name: 'Bonfire', fresh: true }); expect(p.proposal.code).toContain('StyleFire<'); expect(p.proposal.labels.slice(0, 2)).toEqual(['Fire', 'Sparkle']);
    expect(outputs(1)[0].output[1].type).toBe('input_image');
    // In the editor as it was built: nothing to send, and the model can ask for the code.
    await say(ask('And?', { app: 'The owner is on the page Armory.', style: { name: 'Bonfire', code: p.proposal.code, labels: p.proposal.labels } }));
    expect(openai.asked[3].input.at(-1).content[0].text).toBe('And?');
    expect(JSON.stringify(openai.asked.map((q) => q.input))).not.toContain('StyleFire<');
    // A new chat has nothing built.
    assistant.reset(); openai.replies = [{ items: [call('propose_style', give, 'c3')] }, { items: [message('Hm.')] }];
    expect((await say(ask())).got.some((e) => e.type === 'proposal')).toBe(false);
  });

  it('looks through our own styles, and logs a scene only when it is one of ours', async () => {
    openai.replies = [
      { items: [call('find_styles', { query: 'Make it green and unstable' }, 'c1'), call('preview_style', { code: GREEN, scene: 'swing' }, 'c2'), call('preview_style', { code: GREEN, scene: 'Make it green' }, 'c3')] },
      { items: [message('There.')] },
    ];
    const r = await say();
    expect(r.got.flatMap((e) => (e.type === 'step' ? [e.what] : []))[0]).toBe('Looking through Hiltwright\'s own styles');
    expect(outputs(1)[0].output).toContain('- Unstable: ');
    expect(outputs(1)[1].output[0].text).toContain('450 degrees a second');
    expect(logged.at(-1)).toMatch(/using find_styles, preview_style \(swing\), preview_style$/);
  });

  it('gives a mistake back to the model, and nothing to the editor', async () => {
    openai.replies = [{ items: [propose(GREEN.replace('Green', 'Gren'))] }, { items: [call('propose_style', '{broken')] }, { items: [call('install_firmware', {})] }, { items: [message('Sorry.')] }];
    const r = await say();
    expect(r.got.some((e) => e.type === 'proposal')).toBe(false);
    expect(outputs(1)[0].output).toMatch(/“Gren” is not a ProffieOS template/);
    expect(outputs(2)[1].output).toMatch(/Not handed over/);
    expect(outputs(3)[2].output).toMatch(/no tool called install_firmware/);
  });

  it('is told when the style did not go in, and sees the owner\'s own with the next message', async () => {
    openai.replies = [{ items: [call('preview_style', { code: GREEN, scene: 'idle' }, 'c0'), propose()] }, { items: [message('You changed it, so I left yours.')] }, { items: [message('Yes.')] }];
    await say(ask(), assistant, () => ({ ok: false, text: 'The owner changed the style while you worked.' }));
    expect(outputs(1)[1].output).toBe('The owner changed the style while you worked.');
    await say(ask('And now?', { style: { name: 'My style', code: 'Blue', labels: [] } }));
    expect(openai.asked[2].input.at(-1).content[0].text).toContain('called "My style":\nBlue');
  });

  it('stops a model that never comes to an end', async () => {
    openai.replies = Array.from({ length: MAX_STEPS + 3 }, () => ({ items: [call('find_templates', { query: 'x', kind: null })] }));
    expect((await say()).outcome).toMatchObject({ ok: false, text: expect.stringMatching(/too many tries/) });
    expect(openai.asked).toHaveLength(MAX_STEPS);
    openai.replies = [];
    expect((await say(ask('Try again'))).outcome).toEqual({ ok: true });
  });
});

describe('what the page does for the model', () => {
  it('is asked of the page one at a time, and goes back in its words', async () => {
    openai.replies = [
      { items: [call('look_up', { what: 'setup', search: null }, 'c1'), call('change_presets', { where: 'setup', changes: [] }, 'c2')] },
      { items: [message('Your list is empty.')] },
    ];
    const seen: string[] = [];
    const r = await say(elsewhere('Make it a list'), assistant, (e) => { if (e.type !== 'tool') return null; seen.push(`${e.name} ${JSON.stringify(e.args)}`); return e.name === 'look_up' ? { ok: true, text: 'Presets: none' } : { ok: false, text: 'Say which changes to make.' }; });
    expect(r.outcome).toEqual({ ok: true });
    expect(seen).toEqual(['look_up {"what":"setup","search":null}', 'change_presets {"where":"setup","changes":[]}']);
    expect(outputs(1).map((o: { call_id: string; output: string }) => [o.call_id, o.output])).toEqual([['c1', 'Presets: none'], ['c2', 'Say which changes to make.']]);
    expect(r.got.flatMap((e) => (e.type === 'step' ? [e.what] : []))).toEqual(['Looking at your setup', 'Changing the presets']);
    expect(logged.at(-1)).toMatch(/using look_up, change_presets$/);
  });

  it('keeps serial numbers and the owner\'s folder out of what goes to OpenAI', async () => {
    rememberSerials('AB12CD34EF56');
    openai.replies = [{ items: [call('read_page', {})] }, { items: [message('Fine.')] }];
    await say(elsewhere('What is this?', `Saber AB12CD34EF56 in ${homedir()}`), assistant, () => ({ ok: true, text: `Board AB12CD34EF56, folder ${join(homedir(), 'Fonts')}` }));
    const sent = JSON.stringify(openai.asked);
    expect(sent).not.toContain('AB12CD34EF56');
    expect(sent).not.toContain(JSON.stringify(homedir()).slice(1, -1));
    expect(outputs(1)[0].output).toContain('****EF56');
  });

  it('is cut short when it is very long, and read as a failure when it is not a result', async () => {
    openai.replies = [{ items: [call('read_page', {}, 'c1'), call('read_page', {}, 'c2')] }, { items: [message('Fine.')] }];
    let n = 0;
    await say(elsewhere(), assistant, () => (n++ ? { nonsense: 1 } as unknown as AppToolResult : { ok: true, text: 'x'.repeat(RESULT_MAX + 500) }));
    const [long, odd] = outputs(1);
    expect(long.output).toHaveLength(RESULT_MAX + '\n(Cut short here.)'.length);
    expect(odd.output).toBe('The app did not say what came of this.');
  });

  it('may wait for the owner, and is let go when they press Stop', async () => {
    openai.replies = [{ items: [call('adjust_saber', { volume: 1000, brightness: null, clash: null, effect: null }, 'c1'), call('look_up', { what: 'saber', search: null }, 'c2')] }];
    let waiting = '';
    const answer = say(elsewhere('Turn it down'), assistant, (e) => { waiting = e.id; return null; });
    await vi.waitFor(() => expect(waiting).not.toBe(''));
    assistant.stop();
    expect((await answer).outcome).toMatchObject({ ok: false, kind: 'stopped' });
    assistant.toolResult(waiting, { ok: true, text: 'Too late.' });
    expect((await say(elsewhere('Go on'))).outcome).toEqual({ ok: true });
    expect(outputs(1).map((o: { output: string }) => o.output)).toEqual([expect.stringMatching(/pressed Stop before the app said/), 'The owner pressed Stop, so this was not done.']);
  });

  it('is not asked of the page for the help, which is read here', async () => {
    openai.replies = [{ items: [call('read_help', { question: 'blade stays dark after install', page: 'build' })] }, { items: [message('Try this.')] }];
    const r = await say(elsewhere());
    expect(r.got.some((e) => e.type === 'tool')).toBe(false);
    expect(outputs(1)[0].output).toMatch(/^## /);
    expect(r.got.find((e) => e.type === 'step')).toEqual({ type: 'step', what: 'Looking in the help' });
  });
});

describe('when there is no answer', () => {
  const refusal = (status: number, code: string) => ({ status, body: { error: { code, message: 'secret detail' } } });

  it('says what each refusal means', async () => {
    for (const [reply, kind] of [
      [refusal(429, 'subscription_sharing_usage_limit_exceeded'), 'limit'],
      [refusal(403, 'subscription_sharing_user_not_eligible'), 'no-plan'],
      [{ status: 403, body: { detail: 'unsupported region' } }, 'no-plan'],
      [refusal(400, 'subscription_sharing_unsupported_capability'), 'failed'],
      [refusal(429, 'rate_limit_exceeded'), 'busy'],
      [{ text: 'Half an ans', end: 'failed', code: 'server_error' }, 'busy'],
      [{ text: 'Half an ans', end: 'failed', code: 'server_is_overloaded' }, 'busy'],
      [{ end: 'failed', code: 'subscription_sharing_usage_limit_exceeded' }, 'limit'],
      [{ end: 'incomplete' }, 'failed'],
      [{ text: 'Half an ans', end: 'cut' }, 'offline'],
    ] as const) {
      openai.replies = [reply];
      const { outcome } = await say();
      expect(outcome, JSON.stringify(reply)).toMatchObject({ ok: false, kind });
      expect((outcome as { text: string }).text).not.toMatch(/secret detail/);
    }
    expect(logged.join('\n')).toContain('refused: 429 subscription_sharing_usage_limit_exceeded (request req_test)');
  });

  it('takes the message back, so sending it again does not say it twice', async () => {
    openai.replies = [refusal(400, 'x')];
    await say(); await say();
    expect(talk(1)).toHaveLength(1);
    expect(talk(1)[0].content[0].text).toContain(PLAIN);
    expect(told(1)).toHaveLength(3);
  });

  it('tries again by itself when OpenAI is briefly unavailable, and gives up after a few', async () => {
    const down = refusal(503, 'subscription_sharing_usage_unavailable');
    openai.replies = [down, down];
    expect((await say()).outcome).toEqual({ ok: true });
    openai.replies = [down, down, down];
    expect((await say()).outcome).toMatchObject({ ok: false, kind: 'busy' });
    expect(openai.asked).toHaveLength(6);
  });

  // Seen on the first live run: OpenAI took the message, then failed on the way with this code.
  it('tries again when the model turns out to be overloaded, says so meanwhile, and says it once', async () => {
    const full = { end: 'failed', code: 'server_is_overloaded' } as const;
    openai.replies = [full, full, { items: [message('Here you are.')] }];
    const r = await say();
    expect(r.outcome).toEqual({ ok: true });
    expect(r.text).toBe('Here you are.');
    expect(r.got.filter((e) => e.type === 'step')).toEqual([{ type: 'step', what: 'OpenAI is busy, trying again' }, { type: 'step', what: 'OpenAI is busy, trying again' }]);
    expect(openai.asked[2].input).toEqual(openai.asked[0].input);

    openai.replies = [full, full, full];
    const { outcome } = await say(ask('And now?'));
    expect(outcome).toMatchObject({ ok: false, kind: 'busy', text: expect.stringMatching(/overloaded at OpenAI just now.*try another model/) });
    expect(logged.join('\n')).toContain('no answer: busy at step 1 with gpt-test-sol');
  });

  it('does not start an answer over once some of it has been said', async () => {
    openai.replies = [{ text: 'Half an ans', end: 'failed', code: 'server_is_overloaded' }];
    expect(await say()).toMatchObject({ outcome: { ok: false, kind: 'busy' }, text: 'Half an ans' });
    expect(openai.asked).toHaveLength(1);
  });

  it('stops at once while waiting to try again', async () => {
    openai.replies = [{ end: 'failed', code: 'server_is_overloaded' }];
    const patient = build({ waits: [60_000] });
    const from = Date.now();
    expect(await patient.send(ask(), (e) => { if (e.type === 'step') setTimeout(() => patient.stop(), 5); })).toMatchObject({ ok: false, kind: 'stopped' });
    expect(Date.now() - from).toBeLessThan(5000);
  });

  it('renews a sign-in OpenAI turns down, once', async () => {
    await assistant.models(); openai.live.clear();
    expect((await say()).outcome).toEqual({ ok: true });
    openai.live.clear(); openai.refreshError = { status: 400, error: 'refresh_token_expired' };
    expect((await say()).outcome).toMatchObject({ ok: false, kind: 'signed-out' });
    expect((await auth.status()).state).toBe('signed-out');
  });

  it('says so when OpenAI cannot be reached', async () => {
    const cut = build({ fetch: async () => { throw new TypeError('getaddrinfo at_123'); } });
    expect((await say(ask(), cut)).outcome).toMatchObject({ ok: false, kind: 'offline' });
  });

  it('gives up on a stream that has gone quiet', async () => {
    openai.replies = [{ text: 'Hm', end: 'hang' }];
    expect((await say(ask(), build({ silentMs: 80 }))).outcome).toMatchObject({ ok: false, kind: 'offline' });
  });
});

describe('stopping', () => {
  it('ends the answer at once, tells the page nothing more, and leaves the chat usable', async () => {
    openai.replies = [{ text: 'Thinking about it', end: 'hang' }];
    const got: AssistantEvent[] = [];
    const done = assistant.send(ask(), (e) => got.push(e));
    await vi.waitFor(() => expect(got.length).toBeGreaterThan(0));
    expect(await assistant.send(ask('Another'), () => undefined)).toMatchObject({ ok: false, text: expect.stringMatching(/Still working/) });
    assistant.stop();
    expect(await done).toEqual({ ok: false, kind: 'stopped', text: 'Stopped.' });
    expect((await say()).outcome).toEqual({ ok: true });
  });

  it('answers the calls it was stopped in, so the next message is accepted', async () => {
    openai.replies = [{ items: [call('find_templates', { query: 'x', kind: null }), propose()] }];
    const got: AssistantEvent[] = [];
    const out = await assistant.send(ask(), (e) => { got.push(e); assistant.stop(); });
    expect(out).toMatchObject({ ok: false, kind: 'stopped' });
    expect(got.filter((e) => e.type === 'proposal')).toEqual([]);
    expect((await say(ask('Go on'))).outcome).toEqual({ ok: true });
    expect(outputs(1)[1].output).toBe('The owner pressed Stop, so this was not done.');
  });

  it('a new chat started meanwhile is not filled by the old answer', async () => {
    openai.replies = [{ text: 'Old', end: 'hang' }];
    const got: AssistantEvent[] = []; const done = assistant.send(ask('Old question'), (e) => got.push(e));
    await vi.waitFor(() => expect(got.length).toBeGreaterThan(0));
    assistant.reset();
    expect((await say(ask('New question'))).outcome).toEqual({ ok: true });
    expect(await done).toMatchObject({ kind: 'stopped' });
    expect(talk(1)).toHaveLength(1);
  });
});

describe('the pieces', () => {
  it('takes only a well-formed request from the page', () => {
    expect(readRequest({ text: ' hi ', app: 'Here.', style: { name: 'n', code: 'Red', labels: ['a', 5, ''] }, saber: { pixels: 132, os: 'v8', prop: 7, name: 'My saber', serial: '123' } }))
      .toEqual({ text: 'hi', app: 'Here.', style: { name: 'n', code: 'Red', labels: ['a', null, null] }, saber: { pixels: 132, os: 'v8', prop: null, board: null } });
    expect(readRequest({ text: 'hi', app: '', saber: { pixels: -4 } })).toEqual({ text: 'hi', app: '', style: null, saber: null });
    for (const bad of [null, {}, { text: '  ', app: '' }, { text: 'hi' }, { text: 'x'.repeat(4001), app: '' }, { text: 'hi', app: '', style: { name: 'n', code: 5 } }]) expect(() => readRequest(bad)).toThrow();
  });

  it('reads a stream however the network cuts it', async () => {
    const whole = Buffer.from('event: a\r\ndata: {"type":"a","t":"é"}\r\n\r\n: ping\n\ndata: {"type":\ndata: "b"}\n\ndata: oops\n\ndata: [DONE]\n\ndata: {"type":"c"}');
    for (const size of [1, 3, 7, 500]) {
      const parts = (async function* () { for (let i = 0; i < whole.length; i += size) yield whole.subarray(i, i + size); })();
      const got: unknown[] = []; for await (const e of events(parts)) got.push(e);
      expect(got, `${size} bytes at a time`).toEqual([{ type: 'a', t: 'é' }, { type: 'b' }, { type: 'c' }]);
    }
  });

  it('writes a picture any PNG reader takes', () => {
    const b = png({ width: 2, height: 2, rgb: Uint8Array.from([255, 0, 0, 0, 255, 0, 0, 0, 255, 9, 8, 7]) });
    expect(b.subarray(1, 4).toString()).toBe('PNG');
    expect([b.readUInt32BE(16), b.readUInt32BE(20)]).toEqual([2, 2]);
    const at = b.indexOf('IDAT'); const raw = inflateSync(b.subarray(at + 4, at + 4 + b.readUInt32BE(at - 4)));
    expect([...raw]).toEqual([0, 255, 0, 0, 0, 255, 0, 0, 0, 0, 255, 9, 8, 7]);
  });

  it('has plain words for a failure nobody planned for', () => {
    expect(failure(418, '').message).toMatch(/error 418/);
    expect(failure(0, 'odd_code').message).toMatch(/odd_code/);
  });
});
