// Moves money between the user's own accounts (A9). The checks live in @moneta/banking/transfers;
// this file guards the endpoint, talks to the bank and is careful about what a failure means.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { parseAccounts } from '@moneta/banking/banking';
import { SB1_API_BASE } from '@moneta/banking/sb1';
import {
  checkTransfer,
  explainBankError,
  firstBankError,
  parseTransferCreated,
  transferBody,
  transferFingerprint,
  type TransferFailure,
  type TransferRequest,
  type TransferResult,
} from '@moneta/banking/transfers';
import { accountsUrl } from './banking-routes.js';
import type { Sb1Api } from './sb1-routes.js';

// How long an identical transfer counts as a likely duplicate.
const DUPLICATE_WINDOW_MS = 10 * 60 * 1000;
const UNKNOWN_OUTCOME =
  "The bank didn't confirm the transfer, so it may or may not have gone through. Check the " +
  'balances before trying again.';

function fail(reply: FastifyReply, status: number, code: string, error: string) {
  const body: TransferFailure = { code, error };
  return reply.code(status).send(body);
}

// The SSO cookie in front of Moneta would ride along on a request another site makes, so
// a write must prove it came from Moneta's own page. A cross-site form or fetch can't
// send Content-Type: application/json without a CORS preflight, which this server never
// answers, and browsers label cross-site requests in Sec-Fetch-Site.
function isOwnPage(request: FastifyRequest): boolean {
  const contentType = request.headers['content-type'] ?? '';
  if (!contentType.startsWith('application/json')) {
    return false;
  }
  const site = request.headers['sec-fetch-site'];
  return site === undefined || site === 'same-origin';
}

function readRequest(body: unknown): TransferRequest | null {
  if (typeof body !== 'object' || body === null) {
    return null;
  }
  const fields = body as Record<string, unknown>;
  const { fromKey, toKey, amount } = fields;
  if (typeof fromKey !== 'string' || typeof toKey !== 'string' || typeof amount !== 'string') {
    return null;
  }
  let message = '';
  if (typeof fields.message === 'string') {
    message = fields.message;
  }
  return {
    fromKey,
    toKey,
    amount,
    message,
    confirmDuplicate: fields.confirmDuplicate === true,
  };
}

export function registerTransferRoutes(
  app: FastifyInstance,
  bank: Sb1Api,
  now: () => Date = () => new Date(),
): void {
  // One transfer at a time, so a double submit can't race past the duplicate check.
  let busy = false;
  let last: { fingerprint: string; at: number } | null = null;

  async function transfer(request: FastifyRequest, reply: FastifyReply) {
    const wanted = readRequest(request.body);
    if (!wanted) {
      return fail(reply, 400, 'bad-request', 'fromKey, toKey and amount are required.');
    }

    // Read the accounts fresh: the transfer flags and account numbers come from the bank,
    // never from the client.
    const read = await bank.get(accountsUrl());
    if (!read.ok) {
      return fail(reply, read.status, 'not-connected', read.error);
    }
    if (read.upstream.status !== 200) {
      return fail(reply, 502, 'accounts-unavailable', "Couldn't read your accounts from the bank.");
    }
    const check = checkTransfer(parseAccounts(JSON.parse(read.upstream.body)), wanted);
    if (!check.ok) {
      return fail(reply, 422, check.code, check.error);
    }

    const fingerprint = transferFingerprint(check.plan);
    const time = now().getTime();
    if (
      last &&
      last.fingerprint === fingerprint &&
      time - last.at < DUPLICATE_WINDOW_MS &&
      !wanted.confirmDuplicate
    ) {
      return fail(
        reply,
        409,
        'possible-duplicate',
        'You sent this same transfer a few minutes ago. Send it again?',
      );
    }

    let result;
    try {
      result = await bank.post(
        new URL('/personal/banking/transfer/debit', SB1_API_BASE),
        transferBody(check.plan),
      );
    } catch (err) {
      // A timeout or dropped connection after sending: the bank may have acted on it.
      request.log.error({ err: (err as Error).message }, 'transfer outcome unknown');
      last = { fingerprint, at: time };
      return fail(reply, 504, 'unknown-outcome', UNKNOWN_OUTCOME);
    }
    if (!result.ok) {
      return fail(reply, result.status, 'not-connected', result.error);
    }

    const { status, body } = result.upstream;
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(body);
    } catch {
      // Gateway refusals come back with an empty body.
    }
    if (status >= 200 && status < 300) {
      last = { fingerprint, at: time };
      const created: TransferResult = parseTransferCreated(parsed);
      request.log.info({ paymentId: created.paymentId }, 'transfer created');
      return created;
    }

    const bankError = firstBankError(parsed);
    if (status >= 500) {
      if (bankError?.code === 'general.error.transfer.not.completed') {
        return fail(reply, 502, bankError.code, explainBankError(bankError.code, ''));
      }
      request.log.error({ status, code: bankError?.code }, 'transfer outcome unknown');
      last = { fingerprint, at: time };
      return fail(reply, 502, 'unknown-outcome', UNKNOWN_OUTCOME);
    }
    if (!bankError) {
      // An empty 403 is the API gateway, not the transfer service: the client lacks access.
      return fail(
        reply,
        502,
        'not-allowed',
        `The bank refused the request (HTTP ${status}) before looking at it.`,
      );
    }
    return fail(reply, 422, bankError.code, explainBankError(bankError.code, bankError.message));
  }

  app.post('/api/transfers', async function createTransfer(request, reply) {
    if (!isOwnPage(request)) {
      return fail(reply, 403, 'forbidden', 'Transfers can only be made from Moneta itself.');
    }
    if (busy) {
      return fail(reply, 409, 'busy', 'Another transfer is still being sent.');
    }
    busy = true;
    try {
      return await transfer(request, reply);
    } finally {
      busy = false;
    }
  });
}
