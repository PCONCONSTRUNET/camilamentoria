import { Router } from 'express';
import { z } from 'zod';
import type { DatabaseSync } from 'node:sqlite';
import { nowIso, SAO_PAULO_TZ } from '../../utils/timezone.js';
import { newId } from '../../utils/crypto.js';
import { GoogleCalendarMeetProvider } from '../../services/conference/GoogleCalendarMeetProvider.js';
import { listGatewayStatuses } from '../../services/payments/PaymentService.js';
import { notifyUsers } from '../../services/notifications/NotificationService.js';
import { recordAuditLog } from '../../services/audit.js';

const announcementSchema = z.object({
  title: z.string().min(2, 'Informe o título do aviso.').max(140),
  body: z.string().min(2, 'Informe o conteúdo do aviso.').max(2000),
  status: z.enum(['draft', 'published']).default('published'),
});

export function createAdminOverviewRouter(getDb: () => DatabaseSync): Router {
  const router = Router();

  router.get('/dashboard', (_req, res) => {
    const db = getDb();
    const now = nowIso();
    const thirtyDaysAgo = new Date(Date.now() - 30 * 86_400_000).toISOString();

    // Start of current month in America/Sao_Paulo
    const spYearMonth = new Intl.DateTimeFormat('en-CA', {
      timeZone: SAO_PAULO_TZ,
      year: 'numeric',
      month: '2-digit',
    }).format(new Date());
    const monthPrefix = spYearMonth; // YYYY-MM

    const totalMembers = (
      db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'member'").get() as { c: number }
    ).c;
    const activeMembers = (
      db
        .prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'member' AND status = 'active'")
        .get() as { c: number }
    ).c;
    const newClients = (
      db
        .prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'member' AND created_at >= ?")
        .get(thirtyDaysAgo) as { c: number }
    ).c;

    const approvedStats = db
      .prepare(
        "SELECT COUNT(*) AS count, COALESCE(SUM(amount_cents), 0) AS total FROM payments WHERE status = 'approved'",
      )
      .get() as { count: number; total: number };

    const pendingStats = db
      .prepare(
        "SELECT COUNT(*) AS count, COALESCE(SUM(amount_cents), 0) AS total FROM payments WHERE status = 'pending'",
      )
      .get() as { count: number; total: number };

    const monthRevenueRow = db
      .prepare(
        `SELECT COALESCE(SUM(amount_cents), 0) AS total
         FROM payments
         WHERE status = 'approved' AND COALESCE(paid_at, created_at) LIKE ?`,
      )
      .get(`${monthPrefix}%`) as { total: number };

    const upcomingMentorships = (
      db
        .prepare(
          `SELECT COUNT(*) AS c FROM mentorships
           WHERE status = 'scheduled' AND ends_at >= ?`,
        )
        .get(now) as { c: number }
    ).c;

    const completedMentorships = (
      db
        .prepare("SELECT COUNT(*) AS c FROM mentorships WHERE status = 'completed'")
        .get() as { c: number }
    ).c;

    const activeMensalSubscriptions = (
      db
        .prepare(
          `SELECT COUNT(*) AS c FROM enrollments e
           JOIN products p ON p.id = e.product_id
           WHERE e.status = 'active' AND p.billing_cycle = 'mensal'`,
        )
        .get() as { c: number }
    ).c;

    const activePackage6Subscriptions = (
      db
        .prepare(
          `SELECT COUNT(*) AS c FROM enrollments e
           JOIN products p ON p.id = e.product_id
           WHERE e.status = 'active' AND p.billing_cycle != 'mensal'`,
        )
        .get() as { c: number }
    ).c;

    const certificatesIssuedCount = (
      db.prepare('SELECT COUNT(*) AS c FROM certificates').get() as { c: number }
    ).c;

    const upcomingSessions = db
      .prepare(
        `SELECT m.id, m.title, m.starts_at, m.ends_at, m.duration_minutes, m.conference_status,
                m.meet_url, m.manual_meet_url, u.full_name AS client_name
         FROM mentorships m
         JOIN users u ON u.id = m.user_id
         WHERE m.status = 'scheduled' AND m.ends_at >= ?
         ORDER BY m.starts_at ASC
         LIMIT 5`,
      )
      .all(now);

    const googleStatus = new GoogleCalendarMeetProvider(db).getConnectionStatus();
    const settings = db
      .prepare('SELECT active_payment_gateway FROM platform_settings WHERE id = 1')
      .get() as { active_payment_gateway: string };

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

    const approvedPayments = db
      .prepare(
        `SELECT amount_cents, payment_method, COALESCE(paid_at, created_at) AS ref_date
         FROM payments
         WHERE status = 'approved'`,
      )
      .all() as Array<{ amount_cents: number; payment_method: string; ref_date: string }>;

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
      mCur.totalCents += row.amount_cents;
      mCur.count += 1;
      monthAccum.set(mk, mCur);

      const methodKey = row.payment_method || 'manual';
      const pCur = methodAccum.get(methodKey) ?? { count: 0, totalCents: 0 };
      pCur.count += 1;
      pCur.totalCents += row.amount_cents;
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

    const revenueByProduct = db
      .prepare(
        `SELECT p.id, p.name, p.billing_cycle AS billingCycle,
                (SELECT COUNT(*) FROM enrollments e WHERE e.product_id = p.id AND e.status = 'active') AS subscribersCount,
                (SELECT COALESCE(SUM(pay.amount_cents), 0) FROM payments pay WHERE pay.product_id = p.id AND pay.status = 'approved') AS revenueCents
         FROM products p
         WHERE p.status != 'archived'
         ORDER BY revenueCents DESC, subscribersCount DESC`,
      )
      .all() as Array<{
      id: string;
      name: string;
      billingCycle: string;
      subscribersCount: number;
      revenueCents: number;
    }>;

    const canceledMentorships = (
      db.prepare("SELECT COUNT(*) AS c FROM mentorships WHERE status = 'canceled'").get() as { c: number }
    ).c;

    const memberSessionBuckets = db
      .prepare(
        `SELECT u.id,
                SUM(CASE WHEN m.status = 'completed' THEN 1 ELSE 0 END) AS completedCount
         FROM users u
         LEFT JOIN mentorships m ON m.user_id = u.id
         WHERE u.role = 'member'
         GROUP BY u.id`,
      )
      .all() as Array<{ id: string; completedCount: number }>;

    let eligible6Count = 0;
    let inProgressCount = 0;
    let notStartedCount = 0;
    for (const row of memberSessionBuckets) {
      if (row.completedCount >= 6) eligible6Count += 1;
      else if (row.completedCount >= 1) inProgressCount += 1;
      else notStartedCount += 1;
    }

    const unreadNotificationsCount = (
      db
        .prepare(
          `SELECT COUNT(*) AS c
           FROM audit_logs a
           LEFT JOIN admin_notification_reads r ON r.log_id = a.id
           WHERE r.log_id IS NULL`,
        )
        .get() as { c: number }
    ).c;

    res.json({
      unreadNotificationsCount,
      metrics: {
        totalMembers,
        activeMembers,
        newClients,
        paymentsApprovedCount: approvedStats.count,
        paymentsApprovedCents: approvedStats.total,
        paymentsPendingCount: pendingStats.count,
        paymentsPendingCents: pendingStats.total,
        upcomingMentorships,
        completedMentorships,
        activeMensalSubscriptions,
        activePackage6Subscriptions,
        certificatesIssuedCount,
        totalRevenueCents: approvedStats.total,
        monthRevenueCents: monthRevenueRow.total,
      },
      charts: {
        revenueByMonth,
        revenueByProduct,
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
        gateways: listGatewayStatuses(),
      },
      upcomingSessions,
    });
  });

  router.get('/announcements', (_req, res) => {
    const db = getDb();
    const announcements = db
      .prepare('SELECT * FROM announcements ORDER BY created_at DESC LIMIT 50')
      .all();
    res.json({ announcements });
  });

  router.post('/announcements', (req, res) => {
    const parsed = announcementSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
      return;
    }

    const db = getDb();
    const id = newId();
    const now = nowIso();
    const publishedAt = parsed.data.status === 'published' ? now : null;

    db.prepare(
      `INSERT INTO announcements (id, title, body, status, created_by, published_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, parsed.data.title.trim(), parsed.data.body.trim(), parsed.data.status, req.user!.id, publishedAt, now);

    if (parsed.data.status === 'published') {
      const members = db
        .prepare("SELECT id FROM users WHERE role = 'member' AND status = 'active'")
        .all() as Array<{ id: string }>;
      notifyUsers(
        db,
        members.map((m) => m.id),
        {
          type: 'admin_announcement',
          title: parsed.data.title.trim(),
          body: parsed.data.body.trim().slice(0, 160),
          linkUrl: '/app',
          metadata: { announcementId: id },
        },
      );
    }

    recordAuditLog(db, {
      actorId: req.user!.id,
      actorRole: 'admin',
      action: 'announcement.created',
      entityType: 'announcement',
      entityId: id,
      summary: `Aviso criado: ${parsed.data.title}`,
      ipAddress: req.ip,
    });

    res.status(201).json({ id });
  });

  router.delete('/announcements/:id', (req, res) => {
    const db = getDb();
    db.prepare('DELETE FROM announcements WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  router.get('/audit-logs', (req, res) => {
    const db = getDb();
    const limit = Math.min(200, Math.max(10, Number(req.query.limit ?? 80)));
    const logs = db
      .prepare(
        `SELECT a.*, u.full_name AS actor_name, u.email AS actor_email
         FROM audit_logs a
         LEFT JOIN users u ON u.id = a.actor_id
         ORDER BY a.created_at DESC
         LIMIT ?`,
      )
      .all(limit);
    res.json({ logs });
  });

  function classifyAuditTone(action: string): 'success' | 'warning' | 'danger' | 'plum' {
    const a = action.toLowerCase();
    if (
      a.includes('revoked') ||
      a.includes('deleted') ||
      a.includes('canceled') ||
      a.includes('refused') ||
      a.includes('refunded') ||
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
      a.includes('mentorship.created') ||
      a.includes('announce') ||
      a.includes('reminder')
    ) {
      return 'warning';
    }
    return 'plum';
  }

  router.get('/notifications', (req, res) => {
    const db = getDb();
    const limit = Math.min(150, Math.max(20, Number(req.query.limit ?? 100)));
    const rows = db
      .prepare(
        `SELECT a.*, u.full_name AS actor_name, u.email AS actor_email, r.read_at
         FROM audit_logs a
         LEFT JOIN users u ON u.id = a.actor_id
         LEFT JOIN admin_notification_reads r ON r.log_id = a.id
         ORDER BY a.created_at DESC
         LIMIT ?`,
      )
      .all(limit) as Array<{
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
    }>;

    const notifications = rows.map((row) => ({
      ...row,
      tone: classifyAuditTone(row.action),
      read: Boolean(row.read_at),
    }));

    const unreadCount = (
      db
        .prepare(
          `SELECT COUNT(*) AS c
           FROM audit_logs a
           LEFT JOIN admin_notification_reads r ON r.log_id = a.id
           WHERE r.log_id IS NULL`,
        )
        .get() as { c: number }
    ).c;

    res.json({ notifications, unreadCount });
  });

  router.post('/notifications/read', (req, res) => {
    const db = getDb();
    const now = nowIso();
    const ids = Array.isArray(req.body?.ids) ? (req.body.ids as string[]) : null;
    const markAll = Boolean(req.body?.all);

    if (markAll) {
      db.prepare(
        `INSERT OR IGNORE INTO admin_notification_reads (log_id, read_at)
         SELECT id, ? FROM audit_logs`,
      ).run(now);
    } else if (ids && ids.length > 0) {
      const stmt = db.prepare(
        'INSERT OR IGNORE INTO admin_notification_reads (log_id, read_at) VALUES (?, ?)',
      );
      for (const id of ids) {
        if (typeof id === 'string' && id) stmt.run(id, now);
      }
    }

    res.json({ ok: true });
  });

  return router;
}
