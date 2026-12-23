// Records the day's balances even on days nobody opens Moneta, and as a side effect keeps
// the bank login alive: every bank call refreshes the tokens, which restarts the refresh
// token's lifetime (A7). Not connected is a normal state, not an error.
import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import type { Overview } from '@moneta/banking/banking';
import {
  accountHistoryPoints,
  historyPoints,
  snapshotFromOverview,
  type AccountHistoryResponse,
  type HistoryResponse,
} from '@moneta/banking/snapshots';
import { fetchOverview } from './banking-routes.js';
import type { Sb1Get } from './sb1-routes.js';
import type { SnapshotStore } from './snapshot-store.js';

// Often enough that a day's last snapshot is close to its closing balance; rarely enough
// that the refresh token, which rotates on every refresh, isn't spent needlessly.
export const SNAPSHOT_INTERVAL_MS = 4 * 60 * 60 * 1000;
// Lets the server finish starting (and a crash loop stay quiet) before the first bank call.
const FIRST_RUN_DELAY_MS = 60 * 1000;

interface Deps {
  sb1Get: Sb1Get;
  store: SnapshotStore;
  log: FastifyBaseLogger;
  now: () => Date;
}

export function snapshotRecorder({ store, log, now }: Omit<Deps, 'sb1Get'>) {
  return function record(overview: Overview): Promise<void> {
    return store.save(snapshotFromOverview(overview, now())).catch(function failed(err: Error) {
      log.error({ err: err.message }, 'saving the balance snapshot failed');
    });
  };
}

export async function takeSnapshot(deps: Deps): Promise<boolean> {
  const result = await fetchOverview(deps.sb1Get);
  if (!result.ok) {
    if (result.status !== 401 && result.status !== 503) {
      deps.log.warn({ err: result.error, detail: result.detail }, 'balance snapshot skipped');
    }
    return false;
  }
  await snapshotRecorder(deps)(result.overview);
  return true;
}

export function startSnapshotJob(deps: Deps): () => void {
  function run() {
    takeSnapshot(deps).catch(function failed(err: Error) {
      // A network error or timeout; the next run tries again.
      deps.log.warn({ err: err.message }, 'balance snapshot failed');
    });
  }
  const first = setTimeout(run, FIRST_RUN_DELAY_MS);
  const repeat = setInterval(run, SNAPSHOT_INTERVAL_MS);
  return function stop() {
    clearTimeout(first);
    clearInterval(repeat);
  };
}

export function registerSnapshotRoutes(app: FastifyInstance, store: SnapshotStore): void {
  app.get<{ Querystring: { accountKey?: string } }>(
    '/api/snapshots',
    {
      schema: {
        querystring: {
          type: 'object',
          properties: { accountKey: { type: 'string', minLength: 1 } },
        },
      },
    },
    async function history(request): Promise<HistoryResponse | AccountHistoryResponse> {
      const snapshots = await store.list();
      const { accountKey } = request.query;
      if (accountKey !== undefined) {
        return { days: accountHistoryPoints(snapshots, accountKey) };
      }
      return { days: historyPoints(snapshots) };
    },
  );
}
