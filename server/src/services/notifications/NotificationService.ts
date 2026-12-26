import type { DbExecutor } from '../../db/connection.js';
import { env } from '../../config/env.js';
import { newId } from '../../utils/crypto.js';
import { nowIso, formatDateTimeBr } from '../../utils/timezone.js';
import { sendEmail } from '../email/mailer.js';
import { dispatchPushToUser } from './WebPushService.js';
import { isOneSignalConfigured, sendOneSignalPush } from './OneSignalService.js';
import { getAuthorizedGroupMentorshipMemberIds } from '../access/AccessService.js';

export type NotificationType =
  | 'payment_approved'
  | 'access_granted'
  | 'gift_granted'
  | 'content_published'
  | 'mentorship_scheduled'
  | 'mentorship_rescheduled'
  | 'mentorship_canceled'
  | 'mentorship_reminder'
  | 'group_mentorship_created'
  | 'subscription_expiring'
  | 'testimonial_invite'
  | 'admin_announcement'
  | 'action_plan_assigned'
  | 'action_plan_feedback';

export interface CreateNotificationInput {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  linkUrl?: string;
  metadata?: Record<string, unknown>;
}

export async function createNotification(
  db: DbExecutor,
  input: CreateNotificationInput,
): Promise<string> {
  const id = newId();
  const now = nowIso();
  await db.run(
    `INSERT INTO notifications (id, user_id, type, title, body, link_url, metadata_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    input.userId,
    input.type,
    input.title,
    input.body,
    input.linkUrl ?? '/app',
    input.metadata ? JSON.stringify(input.metadata) : null,
    now,
  );

  void dispatchPushToUser(db, input.userId, {
    title: input.title,
    body: input.body,
    url: input.linkUrl ?? '/app',
  }).catch(() => {
    // Push failure never breaks core transaction
  });

  return id;
}

export async function notifyUsers(
  db: DbExecutor,
  userIds: string[],
  payload: Omit<CreateNotificationInput, 'userId'>,
): Promise<number> {
  const uniqueIds = Array.from(new Set(userIds));
  for (const userId of uniqueIds) {
    await createNotification(db, { ...payload, userId });
  }
  return uniqueIds.length;
}

/**
 * Dispatches real-time OneSignal push notifications to active admin accounts
 * when key management events occur (payments, refunds, testimonials, etc.).
 */
export async function notifyAdminsPush(
  db: DbExecutor,
  payload: { title: string; body: string; url?: string },
): Promise<void> {
  if (!isOneSignalConfigured()) return;
  const admins = await db.all<{ id: string }>(
    "SELECT id FROM users WHERE role = 'admin' AND status = 'active'",
  );
  if (admins.length === 0) return;
  await sendOneSignalPush({
    externalUserIds: admins.map((a) => a.id),
    title: payload.title,
    body: payload.body,
    url: payload.url ?? '/studio-elo-7k9m/notificacoes',
  });
}

/**
 * Checks upcoming individual and group mentorships against configured reminder offsets
 * (e.g. 1440 = 24h, 60 = 1h, 15 = 15min) and sends one-time reminders without duplicates.
 */
export async function runReminderSweep(db: DbExecutor, referenceNow = new Date()): Promise<number> {
  const settings = await db.get<{ reminder_offsets_json: string }>(
    'SELECT reminder_offsets_json FROM platform_settings WHERE id = 1',
  );

  let offsets: number[] = [1440, 60, 15];
  if (settings?.reminder_offsets_json) {
    try {
      const parsed = JSON.parse(settings.reminder_offsets_json);
      if (Array.isArray(parsed)) {
        offsets = parsed.filter((n) => typeof n === 'number' && n > 0);
      }
    } catch {
      // keep default
    }
  }

  const nowMs = referenceNow.getTime();
  const maxOffsetMs = (Math.max(...offsets, 1440) + 15) * 60_000;
  const horizonIso = new Date(nowMs + maxOffsetMs).toISOString();
  const nowStr = referenceNow.toISOString();
  let sentCount = 0;

  const individual = await db.all<{
    id: string;
    user_id: string;
    title: string;
    starts_at: string;
  }>(
    `SELECT id, user_id, title, starts_at
     FROM mentorships
     WHERE status = 'scheduled' AND starts_at > ? AND starts_at <= ?`,
    nowStr,
    horizonIso,
  );

  for (const m of individual) {
    const diffMinutes = (new Date(m.starts_at).getTime() - nowMs) / 60_000;
    for (const offset of offsets) {
      if (diffMinutes <= offset && diffMinutes > Math.max(0, offset - 30)) {
        const already = await db.get(
          `SELECT 1 FROM mentorship_reminders_sent
           WHERE kind = 'individual' AND mentorship_id = ? AND user_id = ? AND offset_minutes = ?`,
          m.id,
          m.user_id,
          offset,
        );
        if (!already) {
          const when = formatDateTimeBr(m.starts_at);
          const label = offset >= 60 ? `${Math.round(offset / 60)}h` : `${offset} minutos`;
          await createNotification(db, {
            userId: m.user_id,
            type: 'mentorship_reminder',
            title: `Lembrete de mentoria (${label})`,
            body: `Sua mentoria "${m.title}" começa em breve (${when.full}).`,
            linkUrl: '/app/mentorias',
            metadata: { mentorshipId: m.id, offsetMinutes: offset },
          });
          await db.run(
            `INSERT INTO mentorship_reminders_sent (id, kind, mentorship_id, user_id, offset_minutes, sent_at)
             VALUES (?, 'individual', ?, ?, ?, ?)`,
            newId(),
            m.id,
            m.user_id,
            offset,
            nowStr,
          );
          sentCount += 1;
        }
      }
    }
  }

  const groupList = await db.all<{ id: string; title: string; starts_at: string }>(
    `SELECT id, title, starts_at
     FROM group_mentorships
     WHERE status = 'published' AND starts_at > ? AND starts_at <= ?`,
    nowStr,
    horizonIso,
  );

  for (const gm of groupList) {
    const diffMinutes = (new Date(gm.starts_at).getTime() - nowMs) / 60_000;
    const members = await getAuthorizedGroupMentorshipMemberIds(db, gm.id);
    for (const offset of offsets) {
      if (diffMinutes <= offset && diffMinutes > Math.max(0, offset - 30)) {
        for (const userId of members) {
          const already = await db.get(
            `SELECT 1 FROM mentorship_reminders_sent
             WHERE kind = 'group' AND mentorship_id = ? AND user_id = ? AND offset_minutes = ?`,
            gm.id,
            userId,
            offset,
          );
          if (!already) {
            const when = formatDateTimeBr(gm.starts_at);
            const label = offset >= 60 ? `${Math.round(offset / 60)}h` : `${offset} minutos`;
            await createNotification(db, {
              userId,
              type: 'mentorship_reminder',
              title: `Mentoria em grupo em ${label}`,
              body: `"${gm.title}" acontece em ${when.full}.`,
              linkUrl: '/app/mentorias',
              metadata: { groupMentorshipId: gm.id, offsetMinutes: offset },
            });
            await db.run(
              `INSERT INTO mentorship_reminders_sent (id, kind, mentorship_id, user_id, offset_minutes, sent_at)
               VALUES (?, 'group', ?, ?, ?, ?)`,
              newId(),
              gm.id,
              userId,
              offset,
              nowStr,
            );
            sentCount += 1;
          }
        }
      }
    }
  }

  sentCount += await runSubscriptionExpirySweep(db, referenceNow);
  return sentCount;
}

/**
 * Checks active monthly subscriptions approaching expiration (<= 3 days) or due today
 * and dispatches in-app bell + Web Push + optional SMTP email alerts with direct renewal links.
 */
export async function runSubscriptionExpirySweep(
  db: DbExecutor,
  referenceNow = new Date(),
): Promise<number> {
  const nowMs = referenceNow.getTime();
  const minWindowIso = new Date(nowMs - 48 * 3_600_000).toISOString();
  const maxWindowIso = new Date(nowMs + 74 * 3_600_000).toISOString();
  const nowStr = referenceNow.toISOString();

  const monthlyEnrollments = await db.all<{
    enrollment_id: string;
    user_id: string;
    product_id: string;
    product_name: string;
    expires_at: string;
    full_name: string;
    email: string;
  }>(
    `SELECT e.id AS enrollment_id, e.user_id, e.product_id, p.name AS product_name,
            e.expires_at, u.full_name, u.email
     FROM enrollments e
     JOIN products p ON p.id = e.product_id
     JOIN users u ON u.id = e.user_id
     WHERE e.status = 'active'
       AND u.status = 'active'
       AND p.billing_cycle = 'mensal'
       AND e.expires_at IS NOT NULL
       AND e.expires_at >= ?
       AND e.expires_at <= ?`,
    minWindowIso,
    maxWindowIso,
  );

  let sentCount = 0;
  for (const en of monthlyEnrollments) {
    const newerRenewal = await db.get<{ id: string }>(
      `SELECT id FROM enrollments
       WHERE user_id = ? AND product_id = ? AND id != ? AND status = 'active'
         AND (expires_at IS NULL OR expires_at > ?)
       LIMIT 1`,
      en.user_id,
      en.product_id,
      en.enrollment_id,
      maxWindowIso,
    );
    if (newerRenewal) continue;

    const diffHours = (new Date(en.expires_at).getTime() - nowMs) / 3_600_000;
    const stage: '3_days' | 'due_today' | null =
      diffHours <= 0 && diffHours >= -48
        ? 'due_today'
        : diffHours > 0 && diffHours <= 72
          ? '3_days'
          : null;

    if (!stage) continue;

    const already = await db.get(
      `SELECT 1 FROM subscription_reminders_sent
       WHERE enrollment_id = ? AND reminder_stage = ?`,
      en.enrollment_id,
      stage,
    );
    if (already) continue;

    const when = formatDateTimeBr(en.expires_at);
    const renewPath = '/app/perfil?renovar=1';
    const renewUrl = `${env.appUrl}${renewPath}`;
    const firstName = en.full_name.split(' ')[0];

    const title =
      stage === 'due_today'
        ? 'Sua mensalidade vence hoje — Renove agora'
        : 'Sua mensalidade vence em 3 dias';
    const body =
      stage === 'due_today'
        ? `Olá ${firstName}, sua assinatura "${en.product_name}" venceu em ${when.date}. Toque aqui para renovar via Pix ou Cartão (+30 dias e +2 sessões).`
        : `Olá ${firstName}, sua assinatura "${en.product_name}" vence em ${when.date}. Garanta a renovação para o próximo mês e +2 sessões.`;

    await createNotification(db, {
      userId: en.user_id,
      type: 'subscription_expiring',
      title,
      body,
      linkUrl: renewPath,
      metadata: {
        enrollmentId: en.enrollment_id,
        productId: en.product_id,
        stage,
        expiresAt: en.expires_at,
      },
    });

    await db.run(
      `INSERT INTO subscription_reminders_sent (id, enrollment_id, user_id, reminder_stage, sent_at)
       VALUES (?, ?, ?, ?, ?)`,
      newId(),
      en.enrollment_id,
      en.user_id,
      stage,
      nowStr,
    );

    await sendEmail({
      to: en.email,
      subject: `${title} — Mentoria ELO`,
      text: `${body}\n\nLink direto para renovação:\n${renewUrl}`,
    }).catch(() => {
      // Optional SMTP email never breaks sweep
    });

    sentCount += 1;
  }

  return sentCount;
}
