import { bankingOverview } from './route';
import { Link } from '../router';
import { navigate } from '../router';
import { useMemo } from 'react';
import { bankDate, type Account, type Overview } from '@moneta/banking/banking';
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
import { formatAccountNumber, formatCount, formatMoney } from './format';
import { BigMoney } from './Money';
import { accountRoute, transferRoute } from './route';
import { SavingsInterest } from './SavingsInterest';
import { TransactionExport } from './TransactionExport';
import { TransactionList } from './TransactionList';
import { useTransactions } from './useTransactions';

interface Props {
  accountKey: string;
  filter: TransactionFilter;
  overview: Overview;
  reloadToken: number;
  onFilterChange: (next: TransactionFilter) => void;
}

const GROUP_LABELS: Record<Account['kind'], string> = {
  spending: 'Everyday accounts',
  credit: 'Credit cards',
  savings: 'Savings',
  investment: 'Aksjesparekonto',
};

// Switching account from the title saves a trip back to the overview.
function AccountSwitcher({ account, overview }: { account: Account; overview: Overview }) {
  return (
    <label className="switcher">
      <span className="visually-hidden">Account</span>
      <select
        value={account.key}
        onChange={(event) => {
          navigate(accountRoute(event.target.value));
        }}
      >
        {overview.groups.map(function group(entry) {
          return (
            <optgroup key={entry.kind} label={GROUP_LABELS[entry.kind]}>
              {entry.accounts.map(function option(candidate) {
                return (
                  <option key={candidate.key} value={candidate.key}>
                    {candidate.name}
                  </option>
                );
              })}
            </optgroup>
          );
        })}
      </select>
    </label>
  );
}

function CardLimit({ account }: { account: Account }) {
  const limit = account.creditLimit ?? 0;
  const used = Math.max(0, -account.balance);
  let percent = 0;
  if (limit > 0) {
    percent = Math.min(100, (used / limit) * 100);
  }
  return (
    <div className="limit">
      <div className="limit-bar" aria-hidden="true">
        <span style={{ width: `${percent}%` }} />
      </div>
      <p className="quiet">
        {formatMoney(account.availableBalance)} left of a {formatMoney(limit)} limit
      </p>
    </div>
  );
}

export function AccountView({ accountKey, filter, overview, reloadToken, onFilterChange }: Props) {
  const { transactions, loading, error } = useTransactions(
    `/api/accounts/${encodeURIComponent(accountKey)}/transactions`,
    reloadToken,
  );

  let account: Account | null = null;
  for (const group of overview.groups) {
    for (const candidate of group.accounts) {
      if (candidate.key === accountKey) {
        account = candidate;
      }
    }
  }

  const all = transactions ?? [];
  const today = bankDate(Date.now());
  const shown = useMemo(
    function applyFilter() {
      return filterTransactions(all, filter, today);
    },
    [all, filter, today],
  );
  const periods = useMemo(() => periodChoices(all), [all]);
  const categories = useMemo(() => categoryCounts(all), [all]);

  if (!account) {
    return (
      <p className="message">
        This account isn&apos;t in your list any more.{' '}
        <Link to={bankingOverview}>Back to all accounts</Link>
      </p>
    );
  }

  const summary = summarize(shown);
  const filtered = isFiltered(filter);

  return (
    <>
      <section className="total account-head">
        <AccountSwitcher account={account} overview={overview} />
        {/* A card's "account number" is the bank's internal K-number, not something to use. */}
        {account.kind !== 'credit' && (
          <p className="quiet">{formatAccountNumber(account.accountNumber)}</p>
        )}
        <BigMoney amount={account.balance} label={account.kind === 'credit' ? 'Owed' : 'Balance'} />
        {account.kind === 'credit' && <CardLimit account={account} />}
        {account.kind !== 'credit' && account.availableBalance !== account.balance && (
          <p className="quiet">{formatMoney(account.availableBalance)} available</p>
        )}
        {account.kind === 'savings' && (
          <SavingsInterest account={account} reloadToken={reloadToken} />
        )}
        {account.kind === 'investment' && (
          <p className="quiet">
            Cash in the account only. The funds and shares it holds aren&apos;t available through
            the bank&apos;s API.
          </p>
        )}
        {account.canTransferFrom && (
          <Link className="link transfer-link" to={transferRoute(account.key)}>
            Transfer from this account
          </Link>
        )}
      </section>

      <TransactionExport accountKey={account.key} />

      {all.length > 0 && (
        <FilterBar
          filter={filter}
          periods={periods}
          categories={categories}
          onChange={onFilterChange}
        />
      )}

      {error !== '' && <p className="message">{error}</p>}
      {!transactions && loading && <p className="quiet">Loading transactions…</p>}
      {transactions && all.length === 0 && (
        <p className="quiet">No transactions on this account in the last two years.</p>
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

      <TransactionList transactions={shown} />
    </>
  );
}
