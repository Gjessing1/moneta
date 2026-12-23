import { useState } from 'react';
import { LOGIN_WARNING_DAYS, loginDaysLeft, type Sb1Status } from '@moneta/banking/sb1';
import { postJson } from './api';
import { formatCount, formatDate } from './format';

interface Props {
  status: Sb1Status;
  onStatus: (status: Sb1Status) => void;
  onDisconnect: () => void;
}

function daysText(days: number): string {
  if (days === 0) {
    return 'runs out today';
  }
  return `${formatCount(days, 'day', 'days')} left`;
}

// How long the bank login lasts, and two ways to keep it: extend it with the refresh token
// (no BankID), or log in again with BankID once that is no longer possible.
export function LoginStatus({ status, onStatus, onDisconnect }: Props) {
  const [extending, setExtending] = useState(false);
  const [note, setNote] = useState('');

  if (!status.refreshExpiresAt) {
    return null;
  }
  const days = loginDaysLeft(status.refreshExpiresAt, new Date());
  const warn = days <= LOGIN_WARNING_DAYS;

  async function extend() {
    setExtending(true);
    setNote('');
    try {
      const next = await postJson<Sb1Status>('/api/sb1/refresh', {});
      onStatus(next);
      setNote(`Extended to ${formatDate(next.refreshExpiresAt)}.`);
    } catch (err) {
      setNote(`Couldn't extend: ${(err as Error).message}. Log in with BankID instead.`);
    }
    setExtending(false);
  }

  return (
    <section
      className={warn ? 'login-status warn' : 'login-status'}
      aria-labelledby="login-status-title"
    >
      <p id="login-status-title" className="login-days">
        <strong>BankID login: {daysText(days)}</strong>
        <span> · until {formatDate(status.refreshExpiresAt)}</span>
      </p>
      <p className="login-help">
        Moneta extends it each time it talks to the bank.
        {status.connectedAt && ` Last BankID login ${formatDate(status.connectedAt)}.`}
      </p>
      <div className="login-actions">
        <button
          className="button small"
          type="button"
          disabled={extending}
          onClick={() => void extend()}
        >
          {extending ? 'Extending…' : 'Extend now'}
        </button>
        <a className="button small secondary" href="/api/sb1/login">
          Log in with BankID again
        </a>
        <button className="link" type="button" onClick={onDisconnect}>
          Disconnect
        </button>
      </div>
      {note !== '' && (
        <p className="login-note" role="status">
          {note}
        </p>
      )}
    </section>
  );
}
