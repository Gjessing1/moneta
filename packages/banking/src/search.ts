// Reading a search box query into terms and matching transactions against them. Every term
// must match. A term that can mean several things matches when any one meaning does: "15.11"
// is both an amount (15,11 kr) and a day (15 November), and "2025" is an amount, a year and
// text in a description.
//
// What a term can be:
//   words       rema, spotfy (spelling slips are forgiven when nothing matches exactly)
//   amounts     398, -398, 1 234,50, 81.46 (prefix: 398 also finds 3 980,00)
//   ranges      100-500, 100..500, 99,50-120, >500, >=500, <100, <=100 (sizes, so -500 and
//               500 alike)
//   dates       15.11, 15.11.2025, 15.11.25, 2025-11-15, 2025-11, 11.2025, nov, november,
//               nov 2025, 15. nov, 2025
//   date spans  1.11-15.11, 1.11.2025..15.11.2025, 2025-11-01..2025-11-15, 2024-2025
import type { Transaction } from './banking.js';

type Reading =
  | { kind: 'text'; needle: string; fuzzy: boolean }
  | { kind: 'amountPrefix'; digits: string }
  // Inclusive, in øre, compared with the transaction's size.
  | { kind: 'amountRange'; min: number; max: number }
  // from/to are prefixes of YYYY-MM-DD, or of MM-DD when the query named no year.
  | { kind: 'date'; from: string; to: string; withYear: boolean };

// One term from the query: matches if any of its readings does.
export type SearchTerm = Reading[];

interface DateKey {
  value: string;
  withYear: boolean;
}

const GROUP_SPACES = /[ \u00a0\u202f]/g;
const MINUS = /^[+\-−]/;

// "jan" and "januar" alike, in English and Norwegian. "mai", "okt" and "des" are the
// Norwegian spellings that differ.
const MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  januar: 1,
  feb: 2,
  february: 2,
  februar: 2,
  mar: 3,
  march: 3,
  mars: 3,
  apr: 4,
  april: 4,
  may: 5,
  mai: 5,
  jun: 6,
  june: 6,
  juni: 6,
  jul: 7,
  july: 7,
  juli: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  okt: 10,
  oktober: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
  des: 12,
  desember: 12,
};

// Lower case, accents dropped, and æ/ø spelt out, so "blabaer" finds "Blåbær" and "o" finds "ø".
export function fold(value: string): string {
  return value
    .toLocaleLowerCase('nb-NO')
    .replace(/æ/g, 'ae')
    .replace(/ø/g, 'o')
    .normalize('NFD')
    .replace(/\p{M}/gu, '');
}

// Pieces typed with spaces in them become one term: "1 234,50" (Intl puts a no-break space
// between thousands, so an amount copied from the screen keeps working), "100 - 500" and "> 500".
function joinPieces(query: string): string {
  return (
    query
      .replace(/(?<![\d.,])\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?!\d)/g, function ungroup(match) {
        return match.replace(GROUP_SPACES, '');
      })
      .replace(/(\d\.?)\s*(\.\.|[–—])\s*(?=\d)/g, '$1$2')
      // A plain dash joins only with spaces on both sides: "rema 1000 -398" is two terms.
      .replace(/(\d\.?)\s+-\s+(?=\d)/g, '$1-')
      .replace(/([<>≤≥]=?)\s+(?=\d)/g, '$1')
  );
}

function parseAmount(token: string): { digits: string; ore: number } | null {
  const digits = token.replace(MINUS, '').replace(',', '.');
  if (!/^\d+(\.\d{0,2})?$/.test(digits)) {
    return null;
  }
  return { digits, ore: Math.round(Number(digits) * 100) };
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function dateKey(year: string | undefined, month: number, day?: number): DateKey | null {
  if (month < 1 || month > 12) {
    return null;
  }
  if (day !== undefined && (day < 1 || day > 31)) {
    return null;
  }
  let value = pad(month);
  if (day !== undefined) {
    value += `-${pad(day)}`;
  }
  if (year === undefined) {
    return { value, withYear: false };
  }
  // "25" is 2025: two years of history never reach back a century.
  const fullYear = year.length === 2 ? `20${year}` : year;
  return { value: `${fullYear}-${value}`, withYear: true };
}

function parseYear(token: string): DateKey | null {
  if (/^(19|20)\d\d$/.test(token)) {
    return { value: token, withYear: true };
  }
  return null;
}

// A day or a month, written the ISO way or the Norwegian way. Not a bare year: on its own,
// "2025" is just as likely an amount, so the caller decides.
function parseDay(token: string): DateKey | null {
  const iso = /^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/.exec(token);
  if (iso) {
    return dateKey(iso[1], Number(iso[2]), iso[3] === undefined ? undefined : Number(iso[3]));
  }
  const dotted = /^(\d{1,2})[./](\d{1,2})(?:[./](\d{2}|\d{4}))?\.?$/.exec(token);
  if (dotted) {
    return dateKey(dotted[3], Number(dotted[2]), Number(dotted[1]));
  }
  const monthYear = /^(\d{1,2})[./](\d{4})$/.exec(token);
  if (monthYear) {
    return dateKey(monthYear[2], Number(monthYear[1]));
  }
  const month = MONTHS[fold(token)];
  if (month !== undefined) {
    return dateKey(undefined, month);
  }
  return null;
}

function dateSpan(from: DateKey, to: DateKey): Reading {
  let start = from;
  let end = to;
  // "1.11-15.11.2025": the end's year applies to the start too, and the other way round.
  if (start.withYear && !end.withYear) {
    end = { value: `${start.value.slice(0, 4)}-${end.value}`, withYear: true };
  } else if (!start.withYear && end.withYear) {
    start = { value: `${end.value.slice(0, 4)}-${start.value}`, withYear: true };
  }
  // Without a year, "15.12-15.01" wraps over New Year, which matchesDate handles; with one,
  // a span typed backwards is the same span.
  if (start.withYear && start.value > end.value) {
    const swap = start;
    start = end;
    end = swap;
  }
  return { kind: 'date', from: start.value, to: end.value, withYear: start.withYear };
}

function amountSpan(from: number, to: number): Reading {
  return { kind: 'amountRange', min: Math.min(from, to), max: Math.max(from, to) };
}

// "100-500" or "1.11..15.11": tried at each separator, since a date like 2025-11-01 has
// dashes of its own.
function readSpan(token: string): Reading[] {
  for (const separator of ['..', '–', '—', '-']) {
    let at = token.indexOf(separator, 1);
    while (at > 0) {
      const left = token.slice(0, at);
      const right = token.slice(at + separator.length);
      const readings: Reading[] = [];
      const fromDay = parseDay(left);
      const toDay = parseDay(right);
      // "1.10-31.10" is October, not 1,10 to 31,10 kr: spans of øre are rare, and the comma
      // ("1,10-31,10") still says amount. Two bare years stay both, since 2024-2025 kr is real.
      if (fromDay && toDay) {
        return [dateSpan(fromDay, toDay)];
      }
      const fromYear = fromDay ?? parseYear(left);
      const toYear = toDay ?? parseYear(right);
      if (fromYear && toYear) {
        readings.push(dateSpan(fromYear, toYear));
      }
      const fromAmount = parseAmount(left);
      const toAmount = parseAmount(right);
      if (fromAmount && toAmount) {
        readings.push(amountSpan(fromAmount.ore, toAmount.ore));
      }
      if (readings.length > 0) {
        return readings;
      }
      at = token.indexOf(separator, at + 1);
    }
  }
  return [];
}

function readComparison(token: string): Reading | null {
  const match = /^(>=|<=|≥|≤|>|<)(.+)$/.exec(token);
  if (!match?.[1] || !match[2]) {
    return null;
  }
  const amount = parseAmount(match[2]);
  if (!amount) {
    return null;
  }
  const operator = match[1];
  if (operator === '>') {
    return amountSpan(amount.ore + 1, Infinity);
  }
  if (operator === '>=' || operator === '≥') {
    return amountSpan(amount.ore, Infinity);
  }
  if (operator === '<') {
    return amountSpan(0, amount.ore - 1);
  }
  return amountSpan(0, amount.ore);
}

function readToken(token: string): SearchTerm {
  const comparison = readComparison(token);
  if (comparison) {
    return [comparison];
  }
  const needle = fold(token);
  const readings: Reading[] = [];
  const day = parseDay(token);
  if (day) {
    readings.push(dateSpan(day, day));
  } else {
    readings.push(...readSpan(token));
    if (readings.length > 0) {
      return readings;
    }
  }
  const amount = parseAmount(token);
  if (amount) {
    readings.push({ kind: 'amountPrefix', digits: amount.digits });
    const year = parseYear(token);
    if (year) {
      readings.push(dateSpan(year, year));
    }
  }
  // Typos are forgiven only in words: a number one digit off is a different number.
  const fuzzy = /\p{L}/u.test(needle) && needle.length >= 4;
  readings.push({ kind: 'text', needle, fuzzy });
  return readings;
}

// "15. nov 2025", "nov 2025" and "15 november" are one date, not a month plus an amount.
// Returns the date and how many tokens it used, or null.
function readWrittenDate(tokens: string[], at: number): { key: DateKey; used: number } | null {
  let index = at;
  let day: number | undefined;
  const dayMatch = /^(\d{1,2})\.?$/.exec(tokens[index] ?? '');
  if (dayMatch) {
    day = Number(dayMatch[1]);
    index += 1;
  }
  const month = MONTHS[fold(tokens[index] ?? '')];
  if (month === undefined) {
    return null;
  }
  index += 1;
  let year: string | undefined;
  if (parseYear(tokens[index] ?? '')) {
    year = tokens[index];
    index += 1;
  }
  // A month on its own is left to readToken, which also lets it match as a word.
  if (day === undefined && year === undefined) {
    return null;
  }
  const key = dateKey(year, month, day);
  if (!key) {
    return null;
  }
  return { key, used: index - at };
}

export function parseQuery(query: string): SearchTerm[] {
  const tokens = joinPieces(query)
    .split(/\s+/)
    .filter((token) => token !== '');
  const terms: SearchTerm[] = [];
  let at = 0;
  while (at < tokens.length) {
    const written = readWrittenDate(tokens, at);
    if (written) {
      terms.push([dateSpan(written.key, written.key)]);
      at += written.used;
    } else {
      terms.push(readToken(tokens[at] ?? ''));
      at += 1;
    }
  }
  return terms;
}

interface Haystack {
  text: string;
  words: string[];
}

// Folding every description again on each keystroke would be wasted work; the objects
// themselves are the cache key, so a fresh list from the bank starts clean.
const haystacks = new WeakMap<Transaction, Haystack>();

function haystackOf(transaction: Transaction): Haystack {
  let haystack = haystacks.get(transaction);
  if (!haystack) {
    const text = fold(
      [transaction.description, transaction.typeText, transaction.category ?? ''].join('\n'),
    );
    haystack = { text, words: text.split(/[^\p{L}\p{N}]+/u).filter(Boolean) };
    haystacks.set(transaction, haystack);
  }
  return haystack;
}

// Optimal string alignment: insertions, deletions, substitutions and swapped neighbours
// each cost one, which covers the usual slips on a phone keyboard.
function editDistance(a: string, b: string): number {
  const width = b.length + 1;
  const cells = new Array<number>((a.length + 1) * width).fill(0);
  for (let i = 0; i <= a.length; i++) {
    cells[i * width] = i;
  }
  for (let j = 0; j <= b.length; j++) {
    cells[j] = j;
  }
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(
        (cells[(i - 1) * width + j] ?? 0) + 1,
        (cells[i * width + j - 1] ?? 0) + 1,
        (cells[(i - 1) * width + j - 1] ?? 0) + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, (cells[(i - 2) * width + j - 2] ?? 0) + 1);
      }
      cells[i * width + j] = best;
    }
  }
  return cells[a.length * width + b.length] ?? 0;
}

// Compared with the start of each word, so a half-typed word with a slip still finds it
// ("netfl" → "netflix"). The first letter has to be right, which keeps short words from
// matching half the list.
function nearWord(needle: string, words: string[]): boolean {
  const allowed = needle.length >= 8 ? 2 : 1;
  for (const word of words) {
    if (word[0] !== needle[0]) {
      continue;
    }
    for (let length = needle.length - 1; length <= needle.length + 1; length++) {
      if (editDistance(needle, word.slice(0, length)) <= allowed) {
        return true;
      }
      if (length >= word.length) {
        break;
      }
    }
  }
  return false;
}

function matchesDate(date: string, reading: { from: string; to: string; withYear: boolean }) {
  const key = reading.withYear ? date : date.slice(5);
  const afterStart = key >= reading.from;
  const beforeEnd = key.slice(0, reading.to.length) <= reading.to;
  if (reading.from > reading.to) {
    return afterStart || beforeEnd;
  }
  return afterStart && beforeEnd;
}

function matchesReading(transaction: Transaction, reading: Reading): boolean {
  if (reading.kind === 'amountPrefix') {
    return Math.abs(transaction.amount).toFixed(2).startsWith(reading.digits);
  }
  if (reading.kind === 'amountRange') {
    const ore = Math.round(Math.abs(transaction.amount) * 100);
    return ore >= reading.min && ore <= reading.max;
  }
  if (reading.kind === 'date') {
    return matchesDate(transaction.date, reading);
  }
  const haystack = haystackOf(transaction);
  if (haystack.text.includes(reading.needle)) {
    return true;
  }
  return reading.fuzzy && nearWord(reading.needle, haystack.words);
}

export function matchesTerms(transaction: Transaction, terms: SearchTerm[]): boolean {
  for (const term of terms) {
    let matched = false;
    for (const reading of term) {
      if (matchesReading(transaction, reading)) {
        matched = true;
        break;
      }
    }
    if (!matched) {
      return false;
    }
  }
  return true;
}

// Close spellings are a fallback: "rema" shouldn't also bring up every "Remi" when Rema is
// right there. A word only matches loosely when nothing in the list contains it as typed.
export function preferExact(terms: SearchTerm[], transactions: Transaction[]): SearchTerm[] {
  const result: SearchTerm[] = [];
  for (const term of terms) {
    const readings: Reading[] = [];
    for (const reading of term) {
      if (
        reading.kind === 'text' &&
        reading.fuzzy &&
        containedAnywhere(reading.needle, transactions)
      ) {
        readings.push({ ...reading, fuzzy: false });
      } else {
        readings.push(reading);
      }
    }
    result.push(readings);
  }
  return result;
}

function containedAnywhere(needle: string, transactions: Transaction[]): boolean {
  for (const transaction of transactions) {
    if (haystackOf(transaction).text.includes(needle)) {
      return true;
    }
  }
  return false;
}
