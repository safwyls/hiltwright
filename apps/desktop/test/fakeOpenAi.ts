// A stand-in for OpenAI on this computer: its sign-in, token, key, model and Responses endpoints, as far as Hiltwright
// uses them, and as strict as the documentation says the real ones are. Tests script its answers and read back what it
// was asked. A development run of the app can use one too, with its address in HILTWRIGHT_FAKE_OPENAI.

import { createHash, createSign, generateKeyPairSync, randomUUID, type JsonWebKey } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export type Reply =
  /** Stream these output items and finish. Text in a message is streamed in pieces. */
  | { items: Record<string, unknown>[] }
  /** Stream some words, then end this way instead of finishing. */
  | { text?: string; end: 'failed' | 'incomplete' | 'cut' | 'hang'; code?: string }
  | { status: number; body: unknown };

export const message = (text: string) => ({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] });
export const call = (name: string, args: unknown, id = `call_${randomUUID().slice(0, 8)}`) => ({ type: 'function_call', namespace: 'hiltwright', name, call_id: id, arguments: typeof args === 'string' ? args : JSON.stringify(args) });
export const reasoning = (sealed: string | null = 'sealed') => ({ type: 'reasoning', id: `rs_${randomUUID().slice(0, 8)}`, summary: [], ...(sealed ? { encrypted_content: sealed } : {}) });

/** What the documentation says this route does not take. */
const REFUSED_FIELDS = ['background', 'conversation', 'max_output_tokens', 'max_tool_calls', 'metadata', 'moderation', 'multi_agent', 'prompt', 'prompt_cache_retention', 'safety_identifier', 'temperature', 'top_logprobs', 'top_p', 'truncation', 'user', 'previous_response_id'];

export class FakeOpenAi {
  private server!: Server;
  private readonly keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
  private readonly codes = new Map<string, { clientId: string; challenge: string; redirect: string; nonce: string; scope: string }>();
  origin = '';
  /** Requests to sign in, by their query. */
  authorized: Record<string, string>[] = [];
  /** Bodies sent to /v1/responses. */
  asked: Record<string, any>[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  /** The session-id header each of those came with. */
  sessions: (string | undefined)[] = [];
  tokenCalls: Record<string, string>[] = [];
  revoked: string[] = [];
  live = new Set<string>();
  refreshTokens = new Set<string>();
  replies: Reply[] = [];
  models: unknown[] = [
    { slug: 'gpt-test-sol', display_name: 'GPT Test Sol', visibility: 'list' }, { slug: 'gpt-hidden', display_name: 'Hidden', visibility: 'hide' }, { slug: 'gpt-test-mini', display_name: 'GPT Test Mini', visibility: 'list' },
  ];
  // Ways for a test to make it answer differently.
  scope: string | null = null;
  subject = 'user-1';
  claims: Record<string, unknown> = {};
  deny = false;
  issueClient: string | null = 'oaiapp_test1';
  refreshError: { status: number; error: unknown } | null = null;
  revokeStatus = 200;
  expiresIn = 3600;
  signWithOtherKey = false;
  ownCacheKey = false;

  async start(port = 0): Promise<this> {
    this.server = createServer((req, res) => { this.handle(req, res).catch((err: unknown) => { res.statusCode = 500; res.end(String(err)); }); });
    await new Promise<void>((ok) => this.server.listen(port, '127.0.0.1', ok));
    this.origin = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }

  async stop(): Promise<void> { this.server.closeAllConnections(); await new Promise((ok) => this.server.close(ok)); }

  /** What the owner's browser would do: open the page, allow it, and follow the way back to Hiltwright. */
  browser = async (url: string): Promise<void> => {
    const r = await fetch(url, { redirect: 'manual' });
    const to = r.headers.get('location');
    if (r.status !== 302 || !to) throw new Error(`The sign-in page answered ${r.status}: ${await r.text()}`);
    await (await fetch(to)).text();
  };

  idToken(clientId: string, nonce: string): string {
    const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const head = `${b64({ alg: 'RS256', kid: 'k1', typ: 'JWT' })}.${b64({ iss: this.origin, aud: clientId, sub: this.subject, email: 'owner@example.com', name: 'Test Owner', nonce, iat: now, exp: now + 3600, ...this.claims })}`;
    const key = this.signWithOtherKey ? generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey : this.keys.privateKey;
    return `${head}.${createSign('RSA-SHA256').update(head).sign(key).toString('base64url')}`;
  }

  private tokens(scope: string, extra: Record<string, unknown> = {}) {
    const access = `at_${randomUUID()}`; const refresh = `rt_${randomUUID()}`;
    this.live.add(access); this.refreshTokens.add(refresh);
    return { access_token: access, refresh_token: refresh, token_type: 'Bearer', expires_in: this.expiresIn, scope, ...extra };
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', this.origin);
    const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer);
    const body = Buffer.concat(chunks).toString('utf8');
    const json = (status: number, v: unknown) => { res.writeHead(status, { 'Content-Type': 'application/json', 'x-request-id': 'req_test' }); res.end(JSON.stringify(v)); };
    if (url.pathname === '/api/accounts/authorize') {
      const q = Object.fromEntries(url.searchParams); this.authorized.push(q);
      const missing = ['client_id', 'ext_agent_host_id', 'redirect_uri', 'state', 'nonce', 'code_challenge', 'resource'].find((k) => !q[k]);
      if (missing || q.response_type !== 'code' || q.code_challenge_method !== 'S256' || !/^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/.test(q.redirect_uri)) { json(400, { error: 'invalid_request', missing }); return; }
      const back = new URL(q.redirect_uri); back.searchParams.set('state', q.state);
      if (this.deny) back.searchParams.set('error', 'access_denied');
      else {
        const isNew = q.client_id === 'dynamic_agent_client'; const clientId = isNew ? this.issueClient : q.client_id;
        const code = randomUUID(); const scope = this.scope ?? q.scope;
        this.codes.set(code, { clientId: clientId ?? '', challenge: q.code_challenge, redirect: q.redirect_uri, nonce: q.nonce, scope });
        back.searchParams.set('code', code); back.searchParams.set('scope', scope); back.searchParams.set('iss', this.origin);
        if (isNew && clientId) back.searchParams.set('client_id', clientId);
      }
      res.writeHead(302, { Location: back.toString() }); res.end(); return;
    }
    if (url.pathname === '/api/accounts/oauth/token') {
      const f = Object.fromEntries(new URLSearchParams(body)); this.tokenCalls.push(f);
      if (f.grant_type === 'authorization_code') {
        const c = this.codes.get(f.code); this.codes.delete(f.code);
        if (!c || c.clientId !== f.client_id || c.redirect !== f.redirect_uri || c.challenge !== createHash('sha256').update(f.code_verifier).digest('base64url')) { json(400, { error: 'invalid_grant' }); return; }
        json(200, this.tokens(c.scope, { id_token: this.idToken(c.clientId, c.nonce) })); return;
      }
      if (this.refreshError) { json(this.refreshError.status, { error: this.refreshError.error }); return; }
      if (!this.refreshTokens.delete(f.refresh_token)) { json(400, { error: 'refresh_token_reused' }); return; }
      json(200, this.tokens(this.scope ?? 'chatgpt.tokens.use.direct offline_access openid')); return;
    }
    if (url.pathname === '/api/accounts/oauth/revoke') { this.revoked.push(new URLSearchParams(body).get('token') ?? ''); res.statusCode = this.revokeStatus; res.end(); return; }
    if (url.pathname === '/.well-known/jwks.json') { json(200, { keys: [{ ...(this.keys.publicKey.export({ format: 'jwk' }) as JsonWebKey), kid: 'k1', alg: 'RS256', use: 'sig' }] }); return; }
    if (!this.live.has((req.headers.authorization ?? '').replace(/^Bearer /, ''))) { json(401, { detail: 'not signed in' }); return; }
    if (url.pathname === '/v1/models') { json(200, { models: this.models }); return; }
    if (url.pathname === '/v1/responses') { this.sessions.push(req.headers['session-id'] as string | undefined); await this.respond(JSON.parse(body) as Record<string, any>, res, json); return; } // eslint-disable-line @typescript-eslint/no-explicit-any
    json(404, { detail: 'no such page' });
  }

  private async respond(body: Record<string, any>, res: ServerResponse, json: (status: number, v: unknown) => void): Promise<void> { // eslint-disable-line @typescript-eslint/no-explicit-any
    this.asked.push(body);
    // As the real one does for a ChatGPT sign-in: the header names the cache, and the key in the body is passed over.
    const cacheKey = this.ownCacheKey ? randomUUID() : this.sessions.at(-1) ?? randomUUID();
    const wrong = REFUSED_FIELDS.find((k) => k in body) ?? (body.store !== false ? 'store' : body.stream !== true ? 'stream' : !Array.isArray(body.input) ? 'input' : (body.tools ?? []).some((t: { type: string }) => t.type !== 'namespace') ? 'tools' : null);
    if (wrong) { json(400, { error: { code: 'subscription_sharing_unsupported_capability', param: wrong } }); return; }
    // What the app itself tells comes from a developer, never as the system.
    if (body.input.some((i: any) => i.role === 'system' || (i.type === 'additional_tools' && i.role !== 'developer'))) { json(400, { error: { code: 'invalid_request_error', param: 'input' } }); return; } // eslint-disable-line @typescript-eslint/no-explicit-any
    // As the real one: every call has its result, and every result its call.
    const calls = body.input.filter((i: any) => i.type === 'function_call').map((i: any) => i.call_id); const results = body.input.filter((i: any) => i.type === 'function_call_output').map((i: any) => i.call_id); // eslint-disable-line @typescript-eslint/no-explicit-any
    if (calls.sort().join() !== results.sort().join()) { json(400, { error: { code: 'invalid_request_error', param: 'input' } }); return; }
    const r = this.replies.shift() ?? { items: [message('Done.')] };
    if ('status' in r) { json(r.status, r.body); return; }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const send = (e: Record<string, unknown>) => { res.write(`event: ${String(e.type)}\ndata: ${JSON.stringify(e)}\n\n`); };
    send({ type: 'response.created', response: { id: 'resp_1' } });
    const speak = async (t: string) => { for (const piece of t.match(/[\s\S]{1,12}/g) ?? []) { send({ type: 'response.output_text.delta', delta: piece }); await new Promise((ok) => setTimeout(ok, 1)); } };
    if ('end' in r) {
      if (r.text) await speak(r.text);
      if (r.end === 'hang') return;
      if (r.end === 'failed') send({ type: 'response.failed', response: { error: { code: r.code ?? 'server_error', message: 'x' } } });
      if (r.end === 'incomplete') send({ type: 'response.incomplete', response: { incomplete_details: { reason: 'x' } } });
      res.end(); return;
    }
    for (const item of r.items) {
      for (const c of (item.content as { text?: string }[] | undefined) ?? []) if (c.text) await speak(c.text);
      send({ type: 'response.output_item.done', item });
    }
    send({ type: 'response.completed', response: { id: 'resp_1', prompt_cache_key: cacheKey, output: r.items, usage: { input_tokens: 1000, input_tokens_details: { cached_tokens: 600 }, output_tokens: 50 } } });
    res.end('data: [DONE]\n\n');
  }
}
