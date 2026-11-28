import { Router } from 'express';
import { z } from 'zod';
import type { DatabaseSync } from 'node:sqlite';
import { newId } from '../../utils/crypto.js';
import { nowIso, SAO_PAULO_TZ } from '../../utils/timezone.js';
import {
  applyPaymentStatusTransition,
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

export function createAdminFinanceRouter(getDb: () => DatabaseSync): Router {
  const router = Router();

  router.get('/finance/summary', (req, res) => {
    const db = getDb();
    const rawFrom = typeof req.query.from === 'string' && req.query.from ? req.query.from : '';
    const rawTo = typeof req.query.to === 'string' && req.query.to ? req.query.to : '';
    const from = rawFrom
      ? new Date(`${rawFrom}T00:00:00.000-03:00`).toISOString()
      : '2000-01-01T00:00:00.000Z';
    const to = rawTo
      ? new Date(`${rawTo}T23:59:59.999-03:00`).toISOString()
      : '2999-12-31T23:59:59.999Z';

    const byStatus = db
      .prepare(
        `SELECT status, COUNT(*) AS count, COALESCE(SUM(amount_cents), 0) AS total_cents
         FROM payments
         WHERE created_at >= ? AND created_at <= ?
         GROUP BY status`,
      )
      .all(from, to) as Array<{ status: string; count: number; total_cents: number }>;

    const byGateway = db
      .prepare(
        `SELECT gateway, COUNT(*) AS count, COALESCE(SUM(amount_cents), 0) AS total_cents
         FROM payments
         WHERE status = 'approved' AND created_at >= ? AND created_at <= ?
         GROUP BY gateway`,
      )
      .all(from, to) as Array<{ gateway: string; count: number; total_cents: number }>;

    const byMethod = db
      .prepare(
        `SELECT payment_method, COUNT(*) AS count, COALESCE(SUM(amount_cents), 0) AS total_cents
         FROM payments
         WHERE status = 'approved' AND created_at >= ? AND created_at <= ?
         GROUP BY payment_method`,
      )
      .all(from, to) as Array<{ payment_method: string; count: number; total_cents: number }>;

    const approvedPayments = db
      .prepare(
        `SELECT amount_cents, COALESCE(paid_at, created_at) AS ref_date
         FROM payments
         WHERE status = 'approved' AND created_at >= ? AND created_at <= ?`,
      )
      .all(from, to) as Array<{ amount_cents: number; ref_date: string }>;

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
      cur.totalCents += row.amount_cents;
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
      statusMap[row.status] = { count: row.count, totalCents: row.total_cents };
      totalOrders += row.count;
    }

    const approvedCount = statusMap.approved.count;
    const approvedTotal = statusMap.approved.totalCents;
    const averageTicketCents = approvedCount > 0 ? Math.round(approvedTotal / approvedCount) : 0;
    const approvalRatePercent = totalOrders > 0 ? Math.round((approvedCount / totalOrders) * 100) : 0;

    res.json({
      period: { from, to },
      byStatus: statusMap,
      byGateway,
      byMethod,
      monthlySeries,
      averageTicketCents,
      approvalRatePercent,
      totalOrders,
      gateways: listGatewayStatuses(),
    });
  });

  router.get('/finance/payments', (req, res) => {
    const db = getDb();
    const status = typeof req.query.status === 'string' ? req.query.status : '';
    const gateway = typeof req.query.gateway === 'string' ? req.query.gateway : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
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
      sql +=
        ' AND (u.full_name LIKE ? OR u.email LIKE ? OR pr.name LIKE ? OR p.id LIKE ? OR p.provider_payment_id LIKE ?)';
      const like = `%${search}%`;
      params.push(like, like, like, like, like);
    }

    sql += ' ORDER BY p.created_at DESC LIMIT 200';
    const payments = db.prepare(sql).all(...params);
    res.json({ payments });
  });

  router.get('/finance/payments/:id', (req, res) => {
    const db = getDb();
    const payment = db
      .prepare(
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
      )
      .get(req.params.id);

    if (!payment) {
      res.status(404).json({ error: 'Pagamento não encontrado.' });
      return;
    }

    const history = db
      .prepare(
        `SELECT id, action, summary, actor_role, created_at
         FROM audit_logs
         WHERE entity_type = 'payment' AND entity_id = ?
         ORDER BY created_at DESC`,
      )
      .all(req.params.id);

    res.json({ payment, history });
  });

  router.post('/finance/payments/manual', (req, res) => {
    const parsed = manualPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
      return;
    }

    const db = getDb();
    const client = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'member'").get(parsed.data.userId);
    const product = db.prepare('SELECT id FROM products WHERE id = ?').get(parsed.data.productId);
    if (!client || !product) {
      res.status(404).json({ error: 'Cliente ou produto não encontrado.' });
      return;
    }

    const paymentId = newId();
    const now = nowIso();
    db.prepare(
      `INSERT INTO payments (
        id, user_id, product_id, amount_cents, currency, gateway, payment_method,
        provider_payment_id, status, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'BRL', 'manual', ?, ?, 'pending', ?, ?, ?)`,
    ).run(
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
      applyPaymentStatusTransition({
        db,
        paymentId,
        targetStatus: 'approved',
        actorId: req.user!.id,
        actorRole: 'admin',
        ipAddress: req.ip,
      });
    } else {
      recordAuditLog(db, {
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
  });

  router.put('/finance/payments/:id/status', (req, res) => {
    const parsed = updatePaymentStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Status inválido.' });
      return;
    }

    const db = getDb();
    const result = applyPaymentStatusTransition({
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
      db.prepare('UPDATE payments SET notes = ?, updated_at = ? WHERE id = ?').run(
        parsed.data.notes,
        nowIso(),
        req.params.id,
      );
    }

    res.json({ ok: true, enrollmentCreated: result.enrollmentCreated });
  });

  router.put('/finance/payments/:id/notes', (req, res) => {
    const parsed = updatePaymentNotesSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Observações inválidas.' });
      return;
    }

    const db = getDb();
    const existing = db.prepare('SELECT id FROM payments WHERE id = ?').get(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Pagamento não encontrado.' });
      return;
    }

    db.prepare('UPDATE payments SET notes = ?, updated_at = ? WHERE id = ?').run(
      parsed.data.notes,
      nowIso(),
      req.params.id,
    );

    res.json({ ok: true });
  });

  router.get('/finance/gateways', (_req, res) => {
    const db = getDb();
    const settings = db
      .prepare('SELECT active_payment_gateway FROM platform_settings WHERE id = 1')
      .get() as { active_payment_gateway: string };

    res.json({
      activeGateway: settings.active_payment_gateway,
      gateways: listGatewayStatuses(),
    });
  });

  return router;
}
