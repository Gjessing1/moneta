// Narrowing a transaction list down: the search box (search.ts), direction, period and
// category. Pure, so
// the web app can run it on every keystroke without asking the bank again.
import { groupByDay, sumAmounts, type Transaction, type TransactionDay } from './banking.js';
import type { Category } from './categories.js';
import { fold, matchesTerms, parseQuery, preferExact } from './search.js';
import { merchantKey } from './subscriptions.js';

export type Direction = 'all' | 'out' | 'in';

// 'all', 'recent' (the last 30 days), 'YYYY' (a calendar year) or 'YYYY-MM' (a month).
export type Period = string;

export interface TransactionFilter {
  query: string;
  direction: Direction;
  period: Period;
  category: Category | null;
}

export const NO_FILTER: TransactionFilter = {
  query: '',
  direction: 'all',
  period: 'all',
  category: null,
};

export function findSimilarTransactions(
  transactions: Transaction[],
  source: Pick<Transaction, 'accountKey' | 'id' | 'description'>,
): Transaction[] {
  const description = fold(source.description.trim());
  if (description === '') return [];
  const key = merchantKey(description);
  return transactions.filter(function similar(transaction) {
    if (transaction.accountKey === source.accountKey && transaction.id === source.id) return false;

    const candidate = fold(transaction.description.trim());
    if (candidate === description) return true;
    const candidateKey = merchantKey(candidate);
    // A single merchant word may be followed by a branch or payment label on another row.
    return (
      key !== '' &&
      (candidateKey === key ||
        (key.length >= 4 && candidateKey.startsWith(key + ' ')) ||
        (candidateKey.length >= 4 && key.startsWith(candidateKey + ' ')))
    );
  });
}

export interface Summary {
  count: number;
  moneyIn: number;
  // Positive: the total that went out.
  moneyOut: number;
}

export interface TransactionMonth {
  month: string;
  days: TransactionDay[];
  summary: Summary;
}

const RECENT_DAYS = 30;

export function isFiltered(filter: TransactionFilter): boolean {
  return (
    filter.query.trim() !== '' ||
    filter.direction !== 'all' ||
    filter.period !== 'all' ||
    filter.category !== null
  );
}

// Days are compared as YYYY-MM-DD strings, which sort the same way the calendar does.
function daysBefore(today: string, count: number): string {
  const date = new Date(`${today}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - count);
  return date.toISOString().slice(0, 10);
}

function inPeriod(date: string, period: Period, today: string): boolean {
  if (period === 'all') {
    return true;
  }
  if (period === 'recent') {
    return date > daysBefore(today, RECENT_DAYS) && date <= today;
  }
  return date.startsWith(`${period}-`);
}

// today is the bank's calendar day (YYYY-MM-DD), passed in so tests don't depend on the clock.
export function filterTransactions(
  transactions: Transaction[],
  filter: TransactionFilter,
  today: string,
): Transaction[] {
  const terms = preferExact(parseQuery(filter.query), transactions);
  const result: Transaction[] = [];
  for (const transaction of transactions) {
    if (filter.direction === 'out' && transaction.amount >= 0) {
      continue;
    }
    if (filter.direction === 'in' && transaction.amount <= 0) {
      continue;
    }
    if (filter.category !== null && transaction.category !== filter.category) {
      continue;
    }
    if (!inPeriod(transaction.date, filter.period, today)) {
      continue;
    }
    if (!matchesTerms(transaction, terms)) {
      continue;
    }
    result.push(transaction);
  }
  return result;
}

export function summarize(transactions: Transaction[]): Summary {
  const incoming: number[] = [];
  const outgoing: number[] = [];
  for (const transaction of transactions) {
    if (transaction.amount > 0) {
      incoming.push(transaction.amount);
    } else {
      outgoing.push(-transaction.amount);
    }
  }
  return {
    count: transactions.length,
    moneyIn: sumAmounts(incoming),
    moneyOut: sumAmounts(outgoing),
  };
}

// Newest month first, each with its days and its own in/out totals.
export function groupByMonth(transactions: Transaction[]): TransactionMonth[] {
  const months: { month: string; transactions: Transaction[] }[] = [];
  for (const transaction of transactions) {
    const month = transaction.date.slice(0, 7);
    const last = months[months.length - 1];
    if (last && last.month === month) {
      last.transactions.push(transaction);
    } else {
      months.push({ month, transactions: [transaction] });
    }
  }
  const result: TransactionMonth[] = [];
  for (const entry of months) {
    result.push({
      month: entry.month,
      days: groupByDay(entry.transactions),
      summary: summarize(entry.transactions),
    });
  }
  return result;
}

export interface PeriodChoices {
  months: string[];
  years: string[];
}

// Only months and years that have transactions are offered, so no choice leads nowhere.
export function periodChoices(transactions: Transaction[]): PeriodChoices {
  const months = new Set<string>();
  const years = new Set<string>();
  for (const transaction of transactions) {
    months.add(transaction.date.slice(0, 7));
    years.add(transaction.date.slice(0, 4));
  }
  return {
    months: [...months].sort().reverse(),
    years: [...years].sort().reverse(),
  };
}

export interface CategoryCount {
  category: Category;
  count: number;
}

// Most used first, so the categories that matter sit at the front of the chip row.
export function categoryCounts(transactions: Transaction[]): CategoryCount[] {
  const counts = new Map<Category, number>();
  for (const transaction of transactions) {
    if (transaction.category !== null) {
      counts.set(transaction.category, (counts.get(transaction.category) ?? 0) + 1);
    }
  }
  const result: CategoryCount[] = [];
  for (const [category, count] of counts) {
    result.push({ category, count });
  }
  result.sort(function mostUsedFirst(a, b) {
    return b.count - a.count || a.category.localeCompare(b.category);
  });
  return result;
}
