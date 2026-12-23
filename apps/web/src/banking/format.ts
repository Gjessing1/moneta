// Rendering only: amounts and dates arrive as numbers and YYYY-MM-DD strings from core.
const money = new Intl.NumberFormat('nb-NO', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatMoney(amount: number): string {
  return money.format(amount);
}

// Incoming money gets an explicit plus; outgoing keeps the minus Intl gives it.
export function formatSigned(amount: number): string {
  if (amount > 0) {
    return `+${money.format(amount)}`;
  }
  return money.format(amount);
}

// The total is set as large kroner with small øre, so it splits at the decimal comma.
export function splitMoney(amount: number): { whole: string; fraction: string } {
  let whole = '';
  let fraction = '';
  let seenDecimal = false;
  for (const part of money.formatToParts(amount)) {
    if (part.type === 'decimal') {
      seenDecimal = true;
      fraction += part.value;
    } else if (seenDecimal) {
      fraction += part.value;
    } else {
      whole += part.value;
    }
  }
  return { whole, fraction };
}

// Norwegian account numbers are read as 1234.56.78901.
export function formatAccountNumber(value: string): string {
  if (/^\d{11}$/.test(value)) {
    return `${value.slice(0, 4)}.${value.slice(4, 6)}.${value.slice(6)}`;
  }
  return value;
}

function isoDay(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const dayFormat = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});
const dayFormatWithYear = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

export function formatDay(day: string, today = new Date()): string {
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (day === isoDay(today)) {
    return 'Today';
  }
  if (day === isoDay(yesterday)) {
    return 'Yesterday';
  }
  // Noon avoids the date shifting across a time zone boundary when parsed.
  const date = new Date(`${day}T12:00:00`);
  if (date.getFullYear() === today.getFullYear()) {
    return dayFormat.format(date);
  }
  return dayFormatWithYear.format(date);
}

export function formatTime(iso: string | null): string {
  if (!iso) {
    return '';
  }
  return new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
}

export function formatDate(iso: string | null): string {
  if (!iso) {
    return '';
  }
  return new Date(iso).toLocaleDateString('en-GB', { dateStyle: 'medium' });
}

export function formatHistoryDate(day: string): string {
  return formatDate(`${day}T12:00:00`);
}

const monthFormat = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' });
const shortMonthFormat = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric' });

// month is YYYY-MM.
export function formatMonth(month: string, style: 'long' | 'short' = 'long'): string {
  const date = new Date(`${month}-15T12:00:00`);
  if (style === 'short') {
    return shortMonthFormat.format(date);
  }
  return monthFormat.format(date);
}

export function formatCount(count: number, one: string, many: string): string {
  if (count === 1) {
    return `1 ${one}`;
  }
  return `${count} ${many}`;
}
