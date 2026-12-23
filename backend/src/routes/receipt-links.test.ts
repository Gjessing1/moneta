import { expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadConfig } from '../config.js';
import { migrate, openDatabase } from '../db/database.js';

it('links a charge from either side, survives restore, and clears links on purge', async () => {
  const db = openDatabase(':memory:');
  migrate(db);
  const app = await buildApp(loadConfig({ LOG_LEVEL: 'silent' }), db);
  try {
    const date = '2026-11-10';
    db.prepare(
      `INSERT INTO documents
      (id, source, kind, merchant, captured_at, created_at, updated_at)
      VALUES ('receipt-1', 'camera', 'receipt', 'Bookshop', ?, ?, ?)`,
    ).run(date, date, date);
    const charge = {
      accountKey: 'checking',
      transactionId: 'charge-1',
      description: 'Bookshop',
      date,
      amountMinor: -12500,
      currency: 'NOK',
    };
    const url = '/api/receipt-links';
    const bankQuery = url + '?accountKey=checking&transactionId=charge-1';
    const documentQuery = url + '?documentId=receipt-1';
    const link = { documentId: 'receipt-1', documentTitle: 'Bookshop', charge };
    const attach = () =>
      app.inject({ method: 'PUT', url, payload: { documentId: 'receipt-1', charge } });

    expect((await attach()).statusCode).toBe(200);
    expect((await attach()).statusCode).toBe(200);
    expect((await app.inject(documentQuery)).json()).toEqual([link]);
    expect((await app.inject(bankQuery)).json()).toEqual([link]);
    expect((await app.inject(url + '?accountKey=savings&transactionId=charge-1')).json()).toEqual(
      [],
    );

    db.prepare("UPDATE documents SET deleted_at = ? WHERE id = 'receipt-1'").run(date);
    expect((await attach()).statusCode).toBe(404);
    expect((await app.inject(bankQuery)).json()).toEqual([]);
    db.exec("UPDATE documents SET deleted_at = NULL WHERE id = 'receipt-1'");
    expect((await app.inject(bankQuery)).json()).toEqual([link]);

    const unlink = () => app.inject({ method: 'DELETE', url: bankQuery + '&documentId=receipt-1' });
    expect((await unlink()).statusCode).toBe(200);
    expect((await unlink()).statusCode).toBe(200);
    expect((await app.inject(documentQuery)).json()).toEqual([]);

    expect((await attach()).statusCode).toBe(200);
    db.exec("DELETE FROM documents WHERE id = 'receipt-1'");
    expect((await app.inject(bankQuery)).json()).toEqual([]);
    expect(db.prepare('SELECT count(*) AS count FROM receipt_links').get()).toEqual({ count: 0 });
  } finally {
    await app.close();
    db.close();
  }
});
