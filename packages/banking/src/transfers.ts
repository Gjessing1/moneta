// Transfers between the user's own accounts, through SpareBank 1's
// POST /personal/banking/transfer/debit. The client names accounts by their opaque keys,
// never by account number, so a request can't send money anywhere outside the user's
// own account list (A9).
import type { Account } from './banking.js';

export interface TransferRequest {
  fromKey: string;
  toKey: string;
  // As typed: "1 234,50" and "1234.5" both work.
  amount: string;
  message: string;
  // Set when the user has seen the "you just sent this" warning and wants it sent again.
  confirmDuplicate?: boolean;
}

export interface TransferResult {
  paymentId: string;
  // The bank may accept a transfer and still warn about it; shown as-is.
  warnings: string[];
}

// The error body of POST /api/transfers. The code lets the UI react (e.g. offer to send a
// duplicate anyway); error is a sentence a person can read.
export interface TransferFailure {
  code: string;
  error: string;
}

export interface TransferPlan {
  from: Account;
  to: Account;
  amount: number;
  message: string;
}

export type TransferCheck = { ok: true; plan: TransferPlan } | ({ ok: false } & TransferFailure);

// The bank's own limit isn't documented (it answers message.length.invalid); this only
// keeps junk out before it gets that far.
export const MAX_MESSAGE_LENGTH = 140;

// Typed amounts: spaces as thousands separators (\s also covers the no-break spaces nb-NO
// formatting produces), comma or point for decimals, at most two decimals.
export function parseAmount(input: string): number | null {
  const cleaned = input.replace(/\s/g, '').replace(',', '.');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(cleaned)) {
    return null;
  }
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value <= 0) {
    return null;
  }
  return value;
}

function findAccount(accounts: Account[], key: string): Account | null {
  for (const account of accounts) {
    if (account.key === key) {
      return account;
    }
  }
  return null;
}

function failure(code: string, error: string): TransferCheck {
  return { ok: false, code, error };
}

// accounts must be a fresh read from the bank: its transfer flags are what's checked.
export function checkTransfer(accounts: Account[], request: TransferRequest): TransferCheck {
  const amount = parseAmount(request.amount);
  if (amount === null) {
    return failure('invalid-amount', 'Enter an amount above zero, with at most two decimals.');
  }
  if (request.fromKey === request.toKey) {
    return failure('same-account', 'Pick two different accounts.');
  }
  const from = findAccount(accounts, request.fromKey);
  const to = findAccount(accounts, request.toKey);
  if (!from || !to) {
    return failure('unknown-account', "One of the accounts isn't in your account list any more.");
  }
  if (!from.canTransferFrom) {
    return failure('not-from', `The bank doesn't allow transfers out of ${from.name}.`);
  }
  if (!to.canTransferTo) {
    return failure('not-to', `The bank doesn't allow transfers into ${to.name}.`);
  }
  if (from.currency !== to.currency) {
    return failure('currency', 'Transfers between currencies need the online bank.');
  }
  const message = request.message.trim();
  if (message.length > MAX_MESSAGE_LENGTH) {
    return failure('message-too-long', `Keep the message under ${MAX_MESSAGE_LENGTH} characters.`);
  }
  return { ok: true, plan: { from, to, amount, message } };
}

// The bank's CreateTransferDTO. The amount is a string with a decimal point; the currency
// is left out, so it follows the debit account. No dueDate: the API has no way to list or
// cancel a scheduled transfer, so Saldo only sends money now.
export function transferBody(plan: TransferPlan): Record<string, string> {
  const body: Record<string, string> = {
    fromAccount: plan.from.accountNumber,
    toAccount: plan.to.accountNumber,
    amount: plan.amount.toFixed(2),
  };
  if (plan.message !== '') {
    body.message = plan.message;
  }
  return body;
}

// Two identical transfers in a row are more often a double tap or a retry after a
// timeout than intent, so the second one needs confirming.
export function transferFingerprint(plan: TransferPlan): string {
  return `${plan.from.key}|${plan.to.key}|${plan.amount.toFixed(2)}`;
}

export function parseTransferCreated(body: unknown): TransferResult {
  if (typeof body !== 'object' || body === null) {
    throw new Error('transfer response is not a JSON object');
  }
  const fields = body as Record<string, unknown>;
  const warnings: string[] = [];
  if (Array.isArray(fields.warnings)) {
    for (const warning of fields.warnings) {
      if (typeof warning === 'string') {
        warnings.push(warning);
      } else if (typeof warning === 'object' && warning !== null) {
        const text = (warning as Record<string, unknown>).message;
        if (typeof text === 'string') {
          warnings.push(text);
        }
      }
    }
  }
  let paymentId = '';
  if (typeof fields.paymentId === 'string') {
    paymentId = fields.paymentId;
  }
  return { paymentId, warnings };
}

// The bank's ErrorsDTO: { errors: [{ code, message, ... }] }. Only the first error is used.
export function firstBankError(body: unknown): { code: string; message: string } | null {
  if (typeof body !== 'object' || body === null) {
    return null;
  }
  const errors = (body as Record<string, unknown>).errors;
  if (!Array.isArray(errors) || errors.length === 0) {
    return null;
  }
  const first = errors[0] as Record<string, unknown>;
  let code = '';
  if (typeof first.code === 'string') {
    code = first.code;
  }
  let message = '';
  if (typeof first.message === 'string') {
    message = first.message;
  }
  return { code, message };
}

// The codes the bank documents for transfers, in words. Anything else shows the bank's
// own (English) message.
const BANK_ERRORS: Record<string, string> = {
  'insufficient.funds': "There isn't enough money on the account.",
  'accounts.not.different': 'Pick two different accounts.',
  'message.length.invalid': 'The message is too long for the bank.',
  'amount.invalid': "The bank didn't accept that amount.",
  'from.account.no.access': "You don't have access to the account the money comes from.",
  'to.account.no.access': "You don't have access to the account the money goes to.",
  'from.account.not.valid.for.transfer': "The bank doesn't allow transfers out of that account.",
  'to.account.not.valid.for.transfer': "The bank doesn't allow transfers into that account.",
  'account.no.admission': "You're not allowed to make payments from that account.",
  'not.authorized.for.operation': "You don't have the right role on that account.",
  'from.account.blocked': 'The account the money comes from is blocked.',
  'to.account.cannot.receive.transfers': "The account the money goes to can't receive transfers.",
  'debit.or.credit.account.is.closed': 'One of the accounts is closed.',
  'to.account.closed': 'The account the money goes to is closed.',
  'bsu.yearly.amount.limit.exceeded': "That's more than BSU allows in a year.",
  'bsu.total.amount.limit.exceeded': 'That would take the BSU account over its maximum.',
  'transaction.amount.limit.exceeded': "That's above your limit for a single transfer.",
  'periodic.amount.limit.exceeded': 'That would go over the payment limit set in the online bank.',
  'general.error.transfer.not.completed': 'The bank had a problem and the transfer was not made.',
};

export function explainBankError(code: string, message: string): string {
  const known = BANK_ERRORS[code];
  if (known) {
    return known;
  }
  if (message !== '') {
    return `The bank refused the transfer: ${message}`;
  }
  return 'The bank refused the transfer.';
}
