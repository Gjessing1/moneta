// SpareBank 1 adapter: the login redirect, the OAuth callback, and read-only API calls
// with automatic token refresh. Secrets and tokens never leave the backend (A3).
import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import {
  SB1_API_BASE,
  SB1_AUTH_BASE,
  authorizationCodeForm,
  buildAuthorizeUrl,
  isSafeApiPath,
  parseTokenResponse,
  refreshTokenForm,
  tokenStatus,
  type Sb1Client,
  type Sb1Status,
  type TokenSet,
} from '@moneta/banking/sb1';
import type { TokenStore } from './sb1-token-store.js';

export interface Sb1Deps {
  client: Sb1Client | null;
  appUrl: string;
  store: TokenStore;
  fetch?: typeof fetch;
  now?: () => Date;
}

// The bank login has this long to come back before its state is forgotten.
const STATE_TTL_MS = 10 * 60 * 1000;
const UPSTREAM_TIMEOUT_MS = 15_000;
// Accounts and transactions are versioned by media type. A raw call can pick another
// version with ?accept=.
const DEFAULT_ACCEPT = 'application/vnd.sparebank1.v1+json; charset=utf-8';

class TokenRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export interface Upstream {
  status: number;
  contentType: string;
  body: string;
}

export type Sb1Result =
  { ok: true; upstream: Upstream } | { ok: false; status: number; error: string };

export type Sb1Get = (url: URL, accept?: string) => Promise<Sb1Result>;
// Sends a JSON body. A network error or timeout is thrown, not returned: for a write it
// means the outcome is unknown, and the caller has to say so rather than retry.
export type Sb1Post = (url: URL, body: unknown) => Promise<Sb1Result>;

export interface Sb1Api {
  get: Sb1Get;
  post: Sb1Post;
}

function withQuery(base: string, key: string, value: string): string {
  let separator = '?';
  if (base.includes('?')) {
    separator = '&';
  }
  return `${base}${separator}${key}=${encodeURIComponent(value)}`;
}

export function registerSb1Routes(app: FastifyInstance, deps: Sb1Deps): Sb1Api {
  const doFetch = deps.fetch ?? fetch;
  const now = deps.now ?? (() => new Date());
  const { store } = deps;
  const pendingStates = new Map<string, number>();
  // One refresh at a time: two parallel refreshes would spend the same refresh token twice.
  let refreshing: Promise<TokenSet | null> | null = null;

  function rememberState(): string {
    const time = now().getTime();
    for (const [state, expiresAt] of pendingStates) {
      if (expiresAt <= time) {
        pendingStates.delete(state);
      }
    }
    const state = randomUUID();
    pendingStates.set(state, time + STATE_TTL_MS);
    return state;
  }

  function takeState(state: string): boolean {
    const expiresAt = pendingStates.get(state);
    pendingStates.delete(state);
    return expiresAt !== undefined && expiresAt > now().getTime();
  }

  async function requestTokens(
    form: Record<string, string>,
    previous?: TokenSet,
  ): Promise<TokenSet> {
    const res = await doFetch(new URL('/oauth/token', SB1_AUTH_BASE), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: new URLSearchParams(form),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    const text = await res.text();
    if (!res.ok) {
      throw new TokenRequestError(`HTTP ${res.status}: ${text.slice(0, 300)}`, res.status);
    }
    return parseTokenResponse(JSON.parse(text), now(), previous);
  }

  async function refresh(client: Sb1Client, tokens: TokenSet): Promise<TokenSet | null> {
    try {
      const next = await requestTokens(refreshTokenForm(client, tokens.refreshToken), tokens);
      await store.save(next);
      return next;
    } catch (err) {
      // The bank rejected the refresh token: only a new login helps. Anything else
      // (network, 5xx) may pass, so keep the tokens and let the caller see the error.
      if (err instanceof TokenRequestError && err.status >= 400 && err.status < 500) {
        app.log.warn({ err: err.message }, 'sb1 refresh rejected; login required');
        await store.clear();
        return null;
      }
      throw err;
    }
  }

  async function validTokens(client: Sb1Client, forceRefresh: boolean): Promise<TokenSet | null> {
    const tokens = await store.load();
    if (!tokens) {
      return null;
    }
    const status = tokenStatus(tokens, now());
    if (status === 'fresh' && !forceRefresh) {
      return tokens;
    }
    if (status === 'expired') {
      await store.clear();
      return null;
    }
    refreshing ??= refresh(client, tokens).finally(function done() {
      refreshing = null;
    });
    return refreshing;
  }

  interface Call {
    url: URL;
    accept: string;
    // JSON text for a POST; absent for a GET.
    body?: string;
  }

  async function callApi(call: Call, accessToken: string): Promise<Upstream> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${accessToken}`,
      Accept: call.accept,
    };
    let method = 'GET';
    if (call.body !== undefined) {
      method = 'POST';
      headers['Content-Type'] = 'application/json';
    }
    const res = await doFetch(call.url, {
      method,
      headers,
      body: call.body,
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    return {
      status: res.status,
      contentType: res.headers.get('content-type') ?? 'text/plain',
      body: await res.text(),
    };
  }

  // Every call goes through here: it finds valid tokens, refreshes them when needed,
  // and retries once if the bank says the token went stale early. Retrying a POST is
  // safe only because of that: a 401 means the bank didn't act on it.
  async function send(call: Call): Promise<Sb1Result> {
    const client = deps.client;
    if (!client) {
      return { ok: false, status: 503, error: 'SpareBank 1 client is not configured' };
    }
    let tokens = await validTokens(client, false);
    if (!tokens) {
      return { ok: false, status: 401, error: 'not connected to SpareBank 1' };
    }
    let upstream = await callApi(call, tokens.accessToken);
    // A token can be revoked before its stated expiry; one refresh and retry covers that.
    if (upstream.status === 401) {
      tokens = await validTokens(client, true);
      if (!tokens) {
        return { ok: false, status: 401, error: 'not connected to SpareBank 1' };
      }
      upstream = await callApi(call, tokens.accessToken);
    }
    return { ok: true, upstream };
  }

  async function sb1Get(url: URL, accept = DEFAULT_ACCEPT): Promise<Sb1Result> {
    return send({ url, accept });
  }

  async function sb1Post(url: URL, body: unknown): Promise<Sb1Result> {
    return send({ url, accept: DEFAULT_ACCEPT, body: JSON.stringify(body) });
  }

  async function proxyGet(reply: FastifyReply, url: URL, accept: string) {
    const result = await sb1Get(url, accept);
    if (!result.ok) {
      return reply.code(result.status).send({ error: result.error });
    }
    const { upstream } = result;
    return reply.code(upstream.status).type(upstream.contentType).send(upstream.body);
  }

  function statusOf(tokens: TokenSet | null): Sb1Status {
    let connected = false;
    if (tokens) {
      connected = tokenStatus(tokens, now()) !== 'expired';
    }
    return {
      configured: deps.client !== null,
      connected,
      accessExpiresAt: tokens?.accessExpiresAt ?? null,
      refreshExpiresAt: tokens?.refreshExpiresAt ?? null,
      connectedAt: tokens?.connectedAt ?? null,
    };
  }

  app.get('/api/sb1/status', async function status(): Promise<Sb1Status> {
    return statusOf(await store.load());
  });

  // Every refresh issues a refresh token with a full new lifetime, so this extends the
  // login without BankID, as long as the current one hasn't run out.
  app.post('/api/sb1/refresh', async function extend(_request, reply) {
    const client = deps.client;
    if (!client) {
      return reply.code(503).send({ error: 'SpareBank 1 client is not configured' });
    }
    const tokens = await validTokens(client, true);
    if (!tokens) {
      return reply.code(401).send({ error: 'not connected to SpareBank 1' });
    }
    return statusOf(tokens);
  });

  app.get('/api/sb1/login', async function login(_request, reply) {
    if (!deps.client) {
      return reply.code(503).send({ error: 'SpareBank 1 client is not configured' });
    }
    return reply.redirect(buildAuthorizeUrl(deps.client, rememberState()));
  });

  app.get<{ Querystring: { code?: string; state?: string; error?: string } }>(
    '/api/sb1/callback',
    async function callback(request, reply) {
      const { code = '', state = '', error = '' } = request.query;
      if (!deps.client) {
        return reply.code(503).send({ error: 'SpareBank 1 client is not configured' });
      }
      if (error !== '') {
        return reply.redirect(withQuery(withQuery(deps.appUrl, 'sb1', 'error'), 'reason', error));
      }
      // The state ties this callback to a login started here, so another site can't
      // plant its own bank session in this app.
      if (code === '' || !takeState(state)) {
        return reply.redirect(
          withQuery(withQuery(deps.appUrl, 'sb1', 'error'), 'reason', 'invalid_state'),
        );
      }
      try {
        const tokens = await requestTokens(authorizationCodeForm(deps.client, code, state));
        await store.save(tokens);
      } catch (err) {
        request.log.error({ err: (err as Error).message }, 'sb1 code exchange failed');
        return reply.redirect(
          withQuery(withQuery(deps.appUrl, 'sb1', 'error'), 'reason', 'token_exchange_failed'),
        );
      }
      return reply.redirect(withQuery(deps.appUrl, 'sb1', 'connected'));
    },
  );

  app.post('/api/sb1/logout', async function logout() {
    await store.clear();
    return { ok: true };
  });

  // For exploring the API: any read-only path on the API host, e.g.
  // /api/sb1/raw?path=/personal/banking/transactions?accountKey=…
  app.get<{ Querystring: { path?: string; accept?: string } }>(
    '/api/sb1/raw',
    async function raw(request, reply) {
      const path = request.query.path ?? '';
      // Check before parsing: new URL throws on some malformed input.
      if (!isSafeApiPath(path)) {
        return reply.code(400).send({ error: 'path must be an absolute path on the API host' });
      }
      const url = new URL(path, SB1_API_BASE);
      if (url.origin !== SB1_API_BASE) {
        return reply.code(400).send({ error: 'path must be an absolute path on the API host' });
      }
      return proxyGet(reply, url, request.query.accept ?? DEFAULT_ACCEPT);
    },
  );

  return { get: sb1Get, post: sb1Post };
}
