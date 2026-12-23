import { useEffect, useState } from 'react';
import type { Account, SavingsDetails } from '@moneta/banking/banking';
import { getJson } from './api';
import { formatMoney } from './format';

const percent = new Intl.NumberFormat('nb-NO', { style: 'percent', maximumFractionDigits: 4 });

export function SavingsInterest({
  account,
  reloadToken,
}: {
  account: Account;
  reloadToken: number;
}) {
  const [details, setDetails] = useState<SavingsDetails | 'error' | null>(null);

  useEffect(
    function load() {
      let cancelled = false;
      getJson<SavingsDetails>(`/api/accounts/${encodeURIComponent(account.key)}/details`)
        .then(function loaded(response) {
          if (!cancelled) {
            setDetails(response);
          }
        })
        .catch(function unavailable() {
          if (!cancelled) {
            setDetails('error');
          }
        });
      return () => {
        cancelled = true;
      };
    },
    [account.key, reloadToken],
  );

  if (details === 'error') {
    return <p className="quiet">Couldn&apos;t load savings interest.</p>;
  }
  if (!details) {
    return <p className="quiet">Loading savings interest…</p>;
  }

  const { interestRate, hasTieredRate, accruedInterest } = details;
  return (
    <dl className="breakdown savings-interest">
      <div>
        <dt>{hasTieredRate ? 'Interest rate (first tier)' : 'Interest rate'}</dt>
        <dd className="amount">
          {interestRate === null ? 'Unavailable' : percent.format(interestRate / 100)}
        </dd>
      </div>
      <div>
        <dt>Interest accrued</dt>
        <dd className="amount">
          {accruedInterest === null
            ? 'Unavailable'
            : `${formatMoney(accruedInterest)} ${account.currency}`}
        </dd>
      </div>
    </dl>
  );
}
