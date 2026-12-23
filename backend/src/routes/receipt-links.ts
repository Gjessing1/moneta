import { isCharge, validLinkKey, type Charge, type ReceiptLink } from '@moneta/core/receipt-links';
import type { FastifyInstance } from 'fastify';
import type { Db } from '../db/database.js';

type LinkQuery = { documentId?: string; accountKey?: string; transactionId?: string };
type LinkRow = Charge & { documentId: string; documentTitle: string };

export function registerReceiptLinkRoutes(app: FastifyInstance, db: Db): void {
  const select = `SELECT d.id AS documentId,
    COALESCE(NULLIF(d.purchased_item, ''), NULLIF(d.merchant, ''), NULLIF(d.mail_subject, ''), 'Document') AS documentTitle,
    l.account_key AS accountKey, l.transaction_id AS transactionId,
    l.description, l.date, l.amount_minor AS amountMinor, l.currency
    FROM receipt_links l JOIN documents d ON d.id = l.document_id
    WHERE d.deleted_at IS NULL`;

  app.get<{ Querystring: LinkQuery }>('/api/receipt-links', async function list(request, reply) {
    reply.header('Cache-Control', 'no-store');
    const { documentId, accountKey, transactionId } = request.query;
    let rows: LinkRow[];
    if (validLinkKey(documentId) && accountKey === undefined && transactionId === undefined) {
      rows = db
        .prepare<LinkQuery, LinkRow>(
          `${select}
        AND l.document_id = @documentId ORDER BY l.date DESC, l.transaction_id`,
        )
        .all({ documentId });
    } else if (
      documentId === undefined &&
      validLinkKey(accountKey) &&
      validLinkKey(transactionId)
    ) {
      rows = db
        .prepare<LinkQuery, LinkRow>(
          `${select}
        AND l.account_key = @accountKey AND l.transaction_id = @transactionId ORDER BY documentTitle, d.id`,
        )
        .all({ accountKey, transactionId });
    } else {
      return reply.code(400).send({ error: 'Choose a document or a bank charge.' });
    }
    return rows.map(function toLink({ documentId, documentTitle, ...charge }): ReceiptLink {
      return { documentId, documentTitle, charge };
    });
  });

  app.put<{ Body: { documentId?: unknown; charge?: unknown } }>(
    '/api/receipt-links',
    async function attach(request, reply) {
      const { documentId, charge } = request.body ?? {};
      if (!validLinkKey(documentId) || !isCharge(charge)) {
        return reply.code(400).send({ error: 'Choose an archived document and a booked charge.' });
      }
      const result = db
        .prepare(
          `INSERT INTO receipt_links
        (document_id, account_key, transaction_id, description, date, amount_minor, currency)
        SELECT id, @accountKey, @transactionId, @description, @date, @amountMinor, @currency
        FROM documents WHERE id = @documentId AND deleted_at IS NULL
        ON CONFLICT (document_id, account_key, transaction_id) DO UPDATE SET
          description = excluded.description, date = excluded.date,
          amount_minor = excluded.amount_minor, currency = excluded.currency`,
        )
        .run({ documentId, ...charge });
      if (result.changes === 0)
        return reply.code(404).send({ error: 'Document not in the archive.' });
      return { ok: true };
    },
  );

  app.delete<{ Querystring: LinkQuery }>(
    '/api/receipt-links',
    async function detach(request, reply) {
      const { documentId, accountKey, transactionId } = request.query;
      if (!validLinkKey(documentId) || !validLinkKey(accountKey) || !validLinkKey(transactionId)) {
        return reply.code(400).send({ error: 'Choose a document and a bank charge.' });
      }
      db.prepare(
        `DELETE FROM receipt_links WHERE document_id = ? AND account_key = ? AND transaction_id = ?`,
      ).run(documentId, accountKey, transactionId);
      return { ok: true };
    },
  );
}
