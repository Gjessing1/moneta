import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import type { Snapshot } from '@moneta/banking/snapshots';
import { registerBankingRoutes } from './banking-routes.js';
import type { Sb1Get, Sb1Result } from './sb1-routes.js';
import { registerSnapshotRoutes, snapshotRecorder, takeSnapshot } from './snapshot-job.js';
import { fileSnapshotStore, memorySnapshotStore } from './snapshot-store.js';

const ACCOUNTS = {
  accounts: [
    { key: 'u', name: 'Brukskonto', balance: 10, type: 'USER', accountProperties: {} },
    { key: 's', name: 'Spar', balance: 5, type: 'SAVING', accountProperties: {} },
  ],
};

function bank(result: Sb1Result): Sb1Get {
  return async function fakeGet() {
    return result;
  };
}

function ok(body: unknown): Sb1Result {
  return {
    ok: true,
    upstream: { status: 200, contentType: 'application/json', body: JSON.stringify(body) },
  };
}

const log = Fastify({ logger: false }).log;
const now = () => new Date('2026-11-18T12:00:00Z');

describe('takeSnapshot', () => {
  it("writes today's balances", async () => {
    const store = memorySnapshotStore();
    expect(await takeSnapshot({ sb1Get: bank(ok(ACCOUNTS)), store, log, now })).toBe(true);
    const snapshot = store.byDate.get('2026-11-18');
    expect(snapshot?.total).toBe(15);
    expect(snapshot?.accounts.map((account) => account.key)).toEqual(['u', 's']);
  });

  it('writes nothing when not connected', async () => {
    const store = memorySnapshotStore();
    const sb1Get = bank({ ok: false, status: 401, error: 'not connected to SpareBank 1' });
    expect(await takeSnapshot({ sb1Get, store, log, now })).toBe(false);
    expect(store.byDate.size).toBe(0);
  });
});

describe('snapshots from the web app', () => {
  it('records the account list the app loads and serves it as history', async () => {
    const store = memorySnapshotStore();
    const app = Fastify({ logger: false });
    const record = snapshotRecorder({ store, log, now });
    registerBankingRoutes(app, bank(ok(ACCOUNTS)), record);
    registerSnapshotRoutes(app, store);
    await app.ready();

    await app.inject({ method: 'GET', url: '/api/accounts' });
    const res = await app.inject({ method: 'GET', url: '/api/snapshots' });
    expect(res.json()).toEqual({ days: [{ date: '2026-11-18', total: 15, held: 15, owed: 0 }] });
    await app.close();
  });

  it('returns only the selected account on dates when it had a saved balance', async () => {
    const store = memorySnapshotStore();
    const app = Fastify({ logger: false });
    registerSnapshotRoutes(app, store);
    const snapshot: Snapshot = {
      date: '2026-11-18',
      takenAt: '2026-11-18T12:00:00.000Z',
      total: 14,
      held: 14,
      owed: 0,
      currency: 'NOK',
      accounts: [{ key: 's/&', name: 'Spar', kind: 'savings', currency: 'NOK', balance: 4 }],
    };
    await store.save(snapshot);
    await store.save({ ...snapshot, date: '2026-11-17', accounts: [] });
    await store.save({
      ...snapshot,
      date: '2026-11-16',
      accounts: [{ ...snapshot.accounts[0]!, balance: 0 }],
    });

    const res = await app.inject('/api/snapshots?accountKey=s%2F%26');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      days: [
        { date: '2026-11-16', balance: 0 },
        { date: '2026-11-18', balance: 4 },
      ],
    });
    const unknown = await app.inject('/api/snapshots?accountKey=unknown');
    expect(unknown.json()).toEqual({ days: [] });
    await app.close();
  });
});

describe('fileSnapshotStore', () => {
  it('keeps one file per day, the latest write winning, and skips damaged files', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'saldo-snapshots-'));
    try {
      const store = fileSnapshotStore(dir);
      const morning: Snapshot = {
        date: '2026-11-18',
        takenAt: '2026-11-18T07:00:00.000Z',
        total: 1,
        held: 1,
        owed: 0,
        currency: 'NOK',
        accounts: [],
      };
      await Promise.all([
        store.save(morning),
        store.save({ ...morning, takenAt: '2026-11-18T20:00:00.000Z', total: 2 }),
      ]);
      await store.save({ ...morning, date: '2026-11-17' });
      await writeFile(join(dir, 'snapshots', '2026-11-16.json'), '{ not json');

      const listed = await store.list();
      expect(listed.map((snapshot) => [snapshot.date, snapshot.total]).sort()).toEqual([
        ['2026-11-17', 1],
        ['2026-11-18', 2],
      ]);
      const raw = await readFile(join(dir, 'snapshots', '2026-11-18.json'), 'utf8');
      expect(JSON.parse(raw).takenAt).toBe('2026-11-18T20:00:00.000Z');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('has no history before the first snapshot', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'saldo-snapshots-'));
    try {
      expect(await fileSnapshotStore(dir).list()).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
