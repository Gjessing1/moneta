import { bankingOverview } from './route';
import { Link } from '../router';
import { useState } from 'react';
import type { Account, Overview } from '@moneta/banking/banking';
import {
  checkTransfer,
  MAX_MESSAGE_LENGTH,
  type TransferPlan,
  type TransferRequest,
  type TransferResult,
} from '@moneta/banking/transfers';
import { ApiError, postJson } from './api';
import { formatAccountNumber, formatMoney } from './format';
import { BigMoney } from './Money';

interface Props {
  overview: Overview;
  initialFrom: string;
  // The balances changed (or may have): reload them.
  onBalancesChanged: () => void;
}

type Step =
  | { name: 'edit' }
  | { name: 'review'; plan: TransferPlan; problem: string; duplicate: boolean }
  | { name: 'sending'; plan: TransferPlan }
  | { name: 'done'; plan: TransferPlan; result: TransferResult };

function allAccounts(overview: Overview): Account[] {
  const accounts: Account[] = [];
  for (const group of overview.groups) {
    for (const account of group.accounts) {
      accounts.push(account);
    }
  }
  return accounts;
}

function firstOther(accounts: Account[], key: string): string {
  for (const account of accounts) {
    if (account.key !== key) {
      return account.key;
    }
  }
  return '';
}

function AccountSelect({
  label,
  accounts,
  value,
  onChange,
}: {
  label: string;
  accounts: Account[];
  value: string;
  onChange: (key: string) => void;
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {accounts.map(function option(account) {
          return (
            <option key={account.key} value={account.key}>
              {account.name} · {formatMoney(account.availableBalance)} kr
            </option>
          );
        })}
      </select>
    </label>
  );
}

function Leg({ label, account }: { label: string; account: Account }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        <span className="account-name">{account.name}</span>
        <span className="account-detail">{formatAccountNumber(account.accountNumber)}</span>
      </dd>
    </div>
  );
}

export function TransferView({ overview, initialFrom, onBalancesChanged }: Props) {
  const accounts = allAccounts(overview);
  const sources = accounts.filter((account) => account.canTransferFrom);
  const targets = accounts.filter((account) => account.canTransferTo);

  let startFrom = sources[0]?.key ?? '';
  for (const account of sources) {
    if (account.key === initialFrom || (initialFrom === '' && account.isDefaultPayment)) {
      startFrom = account.key;
    }
  }

  const [fromKey, setFromKey] = useState(startFrom);
  const [toKey, setToKey] = useState(() => firstOther(targets, startFrom));
  const [amount, setAmount] = useState('');
  const [message, setMessage] = useState('');
  const [formError, setFormError] = useState('');
  const [step, setStep] = useState<Step>({ name: 'edit' });

  if (sources.length === 0 || targets.length < 2) {
    return <p className="message">None of your accounts can be used for transfers.</p>;
  }

  function changeFrom(key: string) {
    setFromKey(key);
    if (key === toKey) {
      setToKey(firstOther(targets, key));
    }
  }

  function request(confirmDuplicate = false): TransferRequest {
    return { fromKey, toKey, amount, message, confirmDuplicate };
  }

  function review(event: React.FormEvent) {
    event.preventDefault();
    // The same checks the backend runs, so mistakes show before anything is sent.
    const check = checkTransfer(accounts, request());
    if (!check.ok) {
      setFormError(check.error);
      return;
    }
    setFormError('');
    setStep({ name: 'review', plan: check.plan, problem: '', duplicate: false });
  }

  async function send(plan: TransferPlan, confirmDuplicate: boolean) {
    setStep({ name: 'sending', plan });
    try {
      const result = await postJson<TransferResult>('/api/transfers', request(confirmDuplicate));
      setStep({ name: 'done', plan, result });
      onBalancesChanged();
    } catch (err) {
      let code = '';
      if (err instanceof ApiError) {
        code = err.code;
      }
      if (code === 'unknown-outcome') {
        onBalancesChanged();
      }
      setStep({
        name: 'review',
        plan,
        problem: (err as Error).message,
        duplicate: code === 'possible-duplicate',
      });
    }
  }

  function startOver() {
    setAmount('');
    setMessage('');
    setStep({ name: 'edit' });
  }

  if (step.name === 'done') {
    const { plan, result } = step;
    return (
      <section className="transfer">
        <h1 className="page-title">Transferred</h1>
        <BigMoney amount={plan.amount} label="Amount" />
        <p className="quiet">
          From {plan.from.name} to {plan.to.name}.
        </p>
        {result.warnings.map(function warning(text) {
          return (
            <p key={text} className="message">
              {text}
            </p>
          );
        })}
        <div className="actions">
          <Link className="button" to={bankingOverview}>
            Done
          </Link>
          <button className="link" type="button" onClick={startOver}>
            Make another transfer
          </button>
        </div>
      </section>
    );
  }

  if (step.name === 'review' || step.name === 'sending') {
    const { plan } = step;
    const sending = step.name === 'sending';
    let problem = '';
    let duplicate = false;
    if (step.name === 'review') {
      problem = step.problem;
      duplicate = step.duplicate;
    }
    return (
      <section className="transfer">
        <h1 className="page-title">Check the transfer</h1>
        <BigMoney amount={plan.amount} label="Amount" />
        <dl className="sheet legs">
          <Leg label="From" account={plan.from} />
          <Leg label="To" account={plan.to} />
          {plan.message !== '' && (
            <div>
              <dt>Message</dt>
              <dd>{plan.message}</dd>
            </div>
          )}
        </dl>
        {problem !== '' && (
          <p className="message" role="alert">
            {problem}
          </p>
        )}
        <div className="actions">
          <button
            className="button"
            type="button"
            disabled={sending}
            onClick={() => void send(plan, duplicate)}
          >
            {sending && 'Sending…'}
            {!sending && duplicate && 'Send it again'}
            {!sending && !duplicate && `Transfer ${formatMoney(plan.amount)} kr`}
          </button>
          <button
            className="link"
            type="button"
            disabled={sending}
            onClick={() => setStep({ name: 'edit' })}
          >
            Change
          </button>
        </div>
      </section>
    );
  }

  return (
    <form className="transfer" onSubmit={review} noValidate>
      <h1 className="page-title">Transfer between your accounts</h1>
      <AccountSelect label="From" accounts={sources} value={fromKey} onChange={changeFrom} />
      <AccountSelect
        label="To"
        accounts={targets.filter((account) => account.key !== fromKey)}
        value={toKey}
        onChange={setToKey}
      />
      <label className="field">
        <span className="field-label">Amount (kr)</span>
        <input
          inputMode="decimal"
          autoComplete="off"
          placeholder="0,00"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
        />
      </label>
      <label className="field">
        <span className="field-label">Message (optional)</span>
        <input
          maxLength={MAX_MESSAGE_LENGTH}
          autoComplete="off"
          value={message}
          onChange={(event) => setMessage(event.target.value)}
        />
      </label>
      {formError !== '' && (
        <p className="message" role="alert">
          {formError}
        </p>
      )}
      <p className="quiet">
        Sent right away. Credit cards and aksjesparekonto can&apos;t be used here; the bank only
        allows transfers between ordinary accounts through this API.
      </p>
      <div className="actions">
        <button className="button" type="submit">
          Review transfer
        </button>
      </div>
    </form>
  );
}
