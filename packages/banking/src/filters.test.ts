import { describe, expect, it } from 'vitest';
import type { Transaction } from './banking.js';
import {
  categoryCounts,
  filterTransactions,
  findSimilarTransactions,
  groupByMonth,
  isFiltered,
  NO_FILTER,
  periodChoices,
  summarize,
} from './filters.js';

function tx(id: string, date: string, amount: number, overrides: Partial<Transaction> = {}) {
  return {
    id,
    accountKey: 'k',
    date,
    description: id,
    typeText: 'Kredittkort',
    amount,
    currency: 'NOK',
    booked: true,
    category: null,
    recurring: false,
    ...overrides,
  } satisfies Transaction;
}

const TODAY = '2026-11-18';
const LIST: Transaction[] = [
  tx('Coop Extra', '2026-11-17', -398, { category: 'Groceries' }),
  tx('Innbetaling', '2026-11-02', 19200, { typeText: 'Innbetaling' }),
  tx('Rema 1000', '2026-10-30', -1234.5, { category: 'Groceries' }),
  tx('SAS', '2026-10-01', -2500, { category: 'Travel' }),
  tx('Kiwi', '2025-12-24', -81.46, { category: 'Groceries' }),
];

function ids(list: Transaction[]): string[] {
  return list.map((t) => t.id);
}

describe('findSimilarTransactions', () => {
  it('finds description variants across accounts and omits only the selected transaction', () => {
    const source = tx('1', '2026-12-18', -899, { description: 'VIKEN FIBER AS' });
    const all = [
      source,
      tx('2', '2026-11-18', -849, { description: 'Viken-Fiber, faktura 45512' }),
      tx('1', '2026-10-18', 99, { accountKey: 'card', description: 'Viken fiber AS 4215' }),
      tx('3', '2026-09-18', -899, { description: 'VIKEN ENERGI AS' }),
      tx('4', '2026-09-18', -899, { description: 'An invoice', typeText: 'Viken Fiber' }),
    ];
    expect(findSimilarTransactions(all, source)).toEqual(all.slice(1, 3));
  });
});

describe('filterTransactions', () => {
  it('passes everything with no filter', () => {
    expect(filterTransactions(LIST, NO_FILTER, TODAY)).toHaveLength(5);
    expect(isFiltered(NO_FILTER)).toBe(false);
  });

  it('splits money in from money out', () => {
    expect(ids(filterTransactions(LIST, { ...NO_FILTER, direction: 'in' }, TODAY))).toEqual([
      'Innbetaling',
    ]);
    expect(filterTransactions(LIST, { ...NO_FILTER, direction: 'out' }, TODAY)).toHaveLength(4);
  });

  it('narrows to the last 30 days, a month or a year', () => {
    const recent = filterTransactions(LIST, { ...NO_FILTER, period: 'recent' }, TODAY);
    expect(ids(recent)).toEqual(['Coop Extra', 'Innbetaling', 'Rema 1000']);
    expect(ids(filterTransactions(LIST, { ...NO_FILTER, period: '2026-10' }, TODAY))).toEqual([
      'Rema 1000',
      'SAS',
    ]);
    expect(ids(filterTransactions(LIST, { ...NO_FILTER, period: '2025' }, TODAY))).toEqual([
      'Kiwi',
    ]);
  });

  it('searches text in any case, and amounts in Norwegian or plain notation', () => {
    const search = (query: string) => ids(filterTransactions(LIST, { ...NO_FILTER, query }, TODAY));
    expect(search('rema')).toEqual(['Rema 1000']);
    expect(search('groceries')).toEqual(['Coop Extra', 'Rema 1000', 'Kiwi']);
    expect(search('1 234,5')).toEqual(['Rema 1000']);
    expect(search('-398')).toEqual(['Coop Extra']);
    expect(search('81.46')).toEqual(['Kiwi']);
  });

  it('combines filters', () => {
    const filter = {
      query: 'e',
      direction: 'out' as const,
      period: '2026',
      category: 'Groceries' as const,
    };
    expect(ids(filterTransactions(LIST, filter, TODAY))).toEqual(['Coop Extra', 'Rema 1000']);
    expect(isFiltered(filter)).toBe(true);
  });
});

describe('summaries and groups', () => {
  it('totals money in and out without float drift', () => {
    expect(summarize(LIST)).toEqual({ count: 5, moneyIn: 19200, moneyOut: 4213.96 });
  });

  it('groups by month, newest first, each with its totals', () => {
    const months = groupByMonth(LIST);
    expect(months.map((m) => [m.month, m.days.length, m.summary.moneyOut])).toEqual([
      ['2026-11', 2, 398],
      ['2026-10', 2, 3734.5],
      ['2025-12', 1, 81.46],
    ]);
  });

  it('offers only periods and categories that exist', () => {
    expect(periodChoices(LIST)).toEqual({
      months: ['2026-11', '2026-10', '2025-12'],
      years: ['2026', '2025'],
    });
    expect(categoryCounts(LIST)).toEqual([
      { category: 'Groceries', count: 3 },
      { category: 'Travel', count: 1 },
    ]);
  });
});
