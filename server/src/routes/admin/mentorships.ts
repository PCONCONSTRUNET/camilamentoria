import { Router } from 'express';
import { z } from 'zod';
import { withTransaction, type DbClient } from '../../db/connection.js';
import { newId } from '../../utils/crypto.js';
import {
  formatDateTimeBr,
  nowIso,
  parseSaoPauloDateTime,
  SAO_PAULO_TZ,
} from '../../utils/timezone.js';
import { GoogleCalendarMeetProvider } from '../../services/conference/GoogleCalendarMeetProvider.js';
import { findScheduleConflict } from '../../services/conference/conflictCheck.js';
import { createNotification, notifyUsers } from '../../services/notifications/NotificationService.js';
import { recordAuditLog } from '../../services/audit.js';
import { getAuthorizedGroupMentorshipMemberIds } from '../../services/access/AccessService.js';

const createIndividualSchema = z.object({
  userId: z.string().min(1, 'Selecione o cliente.'),
  title: z.string().min(2, 'Informe o título da mentoria.'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida (YYYY-MM-DD).'),
  time: z.string().regex(/^\d{2}:\d{2}$/, 'Horário inválido (HH:mm).'),
  durationMinutes: z
    .number()
    .int()
    .min(120, 'A duração mínima de cada sessão é de 2 horas (120 minutos).')
    .max(480)
    .default(120),
  notes: z.string().optional().default(''),
  meetingChannel: z.enum(['meet', 'whatsapp']).default('meet'),
  manualMeetUrl: z.string().url('Link manual inválido.').nullable().optional().or(z.literal('')),
  useGoogleMeet: z.boolean().default(true),
});

const updateIndividualSchema = z.object({
  title: z.string().min(2).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  time: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  durationMinutes: z
    .number()
    .int()
    .min(120, 'A duração mínima de cada sessão é de 2 horas (120 minutos).')
    .max(480)
    .optional(),
  notes: z.string().optional(),
  status: z.enum(['scheduled', 'completed', 'canceled']).optional(),
  meetingChannel: z.enum(['meet', 'whatsapp']).optional(),
  manualMeetUrl: z.string().url('Link manual inválido.').nullable().optional().or(z.literal('')),
});

const groupMentorshipSchema = z.object({
  title: z.string().min(2, 'Título obrigatório.'),
  description: z.string().min(2, 'Descrição obrigatória.'),
  coverImageUrl: z.string().nullable().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}$/),
  durationMinutes: z
    .number()
    .int()
    .min(120, 'A duração mínima de cada sessão é de 2 horas (120 minutos).')
    .max(480)
    .default(120),
  status: z.enum(['draft', 'published', 'completed', 'canceled']).default('published'),
  productIds: z.array(z.string()).default([]),
  memberIds: z.array(z.string()).default([]),
  manualMeetUrl: z.string().url('Link manual inválido.').nullable().optional().or(z.literal('')),
  useGoogleMeet: z.boolean().default(true),
});

export function createAdminMentorshipsRouter(getDb: () => DbClient): Router {
  const router = Router();

  function schedulePendingPoll(kind: 'individual' | 'group', id: string, googleEventId: string) {
    const timer = setTimeout(async () => {
      try {
        const db = getDb();
        const provider = new GoogleCalendarMeetProvider(db);
        const result = await provider.refreshConference(googleEventId);
        const table = kind === 'individual' ? 'mentorships' : 'group_mentorships';
        if (result.conferenceStatus === 'success' && result.meetUrl) {
          await db.run(
            `UPDATE ${table}
             SET conference_status = 'success', meet_url = ?, integration_error = NULL, updated_at = ?
             WHERE id = ?`,
            result.meetUrl,
            nowIso(),
            id,
          );
        } else if (result.conferenceStatus === 'failure') {
          await db.run(
            `UPDATE ${table}
             SET conference_status = 'failure', integration_error = ?, updated_at = ?
             WHERE id = ?`,
            result.errorMessage,
            nowIso(),
            id,
          );
        }
      } catch {
        // Background retry failed silently; admin can refresh manually
      }
    }, 4500);
    timer.unref();
  }

  // --- INDIVIDUAL MENTORSHIPS ---
  router.get('/mentorships', async (req, res, next) => {
    try {
      const db = getDb();
      const status = typeof req.query.status === 'string' ? req.query.status : '';
      let sql = `
        SELECT m.*, u.full_name AS client_name, u.email AS client_email, u.phone AS client_phone,
               (
                 SELECT p.name
                 FROM enrollments e
                 JOIN products p ON p.id = e.product_id
                 WHERE e.user_id = u.id
                 ORDER BY CASE WHEN e.status = 'active' THEN 0 ELSE 1 END, e.created_at DESC
                 LIMIT 1
               ) AS product_name,
               (
                 SELECT p.billing_cycle
                 FROM enrollments e
                 JOIN products p ON p.id = e.product_id
                 WHERE e.user_id = u.id
                 ORDER BY CASE WHEN e.status = 'active' THEN 0 ELSE 1 END, e.created_at DESC
                 LIMIT 1
               ) AS billing_cycle
        FROM mentorships m
        JOIN users u ON u.id = m.user_id
      `;
      const params: string[] = [];
      if (status && ['scheduled', 'completed', 'canceled'].includes(status)) {
        sql += ' WHERE m.status = ?';
        params.push(status);
      }
      sql += ' ORDER BY m.starts_at ASC';
      const [mentorships, activeEnrollments, productNames] = await Promise.all([
        db.all<{ title: string } & Record<string, unknown>>(sql, ...params),
        db.all<{
          user_id: string;
          product_id: string;
          product_name: string;
          individual_mentorships_granted: number;
          expires_at: string | null;
        }>(
          `SELECT e.user_id, e.product_id, p.name AS product_name,
                  e.individual_mentorships_granted, e.expires_at
           FROM enrollments e
           JOIN products p ON p.id = e.product_id
           WHERE e.status = 'active'
           ORDER BY e.created_at DESC`,
        ),
        db.all<{ name: string }>("SELECT name FROM products WHERE status = 'active' ORDER BY sort_order ASC"),
      ]);

      const titleSet = new Set<string>(['Mentoria Individual Integrativa']);
      for (const m of mentorships) {
        if (typeof m.title === 'string' && m.title.trim()) {
          titleSet.add(m.title.trim());
        }
      }
      for (const p of productNames) {
        if (typeof p.name === 'string' && p.name.trim()) {
          titleSet.add(`Sessão — ${p.name.trim()}`);
        }
      }

      res.json({
        mentorships,
        activeEnrollments,
        systemTitles: Array.from(titleSet),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/mentorships', async (req, res, next) => {
    try {
      const parsed = createIndividualSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados de agendamento inválidos.' });
        return;
      }

      const db = getDb();
      const client = await db.get<{ id: string; full_name: string; email: string }>(
        "SELECT id, full_name, email FROM users WHERE id = ? AND role = 'member' LIMIT 1",
        parsed.data.userId,
      );

      if (!client) {
        res.status(404).json({ error: 'Cliente selecionada não encontrada.' });
        return;
      }

      let startsAt: string;
      let endsAt: string;
      try {
        const range = parseSaoPauloDateTime(
          parsed.data.date,
          parsed.data.time,
          parsed.data.durationMinutes,
        );
        startsAt = range.startsAt;
        endsAt = range.endsAt;
      } catch (err: unknown) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Data/horário inválidos.' });
        return;
      }

      const conflict = await findScheduleConflict(db, startsAt, endsAt);
      if (conflict) {
        const fmt = formatDateTimeBr(conflict.startsAt);
        res.status(409).json({
          error: `Conflito de horário: já existe a mentoria "${conflict.title}" agendada para ${fmt.full}.`,
          conflict,
        });
        return;
      }

      const id = newId();
      const requestId = `cim-ind-${id}`;
      const channel = parsed.data.meetingChannel;
      const manualUrl = parsed.data.manualMeetUrl ? parsed.data.manualMeetUrl.trim() : null;

      let conferenceProvider: 'google_meet' | 'manual' = channel === 'whatsapp' ? 'manual' : 'google_meet';
      let googleEventId: string | null = null;
      let conferenceStatus: 'not_configured' | 'pending' | 'success' | 'failure' | 'manual' =
        channel === 'whatsapp' || manualUrl ? 'manual' : 'not_configured';
      let meetUrl: string | null = null;
      let integrationError: string | null = null;

      if (channel === 'meet' && parsed.data.useGoogleMeet) {
        const provider = new GoogleCalendarMeetProvider(db);
        const conf = await provider.createConference({
          summary: `${parsed.data.title.trim()} — ${client.full_name}`,
          description: parsed.data.notes,
          startsAtIso: startsAt,
          endsAtIso: endsAt,
          attendeeEmails: [client.email],
          requestId,
        });
        googleEventId = conf.externalEventId;
        conferenceStatus = manualUrl && !conf.meetUrl ? 'manual' : conf.conferenceStatus;
        meetUrl = conf.meetUrl;
        integrationError = conf.errorMessage;
      } else if (manualUrl || channel === 'whatsapp') {
        conferenceProvider = 'manual';
        conferenceStatus = 'manual';
      }

      const now = nowIso();
      await db.run(
        `INSERT INTO mentorships (
          id, user_id, title, notes, starts_at, ends_at, duration_minutes, timezone, status,
          meeting_channel, conference_provider, google_event_id, google_request_id, conference_status,
          meet_url, manual_meet_url, integration_error, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        client.id,
        parsed.data.title.trim(),
        parsed.data.notes,
        startsAt,
        endsAt,
        parsed.data.durationMinutes,
        SAO_PAULO_TZ,
        channel,
        conferenceProvider,
        googleEventId,
        requestId,
        conferenceStatus,
        meetUrl,
        manualUrl,
        integrationError,
        req.user!.id,
        now,
        now,
      );

      if (conferenceStatus === 'pending' && googleEventId) {
        schedulePendingPoll('individual', id, googleEventId);
      }

      const fmt = formatDateTimeBr(startsAt);
      const channelLabel = channel === 'whatsapp' ? 'via WhatsApp' : 'via Google Meet';
      await createNotification(db, {
        userId: client.id,
        type: 'mentorship_scheduled',
        title: `Nova mentoria agendada (${channelLabel})`,
        body: `"${parsed.data.title.trim()}" foi confirmada para ${fmt.full} ${channelLabel}.`,
        linkUrl: '/app/mentorias',
        metadata: { mentorshipId: id, meetingChannel: channel },
      });

      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'mentorship.scheduled',
        entityType: 'mentorship',
        entityId: id,
        summary: `Mentoria individual (${channelLabel}) agendada para ${client.full_name} em ${fmt.full}`,
        ipAddress: req.ip,
      });

      const created = await db.get('SELECT * FROM mentorships WHERE id = ?', id);
      res.status(201).json({ mentorship: created });
    } catch (err) {
      next(err);
    }
  });

  router.put('/mentorships/:id', async (req, res, next) => {
    try {
      const parsed = updateIndividualSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }

      const db = getDb();
      const existing = await db.get<Record<string, unknown>>(
        'SELECT * FROM mentorships WHERE id = ?',
        req.params.id,
      );

      if (!existing) {
        res.status(404).json({ error: 'Mentoria não encontrada.' });
        return;
      }

      let startsAt = String(existing.starts_at);
      let endsAt = String(existing.ends_at);
      const duration = parsed.data.durationMinutes ?? Number(existing.duration_minutes);
      const timeChanged = Boolean(parsed.data.date || parsed.data.time || parsed.data.durationMinutes);

      if (parsed.data.date && parsed.data.time) {
        const range = parseSaoPauloDateTime(parsed.data.date, parsed.data.time, duration);
        startsAt = range.startsAt;
        endsAt = range.endsAt;
      } else if (parsed.data.durationMinutes) {
        endsAt = new Date(new Date(startsAt).getTime() + duration * 60_000).toISOString();
      }

      const nextStatus = parsed.data.status ?? String(existing.status);
      if (nextStatus === 'scheduled' && timeChanged) {
        const conflict = await findScheduleConflict(db, startsAt, endsAt, {
          kind: 'individual',
          id: req.params.id,
        });
        if (conflict) {
          const fmt = formatDateTimeBr(conflict.startsAt);
          res.status(409).json({
            error: `Conflito de horário com "${conflict.title}" (${fmt.full}).`,
            conflict,
          });
          return;
        }
      }

      const nextManual =
        parsed.data.manualMeetUrl !== undefined
          ? parsed.data.manualMeetUrl
            ? parsed.data.manualMeetUrl.trim()
            : null
          : (existing.manual_meet_url as string | null);

      let conferenceStatus = String(existing.conference_status);
      let meetUrl = existing.meet_url as string | null;
      let integrationError = existing.integration_error as string | null;

      if (existing.google_event_id) {
        const provider = new GoogleCalendarMeetProvider(db);
        if (nextStatus === 'canceled' && existing.status !== 'canceled') {
          await provider.cancelConference(String(existing.google_event_id));
        } else if (timeChanged || parsed.data.title || parsed.data.notes !== undefined) {
          const upd = await provider.updateConference(String(existing.google_event_id), {
            summary: parsed.data.title ?? String(existing.title),
            description: parsed.data.notes ?? String(existing.notes),
            startsAtIso: startsAt,
            endsAtIso: endsAt,
          });
          if (upd.meetUrl) meetUrl = upd.meetUrl;
          conferenceStatus = upd.conferenceStatus;
          integrationError = upd.errorMessage;
        }
      }

      if (nextManual && !meetUrl) {
        conferenceStatus = 'manual';
      }
      const nextChannel = parsed.data.meetingChannel ?? String(existing.meeting_channel ?? 'meet');

      await db.run(
        `UPDATE mentorships
         SET title = ?, notes = ?, starts_at = ?, ends_at = ?, duration_minutes = ?,
             status = ?, meeting_channel = ?, conference_status = ?, meet_url = ?, manual_meet_url = ?,
             integration_error = ?, updated_at = ?
         WHERE id = ?`,
        parsed.data.title?.trim() ?? String(existing.title),
        parsed.data.notes ?? String(existing.notes ?? ''),
        startsAt,
        endsAt,
        duration,
        nextStatus,
        nextChannel,
        conferenceStatus,
        meetUrl,
        nextManual,
        integrationError,
        nowIso(),
        req.params.id,
      );

      const fmt = formatDateTimeBr(startsAt);
      if (nextStatus === 'canceled' && existing.status !== 'canceled') {
        await createNotification(db, {
          userId: String(existing.user_id),
          type: 'mentorship_canceled',
          title: 'Mentoria individual cancelada',
          body: `Sua mentoria "${parsed.data.title ?? existing.title}" foi cancelada pela administradora.`,
          linkUrl: '/app/mentorias',
        });
      } else if (nextStatus === 'completed' && existing.status !== 'completed') {
        const doneRow = await db.get<{ cnt: number }>(
          "SELECT COUNT(*) AS cnt FROM mentorships WHERE user_id = ? AND status = 'completed'",
          String(existing.user_id),
        );
        const doneCount = Number(doneRow?.cnt ?? 0);
        const eligibleMsg =
          doneCount >= 6
            ? ' Você completou 6 sessões e já pode solicitar seu Certificado de Conclusão!'
            : ` Progresso para o certificado: ${doneCount}/6 sessões.`;
        await createNotification(db, {
          userId: String(existing.user_id),
          type: 'mentorship_scheduled',
          title: 'Sessão contabilizada como realizada!',
          body: `Sua sessão "${parsed.data.title ?? existing.title}" foi concluída.${eligibleMsg}`,
          linkUrl: '/app/mentorias',
        });
      } else if (timeChanged && nextStatus === 'scheduled') {
        await createNotification(db, {
          userId: String(existing.user_id),
          type: 'mentorship_rescheduled',
          title: 'Mentoria individual reagendada',
          body: `Novo horário confirmado para "${parsed.data.title ?? existing.title}": ${fmt.full}.`,
          linkUrl: '/app/mentorias',
        });
      }

      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: `mentorship.${nextStatus}`,
        entityType: 'mentorship',
        entityId: req.params.id,
        summary: `Mentoria atualizada (${nextStatus}) para ${fmt.full}`,
        ipAddress: req.ip,
      });

      res.json({ mentorship: await db.get('SELECT * FROM mentorships WHERE id = ?', req.params.id) });
    } catch (err) {
      next(err);
    }
  });

  // 1-click mark session as completed (optionally updating title/notes when pulled from modal)
  router.post('/mentorships/:id/complete', async (req, res, next) => {
    try {
      const bodySchema = z
        .object({
          title: z.string().min(2).optional(),
          notes: z.string().optional(),
        })
        .optional();
      const parsedBody = bodySchema.safeParse(req.body ?? {});
      const db = getDb();
      const row = await db.get<{
        id: string;
        user_id: string;
        title: string;
        notes: string;
        status: string;
        starts_at: string;
      }>('SELECT * FROM mentorships WHERE id = ?', req.params.id);

      if (!row) {
        res.status(404).json({ error: 'Mentoria não encontrada.' });
        return;
      }

      const finalTitle = parsedBody.success && parsedBody.data?.title
        ? parsedBody.data.title.trim()
        : row.title;
      const finalNotes = parsedBody.success && parsedBody.data?.notes !== undefined
        ? parsedBody.data.notes
        : row.notes;

      if (row.status !== 'completed') {
        await db.run(
          "UPDATE mentorships SET status = 'completed', title = ?, notes = ?, updated_at = ? WHERE id = ?",
          finalTitle,
          finalNotes,
          nowIso(),
          row.id,
        );

        const doneRow = await db.get<{ cnt: number }>(
          "SELECT COUNT(*) AS cnt FROM mentorships WHERE user_id = ? AND status = 'completed'",
          row.user_id,
        );
        const doneCount = Number(doneRow?.cnt ?? 0);

        const eligibleMsg =
          doneCount >= 6
            ? ' Você completou 6 sessões e já está elegível ao Certificado de Conclusão!'
            : ` Progresso para o certificado: ${doneCount}/6 sessões.`;

        await createNotification(db, {
          userId: row.user_id,
          type: 'mentorship_scheduled',
          title: 'Sessão contabilizada como realizada!',
          body: `Sua sessão "${finalTitle}" foi registrada como concluída.${eligibleMsg}`,
          linkUrl: '/app/mentorias',
          metadata: { mentorshipId: row.id, completedSessions: doneCount },
        });

        await recordAuditLog(db, {
          actorId: req.user!.id,
          actorRole: 'admin',
          action: 'mentorship.completed',
          entityType: 'mentorship',
          entityId: row.id,
          summary: `Sessão "${finalTitle}" contabilizada como realizada (total cliente: ${doneCount}).`,
          ipAddress: req.ip,
        });
      }

      const totalDoneRow = await db.get<{ cnt: number }>(
        "SELECT COUNT(*) AS cnt FROM mentorships WHERE user_id = ? AND status = 'completed'",
        row.user_id,
      );

      res.json({
        ok: true,
        completedSessions: Number(totalDoneRow?.cnt ?? 0),
        mentorship: await db.get('SELECT * FROM mentorships WHERE id = ?', row.id),
      });
    } catch (err) {
      next(err);
    }
  });

  // Announce / send reminder notification in Member App for a scheduled session
  router.post('/mentorships/:id/announce', async (req, res, next) => {
    try {
      const db = getDb();
      const row = await db.get<{
        id: string;
        user_id: string;
        title: string;
        starts_at: string;
        meet_url: string | null;
        manual_meet_url: string | null;
      }>('SELECT * FROM mentorships WHERE id = ?', req.params.id);

      if (!row) {
        res.status(404).json({ error: 'Mentoria não encontrada.' });
        return;
      }

      const fmt = formatDateTimeBr(row.starts_at);
      const link = row.manual_meet_url || row.meet_url;
      await createNotification(db, {
        userId: row.user_id,
        type: 'mentorship_scheduled',
        title: `Sessão confirmada: ${fmt.full}`,
        body: link
          ? `Camila confirmou sua mentoria "${row.title}" para ${fmt.full}. Acesse sua sala Google Meet na aba Mentorias.`
          : `Camila confirmou sua mentoria "${row.title}" para ${fmt.full}. O link da sala estará disponível em Mentorias.`,
        linkUrl: '/app/mentorias',
        metadata: { mentorshipId: row.id },
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Record an ad-hoc completed session directly (minimum 2h = 120m)
  router.post('/mentorships/record-completed', async (req, res, next) => {
    try {
      const schema = z.object({
        userId: z.string().min(1),
        title: z.string().min(2).default('Sessão Individual Realizada'),
        notes: z.string().optional().default(''),
        durationMinutes: z.number().int().min(120).max(480).default(120),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Dados inválidos. Duração mínima de 2 horas (120 minutos).' });
        return;
      }

      const db = getDb();
      const client = await db.get<{ id: string; full_name: string }>(
        "SELECT id, full_name FROM users WHERE id = ? AND role = 'member' LIMIT 1",
        parsed.data.userId,
      );

      if (!client) {
        res.status(404).json({ error: 'Cliente não encontrado.' });
        return;
      }

      const now = nowIso();
      const endIso = new Date(Date.now() + parsed.data.durationMinutes * 60_000).toISOString();
      const id = newId();

      await db.run(
        `INSERT INTO mentorships (
          id, user_id, title, notes, starts_at, ends_at, duration_minutes, timezone, status,
          conference_provider, conference_status, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'completed', 'manual', 'manual', ?, ?, ?)`,
        id,
        client.id,
        parsed.data.title.trim(),
        parsed.data.notes,
        now,
        endIso,
        parsed.data.durationMinutes,
        SAO_PAULO_TZ,
        req.user!.id,
        now,
        now,
      );

      const doneRow = await db.get<{ cnt: number }>(
        "SELECT COUNT(*) AS cnt FROM mentorships WHERE user_id = ? AND status = 'completed'",
        client.id,
      );
      const doneCount = Number(doneRow?.cnt ?? 0);

      await createNotification(db, {
        userId: client.id,
        type: 'mentorship_scheduled',
        title: 'Sessão contabilizada no seu módulo!',
        body: `Sua sessão "${parsed.data.title.trim()}" foi contabilizada (${doneCount}/6 para o certificado).`,
        linkUrl: '/app/mentorias',
      });

      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'mentorship.completed',
        entityType: 'mentorship',
        entityId: id,
        summary: `Sessão avulsa contabilizada para ${client.full_name} (total: ${doneCount}).`,
        ipAddress: req.ip,
      });

      res.status(201).json({ ok: true, id, completedSessions: doneCount });
    } catch (err) {
      next(err);
    }
  });

  router.post('/mentorships/:id/refresh-conference', async (req, res, next) => {
    try {
      const db = getDb();
      const row = await db.get<{ id: string; google_event_id: string | null }>(
        'SELECT * FROM mentorships WHERE id = ?',
        req.params.id,
      );

      if (!row || !row.google_event_id) {
        res.status(400).json({ error: 'Esta mentoria não possui evento Google vinculado.' });
        return;
      }

      const result = await new GoogleCalendarMeetProvider(db).refreshConference(row.google_event_id);
      await db.run(
        `UPDATE mentorships
         SET conference_status = ?, meet_url = COALESCE(?, meet_url), integration_error = ?, updated_at = ?
         WHERE id = ?`,
        result.conferenceStatus,
        result.meetUrl,
        result.errorMessage,
        nowIso(),
        row.id,
      );

      res.json({ result });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/mentorships/:id', async (req, res, next) => {
    try {
      const db = getDb();
      const row = await db.get<{
        id: string;
        user_id: string;
        title: string;
        google_event_id: string | null;
      }>('SELECT * FROM mentorships WHERE id = ?', req.params.id);

      if (!row) {
        res.status(404).json({ error: 'Mentoria não encontrada.' });
        return;
      }

      if (row.google_event_id) {
        await new GoogleCalendarMeetProvider(db).cancelConference(row.google_event_id);
      }

      await db.run(
        "UPDATE mentorships SET status = 'canceled', updated_at = ? WHERE id = ?",
        nowIso(),
        row.id,
      );

      await createNotification(db, {
        userId: row.user_id,
        type: 'mentorship_canceled',
        title: 'Mentoria individual cancelada',
        body: `Sua mentoria "${row.title}" foi cancelada.`,
        linkUrl: '/app/mentorias',
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // --- GROUP MENTORSHIPS ---
  router.get('/group-mentorships', async (_req, res, next) => {
    try {
      const db = getDb();
      const list = await db.all<Record<string, unknown>>(
        'SELECT * FROM group_mentorships ORDER BY starts_at ASC',
      );

      const prodLinks = await db.all<{ group_mentorship_id: string; product_id: string }>(
        'SELECT group_mentorship_id, product_id FROM group_mentorship_products',
      );

      const memLinks = await db.all<{ group_mentorship_id: string; user_id: string }>(
        'SELECT group_mentorship_id, user_id FROM group_mentorship_members',
      );

      res.json({
        groupMentorships: list.map((g) => ({
          ...g,
          productIds: prodLinks
            .filter((p) => p.group_mentorship_id === g.id)
            .map((p) => p.product_id),
          memberIds: memLinks
            .filter((m) => m.group_mentorship_id === g.id)
            .map((m) => m.user_id),
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/group-mentorships', async (req, res, next) => {
    try {
      const parsed = groupMentorshipSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }

      const db = getDb();
      const range = parseSaoPauloDateTime(
        parsed.data.date,
        parsed.data.time,
        parsed.data.durationMinutes,
      );

      const conflict = await findScheduleConflict(db, range.startsAt, range.endsAt);
      if (conflict) {
        const fmt = formatDateTimeBr(conflict.startsAt);
        res.status(409).json({
          error: `Conflito de horário com "${conflict.title}" (${fmt.full}).`,
          conflict,
        });
        return;
      }

      const id = newId();
      const requestId = `cim-grp-${id}`;
      const manualUrl = parsed.data.manualMeetUrl ? parsed.data.manualMeetUrl.trim() : null;

      let googleEventId: string | null = null;
      let conferenceStatus: 'not_configured' | 'pending' | 'success' | 'failure' | 'manual' =
        manualUrl ? 'manual' : 'not_configured';
      let meetUrl: string | null = null;
      let integrationError: string | null = null;

      if (parsed.data.useGoogleMeet) {
        const conf = await new GoogleCalendarMeetProvider(db).createConference({
          summary: `[Grupo] ${parsed.data.title.trim()}`,
          description: parsed.data.description,
          startsAtIso: range.startsAt,
          endsAtIso: range.endsAt,
          requestId,
        });
        googleEventId = conf.externalEventId;
        conferenceStatus = manualUrl && !conf.meetUrl ? 'manual' : conf.conferenceStatus;
        meetUrl = conf.meetUrl;
        integrationError = conf.errorMessage;
      }

      const now = nowIso();
      await withTransaction(db, async (tx) => {
        await tx.run(
          `INSERT INTO group_mentorships (
            id, title, description, cover_image_url, starts_at, ends_at, duration_minutes,
            timezone, status, conference_provider, google_event_id, google_request_id,
            conference_status, meet_url, manual_meet_url, integration_error, created_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          id,
          parsed.data.title.trim(),
          parsed.data.description.trim(),
          parsed.data.coverImageUrl ?? null,
          range.startsAt,
          range.endsAt,
          parsed.data.durationMinutes,
          SAO_PAULO_TZ,
          parsed.data.status,
          parsed.data.useGoogleMeet ? 'google_meet' : 'manual',
          googleEventId,
          requestId,
          conferenceStatus,
          meetUrl,
          manualUrl,
          integrationError,
          req.user!.id,
          now,
          now,
        );

        for (const pid of parsed.data.productIds) {
          await tx.run(
            'INSERT INTO group_mentorship_products (group_mentorship_id, product_id) VALUES (?, ?) ON CONFLICT DO NOTHING',
            id,
            pid,
          );
        }
        for (const uid of parsed.data.memberIds) {
          await tx.run(
            'INSERT INTO group_mentorship_members (group_mentorship_id, user_id) VALUES (?, ?) ON CONFLICT DO NOTHING',
            id,
            uid,
          );
        }
      });

      if (conferenceStatus === 'pending' && googleEventId) {
        schedulePendingPoll('group', id, googleEventId);
      }

      if (parsed.data.status === 'published') {
        const memberIds = await getAuthorizedGroupMentorshipMemberIds(db, id);
        const fmt = formatDateTimeBr(range.startsAt);
        await notifyUsers(db, memberIds, {
          type: 'group_mentorship_created',
          title: 'Nova mentoria em grupo disponível',
          body: `"${parsed.data.title.trim()}" agendada para ${fmt.full}.`,
          linkUrl: '/app/mentorias',
          metadata: { groupMentorshipId: id },
        });
      }

      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'group_mentorship.created',
        entityType: 'group_mentorship',
        entityId: id,
        summary: `Mentoria em grupo criada: ${parsed.data.title}`,
        ipAddress: req.ip,
      });

      res.status(201).json({
        groupMentorship: await db.get('SELECT * FROM group_mentorships WHERE id = ?', id),
      });
    } catch (err) {
      next(err);
    }
  });

  router.put('/group-mentorships/:id', async (req, res, next) => {
    try {
      const parsed = groupMentorshipSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }

      const db = getDb();
      const existing = await db.get<Record<string, unknown>>(
        'SELECT * FROM group_mentorships WHERE id = ?',
        req.params.id,
      );

      if (!existing) {
        res.status(404).json({ error: 'Mentoria em grupo não encontrada.' });
        return;
      }

      const range = parseSaoPauloDateTime(
        parsed.data.date,
        parsed.data.time,
        parsed.data.durationMinutes,
      );

      if (parsed.data.status !== 'canceled' && parsed.data.status !== 'completed') {
        const conflict = await findScheduleConflict(db, range.startsAt, range.endsAt, {
          kind: 'group',
          id: req.params.id,
        });
        if (conflict) {
          const fmt = formatDateTimeBr(conflict.startsAt);
          res.status(409).json({
            error: `Conflito de horário com "${conflict.title}" (${fmt.full}).`,
            conflict,
          });
          return;
        }
      }

      const manualUrl = parsed.data.manualMeetUrl ? parsed.data.manualMeetUrl.trim() : null;
      let meetUrl = existing.meet_url as string | null;
      let conferenceStatus = String(existing.conference_status);
      let integrationError = existing.integration_error as string | null;

      if (existing.google_event_id) {
        const provider = new GoogleCalendarMeetProvider(db);
        if (parsed.data.status === 'canceled' && existing.status !== 'canceled') {
          await provider.cancelConference(String(existing.google_event_id));
        } else {
          const upd = await provider.updateConference(String(existing.google_event_id), {
            summary: `[Grupo] ${parsed.data.title.trim()}`,
            description: parsed.data.description,
            startsAtIso: range.startsAt,
            endsAtIso: range.endsAt,
          });
          if (upd.meetUrl) meetUrl = upd.meetUrl;
          conferenceStatus = upd.conferenceStatus;
          integrationError = upd.errorMessage;
        }
      }

      if (manualUrl && !meetUrl) conferenceStatus = 'manual';

      await withTransaction(db, async (tx) => {
        await tx.run(
          `UPDATE group_mentorships
           SET title = ?, description = ?, cover_image_url = ?, starts_at = ?, ends_at = ?,
               duration_minutes = ?, status = ?, conference_status = ?, meet_url = ?,
               manual_meet_url = ?, integration_error = ?, updated_at = ?
           WHERE id = ?`,
          parsed.data.title.trim(),
          parsed.data.description.trim(),
          parsed.data.coverImageUrl ?? null,
          range.startsAt,
          range.endsAt,
          parsed.data.durationMinutes,
          parsed.data.status,
          conferenceStatus,
          meetUrl,
          manualUrl,
          integrationError,
          nowIso(),
          req.params.id,
        );

        await tx.run(
          'DELETE FROM group_mentorship_products WHERE group_mentorship_id = ?',
          req.params.id,
        );
        await tx.run(
          'DELETE FROM group_mentorship_members WHERE group_mentorship_id = ?',
          req.params.id,
        );
        for (const pid of parsed.data.productIds) {
          await tx.run(
            'INSERT INTO group_mentorship_products (group_mentorship_id, product_id) VALUES (?, ?) ON CONFLICT DO NOTHING',
            req.params.id,
            pid,
          );
        }
        for (const uid of parsed.data.memberIds) {
          await tx.run(
            'INSERT INTO group_mentorship_members (group_mentorship_id, user_id) VALUES (?, ?) ON CONFLICT DO NOTHING',
            req.params.id,
            uid,
          );
        }
      });

      if (parsed.data.status === 'published') {
        const memberIds = await getAuthorizedGroupMentorshipMemberIds(db, req.params.id);
        const fmt = formatDateTimeBr(range.startsAt);
        await notifyUsers(db, memberIds, {
          type:
            existing.status === 'draft'
              ? 'group_mentorship_created'
              : 'mentorship_rescheduled',
          title:
            existing.status === 'draft'
              ? 'Nova mentoria em grupo disponível'
              : 'Mentoria em grupo atualizada',
          body: `"${parsed.data.title.trim()}" confirmada para ${fmt.full}.`,
          linkUrl: '/app/mentorias',
          metadata: { groupMentorshipId: req.params.id },
        });
      }

      res.json({
        groupMentorship: await db.get('SELECT * FROM group_mentorships WHERE id = ?', req.params.id),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/group-mentorships/:id/refresh-conference', async (req, res, next) => {
    try {
      const db = getDb();
      const row = await db.get<{ id: string; google_event_id: string | null }>(
        'SELECT id, google_event_id FROM group_mentorships WHERE id = ?',
        req.params.id,
      );

      if (!row || !row.google_event_id) {
        res.status(400).json({ error: 'Mentoria sem evento Google vinculado.' });
        return;
      }

      const result = await new GoogleCalendarMeetProvider(db).refreshConference(row.google_event_id);
      await db.run(
        `UPDATE group_mentorships
         SET conference_status = ?, meet_url = COALESCE(?, meet_url), integration_error = ?, updated_at = ?
         WHERE id = ?`,
        result.conferenceStatus,
        result.meetUrl,
        result.errorMessage,
        nowIso(),
        row.id,
      );

      res.json({ result });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
