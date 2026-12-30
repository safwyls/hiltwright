// Signing in with the owner's own ChatGPT account, so the assistant uses their ChatGPT plan and nobody runs a
// paid service. This is OpenAI's sign-in for open-source apps that run on the owner's computer
// (developers.openai.com/siwc/token-sharing-open-source, read 2026-12-28): the system browser opens OpenAI's own page,
// OpenAI sends the browser back to a listener on this computer, and main swaps the code for tokens. There is no client
// secret and no server of ours.
//
// The tokens stay in main. The page is told who is signed in and nothing more; no token, code or sign-in address is
// ever logged or put in an error message (ipcLog.ts writes those to the run log). On disk they are encrypted with the
// system's own key store, or not written at all where there is none.
//
// No Electron here: the browser, the encryption and the network are handed in, so tests run the whole flow.

import { createHash, createPublicKey, randomBytes, randomUUID, timingSafeEqual, verify, type JsonWebKey } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { AssistantFailureKind, AssistantStatus } from '../shared/assistant';

export interface Endpoints { issuer: string; authorize: string; token: string; revoke: string; jwks: string; api: string }

const endpointsAt = (auth: string, api: string): Endpoints => ({
  issuer: auth, authorize: `${auth}/api/accounts/authorize`, token: `${auth}/api/accounts/oauth/token`, revoke: `${auth}/api/accounts/oauth/revoke`, jwks: `${auth}/.well-known/jwks.json`, api,
});
/** As auth.openai.com/.well-known/openid-configuration gives them. Fixed here, so no answer can send a token elsewhere. */
export const OPENAI: Endpoints = endpointsAt('https://auth.openai.com', 'https://api.openai.com/v1');

/** A stand-in for OpenAI on this computer, for development runs (HILTWRIGHT_FAKE_OPENAI). Anything but a loopback address is ignored. */
export function endpointsFor(fake: string | undefined): Endpoints {
  if (!fake) return OPENAI;
  try {
    const u = new URL(fake);
    if (u.protocol === 'http:' && u.hostname === '127.0.0.1') return endpointsAt(u.origin, `${u.origin}/v1`);
  } catch { /* not an address */ }
  return OPENAI;
}

/** The client name OpenAI's documentation gives every app for its first sign-in; the answer carries Hiltwright's own ID. */
const NEW_CLIENT = 'dynamic_agent_client';
const APP_NAME = 'Hiltwright';
const RESOURCE = 'https://api.openai.com/v1';
const PLAN_SCOPE = 'chatgpt.tokens.use.direct';
const SCOPES = `openid profile email offline_access resource.invoke ${PLAN_SCOPE}`;
const CALLBACK = '/auth/callback';
/** How long the browser page may take. */
const SIGN_IN_MS = 10 * 60 * 1000;
const REQUEST_MS = 20 * 1000;
/** A token this close to its end is renewed first. */
const RENEW_MS = 5 * 60 * 1000;
/** Clocks may differ this much. */
const SKEW_S = 5 * 60;
/** Refresh answers that mean the sign-in is over, not that something went wrong on the way. */
const ENDED = new Set(['invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired', 'refresh_token_invalidated', 'refresh_token_reused']);

/** Something the owner is told in these words. Never holds a token, a code or an address. */
export class ChatGptError extends Error {
  constructor(readonly kind: AssistantFailureKind, message: string) { super(message); this.name = 'ChatGptError'; }
}
const offline = () => new ChatGptError('offline', 'OpenAI could not be reached. Check the internet connection and try again.');
const ended = () => new ChatGptError('signed-out', 'Your ChatGPT sign-in has ended. Sign in again to carry on.');
/** An OAuth refusal, by its code. Turned into plain words before it leaves this file. */
class Refused extends Error {
  constructor(readonly status: number, readonly code: string) { super(`refused (${status})`); }
}

/** Encrypts with the system's key store (Electron's safeStorage). */
export interface Sealer { available(): Promise<boolean>; seal(text: string): Promise<string>; open(sealed: string): Promise<string> }

export interface AuthOptions {
  file: string;
  sealer: Sealer;
  openBrowser(url: string): Promise<unknown>;
  endpoints?: Endpoints;
  userAgent?: string;
  fetch?: typeof fetch;
  now?: () => number;
  /** Tests only: the waits between tries at a revocation. */
  revokeWaits?: number[];
}

/** One sign-in to one ChatGPT account. The client ID is OpenAI's for this account and this copy of Hiltwright, and is reused. */
interface Account {
  clientId: string;
  subject: string;
  email: string | null;
  name: string | null;
  scopes: string[];
  idToken: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  /** Milliseconds since 1970. */
  expiresAt: number;
  refreshAfter: number;
}
interface Kept { accounts: Account[]; /** The account signed in. */ active: string | null; /** The one last signed in. */ last: string | null; welcomed: boolean; model: string | null }
interface AccountFile { version: 1; hostId: string; sealed: string | null }

const nothing = (): Kept => ({ accounts: [], active: null, last: null, welcomed: false, model: null });
const text = (v: unknown, max = 20000): string | null => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null);

function readKept(raw: unknown): Kept {
  const k = (raw ?? {}) as Partial<Kept>;
  const accounts = (Array.isArray(k.accounts) ? k.accounts : []).flatMap((x: Partial<Account>): Account[] => {
    const clientId = text(x?.clientId, 300); const subject = text(x?.subject, 300);
    if (!clientId || !subject) return [];
    return [{
      clientId, subject, email: text(x.email, 320), name: text(x.name, 200), scopes: Array.isArray(x.scopes) ? x.scopes.filter((s) => typeof s === 'string') : [],
      idToken: text(x.idToken), accessToken: text(x.accessToken), refreshToken: text(x.refreshToken), expiresAt: Number(x.expiresAt) || 0, refreshAfter: Number(x.refreshAfter) || 0,
    }];
  });
  const known = (id: unknown) => (accounts.some((a) => a.clientId === id) ? (id as string) : null);
  return { accounts, active: known(k.active), last: known(k.last), welcomed: k.welcomed === true, model: text(k.model, 200) };
}

// ---------------- the browser's way back ----------------

const page = (title: string, words: string) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>${title}</title><body style="font:16px/1.5 system-ui,sans-serif;max-width:32rem;margin:20vh auto;padding:0 1.5rem"><h1 style="font-size:1.4rem">${title}</h1><p>${words}</p></body></html>`;
const same = (a: string, b: string) => { const [x, y] = [Buffer.from(a), Buffer.from(b)]; return x.length === y.length && timingSafeEqual(x, y); };

interface Callback { redirectUri: string; answer: Promise<URLSearchParams>; close(reason?: Error): void }

/** Listen on this computer for the browser coming back from OpenAI. Only an answer to this very sign-in is taken. */
async function awaitCallback(state: string, issuer: string, wait: number): Promise<Callback> {
  let settle!: (p: URLSearchParams) => void; let fail!: (err: Error) => void;
  const answer = new Promise<URLSearchParams>((ok, no) => { settle = ok; fail = no; });
  answer.catch(() => undefined); // closed before anyone waits on it
  const server = createServer((req, res) => {
    const say = (status: number, title: string, words: string) => {
      res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'", Connection: 'close' });
      res.end(page(title, words));
    };
    const port = (server.address() as AddressInfo | null)?.port;
    let url: URL;
    try { url = new URL(req.url ?? '/', 'http://127.0.0.1'); } catch { say(400, 'Not a sign-in', 'This address only answers a sign-in started in Hiltwright.'); return; }
    // The Host check keeps a web page that points a name of its own at this computer from reaching the listener.
    if (req.method !== 'GET' || url.pathname !== CALLBACK || req.headers.host !== `127.0.0.1:${port}`) { say(404, 'Nothing here', 'This address only answers a sign-in started in Hiltwright.'); return; }
    const from = url.searchParams.get('iss');
    if (!same(url.searchParams.get('state') ?? '', state) || (from !== null && from !== issuer)) { say(400, 'Not this sign-in', 'This page does not belong to the sign-in Hiltwright is waiting for. Go back to Hiltwright and start again.'); return; }
    if (url.searchParams.get('error')) say(200, 'Not signed in', 'You can close this tab and go back to Hiltwright.');
    else say(200, 'Back to Hiltwright', 'You can close this tab. Hiltwright is finishing the sign-in.');
    settle(url.searchParams);
  });
  await new Promise<void>((ok, no) => { server.once('error', no); server.listen(0, '127.0.0.1', ok); });
  const timer = setTimeout(() => fail(new ChatGptError('stopped', 'The sign-in was not finished in ten minutes. Start again when you are ready.')), wait);
  timer.unref();
  return {
    redirectUri: `http://127.0.0.1:${(server.address() as AddressInfo).port}${CALLBACK}`, answer,
    // Connections are let finish, so the browser gets its page.
    close: (reason) => { clearTimeout(timer); if (reason) fail(reason); server.close(); },
  };
}

// ---------------- who signed in ----------------

export interface Identity { subject: string; email: string | null; name: string | null }

/** Check an ID token the way OpenAI's documentation asks: signed by OpenAI, for this app, for this sign-in, still good. */
export function checkIdToken(token: string, keys: unknown, want: { issuer: string; clientId: string; nonce: string; now: number }): Identity {
  const bad = (why: string) => new ChatGptError('failed', `The answer from OpenAI could not be checked (${why}), so you are not signed in. Try again.`);
  const parts = token.split('.');
  if (parts.length !== 3) throw bad('not a signed answer');
  const json = (s: string): Record<string, unknown> => { try { return JSON.parse(Buffer.from(s, 'base64url').toString('utf8')) as Record<string, unknown>; } catch { throw bad('unreadable'); } };
  const head = json(parts[0]); const claims = json(parts[1]);
  if (head.alg !== 'RS256') throw bad('unexpected signature type');
  const list = (keys as { keys?: unknown })?.keys;
  const jwk = (Array.isArray(list) ? list : []).find((k: { kid?: unknown; kty?: unknown }) => k?.kty === 'RSA' && k.kid === head.kid) as JsonWebKey | undefined;
  if (!jwk) throw bad('unknown signing key');
  if (!verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(parts[2], 'base64url'))) throw bad('wrong signature');
  if (claims.iss !== want.issuer) throw bad('wrong sender');
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(want.clientId) || (aud.length > 1 && claims.azp !== want.clientId)) throw bad('meant for another app');
  if (claims.nonce !== want.nonce) throw bad('from another sign-in');
  const now = want.now / 1000;
  if (typeof claims.exp !== 'number' || now > claims.exp + SKEW_S || (typeof claims.iat === 'number' && claims.iat > now + SKEW_S)) {
    throw new ChatGptError('failed', 'The answer from OpenAI looks out of date. Check that this computer\'s clock is right, then sign in again.');
  }
  const subject = text(claims.sub, 300);
  if (!subject) throw bad('no account in it');
  return { subject, email: text(claims.email, 320), name: text(claims.name, 200) };
}

// ---------------- the sign-in itself ----------------

interface Tokens { access: string; refresh: string | null; id: string | null; scopes: string[] | null; expiresAt: number; refreshAfter: number }

export class ChatGptAuth {
  private hostId: string | null = null;
  private kept: Kept = nothing();
  private loading: Promise<void> | null = null;
  private saving: Promise<void> = Promise.resolve();
  private canSeal = true;
  private waiting: Callback | null = null;
  private signingIn = false;
  private refreshing: Promise<void> | null = null;
  private readonly ep: Endpoints;
  private readonly fetch: typeof fetch;
  private readonly now: () => number;

  constructor(private readonly o: AuthOptions) {
    this.ep = o.endpoints ?? OPENAI;
    this.fetch = o.fetch ?? fetch;
    this.now = o.now ?? Date.now;
  }

  get api(): string { return this.ep.api; }

  async status(): Promise<AssistantStatus> {
    await this.load();
    const a = this.active();
    const shown = a ?? this.kept.accounts.find((x) => x.clientId === this.kept.last) ?? null;
    const state = this.signingIn ? 'signing-in' : !a ? 'signed-out' : a.scopes.includes(PLAN_SCOPE) ? 'ready' : 'no-plan';
    return { state, account: shown ? { email: shown.email, name: shown.name } : null, welcome: state === 'ready' && !this.kept.welcomed, kept: this.canSeal };
  }

  async welcomed(): Promise<AssistantStatus> { await this.load(); this.kept.welcomed = true; await this.save(); return this.status(); }
  async model(): Promise<string | null> { await this.load(); return this.kept.model; }
  async setModel(id: string): Promise<void> { await this.load(); this.kept.model = id; await this.save(); }

  /** Open OpenAI's page in the owner's browser and wait for them to finish there. `other`: not the account signed in last. */
  async signIn(other = false): Promise<AssistantStatus> {
    if (this.signingIn) throw new ChatGptError('failed', 'A sign-in is already open in your browser. Finish that one, or cancel it here first.');
    this.signingIn = true;
    let callback: Callback | null = null;
    try {
      await this.load();
      const back = other ? null : this.active() ?? this.kept.accounts.find((a) => a.clientId === this.kept.last) ?? null;
      const secret = () => randomBytes(32).toString('base64url');
      const [state, nonce, verifier] = [secret(), secret(), secret()];
      if (!this.hostId) { this.hostId = `urn:uuid:${randomUUID()}`; await this.save(); }
      callback = await awaitCallback(state, this.ep.issuer, SIGN_IN_MS);
      this.waiting = callback;
      const q = new URLSearchParams({
        client_id: back?.clientId ?? NEW_CLIENT, ext_agent_host_id: this.hostId, response_type: 'code', redirect_uri: callback.redirectUri, scope: SCOPES, resource: RESOURCE,
        state, nonce, code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        ...(back ? { ...(back.idToken ? { id_token_hint: back.idToken } : {}), ...(back.email ? { login_hint: back.email } : {}) } : { agent_name_hint: APP_NAME }),
        // Signed in without the plan: ask for permission again rather than pass straight through as before.
        ...(back && this.active() === back && !back.scopes.includes(PLAN_SCOPE) ? { prompt: 'consent' } : {}),
      });
      try { await this.o.openBrowser(`${this.ep.authorize}?${q}`); } catch { throw new ChatGptError('failed', 'Your web browser could not be opened, so the sign-in did not start.'); }
      const answer = await callback.answer;
      const refusal = answer.get('error');
      if (refusal) throw new ChatGptError('stopped', refusal === 'access_denied' ? 'You did not allow Hiltwright, so you are not signed in.' : 'OpenAI did not finish the sign-in. Try again.');
      const issued = answer.get('client_id');
      if (back && issued && issued !== back.clientId) throw new ChatGptError('failed', 'OpenAI answered for a different account. To change accounts, choose Use a different account.');
      const clientId = back?.clientId ?? issued; const code = answer.get('code');
      if (!code || !clientId || clientId === NEW_CLIENT || !/^[\w.-]{1,300}$/.test(clientId)) throw new ChatGptError('failed', 'OpenAI did not finish the sign-in. Try again.');
      const t = await this.tokens({ grant_type: 'authorization_code', client_id: clientId, code, code_verifier: verifier, redirect_uri: callback.redirectUri, resource: RESOURCE })
        .catch((err: unknown) => { throw err instanceof Refused ? new ChatGptError('failed', 'OpenAI did not accept the sign-in. Try again.') : err; });
      if (!t.id) throw new ChatGptError('failed', 'OpenAI did not say who signed in. Try again.');
      const who = checkIdToken(t.id, await this.keys(), { issuer: this.ep.issuer, clientId, nonce, now: this.now() });
      if (back && back.subject !== who.subject) throw new ChatGptError('failed', 'OpenAI answered for a different account. To change accounts, choose Use a different account.');
      const account: Account = {
        clientId, ...who, scopes: t.scopes ?? (answer.get('scope') ?? '').split(' ').filter(Boolean),
        idToken: t.id, accessToken: t.access, refreshToken: t.refresh, expiresAt: t.expiresAt, refreshAfter: t.refreshAfter,
      };
      this.kept.accounts = [...this.kept.accounts.filter((a) => a.clientId !== clientId), account];
      // A plan's models belong to the account, so another account starts from its own first one.
      if (this.kept.last !== clientId) this.kept.model = null;
      this.kept.active = this.kept.last = clientId;
      await this.save();
    } finally {
      callback?.close();
      this.waiting = null; this.signingIn = false;
    }
    return this.status();
  }

  cancelSignIn(): void { this.waiting?.close(new ChatGptError('stopped', 'Sign-in cancelled.')); }

  /** End the sign-in at OpenAI and forget its tokens here. The client ID is kept, for signing in to the same account again. */
  async signOut(): Promise<{ status: AssistantStatus; revoked: boolean }> {
    await this.load();
    await this.refreshing?.catch(() => undefined); // or its new tokens would outlive the sign-out
    const a = this.active();
    let revoked = !a?.refreshToken;
    if (a?.refreshToken) {
      const waits = this.o.revokeWaits ?? [500, 1500];
      for (let i = 0; !revoked; i++) {
        const status = await this.post(this.ep.revoke, { token: a.refreshToken, token_type_hint: 'refresh_token', client_id: a.clientId }).then((r) => r.status, () => 0);
        revoked = status === 200;
        if (revoked || (status !== 0 && status < 500) || i >= waits.length) break;
        await new Promise((r) => setTimeout(r, waits[i]));
      }
    }
    if (a) this.forget(a);
    await this.save();
    return { status: await this.status(), revoked };
  }

  /**
   * A token to send with a request. One about to run out is renewed first. `refused`: the token OpenAI just turned
   * down, which is renewed whatever its age.
   */
  async token(refused?: string): Promise<string> {
    await this.load();
    const a = this.active();
    if (!a?.accessToken) throw new ChatGptError('signed-out', 'You are not signed in to ChatGPT.');
    if (!a.scopes.includes(PLAN_SCOPE)) throw new ChatGptError('no-plan', 'Hiltwright is not allowed to use your ChatGPT plan yet.');
    const now = this.now();
    const over = now >= a.expiresAt;
    if (refused ? a.accessToken === refused : over || (now >= a.expiresAt - RENEW_MS && now >= a.refreshAfter)) {
      this.refreshing ??= this.refresh(a).finally(() => { this.refreshing = null; });
      // Renewing early and failing on the way is no loss: the token still works.
      try { await this.refreshing; } catch (err) { if (refused || over || (err as ChatGptError).kind === 'signed-out') throw err; }
    }
    if (!a.accessToken) throw ended();
    return a.accessToken;
  }

  // ---- inside ----

  private active(): Account | null { return this.kept.accounts.find((a) => a.clientId === this.kept.active) ?? null; }

  private forget(a: Account): void {
    a.accessToken = a.refreshToken = a.idToken = null; a.expiresAt = a.refreshAfter = 0;
    if (this.kept.active === a.clientId) this.kept.active = null;
  }

  private async refresh(a: Account): Promise<void> {
    if (!a.refreshToken) { this.forget(a); await this.save(); throw ended(); }
    let t: Tokens;
    try { t = await this.tokens({ grant_type: 'refresh_token', client_id: a.clientId, refresh_token: a.refreshToken, resource: RESOURCE }); } catch (err) {
      if (!(err instanceof Refused)) throw err;
      if (ENDED.has(err.code)) { this.forget(a); await this.save(); throw ended(); }
      throw new ChatGptError(err.status >= 500 ? 'busy' : 'failed', 'OpenAI could not renew your sign-in. Try again in a moment.');
    }
    // The old refresh token is spent, so the new ones are taken together and written before anything else happens.
    a.accessToken = t.access; a.refreshToken = t.refresh ?? a.refreshToken; a.expiresAt = t.expiresAt; a.refreshAfter = t.refreshAfter;
    if (t.scopes) a.scopes = t.scopes;
    await this.save();
  }

  private async post(url: string, form: Record<string, string>): Promise<Response> {
    try {
      return await this.fetch(url, {
        method: 'POST', body: new URLSearchParams(form).toString(), redirect: 'error', signal: AbortSignal.timeout(REQUEST_MS),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', ...(this.o.userAgent ? { 'User-Agent': this.o.userAgent } : {}) },
      });
    } catch { throw offline(); }
  }

  private async tokens(form: Record<string, string>): Promise<Tokens> {
    const res = await this.post(this.ep.token, form);
    const body = await res.json().catch(() => null) as Record<string, unknown> | null;
    if (!res.ok) {
      const e = body?.error;
      throw new Refused(res.status, typeof e === 'string' ? e : text((e as { code?: unknown } | null)?.code, 100) ?? '');
    }
    const access = text(body?.access_token);
    if (!access) throw new ChatGptError('failed', 'OpenAI\'s answer had no sign-in in it. Try again.');
    const now = this.now(); const early = body?.earliest_refresh_at;
    const at = typeof early === 'number' ? early * 1000 : typeof early === 'string' ? Date.parse(early) : NaN;
    return {
      access, refresh: text(body?.refresh_token), id: text(body?.id_token), scopes: typeof body?.scope === 'string' ? body.scope.split(' ').filter(Boolean) : null,
      expiresAt: now + (Number(body?.expires_in) > 0 ? Number(body?.expires_in) : 3600) * 1000, refreshAfter: Number.isFinite(at) ? at : 0,
    };
  }

  private async keys(): Promise<unknown> {
    try {
      const res = await this.fetch(this.ep.jwks, { redirect: 'error', signal: AbortSignal.timeout(REQUEST_MS) });
      if (res.ok) return await res.json();
    } catch { /* told below */ }
    throw offline();
  }

  private load(): Promise<void> {
    this.loading ??= (async () => {
      let f: Partial<AccountFile>;
      try { f = JSON.parse(await readFile(this.o.file, 'utf8')) as Partial<AccountFile>; } catch { return; }
      this.hostId = text(f?.hostId, 200);
      if (!text(f?.sealed, 1_000_000)) return;
      // Another Windows user's file, or a key store that has changed: signed out, and the next sign-in writes a new one.
      try { this.kept = readKept(JSON.parse(await this.o.sealer.open(f.sealed!))); } catch { console.warn('[assistant] the kept ChatGPT sign-in could not be opened; sign in again'); }
    })();
    return this.loading;
  }

  /** Written to a file of its own and moved into place, one at a time. Without encryption only the host ID is kept. */
  private save(): Promise<void> {
    const run = async () => {
      this.canSeal = await this.o.sealer.available().catch(() => false);
      const sealed = this.canSeal && this.kept.accounts.length ? await this.o.sealer.seal(JSON.stringify(this.kept)) : null;
      const tmp = `${this.o.file}.tmp`;
      await mkdir(dirname(this.o.file), { recursive: true });
      const h = await open(tmp, 'w', 0o600);
      try { await h.writeFile(JSON.stringify({ version: 1, hostId: this.hostId ?? '', sealed } satisfies AccountFile), 'utf8'); await h.sync(); } finally { await h.close(); }
      for (let i = 0; ; i++) {
        try { await rename(tmp, this.o.file); return; } catch (err) {
          // Windows: a virus scanner may hold the file for a moment (jsonStore.ts does the same).
          if (i >= 5) { await rm(tmp, { force: true }).catch(() => undefined); throw err; }
          await new Promise((r) => setTimeout(r, 100 * (i + 1)));
        }
      }
    };
    // A sign-in that cannot be written still works until Hiltwright closes.
    this.saving = this.saving.then(run).catch((err: unknown) => { this.canSeal = false; console.warn('[assistant] the ChatGPT sign-in could not be written:', (err as NodeJS.ErrnoException).code ?? 'error'); });
    return this.saving;
  }
}
