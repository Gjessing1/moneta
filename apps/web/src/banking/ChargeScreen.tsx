import { useEffect, useState } from 'react';
import { accountNamesOf, type Overview, type Transaction } from '@moneta/banking/banking';
import type { ArchiveDocument } from '@moneta/core/document';
import { formatAmount, formatDayLong } from '@moneta/core/format';
import { isCharge, type Charge, type ChargeKey } from '@moneta/core/receipt-links';
import { describeError, fetchDocument } from '../api';
import { Link } from '../router';
import { ChargeDetails } from './ChargeDetails';
import { ReceiptPicker } from './ReceiptPicker';
import { SimilarTransactions } from './SimilarTransactions';
import { accountRoute } from './route';
import { useReceiptLinks } from './useReceiptLinks';
import { findCachedTransaction, useTransactions } from './useTransactions';

function chargeFrom(transaction: Transaction): Charge | null {
  const charge: Charge = {
    accountKey: transaction.accountKey,
    transactionId: transaction.id,
    description: (transaction.description || transaction.typeText || 'Bank charge').slice(0, 500),
    date: transaction.date,
    amountMinor: Math.round(transaction.amount * 100),
    currency: transaction.currency,
  };
  return transaction.booked && !transaction.idIsTemporary && isCharge(charge) ? charge : null;
}

export function ChargeScreen({
  chargeKey,
  overview,
  receipt,
  reloadToken,
}: {
  chargeKey: ChargeKey;
  overview: Overview | null;
  receipt: string;
  reloadToken: number;
}) {
  const { accountKey, transactionId } = chargeKey;
  const {
    transactions,
    loading,
    error: bankError,
  } = useTransactions(`/api/accounts/${encodeURIComponent(accountKey)}/transactions`, reloadToken);
  const { links, error, ready, saving, update, reload } = useReceiptLinks(
    new URLSearchParams({ accountKey, transactionId }).toString(),
  );
  const [candidate, setCandidate] = useState<ArchiveDocument | null>(null);
  const [candidateError, setCandidateError] = useState('');
  const [picking, setPicking] = useState(false);

  useEffect(
    function loadCandidate() {
      if (!receipt) return;
      let active = true;
      fetchDocument(receipt).then(
        ({ document }) => {
          if (!active) return;
          if (document.deletedAt === null) setCandidate(document);
          else setCandidateError('Restore this document before linking it.');
        },
        (reason) => {
          if (active) setCandidateError(describeError(reason));
        },
      );
      return () => {
        active = false;
      };
    },
    [receipt],
  );

  function isThisCharge(entry: Transaction): boolean {
    return entry.accountKey === accountKey && entry.id === transactionId && !entry.idIsTemporary;
  }
  const transaction = transactions?.find(isThisCharge) ?? findCachedTransaction(isThisCharge);
  const charge = (transaction && chargeFrom(transaction)) || links[0]?.charge;
  if (!charge) {
    return (
      <>
        <p className="message">
          {error ||
            bankError ||
            (loading || !ready
              ? 'Loading charge…'
              : 'This charge is no longer in the bank history.')}
        </p>
        <Link className="link" to={accountRoute(accountKey)}>
          View account
        </Link>
      </>
    );
  }
  const linked = new Set(links.map((link) => link.documentId));
  const accountNames = overview ? accountNamesOf(overview) : undefined;
  const description = transaction?.description ?? charge.description;

  return (
    <>
      <section className="total">
        <h1 className="page-title">{charge.description}</h1>
        <p className="amount">
          {formatAmount(charge.amountMinor, charge.currency)} · {formatDayLong(charge.date)}
        </p>
        <Link className="link" to={accountRoute(accountKey)}>
          View account
        </Link>
      </section>
      {description.trim() !== '' && (
        <SimilarTransactions
          source={{ id: transactionId, accountKey, description }}
          accountNames={accountNames}
          receipt={receipt}
          reloadToken={reloadToken}
        />
      )}
      {transaction && (
        <ChargeDetails transaction={transaction} accountName={accountNames?.get(accountKey)} />
      )}
      <section className="sheet charge-panel" aria-labelledby="linked-documents-title">
        <h2 id="linked-documents-title" className="page-title">
          Linked documents
        </h2>
        {ready && links.length === 0 && <p className="quiet">No documents linked.</p>}
        {links.length > 0 && (
          <ul className="receipt-links">
            {links.map(({ documentId, documentTitle }) => (
              <li key={documentId}>
                <Link className="link" to={{ name: 'document', id: documentId }}>
                  {documentTitle}
                </Link>
                <button
                  type="button"
                  className="link"
                  aria-label={`Unlink ${documentTitle}`}
                  disabled={saving}
                  onClick={() => void update(documentId, charge, 'unlink')}
                >
                  Unlink
                </button>
              </li>
            ))}
          </ul>
        )}
        {error && (
          <p className="message" role="alert">
            {error}{' '}
            <button type="button" className="link" onClick={reload}>
              Reload links
            </button>
          </p>
        )}
        {candidateError && (
          <p className="message" role="alert">
            {candidateError}
          </p>
        )}
        {ready && candidate && !linked.has(candidate.id) && (
          <p className="charge-picker">
            <button
              type="button"
              className="button"
              disabled={saving}
              onClick={() => void update(candidate.id, charge, 'link')}
            >
              Link{' '}
              {candidate.purchasedItem ||
                candidate.merchant ||
                candidate.mail?.subject ||
                'this document'}
            </button>
          </p>
        )}
        {ready && (
          <button
            type="button"
            className="link"
            onClick={() => setPicking(!picking)}
            aria-expanded={picking}
          >
            {picking ? 'Close archive search' : 'Link a document from the archive'}
          </button>
        )}
        {picking && (
          <ReceiptPicker
            linked={linked}
            saving={saving}
            onSelect={(id) => void update(id, charge, 'link')}
          />
        )}
      </section>
    </>
  );
}
