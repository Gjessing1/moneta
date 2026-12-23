import { describe, expect, it } from 'vitest';
import type { Transaction } from './banking.js';
import { filterTransactions, NO_FILTER } from './filters.js';
import { fold, parseQuery } from './search.js';

function tx(description: string, date: string, amount: number, category: string | null = null) {
  return {
    id: `${description}-${date}`,
    accountKey: 'k',
    date,
    description,
    typeText: 'Kredittkort',
    amount,
    currency: 'NOK',
    booked: true,
    category,
    recurring: false,
  } as Transaction;
}

const TODAY = '2026-11-18';
const LIST: Transaction[] = [
  tx('Spotify AB', '2026-11-15', -129),
  tx('Rema 1000 Torget', '2026-11-02', -2025),
  tx('Remi Hansen', '2026-10-30', 500),
  tx('Blåbærkompaniet', '2026-01-10', -99.5),
  tx('Netflix.com', '2025-11-15', -149),
  tx('Kiwi Bryn', '2025-12-24', -1234.5, 'Groceries'),
  tx('Lønn', '2025-01-01', 42000),
];

function search(query: string): string[] {
  return filterTransactions(LIST, { ...NO_FILTER, query }, TODAY).map(function name(t) {
    return `${t.description} ${t.date}`;
  });
}

describe('words', () => {
  it('finds words in any case and needs every word to match', () => {
    expect(search('REMA torget')).toEqual(['Rema 1000 Torget 2026-11-02']);
    expect(search('rema kiwi')).toEqual([]);
  });

  it('forgives a slip when nothing matches as typed', () => {
    expect(search('spotfy')).toEqual(['Spotify AB 2026-11-15']);
    expect(search('netlfix')).toEqual(['Netflix.com 2025-11-15']);
    expect(search('netfl')).toEqual(['Netflix.com 2025-11-15']);
  });

  it('prefers exact matches over close ones', () => {
    expect(search('rema')).toEqual(['Rema 1000 Torget 2026-11-02']);
  });

  it('needs the first letter right, and forgives nothing under four letters', () => {
    expect(search('xpotify')).toEqual([]);
    expect(search('kiwo')).toEqual(['Kiwi Bryn 2025-12-24']);
    expect(search('kiq')).toEqual([]);
  });

  it('ignores accents and spells out æ and ø', () => {
    expect(fold('Blåbær Lønn')).toBe('blabaer lonn');
    expect(search('blabaer')).toEqual(['Blåbærkompaniet 2026-01-10']);
    expect(search('lonn')).toEqual(['Lønn 2025-01-01']);
  });
});

describe('amounts', () => {
  it('matches the start of an amount in Norwegian or plain notation, either sign', () => {
    expect(search('129')).toEqual(['Spotify AB 2026-11-15']);
    expect(search('-149')).toEqual(['Netflix.com 2025-11-15']);
    expect(search('1 234,5')).toEqual(['Kiwi Bryn 2025-12-24']);
    expect(search('99.50')).toEqual(['Blåbærkompaniet 2026-01-10']);
  });

  it('also finds a number in the text', () => {
    expect(search('1000')).toEqual(['Rema 1000 Torget 2026-11-02']);
  });

  it('takes ranges and comparisons by size', () => {
    expect(search('100-150')).toEqual(['Spotify AB 2026-11-15', 'Netflix.com 2025-11-15']);
    expect(search('100 - 150')).toEqual(search('100..150'));
    expect(search('150-100')).toEqual(search('100-150'));
    expect(search('>2025')).toEqual(['Lønn 2025-01-01']);
    expect(search('>=2025')).toEqual(['Rema 1000 Torget 2026-11-02', 'Lønn 2025-01-01']);
    expect(search('< 129')).toEqual(['Blåbærkompaniet 2026-01-10']);
    expect(search('<=129')).toEqual(['Spotify AB 2026-11-15', 'Blåbærkompaniet 2026-01-10']);
  });

  it('reads dotted spans as dates and comma spans as amounts', () => {
    expect(search('1.10-31.10')).toEqual(['Remi Hansen 2026-10-30']);
    expect(search('99,10-99,90')).toEqual(['Blåbærkompaniet 2026-01-10']);
  });

  it('combines a range with words', () => {
    expect(search('rem >1000')).toEqual(['Rema 1000 Torget 2026-11-02']);
  });

  it('keeps a minus after a word as a sign, not a range', () => {
    expect(parseQuery('rema 1000 -398')).toHaveLength(3);
  });
});

describe('dates', () => {
  it('finds a year as a year, an amount or text', () => {
    expect(search('2025')).toEqual([
      'Rema 1000 Torget 2026-11-02',
      'Netflix.com 2025-11-15',
      'Kiwi Bryn 2025-12-24',
      'Lønn 2025-01-01',
    ]);
  });

  it('finds a day with or without its year, in Norwegian or ISO form', () => {
    expect(search('15.11')).toEqual(['Spotify AB 2026-11-15', 'Netflix.com 2025-11-15']);
    expect(search('15.11.2025')).toEqual(['Netflix.com 2025-11-15']);
    expect(search('15.11.25')).toEqual(['Netflix.com 2025-11-15']);
    expect(search('2025-11-15')).toEqual(['Netflix.com 2025-11-15']);
    expect(search('24/12')).toEqual(['Kiwi Bryn 2025-12-24']);
  });

  it('finds a month by name or number', () => {
    expect(search('november')).toEqual([
      'Spotify AB 2026-11-15',
      'Rema 1000 Torget 2026-11-02',
      'Netflix.com 2025-11-15',
    ]);
    expect(search('nov 2025')).toEqual(['Netflix.com 2025-11-15']);
    expect(search('15. november')).toEqual(['Spotify AB 2026-11-15', 'Netflix.com 2025-11-15']);
    expect(search('15 nov 2026')).toEqual(['Spotify AB 2026-11-15']);
    expect(search('2 nov 2026')).toEqual(['Rema 1000 Torget 2026-11-02']);
    expect(search('des')).toEqual(['Kiwi Bryn 2025-12-24']);
    expect(search('2026-11')).toEqual(['Spotify AB 2026-11-15', 'Rema 1000 Torget 2026-11-02']);
    expect(search('11.2025')).toEqual(['Netflix.com 2025-11-15']);
  });

  it('takes spans of days, months and years', () => {
    expect(search('1.11-15.11')).toEqual([
      'Spotify AB 2026-11-15',
      'Rema 1000 Torget 2026-11-02',
      'Netflix.com 2025-11-15',
    ]);
    expect(search('1.11-14.11.2026')).toEqual(['Rema 1000 Torget 2026-11-02']);
    expect(search('2025-12-01..2026-01-31')).toEqual([
      'Blåbærkompaniet 2026-01-10',
      'Kiwi Bryn 2025-12-24',
    ]);
    expect(search('20.12-15.01')).toEqual([
      'Blåbærkompaniet 2026-01-10',
      'Kiwi Bryn 2025-12-24',
      'Lønn 2025-01-01',
    ]);
    expect(search('okt-nov')).toEqual([
      'Spotify AB 2026-11-15',
      'Rema 1000 Torget 2026-11-02',
      'Remi Hansen 2026-10-30',
      'Netflix.com 2025-11-15',
    ]);
    expect(search('2026..2026')).toEqual([
      'Spotify AB 2026-11-15',
      'Rema 1000 Torget 2026-11-02',
      'Remi Hansen 2026-10-30',
      'Blåbærkompaniet 2026-01-10',
    ]);
  });

  it('combines a date with words and amounts', () => {
    expect(search('netflix 2025')).toEqual(['Netflix.com 2025-11-15']);
    expect(search('15.11 <140')).toEqual(['Spotify AB 2026-11-15']);
  });
});
