// Saldo's categories. Most transactions get theirs from the bank's own classification
// (/transactions/classified), mapped below. Card purchases the bank leaves uncategorised
// fall back to the merchant category code (MCC, ISO 18245): the bank sends the code on
// card purchases only, plus a "mccGroup" that is cut off at twelve characters
// ("GROCERY STOR"), so that grouping is done here too.

export type Category =
  | 'Groceries'
  | 'Eating out'
  | 'Shopping'
  | 'Digital'
  | 'Transport'
  | 'Car and fuel'
  | 'Travel'
  | 'Home'
  | 'Health'
  | 'Leisure'
  | 'Bills'
  | 'Services'
  | 'Savings'
  | 'Loans'
  | 'Income'
  | 'Transfers'
  | 'Other';

// Single codes that sit inside a range belonging to something else, so they win.
const EXACT: Record<number, Category> = {
  4111: 'Transport',
  4112: 'Transport',
  4121: 'Transport',
  4131: 'Transport',
  4784: 'Transport',
  4789: 'Transport',
  7523: 'Transport',
  4411: 'Travel',
  4511: 'Travel',
  4722: 'Travel',
  7011: 'Travel',
  7012: 'Travel',
  4812: 'Bills',
  4814: 'Bills',
  4816: 'Bills',
  4899: 'Bills',
  4900: 'Bills',
  5122: 'Health',
  5912: 'Health',
  5975: 'Health',
  5976: 'Health',
  5172: 'Car and fuel',
  5983: 'Car and fuel',
  5734: 'Digital',
  5735: 'Digital',
  7372: 'Digital',
  5411: 'Groceries',
  5422: 'Groceries',
  5441: 'Groceries',
  5451: 'Groceries',
  5462: 'Groceries',
  5499: 'Groceries',
};

// [first, last, category], checked in order after EXACT.
const RANGES: [number, number, Category][] = [
  [1500, 1799, 'Home'],
  [3000, 3299, 'Travel'],
  [3351, 3441, 'Travel'],
  [3501, 3999, 'Travel'],
  [4000, 4799, 'Transport'],
  [5200, 5299, 'Home'],
  [5500, 5599, 'Car and fuel'],
  [5700, 5719, 'Home'],
  [5811, 5814, 'Eating out'],
  [5815, 5818, 'Digital'],
  [5000, 5999, 'Shopping'],
  [7210, 7299, 'Services'],
  [7300, 7399, 'Services'],
  [7500, 7549, 'Car and fuel'],
  [7800, 7999, 'Leisure'],
  [8000, 8099, 'Health'],
  [8200, 8299, 'Services'],
];

export function categoryForMcc(mcc: unknown): Category | null {
  let code = Number.NaN;
  if (typeof mcc === 'string' && /^\d{4}$/.test(mcc)) {
    code = Number(mcc);
  } else if (typeof mcc === 'number' && Number.isInteger(mcc)) {
    code = mcc;
  }
  if (Number.isNaN(code)) {
    return null;
  }
  const exact = EXACT[code];
  if (exact) {
    return exact;
  }
  for (const [first, last, category] of RANGES) {
    if (code >= first && code <= last) {
      return category;
    }
  }
  return 'Other';
}

// The bank's main categories (the `main` id; its Norwegian label in brackets). Seen live
// 2026-11-18 across two years of one customer's accounts; the spec doesn't list them.
const BANK_MAIN: Record<string, Category> = {
  dagligvarer: 'Groceries', // Dagligvarer
  kafe_og_restaurant: 'Eating out', // Kafe og restaurant
  klaer_og_utstyr: 'Shopping', // Klær og utstyr
  barn: 'Shopping', // Barn
  medier_og_underholdning: 'Digital', // Medier og underholdning
  bil_og_transport: 'Car and fuel', // Transport og bil
  reise: 'Travel', // Reise
  hjem_og_hage: 'Home', // Hjem og hage
  faste_boutgifter: 'Bills', // Faste boutgifter
  forsikring: 'Bills', // Forsikring
  helse_og_velvaere: 'Health', // Helse og velvære
  hobby_og_fritid: 'Leisure', // Hobby og fritid
  sparing: 'Savings', // Sparing
  annet_lan_og_gjeld: 'Loans', // Annet lån og gjeld
  innskudd: 'Income', // Inntekter
  diverse: 'Other', // Diverse
};

// Subcategories that belong somewhere other than their main category.
const BANK_SUB: Record<string, Category> = {
  kollektivtransport: 'Transport',
  taxi: 'Transport',
  bokhandler: 'Shopping',
  nettjenester: 'Digital',
  digital_markedsplass: 'Shopping',
  overforing: 'Transfers',
  vennebetaling: 'Transfers',
  kredittkort: 'Transfers',
  minibank: 'Transfers',
  betaling: 'Transfers',
  renter_innskudd: 'Income',
  renter_og_gebyrer: 'Bills',
  skatt: 'Bills',
  kurs_utdanning: 'Services',
  medlemskap_veldedighet: 'Leisure',
};

export interface BankCategory {
  main: string;
  sub: string;
  // 0–100. A split purchase can carry several categories; the most confident one wins.
  confidence: number;
}

// null for "ukategorisert" and for main categories the bank adds later, so the caller
// can fall back to the MCC.
export function categoryForBank(category: BankCategory | null): Category | null {
  if (category === null) {
    return null;
  }
  const bySub = BANK_SUB[category.sub];
  if (bySub) {
    return bySub;
  }
  return BANK_MAIN[category.main] ?? null;
}
