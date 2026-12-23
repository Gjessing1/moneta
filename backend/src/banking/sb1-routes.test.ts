import { describe, expect, it } from 'vitest';
import type { TokenSet } from '@moneta/banking/sb1';
import { buildApp } from '../app.js';
import { migrate, openDatabase } from '../db/database.js';
import { loadConfig } from '../config.js';
import type { TokenStore } from './sb1-token-store.js';

interface Seen {
  url: string;
  init: RequestInit | undefined;
}

function memoryStore(initial: TokenSet | null = null): TokenStore & { current: TokenSet | null } {
  return {
    current: initial,
    async load() {
      return this.current;
    },
    async save(tokens) {
      this.current = tokens;
    },
    async clear() {
      this.current = null;
    },
  };
}

// Answers each request with the next queued response and records what was sent.
function fakeBank(responses: Response[]) {
  const seen: Seen[] = [];
  async function fakeFetch(input: string | URL | Request, init?: RequestInit) {
    seen.push({ url: String(input), init });
    const next = responses.shift();
    if (!next) {
      throw new Error(`unexpected request to ${String(input)}`);
    }
    return next;
  }
  return { fetch: fakeFetch as typeof fetch, seen };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const now = new Date('2026-11-18T12:00:00Z');
const RAW_ACCOUNTS = `/api/sb1/raw?path=${encodeURIComponent('/personal/banking/accounts')}`;
const env = {
  LOG_LEVEL: 'silent',
  SB1_CLIENT_ID: 'id-1',
  SB1_CLIENT_SECRET: 'secret-1',
  MONETA_BANKING_URL: 'http://localhost:5173/banking',
};
const freshTokens: TokenSet = {
  accessToken: 'access-1',
  refreshToken: 'refresh-1',
  accessExpiresAt: '2026-11-18T12:10:00.000Z',
  refreshExpiresAt: '2026-12-18T12:00:00.000Z',
};

async function makeApp(store: TokenStore, bank: ReturnType<typeof fakeBank>, vars = env) {
  const config = { ...loadConfig(vars), webRoot: '/nonexistent' };
  return buildApp(config, testDatabase(), { store, fetch: bank.fetch, now: () => now });
}

describe('SpareBank 1 login', () => {
  it('sends the browser to the bank and stores tokens from the callback', async () => {
    const store = memoryStore();
    const bank = fakeBank([json({ access_token: 'a', refresh_token: 'r', expires_in: 600 })]);
    const app = await makeApp(store, bank);

    const login = await app.inject({ method: 'GET', url: '/api/sb1/login' });
    expect(login.statusCode).toBe(302);
    const authorize = new URL(login.headers.location as string);
    expect(authorize.host).toBe('api.sparebank1.no');
    const state = authorize.searchParams.get('state') ?? '';

    const callback = await app.inject({
      method: 'GET',
      url: `/api/sb1/callback?code=c-1&state=${state}`,
    });
    expect(callback.headers.location).toBe('http://localhost:5173/banking?sb1=connected');
    expect(bank.seen[0]?.url).toBe('https://api.sparebank1.no/oauth/token');
    const form = bank.seen[0]?.init?.body as URLSearchParams;
    expect(form.get('code')).toBe('c-1');
    expect(form.get('client_secret')).toBe('secret-1');
    expect(store.current?.accessToken).toBe('a');
    await app.close();
  });

  it('refuses a callback whose state it never issued', async () => {
    const store = memoryStore();
    const bank = fakeBank([]);
    const app = await makeApp(store, bank);
    const res = await app.inject({ method: 'GET', url: '/api/sb1/callback?code=c&state=forged' });
    expect(res.headers.location).toBe(
      'http://localhost:5173/banking?sb1=error&reason=invalid_state',
    );
    expect(bank.seen).toHaveLength(0);
    expect(store.current).toBeNull();
    await app.close();
  });

  it('answers 503 when the client is not configured', async () => {
    const app = await makeApp(memoryStore(), fakeBank([]), { ...env, SB1_CLIENT_ID: '' });
    const res = await app.inject({ method: 'GET', url: '/api/sb1/login' });
    expect(res.statusCode).toBe(503);
    await app.close();
  });
});

describe('extending the login', () => {
  it('refreshes even a fresh token and reports the new expiry', async () => {
    const store = memoryStore({ ...freshTokens, connectedAt: '2026-11-01T08:00:00.000Z' });
    const bank = fakeBank([
      json({
        access_token: 'access-2',
        refresh_token: 'refresh-2',
        expires_in: 600,
        refresh_token_expires_in: 60 * 86400,
      }),
    ]);
    const app = await makeApp(store, bank);
    const res = await app.inject({ method: 'POST', url: '/api/sb1/refresh' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      connected: true,
      refreshExpiresAt: '2027-01-17T12:00:00.000Z',
      connectedAt: '2026-11-01T08:00:00.000Z',
    });
    const form = bank.seen[0]?.init?.body as URLSearchParams;
    expect(form.get('refresh_token')).toBe('refresh-1');
    expect(store.current?.refreshToken).toBe('refresh-2');
    await app.close();
  });

  it('answers 401 when there is no login to extend', async () => {
    const bank = fakeBank([]);
    const app = await makeApp(memoryStore(), bank);
    const res = await app.inject({ method: 'POST', url: '/api/sb1/refresh' });
    expect(res.statusCode).toBe(401);
    expect(bank.seen).toHaveLength(0);
    await app.close();
  });
});

describe('SpareBank 1 API calls', () => {
  it('passes a raw response through with the bearer token', async () => {
    const bank = fakeBank([json({ accounts: [{ key: 'k1' }] })]);
    const app = await makeApp(memoryStore(freshTokens), bank);
    const res = await app.inject({ method: 'GET', url: RAW_ACCOUNTS });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ accounts: [{ key: 'k1' }] });
    expect(bank.seen[0]?.url).toBe('https://api.sparebank1.no/personal/banking/accounts');
    const headers = bank.seen[0]?.init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer access-1');
    await app.close();
  });

  it('refreshes an expired access token before calling', async () => {
    const store = memoryStore({ ...freshTokens, accessExpiresAt: '2026-11-18T11:00:00.000Z' });
    const bank = fakeBank([json({ access_token: 'access-2' }), json({ accounts: [] })]);
    const app = await makeApp(store, bank);
    const res = await app.inject({ method: 'GET', url: RAW_ACCOUNTS });
    expect(res.statusCode).toBe(200);
    const form = bank.seen[0]?.init?.body as URLSearchParams;
    expect(form.get('grant_type')).toBe('refresh_token');
    expect(form.get('refresh_token')).toBe('refresh-1');
    expect(store.current?.accessToken).toBe('access-2');
    expect(store.current?.refreshToken).toBe('refresh-1');
    await app.close();
  });

  it('forgets the tokens when the bank rejects the refresh', async () => {
    const store = memoryStore({ ...freshTokens, accessExpiresAt: '2026-11-18T11:00:00.000Z' });
    const bank = fakeBank([json({ error: 'invalid_grant' }, 400)]);
    const app = await makeApp(store, bank);
    const res = await app.inject({ method: 'GET', url: RAW_ACCOUNTS });
    expect(res.statusCode).toBe(401);
    expect(store.current).toBeNull();
    await app.close();
  });

  it('answers 401 when never connected', async () => {
    const app = await makeApp(memoryStore(), fakeBank([]));
    const res = await app.inject({ method: 'GET', url: RAW_ACCOUNTS });
    expect(res.statusCode).toBe(401);
    await app.close();
  });

  it('posts JSON with the bearer token for writes', async () => {
    const bank = fakeBank([
      json({
        accounts: [
          {
            key: 'u',
            accountNumber: '11111111111',
            balance: 5,
            accountProperties: { isTransferFromEnabled: true, isTransferToEnabled: true },
          },
          {
            key: 's',
            accountNumber: '22222222222',
            balance: 0,
            accountProperties: { isTransferFromEnabled: true, isTransferToEnabled: true },
          },
        ],
      }),
      json({ paymentId: 'p1', warnings: [] }),
    ]);
    const app = await makeApp(memoryStore(freshTokens), bank);
    const res = await app.inject({
      method: 'POST',
      url: '/api/transfers',
      headers: { 'content-type': 'application/json' },
      payload: { fromKey: 'u', toKey: 's', amount: '1' },
    });
    expect(res.json()).toEqual({ paymentId: 'p1', warnings: [] });
    const post = bank.seen[1];
    expect(post?.url).toBe('https://api.sparebank1.no/personal/banking/transfer/debit');
    expect(post?.init?.method).toBe('POST');
    const headers = post?.init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer access-1');
    expect(headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(post?.init?.body as string)).toEqual({
      fromAccount: '11111111111',
      toAccount: '22222222222',
      amount: '1.00',
    });
    await app.close();
  });

  it('keeps raw calls on the API host', async () => {
    const bank = fakeBank([]);
    const app = await makeApp(memoryStore(freshTokens), bank);
    const res = await app.inject({
      method: 'GET',
      url: `/api/sb1/raw?path=${encodeURIComponent('//evil.example/steal')}`,
    });
    expect(res.statusCode).toBe(400);
    expect(bank.seen).toHaveLength(0);
    await app.close();
  });
});

function testDatabase() {
  const db = openDatabase(':memory:');
  migrate(db);
  return db;
}
