import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import type { DbClient } from '../db/connection.js';
import { requireMember } from '../middleware/auth.js';
import {
  canMemberAccessLesson,
  getMemberActiveEnrollments,
  getMemberContentAccess,
} from '../services/access/AccessService.js';
import { recordAuditLog } from '../services/audit.js';
import { createNotification, notifyAdminsPush, runSubscriptionExpirySweep } from '../services/notifications/NotificationService.js';
import { formatDateTimeBr, nowIso } from '../utils/timezone.js';
import { hashPassword, newId, verifyPassword } from '../utils/crypto.js';
import { uploadExerciseAttachment, uploadPublicImage, parseTestimonialPhotos } from '../utils/uploads.js';
import { youtubeThumbnailUrl } from '../utils/videoThumbnail.js';
import { createPresignedUpload, isR2StorageRef } from '../services/storage/R2StorageService.js';

const REFUND_WINDOW_DAYS = 7;

/** The welcome lesson plays the platform intro video when it has no video of its own. */
function usesIntroVideo(lessonTitle: string, moduleTitle: string): boolean {
  const lesson = lessonTitle.toLowerCase();
  return (
    lesson.includes('boas-vindas') ||
    lesson.includes('apresenta') ||
    moduleTitle.toLowerCase().includes('apresenta')
  );
}

const progressSchema = z.object({
  completed: z.boolean().optional(),
  lastPositionSeconds: z.number().int().min(0).optional(),
  exerciseNotes: z.string().max(10000).optional(),
});

const profileUpdateSchema = z.object({
  fullName: z.string().min(2, 'Informe seu nome completo.').max(120),
  phone: z.string().max(30).optional().default(''),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Informe a senha atual.'),
  newPassword: z.string().min(8, 'A nova senha deve ter pelo menos 8 caracteres.'),
});

const pushSubscribeSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({
    p256dh: z.string().min(1),
    auth: z.string().min(1),
  }),
});

const refundRequestSchema = z.object({
  paymentId: z.string().min(1, 'Selecione a compra para solicitar reembolso.'),
  reason: z.string().trim().min(5, 'Descreva brevemente o motivo do reembolso.').max(1500),
});

function computeRefundWindow(purchaseDateIso: string, nowMs = Date.now()) {
  const purchaseMs = new Date(purchaseDateIso).getTime();
  const eligibleUntilMs = purchaseMs + REFUND_WINDOW_DAYS * 86_400_000;
  const within7Days = Number.isFinite(purchaseMs) && nowMs <= eligibleUntilMs;
  const daysSincePurchase = Number.isFinite(purchaseMs)
    ? Math.max(0, Math.floor((nowMs - purchaseMs) / 86_400_000))
    : 999;
  const daysRemaining = within7Days
    ? Math.max(0, Math.ceil((eligibleUntilMs - nowMs) / 86_400_000))
    : 0;

  return {
    purchaseDateAt: purchaseDateIso,
    eligibleUntil: Number.isFinite(eligibleUntilMs)
      ? new Date(eligibleUntilMs).toISOString()
      : purchaseDateIso,
    within7Days,
    daysSincePurchase,
    daysRemaining,
  };
}

export function createMemberRouter(getDb: () => DbClient): Router {
  const router = Router();
  router.use(requireMember);

  function computeJoinWindow(startsAtIso: string, endsAtIso: string, leadMinutes: number) {
    const nowMs = Date.now();
    const startMs = new Date(startsAtIso).getTime();
    const endMs = new Date(endsAtIso).getTime();
    const openMs = startMs - leadMinutes * 60_000;
    const closeMs = endMs + 30 * 60_000;
    return {
      canJoinNow: nowMs >= openMs && nowMs <= closeMs,
      opensAtIso: new Date(openMs).toISOString(),
    };
  }

  async function getMemberSessionsSummary(db: DbClient, userId: string) {
    const now = nowIso();
    const [activeEnrollments, paidEnrollments] = await Promise.all([
      db.all<{
        individual_mentorships_granted: number;
        product_name: string;
        billing_cycle: string;
        expires_at: string | null;
      }>(
        `SELECT e.individual_mentorships_granted, p.name AS product_name, p.billing_cycle, e.expires_at
         FROM enrollments e
         JOIN products p ON p.id = e.product_id
         WHERE e.user_id = ? AND e.status = 'active'
           AND (e.expires_at IS NULL OR e.expires_at >= ?)
         ORDER BY e.expires_at DESC NULLS LAST, e.granted_at DESC`,
        userId,
        now,
      ),
      db.all<{
        individual_mentorships_granted: number;
        product_name: string;
        billing_cycle: string;
        expires_at: string | null;
      }>(
        `SELECT e.individual_mentorships_granted, p.name AS product_name, p.billing_cycle, e.expires_at
         FROM enrollments e
         JOIN products p ON p.id = e.product_id
         WHERE e.user_id = ? AND e.status != 'revoked'
         ORDER BY e.granted_at DESC`,
        userId,
      ),
    ]);

    const granted = paidEnrollments.reduce(
      (sum, e) => sum + Number(e.individual_mentorships_granted ?? 0),
      0,
    );
    const completedRow = await db.get<{ cnt: number }>(
      "SELECT COUNT(*) AS cnt FROM mentorships WHERE user_id = ? AND status = 'completed'",
      userId,
    );
    const scheduledRow = await db.get<{ cnt: number }>(
      "SELECT COUNT(*) AS cnt FROM mentorships WHERE user_id = ? AND status = 'scheduled'",
      userId,
    );
    const completed = Number(completedRow?.cnt ?? 0);
    const scheduled = Number(scheduledRow?.cnt ?? 0);

    const primaryPlan = activeEnrollments[0] ?? paidEnrollments[0] ?? null;
    return {
      planName: primaryPlan?.product_name ?? null,
      billingCycle: primaryPlan?.billing_cycle ?? null,
      expiresAt: primaryPlan?.expires_at ?? null,
      hasActiveAccess: activeEnrollments.length > 0,
      granted,
      completed,
      scheduled,
      remaining: Math.max(0, granted - completed),
      certificateRequired: 6,
      certificateEligible: completed >= 6,
    };
  }

  async function getMemberTestimonialPrompt(
    db: DbClient,
    userId: string,
    completedSessions?: number,
    certificatesCount?: number,
  ) {
    const [completedCount, certsCount, existingTestimonial] = await Promise.all([
      completedSessions !== undefined
        ? Promise.resolve(completedSessions)
        : db
            .get<{ cnt: number }>(
              "SELECT COUNT(*) AS cnt FROM mentorships WHERE user_id = ? AND status = 'completed'",
              userId,
            )
            .then((r) => Number(r?.cnt ?? 0)),
      certificatesCount !== undefined
        ? Promise.resolve(certificatesCount)
        : db
            .get<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM certificates WHERE user_id = ?', userId)
            .then((r) => Number(r?.cnt ?? 0)),
      db.get<{
        id: string;
        author_name: string;
        rating: number;
        author_role: string;
        quote: string;
        photos_json: string;
        status: string;
        featured: number;
        created_at: string;
      }>(
        'SELECT id, author_name, rating, author_role, quote, photos_json, status, featured, created_at FROM testimonials WHERE user_id = ? ORDER BY created_at DESC LIMIT 1',
        userId,
      ),
    ]);

    return {
      eligible: completedCount >= 6 || certsCount > 0,
      canSubmit: !existingTestimonial,
      hasCertificate: certsCount > 0,
      submitted: existingTestimonial
        ? {
            id: existingTestimonial.id,
            author_name: existingTestimonial.author_name,
            rating: existingTestimonial.rating,
            author_role: existingTestimonial.author_role,
            quote: existingTestimonial.quote,
            photos: parseTestimonialPhotos(existingTestimonial.photos_json),
            status: existingTestimonial.status,
            featured: existingTestimonial.featured === 1,
            created_at: existingTestimonial.created_at,
          }
        : null,
    };
  }

  async function getAccessibleModulesData(db: DbClient, userId: string) {
    const {
      accessibleLessonIds,
      accessibleModuleIds,
      comingSoonModuleIds,
      giftModuleIds,
      giftLessonIds,
    } = await getMemberContentAccess(db, userId);
    if (
      accessibleLessonIds.size === 0 &&
      accessibleModuleIds.size === 0 &&
      comingSoonModuleIds.size === 0
    ) {
      return [];
    }

    const modules = await db.all<{
      id: string;
      title: string;
      description: string;
      cover_image_url: string | null;
      sort_order: number;
      category_name: string | null;
    }>(
      `SELECT m.id, m.title, m.description, m.cover_image_url, m.sort_order,
              c.name AS category_name
       FROM modules m
       LEFT JOIN categories c ON c.id = m.category_id
       ORDER BY m.sort_order ASC, m.created_at ASC`,
    );

    const progressRows = await db.all<{
      lesson_id: string;
      completed: number;
      last_position_seconds: number;
      last_accessed_at: string;
    }>(
      'SELECT lesson_id, completed, last_position_seconds, last_accessed_at FROM lesson_progress WHERE user_id = ?',
      userId,
    );
    const progressMap = new Map(progressRows.map((p) => [p.lesson_id, p]));

    const [allLessons, allModuleAttachments, settings] = await Promise.all([
      db.all<{
        id: string;
        module_id: string;
        title: string;
        summary: string;
        content_type: string;
        duration_seconds: number;
        cover_image_url: string | null;
        media_url: string | null;
        storage_filename: string | null;
        sort_order: number;
      }>(
        `SELECT id, module_id, title, summary, content_type, duration_seconds, cover_image_url,
                media_url, storage_filename, sort_order
         FROM lessons
         ORDER BY sort_order ASC, created_at ASC`,
      ),
      db.all<{
        id: string;
        module_id: string;
        title: string;
        mime_type: string;
        file_size_bytes: number;
        created_at: string;
      }>(
        `SELECT id, module_id, title, mime_type, file_size_bytes, created_at
         FROM module_attachments
         WHERE lesson_id IS NULL
         ORDER BY created_at ASC`,
      ),
      db.get<{ intro_video_url?: string | null }>(
        'SELECT intro_video_url FROM platform_settings WHERE id = 1',
      ),
    ]);

    const result = [];
    for (const mod of modules) {
      const isModGift = giftModuleIds.has(mod.id);
      const modLessons = allLessons
        .filter((l) => l.module_id === mod.id && accessibleLessonIds.has(l.id))
        .map((l) => {
          const prog = progressMap.get(l.id);
          const videoUrl =
            l.content_type !== 'video' || l.storage_filename
              ? null
              : l.media_url || (usesIntroVideo(l.title, mod.title) ? settings?.intro_video_url : null);
          return {
            id: l.id,
            title: l.title,
            summary: l.summary,
            contentType: l.content_type,
            durationSeconds: l.duration_seconds,
            coverImageUrl: l.cover_image_url,
            thumbnailUrl: l.cover_image_url || youtubeThumbnailUrl(videoUrl),
            isGift: isModGift || giftLessonIds.has(l.id),
            completed: prog?.completed === 1,
            lastPositionSeconds: prog?.last_position_seconds ?? 0,
            lastAccessedAt: prog?.last_accessed_at ?? null,
          };
        });

      const modAttachments = accessibleModuleIds.has(mod.id)
        ? allModuleAttachments
            .filter((a) => a.module_id === mod.id)
            .map((a) => ({
              id: a.id,
              title: a.title,
              mimeType: a.mime_type,
              fileSizeBytes: Number(a.file_size_bytes ?? 0),
              createdAt: a.created_at,
              url: `/api/media/module-attachments/${a.id}`,
            }))
        : [];

      const comingSoon = comingSoonModuleIds.has(mod.id);
      if (!comingSoon && modLessons.length === 0 && modAttachments.length === 0) continue;
      const completedCount = modLessons.filter((l) => l.completed).length;
      const giftLessonsCount = modLessons.filter((l) => l.isGift).length;

      result.push({
        id: mod.id,
        title: mod.title,
        description: mod.description,
        coverImageUrl: mod.cover_image_url,
        categoryName: mod.category_name,
        comingSoon,
        isGift: isModGift,
        giftLessonsCount,
        totalLessons: modLessons.length,
        completedLessons: completedCount,
        progressPercent:
          modLessons.length > 0 ? Math.round((completedCount / modLessons.length) * 100) : 0,
        attachments: modAttachments,
        lessons: modLessons,
      });
    }

    return result;
  }

  // Member Home screen data
  router.get('/home', async (req, res, next) => {
    try {
      const db = getDb();
      const userId = req.user!.id;
      const firstName = req.user!.fullName.trim().split(/\s+/)[0] ?? req.user!.fullName;

      const modules = await getAccessibleModulesData(db, userId);

      let continueLesson: {
        lessonId: string;
        lessonTitle: string;
        moduleId: string;
        moduleTitle: string;
        contentType: string;
        lastPositionSeconds: number;
        isGift: boolean;
      } | null = null;

      const allModLessons = modules.flatMap((m) =>
        m.lessons.map((l) => ({ ...l, moduleId: m.id, moduleTitle: m.title })),
      );
      const inProgress = allModLessons
        .filter((l) => !l.completed && l.lastAccessedAt)
        .sort((a, b) => (b.lastAccessedAt ?? '').localeCompare(a.lastAccessedAt ?? ''));
      const nextUncompleted =
        inProgress[0] ?? allModLessons.find((l) => !l.completed) ?? allModLessons[0];

      if (nextUncompleted) {
        continueLesson = {
          lessonId: nextUncompleted.id,
          lessonTitle: nextUncompleted.title,
          moduleId: nextUncompleted.moduleId,
          moduleTitle: nextUncompleted.moduleTitle,
          contentType: nextUncompleted.contentType,
          lastPositionSeconds: nextUncompleted.lastPositionSeconds,
          isGift: nextUncompleted.isGift,
        };
      }

      const settings = await db.get<{ mentorship_join_lead_minutes: number; whatsapp_number: string }>(
        'SELECT mentorship_join_lead_minutes, whatsapp_number FROM platform_settings WHERE id = 1',
      );
      const leadMin = settings?.mentorship_join_lead_minutes ?? 15;
      const mentorWaDigits = String(settings?.whatsapp_number ?? '').replace(/\D/g, '');
      const defaultWaUrl = mentorWaDigits
        ? `https://wa.me/${mentorWaDigits.startsWith('55') ? mentorWaDigits : `55${mentorWaDigits}`}`
        : null;
      const now = nowIso();

      const nextIndividual = await db.get<Record<string, unknown>>(
        `SELECT id, title, starts_at, ends_at, duration_minutes, status,
                meeting_channel, conference_status, meet_url, manual_meet_url
         FROM mentorships
         WHERE user_id = ? AND status = 'scheduled' AND ends_at >= ?
         ORDER BY starts_at ASC
         LIMIT 1`,
        userId,
        now,
      );

      let nextMentorship: Record<string, unknown> | null = null;
      if (nextIndividual) {
        const channel =
          (nextIndividual.meeting_channel as string | undefined) === 'whatsapp'
            ? 'whatsapp'
            : 'meet';
        const effectiveLink =
          (nextIndividual.manual_meet_url as string | null) ??
          (channel === 'whatsapp' ? defaultWaUrl : (nextIndividual.meet_url as string | null));
        const formatted = formatDateTimeBr(String(nextIndividual.starts_at));
        const win = computeJoinWindow(
          String(nextIndividual.starts_at),
          String(nextIndividual.ends_at),
          leadMin,
        );
        nextMentorship = {
          kind: 'individual',
          id: nextIndividual.id,
          title: nextIndividual.title,
          startsAt: nextIndividual.starts_at,
          endsAt: nextIndividual.ends_at,
          durationMinutes: nextIndividual.duration_minutes,
          dateBr: formatted.date,
          timeBr: formatted.time,
          status: nextIndividual.status,
          meetingChannel: channel,
          conferenceStatus: nextIndividual.conference_status,
          hasLink: Boolean(effectiveLink),
          meetUrl: win.canJoinNow || channel === 'whatsapp' ? effectiveLink : null,
          canJoinNow: (win.canJoinNow || channel === 'whatsapp') && Boolean(effectiveLink),
          opensAtIso: win.opensAtIso,
        };
      }

      const announcements = await db.all(
        `SELECT id, title, body, published_at
         FROM announcements
         WHERE status = 'published'
         ORDER BY published_at DESC
         LIMIT 5`,
      );

      const unreadNotifications = await db.get<{ count: number }>(
        'SELECT COUNT(*) AS count FROM notifications WHERE user_id = ? AND read_at IS NULL',
        userId,
      );

      const sessionsSummary = await getMemberSessionsSummary(db, userId);
      const testimonialPrompt = await getMemberTestimonialPrompt(db, userId, sessionsSummary.completed);

      void runSubscriptionExpirySweep(db).catch(() => {
        // Never block member home load
      });

      res.json({
        firstName,
        continueLesson,
        nextMentorship,
        modules: modules.map(({ lessons: _lessons, ...m }) => m),
        announcements,
        unreadNotificationsCount: Number(unreadNotifications?.count ?? 0),
        joinLeadMinutes: leadMin,
        sessionsSummary,
        testimonialPrompt,
      });
    } catch (err) {
      next(err);
    }
  });

  // Contents list (modules + lessons + progress)
  router.get('/contents', async (req, res, next) => {
    try {
      const db = getDb();
      const modules = await getAccessibleModulesData(db, req.user!.id);
      const totalLessons = modules.reduce((acc, m) => acc + m.totalLessons, 0);
      const completedLessons = modules.reduce((acc, m) => acc + m.completedLessons, 0);

      res.json({
        modules,
        summary: {
          totalLessons,
          completedLessons,
          overallProgressPercent:
            totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 0,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  // Single lesson detail (strict anti-IDOR check)
  router.get('/lessons/:lessonId', async (req, res, next) => {
    try {
      const db = getDb();
      const userId = req.user!.id;
      const lessonId = req.params.lessonId;

      const { accessibleLessonIds, giftModuleIds, giftLessonIds } = await getMemberContentAccess(
        db,
        userId,
      );
      if (!accessibleLessonIds.has(lessonId)) {
        res.status(403).json({ error: 'Você não tem acesso a esta aula ou conteúdo.' });
        return;
      }

      const lesson = await db.get<Record<string, unknown>>(
        `SELECT l.*, m.title AS module_title
         FROM lessons l
         JOIN modules m ON m.id = l.module_id
         WHERE l.id = ? LIMIT 1`,
        lessonId,
      );

      if (!lesson) {
        res.status(404).json({ error: 'Aula não encontrada.' });
        return;
      }

      const progress = await db.get<{
        completed: number;
        completed_at: string | null;
        last_position_seconds: number;
        exercise_notes: string;
      }>(
        `SELECT completed, completed_at, last_position_seconds, exercise_notes
         FROM lesson_progress WHERE user_id = ? AND lesson_id = ?`,
        userId,
        lessonId,
      );

      await db.run(
        `INSERT INTO lesson_progress (user_id, lesson_id, completed, last_position_seconds, last_accessed_at)
         VALUES (?, ?, 0, 0, ?)
         ON CONFLICT(user_id, lesson_id) DO UPDATE SET last_accessed_at = excluded.last_accessed_at`,
        userId,
        lessonId,
        nowIso(),
      );

      const attachments = await db.all<{
        id: string;
        kind: 'file' | 'audio';
        title: string;
        mime_type: string;
        file_size_bytes: number;
        duration_seconds: number;
        created_at: string;
      }>(
        `SELECT id, kind, title, mime_type, file_size_bytes, duration_seconds, created_at
         FROM lesson_exercise_attachments
         WHERE user_id = ? AND lesson_id = ?
         ORDER BY created_at DESC`,
        userId,
        lessonId,
      );

      const materials = await db.all<{
        id: string;
        title: string;
        mime_type: string;
        file_size_bytes: number;
      }>(
        `SELECT id, title, mime_type, file_size_bytes
         FROM module_attachments WHERE lesson_id = ? ORDER BY created_at ASC`,
        lessonId,
      );

      let secureMediaUrl = lesson.storage_filename
        ? `/api/media/lessons/${lesson.id}`
        : (lesson.media_url as string) || null;

      if (!secureMediaUrl && lesson.content_type === 'video') {
        if (usesIntroVideo(String(lesson.title ?? ''), String(lesson.module_title ?? ''))) {
          const settings = await db.get<{ intro_video_url?: string | null }>(
            'SELECT intro_video_url FROM platform_settings WHERE id = 1',
          );
          if (settings?.intro_video_url) {
            secureMediaUrl = settings.intro_video_url;
          }
        }
      }

      res.json({
        lesson: {
          id: lesson.id,
          moduleId: lesson.module_id,
          moduleTitle: lesson.module_title,
          title: lesson.title,
          summary: lesson.summary,
          contentType: lesson.content_type,
          bodyText: lesson.body_text,
          mediaUrl: secureMediaUrl,
          externalUrl: lesson.external_url || null,
          mimeType: lesson.mime_type || null,
          coverImageUrl: lesson.cover_image_url || null,
          durationSeconds: lesson.duration_seconds ?? 0,
          isGift:
            giftLessonIds.has(String(lesson.id)) ||
            giftModuleIds.has(String(lesson.module_id)),
        },
        progress: {
          completed: progress?.completed === 1,
          completedAt: progress?.completed_at ?? null,
          lastPositionSeconds: progress?.last_position_seconds ?? 0,
          exerciseNotes: progress?.exercise_notes ?? '',
        },
        materials: materials.map((m) => ({
          id: m.id,
          title: m.title,
          mimeType: m.mime_type,
          fileSizeBytes: Number(m.file_size_bytes ?? 0),
          url: `/api/media/module-attachments/${m.id}`,
        })),
        attachments: attachments.map((att) => ({
          id: att.id,
          kind: att.kind,
          title: att.title,
          mimeType: att.mime_type,
          fileSizeBytes: Number(att.file_size_bytes ?? 0),
          durationSeconds: Number(att.duration_seconds ?? 0),
          createdAt: att.created_at,
          url: `/api/media/exercise-attachments/${att.id}`,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  // Update lesson progress / completion / playback position / exercise notes
  router.put('/lessons/:lessonId/progress', async (req, res, next) => {
    try {
      const parsed = progressSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Dados de progresso inválidos.' });
        return;
      }

      const db = getDb();
      const userId = req.user!.id;
      const lessonId = req.params.lessonId;

      if (!(await canMemberAccessLesson(db, userId, lessonId))) {
        res.status(403).json({ error: 'Acesso não autorizado a esta aula.' });
        return;
      }

      const existing = await db.get<{
        completed: number;
        completed_at: string | null;
        last_position_seconds: number;
        exercise_notes: string;
      }>('SELECT * FROM lesson_progress WHERE user_id = ? AND lesson_id = ?', userId, lessonId);

      const now = nowIso();
      const completed =
        parsed.data.completed !== undefined
          ? parsed.data.completed
            ? 1
            : 0
          : (existing?.completed ?? 0);
      const completedAt =
        parsed.data.completed === true
          ? (existing?.completed_at ?? now)
          : parsed.data.completed === false
            ? null
            : (existing?.completed_at ?? null);
      const lastPos = parsed.data.lastPositionSeconds ?? existing?.last_position_seconds ?? 0;
      const notes = parsed.data.exerciseNotes ?? existing?.exercise_notes ?? '';

      await db.run(
        `INSERT INTO lesson_progress (user_id, lesson_id, completed, completed_at, last_position_seconds, exercise_notes, last_accessed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, lesson_id) DO UPDATE SET
           completed = excluded.completed,
           completed_at = excluded.completed_at,
           last_position_seconds = excluded.last_position_seconds,
           exercise_notes = excluded.exercise_notes,
           last_accessed_at = excluded.last_accessed_at`,
        userId,
        lessonId,
        completed,
        completedAt,
        lastPos,
        notes,
        now,
      );

      res.json({
        progress: {
          completed: completed === 1,
          completedAt,
          lastPositionSeconds: lastPos,
          exerciseNotes: notes,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  // Fallback local upload for exercise attachments (when Cloudflare R2 is not configured)
  router.post(
    '/upload-exercise-attachment',
    uploadExerciseAttachment.single('file'),
    (req, res) => {
      if (!req.file) {
        res.status(400).json({ error: 'Selecione um arquivo ou áudio válido.' });
        return;
      }
      res.json({
        storageFilename: req.file.filename,
        mimeType: req.file.mimetype,
        fileSizeBytes: req.file.size,
        originalName: req.file.originalname,
      });
    },
  );

  // Register an uploaded file or recorded audio attachment on an exercise lesson
  router.post('/lessons/:lessonId/attachments', async (req, res, next) => {
    try {
      const schema = z.object({
        kind: z.enum(['file', 'audio']),
        title: z.string().trim().min(1, 'Informe um nome para o arquivo.').max(200),
        storageFilename: z.string().trim().min(1).max(400),
        mimeType: z.string().trim().min(1).max(160),
        fileSizeBytes: z.number().int().min(0).default(0),
        durationSeconds: z.number().int().min(0).max(36000).default(0),
      });

      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados do anexo inválidos.' });
        return;
      }

      const db = getDb();
      const userId = req.user!.id;
      const lessonId = req.params.lessonId;

      if (!(await canMemberAccessLesson(db, userId, lessonId))) {
        res.status(403).json({ error: 'Acesso não autorizado a esta atividade.' });
        return;
      }

      const id = newId();
      const now = nowIso();
      const cleanStorage = isR2StorageRef(parsed.data.storageFilename)
        ? parsed.data.storageFilename
        : path.basename(parsed.data.storageFilename);

      await db.run(
        `INSERT INTO lesson_exercise_attachments (
          id, user_id, lesson_id, kind, title, storage_filename, mime_type,
          file_size_bytes, duration_seconds, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        userId,
        lessonId,
        parsed.data.kind,
        parsed.data.title,
        cleanStorage,
        parsed.data.mimeType,
        parsed.data.fileSizeBytes,
        parsed.data.durationSeconds,
        now,
      );

      await db.run(
        `INSERT INTO lesson_progress (user_id, lesson_id, completed, last_position_seconds, last_accessed_at)
         VALUES (?, ?, 0, 0, ?)
         ON CONFLICT(user_id, lesson_id) DO UPDATE SET last_accessed_at = excluded.last_accessed_at`,
        userId,
        lessonId,
        now,
      );

      res.status(201).json({
        attachment: {
          id,
          kind: parsed.data.kind,
          title: parsed.data.title,
          mimeType: parsed.data.mimeType,
          fileSizeBytes: parsed.data.fileSizeBytes,
          durationSeconds: parsed.data.durationSeconds,
          createdAt: now,
          url: `/api/media/exercise-attachments/${id}`,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  // Delete an exercise attachment owned by the current member
  router.delete('/lessons/:lessonId/attachments/:attachmentId', async (req, res, next) => {
    try {
      const db = getDb();
      const userId = req.user!.id;
      const { lessonId, attachmentId } = req.params;

      const existing = await db.get<{ id: string; storage_filename: string }>(
        `SELECT id, storage_filename
         FROM lesson_exercise_attachments
         WHERE id = ? AND user_id = ? AND lesson_id = ?
         LIMIT 1`,
        attachmentId,
        userId,
        lessonId,
      );

      if (!existing) {
        res.status(404).json({ error: 'Anexo não encontrado.' });
        return;
      }

      await db.run(
        'DELETE FROM lesson_exercise_attachments WHERE id = ? AND user_id = ?',
        attachmentId,
        userId,
      );

      if (!isR2StorageRef(existing.storage_filename)) {
        const localPath = path.join(env.uploadsDir, 'protected', path.basename(existing.storage_filename));
        if (fs.existsSync(localPath)) {
          try {
            fs.unlinkSync(localPath);
          } catch {
            // Ignore cleanup failure
          }
        }
      }

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Member mentorships (Individual + Authorized Group)
  router.get('/mentorships', async (req, res, next) => {
    try {
      const db = getDb();
      const userId = req.user!.id;
      const settings = await db.get<{ mentorship_join_lead_minutes: number; whatsapp_number: string }>(
        'SELECT mentorship_join_lead_minutes, whatsapp_number FROM platform_settings WHERE id = 1',
      );
      const leadMin = settings?.mentorship_join_lead_minutes ?? 15;
      const mentorWaDigits = String(settings?.whatsapp_number ?? '').replace(/\D/g, '');
      const defaultWaUrl = mentorWaDigits
        ? `https://wa.me/${mentorWaDigits.startsWith('55') ? mentorWaDigits : `55${mentorWaDigits}`}`
        : null;

      const indRows = await db.all<Record<string, unknown>>(
        `SELECT id, title, notes, starts_at, ends_at, duration_minutes, timezone,
                status, meeting_channel, conference_status, meet_url, manual_meet_url
         FROM mentorships
         WHERE user_id = ?
         ORDER BY starts_at ASC`,
        userId,
      );

      const individual = indRows.map((m) => {
        const channel =
          (m.meeting_channel as string | undefined) === 'whatsapp' ? 'whatsapp' : 'meet';
        const effectiveLink =
          (m.manual_meet_url as string | null) ??
          (channel === 'whatsapp' ? defaultWaUrl : (m.meet_url as string | null));
        const win = computeJoinWindow(String(m.starts_at), String(m.ends_at), leadMin);
        const formatted = formatDateTimeBr(String(m.starts_at));
        const canShowUrl =
          m.status === 'scheduled' &&
          (win.canJoinNow || channel === 'whatsapp') &&
          Boolean(effectiveLink);
        return {
          id: m.id,
          title: m.title,
          notes: m.notes,
          startsAt: m.starts_at,
          endsAt: m.ends_at,
          durationMinutes: m.duration_minutes,
          timezone: m.timezone,
          dateBr: formatted.date,
          timeBr: formatted.time,
          status: m.status,
          meetingChannel: channel,
          conferenceStatus: m.conference_status,
          hasLink: Boolean(effectiveLink),
          canJoinNow: canShowUrl,
          meetUrl: canShowUrl ? effectiveLink : null,
          opensAtIso: win.opensAtIso,
        };
      });

      res.json({
        individual,
        group: [],
        joinLeadMinutes: leadMin,
        sessionsSummary: await getMemberSessionsSummary(db, userId),
      });
    } catch (err) {
      next(err);
    }
  });

  // Member Profile, Enrollments, Payment History & 7-day Legal Refund Status
  router.get('/profile', async (req, res, next) => {
    try {
      const db = getDb();
      const userId = req.user!.id;

      const user = (await db.get<Record<string, unknown>>(
        `SELECT id, full_name, email, phone, avatar_url, status, lgpd_consent_at, created_at
         FROM users WHERE id = ?`,
        userId,
      ))!;

      const enrollments = await getMemberActiveEnrollments(db, userId);

      const now = nowIso();
      const rawEnrollments = await db.all<{
        id: string;
        product_id: string;
        payment_id: string | null;
        product_name: string;
        product_slug: string;
        billing_cycle: string;
        price_cents: number;
        access_duration_days: number | null;
        individual_mentorships_count: number;
        source: string;
        status: 'active' | 'expired' | 'revoked';
        individual_mentorships_granted: number;
        group_mentorships_access: number;
        granted_at: string;
        expires_at: string | null;
      }>(
        `SELECT e.id, e.product_id, e.payment_id, p.name AS product_name, p.slug AS product_slug,
                p.billing_cycle, p.price_cents, p.access_duration_days, p.individual_mentorships_count,
                e.source, e.status, e.individual_mentorships_granted, e.group_mentorships_access,
                e.granted_at, e.expires_at
         FROM enrollments e
         JOIN products p ON p.id = e.product_id
         WHERE e.user_id = ?
         ORDER BY e.granted_at DESC`,
        userId,
      );

      const allEnrollments = rawEnrollments.map((en) => {
        const isExpired = Boolean(en.expires_at && en.expires_at <= now);
        const effectiveStatus = en.status === 'active' && isExpired ? 'expired' : en.status;
        return {
          ...en,
          status: effectiveStatus,
          is_expired: isExpired,
        };
      });

      const rawPayments = await db.all<{
        id: string;
        product_id: string;
        amount_cents: number;
        base_amount_cents: number | null;
        installments: number;
        card_fee_cents: number;
        card_fee_rate_percent: number;
        original_amount_cents: number | null;
        discount_cents: number;
        coupon_code: string | null;
        currency: string;
        gateway: string;
        payment_method: string;
        provider_payment_id: string | null;
        card_brand: string | null;
        card_last4: string | null;
        notes: string | null;
        status: string;
        paid_at: string | null;
        created_at: string;
        product_name: string;
        billing_cycle: string;
      }>(
        `SELECT pay.id, pay.product_id, pay.amount_cents, pay.base_amount_cents,
                pay.installments, pay.card_fee_cents, pay.card_fee_rate_percent,
                pay.original_amount_cents,
                pay.discount_cents, pay.coupon_code, pay.currency, pay.gateway, pay.payment_method,
                pay.provider_payment_id, pay.card_brand, pay.card_last4, pay.notes,
                pay.status, pay.paid_at, pay.created_at, pr.name AS product_name, pr.billing_cycle
         FROM payments pay
         JOIN products pr ON pr.id = pay.product_id
         WHERE pay.user_id = ?
         ORDER BY pay.created_at DESC`,
        userId,
      );

      const refundRequests = await db.all<{
        id: string;
        payment_id: string;
        reason: string;
        status: 'pending' | 'approved' | 'rejected';
        admin_notes: string;
        purchase_date_at: string;
        eligible_until: string;
        requested_at: string;
        reviewed_at: string | null;
      }>(
        `SELECT id, payment_id, reason, status, admin_notes, purchase_date_at, eligible_until, requested_at, reviewed_at
         FROM refund_requests
         WHERE user_id = ?
         ORDER BY requested_at DESC`,
        userId,
      );
      const refundByPaymentId = new Map(refundRequests.map((r) => [r.payment_id, r]));

      const payments = rawPayments.map((pay) => {
        const purchaseDateAt = pay.paid_at || pay.created_at;
        const win = computeRefundWindow(purchaseDateAt);
        const refundRequest = refundByPaymentId.get(pay.id) ?? null;
        return {
          ...pay,
          refundWindow: win,
          refundRequest,
        };
      });

      const completedSessionsRow = await db.get<{ cnt: number }>(
        "SELECT COUNT(*) AS cnt FROM mentorships WHERE user_id = ? AND status = 'completed'",
        userId,
      );

      const scheduledSessionsRow = await db.get<{ cnt: number }>(
        "SELECT COUNT(*) AS cnt FROM mentorships WHERE user_id = ? AND status = 'scheduled'",
        userId,
      );

      const certificates = await db.all(
        `SELECT id, certificate_code, participant_name, program_name,
                workload_hours, completion_date, sessions_completed, issued_at
         FROM certificates
         WHERE user_id = ?
         ORDER BY issued_at DESC`,
        userId,
      );

      const settings = await db.get<{ refund_policy: string }>(
        'SELECT refund_policy FROM platform_settings WHERE id = 1',
      );

      const accessibleModules = await getAccessibleModulesData(db, userId);
      const gifts: Array<{
        kind: 'module' | 'lesson';
        id: string;
        moduleId: string;
        lessonId: string | null;
        title: string;
        moduleTitle: string;
        description: string;
        contentType?: string;
        coverImageUrl: string | null;
        totalLessons?: number;
        linkUrl: string;
      }> = [];

      for (const mod of accessibleModules) {
        if (mod.isGift) {
          gifts.push({
            kind: 'module',
            id: mod.id,
            moduleId: mod.id,
            lessonId: mod.lessons[0]?.id ?? null,
            title: mod.title,
            moduleTitle: mod.title,
            description: mod.description,
            coverImageUrl: mod.coverImageUrl,
            totalLessons: mod.totalLessons,
            linkUrl: `/app/conteudos?modulo=${mod.id}`,
          });
        } else {
          for (const l of mod.lessons) {
            if (!l.isGift) continue;
            gifts.push({
              kind: 'lesson',
              id: l.id,
              moduleId: mod.id,
              lessonId: l.id,
              title: l.title,
              moduleTitle: mod.title,
              description: l.summary,
              contentType: l.contentType,
              coverImageUrl: mod.coverImageUrl,
              linkUrl: `/app/conteudos/aula/${l.id}`,
            });
          }
        }
      }

      res.json({
        user: {
          id: user.id,
          fullName: user.full_name,
          email: user.email,
          phone: user.phone ?? '',
          avatarUrl: user.avatar_url,
          status: user.status,
          lgpdConsentAt: user.lgpd_consent_at,
          createdAt: user.created_at,
        },
        activeEnrollmentsCount: enrollments.length,
        enrollments: allEnrollments,
        gifts,
        payments,
        refundRequests,
        refundPolicy: settings?.refund_policy ?? '',
        sessionsProgress: (() => {
          const completed = Number(completedSessionsRow?.cnt ?? 0);
          const scheduled = Number(scheduledSessionsRow?.cnt ?? 0);
          const granted = rawEnrollments
            .filter((en) => en.status !== 'revoked')
            .reduce((sum, en) => sum + Number(en.individual_mentorships_granted ?? 0), 0);
          return {
            granted,
            completed,
            scheduled,
            remaining: Math.max(0, granted - completed),
            requiredForCertificate: 6,
            eligible: completed >= 6,
          };
        })(),
        certificates,
        testimonialPrompt: await getMemberTestimonialPrompt(
          db,
          userId,
          Number(completedSessionsRow?.cnt ?? 0),
          certificates.length,
        ),
      });
    } catch (err) {
      next(err);
    }
  });

  // Member 7-day legal refund request (CDC Art. 49)
  router.post('/refund-requests', async (req, res, next) => {
    try {
      const parsed = refundRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }

      const db = getDb();
      const userId = req.user!.id;

      const payment = await db.get<{
        id: string;
        user_id: string;
        product_id: string;
        product_name: string;
        amount_cents: number;
        status: string;
        paid_at: string | null;
        created_at: string;
      }>(
        `SELECT pay.id, pay.user_id, pay.product_id, pay.amount_cents, pay.status, pay.paid_at, pay.created_at,
                pr.name AS product_name
         FROM payments pay
         JOIN products pr ON pr.id = pay.product_id
         WHERE pay.id = ? AND pay.user_id = ?
         LIMIT 1`,
        parsed.data.paymentId,
        userId,
      );

      if (!payment) {
        res.status(404).json({ error: 'Compra não encontrada na sua conta.' });
        return;
      }

      if (payment.status === 'refunded') {
        res.status(400).json({ error: 'Esta compra já foi reembolsada.' });
        return;
      }

      if (payment.status !== 'approved') {
        res.status(400).json({
          error: 'Somente compras com pagamento aprovado podem receber solicitação de reembolso.',
        });
        return;
      }

      const existing = await db.get<{ id: string; status: string }>(
        'SELECT id, status FROM refund_requests WHERE payment_id = ? LIMIT 1',
        payment.id,
      );
      if (existing) {
        res.status(409).json({
          error: 'Já existe uma solicitação de reembolso registrada para esta compra.',
          status: existing.status,
        });
        return;
      }

      const purchaseDateAt = payment.paid_at || payment.created_at;
      const win = computeRefundWindow(purchaseDateAt);
      if (!win.within7Days) {
        res.status(400).json({
          error:
            'Prazo legal de reembolso expirado: passaram-se mais de 7 dias corridos desde a data da compra (Art. 49 do Código de Defesa do Consumidor). Após 7 dias, não há mais direito ao reembolso automático.',
          expired: true,
          purchaseDateAt: win.purchaseDateAt,
          eligibleUntil: win.eligibleUntil,
          daysSincePurchase: win.daysSincePurchase,
        });
        return;
      }

      const id = newId();
      const now = nowIso();
      await db.run(
        `INSERT INTO refund_requests (
          id, payment_id, user_id, product_id, reason, status, admin_notes,
          purchase_date_at, eligible_until, requested_at
        ) VALUES (?, ?, ?, ?, ?, 'pending', '', ?, ?, ?)`,
        id,
        payment.id,
        userId,
        payment.product_id,
        parsed.data.reason,
        win.purchaseDateAt,
        win.eligibleUntil,
        now,
      );

      await recordAuditLog(db, {
        actorId: userId,
        actorRole: 'member',
        action: 'refund.requested',
        entityType: 'refund_request',
        entityId: id,
        summary: `${req.user!.fullName} solicitou reembolso de "${payment.product_name}" (R$ ${(payment.amount_cents / 100).toFixed(2).replace('.', ',')}).`,
        metadata: {
          paymentId: payment.id,
          productId: payment.product_id,
          daysSincePurchase: win.daysSincePurchase,
        },
        ipAddress: req.ip,
      });

      void notifyAdminsPush(db, {
        title: 'Nova solicitação de reembolso',
        body: `${req.user!.fullName} solicitou reembolso de "${payment.product_name}".`,
        url: '/studio-elo-7k9m/reembolsos',
      }).catch(() => {});

      const created = await db.get('SELECT * FROM refund_requests WHERE id = ?', id);
      res.status(201).json({ refundRequest: created });
    } catch (err) {
      next(err);
    }
  });

  const memberTestimonialSchema = z.object({
    authorName: z
      .string()
      .trim()
      .min(2, 'Informe seu nome (mínimo 2 caracteres).')
      .max(120)
      .optional(),
    rating: z.number().int().min(1).max(5).default(5),
    authorRole: z.string().max(100).optional().default(''),
    quote: z
      .string()
      .trim()
      .min(10, 'Compartilhe pelo menos 10 caracteres sobre sua experiência.')
      .max(800, 'Limite de 800 caracteres.'),
    photos: z
      .array(
        z
          .string()
          .trim()
          .refine(
            (v) => v.startsWith('/uploads/public/') || /^https?:\/\//i.test(v),
            'URL de foto inválida.',
          ),
      )
      .max(2, 'Você pode anexar no máximo 2 fotos.')
      .optional()
      .default([]),
  });

  // Member feedback / testimonial submission (available directly from member profile; pending admin approval)
  router.post('/testimonial', async (req, res, next) => {
    try {
      const parsed = memberTestimonialSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }

      const db = getDb();
      const userId = req.user!.id;
      const promptInfo = await getMemberTestimonialPrompt(db, userId);

      if (promptInfo.submitted) {
        res.status(409).json({
          error: 'Você já enviou sua avaliação da Mentoria ELO. Obrigada por compartilhar!',
        });
        return;
      }

      const id = newId();
      const now = nowIso();
      const d = parsed.data;
      const authorName = d.authorName?.trim() || req.user!.fullName;
      const photosJson = JSON.stringify(d.photos);

      await db.run(
        `INSERT INTO testimonials (
          id, user_id, author_name, author_role, quote, rating, photos_json, status, featured, sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 0, 0, ?, ?)`,
        id,
        userId,
        authorName,
        d.authorRole.trim() || 'Aluna Mentoria ELO',
        d.quote.trim(),
        d.rating,
        photosJson,
        now,
        now,
      );

      await recordAuditLog(db, {
        actorId: userId,
        actorRole: 'member',
        action: 'testimonial.submitted',
        entityType: 'testimonial',
        entityId: id,
        summary: `${authorName} enviou feedback (${d.rating}★) para aprovação.`,
        metadata: { rating: d.rating, photosCount: d.photos.length },
        ipAddress: req.ip,
      });

      void notifyAdminsPush(db, {
        title: 'Novo depoimento para aprovar',
        body: `${authorName} enviou uma avaliação (${d.rating}★) na Mentoria ELO.`,
        url: '/studio-elo-7k9m/configuracoes?tab=sobre',
      }).catch(() => {});

      const created = await db.get<Record<string, unknown>>(
        'SELECT id, author_name, rating, author_role, quote, photos_json, status, featured, created_at FROM testimonials WHERE id = ?',
        id,
      );
      res.status(201).json({
        testimonial: created
          ? {
              ...created,
              featured: created.featured === 1,
              photos: parseTestimonialPhotos(created.photos_json),
            }
          : null,
      });
    } catch (err) {
      next(err);
    }
  });

  router.put('/profile', async (req, res, next) => {
    try {
      const parsed = profileUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }

      const db = getDb();
      await db.run(
        'UPDATE users SET full_name = ?, phone = ?, updated_at = ? WHERE id = ?',
        parsed.data.fullName.trim(),
        parsed.data.phone.trim(),
        nowIso(),
        req.user!.id,
      );

      res.json({
        ok: true,
        fullName: parsed.data.fullName.trim(),
        phone: parsed.data.phone.trim(),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/uploads/presign', async (req, res, next) => {
    try {
      const schema = z.object({
        scope: z.enum(['avatar', 'exercise-attachment', 'testimonial-photo']).default('avatar'),
        filename: z.string().min(1).max(240),
        contentType: z.string().min(1).max(160),
        fileSize: z.number().int().positive().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Parâmetros de upload inválidos.' });
        return;
      }
      const result = await createPresignedUpload({
        scope: parsed.data.scope,
        filename: parsed.data.filename,
        contentType: parsed.data.contentType,
        fileSize: parsed.data.fileSize,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/testimonial-photo', uploadPublicImage.single('file'), (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'Selecione uma imagem PNG, JPG, WEBP ou SVG.' });
      return;
    }
    res.json({ url: `/uploads/public/${req.file.filename}` });
  });

  router.post('/profile/avatar', uploadPublicImage.single('avatar'), async (req, res, next) => {
    try {
      const directUrl =
        typeof (req.body as { avatarUrl?: unknown })?.avatarUrl === 'string'
          ? (req.body as { avatarUrl: string }).avatarUrl.trim()
          : '';
      let avatarUrl = '';
      if (req.file) {
        avatarUrl = `/uploads/public/${req.file.filename}`;
      } else if (/^(https:\/\/|\/uploads\/)/i.test(directUrl)) {
        avatarUrl = directUrl;
      } else {
        res.status(400).json({ error: 'Envie uma imagem válida.' });
        return;
      }

      const db = getDb();
      await db.run(
        'UPDATE users SET avatar_url = ?, updated_at = ? WHERE id = ?',
        avatarUrl,
        nowIso(),
        req.user!.id,
      );

      res.json({ ok: true, avatarUrl });
    } catch (err) {
      next(err);
    }
  });

  router.post('/profile/change-password', async (req, res, next) => {
    try {
      const parsed = changePasswordSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }

      const db = getDb();
      const row = await db.get<{ password_hash: string }>(
        'SELECT password_hash FROM users WHERE id = ?',
        req.user!.id,
      );
      if (!row) {
        res.status(404).json({ error: 'Conta não encontrada.' });
        return;
      }

      const valid = await verifyPassword(parsed.data.currentPassword, row.password_hash);
      if (!valid) {
        res.status(400).json({ error: 'Senha atual incorreta.' });
        return;
      }

      const nextHash = await hashPassword(parsed.data.newPassword);
      await db.run(
        'UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?',
        nextHash,
        nowIso(),
        req.user!.id,
      );

      res.json({ ok: true, message: 'Senha alterada com sucesso.' });
    } catch (err) {
      next(err);
    }
  });

  // Notifications
  router.get('/notifications', async (req, res, next) => {
    try {
      const db = getDb();
      const notifications = await db.all(
        `SELECT id, type, title, body, link_url, read_at, created_at
         FROM notifications
         WHERE user_id = ?
         ORDER BY created_at DESC
         LIMIT 50`,
        req.user!.id,
      );

      res.json({ notifications });
    } catch (err) {
      next(err);
    }
  });

  router.post('/notifications/:id/read', async (req, res, next) => {
    try {
      const db = getDb();
      await db.run(
        'UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ? AND read_at IS NULL',
        nowIso(),
        req.params.id,
        req.user!.id,
      );
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/notifications/read-all', async (req, res, next) => {
    try {
      const db = getDb();
      await db.run(
        'UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL',
        nowIso(),
        req.user!.id,
      );
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // PWA Web Push Subscription
  router.post('/push/subscribe', async (req, res, next) => {
    try {
      const parsed = pushSubscribeSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Inscrição push inválida.' });
        return;
      }

      const db = getDb();
      const now = nowIso();
      await db.run(
        `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, user_agent, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(endpoint) DO UPDATE SET
           user_id = excluded.user_id,
           p256dh = excluded.p256dh,
           auth = excluded.auth`,
        newId(),
        req.user!.id,
        parsed.data.endpoint,
        parsed.data.keys.p256dh,
        parsed.data.keys.auth,
        (req.headers['user-agent'] ?? '').slice(0, 200),
        now,
      );

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/push/unsubscribe', async (req, res, next) => {
    try {
      const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint : '';
      if (endpoint) {
        const db = getDb();
        await db.run(
          'DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?',
          endpoint,
          req.user!.id,
        );
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Member Positioning Diagnostic (Onboarding before 1st 1:1 session)
  router.get('/diagnostic', async (req, res, next) => {
    try {
      const db = getDb();
      const row = await db.get<Record<string, unknown>>(
        'SELECT * FROM member_diagnostics WHERE user_id = ?',
        req.user!.id,
      );
      res.json({ diagnostic: row ?? null });
    } catch (err) {
      next(err);
    }
  });

  router.put('/diagnostic', async (req, res, next) => {
    try {
      const schema = z.object({
        profession: z.string().trim().min(2, 'Informe sua profissão ou área de atuação.').max(160),
        experienceYears: z.string().trim().max(80).optional().default(''),
        currentStage: z.string().trim().min(2, 'Informe seu momento profissional atual.').max(180),
        mainChallenge: z.string().trim().min(5, 'Descreva seu principal desafio atual.').max(2000),
        currentServices: z.string().trim().max(2000).optional().default(''),
        goals36Months: z.string().trim().min(5, 'Informe suas metas para os próximos meses.').max(2000),
        mediaPresence: z.string().trim().max(1000).optional().default(''),
        firstSessionExpectation: z.string().trim().max(2000).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }

      const db = getDb();
      const now = nowIso();
      const existing = await db.get<{ id: string }>(
        'SELECT id FROM member_diagnostics WHERE user_id = ?',
        req.user!.id,
      );

      if (existing) {
        await db.run(
          `UPDATE member_diagnostics
           SET profession = ?, experience_years = ?, current_stage = ?,
               main_challenge = ?, current_services = ?, goals_3_6_months = ?,
               media_presence = ?, first_session_expectation = ?, updated_at = ?
           WHERE user_id = ?`,
          parsed.data.profession,
          parsed.data.experienceYears,
          parsed.data.currentStage,
          parsed.data.mainChallenge,
          parsed.data.currentServices,
          parsed.data.goals36Months,
          parsed.data.mediaPresence,
          parsed.data.firstSessionExpectation,
          now,
          req.user!.id,
        );
      } else {
        await db.run(
          `INSERT INTO member_diagnostics (
            id, user_id, profession, experience_years, current_stage,
            main_challenge, current_services, goals_3_6_months,
            media_presence, first_session_expectation, submitted_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          newId(),
          req.user!.id,
          parsed.data.profession,
          parsed.data.experienceYears,
          parsed.data.currentStage,
          parsed.data.mainChallenge,
          parsed.data.currentServices,
          parsed.data.goals36Months,
          parsed.data.mediaPresence,
          parsed.data.firstSessionExpectation,
          now,
          now,
        );

        await notifyAdminsPush(db, {
          title: 'Novo diagnóstico de aluna preenchido',
          body: `${req.user!.fullName} enviou o formulário de posicionamento antes da mentoria 1:1.`,
          url: `/studio-elo-7k9m/clientes/${req.user!.id}`,
        });
      }

      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'member',
        action: existing ? 'diagnostic.updated' : 'diagnostic.submitted',
        entityType: 'member_diagnostic',
        entityId: req.user!.id,
        summary: `${req.user!.fullName} preencheu o diagnóstico de posicionamento (${parsed.data.profession}).`,
        ipAddress: req.ip,
      });

      const diagnostic = await db.get<Record<string, unknown>>(
        'SELECT * FROM member_diagnostics WHERE user_id = ?',
        req.user!.id,
      );
      res.json({ diagnostic });
    } catch (err) {
      next(err);
    }
  });

  // Action Plan 50/50 & Case Studies
  router.get('/action-plan', async (req, res, next) => {
    try {
      const db = getDb();
      const rows = await db.all<Record<string, unknown>>(
        `SELECT a.*, m.title AS mentorship_title, m.starts_at AS mentorship_starts_at
         FROM action_plan_items a
         LEFT JOIN mentorships m ON m.id = a.mentorship_id
         WHERE a.user_id = ?
         ORDER BY CASE WHEN a.status = 'completed' THEN 1 ELSE 0 END ASC,
                  COALESCE(a.due_date, '9999-12-31') ASC,
                  a.created_at DESC`,
        req.user!.id,
      );

      const items = rows.map((r) => ({
        ...r,
        submission_attachment_url: r.submission_attachment_storage
          ? `/api/media/action-plan/${String(r.id)}`
          : null,
      }));

      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/action-plan/:itemId', async (req, res, next) => {
    try {
      const schema = z.object({
        status: z.enum(['pending', 'in_progress', 'submitted', 'completed']).optional(),
        submissionText: z.string().max(10000).optional(),
        submissionAttachmentStorage: z.string().max(500).nullable().optional(),
        submissionAttachmentName: z.string().max(240).nullable().optional(),
        submissionAttachmentMime: z.string().max(160).nullable().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }

      const db = getDb();
      const item = await db.get<Record<string, unknown>>(
        'SELECT * FROM action_plan_items WHERE id = ? AND user_id = ?',
        req.params.itemId,
        req.user!.id,
      );
      if (!item) {
        res.status(404).json({ error: 'Compromisso não encontrado.' });
        return;
      }

      const now = nowIso();
      const nextText =
        parsed.data.submissionText !== undefined
          ? parsed.data.submissionText
          : String(item.submission_text ?? '');
      const nextStatus =
        parsed.data.status ??
        (item.item_type === 'case_study' && nextText.trim() && item.status !== 'completed'
          ? 'submitted'
          : String(item.status));

      const nextStorage =
        parsed.data.submissionAttachmentStorage !== undefined
          ? parsed.data.submissionAttachmentStorage
            ? isR2StorageRef(parsed.data.submissionAttachmentStorage)
              ? parsed.data.submissionAttachmentStorage
              : path.basename(parsed.data.submissionAttachmentStorage)
            : null
          : (item.submission_attachment_storage as string | null);
      const nextAttachName =
        parsed.data.submissionAttachmentName !== undefined
          ? parsed.data.submissionAttachmentName
          : (item.submission_attachment_name as string | null);
      const nextAttachMime =
        parsed.data.submissionAttachmentMime !== undefined
          ? parsed.data.submissionAttachmentMime
          : (item.submission_attachment_mime as string | null);

      const completedAt =
        nextStatus === 'completed'
          ? (item.completed_at as string | null) ?? now
          : null;

      await db.run(
        `UPDATE action_plan_items
         SET status = ?, submission_text = ?,
             submission_attachment_storage = ?, submission_attachment_name = ?, submission_attachment_mime = ?,
             completed_at = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
        nextStatus,
        nextText,
        nextStorage,
        nextAttachName,
        nextAttachMime,
        completedAt,
        now,
        req.params.itemId,
        req.user!.id,
      );

      if (nextStatus === 'submitted' || (nextStatus === 'completed' && item.status !== 'completed')) {
        await notifyAdminsPush(db, {
          title:
            item.item_type === 'case_study'
              ? 'Estudo de caso enviado'
              : 'Compromisso 50/50 concluído',
          body: `${req.user!.fullName} atualizou "${String(item.title)}".`,
          url: `/studio-elo-7k9m/clientes/${req.user!.id}`,
        });
      }

      const updated = await db.get<Record<string, unknown>>(
        'SELECT * FROM action_plan_items WHERE id = ?',
        req.params.itemId,
      );
      res.json({
        item: updated
          ? {
              ...updated,
              submission_attachment_url: updated.submission_attachment_storage
                ? `/api/media/action-plan/${String(updated.id)}`
                : null,
            }
          : null,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
