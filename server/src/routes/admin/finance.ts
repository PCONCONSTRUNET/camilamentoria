import { Router } from 'express';
import { z } from 'zod';
import type { DbClient } from '../../db/connection.js';
import { newId } from '../../utils/crypto.js';
import { nowIso, SAO_PAULO_TZ } from '../../utils/timezone.js';
import {
  applyPaymentStatusTransition,
  expireStalePendingPayments,
  listGatewayStatuses,
} from '../../services/payments/PaymentService.js';
import { recordAuditLog } from '../../services/audit.js';

const manualPaymentSchema = z.object({
  userId: z.string().min(1, 'Selecione o cliente.'),
  productId: z.string().min(1, 'Selecione o produto.'),
  amountCents: z.number().int().min(0),
  paymentMethod: z.enum(['pix', 'credit_card', 'manual']).default('manual'),
  status: z.enum(['pending', 'approved']).default('approved'),
  notes: z.string().optional().default(''),
});

const updatePaymentStatusSchema = z.object({
  status: z.enum(['pending', 'approved', 'refused', 'refunded', 'canceled']),
  notes: z.string().max(1000).optional(),
});

const updatePaymentNotesSchema = z.object({
  notes: z.string().max(1000),
});

export function createAdminFinanceRouter(getDb: () => DbClient): Router {
  const router = Router();

  router.get('/finance/summary', async (req, res, next) => {
    try {
      const db = getDb();
      await expireStalePendingPayments(db);
      const rawFrom = typeof req.query.from === 'string' && req.query.from ? req.query.from : '';
      const rawTo = typeof req.query.to === 'string' && req.query.to ? req.query.to : '';
      const from = rawFrom
        ? new Date(`${rawFrom}T00:00:00.000-03:00`).toISOString()
        : '2000-01-01T00:00:00.000Z';
      const to = rawTo
        ? new Date(`${rawTo}T23:59:59.999-03:00`).toISOString()
        : '2999-12-31T23:59:59.999Z';

      const byStatus = await db.all<{ status: string; count: number; total_cents: number }>(
        `SELECT status, COUNT(*) AS count, COALESCE(SUM(amount_cents), 0) AS total_cents
         FROM payments
         WHERE created_at >= ? AND created_at <= ?
         GROUP BY status`,
        from,
        to,
      );

      const byGateway = await db.all<{ gateway: string; count: number; total_cents: number }>(
        `SELECT gateway, COUNT(*) AS count, COALESCE(SUM(amount_cents), 0) AS total_cents
         FROM payments
         WHERE status = 'approved' AND created_at >= ? AND created_at <= ?
         GROUP BY gateway`,
        from,
        to,
      );

      const byMethod = await db.all<{ payment_method: string; count: number; total_cents: number }>(
        `SELECT payment_method, COUNT(*) AS count, COALESCE(SUM(amount_cents), 0) AS total_cents
         FROM payments
         WHERE status = 'approved' AND created_at >= ? AND created_at <= ?
         GROUP BY payment_method`,
        from,
        to,
      );

      const approvedPayments = await db.all<{ amount_cents: number; ref_date: string }>(
        `SELECT amount_cents, COALESCE(paid_at, created_at) AS ref_date
         FROM payments
         WHERE status = 'approved' AND created_at >= ? AND created_at <= ?`,
        from,
        to,
      );

      const monthMap = new Map<string, { monthKey: string; label: string; totalCents: number; count: number }>();
      for (const row of approvedPayments) {
        const d = new Date(row.ref_date);
        const monthKey = new Intl.DateTimeFormat('en-CA', {
          timeZone: SAO_PAULO_TZ,
          year: 'numeric',
          month: '2-digit',
        }).format(d);
        const label = new Intl.DateTimeFormat('pt-BR', {
          timeZone: SAO_PAULO_TZ,
          month: 'short',
          year: '2-digit',
        }).format(d);
        const cur = monthMap.get(monthKey) ?? { monthKey, label, totalCents: 0, count: 0 };
        cur.totalCents += Number(row.amount_cents ?? 0);
        cur.count += 1;
        monthMap.set(monthKey, cur);
      }

      const monthlySeries = Array.from(monthMap.values())
        .sort((a, b) => a.monthKey.localeCompare(b.monthKey))
        .slice(-6);

      const statusMap: Record<string, { count: number; totalCents: number }> = {
        approved: { count: 0, totalCents: 0 },
        pending: { count: 0, totalCents: 0 },
        refused: { count: 0, totalCents: 0 },
        refunded: { count: 0, totalCents: 0 },
        canceled: { count: 0, totalCents: 0 },
      };
      let totalOrders = 0;
      for (const row of byStatus) {
        const count = Number(row.count ?? 0);
        statusMap[row.status] = { count, totalCents: Number(row.total_cents ?? 0) };
        totalOrders += count;
      }

      const approvedCount = statusMap.approved.count;
      const approvedTotal = statusMap.approved.totalCents;
      const averageTicketCents = approvedCount > 0 ? Math.round(approvedTotal / approvedCount) : 0;
      const approvalRatePercent = totalOrders > 0 ? Math.round((approvedCount / totalOrders) * 100) : 0;

      res.json({
        period: { from, to },
        byStatus: statusMap,
        byGateway: byGateway.map((g) => ({
          ...g,
          count: Number(g.count ?? 0),
          total_cents: Number(g.total_cents ?? 0),
        })),
        byMethod: byMethod.map((m) => ({
          ...m,
          count: Number(m.count ?? 0),
          total_cents: Number(m.total_cents ?? 0),
        })),
        monthlySeries,
        averageTicketCents,
        approvalRatePercent,
        totalOrders,
        gateways: listGatewayStatuses(),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/finance/payments', async (req, res, next) => {
    try {
      const db = getDb();
      await expireStalePendingPayments(db);
      const status = typeof req.query.status === 'string' ? req.query.status : '';
      const gateway = typeof req.query.gateway === 'string' ? req.query.gateway : '';
      const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
      const rawFrom = typeof req.query.from === 'string' && req.query.from ? req.query.from : '';
      const rawTo = typeof req.query.to === 'string' && req.query.to ? req.query.to : '';

      let sql = `
        SELECT p.*,
               u.full_name AS client_name,
               u.email AS client_email,
               u.phone AS client_phone,
               u.cpf AS client_cpf,
               pr.name AS product_name,
               pr.billing_cycle AS product_billing_cycle,
               e.id AS enrollment_id,
               e.status AS enrollment_status,
               e.expires_at AS enrollment_expires_at
        FROM payments p
        JOIN users u ON u.id = p.user_id
        JOIN products pr ON pr.id = p.product_id
        LEFT JOIN enrollments e ON e.payment_id = p.id
        WHERE 1=1
      `;
      const params: string[] = [];

      if (rawFrom) {
        sql += ' AND p.created_at >= ?';
        params.push(new Date(`${rawFrom}T00:00:00.000-03:00`).toISOString());
      }
      if (rawTo) {
        sql += ' AND p.created_at <= ?';
        params.push(new Date(`${rawTo}T23:59:59.999-03:00`).toISOString());
      }

      if (status && ['pending', 'approved', 'refused', 'refunded', 'canceled'].includes(status)) {
        sql += ' AND p.status = ?';
        params.push(status);
      }
      if (gateway && ['efi', 'mercadopago', 'stripe', 'manual'].includes(gateway)) {
        sql += ' AND p.gateway = ?';
        params.push(gateway);
      }
      if (search) {
        sql += ` AND (
          LOWER(u.full_name) LIKE ? OR LOWER(u.email) LIKE ? OR LOWER(pr.name) LIKE ?
          OR LOWER(p.id) LIKE ? OR LOWER(COALESCE(p.provider_payment_id, '')) LIKE ?
        )`;
        const like = `%${search}%`;
        params.push(like, like, like, like, like);
      }

      sql += ' ORDER BY p.created_at DESC LIMIT 200';
      const payments = await db.all(sql, ...params);
      res.json({ payments });
    } catch (err) {
      next(err);
    }
  });

  router.get('/finance/payments/:id', async (req, res, next) => {
    try {
      const db = getDb();
      const payment = await db.get(
        `SELECT p.*,
                u.full_name AS client_name,
                u.email AS client_email,
                u.phone AS client_phone,
                pr.name AS product_name,
                pr.billing_cycle AS product_billing_cycle,
                e.id AS enrollment_id,
                e.status AS enrollment_status,
                e.expires_at AS enrollment_expires_at
         FROM payments p
         JOIN users u ON u.id = p.user_id
         JOIN products pr ON pr.id = p.product_id
         LEFT JOIN enrollments e ON e.payment_id = p.id
         WHERE p.id = ?
         LIMIT 1`,
        req.params.id,
      );

      if (!payment) {
        res.status(404).json({ error: 'Pagamento não encontrado.' });
        return;
      }

      const history = await db.all(
        `SELECT id, action, summary, actor_role, created_at
         FROM audit_logs
         WHERE entity_type = 'payment' AND entity_id = ?
         ORDER BY created_at DESC`,
        req.params.id,
      );

      res.json({ payment, history });
    } catch (err) {
      next(err);
    }
  });

  router.post('/finance/payments/manual', async (req, res, next) => {
    try {
      const parsed = manualPaymentSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }

      const db = getDb();
      const client = await db.get(
        "SELECT id FROM users WHERE id = ? AND role = 'member'",
        parsed.data.userId,
      );
      const product = await db.get('SELECT id FROM products WHERE id = ?', parsed.data.productId);
      if (!client || !product) {
        res.status(404).json({ error: 'Cliente ou produto não encontrado.' });
        return;
      }

      const paymentId = newId();
      const now = nowIso();
      await db.run(
        `INSERT INTO payments (
          id, user_id, product_id, amount_cents, currency, gateway, payment_method,
          provider_payment_id, status, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'BRL', 'manual', ?, ?, 'pending', ?, ?, ?)`,
        paymentId,
        parsed.data.userId,
        parsed.data.productId,
        parsed.data.amountCents,
        parsed.data.paymentMethod,
        `manual-${paymentId.slice(0, 10)}`,
        parsed.data.notes,
        now,
        now,
      );

      if (parsed.data.status === 'approved') {
        await applyPaymentStatusTransition({
          db,
          paymentId,
          targetStatus: 'approved',
          actorId: req.user!.id,
          actorRole: 'admin',
          ipAddress: req.ip,
        });
      } else {
        await recordAuditLog(db, {
          actorId: req.user!.id,
          actorRole: 'admin',
          action: 'payment.manual_created',
          entityType: 'payment',
          entityId: paymentId,
          summary: 'Pagamento manual pendente registrado.',
          ipAddress: req.ip,
        });
      }

      res.status(201).json({ id: paymentId });
    } catch (err) {
      next(err);
    }
  });

  router.put('/finance/payments/:id/status', async (req, res, next) => {
    try {
      const parsed = updatePaymentStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Status inválido.' });
        return;
      }

      const db = getDb();
      const result = await applyPaymentStatusTransition({
        db,
        paymentId: req.params.id,
        targetStatus: parsed.data.status,
        actorId: req.user!.id,
        actorRole: 'admin',
        ipAddress: req.ip,
      });

      if (!result.ok) {
        res.status(404).json({ error: 'Pagamento não encontrado.' });
        return;
      }

      if (parsed.data.notes !== undefined) {
        await db.run(
          'UPDATE payments SET notes = ?, updated_at = ? WHERE id = ?',
          parsed.data.notes,
          nowIso(),
          req.params.id,
        );
      }

      res.json({ ok: true, enrollmentCreated: result.enrollmentCreated });
    } catch (err) {
      next(err);
    }
  });

  router.put('/finance/payments/:id/notes', async (req, res, next) => {
    try {
      const parsed = updatePaymentNotesSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Observações inválidas.' });
        return;
      }

      const db = getDb();
      const existing = await db.get('SELECT id FROM payments WHERE id = ?', req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Pagamento não encontrado.' });
        return;
      }

      await db.run(
        'UPDATE payments SET notes = ?, updated_at = ? WHERE id = ?',
        parsed.data.notes,
        nowIso(),
        req.params.id,
      );

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.get('/finance/gateways', async (_req, res, next) => {
    try {
      const db = getDb();
      const settings = await db.get<{ active_payment_gateway: string }>(
        'SELECT active_payment_gateway FROM platform_settings WHERE id = 1',
      );

      res.json({
        activeGateway: settings?.active_payment_gateway ?? 'none',
        gateways: listGatewayStatuses(),
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
