import { useEffect, useState } from 'react';
import type { DocumentPage } from '@moneta/core/document-list';
import { formatAmount, formatDayLong } from '@moneta/core/format';
import { describeError, fetchDocumentPage } from '../api';

interface Props {
  linked: Set<string>;
  saving: boolean;
  onSelect: (id: string) => void;
}

export function ReceiptPicker({ linked, saving, onSelect }: Props) {
  const [query, setQuery] = useState('');
  const [submitted, setSubmitted] = useState({ query: '' });
  const [page, setPage] = useState<DocumentPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(
    function search() {
      let active = true;
      fetchDocumentPage(null, submitted.query).then(
        function loaded(result) {
          if (!active) return;
          setPage(result);
          setLoading(false);
        },
        function failed(reason) {
          if (!active) return;
          setError(describeError(reason));
          setLoading(false);
        },
      );
      return () => {
        active = false;
      };
    },
    [submitted],
  );

  async function more() {
    if (!page?.nextCursor) return;
    setLoading(true);
    setError('');
    try {
      const next = await fetchDocumentPage(page.nextCursor, submitted.query);
      setPage({ items: [...page.items, ...next.items], nextCursor: next.nextCursor });
    } catch (reason) {
      setError(describeError(reason));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="charge-picker">
      <form
        className="explorer-form"
        onSubmit={(event) => {
          event.preventDefault();
          setPage(null);
          setLoading(true);
          setError('');
          setSubmitted({ query: query.trim() });
        }}
      >
        <input
          aria-label="Search the archive"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search the archive"
        />
        <button type="submit" className="button small" disabled={loading}>
          Search
        </button>
      </form>
      {loading && (
        <p className="quiet" role="status">
          Loading documents…
        </p>
      )}
      {error && (
        <p className="message" role="alert">
          {error}
        </p>
      )}
      {page?.items.length === 0 && <p className="quiet">No documents match.</p>}
      <ul>
        {page?.items.map((doc) => (
          <li key={doc.id}>
            <button
              type="button"
              className="link"
              disabled={saving || linked.has(doc.id)}
              onClick={() => onSelect(doc.id)}
            >
              {doc.purchasedItem || doc.merchant || doc.mail?.subject || 'Document'}
              {doc.issuedOn && ` · ${formatDayLong(doc.issuedOn)}`}
              {doc.amountMinor !== null &&
                doc.currency &&
                ` · ${formatAmount(doc.amountMinor, doc.currency)}`}
              {linked.has(doc.id) && ' · Linked'}
            </button>
          </li>
        ))}
      </ul>
      {page?.nextCursor && (
        <button
          type="button"
          className="button small secondary"
          onClick={() => void more()}
          disabled={loading}
        >
          Show more
        </button>
      )}
    </div>
  );
}
