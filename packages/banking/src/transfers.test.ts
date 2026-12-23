import { describe, expect, it } from 'vitest';
import type { Account } from './banking.js';
import {
  checkTransfer,
  explainBankError,
  firstBankError,
  parseAmount,
  parseTransferCreated,
  transferBody,
  transferFingerprint,
  type TransferRequest,
} from './transfers.js';

function account(overrides: Partial<Account>): Account {
  return {
    key: 'k',
    name: 'A',
    accountNumber: '12345678901',
    kind: 'spending',
    currency: 'NOK',
    balance: 1000,
    availableBalance: 1000,
    isDefaultPayment: false,
    creditLimit: null,
    canTransferFrom: true,
    canTransferTo: true,
    ...overrides,
  };
}

const spending = account({ key: 'u', name: 'Brukskonto', accountNumber: '11111111111' });
const savings = account({ key: 's', name: 'Buffer', accountNumber: '22222222222' });
const ask = account({
  key: 'ask',
  name: 'Aksjesparekonto 4567',
  kind: 'investment',
  canTransferFrom: false,
  canTransferTo: false,
});
const accounts = [spending, savings, ask];

function request(overrides: Partial<TransferRequest> = {}): TransferRequest {
  return { fromKey: 'u', toKey: 's', amount: '250', message: '', ...overrides };
}

describe('parseAmount', () => {
  it('reads amounts the way people type them', () => {
    expect(parseAmount('250')).toBe(250);
    expect(parseAmount('1 234,50')).toBe(1234.5);
    expect(parseAmount('1 234.5')).toBe(1234.5);
    expect(parseAmount(' 0,01 ')).toBe(0.01);
  });

  it('rejects zero, negatives, three decimals and junk', () => {
    for (const input of ['', '0', '0,00', '-5', '1,234', '1.2.3', '12abc', '1e3']) {
      expect(parseAmount(input)).toBeNull();
    }
  });
});

describe('checkTransfer', () => {
  it('plans a transfer between two of the user’s own accounts', () => {
    const check = checkTransfer(accounts, request({ amount: '1 000,5', message: '  Ferie ' }));
    expect(check).toEqual({
      ok: true,
      plan: { from: spending, to: savings, amount: 1000.5, message: 'Ferie' },
    });
  });

  it('refuses keys that aren’t in the fresh account list', () => {
    expect(checkTransfer(accounts, request({ toKey: 'someone-else' }))).toMatchObject({
      ok: false,
      code: 'unknown-account',
    });
  });

  it('follows the bank’s transfer flags', () => {
    expect(checkTransfer(accounts, request({ fromKey: 'ask' }))).toMatchObject({
      code: 'not-from',
    });
    expect(checkTransfer(accounts, request({ toKey: 'ask' }))).toMatchObject({ code: 'not-to' });
  });

  it('refuses the same account, bad amounts, other currencies and long messages', () => {
    expect(checkTransfer(accounts, request({ toKey: 'u' }))).toMatchObject({
      code: 'same-account',
    });
    expect(checkTransfer(accounts, request({ amount: '0' }))).toMatchObject({
      code: 'invalid-amount',
    });
    const euro = account({ key: 'eur', currency: 'EUR' });
    expect(checkTransfer([spending, euro], request({ toKey: 'eur' }))).toMatchObject({
      code: 'currency',
    });
    expect(checkTransfer(accounts, request({ message: 'x'.repeat(141) }))).toMatchObject({
      code: 'message-too-long',
    });
  });
});

describe('transferBody', () => {
  it('sends account numbers and a two-decimal amount, and no empty message', () => {
    const plan = { from: spending, to: savings, amount: 12.5, message: '' };
    expect(transferBody(plan)).toEqual({
      fromAccount: '11111111111',
      toAccount: '22222222222',
      amount: '12.50',
    });
    expect(transferBody({ ...plan, message: 'Ferie' }).message).toBe('Ferie');
  });

  it('fingerprints by accounts and amount, ignoring the message', () => {
    const plan = { from: spending, to: savings, amount: 12.5, message: 'a' };
    expect(transferFingerprint(plan)).toBe(transferFingerprint({ ...plan, message: 'b' }));
    expect(transferFingerprint(plan)).not.toBe(transferFingerprint({ ...plan, amount: 12.51 }));
  });
});

describe('bank responses', () => {
  it('reads the payment id and warnings', () => {
    expect(parseTransferCreated({ paymentId: 'p1', warnings: ['late', { message: 'x' }] })).toEqual(
      { paymentId: 'p1', warnings: ['late', 'x'] },
    );
  });

  it('explains known error codes and passes on unknown ones', () => {
    const error = firstBankError({
      errors: [{ code: 'insufficient.funds', message: 'Insufficient funds', httpCode: 403 }],
    });
    expect(error).toEqual({ code: 'insufficient.funds', message: 'Insufficient funds' });
    expect(explainBankError('insufficient.funds', '')).toMatch(/enough money/);
    expect(explainBankError('new.code', 'Something new')).toBe(
      'The bank refused the transfer: Something new',
    );
    expect(firstBankError('')).toBeNull();
  });
});
