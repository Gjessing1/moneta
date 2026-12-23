import { useEffect, useState } from 'react';
import type { Transaction, TransactionsResponse } from '@moneta/banking/banking';
import { getJson } from './api';

// Kept for the life of the tab, so going back to an account (or to search) shows its list at
// once while the fresh copy loads behind it. Keyed by the API path.
const cache = new Map<string, Transaction[]>();

// From any list already loaded in this tab. The bank refuses rapid refetches (HTTP 429), and a
// charge tapped in search shouldn't fail to open because its own account can't be fetched.
export function findCachedTransaction(
  matches: (transaction: Transaction) => boolean,
): Transaction | undefined {
  for (const transactions of cache.values()) {
    const found = transactions.find(matches);
    if (found) return found;
  }
  return undefined;
}

interface State {
  transactions: Transaction[] | null;
  loading: boolean;
  error: string;
}

// path: an account's /api/accounts/<key>/transactions, or /api/transactions for every account.
// reloadToken: bump it to ask the bank again (the refresh button).
export function useTransactions(path: string, reloadToken: number): State {
  const [state, setState] = useState<State>({
    transactions: cache.get(path) ?? null,
    loading: true,
    error: '',
  });

  useEffect(
    function load() {
      let cancelled = false;
      setState({ transactions: cache.get(path) ?? null, loading: true, error: '' });
      getJson<TransactionsResponse>(path)
        .then(function loaded(res) {
          cache.set(path, res.transactions);
          if (!cancelled) {
            setState({ transactions: res.transactions, loading: false, error: '' });
          }
        })
        .catch(function failed(err: unknown) {
          if (!cancelled) {
            setState({
              transactions: cache.get(path) ?? null,
              loading: false,
              error: `Couldn't load transactions: ${(err as Error).message}`,
            });
          }
        });
      return () => {
        cancelled = true;
      };
    },
    [path, reloadToken],
  );

  return state;
}
