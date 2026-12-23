import { useState } from 'react';

interface CallResult {
  path: string;
  status: number;
  body: string;
}

function pretty(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

// For finding out what else the bank's API offers: any read-only path, shown raw.
export function ApiExplorer() {
  const [path, setPath] = useState('/personal/banking/accounts');
  const [result, setResult] = useState<CallResult | null>(null);
  const [busy, setBusy] = useState(false);

  async function send() {
    setBusy(true);
    try {
      const res = await fetch(`/api/sb1/raw?path=${encodeURIComponent(path)}`);
      setResult({ path, status: res.status, body: pretty(await res.text()) });
    } catch (err) {
      setResult({ path, status: 0, body: String(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="explorer">
      <summary>API explorer</summary>
      <p className="quiet">
        Sends a GET to api.sparebank1.no with your login and shows the raw answer.
      </p>
      <form
        className="explorer-form"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <input
          aria-label="API path"
          value={path}
          onChange={(event) => setPath(event.target.value)}
          spellCheck={false}
        />
        <button className="button" disabled={busy} type="submit">
          Send
        </button>
      </form>
      {result && (
        <>
          <p className="quiet">
            {result.path}: HTTP {result.status}
          </p>
          <pre>{result.body}</pre>
        </>
      )}
    </details>
  );
}
