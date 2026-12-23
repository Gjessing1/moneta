import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { Config } from '../config.js';
import { registerBankingRoutes } from './banking-routes.js';
import { registerSb1Routes, type Sb1Deps } from './sb1-routes.js';
import { fileTokenStore } from './sb1-token-store.js';
import { registerSnapshotRoutes, snapshotRecorder, startSnapshotJob } from './snapshot-job.js';
import { fileSnapshotStore } from './snapshot-store.js';
import { registerTransferRoutes } from './transfer-routes.js';

export type BankingOptions = Partial<Pick<Sb1Deps, 'fetch' | 'now' | 'store'>> & { jobs?: boolean };

export function registerBanking(app: FastifyInstance, config: Config, options: BankingOptions) {
  app.addHook('onRequest', async function avoidCachingBankResponses(_request, reply) {
    reply.header('Cache-Control', 'no-store');
    reply.header('Referrer-Policy', 'no-referrer');
  });

  const dataDir = join(config.dataDir, 'banking');
  const now = options.now ?? (() => new Date());
  const bank = registerSb1Routes(app, {
    client: config.sb1,
    appUrl: config.bankingUrl,
    store: options.store ?? fileTokenStore(dataDir),
    fetch: options.fetch,
    now,
  });
  const store = fileSnapshotStore(dataDir);
  const deps = { sb1Get: bank.get, store, log: app.log, now };
  registerBankingRoutes(app, bank.get, snapshotRecorder(deps), now);
  registerSnapshotRoutes(app, store);
  registerTransferRoutes(app, bank, now);

  if (options.jobs && config.sb1) {
    let stop: (() => void) | undefined;
    app.addHook('onReady', async function startJob() {
      stop = startSnapshotJob(deps);
    });
    app.addHook('onClose', async function stopJob() {
      stop?.();
    });
  }
}
