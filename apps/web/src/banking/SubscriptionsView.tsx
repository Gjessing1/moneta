import { Link } from '../router';
import { useEffect, useState } from 'react';
import { NO_FILTER } from '@moneta/banking/filters';
import type { Cadence, Subscription, SubscriptionSummary } from '@moneta/banking/subscriptions';
import { getJson } from './api';
import { formatCount, formatDay, formatMoney } from './format';
import { ChevronIcon } from './Icons';
import { BigMoney } from './Money';
import { accountRoute } from './route';

const CADENCE_LABELS: Record<Cadence, string> = {
  weekly: 'Weekly',
  fortnightly: 'Every two weeks',
  monthly: 'Monthly',
  bimonthly: 'Every two months',
  quarterly: 'Quarterly',
  'half-yearly': 'Every six months',
  yearly: 'Yearly',
};

// Kept for the life of the tab: two years of every account is the slowest call Moneta makes.
let cached: SubscriptionSummary | null = null;

function todayIso(): string {
  const now = new Date();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${m}-${d}`;
}

type Kind = 'active' | 'once' | 'ended';

function When({ item, kind }: { item: Subscription; kind: Kind }) {
  if (kind === 'active' && item.nextDate !== null) {
    if (item.nextDate < todayIso()) {
      return <span className="subscription-due">Due since {formatDay(item.nextDate)}</span>;
    }
    return <>Next {formatDay(item.nextDate)}</>;
  }
  return <>Paid {formatDay(item.lastDate)}</>;
}

function Row({ item, kind }: { item: Subscription; kind: Kind }) {
  const facts: string[] = [];
  if (item.cadence !== null) {
    facts.push(CADENCE_LABELS[item.cadence]);
  }
  if (item.category !== null) {
    facts.push(item.category);
  }
  return (
    <li>
      <Link
        className="account"
        to={accountRoute(item.accountKey, { ...NO_FILTER, query: item.search })}
      >
        <span className="account-text">
          <span className="account-name">{item.name}</span>
          <span className="account-detail">
            {facts.join(' · ')}
            {facts.length > 0 && ' · '}
            <When item={item} kind={kind} />
          </span>
        </span>
        <span className="subscription-amount">
          <span className="amount">{formatMoney(item.lastAmount)}</span>
          {/* Monthly ones are already per month; the rest say what they come to. */}
          {kind === 'active' && item.cadence !== 'monthly' && (
            <span className="account-detail">≈ {formatMoney(item.monthly)} / mo</span>
          )}
        </span>
        <ChevronIcon />
      </Link>
    </li>
  );
}

function List({ title, items, kind }: { title: string; items: Subscription[]; kind: Kind }) {
  return (
    <section className="sheet group" aria-labelledby={`subscriptions-${kind}`}>
      <h2 id={`subscriptions-${kind}`} className="group-head">
        <span>{title}</span>
      </h2>
      <ul className="accounts">
        {items.map(function row(item) {
          return <Row key={`${item.name}|${item.lastDate}`} item={item} kind={kind} />;
        })}
      </ul>
    </section>
  );
}

// The two quieter lists wait behind a button so the active ones stay the page.
function Folded({ title, items, kind }: { title: string; items: Subscription[]; kind: Kind }) {
  const [open, setOpen] = useState(false);
  if (items.length === 0) {
    return null;
  }
  if (open) {
    return <List title={title} items={items} kind={kind} />;
  }
  return (
    <section className="sheet group">
      <button className="sheet-foot first" type="button" onClick={() => setOpen(true)}>
        {title} ({items.length})
      </button>
    </section>
  );
}

export function SubscriptionsView({ reloadToken }: { reloadToken: number }) {
  const [summary, setSummary] = useState<SubscriptionSummary | null>(cached);
  const [error, setError] = useState('');

  useEffect(
    function load() {
      let cancelled = false;
      setError('');
      getJson<SubscriptionSummary>('/api/subscriptions')
        .then(function loaded(next) {
          cached = next;
          if (!cancelled) {
            setSummary(next);
          }
        })
        .catch(function failed(err: unknown) {
          if (!cancelled) {
            setError(`Couldn't load recurring payments: ${(err as Error).message}`);
          }
        });
      return () => {
        cancelled = true;
      };
    },
    [reloadToken],
  );

  if (!summary) {
    if (error !== '') {
      return (
        <p className="message" role="alert">
          {error}
        </p>
      );
    }
    return <p className="quiet">Reading two years of payments from every account…</p>;
  }

  return (
    <>
      <section className="total">
        <BigMoney amount={summary.monthlyTotal} label="Recurring per month" />
        <p className="quiet">
          Per month across{' '}
          {formatCount(summary.active.length, 'recurring payment', 'recurring payments')}, from the
          payments your bank marks as recurring.
        </p>
      </section>
      {error !== '' && (
        <p className="message" role="alert">
          {error}
        </p>
      )}
      {summary.active.length > 0 ? (
        <List title="Active" items={summary.active} kind="active" />
      ) : (
        <p className="quiet">No recurring payments in the last two years.</p>
      )}
      <Folded title="Paid once in the last year" items={summary.once} kind="once" />
      <Folded title="Stopped" items={summary.ended} kind="ended" />
    </>
  );
}
