import { useState } from 'react';
import { downloadTransactions } from './api';

export function TransactionExport({ accountKey }: { accountKey: string }) {
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');

  async function download() {
    setDownloading(true);
    setError('');
    try {
      await downloadTransactions(accountKey);
    } catch (err) {
      setError(`Couldn't download transactions: ${(err as Error).message}`);
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="transaction-export">
      <button
        className="button secondary small"
        type="button"
        disabled={downloading}
        aria-describedby="export-scope"
        onClick={() => void download()}
      >
        {downloading ? 'Downloading…' : 'Download CSV'}
      </button>
      <span className="quiet" id="export-scope">
        All booked transactions from the last two years
      </span>
      {error !== '' && (
        <p className="message" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
