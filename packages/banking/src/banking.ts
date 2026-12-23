// Accounts and transactions as Saldo uses them, parsed from SpareBank 1's personal banking
// API (application/vnd.sparebank1.v1+json). The bank's JSON stays out of the UI: if its
// shape changes, only this file changes (A1).
import { categoryForBank, categoryForMcc, type BankCategory, type Category } from './categories.js';

// 'investment' is the cash side of an aksjesparekonto (ASK). The fund and share holdings
// behind it live in the bank's Securities API, which this client isn't granted (A8).
export type AccountKind = 'spending' | 'credit' | 'savings' | 'investment';

export interface Account {
  // The bank's opaque handle; transactions are fetched by it.
  key: string;
  name: string;
  accountNumber: string;
  kind: AccountKind;
  currency: string;
  balance: number;
  availableBalance: number;
  isDefaultPayment: boolean;
  // Credit cards only; null on deposit accounts.
  creditLimit: number | null;
  // What the bank allows for own-account transfers (A9). Cards and ASK accounts are
  // neither: card payments and ASK cash go through APIs this client can't use.
  canTransferFrom: boolean;
  canTransferTo: boolean;
}

export interface SavingsDetails {
  interestRate: number | null;
  hasTieredRate: boolean;
  accruedInterest: number | null;
}

export interface TransactionDetails {
  accountName: string;
  bankDescription: string;
  interestDate: string | null;
  counterpartyName: string;
  counterpartyAccount: string;
  kid: string;
  message: string;
  reference: string;
  originalAmount: { amount: number; currency: string } | null;
}

export interface Transaction {
  id: string;
  accountKey: string;
  // This ID only tells rows apart in one response; it can't be used to find the charge again.
  idIsTemporary?: true;
  // Calendar date in Norway (YYYY-MM-DD). The bank sends epoch milliseconds at local
  // midnight, which would show as the previous day if rendered in UTC.
  date: string;
  description: string;
  typeText: string;
  amount: number;
  currency: string;
  booked: boolean;
  // The bank's own classification, or the card's merchant category code when the bank
  // has none; null when neither says anything.
  category: Category | null;
  // The bank's subscription/recurring flag (classified list only). It marks some payments
  // in a series, not all of them; findSubscriptions works out the rest.
  recurring: boolean;
  details?: TransactionDetails;
}

export interface AccountGroup {
  kind: AccountKind;
  accounts: Account[];
  total: number;
}

export interface Overview {
  groups: AccountGroup[];
  // Net: what's in the accounts minus what's owed on cards.
  total: number;
  held: number;
  // Positive: the amount owed across credit cards.
  owed: number;
  currency: string;
}

export interface TransactionDay {
  date: string;
  transactions: Transaction[];
}

// Flat, newest first: the web app filters and groups on the device so a filter change
// never waits on the bank.
export interface TransactionsResponse {
  transactions: Transaction[];
}

export function countAccounts(overview: Overview): number {
  let count = 0;
  for (const group of overview.groups) {
    count += group.accounts.length;
  }
  return count;
}

export function accountNamesOf(overview: Overview): Map<string, string> {
  const names = new Map<string, string>();
  for (const group of overview.groups) {
    for (const account of group.accounts) {
      names.set(account.key, account.name);
    }
  }
  return names;
}

const BANK_TIME_ZONE = 'Europe/Oslo';
// en-CA formats as YYYY-MM-DD, which is the shape we store.
const dayFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: BANK_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

// Seen live: BOOKED and PENDING. RESERVED is what card holds are called in some of the
// bank's other APIs; unknown statuses count as booked so nothing is hidden as pending.
const PENDING_STATUSES = new Set(['PENDING', 'RESERVED']);

type Fields = Record<string, unknown>;

function fieldsOf(value: unknown): Fields {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Fields;
  }
  return {};
}

function text(fields: Fields, name: string): string {
  const value = fields[name];
  if (typeof value === 'string') {
    return value;
  }
  return '';
}

function optionalAmount(fields: Fields, name: string): number | null {
  const value = fields[name];
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  return null;
}

function amount(fields: Fields, name: string): number {
  return optionalAmount(fields, name) ?? 0;
}

function listOf(body: unknown, name: string): unknown[] {
  const value = fieldsOf(body)[name];
  if (!Array.isArray(value)) {
    throw new Error(`response has no ${name} list`);
  }
  return value;
}

// Money is summed in whole øre: adding floats like 0.1 + 0.2 drifts.
export function sumAmounts(values: number[]): number {
  let cents = 0;
  for (const value of values) {
    cents += Math.round(value * 100);
  }
  return cents / 100;
}

export function bankDate(epochMs: number): string {
  return dayFormat.format(new Date(epochMs));
}

// Without a fromDate the bank returns only a short recent window for deposit accounts
// (one row for a quiet account, seen 2026-11-18). It refuses intervals over five years,
// so ask for two: enough for "this time last year" comparisons.
export function historyFromDate(now: Date): string {
  const today = bankDate(now.getTime());
  const year = Number(today.slice(0, 4)) - 2;
  let rest = today.slice(4);
  if (rest === '-02-29') {
    rest = '-02-28';
  }
  return `${year}${rest}`;
}

// Cards come back named "**** **** **** 2753"; keep only the digits a person recognises.
function cardName(fields: Fields): string {
  const digits = /(\d{4})\s*$/.exec(text(fields, 'name'));
  if (digits?.[1]) {
    return `Credit card ${digits[1]}`;
  }
  return text(fields, 'description') || 'Credit card';
}

// Every ASK comes back named "AKSJESPAREKONTO", so the last digits tell them apart.
function askName(fields: Fields): string {
  const digits = /(\d{4})$/.exec(text(fields, 'accountNumber'));
  if (digits?.[1]) {
    return `Aksjesparekonto ${digits[1]}`;
  }
  return 'Aksjesparekonto';
}

export function parseAccounts(body: unknown): Account[] {
  const accounts: Account[] = [];
  for (const item of listOf(body, 'accounts')) {
    const fields = fieldsOf(item);
    const properties = fieldsOf(fields.accountProperties);
    if (text(fields, 'key') === '' || properties.isHidden === true) {
      continue;
    }
    const type = text(fields, 'type');
    const balance = amount(fields, 'balance');
    if (type === 'CREDITCARD') {
      const limit = amount(fields, 'creditCardCreditLimit');
      accounts.push({
        key: text(fields, 'key'),
        name: cardName(fields),
        accountNumber: text(fields, 'accountNumber'),
        kind: 'credit',
        currency: text(fields, 'currencyCode') || 'NOK',
        balance,
        // The bank repeats the (negative) balance as availableBalance on cards; what
        // can still be spent is the limit minus what's owed.
        availableBalance: sumAmounts([limit, balance]),
        isDefaultPayment: false,
        creditLimit: limit,
        canTransferFrom: false,
        canTransferTo: false,
      });
      continue;
    }
    let kind: AccountKind = 'spending';
    let name = text(fields, 'name') || text(fields, 'description') || text(fields, 'accountNumber');
    if (type === 'STOCKSAVING' || properties.isAksjesparekonto === true) {
      kind = 'investment';
      name = askName(fields);
    } else if (type === 'SAVING' || properties.isSavingsAccount === true) {
      kind = 'savings';
    }
    accounts.push({
      key: text(fields, 'key'),
      name,
      accountNumber: text(fields, 'accountNumber'),
      kind,
      currency: text(fields, 'currencyCode') || 'NOK',
      balance,
      availableBalance: amount(fields, 'availableBalance'),
      isDefaultPayment: properties.isDefaultPaymentAccount === true,
      creditLimit: null,
      canTransferFrom: properties.isTransferFromEnabled === true,
      canTransferTo: properties.isTransferToEnabled === true,
    });
  }
  return accounts;
}

export function parseSavingsDetails(body: unknown): SavingsDetails {
  const fields = fieldsOf(body);
  const intervals = fieldsOf(fields.interestRatePriceList).interestIntervals;
  return {
    interestRate: optionalAmount(fields, 'interestRate'),
    hasTieredRate: Array.isArray(intervals) && intervals.length > 1,
    // This is the bank's accrued credit interest still waiting to be credited.
    accruedInterest: optionalAmount(fields, 'netCalculatedCreditInterest'),
  };
}

// The most confident of a record's categories; a split purchase can carry several.
function bestBankCategory(value: unknown): BankCategory | null {
  let best: BankCategory | null = null;
  if (!Array.isArray(value)) {
    return null;
  }
  for (const item of value) {
    const fields = fieldsOf(item);
    const candidate = {
      main: text(fields, 'main'),
      sub: text(fields, 'sub'),
      confidence: amount(fields, 'confidence'),
    };
    if (best === null || candidate.confidence > best.confidence) {
      best = candidate;
    }
  }
  return best;
}

// The bank encrypts `id` afresh in every response, so it never finds the same transaction again
// (seen live 2026-12-23: no overlap between two fetches). Despite its name, `nonUniqueId` stays
// the same and, within one account, is unique for every booked charge. The few rows that share
// one keep the bank's temporary ID.
function sharedStableIds(records: Fields[]): Set<string> {
  const seen = new Set<string>();
  const shared = new Set<string>();
  for (const fields of records) {
    const key = stableIdKey(fields);
    if (seen.has(key)) {
      shared.add(key);
    }
    seen.add(key);
  }
  return shared;
}

function stableIdKey(fields: Fields): string {
  return JSON.stringify([text(fields, 'accountKey'), text(fields, 'nonUniqueId')]);
}

function transactionFields(record: Fields): Fields {
  return 'transaction' in record ? fieldsOf(record.transaction) : record;
}

function transactionDetails(fields: Fields, currency: string): TransactionDetails {
  const kid = text(fields, 'kid').trim();
  const message = text(fields, 'melding').trim();
  const reference = text(fields, 'kidOrMessage').trim();
  const interestDate = optionalAmount(fields, 'interestDate');
  const originalCurrency = text(fields, 'currencyCode');
  const originalAmount = optionalAmount(fields, 'currencyAmount');
  return {
    accountName: text(fields, 'accountName').trim(),
    bankDescription: text(fields, 'description').trim(),
    interestDate: interestDate !== null && interestDate > 0 ? bankDate(interestDate) : null,
    counterpartyName: text(fields, 'remoteAccountName').trim(),
    counterpartyAccount: text(fields, 'remoteAccountNumber').trim(),
    kid,
    message: message === kid ? '' : message,
    reference: reference === kid || reference === message ? '' : reference,
    originalAmount:
      originalCurrency !== '' && originalCurrency !== currency && originalAmount !== null
        ? { amount: originalAmount, currency: originalCurrency }
        : null,
  };
}

// Takes both /transactions and /transactions/classified. The classified list wraps each
// transaction as { transaction, categories, subscription, recurring }, with the same
// fields inside (MCC included), in the same order.
export function parseTransactions(body: unknown): Transaction[] {
  const transactions: Transaction[] = [];
  const records = listOf(body, 'transactions').map(fieldsOf);
  const shared = sharedStableIds(records.map(transactionFields));
  for (const record of records) {
    const fields = transactionFields(record);
    const bankCategory = 'transaction' in record ? bestBankCategory(record.categories) : null;
    const date = fields.date;
    if (typeof date !== 'number') {
      continue;
    }
    const stableId = text(fields, 'nonUniqueId');
    const idIsStable = stableId !== '' && !shared.has(stableIdKey(fields));
    // For foreign purchases the bank reports `amount` in the account's currency.
    const currency = text(fields, 'accountCurrency') || text(fields, 'currencyCode') || 'NOK';
    transactions.push({
      id: idIsStable ? stableId : text(fields, 'id') || stableId,
      ...(!idIsStable && { idIsTemporary: true }),
      accountKey: text(fields, 'accountKey'),
      date: bankDate(date),
      description: text(fields, 'cleanedDescription') || text(fields, 'description'),
      typeText: text(fields, 'typeText'),
      amount: amount(fields, 'amount'),
      currency,
      booked: !PENDING_STATUSES.has(text(fields, 'bookingStatus')),
      category: categoryForBank(bankCategory) ?? categoryForMcc(fields.mcc),
      recurring: record.subscription === true || record.recurring === true,
      details: transactionDetails(fields, currency),
    });
  }
  transactions.sort(newestFirst);
  return transactions;
}

// Newest day first; within a day, pending (not yet booked) transactions lead, since
// they're the ones still changing. The sort is stable, so the bank's order is kept otherwise.
function newestFirst(a: Transaction, b: Transaction): number {
  if (a.date !== b.date) {
    return b.date.localeCompare(a.date);
  }
  if (a.booked === b.booked) {
    return 0;
  }
  return a.booked ? 1 : -1;
}

function byBalanceDescending(a: Account, b: Account): number {
  return b.balance - a.balance;
}

// Spending accounts first: they're what you check day to day. Cards next, because what's
// owed matters before what's saved; ASK cash last. The default payment account leads its group.
export function buildOverview(accounts: Account[]): Overview {
  const groups: AccountGroup[] = [];
  const held: number[] = [];
  const owed: number[] = [];
  for (const account of accounts) {
    if (account.kind === 'credit') {
      owed.push(-account.balance);
    } else {
      held.push(account.balance);
    }
  }
  for (const kind of ['spending', 'credit', 'savings', 'investment'] as const) {
    const members = accounts.filter(function ofKind(account) {
      return account.kind === kind;
    });
    if (members.length === 0) {
      continue;
    }
    members.sort(byBalanceDescending);
    const defaultIndex = members.findIndex(function isDefault(account) {
      return account.isDefaultPayment;
    });
    if (defaultIndex > 0) {
      const [defaultAccount] = members.splice(defaultIndex, 1);
      if (defaultAccount) {
        members.unshift(defaultAccount);
      }
    }
    groups.push({ kind, accounts: members, total: sumAmounts(members.map(balanceOf)) });
  }
  return {
    groups,
    total: sumAmounts(accounts.map(balanceOf)),
    held: sumAmounts(held),
    owed: sumAmounts(owed),
    currency: accounts[0]?.currency ?? 'NOK',
  };
}

function balanceOf(account: Account): number {
  return account.balance;
}

// Expects transactions newest first (as parseTransactions returns them) and keeps that order.
export function groupByDay(transactions: Transaction[]): TransactionDay[] {
  const days: TransactionDay[] = [];
  for (const transaction of transactions) {
    const last = days[days.length - 1];
    if (last && last.date === transaction.date) {
      last.transactions.push(transaction);
    } else {
      days.push({ date: transaction.date, transactions: [transaction] });
    }
  }
  return days;
}
