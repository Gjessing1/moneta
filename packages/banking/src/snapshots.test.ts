import { describe, expect, it } from 'vitest';
import { buildOverview, type Account } from './banking.js';
import { historyPoints, parseSnapshot, snapshotFromOverview, type Snapshot } from './snapshots.js';

function account(key: string, kind: Account['kind'], balance: number): Account {
  return {
    key,
    name: `Account ${key}`,
    accountNumber: '12345678901',
    kind,
    currency: 'NOK',
    balance,
    availableBalance: balance,
    isDefaultPayment: false,
    creditLimit: kind === 'credit' ? 35000 : null,
    canTransferFrom: kind !== 'credit',
    canTransferTo: kind !== 'credit',
  };
}

describe('snapshotFromOverview', () => {
  it('keeps the totals and every account, dated in Norway', () => {
    const overview = buildOverview([
      account('a', 'spending', 1000.5),
      account('b', 'credit', -200.25),
      account('c', 'savings', 5000),
    ]);
    // 23:30 UTC is already the next day in Oslo.
    const snapshot = snapshotFromOverview(overview, new Date('2026-11-18T23:30:00Z'));
    expect(snapshot.date).toBe('2026-11-19');
    expect(snapshot.takenAt).toBe('2026-11-18T23:30:00.000Z');
    expect(snapshot.total).toBe(5800.25);
    expect(snapshot.held).toBe(6000.5);
    expect(snapshot.owed).toBe(200.25);
    expect(snapshot.accounts).toHaveLength(3);
    expect(snapshot.accounts[0]).toEqual({
      key: 'a',
      name: 'Account a',
      kind: 'spending',
      currency: 'NOK',
      balance: 1000.5,
    });
  });
});

describe('parseSnapshot', () => {
  const good: Snapshot = {
    date: '2026-11-18',
    takenAt: '2026-11-18T12:00:00.000Z',
    total: 1,
    held: 1,
    owed: 0,
    currency: 'NOK',
    accounts: [],
  };

  it('accepts a snapshot it wrote', () => {
    expect(parseSnapshot(JSON.parse(JSON.stringify(good)))).toEqual(good);
  });

  it('skips anything without a date or totals', () => {
    expect(parseSnapshot(null)).toBeNull();
    expect(parseSnapshot({ ...good, date: '18.11.2026' })).toBeNull();
    expect(parseSnapshot({ ...good, total: 'lots' })).toBeNull();
    expect(parseSnapshot({ ...good, accounts: undefined })).toBeNull();
  });
});

describe('historyPoints', () => {
  it('lists the days oldest first', () => {
    const base = { takenAt: '', held: 0, owed: 0, currency: 'NOK', accounts: [] };
    const points = historyPoints([
      { ...base, date: '2026-11-19', total: 2 },
      { ...base, date: '2026-11-17', total: 1 },
    ]);
    expect(points.map((point) => point.date)).toEqual(['2026-11-17', '2026-11-19']);
  });
});
