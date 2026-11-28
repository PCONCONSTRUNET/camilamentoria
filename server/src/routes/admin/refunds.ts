import { Router } from 'express';
import { z } from 'zod';
import type { DbClient } from '../../db/connection.js';
import { nowIso } from '../../utils/timezone.js';
import { applyPaymentStatusTransition } from '../../services/payments/PaymentService.js';
import { createNotification } from '../../services/notifications/NotificationService.js';
import { recordAuditLog } from '../../services/audit.js';

const reviewRefundSchema = z.object({
  adminNotes: z.string().trim().max(1000).optional().default(''),
});

const rejectRefundSchema = z.object({
  adminNotes: z.string().trim().min(3, 'Informe o motivo da recusa ao cliente.').max(1000),
});

export function createAdminRefundsRouter(getDb: () => DbClient): Router {
  const router = Router();

  router.get('/refunds', async (req, res, next) => {
    try {
      const db = getDb();
      const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';

      let sql = `
        SELECT rr.*,
               u.full_name AS client_name,
               u.email AS client_email,
               u.phone AS client_phone,
               u.cpf AS client_cpf,
               pr.name AS product_name,
               pay.amount_cents,
               pay.gateway,
               pay.payment_method,
               pay.status AS payment_status,
               pay.paid_at,
               e.id AS enrollment_id,
               e.status AS enrollment_status
        FROM refund_requests rr
        JOIN users u ON u.id = rr.user_id
        JOIN products pr ON pr.id = rr.product_id
        JOIN payments pay ON pay.id = rr.payment_id
        LEFT JOIN enrollments e ON e.payment_id = pay.id
      `;
      const params: unknown[] = [];
      if (status && ['pending', 'approved', 'rejected'].includes(status)) {
        sql += ' WHERE rr.status = ?';
        params.push(status);
      }
      sql += " ORDER BY CASE WHEN rr.status = 'pending' THEN 0 ELSE 1 END, rr.requested_at DESC";

      const refundRequests = await db.all<Record<string, unknown>>(sql, ...params);

      const countsRows = await db.all<{ status: string; cnt: number }>(
        'SELECT status, COUNT(*) AS cnt FROM refund_requests GROUP BY status',
      );
      const counts = { pending: 0, approved: 0, rejected: 0 };
      for (const row of countsRows) {
        if (row.status === 'pending' || row.status === 'approved' || row.status === 'rejected') {
          counts[row.status] = Number(row.cnt ?? 0);
        }
      }

      res.json({ refundRequests, counts });
    } catch (err) {
      next(err);
    }
  });

  router.post('/refunds/:id/approve', async (req, res, next) => {
    try {
      const parsed = reviewRefundSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: 'Dados inválidos.' });
        return;
      }

      const db = getDb();
      const existing = await db.get<{
        id: string;
        payment_id: string;
        user_id: string;
        product_id: string;
        status: string;
        product_name: string;
        client_name: string;
        amount_cents: number;
      }>(
        `SELECT rr.id, rr.payment_id, rr.user_id, rr.product_id, rr.status,
                pr.name AS product_name, u.full_name AS client_name, pay.amount_cents
         FROM refund_requests rr
         JOIN products pr ON pr.id = rr.product_id
         JOIN users u ON u.id = rr.user_id
         JOIN payments pay ON pay.id = rr.payment_id
         WHERE rr.id = ?
         LIMIT 1`,
        req.params.id,
      );

      if (!existing) {
        res.status(404).json({ error: 'Solicitação de reembolso não encontrada.' });
        return;
      }

      if (existing.status !== 'pending') {
        res.status(409).json({ error: 'Esta solicitação de reembolso já foi analisada.' });
        return;
      }

      const transition = await applyPaymentStatusTransition({
        db,
        paymentId: existing.payment_id,
        targetStatus: 'refunded',
        actorId: req.user!.id,
        actorRole: 'admin',
        ipAddress: req.ip,
      });

      if (!transition.ok) {
        res.status(404).json({ error: 'Pagamento associado não encontrado.' });
        return;
      }

      const now = nowIso();
      await db.run(
        `UPDATE refund_requests
         SET status = 'approved', admin_notes = ?, reviewed_at = ?, reviewed_by = ?
         WHERE id = ?`,
        parsed.data.adminNotes,
        now,
        req.user!.id,
        existing.id,
      );

      await createNotification(db, {
        userId: existing.user_id,
        type: 'admin_announcement',
        title: 'Solicitação de reembolso aprovada',
        body: `Seu pedido de reembolso referente a "${existing.product_name}" foi aprovado pela administração.`,
        linkUrl: '/app/perfil',
        metadata: { refundRequestId: existing.id, paymentId: existing.payment_id },
      });

      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'refund.approved',
        entityType: 'refund_request',
        entityId: existing.id,
        summary: `Reembolso aprovado para ${existing.client_name} (${existing.product_name}, R$ ${(existing.amount_cents / 100).toFixed(2).replace('.', ',')}).`,
        metadata: { paymentId: existing.payment_id, adminNotes: parsed.data.adminNotes },
        ipAddress: req.ip,
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/refunds/:id/reject', async (req, res, next) => {
    try {
      const parsed = rejectRefundSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Informe o motivo da recusa.' });
        return;
      }

      const db = getDb();
      const existing = await db.get<{
        id: string;
        payment_id: string;
        user_id: string;
        status: string;
        product_name: string;
        client_name: string;
      }>(
        `SELECT rr.id, rr.payment_id, rr.user_id, rr.status,
                pr.name AS product_name, u.full_name AS client_name
         FROM refund_requests rr
         JOIN products pr ON pr.id = rr.product_id
         JOIN users u ON u.id = rr.user_id
         WHERE rr.id = ?
         LIMIT 1`,
        req.params.id,
      );

      if (!existing) {
        res.status(404).json({ error: 'Solicitação de reembolso não encontrada.' });
        return;
      }

      if (existing.status !== 'pending') {
        res.status(409).json({ error: 'Esta solicitação de reembolso já foi analisada.' });
        return;
      }

      const now = nowIso();
      await db.run(
        `UPDATE refund_requests
         SET status = 'rejected', admin_notes = ?, reviewed_at = ?, reviewed_by = ?
         WHERE id = ?`,
        parsed.data.adminNotes,
        now,
        req.user!.id,
        existing.id,
      );

      await createNotification(db, {
        userId: existing.user_id,
        type: 'admin_announcement',
        title: 'Atualização sobre seu pedido de reembolso',
        body: `Sua solicitação de reembolso de "${existing.product_name}" foi recusada. Motivo: ${parsed.data.adminNotes}`,
        linkUrl: '/app/perfil',
        metadata: { refundRequestId: existing.id, paymentId: existing.payment_id },
      });

      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'refund.rejected',
        entityType: 'refund_request',
        entityId: existing.id,
        summary: `Reembolso recusado para ${existing.client_name} (${existing.product_name}): ${parsed.data.adminNotes}`,
        metadata: { paymentId: existing.payment_id },
        ipAddress: req.ip,
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
