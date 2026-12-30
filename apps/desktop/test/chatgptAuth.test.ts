// Signing in with ChatGPT (main/chatgptAuth.ts), whole, against a stand-in for OpenAI: what is asked for, what is
// checked before an answer is believed, what is kept on disk, and when a sign-in is renewed or given up.

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatGptAuth, ChatGptError, OPENAI, endpointsFor, type AuthOptions, type Sealer } from '../src/main/chatgptAuth';
import { FakeOpenAi } from './fakeOpenAi';

let openai: FakeOpenAi;
let dir: string;
let file: string;
/** Not encryption: enough to see that what is written went through the sealer. */
const sealer: Sealer = {
  available: async () => true,
  seal: async (t) => `sealed:${Buffer.from(t).toString('base64')}`,
  open: async (s) => { if (!s.startsWith('sealed:')) throw new Error('not sealed'); return Buffer.from(s.slice(7), 'base64').toString(); },
};
const make = (over: Partial<AuthOptions> = {}) => new ChatGptAuth({ file, sealer, openBrowser: openai.browser, endpoints: endpointsFor(openai.origin), revokeWaits: [1, 1], ...over });
const failing = async (p: Promise<unknown>): Promise<ChatGptError> => { try { await p; } catch (err) { expect(err).toBeInstanceOf(ChatGptError); return err as ChatGptError; } throw new Error('it did not fail'); };
const kept = async () => { const f = JSON.parse(await readFile(file, 'utf8')) as { hostId: string; sealed: string }; return { hostId: f.hostId, ...(JSON.parse(await sealer.open(f.sealed)) as { accounts: Record<string, unknown>[]; active: string | null }) }; };

beforeEach(async () => { openai = await new FakeOpenAi().start(); dir = await mkdtemp(join(tmpdir(), 'hw-auth-')); file = join(dir, 'chatgpt-account.json'); });
afterEach(async () => { vi.restoreAllMocks(); await openai.stop(); await rm(dir, { recursive: true, force: true }); });

describe('where requests go', () => {
  it('is OpenAI, unless a development run names a stand-in on this computer', () => {
    expect(endpointsFor(undefined)).toBe(OPENAI);
    expect(endpointsFor('http://127.0.0.1:5123').token).toBe('http://127.0.0.1:5123/api/accounts/oauth/token');
    for (const elsewhere of ['https://example.com', 'http://example.com:80', 'http://127.0.0.1.example.com', 'http://localhost:80', 'file:///x', 'nonsense']) expect(endpointsFor(elsewhere), elsewhere).toBe(OPENAI);
  });
});

describe('signing in', () => {
  it('asks as a new app, and ends up signed in with the plan', async () => {
    const auth = make();
    expect(await auth.status()).toEqual({ state: 'signed-out', account: null, welcome: false, kept: true });
    const s = await auth.signIn();
    expect(s).toEqual({ state: 'ready', account: { email: 'owner@example.com', name: 'Test Owner' }, welcome: true, kept: true });
    const q = openai.authorized[0];
    expect(q).toMatchObject({ client_id: 'dynamic_agent_client', agent_name_hint: 'Hiltwright', response_type: 'code', code_challenge_method: 'S256', resource: 'https://api.openai.com/v1' });
    expect(q.ext_agent_host_id).toMatch(/^urn:uuid:[0-9a-f-]{36}$/);
    expect(q.scope.split(' ')).toEqual(['openid', 'profile', 'email', 'offline_access', 'resource.invoke', 'chatgpt.tokens.use.direct']);
    expect(q.redirect_uri).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/);
    expect(openai.tokenCalls[0]).toMatchObject({ grant_type: 'authorization_code', client_id: 'oaiapp_test1', redirect_uri: q.redirect_uri });
    expect(openai.live.has(await auth.token())).toBe(true);
    expect((await auth.welcomed()).welcome).toBe(false);
  });

  it('is still signed in after a restart, with nothing readable on disk', async () => {
    const first = make(); await first.signIn(); await first.setModel('gpt-test-mini');
    const token = await first.token();
    const raw = await readFile(file, 'utf8');
    expect(raw).not.toContain(token);
    expect(raw).not.toContain('owner@example.com');
    const again = make();
    expect((await again.status()).state).toBe('ready');
    expect(await again.token()).toBe(token);
    expect(await again.model()).toBe('gpt-test-mini');
  });

  it('comes back to the same account with the same client ID and computer', async () => {
    const auth = make(); await auth.signIn(); await auth.signOut(); await auth.signIn();
    const [a, b] = openai.authorized;
    expect(b.client_id).toBe('oaiapp_test1');
    expect(b.ext_agent_host_id).toBe(a.ext_agent_host_id);
    expect(b.login_hint).toBe('owner@example.com');
    expect(b).not.toHaveProperty('agent_name_hint');
    expect(b).not.toHaveProperty('id_token_hint'); // signed out: nothing kept to hint with
    expect(b).not.toHaveProperty('prompt');
    expect(b.state).not.toBe(a.state);
    expect((await kept()).accounts).toHaveLength(1);
  });

  it('registers again for another account, and keeps the first one\'s client ID', async () => {
    const auth = make(); await auth.signIn(); await auth.setModel('gpt-test-mini');
    openai.issueClient = 'oaiapp_test2'; openai.subject = 'user-2'; openai.claims = { email: 'second@example.com' };
    const s = await auth.signIn(true);
    expect(openai.authorized[1].client_id).toBe('dynamic_agent_client');
    expect(s.account?.email).toBe('second@example.com');
    expect((await kept()).accounts.map((a) => a.clientId)).toEqual(['oaiapp_test1', 'oaiapp_test2']);
    expect(await auth.model()).toBeNull();
  });

  it('keeps the sign-in but not the plan when the plan was not allowed, and asks again on the next try', async () => {
    openai.scope = 'openid profile email offline_access';
    const auth = make();
    expect((await auth.signIn()).state).toBe('no-plan');
    expect((await failing(auth.token())).kind).toBe('no-plan');
    openai.scope = null;
    expect((await auth.signIn()).state).toBe('ready');
    expect(openai.authorized[1]).toMatchObject({ client_id: 'oaiapp_test1', prompt: 'consent' });
    expect(openai.authorized[1].id_token_hint).toBeTruthy();
  });

  it('works until Hiltwright closes when this computer cannot encrypt', async () => {
    const plain: Sealer = { ...sealer, available: async () => false };
    const auth = make({ sealer: plain });
    expect(await auth.signIn()).toMatchObject({ state: 'ready', kept: false });
    const f = JSON.parse(await readFile(file, 'utf8')) as { hostId: string; sealed: unknown };
    expect(f.sealed).toBeNull();
    expect((await make({ sealer: plain }).status()).state).toBe('signed-out');
  });

  it('reads as signed out when the kept sign-in cannot be opened or the file is damaged', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await make().signIn();
    const f = JSON.parse(await readFile(file, 'utf8')) as { hostId: string };
    await writeFile(file, JSON.stringify({ ...f, sealed: 'someone else' }));
    const auth = make();
    expect((await auth.status()).state).toBe('signed-out');
    await auth.signIn();
    expect(openai.authorized[1].ext_agent_host_id).toBe(f.hostId);
    for (const odd of ['', '[]', 'null', '{"sealed":5}']) { await writeFile(file, odd); expect((await make().status()).state, odd).toBe('signed-out'); }
  });
});

describe('an answer that is not believed', () => {
  const refused = async (why: RegExp) => {
    const auth = make();
    const err = await failing(auth.signIn());
    expect(err.message).toMatch(why);
    expect(err.message).not.toMatch(/at_|rt_|eyJ|http/);
    expect((await auth.status()).state).toBe('signed-out');
  };

  it('is refused when the ID token is signed by another key', async () => { openai.signWithOtherKey = true; await refused(/wrong signature/); });
  it('is refused when it comes from elsewhere', async () => { openai.claims = { iss: 'https://example.com' }; await refused(/wrong sender/); });
  it('is refused when it is for another app', async () => { openai.claims = { aud: 'oaiapp_other' }; await refused(/another app/); });
  it('is refused when it is for several apps and does not name this one', async () => { openai.claims = { aud: ['oaiapp_test1', 'oaiapp_other'], azp: 'oaiapp_other' }; await refused(/another app/); });
  it('is refused when it belongs to another sign-in', async () => { openai.claims = { nonce: 'other' }; await refused(/another sign-in/); });
  it('is refused when it has run out, with a word about the clock', async () => { openai.claims = { exp: 1 }; await refused(/clock/); });
  it('is refused when OpenAI issued no client ID', async () => { openai.issueClient = null; await refused(/did not finish/); });
  it('says so when the owner does not allow it', async () => { openai.deny = true; await refused(/did not allow/); expect(openai.tokenCalls).toEqual([]); });

  it('leaves the account signed in as it was when a different one answers', async () => {
    const auth = make(); await auth.signIn(); const token = await auth.token();
    openai.subject = 'user-2';
    expect((await failing(auth.signIn())).message).toMatch(/different account/);
    expect(await auth.token()).toBe(token);
  });
});

describe('the way back from the browser', () => {
  it('takes only this sign-in\'s answer, at the address it was given', async () => {
    let redirect = ''; let state = '';
    const auth = make({ openBrowser: async (url) => { const q = new URL(url).searchParams; redirect = q.get('redirect_uri')!; state = q.get('state')!; } });
    const done = failing(auth.signIn());
    await vi.waitFor(() => expect(redirect).not.toBe(''));
    const get = async (path: string) => { const r = await fetch(new URL(path, redirect)); await r.text(); return r; };
    expect((await get('/')).status).toBe(404);
    expect((await get('/auth/callback')).status).toBe(400);
    expect((await get('/auth/callback?code=x&state=wrong')).status).toBe(400);
    expect((await get(`/auth/callback?code=x&state=${state}&iss=https%3A%2F%2Fexample.com`)).status).toBe(400);
    expect((await auth.status()).state).toBe('signing-in');
    expect((await failing(auth.signIn())).message).toMatch(/already open/);
    const end = await get(`/auth/callback?error=access_denied&state=${state}`);
    expect(end.headers.get('cache-control')).toBe('no-store');
    expect((await done).kind).toBe('stopped');
    await expect(fetch(redirect)).rejects.toThrow(); // the listener is gone
  });

  it('can be cancelled, and started again', async () => {
    const auth = make({ openBrowser: async () => undefined });
    const done = failing(auth.signIn());
    await vi.waitFor(async () => expect((await auth.status()).state).toBe('signing-in'));
    await vi.waitFor(async () => { auth.cancelSignIn(); expect((await auth.status()).state).toBe('signed-out'); });
    expect((await done).kind).toBe('stopped');
  });

  it('says so when no browser opens', async () => {
    const auth = make({ openBrowser: async () => { throw new Error('no browser at https://secret'); } });
    expect((await failing(auth.signIn())).message).toMatch(/could not be opened/);
    expect((await auth.status()).state).toBe('signed-out');
  });
});

describe('renewing the sign-in', () => {
  const later = (ms: number) => { let t = Date.now(); return { now: () => t, pass: () => { t += ms; } }; };

  it('renews an ending token once, however many ask, and keeps the new pair', async () => {
    const clock = later(58 * 60 * 1000); const auth = make({ now: clock.now });
    await auth.signIn(); const old = await auth.token();
    expect(openai.tokenCalls).toHaveLength(1);
    clock.pass();
    const all = await Promise.all([auth.token(), auth.token(), auth.token()]);
    expect(new Set(all).size).toBe(1);
    expect(all[0]).not.toBe(old);
    expect(openai.tokenCalls).toHaveLength(2);
    expect(openai.tokenCalls[1]).toMatchObject({ grant_type: 'refresh_token', client_id: 'oaiapp_test1', resource: 'https://api.openai.com/v1' });
    expect(openai.tokenCalls[1]).not.toHaveProperty('scope');
    expect((await kept()).accounts[0].accessToken).toBe(all[0]);
  });

  it('renews a token OpenAI turned down, but not one already replaced', async () => {
    const auth = make(); await auth.signIn(); const old = await auth.token();
    const fresh = await auth.token(old);
    expect(fresh).not.toBe(old);
    expect(await auth.token(old)).toBe(fresh);
    expect(openai.tokenCalls).toHaveLength(2);
  });

  it('ends the sign-in when OpenAI says it is over', async () => {
    for (const error of ['refresh_token_expired', { code: 'refresh_token_invalidated' }]) {
      const clock = later(2 * 3600 * 1000); const auth = make({ now: clock.now });
      openai.refreshError = null; await auth.signIn(); clock.pass(); openai.refreshError = { status: 400, error };
      expect((await failing(auth.token())).kind).toBe('signed-out');
      expect(await auth.status()).toMatchObject({ state: 'signed-out', account: { email: 'owner@example.com' } });
      expect((await kept()).accounts[0].refreshToken).toBeNull();
    }
  });

  it('keeps the sign-in through a passing fault', async () => {
    const clock = later(2 * 3600 * 1000); const auth = make({ now: clock.now });
    await auth.signIn(); clock.pass(); openai.refreshError = { status: 503, error: 'temporarily_unavailable' };
    expect((await failing(auth.token())).kind).toBe('busy');
    expect((await auth.status()).state).toBe('ready');
    openai.refreshError = null;
    expect(openai.live.has(await auth.token())).toBe(true);
  });

  it('goes on with a token that still works when renewing early fails', async () => {
    const clock = later(57 * 60 * 1000); const auth = make({ now: clock.now });
    await auth.signIn(); const old = await auth.token(); clock.pass(); openai.refreshError = { status: 500, error: 'x' };
    expect(await auth.token()).toBe(old);
  });
});

describe('signing out', () => {
  it('ends the sign-in at OpenAI and forgets the tokens here', async () => {
    const auth = make(); await auth.signIn(); const refresh = (await kept()).accounts[0].refreshToken as string;
    const r = await auth.signOut();
    expect(r).toMatchObject({ revoked: true, status: { state: 'signed-out' } });
    expect(openai.revoked).toEqual([refresh]);
    const k = await kept();
    expect(k.active).toBeNull();
    expect(k.accounts[0]).toMatchObject({ clientId: 'oaiapp_test1', accessToken: null, refreshToken: null, idToken: null });
    expect((await failing(auth.token())).kind).toBe('signed-out');
  });

  it('forgets the tokens and says so when OpenAI does not confirm', async () => {
    const auth = make(); await auth.signIn(); openai.revokeStatus = 503;
    expect(await auth.signOut()).toMatchObject({ revoked: false, status: { state: 'signed-out' } });
    expect(openai.revoked).toHaveLength(3);
  });
});
