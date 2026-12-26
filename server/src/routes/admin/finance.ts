import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import type { DbClient, DbExecutor } from '../../db/connection.js';
import { newId } from '../../utils/crypto.js';
import { nowIso, SAO_PAULO_TZ } from '../../utils/timezone.js';
import {
  applyPaymentStatusTransition,
  expireStalePendingPayments,
  isCardUnderReview,
  listGatewayStatuses,
} from '../../services/payments/PaymentService.js';
import { recordAuditLog } from '../../services/audit.js';

const paymentLinkCreateSchema = z.object({
  title: z.string().trim().min(2, 'Informe o título da cobrança.').max(140),
  description: z.string().trim().max(500).optional().default(''),
  amountCents: z.number().int().min(100, 'Valor mínimo de R$ 1,00.'),
  productId: z.string().trim().optional().nullable(),
  allowPix: z.boolean().optional().default(true),
  allowCard: z.boolean().optional().default(true),
});

const paymentLinkUpdateSchema = z.object({
  title: z.string().trim().min(2).max(140).optional(),
  description: z.string().trim().max(500).optional(),
  amountCents: z.number().int().min(100).optional(),
  productId: z.string().trim().optional().nullable(),
  allowPix: z.boolean().optional(),
  allowCard: z.boolean().optional(),
  active: z.boolean().optional(),
});

function slugifyTitle(title: string): string {
  const base = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  const suffix = newId().replace(/[^a-z0-9]/gi, '').slice(0, 5).toLowerCase();
  return `${base || 'cobranca'}-${suffix}`;
}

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

function formatCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[;"\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function formatDateBrSp(iso: string | null | undefined): string {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: SAO_PAULO_TZ,
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatBrlPlain(cents: number | null | undefined): string {
  return (Number(cents ?? 0) / 100).toFixed(2).replace('.', ',');
}

function formatCpfPlain(cpf: string | null | undefined): string {
  const digits = String(cpf ?? '').replace(/\D/g, '');
  if (digits.length !== 11) return cpf ? String(cpf) : '';
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
}

function buildFinancePaymentsQuery(query: Record<string, unknown>, limit: number | null) {
  const status = typeof query.status === 'string' ? query.status : '';
  const gateway = typeof query.gateway === 'string' ? query.gateway : '';
  const source = typeof query.source === 'string' ? query.source : '';
  const search = typeof query.search === 'string' ? query.search.trim().toLowerCase() : '';
  const rawFrom = typeof query.from === 'string' && query.from ? query.from : '';
  const rawTo = typeof query.to === 'string' && query.to ? query.to : '';

  let sql = `
    SELECT p.*,
           u.full_name AS client_name,
           u.email AS client_email,
           u.phone AS client_phone,
           u.cpf AS client_cpf,
           COALESCE(NULLIF(p.custom_title, ''), pr.name) AS product_name,
           pr.billing_cycle AS product_billing_cycle,
           pl.slug AS payment_link_slug,
           e.id AS enrollment_id,
           e.status AS enrollment_status,
           e.expires_at AS enrollment_expires_at
    FROM payments p
    JOIN users u ON u.id = p.user_id
    JOIN products pr ON pr.id = p.product_id
    LEFT JOIN payment_links pl ON pl.id = p.payment_link_id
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
  if (source === 'payment_links') {
    sql += ' AND p.payment_link_id IS NOT NULL';
  } else if (source === 'catalog') {
    sql += ' AND p.payment_link_id IS NULL';
  }
  if (search) {
    sql += ` AND (
      LOWER(u.full_name) LIKE ? OR LOWER(u.email) LIKE ? OR LOWER(COALESCE(NULLIF(p.custom_title, ''), pr.name)) LIKE ?
      OR LOWER(p.id) LIKE ? OR LOWER(COALESCE(p.provider_payment_id, '')) LIKE ? OR LOWER(COALESCE(u.cpf, '')) LIKE ?
    )`;
    const like = `%${search}%`;
    params.push(like, like, like, like, like, like);
  }

  sql += ' ORDER BY p.created_at DESC';
  if (limit !== null) {
    sql += ` LIMIT ${limit}`;
  }

  return { sql, params };
}

interface ClearableRow {
  id: string;
  gateway: string;
  status: string;
  provider_payment_id: string | null;
  payment_method: string;
  created_at: string;
}

/**
 * Only orders that never moved money through a gateway may be wiped. Once the gateway accepts an
 * order, its 'pending-*' placeholder ID is replaced, so an approved/refunded order with a gateway ID
 * may be a real sale, and a recent unpaid one may still be paid.
 */
function isClearablePayment(p: ClearableRow): boolean {
  if (p.gateway === 'manual' || (p.provider_payment_id ?? '').startsWith('pending-')) return true;
  if (p.status === 'approved' || p.status === 'refunded') return false;
  if (p.status === 'pending' && isCardUnderReview(p)) return false;
  return Date.now() - new Date(p.created_at).getTime() > 60 * 60_000;
}

/** Redemptions are removed along with their payments, so free those coupon uses. */
async function recountCouponUses(tx: DbExecutor): Promise<void> {
  await tx.run(
    `UPDATE coupons SET used_count = (
       SELECT COUNT(*) FROM coupon_redemptions cr
       WHERE cr.coupon_id = coupons.id AND cr.status = 'redeemed'
     )`,
  );
}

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
      const { sql, params } = buildFinancePaymentsQuery(req.query as Record<string, unknown>, 200);
      const payments = await db.all(sql, ...params);
      res.json({ payments });
    } catch (err) {
      next(err);
    }
  });

  router.get('/finance/export.csv', async (req, res, next) => {
    try {
      const db = getDb();
      await expireStalePendingPayments(db);
      const { sql, params } = buildFinancePaymentsQuery(req.query as Record<string, unknown>, 5000);
      const rows = await db.all<{
        id: string;
        created_at: string;
        paid_at: string | null;
        payment_link_id: string | null;
        payment_link_slug: string | null;
        product_name: string;
        status: string;
        payment_method: string;
        installments: number | null;
        amount_cents: number;
        base_amount_cents: number | null;
        card_fee_cents: number | null;
        client_name: string;
        client_cpf: string | null;
        client_email: string;
        client_phone: string | null;
        gateway: string;
        provider_payment_id: string | null;
      }>(sql, ...params);

      const statusLabels: Record<string, string> = {
        approved: 'Aprovado',
        pending: 'Pendente',
        refused: 'Recusado',
        refunded: 'Reembolsado',
        canceled: 'Cancelado',
      };
      const methodLabels: Record<string, string> = {
        pix: 'Pix',
        credit_card: 'Cartão de Crédito',
        manual: 'Manual',
      };

      const headers = [
        'Data Criação',
        'Data Pagamento',
        'ID Interno',
        'Origem',
        'Link Slug',
        'Descrição / Produto',
        'Status',
        'Método',
        'Parcelas',
        'Valor Cobrado (R$)',
        'Valor Base (R$)',
        'Taxa Cartão Repassada (R$)',
        'Nome Pagador',
        'CPF Pagador',
        'E-mail Pagador',
        'Telefone Pagador',
        'Gateway',
        'ID Transação Gateway',
      ];

      const lines = [
        headers.map(formatCsvCell).join(';'),
        ...rows.map((r) =>
          [
            formatDateBrSp(r.created_at),
            formatDateBrSp(r.paid_at),
            r.id,
            r.payment_link_id ? 'Link de Pagamento' : 'Catálogo / Manual',
            r.payment_link_slug ?? '',
            r.product_name,
            statusLabels[r.status] ?? r.status,
            methodLabels[r.payment_method] ?? r.payment_method,
            r.installments ?? 1,
            formatBrlPlain(r.amount_cents),
            formatBrlPlain(r.base_amount_cents ?? r.amount_cents),
            formatBrlPlain(r.card_fee_cents ?? 0),
            r.client_name,
            formatCpfPlain(r.client_cpf),
            r.client_email,
            r.client_phone ?? '',
            r.gateway,
            r.provider_payment_id ?? '',
          ]
            .map(formatCsvCell)
            .join(';'),
        ),
      ];

      await recordAuditLog(db, {
        actorId: req.user?.id ?? null,
        actorRole: 'admin',
        action: 'finance.export_csv',
        entityType: 'payment',
        entityId: null,
        summary: `Relatório CSV financeiro exportado (${rows.length} registro(s)).`,
        metadata: { count: rows.length },
        ipAddress: req.ip ?? null,
      });

      const dateTag = new Intl.DateTimeFormat('en-CA', { timeZone: SAO_PAULO_TZ }).format(new Date());
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="financeiro-mentoria-elo-${dateTag}.csv"`);
      res.setHeader('Cache-Control', 'no-store');
      res.send(`\uFEFF${lines.join('\r\n')}`);
    } catch (err) {
      next(err);
    }
  });

  // Polled by the open admin panel to announce sales. Payments typed in by the admin are not news.
  router.get('/finance/new-sales', async (req, res, next) => {
    try {
      const now = Date.now();
      const requested = typeof req.query.since === 'string' ? Date.parse(req.query.since) : NaN;
      // Look slightly back: an approval may be committed after its own timestamp
      const from = (Number.isFinite(requested) ? requested : now) - 2 * 60_000;
      // Every relevant action is audited, so this changes whenever the panel has something new
      const last = await getDb().get<{ audit: string | null; payment: string | null }>(
        `SELECT (SELECT MAX(created_at) FROM audit_logs) AS audit,
                (SELECT MAX(updated_at) FROM payments) AS payment`,
      );
      const rows = await getDb().all<Record<string, unknown>>(
        `SELECT p.id, p.amount_cents, u.full_name AS client_name,
                COALESCE(NULLIF(p.custom_title, ''), pr.name) AS product_name
         FROM payments p
         JOIN users u ON u.id = p.user_id
         JOIN products pr ON pr.id = p.product_id
         WHERE p.status = 'approved' AND p.gateway != 'manual' AND p.paid_at >= ?
         ORDER BY p.paid_at DESC
         LIMIT 20`,
        new Date(from).toISOString(),
      );
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        now: new Date(now).toISOString(),
        revision: `${last?.audit ?? ''}|${last?.payment ?? ''}`,
        sales: rows.map((r) => ({
          id: r.id,
          clientName: r.client_name,
          productName: r.product_name,
          amountCents: Number(r.amount_cents ?? 0),
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/finance/clearable-payments', async (_req, res, next) => {
    try {
      const db = getDb();
      const all = await db.all<ClearableRow>('SELECT * FROM payments ORDER BY created_at DESC');
      const payments = all.filter(isClearablePayment);
      const ids = new Set(payments.map((p) => p.id));
      const related = async (table: 'refund_requests' | 'coupon_redemptions') =>
        (await db.all<{ payment_id: string }>(`SELECT * FROM ${table}`)).filter((r) =>
          ids.has(r.payment_id),
        );
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        payments,
        refundRequests: await related('refund_requests'),
        couponRedemptions: await related('coupon_redemptions'),
        keptCount: all.length - payments.length,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/finance/clear-payments', async (req, res, next) => {
    try {
      const parsed = z
        .object({ paymentIds: z.array(z.string().min(1)).min(1).max(20_000) })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Nenhum pagamento selecionado para limpeza.' });
        return;
      }

      const db = getDb();
      const requested = new Set(parsed.data.paymentIds);
      const deleted = await db.transaction(async (tx) => {
        const rows = (
          await tx.all<ClearableRow>(
            `SELECT id, gateway, status, provider_payment_id, payment_method, created_at FROM payments${
              db.kind === 'postgres' ? ' FOR UPDATE' : ''
            }`,
          )
        ).filter((p) => requested.has(p.id) && isClearablePayment(p));

        for (let i = 0; i < rows.length; i += 500) {
          const ids = rows.slice(i, i + 500).map((r) => r.id);
          await tx.run(`DELETE FROM payments WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids);
        }
        await recountCouponUses(tx);
        await recordAuditLog(tx, {
          actorId: req.user!.id,
          actorRole: 'admin',
          action: 'finance.payments_cleared',
          entityType: 'payment',
          entityId: null,
          summary: `Limpeza de pagamentos de teste: ${rows.length} registro(s) apagado(s).`,
          metadata: { count: rows.length },
          ipAddress: req.ip,
        });
        return rows.length;
      });

      res.json({ ok: true, deleted });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/finance/payments/:id', async (req, res, next) => {
    try {
      const db = getDb();
      const id = req.params.id;
      const payment = await db.get<ClearableRow & { amount_cents: number; client_name: string }>(
        `SELECT p.*, u.full_name AS client_name
         FROM payments p JOIN users u ON u.id = p.user_id
         WHERE p.id = ? LIMIT 1`,
        id,
      );
      if (!payment) {
        res.status(404).json({ error: 'Pagamento não encontrado.' });
        return;
      }
      if (payment.status === 'pending' && !isClearablePayment(payment)) {
        res.status(409).json({
          error: 'Esta cobrança ainda pode ser paga. Aguarde 1 hora ou cancele o pedido antes de excluir.',
        });
        return;
      }

      const backup = {
        payment,
        refundRequests: await db.all('SELECT * FROM refund_requests WHERE payment_id = ?', id),
        couponRedemptions: await db.all('SELECT * FROM coupon_redemptions WHERE payment_id = ?', id),
      };
      await db.transaction(async (tx) => {
        await tx.run('DELETE FROM payments WHERE id = ?', id);
        await recountCouponUses(tx);
        await recordAuditLog(tx, {
          actorId: req.user!.id,
          actorRole: 'admin',
          action: 'payment.deleted',
          entityType: 'payment',
          entityId: id,
          summary: `Pagamento excluído: ${payment.client_name}, R$ ${formatBrlPlain(payment.amount_cents)} (${payment.gateway}, ${payment.status}).`,
          metadata: { providerPaymentId: payment.provider_payment_id },
          ipAddress: req.ip,
        });
      });
      res.json({ ok: true, backup });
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
                COALESCE(NULLIF(p.custom_title, ''), pr.name) AS product_name,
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

  // Payment Links CRUD
  router.get('/finance/payment-links', async (_req, res, next) => {
    try {
      const db = getDb();
      const rows = await db.all<Record<string, unknown>>(
        `SELECT pl.*,
                pr.name AS product_name,
                (SELECT COUNT(*) FROM payments pay WHERE pay.payment_link_id = pl.id) AS orders_count,
                (SELECT COUNT(*) FROM payments pay WHERE pay.payment_link_id = pl.id AND pay.status = 'approved') AS approved_count,
                (SELECT COALESCE(SUM(pay.amount_cents), 0) FROM payments pay WHERE pay.payment_link_id = pl.id AND pay.status = 'approved') AS approved_cents
         FROM payment_links pl
         LEFT JOIN products pr ON pr.id = pl.product_id
         ORDER BY pl.created_at DESC
         LIMIT 100`,
      );
      const baseUrl = env.appUrl.replace(/\/+$/, '');
      res.json({
        paymentLinks: rows.map((r) => ({
          ...r,
          active: r.active === 1,
          allow_pix: r.allow_pix === 1,
          allow_card: r.allow_card === 1,
          orders_count: Number(r.orders_count ?? 0),
          approved_count: Number(r.approved_count ?? 0),
          approved_cents: Number(r.approved_cents ?? 0),
          url: `${baseUrl}/pagar/${String(r.slug)}`,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/finance/payment-links', async (req, res, next) => {
    try {
      const parsed = paymentLinkCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }
      const d = parsed.data;
      if (!d.allowPix && !d.allowCard) {
        res.status(400).json({ error: 'Habilite ao menos Pix ou Cartão de Crédito.' });
        return;
      }

      const db = getDb();
      let resolvedProductId: string | null = null;
      if (d.productId) {
        const prod = await db.get<{ id: string }>(
          "SELECT id FROM products WHERE id = ? AND id != 'custom-link-avulso' LIMIT 1",
          d.productId,
        );
        if (!prod) {
          res.status(404).json({ error: 'Produto vinculado não encontrado.' });
          return;
        }
        resolvedProductId = prod.id;
      }

      const id = newId();
      const slug = slugifyTitle(d.title);
      const now = nowIso();

      await db.run(
        `INSERT INTO payment_links (
          id, slug, title, description, amount_cents, product_id,
          active, allow_pix, allow_card, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`,
        id,
        slug,
        d.title,
        d.description,
        d.amountCents,
        resolvedProductId,
        d.allowPix ? 1 : 0,
        d.allowCard ? 1 : 0,
        req.user!.id,
        now,
        now,
      );

      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'payment_link.created',
        entityType: 'payment_link',
        entityId: id,
        summary: `Link de pagamento criado: ${d.title} (R$ ${(d.amountCents / 100).toFixed(2).replace('.', ',')})`,
        ipAddress: req.ip,
      });

      const created = await db.get<Record<string, unknown>>(
        `SELECT pl.*, pr.name AS product_name
         FROM payment_links pl
         LEFT JOIN products pr ON pr.id = pl.product_id
         WHERE pl.id = ? LIMIT 1`,
        id,
      );

      const url = `${env.appUrl.replace(/\/+$/, '')}/pagar/${slug}`;
      res.status(201).json({
        paymentLink: created
          ? {
              ...created,
              active: created.active === 1,
              allow_pix: created.allow_pix === 1,
              allow_card: created.allow_card === 1,
              orders_count: 0,
              approved_count: 0,
              approved_cents: 0,
              url,
            }
          : null,
        url,
      });
    } catch (err) {
      next(err);
    }
  });

  router.put('/finance/payment-links/:id', async (req, res, next) => {
    try {
      const parsed = paymentLinkUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }

      const db = getDb();
      const existing = await db.get<{
        id: string;
        title: string;
        description: string;
        amount_cents: number;
        product_id: string | null;
        allow_pix: number;
        allow_card: number;
        active: number;
      }>('SELECT * FROM payment_links WHERE id = ? LIMIT 1', req.params.id);

      if (!existing) {
        res.status(404).json({ error: 'Link de pagamento não encontrado.' });
        return;
      }

      const d = parsed.data;
      const nextAllowPix = d.allowPix !== undefined ? (d.allowPix ? 1 : 0) : existing.allow_pix;
      const nextAllowCard = d.allowCard !== undefined ? (d.allowCard ? 1 : 0) : existing.allow_card;
      if (!nextAllowPix && !nextAllowCard) {
        res.status(400).json({ error: 'Habilite ao menos Pix ou Cartão de Crédito.' });
        return;
      }

      await db.run(
        `UPDATE payment_links
         SET title = ?, description = ?, amount_cents = ?, product_id = ?,
             allow_pix = ?, allow_card = ?, active = ?, updated_at = ?
         WHERE id = ?`,
        d.title ?? existing.title,
        d.description !== undefined ? d.description : existing.description,
        d.amountCents ?? existing.amount_cents,
        d.productId !== undefined ? d.productId || null : existing.product_id,
        nextAllowPix,
        nextAllowCard,
        d.active !== undefined ? (d.active ? 1 : 0) : existing.active,
        nowIso(),
        existing.id,
      );

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/finance/payment-links/:id', async (req, res, next) => {
    try {
      const db = getDb();
      await db.run('UPDATE payments SET payment_link_id = NULL WHERE payment_link_id = ?', req.params.id);
      await db.run('DELETE FROM payment_links WHERE id = ?', req.params.id);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
