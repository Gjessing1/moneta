import type { BankingRoute } from '@moneta/core/routes';
import { Link, navigate } from '../router';
import { ChargeScreen } from './ChargeScreen';
import './styles.css';
import { useCallback, useEffect, useState } from 'react';
import { describeVersion, type HealthReport } from '@moneta/core';
import type { Overview } from '@moneta/banking/banking';
import type { TransactionFilter } from '@moneta/banking/filters';
import { LOGIN_WARNING_DAYS, loginDaysLeft, type Sb1Status } from '@moneta/banking/sb1';
import { AccountView } from './AccountView';
import { ApiExplorer } from './ApiExplorer';
import { ApiError, getJson } from './api';
import { Connect } from './Connect';
import { BackIcon, RefreshIcon } from './Icons';
import { LoginStatus } from './LoginStatus';
import { OverviewView } from './OverviewView';
import { accountRoute, bankingOverview, parseRoute, searchRoute } from './route';
import { SearchView } from './SearchView';
import { SubscriptionsView } from './SubscriptionsView';
import { TransferView } from './TransferView';

// The bank login comes back with ?sb1=connected or ?sb1=error&reason=…; read it once and
// drop it from the address bar so a reload doesn't repeat the message.
function takeLoginResult(): string {
  const params = new URLSearchParams(window.location.search);
  const result = params.get('sb1');
  if (!result) {
    return '';
  }
  if (result === 'connected') {
    return '';
  }
  return `The bank login didn't finish (${params.get('reason') ?? 'unknown reason'}). Try connecting again.`;
}

function loginRunningOut(status: Sb1Status): boolean {
  if (!status.refreshExpiresAt) {
    return false;
  }
  return loginDaysLeft(status.refreshExpiresAt, new Date()) <= LOGIN_WARNING_DAYS;
}

function showLoginStatus() {
  document.getElementById('login-status-title')?.scrollIntoView({ behavior: 'smooth' });
}

export default function BankingScreen({ bankingRoute }: { bankingRoute: BankingRoute }) {
  const route = parseRoute(bankingRoute);
  const viewingCharge = route.view === 'transaction';
  const [status, setStatus] = useState<Sb1Status | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState(takeLoginResult);
  const [health, setHealth] = useState<HealthReport | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async function load() {
    try {
      const nextStatus = await getJson<Sb1Status>('/api/sb1/status');
      setStatus(nextStatus);
      if (nextStatus.connected) {
        setOverview(await getJson<Overview>('/api/accounts'));
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setStatus((previous) => (previous ? { ...previous, connected: false } : previous));
        return;
      }
      setError(`Couldn't load your accounts: ${(err as Error).message}`);
    }
  }, []);

  useEffect(
    function start() {
      void load();
      function resume() {
        if (document.visibilityState === 'visible') void load();
      }
      document.addEventListener('visibilitychange', resume);
      getJson<HealthReport>('/api/health')
        .then(setHealth)
        .catch(() => setHealth(null));
      return () => document.removeEventListener('visibilitychange', resume);
    },
    [load],
  );

  useEffect(
    function clearLoginResult() {
      const params = new URLSearchParams(bankingRoute.search);
      if (!params.has('sb1')) return;
      params.delete('sb1');
      params.delete('reason');
      navigate(
        { ...bankingRoute, search: params.size ? '?' + params.toString() : '' },
        { replace: true },
      );
    },
    [bankingRoute],
  );

  async function refresh() {
    setRefreshing(true);
    setReloadToken((token) => token + 1);
    await load();
    setRefreshing(false);
  }

  // Typing in the search box would otherwise add a history entry per keystroke, so the
  // filter replaces the current entry; only moving between pages adds one.
  function changeFilter(key: string, filter: TransactionFilter) {
    navigate(accountRoute(key, filter), { replace: true });
  }

  function changeSearch(filter: TransactionFilter) {
    if (route.view === 'search') navigate(searchRoute(filter, route.receipt), { replace: true });
  }

  async function disconnect() {
    await fetch('/api/sb1/logout', { method: 'POST' });
    setOverview(null);
    navigate(bankingOverview, { replace: true });
    await load();
  }

  let body;
  if (route.view === 'transaction') {
    body = (
      <ChargeScreen
        key={JSON.stringify([route.charge, route.receipt])}
        chargeKey={route.charge}
        overview={overview}
        receipt={route.receipt}
        reloadToken={reloadToken}
      />
    );
  } else if (!status) {
    body = <p className="quiet">Loading…</p>;
  } else if (!status.configured) {
    body = (
      <p className="message">
        SpareBank 1 isn&apos;t set up yet. Add SB1_CLIENT_ID and SB1_CLIENT_SECRET to the
        server&apos;s .env and restart it.
      </p>
    );
  } else if (!status.connected) {
    body = <Connect />;
  } else if (!overview) {
    body = <p className="quiet">Loading your accounts…</p>;
  } else if (route.view === 'transfer') {
    body = (
      <TransferView
        overview={overview}
        initialFrom={route.from}
        onBalancesChanged={() => void refresh()}
      />
    );
  } else if (route.view === 'subscriptions') {
    body = <SubscriptionsView reloadToken={reloadToken} />;
  } else if (route.view === 'search') {
    body = (
      <SearchView
        filter={route.filter}
        receipt={route.receipt}
        overview={overview}
        reloadToken={reloadToken}
        onFilterChange={changeSearch}
      />
    );
  } else if (route.view === 'account') {
    const key = route.key;
    body = (
      <AccountView
        key={key}
        accountKey={key}
        filter={route.filter}
        overview={overview}
        reloadToken={reloadToken}
        onFilterChange={(filter) => changeFilter(key, filter)}
      />
    );
  } else {
    body = <OverviewView overview={overview} />;
  }

  return (
    <div className="banking">
      <div className="page">
        <header className="topbar">
          {route.view !== 'overview' ? (
            <Link className="back" to={bankingOverview}>
              <BackIcon />
              Accounts
            </Link>
          ) : (
            <h1 className="wordmark">Banking</h1>
          )}
          {status?.connected && (
            <button
              className="icon-button"
              type="button"
              aria-label="Refresh from the bank"
              title="Refresh from the bank"
              disabled={refreshing}
              onClick={() => void refresh()}
            >
              <RefreshIcon />
            </button>
          )}
        </header>

        {status?.connected && loginRunningOut(status) && (
          <p className="message warn" role="alert">
            The BankID login runs out soon.{' '}
            {/* A #fragment link would be read as a route, so scroll to it instead. */}
            <button className="link" type="button" onClick={showLoginStatus}>
              Extend it
            </button>{' '}
            before it does, or Moneta needs a new BankID login.
          </p>
        )}
        {error !== '' && (
          <p className="message" role="alert">
            {error}
          </p>
        )}
        {body}

        {!viewingCharge && (
          <footer className="footer">
            {status?.connected && (
              <>
                <LoginStatus
                  status={status}
                  onStatus={setStatus}
                  onDisconnect={() => void disconnect()}
                />
                {route.view === 'overview' && <ApiExplorer />}
              </>
            )}
            {health && <p className="version">{describeVersion(health)}</p>}
          </footer>
        )}
      </div>
    </div>
  );
}
