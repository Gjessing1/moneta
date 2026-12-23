import { Link } from '../router';
import { chargeRoute } from './route';
import type { Transaction } from '@moneta/banking/banking';
import { groupByMonth } from '@moneta/banking/filters';
import { formatDay, formatMoney, formatMonth, formatSigned } from './format';

function Row({
  transaction: t,
  accountName,
  receipt,
}: {
  transaction: Transaction;
  accountName: string;
  receipt: string;
}) {
  // A card purchase's type is always just "Kredittkort", so its category says more.
  let secondary = t.typeText;
  if (t.category !== null) {
    secondary = t.category;
  }
  if (accountName !== '') {
    secondary = secondary === '' ? accountName : `${secondary} · ${accountName}`;
  }
  const content = (
    <>
      <span className="transaction-text">
        <span className="transaction-name">{t.description || t.typeText || 'No description'}</span>
        <span className="transaction-type">
          {!t.booked && <span className="badge">Pending</span>}
          {secondary}
        </span>
      </span>
      <span className={t.amount > 0 ? 'amount incoming' : 'amount'}>{formatSigned(t.amount)}</span>
    </>
  );
  return (
    <li className={t.booked ? 'transaction' : 'transaction pending'}>
      {t.booked && t.amount < 0 && t.id && t.accountKey && !t.idIsTemporary ? (
        <Link to={chargeRoute({ accountKey: t.accountKey, transactionId: t.id }, receipt)}>
          {content}
        </Link>
      ) : (
        <div>{content}</div>
      )}
    </li>
  );
}

interface Props {
  transactions: Transaction[];
  receipt?: string;
  // Shown on each row when the list mixes accounts; leave it out on one account's own page.
  accountNames?: Map<string, string>;
}

export function TransactionList({ transactions, accountNames, receipt = '' }: Props) {
  return (
    <>
      {groupByMonth(transactions).map(function month(entry) {
        return (
          <section key={entry.month} className="month" aria-label={formatMonth(entry.month)}>
            <h2 className="month-head">
              <span>{formatMonth(entry.month)}</span>
              <span className="month-totals">
                {entry.summary.moneyIn > 0 && (
                  <span className="amount incoming">+{formatMoney(entry.summary.moneyIn)}</span>
                )}
                {entry.summary.moneyOut > 0 && (
                  <span className="amount">−{formatMoney(entry.summary.moneyOut)}</span>
                )}
              </span>
            </h2>
            <div className="sheet">
              {entry.days.map(function day(dayEntry) {
                return (
                  <section
                    key={dayEntry.date}
                    className="day"
                    aria-label={formatDay(dayEntry.date)}
                  >
                    <h3 className="day-head">{formatDay(dayEntry.date)}</h3>
                    <ul className="transactions">
                      {dayEntry.transactions.map(function row(t) {
                        return (
                          <Row
                            key={`${t.accountKey}/${t.id}`}
                            transaction={t}
                            receipt={receipt}
                            accountName={accountNames?.get(t.accountKey) ?? ''}
                          />
                        );
                      })}
                    </ul>
                  </section>
                );
              })}
            </div>
          </section>
        );
      })}
    </>
  );
}
