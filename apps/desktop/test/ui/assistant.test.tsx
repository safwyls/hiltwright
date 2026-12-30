// @vitest-environment jsdom
// The assistant beside the page (Assistant.tsx, chatgptAccount.tsx) and in Settings: signing in, asking, how what the
// assistant does is told, asked about and undone, how a style it made lands in the editor and is saved and credited, and
// what each failure offers. The style editor is the real one, joined to the panel as the shell joins them; what each tool
// does in the app is assistantActions.test.tsx.
import { useRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { parseStyle, printStyle, type LookDef } from '@hiltwright/core';
import type { AppToolName, AppToolResult } from '../../src/shared/appTools';
import type { AssistantEvent, AssistantOutcome, AssistantProposal, AssistantRequest, AssistantStatus } from '../../src/shared/assistant';
import { deferred, fakeLooksApi, installDomStubs, type FakeLooksApi } from './L1.fakes';

vi.mock('../../src/renderer/src/BladePreview', async (orig) => ({ ...(await orig<object>()), BladePreview: () => <div data-testid="preview" /> }));

import { Assistant } from '../../src/renderer/src/Assistant';
import type { AppHandle } from '../../src/renderer/src/assistantActions';
import { StyleEditor, type EditorHandle, type LeaveGuard } from '../../src/renderer/src/StyleEditor';
import { Settings } from '../../src/renderer/src/Settings';

const OUT: AssistantStatus = { state: 'signed-out', account: null, welcome: false, kept: true };
const READY: AssistantStatus = { state: 'ready', account: { email: 'owner@example.com', name: null }, welcome: false, kept: true };
const RED = 'Layers<Red,ResponsiveClashL<White>,InOutTrL<TrWipe<300>,TrWipeIn<500>>>';
const proposal = (over: Partial<AssistantProposal> = {}): AssistantProposal => ({ name: 'My style', code: printStyle(parseStyle(RED)), labels: ['Red base', 'White clash', null], summary: 'The blade is red now.', fresh: false, ...over });
const IDEAS = ['What should I do next?', 'What is a preset?'];

function fakeAi(status: AssistantStatus) {
  const listeners = new Set<(e: AssistantEvent) => void>(); let n = 0;
  const tell = (e: AssistantEvent) => act(async () => { for (const l of listeners) l(e); });
  const results = new Map<string, AppToolResult>();
  /** Send something for the page to do, and give what the page answers. */
  const answered = async (e: AssistantEvent & { id: string }) => { await tell(e); await waitFor(() => expect(results.has(e.id)).toBe(true), { timeout: 6000 }); return results.get(e.id)!; };
  return {
    tell, results,
    propose: (p: AssistantProposal = proposal()) => answered({ type: 'proposal', id: `p${++n}`, proposal: p }),
    use: (name: AppToolName, args: unknown = {}) => answered({ type: 'tool', id: `t${++n}`, name, args }),
    /** The same without waiting: for one that asks the owner. */
    begin: async (name: AppToolName, args: unknown = {}) => { const id = `t${++n}`; await tell({ type: 'tool', id, name, args }); return id; },
    status: vi.fn(async () => status),
    signIn: vi.fn(async (_other: boolean) => ({ status: { ...READY, welcome: true } as AssistantStatus, problem: null as string | null })),
    cancelSignIn: vi.fn(async () => undefined),
    signOut: vi.fn(async () => ({ status: { ...OUT, account: READY.account }, revoked: true })),
    welcomed: vi.fn(async () => READY),
    models: vi.fn(async () => ({ models: [{ id: 'a', name: 'Model A' }, { id: 'b', name: 'Model B' }], chosen: 'a' as string | null })),
    setModel: vi.fn(async (_id: string) => undefined),
    send: vi.fn(async (_r: AssistantRequest): Promise<AssistantOutcome> => ({ ok: true })),
    toolResult: vi.fn(async (id: string, r: AppToolResult) => { results.set(id, r); }),
    stop: vi.fn(async () => undefined), reset: vi.fn(async () => undefined), openUsage: vi.fn(async () => undefined),
    onEvent: (cb: (e: AssistantEvent) => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; },
  };
}

let api: FakeLooksApi; let ai: ReturnType<typeof fakeAi>;
beforeEach(() => { installDomStubs(); api = fakeLooksApi(); vi.spyOn(console, 'log').mockImplementation(() => undefined); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); delete document.documentElement.dataset.theme; });

const install = (status: AssistantStatus) => { ai = fakeAi(status); (window.hiltwright as unknown as { ai: unknown }).ai = ai; };
const btn = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const box = () => screen.getByRole('textbox', { name: 'Message to the assistant' }) as HTMLTextAreaElement;
const log = () => screen.getByRole('log', { name: 'Chat' });
const nameBox = () => screen.getByRole('textbox', { name: 'Style name' }) as HTMLInputElement;
const SABER = { pixels: 132, os: '8.10', prop: 'Fett263', board: 'V2' as const };

/** The panel and the style editor, joined as App.tsx joins them. `editor` false: a page without a style on it. */
function Host({ editor = true, editing = null, paused = false, onSaved = () => undefined, onNeeded }: { editor?: boolean; editing?: LookDef | null; paused?: boolean; onSaved?: (l: LookDef) => void; onNeeded?: () => void }) {
  const [open, setOpen] = useState(true);
  const [on, setOn] = useState({ editor, look: editing, n: 0 });
  const held = useRef<EditorHandle | null>(null); const guard = useRef<LeaveGuard | null>(null);
  const none = { saber: null, info: null, live: false, model: null, loading: false } as unknown as AppHandle['ws'];
  const handle: AppHandle = {
    page: on.editor ? 'editor' : 'armory', ws: none, liveWs: none, board: { status: 'idle', saber: null, library: [], plugged: [], card: { shared: false, root: null }, save: { kind: 'idle' } } as unknown as AppHandle['board'],
    get editor() { return held.current; },
    go: async () => true, show: async () => true, point: () => undefined, refresh: () => undefined,
    openEditor: (l) => new Promise((resolve) => { const go = () => { setOn((o) => ({ editor: true, look: l, n: o.n + 1 })); resolve(true); }; if (guard.current) guard.current(go, () => resolve(false)); else go(); }),
  };
  return (
    <>
      {on.editor && <StyleEditor key={on.n} editing={on.look} onSaved={onSaved} onDemo={() => undefined} onLeaveGuard={(g) => { guard.current = g; }} onHandle={(h) => { held.current = h; }} assistant={{ open, toggle: () => setOpen(!open) }} />}
      <button type="button" onClick={() => setOpen(!open)}>Assistant</button>
      <Assistant hidden={!open} paused={paused} where="Style editor" ideas={IDEAS} app={() => handle} onNeeded={() => { setOpen(true); onNeeded?.(); }} onClose={() => setOpen(false)} request={() => ({ app: 'The note.', style: held.current?.style() ?? null, saber: SABER })} />
    </>
  );
}
async function open(status = READY, p: Parameters<typeof Host>[0] = {}) {
  install(status);
  const user = userEvent.setup({ delay: null });
  const onSaved = vi.fn();
  const utils = render(<Host onSaved={onSaved} {...p} />);
  await screen.findByRole('button', { name: status.state === 'ready' ? 'Send' : 'Continue with ChatGPT' });
  return { user, onSaved, ...utils };
}
/** Send a message and leave it unanswered: `answer` ends it. */
async function ask(user: ReturnType<typeof userEvent.setup>, text = 'Make it red') {
  const d = deferred<AssistantOutcome>(); ai.send.mockReturnValueOnce(d.promise);
  await user.type(box(), `${text}{Enter}`);
  return { answer: (o: AssistantOutcome = { ok: true }) => act(async () => { d.resolve(o); await d.promise; }) };
}

describe('getting in', () => {
  it('is not offered on the website, where the editor has no assistant beside it', () => {
    install(READY);
    render(<StyleEditor editing={null} onSaved={vi.fn()} onDemo={vi.fn()} inBrowser />);
    expect(screen.queryByRole('button', { name: 'Describe a style' })).toBeNull();
    expect(ai.status).not.toHaveBeenCalled();
  });

  it('says what goes to OpenAI before the owner signs in, then whose plan is used', async () => {
    const { user } = await open(OUT);
    expect(log().textContent).toMatch(/OpenAI gets what you type, the page you are on and how your saber's setup stands/);
    expect(log().textContent).toMatch(/Serial numbers, folders and sound files are never sent, and nothing is sent before you sign in/);
    expect(screen.queryByRole('textbox', { name: 'Message to the assistant' })).toBeNull();
    expect(ai.models).not.toHaveBeenCalled();
    await user.click(btn('Continue with ChatGPT'));
    expect(ai.signIn).toHaveBeenCalledWith(false);
    const dialog = await screen.findByRole('dialog', { name: "You're using your ChatGPT plan" });
    await user.click(within(dialog).getByRole('button', { name: 'Got it' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(ai.welcomed).toHaveBeenCalled();
    expect(box()).toBeTruthy();
    expect(screen.getByText(/Using ChatGPT plan/)).toBeTruthy();
    await user.click(btn('Manage usage'));
    expect(ai.openUsage).toHaveBeenCalled();
    expect(ai.send).not.toHaveBeenCalled();
  });

  it('can be cancelled while the browser is open, and says why a sign-in did not work', async () => {
    const { user } = await open(OUT);
    const d = deferred<Awaited<ReturnType<typeof ai.signIn>>>(); ai.signIn.mockReturnValueOnce(d.promise);
    await user.click(btn('Continue with ChatGPT'));
    await ai.tell({ type: 'status', status: { ...OUT, state: 'signing-in' } });
    await user.click(btn('Cancel'));
    expect(ai.cancelSignIn).toHaveBeenCalled();
    await act(async () => { d.resolve({ status: OUT, problem: 'Sign-in cancelled.' }); await d.promise; });
    expect(screen.getByText('Sign-in cancelled.')).toBeTruthy();
  });

  it('is ready to type in once signed in, and never takes the rest of a word typed elsewhere', async () => {
    const { user } = await open(OUT);
    await user.clear(nameBox()); await user.type(nameBox(), 'Em');
    await ai.tell({ type: 'status', status: READY });
    await screen.findByRole('button', { name: 'Send' });
    await user.keyboard('ber');
    expect(nameBox().value).toBe('Ember'); expect(box().value).toBe('');
    // Opened with its button, it is where the typing goes.
    await user.click(btn('Close the assistant')); await user.click(btn('Assistant'));
    await user.keyboard('Hello');
    expect(box().value).toBe('Hello'); expect(nameBox().value).toBe('Ember');
  });

  it('offers the last account, another one, and the plan when it was not allowed', async () => {
    const { user } = await open({ ...READY, state: 'no-plan' });
    expect(screen.getByText(/was not allowed to use your ChatGPT plan/).textContent).toContain('owner@example.com');
    await user.click(btn('Use a different account'));
    expect(ai.signIn).toHaveBeenCalledWith(true);
  });
});

describe('asking', () => {
  it('sends the note on the app, the style in the editor and the saber, and shows the answer as it comes', async () => {
    const { user } = await open();
    const m = await ask(user, 'What is this?');
    const sent = ai.send.mock.calls[0][0];
    expect(sent).toMatchObject({ text: 'What is this?', app: 'The note.', saber: SABER, style: { name: nameBox().value } });
    expect(() => parseStyle(sent.style!.code)).not.toThrow();
    await ai.tell({ type: 'step', what: 'Reading how the templates work' });
    expect(screen.getByText(/Reading how the templates work…/)).toBeTruthy();
    await ai.tell({ type: 'text', delta: 'A blue ' }); await ai.tell({ type: 'text', delta: 'blade.' });
    expect(screen.getByText('A blue blade.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();
    await user.click(btn('Stop'));
    expect(ai.stop).toHaveBeenCalled();
    await m.answer({ ok: false, kind: 'stopped', text: 'Stopped.' });
    expect(within(log()).getByText('Stopped.')).toBeTruthy();
    expect(btn('Send')).toBeTruthy();
  });

  it('goes without a style on every other page', async () => {
    const { user } = await open(READY, { editor: false });
    await ask(user, 'What is a preset?');
    expect(ai.send.mock.calls[0][0].style).toBeNull();
  });

  it('takes a suggestion, offers them again after an answer, and starts a new line with Shift and Enter', async () => {
    const { user } = await open();
    await user.type(box(), 'one{Shift>}{Enter}{/Shift}two');
    expect(box().value).toBe('one\ntwo');
    expect(ai.send).not.toHaveBeenCalled();
    await user.clear(box());
    await user.click(btn(IDEAS[0]));
    expect(ai.send.mock.calls[0][0].text).toBe(IDEAS[0]);
    const more = await screen.findByRole('group', { name: 'Ask about Style editor' });
    await user.click(within(more).getByRole('button', { name: IDEAS[1] }));
    expect(ai.send.mock.calls[1][0].text).toBe(IDEAS[1]);
  });

  it('keeps the chat, and a message half typed, while the panel is closed', async () => {
    const { user, unmount } = await open();
    const m = await ask(user); await ai.tell({ type: 'text', delta: 'Working on it.' });
    await user.type(box(), 'And then');
    await user.click(btn('Close the assistant'));
    expect(screen.queryByRole('log')).toBeNull();
    await m.answer();
    await user.click(btn('Assistant'));
    expect(within(log()).getByText('Working on it.')).toBeTruthy();
    expect(box().value).toBe('And then');
    await user.click(btn('New chat'));
    await waitFor(() => expect(within(log()).queryByText('Working on it.')).toBeNull());
    ai.reset.mockClear(); unmount();
    expect(ai.reset).toHaveBeenCalled();
  });

  it('does not show a late answer in a new chat', async () => {
    const { user } = await open();
    const m = await ask(user);
    await user.click(btn('New chat'));
    await m.answer({ ok: false, kind: 'stopped', text: 'Stopped.' });
    expect(within(log()).queryByText('Stopped.')).toBeNull();
  });

  it('offers the account\'s models', async () => {
    const { user } = await open();
    await user.click(await screen.findByRole('combobox', { name: 'Model' }).catch(() => btn(/Model/)));
    await user.click(screen.getByRole('option', { name: 'Model B' }));
    expect(ai.setModel).toHaveBeenCalledWith('b');
  });
});

describe('what the assistant does', () => {
  it('is told in the chat with a way back, and the next message says what was undone', async () => {
    document.documentElement.dataset.theme = 'station';
    const { user } = await open(READY, { editor: false });
    const m = await ask(user, 'A brighter theme');
    expect((await ai.use('change_app', { theme: 'Hoth', favourites_first: null })).ok).toBe(true);
    // While the assistant works, what it did is not pulled out from under it.
    expect(btn('Undo: Switched to the theme Hoth.').disabled).toBe(true);
    await m.answer();
    await user.click(btn('Undo: Switched to the theme Hoth.'));
    expect(document.documentElement.dataset.theme).toBe('station');
    expect(await within(log()).findByText('Undone.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Undo:/ })).toBeNull();
    await ask(user, 'Thanks');
    expect(ai.send.mock.calls[1][0].app).toBe('The note.\nSince the last message the owner undid this: Switched to the theme Hoth.');
  });

  it('waits for the owner where it has to, with the chat opened to ask', async () => {
    const mine = { id: 'mine', name: 'Ember', source: 'built', by: 'you', roles: ['main'], args: [], code: 'x', header: null, preview: '#f00', style: { version: 2, name: 'Ember', tree: parseStyle(RED) } } as unknown as LookDef;
    const { user, onSaved } = await open(READY, { editing: mine });
    await user.type(nameBox(), ' two');
    const m = await ask(user, 'Save it');
    await user.click(btn('Close the assistant'));
    const id = await ai.begin('save_style');
    const q = await screen.findByRole('group', { name: 'The assistant asks' });
    expect(q.textContent).toMatch(/Save the changes to "Ember two"\?/);
    expect(screen.getByRole('status').textContent).toContain('Waiting for you');
    expect(ai.results.has(id)).toBe(false);
    await user.click(within(q).getByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(ai.results.get(id)?.ok).toBe(false));
    expect(within(q).queryByRole('button')).toBeNull();
    expect(q.textContent).toContain('Not done.');
    const again = await ai.begin('save_style');
    await user.click(await screen.findByRole('button', { name: 'Save it' }));
    await waitFor(() => expect(ai.results.get(again)?.ok).toBe(true));
    expect(onSaved).toHaveBeenCalledTimes(1);
    await m.answer();
  });

  it('takes Stop, a new chat and the tour as a no', async () => {
    const mine = { id: 'mine', name: 'Ember', source: 'built', by: 'you', roles: ['main'], args: [], code: 'x', header: null, preview: '#f00', style: { version: 2, name: 'Ember', tree: parseStyle(RED) } } as unknown as LookDef;
    const { user, rerender, onSaved } = await open(READY, { editing: mine });
    await user.type(nameBox(), ' two');
    for (const end of [() => user.click(btn('Stop')), () => user.click(btn('New chat')), async () => { rerender(<Host editing={mine} onSaved={onSaved} paused />); }]) {
      const m = await ask(user, 'Save it');
      const id = await ai.begin('save_style');
      await screen.findByRole('button', { name: 'Save it' });
      await end();
      await waitFor(() => expect(ai.results.get(id)?.ok).toBe(false));
      await m.answer({ ok: false, kind: 'stopped', text: 'Stopped.' });
    }
    expect(onSaved).not.toHaveBeenCalled();
    expect(ai.stop).toHaveBeenCalled();
  });
});

describe('a style the assistant made', () => {
  it('lands in the full editor unsaved, is one step to undo, and is credited when saved', async () => {
    const { user, onSaved } = await open();
    const name = nameBox().value;
    const m = await ask(user);
    expect(await ai.propose(proposal({ name }))).toMatchObject({ ok: true });
    await m.answer();
    expect(within(log()).getByText(/The blade is red now\. The change is in the style editor, not saved yet\./)).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Full' }).getAttribute('aria-selected')).toBe('true');
    expect(api.looks.add).not.toHaveBeenCalled();
    await user.click(btn('Undo'));
    expect(screen.getByRole('tab', { name: 'Simple' }).getAttribute('aria-selected')).toBe('true');
    await user.click(btn('Redo'));
    await user.click(btn('Save as a style'));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const look = api.looks.add.mock.calls[0][0] as LookDef;
    expect(look).toMatchObject({ by: 'you', madeWith: 'ChatGPT', name });
    expect((look.style as { labels: unknown }).labels).toEqual(['Red base', 'White clash', null]);
    expect(printStyle((look.style as { tree: never }).tree)).toBe(proposal().code);
  });

  it('is not credited once undone', async () => {
    const { user } = await open();
    const m = await ask(user); await ai.propose(); await m.answer();
    await user.click(btn('Undo'));
    await user.click(btn('Save as a style'));
    await waitFor(() => expect(api.looks.add).toHaveBeenCalled());
    expect(api.looks.add.mock.calls[0][0]).not.toHaveProperty('madeWith');
  });

  it('waits for the owner when they changed the style meanwhile', async () => {
    const { user } = await open();
    const m = await ask(user);
    await user.clear(nameBox()); await user.type(nameBox(), 'Mine');
    expect(await ai.propose(proposal({ name: ai.send.mock.calls[0][0].style!.name }))).toMatchObject({ ok: false });
    await m.answer();
    expect(screen.getByRole('tab', { name: 'Simple' }).getAttribute('aria-selected')).toBe('true');
    await user.click(btn('Use this version instead'));
    expect(screen.getByRole('tab', { name: 'Full' }).getAttribute('aria-selected')).toBe('true');
    expect(nameBox().value).toBe('Mine'); // the name the owner typed stays
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Use this version instead' })).toBeNull());
  });

  it('follows its own changes: a second one in the same answer goes straight in', async () => {
    const { user } = await open();
    const m = await ask(user);
    await ai.propose(); await ai.propose(proposal({ name: 'Ember', summary: 'And renamed.' }));
    await m.answer();
    expect(screen.queryByRole('button', { name: 'Use this version instead' })).toBeNull();
    expect(nameBox().value).toBe('Ember');
  });

  it('opens the editor by itself from another page', async () => {
    const { user } = await open(READY, { editor: false });
    const m = await ask(user, 'Make me a red blade');
    expect(await ai.propose(proposal({ name: 'Ruby', fresh: true }))).toMatchObject({ ok: true });
    await m.answer();
    expect(nameBox().value).toBe('Ruby');
    expect(within(log()).getByText(/The new style is in the style editor, not saved yet\./)).toBeTruthy();
  });

  it('never replaces a style with work in it when it is a new one: the owner is asked, and can stay', async () => {
    const { user } = await open();
    await user.clear(nameBox()); await user.type(nameBox(), 'Mine');
    const m = await ask(user, 'Make me another');
    const { propose } = ai; let result: AppToolResult | null = null;
    const going = propose(proposal({ name: 'Ruby', fresh: true })).then((r) => { result = r; });
    const dialog = await screen.findByRole('alertdialog');
    expect(result).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: /keep|stay|cancel/i }));
    await going;
    expect(result).toMatchObject({ ok: false });
    await m.answer();
    expect(nameBox().value).toBe('Mine');
    await user.click(btn('Open this style'));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: /without saving/i }));
    await waitFor(() => expect(nameBox().value).toBe('Ruby'));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Open this style' })).toBeNull());
  });
});

describe('when there is no answer', () => {
  it('puts the message back to send again, and says what is wrong', async () => {
    const { user } = await open();
    const m = await ask(user);
    await m.answer({ ok: false, kind: 'offline', text: 'OpenAI could not be reached.' });
    expect(screen.getByRole('alert').textContent).toContain('OpenAI could not be reached.');
    expect(box().value).toBe('Make it red');
  });

  it('does not offer the message again when something was already changed', async () => {
    const { user } = await open();
    const m = await ask(user); await ai.propose();
    await m.answer({ ok: false, kind: 'offline', text: 'Lost.' });
    expect(box().value).toBe('');
    document.documentElement.dataset.theme = 'station';
    const n = await ask(user, 'A brighter theme'); await ai.use('change_app', { theme: 'Hoth', favourites_first: null });
    await n.answer({ ok: false, kind: 'offline', text: 'Lost again.' });
    expect(box().value).toBe('');
  });

  it('points at the usage page when a limit is reached', async () => {
    const { user } = await open();
    const m = await ask(user);
    await m.answer({ ok: false, kind: 'limit', text: 'You have reached a ChatGPT usage limit.' });
    await user.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Manage usage' }));
    expect(ai.openUsage).toHaveBeenCalled();
  });

  it('asks the owner to sign in again when the sign-in has ended, with the chat still there', async () => {
    const { user } = await open();
    const m = await ask(user);
    await ai.tell({ type: 'status', status: { ...OUT, account: READY.account } });
    await m.answer({ ok: false, kind: 'signed-out', text: 'Your ChatGPT sign-in has ended.' });
    expect(btn('Continue with ChatGPT')).toBeTruthy();
    expect(within(log()).getByText('Make it red')).toBeTruthy();
  });
});

describe('Settings', () => {
  it('shows the account and signs out, saying so when OpenAI did not confirm', async () => {
    install(READY); ai.signOut.mockResolvedValueOnce({ status: { ...OUT, account: READY.account }, revoked: false });
    const user = userEvent.setup({ delay: null });
    render(<Settings touring={false} />);
    await user.click(screen.getByRole('tab', { name: 'Assistant' }));
    const panel = screen.getByRole('region', { name: 'Assistant' });
    expect(await within(panel).findByText('owner@example.com')).toBeTruthy();
    await user.click(within(panel).getByRole('button', { name: 'Sign out' }));
    expect(await within(panel).findByText(/OpenAI did not confirm it/)).toBeTruthy();
    expect(within(panel).getByText(/Last signed in as owner@example.com/)).toBeTruthy();
  });

  it('offers no sign-in during the tour, and says when the sign-in cannot be kept', async () => {
    install(OUT);
    const open = () => userEvent.setup({ delay: null }).click(screen.getByRole('tab', { name: 'Assistant' }));
    render(<Settings touring />); await open();
    expect((await screen.findByRole('button', { name: 'Continue with ChatGPT' }) as HTMLButtonElement).disabled).toBe(true);
    cleanup(); install({ ...READY, kept: false });
    render(<Settings touring={false} />); await open();
    expect(await screen.findByText(/only until Hiltwright closes/)).toBeTruthy();
  });
});
