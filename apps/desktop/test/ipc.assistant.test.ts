// The assistant's requests (main/ipc.ts, `ai:*`), through the registered handlers and against a stand-in for
// OpenAI: what the page is told, that nothing is asked of OpenAI before the owner signs in or while the tour runs, and
// that neither the page nor the run log ever sees a token.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FakeOpenAi, call as toolCall, message } from './fakeOpenAi';
import { caller, fakeEvent, type IpcState } from './ipc.harness';

const s = vi.hoisted(() => ({
  handlers: new Map(), userData: '', appPath: '', version: '0.3.0',
  openExternal: vi.fn(async () => undefined), openPath: vi.fn(async () => ''), showItemInFolder: vi.fn(),
})) as IpcState;
vi.mock('electron', async () => (await import('./ipc.harness')).electronStub(s));

const ENV = ['HILTWRIGHT_USER_DATA', 'HILTWRIGHT_SD_ROOT', 'HILTWRIGHT_BUILD_ROOT', 'HILTWRIGHT_FAKE_OPENAI'];
let saved: Record<string, string | undefined> = {}; let root = ''; let openai: FakeOpenAi; let log: ReturnType<typeof vi.spyOn>;
const call = caller(s);
const request = (text = 'Make it red') => ({ text, app: 'The owner is on the page Style editor.', style: { name: 'My style', code: 'Layers<Blue,InOutTrL<TrWipe<300>,TrWipeIn<500>>>', labels: [] }, saber: null });

beforeEach(async () => {
  saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
  root = await mkdtemp(join(tmpdir(), 'hw-ipc-ai-')); s.userData = join(root, 'userData'); s.appPath = join(root, 'app');
  await mkdir(s.userData, { recursive: true });
  openai = await new FakeOpenAi().start();
  Object.assign(process.env, { HILTWRIGHT_USER_DATA: s.userData, HILTWRIGHT_SD_ROOT: root, HILTWRIGHT_BUILD_ROOT: join(root, 'builds'), HILTWRIGHT_FAKE_OPENAI: openai.origin });
  s.handlers.clear(); s.openExternal.mockClear(); vi.resetModules();
  log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  (await import('../src/main/ipc')).registerIpc();
});
afterEach(async () => {
  expect(log.mock.calls.flat().join('\n')).not.toMatch(/at_|rt_|owner@|Make it red/);
  for (const k of ENV) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  vi.restoreAllMocks(); await openai.stop(); await rm(root, { recursive: true, force: true });
});

describe('the assistant\'s requests', () => {
  it('ask nothing of OpenAI before the owner signs in', async () => {
    expect(await call('ai:status')).toMatchObject({ state: 'signed-out', account: null });
    expect(await call('ai:send', request())).toMatchObject({ ok: false, kind: 'signed-out' });
    await expect(call('ai:models')).rejects.toThrow(/not signed in/);
    expect(openai.authorized).toEqual([]);
    expect(openai.asked).toEqual([]);
  });

  it('sign in, answer, and sign out, with nothing readable kept', async () => {
    const r = await call('ai:signIn', false);
    expect(r).toEqual({ status: { state: 'ready', account: { email: 'owner@example.com', name: 'Test Owner' }, welcome: true, kept: true }, problem: null });
    expect(s.openExternal).not.toHaveBeenCalled(); // the stand-in needs no browser
    expect(await readFile(join(s.userData, 'chatgpt-account.json'), 'utf8')).not.toMatch(/at_|rt_|owner@/);
    expect(await call('ai:welcomed')).toMatchObject({ welcome: false });
    expect(await call('ai:models')).toMatchObject({ chosen: 'gpt-test-sol' });
    await call('ai:setModel', 'gpt-test-mini');
    await expect(call('ai:setModel', 'gpt-hidden')).rejects.toThrow(/not on offer/);

    openai.replies = [{ items: [toolCall('propose_style', { code: 'Layers<Red,InOutTrL<TrWipe<300>,TrWipeIn<500>>>', name: null, layer_names: [], summary: 'Red now.', new_style: true })] }, { items: [message('Red it is.')] }];
    const e = fakeEvent();
    // The page, which puts the style in the editor and says so.
    e.sender.send.mockImplementation(((_channel: string, x: { type: string; id: string }) => { if (x.type === 'proposal') void call('ai:toolResult', x.id, { ok: true, text: 'In the editor.' }); }) as never);
    expect(await s.handlers.get('ai:send')!(e, request())).toEqual({ ok: true });
    const told = e.sender.send.mock.calls as [string, { type: string }][];
    expect(openai.asked[1].input.at(-1)).toMatchObject({ type: 'function_call_output', output: 'In the editor.' });
    expect(told.every(([channel]) => channel === 'ai:event')).toBe(true);
    expect(told.map(([, x]) => x.type)).toContain('proposal');
    expect(openai.asked[0].model).toBe('gpt-test-mini');

    expect(await call('ai:signOut')).toMatchObject({ revoked: true, status: { state: 'signed-out' } });
    expect(await call('ai:send', request())).toMatchObject({ ok: false, kind: 'signed-out' });
  });

  it('say in plain words why a sign-in did not work', async () => {
    openai.deny = true;
    expect(await call('ai:signIn', false)).toMatchObject({ status: { state: 'signed-out' }, problem: expect.stringMatching(/did not allow/) });
  });

  it('refuse a message that is not one', async () => {
    for (const bad of [undefined, {}, { text: 'x' }, { ...request(), app: undefined }, { ...request(), text: 'x'.repeat(5000) }]) await expect(call('ai:send', bad)).rejects.toThrow();
  });

  it('send nothing while the tour runs, but can still be stopped', async () => {
    await call('ai:signIn', false);
    await call('tour:set', true);
    for (const c of ['ai:signIn', 'ai:signOut', 'ai:models', 'ai:setModel', 'ai:send', 'ai:toolResult', 'ai:welcomed']) await expect(call(c, request()), c).rejects.toThrow(/tour is running/);
    for (const c of ['ai:status', 'ai:stop', 'ai:reset', 'ai:cancelSignIn']) await call(c);
    expect(openai.asked).toEqual([]);
    await call('tour:set', false);
  });

  it('open only ChatGPT\'s usage page', async () => {
    await call('ai:openUsage', 'https://example.com');
    expect(s.openExternal.mock.calls).toEqual([['https://chatgpt.com/settings/usage']]);
  });
});
