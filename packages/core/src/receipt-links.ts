import { isCalendarDate } from './document.js';

export interface ChargeKey {
  accountKey: string;
  transactionId: string;
}

export interface Charge extends ChargeKey {
  description: string;
  date: string;
  amountMinor: number;
  currency: string;
}

export interface ReceiptLink {
  documentId: string;
  documentTitle: string;
  charge: Charge;
}

export function validLinkKey(value: unknown): value is string {
  return (
    typeof value === 'string' && value.length > 0 && value.length <= 256 && !value.includes('\0')
  );
}

export function isCharge(value: unknown): value is Charge {
  if (!value || typeof value !== 'object') return false;
  const charge = value as Partial<Charge>;
  return (
    validLinkKey(charge.accountKey) &&
    validLinkKey(charge.transactionId) &&
    typeof charge.description === 'string' &&
    charge.description.length > 0 &&
    charge.description.length <= 500 &&
    typeof charge.date === 'string' &&
    isCalendarDate(charge.date) &&
    typeof charge.amountMinor === 'number' &&
    charge.amountMinor < 0 &&
    Number.isSafeInteger(charge.amountMinor) &&
    typeof charge.currency === 'string' &&
    /^[A-Z]{3}$/.test(charge.currency)
  );
}
