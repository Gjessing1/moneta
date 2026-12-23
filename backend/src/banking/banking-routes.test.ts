import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { registerBankingRoutes } from './banking-routes.js';
import type { Sb1Get, Sb1Result } from './sb1-routes.js';

function bankReturning(result: Sb1Result) {
  const urls: string[] = [];
  const sb1Get: Sb1Get = async function fakeGet(url) {
    urls.push(url.toString());
    return result;
  };
  return { sb1Get, urls };
}

function ok(body: unknown, status = 200): Sb1Result {
  return {
    ok: true,
    upstream: { status, contentType: 'application/json', body: JSON.stringify(body) },
  };
}

async function appWith(sb1Get: Sb1Get, now?: () => Date) {
  const app = Fastify({ logger: false });
  registerBankingRoutes(app, sb1Get, undefined, now);
  await app.ready();
  return app;
}

describe('GET /api/accounts/:key/details', () => {
  it('returns the savings fields and keeps a reported zero distinct from missing interest', async () => {
    const bank = bankReturning(
      ok({
        interestRate: 0,
        interestRatePriceList: { interestIntervals: [{ interestRate: 0 }, { interestRate: 3 }] },
        totalCreditInterestLastYear: 100,
      }),
    );
    const app = await appWith(bank.sb1Get);
    const res = await app.inject({ method: 'GET', url: '/api/accounts/s%2F1/details' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ interestRate: 0, hasTieredRate: true, accruedInterest: null });
    expect(bank.urls).toEqual([
      'https://api.sparebank1.no/personal/banking/accounts/s%2F1/details',
    ]);
    await app.close();
  });
});

describe('GET /api/accounts', () => {
  it('returns the grouped overview', async () => {
    const bank = bankReturning(
      ok({
        accounts: [
          { key: 'u', name: 'Brukskonto', balance: 10, type: 'USER', accountProperties: {} },
          { key: 's', name: 'Spar', balance: 5, type: 'SAVING', accountProperties: {} },
        ],
      }),
    );
    const app = await appWith(bank.sb1Get);
    const res = await app.inject({ method: 'GET', url: '/api/accounts' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      total: 15,
      groups: [
        { kind: 'spending', total: 10 },
        { kind: 'savings', total: 5 },
      ],
    });
    expect(bank.urls).toEqual([
      'https://api.sparebank1.no/personal/banking/accounts?includeCreditCardAccounts=true&includeAskAccounts=true',
    ]);
    await app.close();
  });

  it('passes on "not connected" so the UI can offer the login', async () => {
    const app = await appWith(
      bankReturning({ ok: false, status: 401, error: 'not connected' }).sb1Get,
    );
    const res = await app.inject({ method: 'GET', url: '/api/accounts' });
    expect(res.statusCode).toBe(401);
    await app.close();
  });

  it('reports a bank error as 502 with the detail', async () => {
    const app = await appWith(bankReturning(ok({ message: 'nope' }, 406)).sb1Get);
    const res = await app.inject({ method: 'GET', url: '/api/accounts' });
    expect(res.statusCode).toBe(502);
    expect(res.json().error).toBe('bank answered HTTP 406');
    await app.close();
  });
});

describe('GET /api/accounts/:key/transactions', () => {
  it('asks for two years of that account and returns the transactions', async () => {
    const bank = bankReturning(
      ok({
        transactions: [
          {
            transaction: {
              id: 't',
              date: Date.parse('2026-11-17T23:00:00Z'),
              amount: -5,
              bookingStatus: 'BOOKED',
            },
            subscription: false,
            recurring: false,
            categories: [{ main: 'dagligvarer', sub: 'dagligvarer', confidence: 99 }],
          },
        ],
      }),
    );
    const app = await appWith(bank.sb1Get);
    const res = await app.inject({ method: 'GET', url: '/api/accounts/a%2Fb%3D/transactions' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      transactions: [{ id: 't', date: '2026-11-18', category: 'Groceries' }],
    });
    expect(bank.urls).toHaveLength(1);
    expect(bank.urls[0]).toMatch(
      /^https:\/\/api\.sparebank1\.no\/personal\/banking\/transactions\/classified\?accountKey=a%2Fb%3D&fromDate=\d{4}-\d{2}-\d{2}$/,
    );
    await app.close();
  });
});

describe('GET /api/accounts/:key/transactions/export', () => {
  const path = '/api/accounts/a%2Fb%3D/transactions/export';

  it('downloads the bank CSV for two years using the Norwegian date', async () => {
    const csv = 'Dato;Beskrivelse\r\n2026-11-18;Brød\r\n';
    const sb1Get: Sb1Get = async function fakeGet(url, accept) {
      expect(url.pathname).toBe('/personal/banking/transactions/export');
      expect(Object.fromEntries(url.searchParams)).toEqual({
        accountKey: 'a/b=',
        fromDate: '2024-11-18',
        toDate: '2026-11-18',
      });
      expect(accept).toBe('application/csv');
      return {
        ok: true,
        upstream: { status: 200, contentType: 'application/csv;charset=UTF-8', body: csv },
      };
    };
    const app = await appWith(sb1Get, () => new Date('2026-11-17T23:00:00Z'));
    const res = await app.inject(path);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('application/csv; charset=utf-8');
    expect(res.headers['content-disposition']).toBe(
      'attachment; filename="moneta-transactions-2026-11-18.csv"',
    );
    expect(res.body).toBe(csv);
    await app.close();
  });

  it('does not turn a non-CSV bank response into a download', async () => {
    const app = await appWith(bankReturning(ok({ message: 'unexpected JSON' })).sb1Get);
    const res = await app.inject(path);
    expect(res.statusCode).toBe(502);
    expect(res.headers['content-disposition']).toBeUndefined();
    expect(res.json().error).toBe('bank answered with something other than CSV');
    await app.close();
  });
});

describe('GET /api/subscriptions', () => {
  it('asks once for every account and summarises the flagged payments', async () => {
    const urls: string[] = [];
    const now = Date.now();
    const sb1Get: Sb1Get = async function fakeGet(url) {
      urls.push(url.toString());
      if (url.pathname === '/personal/banking/accounts') {
        return ok({
          accounts: [
            { key: 'u', name: 'Brukskonto', balance: 10, type: 'USER', accountProperties: {} },
            { key: 'c', name: '**** 1234', balance: -5, type: 'CREDITCARD', accountProperties: {} },
          ],
        });
      }
      const days = [60, 30, 1];
      return ok({
        transactions: days.map(function payment(daysAgo) {
          return {
            transaction: {
              id: `p${daysAgo}`,
              accountKey: 'c',
              date: now - daysAgo * 86_400_000,
              description: 'Netflix.com, Los Gatos',
              amount: -129,
              bookingStatus: 'BOOKED',
            },
            subscription: true,
            recurring: true,
            categories: [
              { main: 'medier_og_underholdning', sub: 'strommetjenester', confidence: 99 },
            ],
          };
        }),
      });
    };
    const app = await appWith(sb1Get);
    const res = await app.inject({ method: 'GET', url: '/api/subscriptions' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      active: [
        { name: 'Netflix.com, Los Gatos', cadence: 'monthly', lastAmount: 129, accountKey: 'c' },
      ],
      monthlyTotal: 129,
    });
    expect(urls).toHaveLength(2);
    expect(urls[1]).toMatch(
      /\/personal\/banking\/transactions\/classified\?accountKey=u&accountKey=c&fromDate=\d{4}-\d{2}-\d{2}$/,
    );
    await app.close();
  });
});

describe('GET /api/transactions', () => {
  it('reads every account in one bank call and returns one list, newest first', async () => {
    const urls: string[] = [];
    const now = Date.now();
    const sb1Get: Sb1Get = async function fakeGet(url) {
      urls.push(url.toString());
      if (url.pathname === '/personal/banking/accounts') {
        return ok({
          accounts: [
            { key: 'u', name: 'Brukskonto', balance: 10, type: 'USER', accountProperties: {} },
            { key: 'c', name: '**** 1234', balance: -5, type: 'CREDITCARD', accountProperties: {} },
          ],
        });
      }
      return ok({
        transactions: [
          { transaction: { id: 'old', accountKey: 'u', date: now - 5 * 86_400_000, amount: 100 } },
          { transaction: { id: 'new', accountKey: 'c', date: now, amount: -50 } },
        ],
      });
    };
    const app = await appWith(sb1Get);
    const res = await app.inject({ method: 'GET', url: '/api/transactions' });
    expect(res.statusCode).toBe(200);
    expect(
      res.json().transactions.map((t: { id: string; accountKey: string }) => [t.id, t.accountKey]),
    ).toEqual([
      ['new', 'c'],
      ['old', 'u'],
    ]);
    expect(urls).toHaveLength(2);
    expect(urls[1]).toMatch(/classified\?accountKey=u&accountKey=c&fromDate=/);
    await app.close();
  });

  it('passes on a failed account list without asking for transactions', async () => {
    const bank = bankReturning(ok({ error: 'nope' }, 500));
    const app = await appWith(bank.sb1Get);
    const res = await app.inject({ method: 'GET', url: '/api/transactions' });
    expect(res.statusCode).toBe(502);
    expect(bank.urls).toHaveLength(1);
    await app.close();
  });
});
