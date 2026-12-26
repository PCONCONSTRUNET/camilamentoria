import { Router } from 'express';
import { z } from 'zod';
import type { DbClient } from '../../db/connection.js';
import { nowIso, SAO_PAULO_TZ } from '../../utils/timezone.js';
import { newId } from '../../utils/crypto.js';
import { GoogleCalendarMeetProvider } from '../../services/conference/GoogleCalendarMeetProvider.js';
import {
  expireStalePendingPayments,
  listGatewayStatuses,
  syncGatewayConfigsFromDb,
} from '../../services/payments/PaymentService.js';
import { notifyUsers } from '../../services/notifications/NotificationService.js';
import { isOneSignalConfigured, sendOneSignalPush } from '../../services/notifications/OneSignalService.js';
import { recordAuditLog } from '../../services/audit.js';

const announcementSchema = z.object({
  title: z.string().min(2, 'Informe o título do aviso.').max(140),
  body: z.string().min(2, 'Informe o conteúdo do aviso.').max(2000),
  status: z.enum(['draft', 'published']).default('published'),
  audience: z.enum(['all', 'product', 'client']).default('all'),
  productId: z.string().optional(),
  userId: z.string().optional(),
  linkUrl: z
    .enum(['/app', '/app/conteudos', '/app/mentorias', '/app/perfil', '/app/contato'])
    .default('/app'),
  saveToBoard: z.boolean().optional().default(true),
});

export function createAdminOverviewRouter(getDb: () => DbClient): Router {
  const router = Router();

  router.get('/dashboard', async (_req, res, next) => {
    try {
      const db = getDb();
      await syncGatewayConfigsFromDb(db);
      await expireStalePendingPayments(db);
      const now = nowIso();
      const thirtyDaysAgo = new Date(Date.now() - 30 * 86_400_000).toISOString();

      const spYearMonth = new Intl.DateTimeFormat('en-CA', {
        timeZone: SAO_PAULO_TZ,
        year: 'numeric',
        month: '2-digit',
      }).format(new Date());
      const monthPrefix = spYearMonth;

      const totalMembers = Number(
        (await db.get<{ c: number }>("SELECT COUNT(*) AS c FROM users WHERE role = 'member'"))?.c ?? 0,
      );
      const activeMembers = Number(
        (
          await db.get<{ c: number }>(
            "SELECT COUNT(*) AS c FROM users WHERE role = 'member' AND status = 'active'",
          )
        )?.c ?? 0,
      );
      const newClients = Number(
        (
          await db.get<{ c: number }>(
            "SELECT COUNT(*) AS c FROM users WHERE role = 'member' AND created_at >= ?",
            thirtyDaysAgo,
          )
        )?.c ?? 0,
      );

      const approvedStats = (await db.get<{ count: number; total: number }>(
        "SELECT COUNT(*) AS count, COALESCE(SUM(amount_cents), 0) AS total FROM payments WHERE status = 'approved'",
      )) ?? { count: 0, total: 0 };

      const pendingStats = (await db.get<{ count: number; total: number }>(
        "SELECT COUNT(*) AS count, COALESCE(SUM(amount_cents), 0) AS total FROM payments WHERE status = 'pending'",
      )) ?? { count: 0, total: 0 };

      const monthRevenueRow = (await db.get<{ total: number }>(
        `SELECT COALESCE(SUM(amount_cents), 0) AS total
         FROM payments
         WHERE status = 'approved' AND COALESCE(paid_at, created_at) LIKE ?`,
        `${monthPrefix}%`,
      )) ?? { total: 0 };

      const upcomingMentorships = Number(
        (
          await db.get<{ c: number }>(
            `SELECT COUNT(*) AS c FROM mentorships
             WHERE status = 'scheduled' AND ends_at >= ?`,
            now,
          )
        )?.c ?? 0,
      );

      const completedMentorships = Number(
        (
          await db.get<{ c: number }>(
            "SELECT COUNT(*) AS c FROM mentorships WHERE status = 'completed'",
          )
        )?.c ?? 0,
      );

      const activeMensalSubscriptions = Number(
        (
          await db.get<{ c: number }>(
            `SELECT COUNT(*) AS c FROM enrollments e
             JOIN products p ON p.id = e.product_id
             WHERE e.status = 'active' AND p.billing_cycle = 'mensal'`,
          )
        )?.c ?? 0,
      );

      const activePackage6Subscriptions = Number(
        (
          await db.get<{ c: number }>(
            `SELECT COUNT(*) AS c FROM enrollments e
             JOIN products p ON p.id = e.product_id
             WHERE e.status = 'active' AND p.billing_cycle != 'mensal'`,
          )
        )?.c ?? 0,
      );

      const certificatesIssuedCount = Number(
        (await db.get<{ c: number }>('SELECT COUNT(*) AS c FROM certificates'))?.c ?? 0,
      );

      const pendingRefundsCount = Number(
        (
          await db.get<{ c: number }>(
            "SELECT COUNT(*) AS c FROM refund_requests WHERE status = 'pending'",
          )
        )?.c ?? 0,
      );

      const upcomingSessions = await db.all(
        `SELECT m.id, m.title, m.starts_at, m.ends_at, m.duration_minutes, m.conference_status,
                m.meet_url, m.manual_meet_url, u.full_name AS client_name
         FROM mentorships m
         JOIN users u ON u.id = m.user_id
         WHERE m.status = 'scheduled' AND m.ends_at >= ?
         ORDER BY m.starts_at ASC
         LIMIT 5`,
        now,
      );

      const googleStatus = await new GoogleCalendarMeetProvider(db).getConnectionStatus();
      const settings = (await db.get<{
        active_payment_gateway: string;
        whatsapp_number: string | null;
        contact_email: string | null;
        intro_video_url: string | null;
      }>(
        'SELECT active_payment_gateway, whatsapp_number, contact_email, intro_video_url FROM platform_settings WHERE id = 1',
      )) ?? {
        active_payment_gateway: 'none',
        whatsapp_number: null,
        contact_email: null,
        intro_video_url: null,
      };

      const activeProductsCount = Number(
        (
          await db.get<{ c: number }>("SELECT COUNT(*) AS c FROM products WHERE status = 'active'")
        )?.c ?? 0,
      );
      const passwordChangedLog = await db.get(
        "SELECT id FROM audit_logs WHERE action = 'admin.password_changed' LIMIT 1",
      );
      const gatewaysList = listGatewayStatuses();
      const activeGwInfo = gatewaysList.find((g) => g.name === settings.active_payment_gateway);

      // Last 6 months revenue series in America/Sao_Paulo
      const monthSlots: Array<{ monthKey: string; label: string }> = [];
      const nowDate = new Date();
      for (let offset = 5; offset >= 0; offset--) {
        const ref = new Date(Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth() - offset, 15));
        const monthKey = new Intl.DateTimeFormat('en-CA', {
          timeZone: SAO_PAULO_TZ,
          year: 'numeric',
          month: '2-digit',
        }).format(ref);
        const rawLabel = new Intl.DateTimeFormat('pt-BR', {
          timeZone: SAO_PAULO_TZ,
          month: 'short',
        })
          .format(ref)
          .replace('.', '');
        const label = rawLabel.charAt(0).toUpperCase() + rawLabel.slice(1);
        monthSlots.push({ monthKey, label });
      }

      const approvedPayments = await db.all<{
        amount_cents: number;
        payment_method: string;
        ref_date: string;
      }>(
        `SELECT amount_cents, payment_method, COALESCE(paid_at, created_at) AS ref_date
         FROM payments
         WHERE status = 'approved'`,
      );

      const monthAccum = new Map<string, { totalCents: number; count: number }>();
      const methodAccum = new Map<string, { count: number; totalCents: number }>();
      for (const row of approvedPayments) {
        const d = new Date(row.ref_date);
        const mk = new Intl.DateTimeFormat('en-CA', {
          timeZone: SAO_PAULO_TZ,
          year: 'numeric',
          month: '2-digit',
        }).format(d);
        const mCur = monthAccum.get(mk) ?? { totalCents: 0, count: 0 };
        mCur.totalCents += Number(row.amount_cents ?? 0);
        mCur.count += 1;
        monthAccum.set(mk, mCur);

        const methodKey = row.payment_method || 'manual';
        const pCur = methodAccum.get(methodKey) ?? { count: 0, totalCents: 0 };
        pCur.count += 1;
        pCur.totalCents += Number(row.amount_cents ?? 0);
        methodAccum.set(methodKey, pCur);
      }

      const revenueByMonth = monthSlots.map((slot) => {
        const hit = monthAccum.get(slot.monthKey) ?? { totalCents: 0, count: 0 };
        return {
          monthKey: slot.monthKey,
          label: slot.label,
          totalCents: hit.totalCents,
          count: hit.count,
        };
      });

      const METHOD_LABELS: Record<string, string> = {
        pix: 'Pix',
        credit_card: 'Cartão de Crédito',
        manual: 'Registro Manual',
      };
      const paymentMethods = Array.from(methodAccum.entries()).map(([method, stats]) => ({
        method,
        label: METHOD_LABELS[method] ?? method,
        count: stats.count,
        totalCents: stats.totalCents,
      }));

      const revenueByProduct = await db.all<{
        id: string;
        name: string;
        billingCycle: string;
        subscribersCount: number;
        revenueCents: number;
      }>(
        `SELECT p.id, p.name, p.billing_cycle AS "billingCycle",
                (SELECT COUNT(*) FROM enrollments e WHERE e.product_id = p.id AND e.status = 'active') AS "subscribersCount",
                (SELECT COALESCE(SUM(pay.amount_cents), 0) FROM payments pay WHERE pay.product_id = p.id AND pay.status = 'approved') AS "revenueCents"
         FROM products p
         WHERE p.status != 'archived'
         ORDER BY "revenueCents" DESC, "subscribersCount" DESC`,
      );

      const canceledMentorships = Number(
        (
          await db.get<{ c: number }>(
            "SELECT COUNT(*) AS c FROM mentorships WHERE status = 'canceled'",
          )
        )?.c ?? 0,
      );

      const memberSessionBuckets = await db.all<{ id: string; completedCount: number }>(
        `SELECT u.id,
                SUM(CASE WHEN m.status = 'completed' THEN 1 ELSE 0 END) AS "completedCount"
         FROM users u
         LEFT JOIN mentorships m ON m.user_id = u.id
         WHERE u.role = 'member'
         GROUP BY u.id`,
      );

      let eligible6Count = 0;
      let inProgressCount = 0;
      let notStartedCount = 0;
      for (const row of memberSessionBuckets) {
        const c = Number(row.completedCount ?? 0);
        if (c >= 6) eligible6Count += 1;
        else if (c >= 1) inProgressCount += 1;
        else notStartedCount += 1;
      }

      const unreadNotificationsCount = Number(
        (
          await db.get<{ c: number }>(
            `SELECT COUNT(*) AS c
             FROM audit_logs a
             LEFT JOIN admin_notification_reads r ON r.log_id = a.id
             WHERE r.log_id IS NULL`,
          )
        )?.c ?? 0,
      );

      res.json({
        unreadNotificationsCount,
        pendingRefundsCount,
        metrics: {
          totalMembers,
          activeMembers,
          newClients,
          paymentsApprovedCount: Number(approvedStats.count ?? 0),
          paymentsApprovedCents: Number(approvedStats.total ?? 0),
          paymentsPendingCount: Number(pendingStats.count ?? 0),
          paymentsPendingCents: Number(pendingStats.total ?? 0),
          upcomingMentorships,
          completedMentorships,
          activeMensalSubscriptions,
          activePackage6Subscriptions,
          certificatesIssuedCount,
          pendingRefundsCount,
          totalRevenueCents: Number(approvedStats.total ?? 0),
          monthRevenueCents: Number(monthRevenueRow.total ?? 0),
        },
        charts: {
          revenueByMonth,
          revenueByProduct: revenueByProduct.map((r) => ({
            ...r,
            subscribersCount: Number(r.subscribersCount ?? 0),
            revenueCents: Number(r.revenueCents ?? 0),
          })),
          paymentMethods,
          sessionsStatus: {
            completed: completedMentorships,
            scheduled: upcomingMentorships,
            canceled: canceledMentorships,
          },
          certificateProgress: {
            eligible6Count,
            inProgressCount,
            notStartedCount,
          },
        },
        integrations: {
          google: googleStatus,
          activeGateway: settings.active_payment_gateway,
          gateways: gatewaysList,
        },
        setupChecklist: {
          hasActiveProducts: activeProductsCount > 0,
          hasContactConfigured: Boolean(
            String(settings.whatsapp_number ?? '').trim() ||
              String(settings.contact_email ?? '').trim(),
          ),
          hasPaymentGatewayConfigured: Boolean(
            settings.active_payment_gateway !== 'none' && activeGwInfo?.configured,
          ),
          hasGoogleConnected: googleStatus.connected,
          hasIntroVideo: Boolean(String(settings.intro_video_url ?? '').trim()),
          hasChangedDefaultPassword: Boolean(passwordChangedLog),
        },
        upcomingSessions,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/announcements', async (_req, res, next) => {
    try {
      const db = getDb();
      const announcements = await db.all(
        'SELECT * FROM announcements ORDER BY created_at DESC LIMIT 50',
      );
      res.json({ announcements, oneSignalConfigured: isOneSignalConfigured() });
    } catch (err) {
      next(err);
    }
  });

  router.post('/announcements/test-push', async (req, res, next) => {
    try {
      const bodyObj = (req.body ?? {}) as { title?: string; body?: string };
      const title = String(bodyObj.title || '').trim() || 'Teste de Push — Mentoria ELO';
      const body =
        String(bodyObj.body || '').trim() ||
        'Se você recebeu esta notificação, o OneSignal está ativo no seu aparelho!';

      const result = await sendOneSignalPush({
        externalUserIds: [req.user!.id],
        title,
        body,
        url: '/studio-elo-7k9m/avisos',
      });

      res.json({
        ok: result.sent,
        oneSignalConfigured: isOneSignalConfigured(),
        result,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/announcements', async (req, res, next) => {
    try {
      const parsed = announcementSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }

      const d = parsed.data;
      if (d.audience === 'product' && !d.productId) {
        res.status(400).json({ error: 'Selecione o programa de destino.' });
        return;
      }
      if (d.audience === 'client' && !d.userId) {
        res.status(400).json({ error: 'Selecione a cliente de destino.' });
        return;
      }

      const db = getDb();
      const now = nowIso();
      let targetIds: string[] = [];

      if (d.status === 'published') {
        if (d.audience === 'all') {
          const rows = await db.all<{ id: string }>(
            "SELECT id FROM users WHERE role = 'member' AND status = 'active'",
          );
          targetIds = rows.map((r) => r.id);
        } else if (d.audience === 'product') {
          const rows = await db.all<{ id: string }>(
            `SELECT DISTINCT u.id
             FROM users u
             JOIN enrollments e ON e.user_id = u.id
             WHERE u.role = 'member' AND u.status = 'active'
               AND e.status = 'active' AND e.product_id = ?
               AND (e.expires_at IS NULL OR e.expires_at > ?)`,
            d.productId!,
            now,
          );
          targetIds = rows.map((r) => r.id);
        } else {
          const row = await db.get<{ id: string }>(
            "SELECT id FROM users WHERE id = ? AND role = 'member' LIMIT 1",
            d.userId!,
          );
          if (!row) {
            res.status(404).json({ error: 'Cliente de destino não encontrada.' });
            return;
          }
          targetIds = [row.id];
        }
      }

      const id = newId();
      const shouldPersistBoard = d.status === 'draft' || (d.saveToBoard && d.audience === 'all');

      if (shouldPersistBoard) {
        const publishedAt = d.status === 'published' ? now : null;
        await db.run(
          `INSERT INTO announcements (id, title, body, status, created_by, published_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          id,
          d.title.trim(),
          d.body.trim(),
          d.status,
          req.user!.id,
          publishedAt,
          now,
        );
      }

      if (d.status === 'published' && targetIds.length > 0) {
        await notifyUsers(db, targetIds, {
          type: 'admin_announcement',
          title: d.title.trim(),
          body: d.body.trim().slice(0, 160),
          linkUrl: d.linkUrl,
          metadata: {
            announcementId: shouldPersistBoard ? id : null,
            audience: d.audience,
            productId: d.productId ?? null,
          },
        });
      }

      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'announcement.created',
        entityType: 'announcement',
        entityId: id,
        summary: `Aviso/Push enviado (${d.audience}, ${targetIds.length} destinatário(s)): ${d.title}`,
        metadata: {
          audience: d.audience,
          recipientsCount: targetIds.length,
          linkUrl: d.linkUrl,
          savedToBoard: shouldPersistBoard,
        },
        ipAddress: req.ip,
      });

      res.status(201).json({
        id,
        recipientsCount: targetIds.length,
        savedToBoard: shouldPersistBoard,
        oneSignalConfigured: isOneSignalConfigured(),
      });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/announcements/:id', async (req, res, next) => {
    try {
      const db = getDb();
      await db.run('DELETE FROM announcements WHERE id = ?', req.params.id);
      const unreadRow = await db.get<{ c: number }>(
        `SELECT COUNT(*) AS c
         FROM audit_logs a
         LEFT JOIN admin_notification_reads r ON r.log_id = a.id
         WHERE r.log_id IS NULL`,
      );

      res.json({ ok: true, unreadCount: Number(unreadRow?.c ?? 0) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/audit-logs', async (req, res, next) => {
    try {
      const db = getDb();
      const limit = Math.min(200, Math.max(10, Number(req.query.limit ?? 80)));
      const logs = await db.all(
        `SELECT a.*, u.full_name AS actor_name, u.email AS actor_email
         FROM audit_logs a
         LEFT JOIN users u ON u.id = a.actor_id
         ORDER BY a.created_at DESC
         LIMIT ?`,
        limit,
      );
      res.json({ logs });
    } catch (err) {
      next(err);
    }
  });

  function classifyAuditTone(action: string): 'success' | 'warning' | 'danger' | 'plum' {
    const a = action.toLowerCase();
    if (
      a.includes('revoked') ||
      a.includes('deleted') ||
      a.includes('canceled') ||
      a.includes('refused') ||
      a.includes('refunded') ||
      a.includes('refund.rejected') ||
      a.includes('suspend')
    ) {
      return 'danger';
    }
    if (
      a.includes('approved') ||
      a.includes('completed') ||
      a.includes('certificate') ||
      a.includes('enrollment.created') ||
      a.includes('granted')
    ) {
      return 'success';
    }
    if (
      a.includes('initiated') ||
      a.includes('pending') ||
      a.includes('refund.requested') ||
      a.includes('mentorship.created') ||
      a.includes('announce') ||
      a.includes('reminder')
    ) {
      return 'warning';
    }
    return 'plum';
  }

  router.get('/notifications', async (req, res, next) => {
    try {
      const db = getDb();
      const limit = Math.min(300, Math.max(20, Number(req.query.limit ?? 100)));
      const rows = await db.all<{
        id: string;
        actor_id: string | null;
        actor_role: string | null;
        actor_name: string | null;
        actor_email: string | null;
        action: string;
        entity_type: string;
        entity_id: string | null;
        summary: string;
        metadata_json: string;
        created_at: string;
        read_at: string | null;
      }>(
        `SELECT a.*, u.full_name AS actor_name, u.email AS actor_email, r.read_at
         FROM audit_logs a
         LEFT JOIN users u ON u.id = a.actor_id
         LEFT JOIN admin_notification_reads r ON r.log_id = a.id
         WHERE a.created_at > COALESCE(
           (SELECT notifications_cleared_at FROM platform_settings WHERE id = 1), ''
         )
         ORDER BY a.created_at DESC
         LIMIT ?`,
        limit,
      );

      const notifications = rows.map((row) => ({
        ...row,
        tone: classifyAuditTone(row.action),
        read: Boolean(row.read_at),
      }));

      const unreadRow = await db.get<{ c: number }>(
        `SELECT COUNT(*) AS c
         FROM audit_logs a
         LEFT JOIN admin_notification_reads r ON r.log_id = a.id
         WHERE r.log_id IS NULL`,
      );
      const pendingRefundRow = await db.get<{ c: number }>(
        "SELECT COUNT(*) AS c FROM refund_requests WHERE status = 'pending'",
      );

      res.json({
        notifications,
        unreadCount: Number(unreadRow?.c ?? 0),
        pendingRefundsCount: Number(pendingRefundRow?.c ?? 0),
      });
    } catch (err) {
      next(err);
    }
  });

  // Notifications are a view of the audit log: clearing hides them here and keeps the audit trail
  router.post('/notifications/clear', async (_req, res, next) => {
    try {
      const now = nowIso();
      await getDb().transaction(async (tx) => {
        await tx.run(
          `INSERT INTO admin_notification_reads (log_id, read_at)
           SELECT a.id, ? FROM audit_logs a
           WHERE NOT EXISTS (SELECT 1 FROM admin_notification_reads r WHERE r.log_id = a.id)`,
          now,
        );
        await tx.run('UPDATE platform_settings SET notifications_cleared_at = ? WHERE id = 1', now);
      });
      res.json({ ok: true, unreadCount: 0 });
    } catch (err) {
      next(err);
    }
  });

  router.post('/notifications/read', async (req, res, next) => {
    try {
      const db = getDb();
      const now = nowIso();
      const ids = Array.isArray(req.body?.ids) ? (req.body.ids as string[]) : null;
      const markAll = Boolean(req.body?.all);

      if (markAll) {
        await db.run(
          `INSERT INTO admin_notification_reads (log_id, read_at)
           SELECT a.id, ?
           FROM audit_logs a
           WHERE NOT EXISTS (
             SELECT 1 FROM admin_notification_reads r WHERE r.log_id = a.id
           )`,
          now,
        );
      } else if (ids && ids.length > 0) {
        for (const id of ids) {
          if (typeof id === 'string' && id) {
            await db.run(
              'INSERT INTO admin_notification_reads (log_id, read_at) VALUES (?, ?) ON CONFLICT (log_id) DO NOTHING',
              id,
              now,
            );
          }
        }
      }

      const unreadRow = await db.get<{ c: number }>(
        `SELECT COUNT(*) AS c
         FROM audit_logs a
         LEFT JOIN admin_notification_reads r ON r.log_id = a.id
         WHERE r.log_id IS NULL`,
      );

      res.json({ ok: true, unreadCount: Number(unreadRow?.c ?? 0) });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
