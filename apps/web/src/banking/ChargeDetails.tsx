import type { Transaction } from '@moneta/banking/banking';
import { formatAmount, formatDayLong } from '@moneta/core/format';

export function ChargeDetails({
  transaction,
  accountName,
}: {
  transaction: Transaction;
  accountName: string | undefined;
}) {
  const { description, typeText, category, booked, recurring, details } = transaction;
  const originalAmount = details?.originalAmount;
  const fields = [
    ['Account', accountName || details?.accountName],
    ['Status', booked ? 'Booked' : 'Pending'],
    ['Type', typeText],
    ['Category', category],
    ['Recurring', recurring ? 'Yes' : ''],
    ['Value date', details?.interestDate && formatDayLong(details.interestDate)],
    ['Recipient', details?.counterpartyName],
    ['Recipient account', details?.counterpartyAccount],
    ['KID', details?.kid],
    ['Payment message', details?.message],
    ['Payment reference', details?.reference],
    ['Bank description', details?.bankDescription !== description ? details?.bankDescription : ''],
    [
      'Original amount',
      originalAmount &&
        formatAmount(Math.round(originalAmount.amount * 100), originalAmount.currency),
    ],
  ];

  return (
    <section className="sheet charge-panel charge-details" aria-labelledby="charge-details-title">
      <h2 id="charge-details-title" className="page-title">
        Transaction details
      </h2>
      <dl className="breakdown">
        {fields.map(function field([label, value]) {
          if (!value) return null;
          return (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
