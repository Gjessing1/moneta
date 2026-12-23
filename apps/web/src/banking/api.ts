// One way to call the backend, so every view handles "not connected" the same way.
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    // Set by endpoints that say why in a machine-readable way, like POST /api/transfers.
    readonly code = '',
  ) {
    super(message);
  }
}

async function checkResponse(res: Response): Promise<void> {
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    let code = '';
    try {
      const body = (await res.json()) as { error?: string; code?: string };
      if (body.error) {
        message = body.error;
      }
      code = body.code ?? '';
    } catch {
      // Not JSON; keep the status line.
    }
    throw new ApiError(message, res.status, code);
  }
}

async function readResponse<T>(res: Response): Promise<T> {
  await checkResponse(res);
  return (await res.json()) as T;
}

export async function getJson<T>(url: string): Promise<T> {
  return readResponse<T>(await fetch(url));
}

export async function downloadTransactions(accountKey: string): Promise<void> {
  const url = `/api/accounts/${encodeURIComponent(accountKey)}/transactions/export`;
  const res = await fetch(url);
  await checkResponse(res);
  if (res.headers.get('Content-Type')?.split(';')[0] !== 'application/csv') {
    throw new Error('Expected a CSV file from Moneta.');
  }

  const fileUrl = URL.createObjectURL(await res.blob());
  const filename = res.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1];
  const link = document.createElement('a');
  link.href = fileUrl;
  link.download = filename ?? 'moneta-transactions.csv';
  document.body.append(link);
  link.click();
  link.remove();
  // Give the browser time to start reading the blob before releasing it.
  window.setTimeout(() => URL.revokeObjectURL(fileUrl), 30_000);
}

// The JSON content type is also what tells the backend the request came from this page.
export async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return readResponse<T>(res);
}
