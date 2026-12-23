// Accounts and transactions in Moneta's own shape. The parsing lives in @moneta/banking/banking
// (A1); this file only fetches through the SpareBank 1 adapter and maps errors.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  bankDate,
  buildOverview,
  historyFromDate,
  parseAccounts,
  parseSavingsDetails,
  parseTransactions,
  type Overview,
  type SavingsDetails,
  type Transaction,
  type TransactionsResponse,
} from '@moneta/banking/banking';
import { SB1_API_BASE } from '@moneta/banking/sb1';
import { findSubscriptions, type SubscriptionSummary } from '@moneta/banking/subscriptions';
import type { Sb1Get } from './sb1-routes.js';

// Keys are opaque bank handles; this only rules out junk before it reaches the bank.
const MAX_KEY_LENGTH = 256;
const CSV_MEDIA_TYPE = 'application/csv';

async function readJson(
  reply: FastifyReply,
  sb1Get: Sb1Get,
  url: URL,
): Promise<{ body: unknown } | null> {
  const result = await sb1Get(url);
  if (!result.ok) {
    await reply.code(result.status).send({ error: result.error });
    return null;
  }
  const { upstream } = result;
  if (upstream.status < 200 || upstream.status >= 300) {
    // The bank's own error text helps when exploring; it never holds tokens.
    await reply.code(502).send({
      error: `bank answered HTTP ${upstream.status}`,
      detail: upstream.body.slice(0, 500),
    });
    return null;
  }
  try {
    return { body: JSON.parse(upstream.body) as unknown };
  } catch {
    await reply.code(502).send({ error: 'bank answered with something other than JSON' });
    return null;
  }
}

// Credit cards and ASK accounts are left out unless asked for by name (A8).
export function accountsUrl(): URL {
  const url = new URL('/personal/banking/accounts', SB1_API_BASE);
  url.searchParams.set('includeCreditCardAccounts', 'true');
  url.searchParams.set('includeAskAccounts', 'true');
  return url;
}

// The classified list (the plain one plus the bank's categories and recurring flags, A8) for
// one or more accounts at once, two years back.
export function classifiedTransactionsUrl(accountKeys: string[], now: Date): URL {
  const url = new URL('/personal/banking/transactions/classified', SB1_API_BASE);
  for (const key of accountKeys) {
    url.searchParams.append('accountKey', key);
  }
  url.searchParams.set('fromDate', historyFromDate(now));
  return url;
}

export type OverviewResult =
  { ok: true; overview: Overview } | { ok: false; status: number; error: string; detail?: string };

// The account list in Moneta's shape, for the route and for the snapshot job alike.
export async function fetchOverview(sb1Get: Sb1Get): Promise<OverviewResult> {
  const result = await sb1Get(accountsUrl());
  if (!result.ok) {
    return { ok: false, status: result.status, error: result.error };
  }
  const { upstream } = result;
  if (upstream.status < 200 || upstream.status >= 300) {
    // The bank's own error text helps when exploring; it never holds tokens.
    return {
      ok: false,
      status: 502,
      error: `bank answered HTTP ${upstream.status}`,
      detail: upstream.body.slice(0, 500),
    };
  }
  try {
    return { ok: true, overview: buildOverview(parseAccounts(JSON.parse(upstream.body))) };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: 'unexpected accounts response from the bank',
      detail: (err as Error).message,
    };
  }
}

// Called with every account list the web app loads, so the day's snapshot stays current
// without an extra bank call.
export type OverviewListener = (overview: Overview) => Promise<void> | void;

export function registerBankingRoutes(
  app: FastifyInstance,
  sb1Get: Sb1Get,
  onOverview?: OverviewListener,
  now = () => new Date(),
): void {
  app.get('/api/accounts', async function accounts(request, reply): Promise<Overview | void> {
    const result = await fetchOverview(sb1Get);
    if (!result.ok) {
      if (result.status === 502) {
        request.log.error({ err: result.detail }, result.error);
      }
      return reply.code(result.status).send({ error: result.error, detail: result.detail });
    }
    // The history request that follows should see the same balances as the overview.
    await onOverview?.(result.overview);
    return result.overview;
  });

  app.get<{ Params: { key: string } }>(
    '/api/accounts/:key/details',
    async function details(request, reply): Promise<SavingsDetails | void> {
      const { key } = request.params;
      if (key === '' || key.length > MAX_KEY_LENGTH || key === '.' || key === '..') {
        return reply.code(400).send({ error: 'invalid account key' });
      }
      const url = new URL(
        `/personal/banking/accounts/${encodeURIComponent(key)}/details`,
        SB1_API_BASE,
      );
      const read = await readJson(reply, sb1Get, url);
      if (read) {
        return parseSavingsDetails(read.body);
      }
    },
  );

  app.get<{ Params: { key: string } }>(
    '/api/accounts/:key/transactions',
    async function transactions(request, reply): Promise<TransactionsResponse | void> {
      const { key } = request.params;
      if (key === '' || key.length > MAX_KEY_LENGTH) {
        return reply.code(400).send({ error: 'invalid account key' });
      }
      const read = await readJson(reply, sb1Get, classifiedTransactionsUrl([key], now()));
      if (!read) {
        return;
      }
      try {
        return { transactions: parseTransactions(read.body) };
      } catch (err) {
        request.log.error({ err: (err as Error).message }, 'unexpected transactions response');
        return reply.code(502).send({ error: 'unexpected transactions response from the bank' });
      }
    },
  );

  app.get<{ Params: { key: string } }>(
    '/api/accounts/:key/transactions/export',
    async function exportTransactions(request, reply) {
      const { key } = request.params;
      if (key === '' || key.length > MAX_KEY_LENGTH) {
        return reply.code(400).send({ error: 'invalid account key' });
      }

      const date = now();
      const toDate = bankDate(date.getTime());
      const url = new URL('/personal/banking/transactions/export', SB1_API_BASE);
      url.searchParams.set('accountKey', key);
      url.searchParams.set('fromDate', historyFromDate(date));
      url.searchParams.set('toDate', toDate);

      const result = await sb1Get(url, CSV_MEDIA_TYPE);
      if (!result.ok) {
        return reply.code(result.status).send({ error: result.error });
      }
      const { upstream } = result;
      if (upstream.status !== 200) {
        return reply.code(502).send({ error: `bank answered HTTP ${upstream.status}` });
      }
      if (upstream.contentType.split(';')[0]?.trim().toLowerCase() !== CSV_MEDIA_TYPE) {
        return reply.code(502).send({ error: 'bank answered with something other than CSV' });
      }
      return reply
        .header('Content-Disposition', `attachment; filename="moneta-transactions-${toDate}.csv"`)
        .type(`${CSV_MEDIA_TYPE}; charset=utf-8`)
        .send(upstream.body);
    },
  );

  // Every account's classified list in one bank call, for searching across accounts and for
  // recurring payments, which can be paid from any of them.
  async function readAllTransactions(
    request: FastifyRequest,
    reply: FastifyReply,
    date: Date,
  ): Promise<Transaction[] | null> {
    const accounts = await fetchOverview(sb1Get);
    if (!accounts.ok) {
      await reply.code(accounts.status).send({ error: accounts.error, detail: accounts.detail });
      return null;
    }
    const keys: string[] = [];
    for (const group of accounts.overview.groups) {
      for (const account of group.accounts) {
        keys.push(account.key);
      }
    }
    const read = await readJson(reply, sb1Get, classifiedTransactionsUrl(keys, date));
    if (!read) {
      return null;
    }
    try {
      return parseTransactions(read.body);
    } catch (err) {
      request.log.error({ err: (err as Error).message }, 'unexpected transactions response');
      await reply.code(502).send({ error: 'unexpected transactions response from the bank' });
      return null;
    }
  }

  app.get(
    '/api/transactions',
    async function allTransactions(request, reply): Promise<TransactionsResponse | void> {
      const transactions = await readAllTransactions(request, reply, now());
      if (transactions) {
        return { transactions };
      }
    },
  );

  app.get(
    '/api/subscriptions',
    async function subscriptions(request, reply): Promise<SubscriptionSummary | void> {
      const date = now();
      const transactions = await readAllTransactions(request, reply, date);
      if (transactions) {
        return findSubscriptions(transactions, bankDate(date.getTime()));
      }
    },
  );
}
