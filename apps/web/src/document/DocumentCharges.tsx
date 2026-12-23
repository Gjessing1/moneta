import type { ArchiveDocument } from '@moneta/core/document';
import { formatAmount, formatDayLong } from '@moneta/core/format';
import { NO_FILTER } from '@moneta/banking/filters';
import { chargeRoute, searchRoute } from '../banking/route';
import { useReceiptLinks } from '../banking/useReceiptLinks';
import { Link } from '../router';

export function DocumentCharges({ document: doc }: { document: ArchiveDocument }) {
  const { links, error, ready, saving, update, reload } = useReceiptLinks(
    new URLSearchParams({ documentId: doc.id }).toString(),
  );
  let query = '';
  if (doc.amountMinor !== null && doc.amountMinor > 0 && doc.currency === 'NOK') {
    query = (doc.amountMinor / 100).toFixed(2);
  }

  return (
    <section className="document__charges" aria-labelledby="document-charges-title">
      <h2 id="document-charges-title" className="document__section-title">
        Linked charges
      </h2>
      {links.length > 0 && (
        <ul className="receipt-links">
          {links.map(({ charge }) => (
            <li key={JSON.stringify([charge.accountKey, charge.transactionId])}>
              <Link className="text-button" to={chargeRoute(charge)}>
                {charge.description} · {formatAmount(charge.amountMinor, charge.currency)} ·{' '}
                {formatDayLong(charge.date)}
              </Link>
              <button
                type="button"
                className="text-button"
                aria-label={`Unlink ${charge.description}`}
                disabled={saving}
                onClick={() => void update(doc.id, charge, 'unlink')}
              >
                Unlink
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p className="note" role="alert">
          {error}{' '}
          <button type="button" className="text-button" onClick={reload}>
            Reload links
          </button>
        </p>
      )}
      {(ready || error) && (
        <Link
          className="text-button"
          to={searchRoute({ ...NO_FILTER, query, direction: 'out' }, doc.id)}
        >
          Link a charge
        </Link>
      )}
    </section>
  );
}
