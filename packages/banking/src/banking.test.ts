import { describe, expect, it } from 'vitest';
import {
  bankDate,
  buildOverview,
  groupByDay,
  historyFromDate,
  parseAccounts,
  parseTransactions,
  sumAmounts,
  type Account,
} from './banking.js';

function rawAccount(overrides: Record<string, unknown> = {}, properties = {}) {
  return {
    key: 'k1',
    accountNumber: '12345678901',
    name: 'Brukskonto',
    balance: 100.5,
    availableBalance: 90.25,
    currencyCode: 'NOK',
    type: 'USER',
    accountProperties: { isHidden: false, isSavingsAccount: false, ...properties },
    ...overrides,
  };
}

function account(overrides: Partial<Account>): Account {
  return {
    key: 'k',
    name: 'A',
    accountNumber: '1',
    kind: 'spending',
    currency: 'NOK',
    balance: 0,
    availableBalance: 0,
    isDefaultPayment: false,
    creditLimit: null,
    canTransferFrom: true,
    canTransferTo: true,
    ...overrides,
  };
}

describe('sumAmounts', () => {
  it('adds money without float drift', () => {
    expect(sumAmounts([0.1, 0.2])).toBe(0.3);
    expect(sumAmounts([1000.55, -0.55, 0.01])).toBe(1000.01);
  });
});

describe('bankDate', () => {
  it('uses the Norwegian calendar day, not UTC', () => {
    // 2026-11-18 00:00 in Oslo is 2026-11-17 23:00 UTC.
    expect(bankDate(Date.parse('2026-11-17T23:00:00Z'))).toBe('2026-11-18');
    // Summer time: 2026-07-01 00:00 in Oslo is 2026-06-30 22:00 UTC.
    expect(bankDate(Date.parse('2026-06-30T22:00:00Z'))).toBe('2026-07-01');
  });
});

describe('parseAccounts', () => {
  it('maps the bank fields and sorts out the kind', () => {
    const accounts = parseAccounts({
      accounts: [
        rawAccount(
          {},
          { isDefaultPaymentAccount: true, isTransferFromEnabled: true, isTransferToEnabled: true },
        ),
        rawAccount({ key: 'k2', type: 'SAVING', name: 'Sparekonto' }),
      ],
      errors: [],
    });
    expect(accounts).toEqual([
      {
        key: 'k1',
        name: 'Brukskonto',
        accountNumber: '12345678901',
        kind: 'spending',
        currency: 'NOK',
        balance: 100.5,
        availableBalance: 90.25,
        isDefaultPayment: true,
        creditLimit: null,
        canTransferFrom: true,
        canTransferTo: true,
      },
      expect.objectContaining({
        key: 'k2',
        kind: 'savings',
        isDefaultPayment: false,
        canTransferFrom: false,
      }),
    ]);
  });

  it('reads a credit card, with what can still be spent and the last four digits', () => {
    const [card] = parseAccounts({
      accounts: [
        {
          key: 'cc',
          accountNumber: 'K1534671753',
          name: '**** **** **** 2753',
          description: 'Kredittkort',
          balance: -5879.25,
          availableBalance: -5879.25,
          creditCardCreditLimit: 35000,
          currencyCode: 'NOK',
          type: 'CREDITCARD',
          accountProperties: { isHidden: false },
        },
      ],
    });
    expect(card).toMatchObject({
      name: 'Credit card 2753',
      kind: 'credit',
      balance: -5879.25,
      availableBalance: 29120.75,
      creditLimit: 35000,
    });
  });

  it('reads an aksjesparekonto as investment cash, named by its last digits', () => {
    const [ask] = parseAccounts({
      accounts: [
        rawAccount(
          {
            key: 'ask',
            accountNumber: '42001234567',
            name: 'AKSJESPAREKONTO',
            balance: 10247.58,
            type: 'STOCKSAVING',
            productType: 'LOCDEPOSIT',
          },
          { isAksjesparekonto: true, isTransferFromEnabled: false, isTransferToEnabled: false },
        ),
      ],
    });
    expect(ask).toMatchObject({
      name: 'Aksjesparekonto 4567',
      kind: 'investment',
      balance: 10247.58,
      canTransferFrom: false,
      canTransferTo: false,
    });
  });

  it('skips hidden accounts and falls back to the account number for a name', () => {
    const accounts = parseAccounts({
      accounts: [
        rawAccount({ key: 'hidden' }, { isHidden: true }),
        rawAccount({ name: '', description: '' }),
      ],
    });
    expect(accounts.map((a) => [a.key, a.name])).toEqual([['k1', '12345678901']]);
  });

  it('rejects a body without an accounts list', () => {
    expect(() => parseAccounts({ errors: [{ code: 'x' }] })).toThrow(/accounts/);
  });
});

describe('parseTransactions', () => {
  it('prefers the cleaned description and flags PENDING ones as not booked', () => {
    const transactions = parseTransactions({
      transactions: [
        {
          id: 'encrypted-1',
          nonUniqueId: 't1',
          accountKey: 'k1',
          date: Date.parse('2026-11-17T23:00:00Z'),
          description: 'VISA 1234 REMA 1000 OSLO',
          cleanedDescription: 'Rema 1000',
          typeText: 'Varekjøp',
          amount: -129.9,
          currencyCode: 'NOK',
          bookingStatus: 'PENDING',
        },
        {
          id: 't0',
          date: Date.parse('2026-11-16T23:00:00Z'),
          description: 'COOP EXTRA',
          amount: -398,
          mcc: '5411',
          bookingStatus: 'BOOKED',
        },
        { id: 't2', date: 0, description: 'Lønn', amount: 30000, bookingStatus: 'BOOKED' },
        { id: 'no-date', amount: 1 },
      ],
    });
    expect(transactions).toEqual([
      {
        id: 't1',
        accountKey: 'k1',
        date: '2026-11-18',
        description: 'Rema 1000',
        typeText: 'Varekjøp',
        amount: -129.9,
        currency: 'NOK',
        booked: false,
        category: null,
        recurring: false,
        details: {
          accountName: '',
          bankDescription: 'VISA 1234 REMA 1000 OSLO',
          interestDate: null,
          counterpartyName: '',
          counterpartyAccount: '',
          kid: '',
          message: '',
          reference: '',
          originalAmount: null,
        },
      },
      expect.objectContaining({ id: 't0', date: '2026-11-17', category: 'Groceries' }),
      expect.objectContaining({ id: 't2', description: 'Lønn', booked: true }),
    ]);
  });

  it('keeps bank payment details and distinguishes account and original currency', () => {
    const [transaction] = parseTransactions({
      transactions: [
        {
          transaction: {
            date: Date.parse('2026-12-17T23:00:00Z'),
            interestDate: Date.parse('2026-12-18T23:00:00Z'),
            accountCurrency: 'NOK',
            amount: -899,
            currencyCode: 'EUR',
            currencyAmount: -75,
            accountName: 'Bills',
            remoteAccountName: 'Example Fiber AS',
            remoteAccountNumber: '00000000000',
            kid: '001234',
            kidOrMessage: '001234',
            melding: 'December invoice',
          },
        },
      ],
    });
    expect(transaction).toMatchObject({
      amount: -899,
      currency: 'NOK',
      details: {
        accountName: 'Bills',
        interestDate: '2026-12-19',
        counterpartyName: 'Example Fiber AS',
        counterpartyAccount: '00000000000',
        kid: '001234',
        reference: '',
        message: 'December invoice',
        originalAmount: { amount: -75, currency: 'EUR' },
      },
    });
  });
});

describe('transaction IDs', () => {
  const charge = { accountKey: 'k1', date: 0, amount: -10, bookingStatus: 'BOOKED' };

  it('stay the same when the bank encrypts its own ID anew in the next response', () => {
    const first = parseTransactions({
      transactions: [{ ...charge, id: 'encrypted-1', nonUniqueId: 'n1' }],
    });
    const second = parseTransactions({
      transactions: [{ transaction: { ...charge, id: 'encrypted-2', nonUniqueId: 'n1' } }],
    });
    expect(first[0]?.id).toBe('n1');
    expect(first[0]?.idIsTemporary).toBeUndefined();
    expect(second[0]?.id).toBe(first[0]?.id);
  });

  it('are marked temporary when the stable one is missing or shared within the account', () => {
    const parsed = parseTransactions({
      transactions: [
        { ...charge, id: 'a', nonUniqueId: 'same' },
        { ...charge, id: 'b', nonUniqueId: 'same' },
        { ...charge, id: 'c' },
        { ...charge, id: 'd', nonUniqueId: 'same', accountKey: 'k2' },
      ],
    });
    expect(parsed.map((t) => [t.id, t.idIsTemporary ?? false])).toEqual([
      ['a', true],
      ['b', true],
      ['c', true],
      ['same', false],
    ]);
  });
});

describe('parseTransactions on the classified list', () => {
  function classified(categories: unknown[], extra: Record<string, unknown> = {}) {
    return {
      transaction: {
        id: 'c1',
        date: Date.parse('2026-11-17T23:00:00Z'),
        description: 'SOMEWHERE',
        amount: -10,
        bookingStatus: 'BOOKED',
        ...extra,
      },
      subscription: false,
      recurring: false,
      categories,
    };
  }

  it('unwraps the record and takes the most confident bank category', () => {
    const [transaction] = parseTransactions({
      transactions: [
        classified([
          { main: 'hjem_og_hage', sub: 'verktoy', confidence: 40 },
          { main: 'dagligvarer', sub: 'dagligvarer', confidence: 60 },
        ]),
      ],
    });
    expect(transaction).toMatchObject({ id: 'c1', date: '2026-11-18', category: 'Groceries' });
  });

  it('falls back to the MCC when the bank leaves it uncategorised', () => {
    const transactions = parseTransactions({
      transactions: [
        classified([{ main: 'ukategorisert', sub: 'annet', confidence: 5 }], { mcc: '5812' }),
        classified([], {}),
      ],
    });
    expect(transactions.map((t) => t.category)).toEqual(['Eating out', null]);
  });
});

describe('buildOverview', () => {
  it('groups spending, cards, savings, then ASK cash, default account first, with totals', () => {
    const overview = buildOverview([
      account({ key: 'a1', kind: 'investment', balance: 50 }),
      account({ key: 's1', kind: 'savings', balance: 500 }),
      account({ key: 'u1', balance: 300 }),
      account({ key: 'c1', kind: 'credit', balance: -100.1, creditLimit: 1000 }),
      account({ key: 'u2', balance: 10.1, isDefaultPayment: true }),
      account({ key: 's2', kind: 'savings', balance: 0.2 }),
    ]);
    expect(overview.groups.map((g) => [g.kind, g.accounts.map((a) => a.key), g.total])).toEqual([
      ['spending', ['u2', 'u1'], 310.1],
      ['credit', ['c1'], -100.1],
      ['savings', ['s1', 's2'], 500.2],
      ['investment', ['a1'], 50],
    ]);
    expect(overview).toMatchObject({ total: 760.2, held: 860.3, owed: 100.1 });
  });

  it('leaves out empty groups', () => {
    expect(buildOverview([account({})]).groups.map((g) => g.kind)).toEqual(['spending']);
  });
});

describe('historyFromDate', () => {
  it('goes two years back from the Norwegian calendar day', () => {
    expect(historyFromDate(new Date('2026-11-17T23:30:00Z'))).toBe('2024-11-18');
    expect(historyFromDate(new Date('2028-02-29T12:00:00Z'))).toBe('2026-02-28');
  });
});

describe('parseTransactions + groupByDay', () => {
  it('puts the newest day first and pending before booked within a day', () => {
    const parsed = parseTransactions({
      transactions: [
        { id: 'old', date: Date.parse('2026-11-15T23:00:00Z'), amount: 1, bookingStatus: 'BOOKED' },
        {
          id: 'booked',
          date: Date.parse('2026-11-17T23:00:00Z'),
          amount: 1,
          bookingStatus: 'BOOKED',
        },
        {
          id: 'pending',
          date: Date.parse('2026-11-17T23:00:00Z'),
          amount: 1,
          bookingStatus: 'PENDING',
        },
      ],
    });
    expect(parsed[0]).toMatchObject({ id: 'pending', booked: false, category: null });
    const days = groupByDay(parsed);
    expect(days.map((d) => [d.date, d.transactions.map((t) => t.id)])).toEqual([
      ['2026-11-18', ['pending', 'booked']],
      ['2026-11-16', ['old']],
    ]);
  });
});
