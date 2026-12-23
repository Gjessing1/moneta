import { useMemo, useState } from 'react';
import { Link } from '../router';
import { searchRoute } from './route';
import { bankDate, type Overview } from '@moneta/banking/banking';
import {
  categoryCounts,
  filterTransactions,
  isFiltered,
  NO_FILTER,
  periodChoices,
  summarize,
  type TransactionFilter,
} from '@moneta/banking/filters';
import { FilterBar } from './FilterBar';
import { formatCount, formatMoney } from './format';
import { TransactionList } from './TransactionList';
import { useTransactions } from './useTransactions';

interface Props {
  filter: TransactionFilter;
  receipt: string;
  overview: Overview;
  reloadToken: number;
  onFilterChange: (next: TransactionFilter) => void;
}

// Two years across every account runs to thousands of rows, which a phone renders slowly;
// the totals still cover every match.
const PAGE_SIZE = 200;

const EXAMPLES = ['spotify', '>1000', '100-250', 'nov 2025', '1.10-31.10'];

function accountNamesOf(overview: Overview): Map<string, string> {
  const names = new Map<string, string>();
  for (const group of overview.groups) {
    for (const account of group.accounts) {
      names.set(account.key, account.name);
    }
  }
  return names;
}

export function SearchView({ filter, receipt, overview, reloadToken, onFilterChange }: Props) {
  const { transactions, loading, error } = useTransactions('/api/transactions', reloadToken);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [shownFilter, setShownFilter] = useState(filter);
  // A new search starts from the top again rather than keeping an earlier "show more".
  if (shownFilter !== filter) {
    setShownFilter(filter);
    setLimit(PAGE_SIZE);
  }

  const all = transactions ?? [];
  const today = bankDate(Date.now());
  const shown = useMemo(
    function applyFilter() {
      const matches = filterTransactions(all, filter, today);
      return receipt
        ? matches.filter(
            (entry) => entry.booked && entry.amount < 0 && entry.id && !entry.idIsTemporary,
          )
        : matches;
    },
    [all, filter, today, receipt],
  );
  const periods = useMemo(() => periodChoices(all), [all]);
  const categories = useMemo(() => categoryCounts(all), [all]);
  const names = useMemo(() => accountNamesOf(overview), [overview]);

  const summary = summarize(shown);
  const filtered = isFiltered(filter);

  return (
    <>
      <h1 className="page-title search-title">
        {receipt ? 'Choose a charge' : 'Search all accounts'}
      </h1>
      {receipt && (
        <p className="quiet">
          <Link className="link" to={{ name: 'document', id: receipt }}>
            Back to document
          </Link>
          {' · '}
          <Link className="link" to={searchRoute(filter)}>
            Search without linking
          </Link>
        </p>
      )}

      <FilterBar
        filter={filter}
        periods={periods}
        categories={categories}
        onChange={onFilterChange}
        autoFocus={filter.query === ''}
      />

      {filter.query === '' && (
        <p className="search-hint quiet">
          Words forgive small typos. Try{' '}
          {EXAMPLES.map(function example(text, index) {
            return (
              <span key={text}>
                {index > 0 && ' '}
                <button
                  className="hint-chip"
                  type="button"
                  onClick={() => onFilterChange({ ...filter, query: text })}
                >
                  {text}
                </button>
              </span>
            );
          })}
        </p>
      )}

      {error !== '' && <p className="message">{error}</p>}
      {!transactions && loading && <p className="quiet">Loading transactions…</p>}
      {transactions && all.length === 0 && (
        <p className="quiet">No transactions on any account in the last two years.</p>
      )}

      {all.length > 0 && (
        <div className="summary" aria-live="polite">
          <span className="summary-count">
            {formatCount(summary.count, 'transaction', 'transactions')}
          </span>
          {summary.moneyOut > 0 && <span className="amount">−{formatMoney(summary.moneyOut)}</span>}
          {summary.moneyIn > 0 && (
            <span className="amount incoming">+{formatMoney(summary.moneyIn)}</span>
          )}
          {filtered && (
            <button className="link" type="button" onClick={() => onFilterChange(NO_FILTER)}>
              Clear filters
            </button>
          )}
        </div>
      )}

      {all.length > 0 && shown.length === 0 && (
        <div className="empty">
          <p>Nothing matches these filters.</p>
          <button className="button" type="button" onClick={() => onFilterChange(NO_FILTER)}>
            Clear filters
          </button>
        </div>
      )}

      <TransactionList
        transactions={shown.slice(0, limit)}
        accountNames={names}
        receipt={receipt}
      />

      {shown.length > limit && (
        <button
          className="button show-more"
          type="button"
          onClick={() => setLimit(limit + PAGE_SIZE)}
        >
          Show {Math.min(PAGE_SIZE, shown.length - limit)} more
        </button>
      )}
    </>
  );
}
