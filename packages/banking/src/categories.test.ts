import { describe, expect, it } from 'vitest';
import { categoryForBank, categoryForMcc } from './categories.js';

describe('categoryForMcc', () => {
  it('lets single codes win over the range around them', () => {
    expect(categoryForMcc('5411')).toBe('Groceries');
    expect(categoryForMcc('5812')).toBe('Eating out');
    expect(categoryForMcc('5542')).toBe('Car and fuel');
    expect(categoryForMcc('4121')).toBe('Transport');
    expect(categoryForMcc('3005')).toBe('Travel');
    expect(categoryForMcc('5651')).toBe('Shopping');
    expect(categoryForMcc(7372)).toBe('Digital');
  });

  it('calls a known code with no group Other, and junk null', () => {
    expect(categoryForMcc('6011')).toBe('Other');
    expect(categoryForMcc('-2')).toBeNull();
    expect(categoryForMcc(undefined)).toBeNull();
    expect(categoryForMcc('54111')).toBeNull();
  });
});

describe('categoryForBank', () => {
  function bank(main: string, sub = '') {
    return { main, sub, confidence: 90 };
  }

  it('maps the main category, with subcategories that belong elsewhere winning', () => {
    expect(categoryForBank(bank('dagligvarer', 'dagligvarer'))).toBe('Groceries');
    expect(categoryForBank(bank('sparing', 'sparing'))).toBe('Savings');
    expect(categoryForBank(bank('bil_og_transport', 'drivstoff'))).toBe('Car and fuel');
    expect(categoryForBank(bank('bil_og_transport', 'kollektivtransport'))).toBe('Transport');
    expect(categoryForBank(bank('diverse', 'vennebetaling'))).toBe('Transfers');
    expect(categoryForBank(bank('diverse', 'renter_innskudd'))).toBe('Income');
    expect(categoryForBank(bank('diverse', 'something_new'))).toBe('Other');
  });

  it('gives null for uncategorised, unknown or missing, so the MCC can decide', () => {
    expect(categoryForBank(bank('ukategorisert', 'annet'))).toBeNull();
    expect(categoryForBank(bank('a_new_main'))).toBeNull();
    expect(categoryForBank(null)).toBeNull();
  });
});
