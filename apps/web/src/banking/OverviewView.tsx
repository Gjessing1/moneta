import { Link } from '../router';
import { useState } from 'react';
import {
  countAccounts,
  type Account,
  type AccountGroup,
  type Overview,
} from '@moneta/banking/banking';
import { BalanceHistory } from './BalanceHistory';
import { formatCount, formatMoney } from './format';
import { ChevronIcon } from './Icons';
import { BigMoney } from './Money';
import { accountRoute, searchRoute, subscriptionsRoute, transferRoute } from './route';

const GROUP_TITLES: Record<AccountGroup['kind'], string> = {
  spending: 'Everyday accounts',
  credit: 'Credit cards',
  savings: 'Savings',
  investment: 'Aksjesparekonto',
};

function share(part: number, whole: number): number {
  if (whole <= 0 || part <= 0) {
    return 0;
  }
  return Math.min(100, (part / whole) * 100);
}

function AccountRow({ account, group }: { account: Account; group: AccountGroup }) {
  let detail = null;
  let bar = share(account.balance, group.total);
  if (account.creditLimit !== null) {
    // On a card the bar is how much of the limit is used, which is what you watch.
    bar = share(-account.balance, account.creditLimit);
    detail = (
      <span className="account-detail">
        {formatMoney(account.availableBalance)} of {formatMoney(account.creditLimit)} left
      </span>
    );
  } else if (account.isDefaultPayment) {
    detail = <span className="account-detail">Default for payments</span>;
  } else if (account.kind === 'investment') {
    // The bank's API gives the ASK's cash, not the funds and shares bought with it (A8).
    detail = <span className="account-detail">Cash not invested</span>;
  }
  return (
    <li>
      <Link className="account" to={accountRoute(account.key)}>
        <span className="account-text">
          <span className="account-name">{account.name}</span>
          {detail}
        </span>
        <span className="amount">{formatMoney(account.balance)}</span>
        <ChevronIcon />
        {/* Spending and savings: the account's share of its group, i.e. where the money sits. */}
        <span
          className={account.creditLimit !== null ? 'share used' : 'share'}
          style={{ width: `${bar}%` }}
          aria-hidden="true"
        />
      </Link>
    </li>
  );
}

function Group({ group }: { group: AccountGroup }) {
  const [showEmpty, setShowEmpty] = useState(false);
  const active: Account[] = [];
  const empty: Account[] = [];
  for (const account of group.accounts) {
    // Zero-balance accounts pile up (old goals, a child's account not yet used) and push
    // the ones with money below the fold, so they wait behind one button.
    if (account.balance === 0 && !account.isDefaultPayment) {
      empty.push(account);
    } else {
      active.push(account);
    }
  }
  let shown = active;
  if (showEmpty) {
    shown = group.accounts;
  }
  return (
    <section className="sheet group" aria-labelledby={`group-${group.kind}`}>
      <h2 id={`group-${group.kind}`} className="group-head">
        <span>{GROUP_TITLES[group.kind]}</span>
        <span className="amount">{formatMoney(group.total)}</span>
      </h2>
      <ul className="accounts">
        {shown.map(function row(account) {
          return <AccountRow key={account.key} account={account} group={group} />;
        })}
      </ul>
      {empty.length > 0 && (
        <button className="sheet-foot" type="button" onClick={() => setShowEmpty(!showEmpty)}>
          {showEmpty
            ? 'Hide empty accounts'
            : `Show ${formatCount(empty.length, 'empty account', 'empty accounts')}`}
        </button>
      )}
    </section>
  );
}

export function OverviewView({ overview }: { overview: Overview }) {
  return (
    <>
      <section className="total">
        <BigMoney amount={overview.total} label="Total" />
        {overview.owed > 0 ? (
          <dl className="breakdown">
            <div>
              <dt>In your accounts</dt>
              <dd className="amount">{formatMoney(overview.held)}</dd>
            </div>
            <div>
              <dt>Owed on cards</dt>
              <dd className="amount">−{formatMoney(overview.owed)}</dd>
            </div>
          </dl>
        ) : (
          <p className="quiet">
            Across {countAccounts(overview)} accounts in {overview.currency}
          </p>
        )}
      </section>
      <nav className="entries" aria-label="More">
        <Link className="button" to={searchRoute()}>
          Search
        </Link>
        <Link className="button" to={transferRoute()}>
          Transfer
        </Link>
        <Link className="button" to={subscriptionsRoute}>
          Recurring
        </Link>
      </nav>
      <BalanceHistory overview={overview} />
      {overview.groups.map(function render(group) {
        return <Group key={group.kind} group={group} />;
      })}
    </>
  );
}
