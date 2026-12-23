// Daily balance snapshots. The bank only ever answers with today's balances, so history
// exists only if Saldo writes it down. One snapshot per Norwegian calendar day; a later one
// the same day replaces the earlier, so each day keeps its latest balances.
import { bankDate, type AccountKind, type Overview } from './banking.js';

export interface SnapshotAccount {
  key: string;
  name: string;
  kind: AccountKind;
  currency: string;
  balance: number;
}

export interface Snapshot {
  // Calendar date in Norway (YYYY-MM-DD).
  date: string;
  // ISO 8601, UTC.
  takenAt: string;
  total: number;
  held: number;
  owed: number;
  currency: string;
  accounts: SnapshotAccount[];
}

export interface HistoryPoint {
  date: string;
  total: number;
  held: number;
  owed: number;
}

export interface HistoryResponse {
  days: HistoryPoint[];
}

export interface BalancePoint {
  date: string;
  balance: number;
}

export interface AccountHistoryResponse {
  days: BalancePoint[];
}

export function snapshotFromOverview(overview: Overview, now: Date): Snapshot {
  const accounts: SnapshotAccount[] = [];
  for (const group of overview.groups) {
    for (const account of group.accounts) {
      accounts.push({
        key: account.key,
        name: account.name,
        kind: account.kind,
        currency: account.currency,
        balance: account.balance,
      });
    }
  }
  return {
    date: bankDate(now.getTime()),
    takenAt: now.toISOString(),
    total: overview.total,
    held: overview.held,
    owed: overview.owed,
    currency: overview.currency,
    accounts,
  };
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

// A snapshot file read back from disk: anything that doesn't have the totals is skipped
// rather than breaking the whole history.
export function parseSnapshot(value: unknown): Snapshot | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const fields = value as Record<string, unknown>;
  if (
    typeof fields.date !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(fields.date) ||
    !Number.isFinite(Date.parse(fields.date)) ||
    typeof fields.takenAt !== 'string' ||
    !isNumber(fields.total) ||
    !isNumber(fields.held) ||
    !isNumber(fields.owed) ||
    !Array.isArray(fields.accounts)
  ) {
    return null;
  }
  return value as Snapshot;
}

function byDate(a: { date: string }, b: { date: string }): number {
  return a.date.localeCompare(b.date);
}

// Oldest first, which is the order a chart draws in.
export function historyPoints(snapshots: Snapshot[]): HistoryPoint[] {
  const points: HistoryPoint[] = [];
  for (const snapshot of snapshots) {
    points.push({
      date: snapshot.date,
      total: snapshot.total,
      held: snapshot.held,
      owed: snapshot.owed,
    });
  }
  points.sort(byDate);
  return points;
}

export function accountHistoryPoints(snapshots: Snapshot[], accountKey: string): BalancePoint[] {
  const points: BalancePoint[] = [];
  for (const snapshot of snapshots) {
    const account = snapshot.accounts.find(function matches(candidate) {
      return candidate?.key === accountKey;
    });
    if (account && isNumber(account.balance)) {
      points.push({ date: snapshot.date, balance: account.balance });
    }
  }
  points.sort(byDate);
  return points;
}
