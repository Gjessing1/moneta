import { useEffect, useState } from 'react';
import type { Account, Overview } from '@moneta/banking/banking';
import type {
  AccountHistoryResponse,
  BalancePoint,
  HistoryResponse,
} from '@moneta/banking/snapshots';
import { getJson } from './api';
import { formatHistoryDate, formatMoney } from './format';
import { HistoryPlot } from './HistoryPlot';

async function loadBalances(key: string | undefined): Promise<BalancePoint[]> {
  if (key !== undefined) {
    const { days } = await getJson<AccountHistoryResponse>(
      `/api/snapshots?${new URLSearchParams({ accountKey: key })}`,
    );
    return days;
  }
  const { days } = await getJson<HistoryResponse>('/api/snapshots');
  return days.map(function balance(day) {
    return { date: day.date, balance: day.total };
  });
}

export function BalanceHistory({ overview }: { overview: Overview }) {
  const [accountKey, setAccountKey] = useState('');
  const accounts = overview.groups.flatMap((group) => group.accounts);
  const account = accounts.find((candidate) => candidate.key === accountKey);

  return (
    <section className="sheet balance-history" aria-labelledby="balance-history-title">
      <div className="history-header">
        <h2 id="balance-history-title">Balance history</h2>
        <select
          aria-label="Balance history account"
          value={account?.key ?? ''}
          onChange={(event) => setAccountKey(event.target.value)}
        >
          <option value="">Total balance</option>
          {accounts.map(function option(candidate) {
            return (
              <option key={candidate.key} value={candidate.key}>
                {candidate.name}
              </option>
            );
          })}
        </select>
      </div>
      <BalanceSeries key={account?.key ?? ''} overview={overview} account={account} />
    </section>
  );
}

function BalanceSeries({
  overview,
  account,
}: {
  overview: Overview;
  account: Account | undefined;
}) {
  const [days, setDays] = useState<BalancePoint[] | 'error' | null>(null);
  const key = account?.key;
  const currency = account?.currency ?? overview.currency;

  useEffect(
    function load() {
      let cancelled = false;
      loadBalances(key)
        .then(function loaded(points) {
          if (!cancelled) {
            setDays(points);
          }
        })
        .catch(function unavailable() {
          if (!cancelled) {
            setDays('error');
          }
        });
      return () => {
        cancelled = true;
      };
    },
    // A fresh overview means today's snapshot has been recorded.
    [key, overview],
  );

  if (days === 'error') {
    return <p className="quiet">Couldn&apos;t load balance history.</p>;
  }
  if (!days) {
    return <p className="quiet">Loading balance history…</p>;
  }
  const first = days[0];
  if (!first) {
    return <p className="quiet">No balances saved yet.</p>;
  }
  if (days.length === 1) {
    return (
      <p className="quiet">
        {formatHistoryDate(first.date)} · {formatMoney(first.balance)} {currency}. The chart appears
        after a second day is saved.
      </p>
    );
  }
  return <HistoryPlot days={days} currency={currency} />;
}
