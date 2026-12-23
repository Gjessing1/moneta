import { useMemo, useState } from 'react';
import type { Transaction } from '@moneta/banking/banking';
import { findSimilarTransactions } from '@moneta/banking/filters';
import { TransactionList } from './TransactionList';
import { useTransactions } from './useTransactions';

type Source = Pick<Transaction, 'accountKey' | 'id' | 'description'>;

interface Props {
  source: Source;
  accountNames: Map<string, string> | undefined;
  receipt: string;
  reloadToken: number;
}

const PAGE_SIZE = 30;

export function SimilarTransactions(props: Props) {
  const [opened, setOpened] = useState(false);

  return (
    <details
      className="charge-similar"
      onToggle={(event) => event.currentTarget.open && setOpened(true)}
    >
      <summary>Show similar</summary>
      {opened && <SimilarResults {...props} />}
    </details>
  );
}

function SimilarResults({ source, accountNames, receipt, reloadToken }: Props) {
  const [limit, setLimit] = useState(PAGE_SIZE);
  const { transactions, loading, error } = useTransactions('/api/transactions', reloadToken);
  const matches = useMemo(
    () => findSimilarTransactions(transactions ?? [], source),
    [transactions, source],
  );

  return (
    <>
      {error && (
        <p className="message" role="alert">
          {error}
        </p>
      )}
      {!transactions && loading && (
        <p className="quiet" role="status">
          Loading similar transactions…
        </p>
      )}
      {transactions && matches.length === 0 && (
        <p className="quiet">No other similar transactions in the last two years.</p>
      )}
      {matches.length > 0 && (
        <>
          <p className="quiet">Across all accounts in the last two years</p>
          <TransactionList
            transactions={matches.slice(0, limit)}
            accountNames={accountNames}
            receipt={receipt}
          />
          {matches.length > limit && (
            <button
              className="button show-more"
              type="button"
              onClick={() => setLimit(limit + PAGE_SIZE)}
            >
              Show {Math.min(PAGE_SIZE, matches.length - limit)} more
            </button>
          )}
        </>
      )}
    </>
  );
}
