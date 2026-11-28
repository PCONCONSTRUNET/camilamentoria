import type { DbExecutor } from '../../db/connection.js';
import { newId } from '../../utils/crypto.js';
import { nowIso, formatDateTimeBr } from '../../utils/timezone.js';
import { dispatchPushToUser } from './WebPushService.js';
import { getAuthorizedGroupMentorshipMemberIds } from '../access/AccessService.js';

export type NotificationType =
  | 'payment_approved'
  | 'access_granted'
  | 'content_published'
  | 'mentorship_scheduled'
  | 'mentorship_rescheduled'
  | 'mentorship_canceled'
  | 'mentorship_reminder'
  | 'group_mentorship_created'
  | 'admin_announcement';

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

  return sentCount;
}
