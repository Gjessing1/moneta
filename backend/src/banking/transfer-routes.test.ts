import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import type { Sb1Api, Sb1Result } from './sb1-routes.js';
import { registerTransferRoutes } from './transfer-routes.js';

const ACCOUNTS = {
  accounts: [
    {
      key: 'u',
      accountNumber: '11111111111',
      name: 'Brukskonto',
      balance: 500,
      currencyCode: 'NOK',
      type: 'USER',
      accountProperties: { isTransferFromEnabled: true, isTransferToEnabled: true },
    },
    {
      key: 's',
      accountNumber: '22222222222',
      name: 'Buffer',
      balance: 0,
      currencyCode: 'NOK',
      type: 'SAVING',
      accountProperties: { isTransferFromEnabled: true, isTransferToEnabled: true },
    },
    {
      key: 'ask',
      accountNumber: '33333333333',
      name: 'AKSJESPAREKONTO',
      balance: 10,
      currencyCode: 'NOK',
      type: 'STOCKSAVING',
      accountProperties: { isAksjesparekonto: true },
    },
  ],
};

function upstream(status: number, body: unknown): Sb1Result {
  let text = '';
  if (body !== undefined) {
    text = JSON.stringify(body);
  }
  return { ok: true, upstream: { status, contentType: 'application/json', body: text } };
}

// The bank answers every accounts read with ACCOUNTS and every transfer with the next
// queued answer (or throws it, to stand in for a timeout).
function fakeBank(transferAnswers: (Sb1Result | Error)[]) {
  const posts: { url: string; body: unknown }[] = [];
  const api: Sb1Api = {
    async get() {
      return upstream(200, ACCOUNTS);
    },
    async post(url, body) {
      posts.push({ url: url.toString(), body });
      const next = transferAnswers.shift();
      if (!next) {
        throw new Error('unexpected transfer');
      }
      if (next instanceof Error) {
        throw next;
      }
      return next;
    },
  };
  return { api, posts };
}

async function appWith(api: Sb1Api) {
  const app = Fastify({ logger: false });
  registerTransferRoutes(app, api, () => new Date('2026-11-18T12:00:00Z'));
  await app.ready();
  return app;
}

function send(app: Awaited<ReturnType<typeof appWith>>, payload: object, headers = {}) {
  return app.inject({
    method: 'POST',
    url: '/api/transfers',
    headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', ...headers },
    payload: JSON.stringify(payload),
  });
}

const transfer = { fromKey: 'u', toKey: 's', amount: '100,50', message: 'Buffer' };

describe('POST /api/transfers', () => {
  it('sends account numbers from the bank’s own list and returns the payment id', async () => {
    const bank = fakeBank([upstream(200, { paymentId: 'p1', warnings: [] })]);
    const app = await appWith(bank.api);
    const res = await send(app, transfer);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ paymentId: 'p1', warnings: [] });
    expect(bank.posts).toEqual([
      {
        url: 'https://api.sparebank1.no/personal/banking/transfer/debit',
        body: {
          fromAccount: '11111111111',
          toAccount: '22222222222',
          amount: '100.50',
          message: 'Buffer',
        },
      },
    ]);
    await app.close();
  });

  it('refuses requests from other sites and non-JSON bodies', async () => {
    const bank = fakeBank([]);
    const app = await appWith(bank.api);
    expect((await send(app, transfer, { 'sec-fetch-site': 'cross-site' })).statusCode).toBe(403);
    const form = await app.inject({
      method: 'POST',
      url: '/api/transfers',
      headers: { 'content-type': 'text/plain' },
      payload: JSON.stringify(transfer),
    });
    expect(form.statusCode).toBe(403);
    expect(bank.posts).toHaveLength(0);
    await app.close();
  });

  it('never sends to an account outside the list, or into an ASK', async () => {
    const bank = fakeBank([]);
    const app = await appWith(bank.api);
    const outside = await send(app, { ...transfer, toKey: 'not-mine' });
    expect(outside.statusCode).toBe(422);
    expect(outside.json().code).toBe('unknown-account');
    const intoAsk = await send(app, { ...transfer, toKey: 'ask' });
    expect(intoAsk.json().code).toBe('not-to');
    expect(bank.posts).toHaveLength(0);
    await app.close();
  });

  it('asks before sending the same transfer twice', async () => {
    const bank = fakeBank([
      upstream(200, { paymentId: 'p1', warnings: [] }),
      upstream(200, { paymentId: 'p2', warnings: [] }),
    ]);
    const app = await appWith(bank.api);
    expect((await send(app, transfer)).statusCode).toBe(200);
    const again = await send(app, transfer);
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe('possible-duplicate');
    const confirmed = await send(app, { ...transfer, confirmDuplicate: true });
    expect(confirmed.json().paymentId).toBe('p2');
    await app.close();
  });

  it('explains the bank’s refusal', async () => {
    const bank = fakeBank([
      upstream(403, {
        errors: [{ code: 'insufficient.funds', message: 'Insufficient funds', httpCode: 403 }],
      }),
    ]);
    const app = await appWith(bank.api);
    const res = await send(app, transfer);
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({
      code: 'insufficient.funds',
      error: "There isn't enough money on the account.",
    });
    await app.close();
  });

  it('says the outcome is unknown after a timeout, and treats a retry as a duplicate', async () => {
    const bank = fakeBank([new Error('The operation was aborted due to timeout')]);
    const app = await appWith(bank.api);
    const res = await send(app, transfer);
    expect(res.statusCode).toBe(504);
    expect(res.json().code).toBe('unknown-outcome');
    expect((await send(app, transfer)).json().code).toBe('possible-duplicate');
    await app.close();
  });

  it('separates "not completed" from an unknown 5xx', async () => {
    const bank = fakeBank([
      upstream(500, { errors: [{ code: 'general.error.transfer.not.completed' }] }),
      upstream(500, { errors: [{ code: 'general.error' }] }),
    ]);
    const app = await appWith(bank.api);
    expect((await send(app, transfer)).json().code).toBe('general.error.transfer.not.completed');
    expect((await send(app, transfer)).json().code).toBe('unknown-outcome');
    await app.close();
  });

  it('reports a gateway refusal with no body as not allowed', async () => {
    const bank = fakeBank([upstream(403, undefined)]);
    const app = await appWith(bank.api);
    const res = await send(app, transfer);
    expect(res.statusCode).toBe(502);
    expect(res.json().code).toBe('not-allowed');
    await app.close();
  });
});
