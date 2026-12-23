// Subscriptions and other recurring payments, found from the bank's own flag. The bank marks
// some payments in a series as `subscription`/`recurring` (on /transactions/classified), not
// every one, and the merchant text drifts between payments ("SpotifySE", "Spotify P405B084C8";
// "Terminbeløp okt.", "Terminbeløp nov."). So flagged payments are grouped by a normalised
// merchant name, and the cadence and cost come from the gaps between payment days.
import { sumAmounts, type Transaction } from './banking.js';
import type { Category } from './categories.js';

export type Cadence =
  'weekly' | 'fortnightly' | 'monthly' | 'bimonthly' | 'quarterly' | 'half-yearly' | 'yearly';

export interface Subscription {
  name: string;
  category: Category | null;
  // null when it has been paid only once, so there's no gap to measure.
  cadence: Cadence | null;
  // Positive: what the latest payment day cost, all payments that day together.
  lastAmount: number;
  lastDate: string;
  // When the next payment is due if the cadence holds; null when paid once.
  nextDate: string | null;
  // Positive: the average of the last three payments as a cost per month; 0 when paid once.
  monthly: number;
  // Payment days seen in the history the bank returned.
  payments: number;
  // Where the latest payment came from, and a word that finds the payments in its list.
  accountKey: string;
  search: string;
}

export interface SubscriptionSummary {
  // Still being paid, most expensive per month first.
  active: Subscription[];
  // Paid once within the last year and a bit: often yearly memberships.
  once: Subscription[];
  // Overdue by more than half a cycle: cancelled, or moved to an account Saldo can't see.
  ended: Subscription[];
  monthlyTotal: number;
}

const DAYS_PER_MONTH = 30.44;
// A single payment older than this is left out: a yearly one would have come round again.
const ONCE_WINDOW_DAYS = 400;

// [longest median gap in days, cadence, nominal cycle in days]
const CADENCES: [number, Cadence, number][] = [
  [10, 'weekly', 7],
  [20, 'fortnightly', 14],
  [45, 'monthly', DAYS_PER_MONTH],
  [75, 'bimonthly', 2 * DAYS_PER_MONTH],
  [135, 'quarterly', 3 * DAYS_PER_MONTH],
  [270, 'half-yearly', 6 * DAYS_PER_MONTH],
  [Number.POSITIVE_INFINITY, 'yearly', 365.25],
];

// Month abbreviations show up in loan instalments ("Terminbeløp okt."); the rest are company
// suffixes and filler that say nothing about who's paid.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'mai', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'des'];
const FILLER = ['as', 'asa', 'ab', 'ltd', 'limited', 'inc', 'com', 'no', 'www', 'til', 'fra'];
const IGNORED = new Set([...MONTHS, ...FILLER]);

// "Netflix.com, Los Gatos, NETHERLANDS" → "netflix"; "Spotify P405B084C8" → "spotify".
// Card texts put the city after a comma, and words with digits are references that change.
export function merchantKey(description: string): string {
  const head = description.toLowerCase().split(',')[0] ?? '';
  const words: string[] = [];
  for (const word of head.split(/[^0-9a-zæøå]+/)) {
    if (word === '' || /\d/.test(word) || IGNORED.has(word)) {
      continue;
    }
    words.push(word);
    if (words.length === 2) {
      break;
    }
  }
  return words.join(' ');
}

function dayNumber(date: string): number {
  return Math.round(Date.parse(`${date}T00:00:00Z`) / 86_400_000);
}

function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + Math.round(days) * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[middle] ?? 0;
  }
  return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

function cadenceFor(gapDays: number): [Cadence, number] {
  for (const [longest, cadence, cycle] of CADENCES) {
    if (gapDays <= longest) {
      return [cadence, cycle];
    }
  }
  return ['yearly', 365.25];
}

interface Group {
  key: string;
  category: Category | null;
  payments: Transaction[];
}

function groupId(key: string, category: Category | null): string {
  return `${category ?? ''}|${key}`;
}

// A shorter key that starts a longer one in the same category is the same merchant
// ("spotify" and "spotifyse"; "statens lånekas" cut off and "statens lånekasse").
function mergePrefixes(groups: Map<string, Group>): Group[] {
  const byLength = [...groups.values()].sort((a, b) => a.key.length - b.key.length);
  const merged: Group[] = [];
  for (const group of byLength) {
    const into = merged.find(function sameMerchant(candidate) {
      return candidate.category === group.category && group.key.startsWith(candidate.key);
    });
    if (into) {
      into.payments.push(...group.payments);
    } else {
      merged.push({ ...group, payments: [...group.payments] });
    }
  }
  return merged;
}

// The newest description, unless it's only filler ("Til :" on a mortgage); then the type.
function displayName(latest: Transaction): string {
  if (merchantKey(latest.description) !== '') {
    return latest.description;
  }
  return latest.typeText || latest.description || 'Recurring payment';
}

function summarise(group: Group, today: string): { subscription: Subscription; active: boolean } {
  const perDay = new Map<string, number[]>();
  let latest = group.payments[0];
  for (const payment of group.payments) {
    const amounts = perDay.get(payment.date) ?? [];
    amounts.push(-payment.amount);
    perDay.set(payment.date, amounts);
    if (!latest || payment.date > latest.date) {
      latest = payment;
    }
  }
  const days = [...perDay.keys()].sort();
  const totals = days.map(function totalOf(day) {
    return sumAmounts(perDay.get(day) ?? []);
  });
  const lastDate = days[days.length - 1] ?? today;
  const subscription: Subscription = {
    name: latest ? displayName(latest) : group.key,
    category: group.category,
    cadence: null,
    lastAmount: totals[totals.length - 1] ?? 0,
    lastDate,
    nextDate: null,
    monthly: 0,
    payments: days.length,
    accountKey: latest?.accountKey ?? '',
    search: group.key.split(' ')[0] ?? group.key,
  };
  const sinceLast = dayNumber(today) - dayNumber(lastDate);
  if (days.length < 2) {
    return { subscription, active: sinceLast <= ONCE_WINDOW_DAYS };
  }
  const gaps: number[] = [];
  for (let i = 1; i < days.length; i++) {
    gaps.push(dayNumber(days[i] ?? '') - dayNumber(days[i - 1] ?? ''));
  }
  const [cadence, cycle] = cadenceFor(median(gaps));
  const recent = totals.slice(-3);
  const average = sumAmounts(recent) / recent.length;
  subscription.cadence = cadence;
  subscription.nextDate = addDays(lastDate, cycle);
  subscription.monthly = Math.round(((average * DAYS_PER_MONTH) / cycle) * 100) / 100;
  // Half a cycle late, plus a week for weekends and holidays, and it has stopped.
  return { subscription, active: sinceLast <= cycle * 1.5 + 7 };
}

function byMonthlyDescending(a: Subscription, b: Subscription): number {
  return b.monthly - a.monthly || a.name.localeCompare(b.name);
}

function byLastDateDescending(a: Subscription, b: Subscription): number {
  return b.lastDate.localeCompare(a.lastDate) || a.name.localeCompare(b.name);
}

// today: the Norwegian calendar day (YYYY-MM-DD), as bankDate gives it.
export function findSubscriptions(transactions: Transaction[], today: string): SubscriptionSummary {
  const groups = new Map<string, Group>();
  for (const transaction of transactions) {
    // Money coming in (a card being paid off, a salary) is flagged too, but isn't a cost.
    if (!transaction.recurring || !transaction.booked || transaction.amount >= 0) {
      continue;
    }
    let key = merchantKey(transaction.description);
    if (key === '') {
      key = transaction.typeText.toLowerCase();
    }
    const id = groupId(key, transaction.category);
    const group = groups.get(id) ?? { key, category: transaction.category, payments: [] };
    group.payments.push(transaction);
    groups.set(id, group);
  }
  const summary: SubscriptionSummary = { active: [], once: [], ended: [], monthlyTotal: 0 };
  for (const group of mergePrefixes(groups)) {
    const { subscription, active } = summarise(group, today);
    if (subscription.cadence === null) {
      if (active) {
        summary.once.push(subscription);
      }
    } else if (active) {
      summary.active.push(subscription);
    } else {
      summary.ended.push(subscription);
    }
  }
  summary.active.sort(byMonthlyDescending);
  summary.once.sort(byLastDateDescending);
  summary.ended.sort(byLastDateDescending);
  summary.monthlyTotal = sumAmounts(summary.active.map((s) => s.monthly));
  return summary;
}
