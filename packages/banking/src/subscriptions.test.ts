import { describe, expect, it } from 'vitest';
import type { Transaction } from './banking.js';
import { findSubscriptions, merchantKey } from './subscriptions.js';

const TODAY = '2026-11-18';

function payment(date: string, amount: number, extra: Partial<Transaction> = {}): Transaction {
  return {
    id: `${date}${amount}`,
    accountKey: 'k',
    date,
    description: 'VIKEN FIBER AS',
    typeText: 'eFaktura',
    amount,
    currency: 'NOK',
    booked: true,
    category: 'Bills',
    recurring: true,
    ...extra,
  };
}

describe('merchantKey', () => {
  it('drops the city, references with digits, months and company suffixes', () => {
    expect(merchantKey('Netflix.com, Los Gatos, NETHERLANDS')).toBe('netflix');
    expect(merchantKey('Spotify P405B084C8')).toBe('spotify');
    expect(merchantKey('Terminbeløp okt.')).toBe('terminbeløp');
    expect(merchantKey('Sparebank 1 Forvaltning AS')).toBe('sparebank forvaltning');
    expect(merchantKey('Til :')).toBe('');
  });
});

describe('findSubscriptions', () => {
  it('finds a monthly one, its next date and its cost per month', () => {
    const summary = findSubscriptions(
      [
        payment('2026-11-01', -899),
        payment('2026-10-01', -869),
        payment('2026-09-01', -869),
        payment('2026-08-01', -869),
      ],
      TODAY,
    );
    expect(summary.active).toEqual([
      {
        name: 'VIKEN FIBER AS',
        category: 'Bills',
        cadence: 'monthly',
        lastAmount: 899,
        lastDate: '2026-11-01',
        nextDate: '2026-12-01',
        monthly: 879,
        payments: 4,
        accountKey: 'k',
        search: 'viken',
      },
    ]);
    expect(summary.monthlyTotal).toBe(879);
  });

  it('turns a quarterly payment into a monthly cost, and adds up same-day payments', () => {
    const loan = { description: 'Statens Lånekasse', category: 'Loans' as const };
    const summary = findSubscriptions(
      [
        payment('2026-10-01', -2000, loan),
        payment('2026-10-01', -1000, loan),
        payment('2026-07-01', -3000, loan),
        payment('2026-04-01', -3000, loan),
      ],
      TODAY,
    );
    expect(summary.active[0]).toMatchObject({
      cadence: 'quarterly',
      lastAmount: 3000,
      monthly: 1000,
    });
  });

  it('calls a payment overdue by more than half a cycle ended', () => {
    const spotify = { description: 'SpotifySE', category: 'Digital' as const };
    const summary = findSubscriptions(
      [payment('2026-03-15', -139, spotify), payment('2026-02-15', -139, spotify)],
      TODAY,
    );
    expect(summary.active).toEqual([]);
    expect(summary.ended.map((s) => s.name)).toEqual(['SpotifySE']);
    expect(summary.monthlyTotal).toBe(0);
  });

  it('merges a merchant whose name grows a suffix, within the same category', () => {
    const summary = findSubscriptions(
      [
        payment('2026-11-14', -139, { description: 'Spotify P405B084C8', category: 'Digital' }),
        payment('2026-10-14', -139, { description: 'SpotifySE', category: 'Digital' }),
        payment('2026-10-14', -50, { description: 'Spotifyshop', category: 'Shopping' }),
      ],
      TODAY,
    );
    expect(summary.active.map((s) => [s.name, s.payments])).toEqual([['Spotify P405B084C8', 2]]);
  });

  it('keeps single payments from the last year apart, without a monthly cost', () => {
    const summary = findSubscriptions(
      [
        payment('2025-11-29', -1540, { description: 'Den Norske Turistforening' }),
        payment('2024-12-09', -835, { description: 'Universitetet i Sørøst-Norge' }),
      ],
      TODAY,
    );
    expect(summary.once).toEqual([
      expect.objectContaining({ name: 'Den Norske Turistforening', cadence: null, monthly: 0 }),
    ]);
    expect(summary.active).toEqual([]);
  });

  it('ignores unflagged, pending and incoming payments, and names filler by its type', () => {
    const summary = findSubscriptions(
      [
        payment('2026-11-01', -100, { recurring: false }),
        payment('2026-11-17', -100, { booked: false }),
        payment('2026-11-01', 2000, { description: 'Innbetaling' }),
        payment('2026-11-01', -11529, { description: 'Til :', typeText: 'Lån', category: 'Loans' }),
        payment('2026-10-01', -11529, { description: 'Til :', typeText: 'Lån', category: 'Loans' }),
      ],
      TODAY,
    );
    expect(summary.active.map((s) => [s.name, s.search])).toEqual([['Lån', 'lån']]);
    expect(summary.once).toEqual([]);
  });
});
