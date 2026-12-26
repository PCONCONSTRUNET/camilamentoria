import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { withTransaction, type DbClient } from '../../db/connection.js';
import { hashPassword, newId } from '../../utils/crypto.js';
import { addDaysIso, nowIso } from '../../utils/timezone.js';
import { revokeUserSessions } from '../../middleware/auth.js';
import { recordAuditLog } from '../../services/audit.js';
import { sendEmail } from '../../services/email/mailer.js';
import { createNotification } from '../../services/notifications/NotificationService.js';
import { expireStalePendingPayments } from '../../services/payments/PaymentService.js';
import { isR2StorageRef } from '../../services/storage/R2StorageService.js';

const createClientSchema = z.object({
  fullName: z.string().min(2, 'Nome completo obrigatório.'),
  email: z.string().email('E-mail inválido.'),
  phone: z.string().optional().default(''),
  password: z.string().min(8, 'Senha inicial deve ter ao menos 8 caracteres.'),
  status: z.enum(['active', 'pending', 'suspended']).default('active'),
  adminNotes: z.string().optional().default(''),
  initialProductId: z.string().optional(),
  initialProductIds: z.array(z.string().min(1)).optional(),
  accessDurationDays: z.number().int().positive().nullable().optional(),
  individualMentorshipsGranted: z.number().int().min(0).optional(),
  sendWelcomeEmail: z.boolean().optional().default(true),
});

const resetClientPasswordSchema = z.object({
  password: z.string().min(8, 'A nova senha deve ter ao menos 8 caracteres.'),
  activateIfPending: z.boolean().optional().default(true),
  sendEmailNotification: z.boolean().optional().default(true),
});

const updateClientSchema = z.object({
  fullName: z.string().min(2).optional(),
  email: z.string().email().optional(),
  phone: z.string().optional(),
  status: z.enum(['active', 'pending', 'suspended', 'canceled']).optional(),
  adminNotes: z.string().optional(),
});

const manualEnrollmentSchema = z.object({
  productId: z.string().min(1),
  accessDurationDays: z.number().int().positive().nullable().optional(),
  individualMentorshipsGranted: z.number().int().min(0).optional(),
  groupMentorshipsAccess: z.boolean().optional(),
});

const overrideSchema = z.object({
  moduleId: z.string().optional(),
  lessonId: z.string().optional(),
  accessMode: z.enum(['grant', 'restrict']),
  isGift: z.boolean().optional().default(false),
  notifyClient: z.boolean().optional().default(true),
  reason: z.string().optional().default(''),
});

const createClientGiftSchema = z.object({
  kind: z.enum(['lesson', 'module']),
  reason: z.string().max(300).optional().default(''),
  notifyClient: z.boolean().optional().default(true),
  targetModuleId: z.string().nullable().optional(),
  module: z
    .object({
      title: z.string().min(2, 'Informe o título do módulo.'),
      description: z.string().optional().default(''),
      categoryId: z.string().nullable().optional(),
      coverImageUrl: z.string().nullable().optional(),
    })
    .optional(),
  lesson: z
    .object({
      title: z.string().min(2, 'Informe o título do conteúdo.'),
      summary: z.string().optional().default(''),
      contentType: z.enum(['video', 'text', 'pdf', 'audio', 'material', 'link', 'exercise']),
      bodyText: z.string().optional().default(''),
      mediaUrl: z.string().optional().default(''),
      storageFilename: z.string().nullable().optional(),
      mimeType: z.string().nullable().optional(),
      fileSizeBytes: z.number().int().nullable().optional(),
      externalUrl: z.string().optional().default(''),
      durationSeconds: z.number().int().min(0).default(0),
    })
    .optional(),
});

export function createAdminClientsRouter(getDb: () => DbClient): Router {
  const router = Router();

  router.get('/clients', async (req, res, next) => {
    try {
      const db = getDb();
      await expireStalePendingPayments(db);
      const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
      const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';

      let sql = `
        SELECT u.id, u.full_name, u.email, u.phone, u.cpf, u.avatar_url, u.status, u.last_login_at, u.created_at,
               (SELECT COUNT(*) FROM enrollments e WHERE e.user_id = u.id AND e.status = 'active') AS active_products_count,
               (SELECT COUNT(*) FROM mentorships m WHERE m.user_id = u.id AND m.status = 'scheduled') AS upcoming_mentorships_count,
               (SELECT COUNT(*) FROM payments pay WHERE pay.user_id = u.id AND pay.status = 'pending') AS pending_payments_count,
               (SELECT COUNT(*) FROM payments pay WHERE pay.user_id = u.id AND pay.status = 'approved') AS approved_payments_count,
               (SELECT pay.id FROM payments pay WHERE pay.user_id = u.id ORDER BY pay.created_at DESC LIMIT 1) AS latest_payment_id,
               (SELECT pay.status FROM payments pay WHERE pay.user_id = u.id ORDER BY pay.created_at DESC LIMIT 1) AS latest_payment_status,
               (SELECT pay.payment_method FROM payments pay WHERE pay.user_id = u.id ORDER BY pay.created_at DESC LIMIT 1) AS latest_payment_method,
               (SELECT pay.gateway FROM payments pay WHERE pay.user_id = u.id ORDER BY pay.created_at DESC LIMIT 1) AS latest_payment_gateway,
               (SELECT pay.amount_cents FROM payments pay WHERE pay.user_id = u.id ORDER BY pay.created_at DESC LIMIT 1) AS latest_payment_amount_cents,
               (SELECT pay.created_at FROM payments pay WHERE pay.user_id = u.id ORDER BY pay.created_at DESC LIMIT 1) AS latest_payment_created_at,
               (SELECT pr.name FROM payments pay JOIN products pr ON pr.id = pay.product_id WHERE pay.user_id = u.id ORDER BY pay.created_at DESC LIMIT 1) AS latest_payment_product_name
        FROM users u
        WHERE u.role = 'member'
      `;
      const params: string[] = [];

      if (status && ['active', 'pending', 'suspended', 'canceled'].includes(status)) {
        sql += ' AND u.status = ?';
        params.push(status);
      }

      if (search) {
        const like = `%${search}%`;
        const digits = search.replace(/\D/g, '');
        if (digits.length >= 2) {
          const dLike = `%${digits}%`;
          sql += ` AND (
            LOWER(u.full_name) LIKE ? OR LOWER(u.email) LIKE ? OR LOWER(COALESCE(u.phone, '')) LIKE ? OR LOWER(COALESCE(u.cpf, '')) LIKE ?
            OR REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(u.phone, ''), '(', ''), ')', ''), '-', ''), ' ', '') LIKE ?
            OR REPLACE(REPLACE(REPLACE(COALESCE(u.cpf, ''), '.', ''), '-', ''), ' ', '') LIKE ?
          )`;
          params.push(like, like, like, like, dLike, dLike);
        } else {
          sql +=
            " AND (LOWER(u.full_name) LIKE ? OR LOWER(u.email) LIKE ? OR LOWER(COALESCE(u.phone, '')) LIKE ? OR LOWER(COALESCE(u.cpf, '')) LIKE ?)";
          params.push(like, like, like, like);
        }
      }

      sql += ' ORDER BY u.created_at DESC';
      const [clients, summaryRows] = await Promise.all([
        db.all(sql, ...params),
        db.all<{ status: string; count: number }>(
          "SELECT status, COUNT(*) AS count FROM users WHERE role = 'member' GROUP BY status",
        ),
      ]);

      const summary = {
        total: 0,
        active: 0,
        pending: 0,
        suspended: 0,
        canceled: 0,
      };
      for (const row of summaryRows) {
        const count = Number(row.count ?? 0);
        summary.total += count;
        if (row.status === 'active') summary.active = count;
        else if (row.status === 'pending') summary.pending = count;
        else if (row.status === 'suspended') summary.suspended = count;
        else if (row.status === 'canceled') summary.canceled = count;
      }

      res.json({ clients, summary });
    } catch (err) {
      next(err);
    }
  });

  router.post('/clients', async (req, res, next) => {
    try {
      const parsed = createClientSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }

      const db = getDb();
      const email = parsed.data.email.trim().toLowerCase();
      const existing = await db.get('SELECT id FROM users WHERE email = ?', email);
      if (existing) {
        res.status(409).json({ error: 'Já existe um usuário cadastrado com este e-mail.' });
        return;
      }

      const id = newId();
      const now = nowIso();
      const passwordHash = await hashPassword(parsed.data.password);
      const cleanName = parsed.data.fullName.trim();
      const cleanPhone = parsed.data.phone.trim();

      const productIds = Array.from(
        new Set([
          ...(parsed.data.initialProductIds ?? []),
          ...(parsed.data.initialProductId ? [parsed.data.initialProductId] : []),
        ].filter(Boolean)),
      );

      const grantedProducts: Array<{ id: string; name: string }> = [];

      await withTransaction(db, async (tx) => {
        await tx.run(
          `INSERT INTO users (
            id, role, full_name, email, phone, password_hash, status, admin_notes, lgpd_consent_at, created_at, updated_at
          ) VALUES (?, 'member', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          id,
          cleanName,
          email,
          cleanPhone,
          passwordHash,
          parsed.data.status,
          parsed.data.adminNotes,
          now,
          now,
          now,
        );

        for (let idx = 0; idx < productIds.length; idx += 1) {
          const productId = productIds[idx];
          const product = await tx.get<{
            id: string;
            name: string;
            individual_mentorships_count: number;
            group_mentorships_access: number;
            access_duration_days: number | null;
          }>('SELECT * FROM products WHERE id = ?', productId);

          if (!product) continue;

          const durationDays =
            idx === 0 && parsed.data.accessDurationDays !== undefined
              ? parsed.data.accessDurationDays
              : product.access_duration_days;
          const expiresAt = durationDays ? addDaysIso(now, durationDays) : null;
          const mentorshipsGranted =
            idx === 0 && parsed.data.individualMentorshipsGranted !== undefined
              ? parsed.data.individualMentorshipsGranted
              : product.individual_mentorships_count;

          await tx.run(
            `INSERT INTO enrollments (
              id, user_id, product_id, source, status,
              individual_mentorships_granted, group_mentorships_access,
              granted_at, expires_at, created_at, updated_at
            ) VALUES (?, ?, ?, 'manual', 'active', ?, ?, ?, ?, ?, ?)`,
            newId(),
            id,
            product.id,
            mentorshipsGranted,
            product.group_mentorships_access,
            now,
            expiresAt,
            now,
            now,
          );

          grantedProducts.push({ id: product.id, name: product.name });

          await createNotification(tx, {
            userId: id,
            type: 'access_granted',
            title: `Acesso liberado: ${product.name}`,
            body: 'Sua conta e seus conteúdos já estão disponíveis na área de membros.',
            linkUrl: '/app/conteudos',
          });
        }
      });

      const loginUrl = `${env.appUrl.replace(/\/+$/, '')}/membros/login`;

      if (parsed.data.sendWelcomeEmail && parsed.data.status === 'active') {
        await sendEmail({
          to: email,
          subject: 'Seu acesso à Área de Membros — Mentoria ELO',
          text: [
            `Olá ${cleanName}!`,
            '',
            'Seu acesso à Área de Membros da Mentoria ELO foi criado.',
            grantedProducts.length > 0
              ? `Programa(s) liberado(s): ${grantedProducts.map((p) => p.name).join(', ')}`
              : '',
            '',
            `Link de acesso: ${loginUrl}`,
            `E-mail: ${email}`,
            `Senha inicial: ${parsed.data.password}`,
            '',
            'Recomendamos alterar sua senha após entrar, na aba Perfil.',
          ]
            .filter(Boolean)
            .join('\n'),
        }).catch(() => {});
      }

      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'client.created',
        entityType: 'user',
        entityId: id,
        summary: `Cliente cadastrada manualmente: ${cleanName} (${email})`,
        metadata: { grantedProducts: grantedProducts.map((p) => p.name) },
        ipAddress: req.ip,
      });

      res.status(201).json({
        id,
        client: {
          id,
          fullName: cleanName,
          email,
          phone: cleanPhone,
          status: parsed.data.status,
        },
        grantedProducts,
        loginUrl,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/clients/:id', async (req, res, next) => {
    try {
      const db = getDb();
      await expireStalePendingPayments(db);
      const client = await db.get(
        `SELECT id, role, full_name, email, phone, cpf, avatar_url, status, admin_notes,
                lgpd_consent_at, last_login_at, created_at, updated_at
         FROM users WHERE id = ? AND role = 'member' LIMIT 1`,
        req.params.id,
      );

      if (!client) {
        res.status(404).json({ error: 'Cliente não encontrada.' });
        return;
      }

      const enrollments = await db.all(
        `SELECT e.*, p.name AS product_name
         FROM enrollments e
         JOIN products p ON p.id = e.product_id
         WHERE e.user_id = ?
         ORDER BY e.granted_at DESC`,
        req.params.id,
      );

      const payments = await db.all(
        `SELECT pay.*, pr.name AS product_name
         FROM payments pay
         JOIN products pr ON pr.id = pay.product_id
         WHERE pay.user_id = ?
         ORDER BY pay.created_at DESC`,
        req.params.id,
      );

      const mentorships = await db.all(
        `SELECT * FROM mentorships
         WHERE user_id = ?
         ORDER BY starts_at DESC`,
        req.params.id,
      );

      const rawOverrides = await db.all<Record<string, unknown>>(
        `SELECT o.*,
                m.title AS module_title,
                m.status AS module_status,
                l.title AS lesson_title,
                l.content_type AS lesson_content_type,
                l.status AS lesson_status,
                lm.title AS lesson_module_title
         FROM user_content_overrides o
         LEFT JOIN modules m ON m.id = o.module_id
         LEFT JOIN lessons l ON l.id = o.lesson_id
         LEFT JOIN modules lm ON lm.id = l.module_id
         WHERE o.user_id = ?
         ORDER BY o.created_at DESC`,
        req.params.id,
      );
      const overrides = rawOverrides.map((ov) => ({
        ...ov,
        is_gift: ov.is_gift === 1,
      }));

      const exerciseProgress = await db.all<{
        lesson_id: string;
        lesson_title: string;
        module_title: string;
        content_type: string;
        completed: number;
        completed_at: string | null;
        exercise_notes: string;
        last_accessed_at: string;
      }>(
        `SELECT lp.lesson_id, l.title AS lesson_title, m.title AS module_title, l.content_type,
                lp.completed, lp.completed_at, lp.exercise_notes, lp.last_accessed_at
         FROM lesson_progress lp
         JOIN lessons l ON l.id = lp.lesson_id
         JOIN modules m ON m.id = l.module_id
         WHERE lp.user_id = ?
           AND (l.content_type = 'exercise' OR COALESCE(lp.exercise_notes, '') != '')
         ORDER BY lp.last_accessed_at DESC`,
        req.params.id,
      );

      const exerciseAttachments = await db.all<{
        id: string;
        lesson_id: string;
        lesson_title: string;
        module_title: string;
        kind: 'file' | 'audio';
        title: string;
        mime_type: string;
        file_size_bytes: number;
        duration_seconds: number;
        created_at: string;
      }>(
        `SELECT a.id, a.lesson_id, l.title AS lesson_title, m.title AS module_title,
                a.kind, a.title, a.mime_type, a.file_size_bytes, a.duration_seconds, a.created_at
         FROM lesson_exercise_attachments a
         JOIN lessons l ON l.id = a.lesson_id
         JOIN modules m ON m.id = l.module_id
         WHERE a.user_id = ?
         ORDER BY a.created_at DESC`,
        req.params.id,
      );

      const responseMap = new Map<
        string,
        {
          lessonId: string;
          lessonTitle: string;
          moduleTitle: string;
          completed: boolean;
          completedAt: string | null;
          exerciseNotes: string;
          lastAccessedAt: string;
          attachments: Array<{
            id: string;
            kind: 'file' | 'audio';
            title: string;
            mimeType: string;
            fileSizeBytes: number;
            durationSeconds: number;
            createdAt: string;
            url: string;
          }>;
        }
      >();

      for (const row of exerciseProgress) {
        responseMap.set(row.lesson_id, {
          lessonId: row.lesson_id,
          lessonTitle: row.lesson_title,
          moduleTitle: row.module_title,
          completed: row.completed === 1,
          completedAt: row.completed_at,
          exerciseNotes: row.exercise_notes ?? '',
          lastAccessedAt: row.last_accessed_at,
          attachments: [],
        });
      }

      for (const att of exerciseAttachments) {
        let entry = responseMap.get(att.lesson_id);
        if (!entry) {
          entry = {
            lessonId: att.lesson_id,
            lessonTitle: att.lesson_title,
            moduleTitle: att.module_title,
            completed: false,
            completedAt: null,
            exerciseNotes: '',
            lastAccessedAt: att.created_at,
            attachments: [],
          };
          responseMap.set(att.lesson_id, entry);
        }
        entry.attachments.push({
          id: att.id,
          kind: att.kind,
          title: att.title,
          mimeType: att.mime_type,
          fileSizeBytes: Number(att.file_size_bytes ?? 0),
          durationSeconds: Number(att.duration_seconds ?? 0),
          createdAt: att.created_at,
          url: `/api/media/exercise-attachments/${att.id}`,
        });
      }

      const [diagnostic, actionPlanRows] = await Promise.all([
        db.get<Record<string, unknown>>(
          'SELECT * FROM member_diagnostics WHERE user_id = ?',
          req.params.id,
        ),
        db.all<Record<string, unknown>>(
          `SELECT a.*, m.title AS mentorship_title, m.starts_at AS mentorship_starts_at
           FROM action_plan_items a
           LEFT JOIN mentorships m ON m.id = a.mentorship_id
           WHERE a.user_id = ?
           ORDER BY CASE WHEN a.status = 'completed' THEN 1 ELSE 0 END ASC,
                    COALESCE(a.due_date, '9999-12-31') ASC,
                    a.created_at DESC`,
          req.params.id,
        ),
      ]);

      const actionPlan = actionPlanRows.map((item) => ({
        ...item,
        submission_attachment_url: item.submission_attachment_storage
          ? `/api/media/action-plan/${String(item.id)}`
          : null,
      }));

      res.json({
        client,
        enrollments,
        payments,
        mentorships,
        overrides,
        exerciseResponses: Array.from(responseMap.values()),
        diagnostic: diagnostic ?? null,
        actionPlan,
      });
    } catch (err) {
      next(err);
    }
  });

  router.put('/clients/:id', async (req, res, next) => {
    try {
      const parsed = updateClientSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }

      const db = getDb();
      const existing = await db.get<Record<string, unknown>>(
        "SELECT * FROM users WHERE id = ? AND role = 'member'",
        req.params.id,
      );

      if (!existing) {
        res.status(404).json({ error: 'Cliente não encontrada.' });
        return;
      }

      const nextEmail = parsed.data.email
        ? parsed.data.email.trim().toLowerCase()
        : String(existing.email);
      if (nextEmail !== existing.email) {
        const conflict = await db.get(
          'SELECT id FROM users WHERE email = ? AND id != ?',
          nextEmail,
          req.params.id,
        );
        if (conflict) {
          res.status(409).json({ error: 'Outro usuário já utiliza este e-mail.' });
          return;
        }
      }

      const nextStatus = parsed.data.status ?? String(existing.status);
      const now = nowIso();

      await db.run(
        `UPDATE users
         SET full_name = ?, email = ?, phone = ?, status = ?, admin_notes = ?, updated_at = ?
         WHERE id = ?`,
        parsed.data.fullName?.trim() ?? String(existing.full_name),
        nextEmail,
        parsed.data.phone?.trim() ?? String(existing.phone ?? ''),
        nextStatus,
        parsed.data.adminNotes ?? String(existing.admin_notes ?? ''),
        now,
        req.params.id,
      );

      if (nextStatus === 'suspended' || nextStatus === 'canceled') {
        await revokeUserSessions(db, req.params.id);
      }

      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'client.updated',
        entityType: 'user',
        entityId: req.params.id,
        summary: `Perfil de cliente atualizado (${nextStatus})`,
        ipAddress: req.ip,
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.put('/clients/:id/password', async (req, res, next) => {
    try {
      const parsed = resetClientPasswordSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Senha inválida.' });
        return;
      }

      const db = getDb();
      const existing = await db.get<{
        id: string;
        full_name: string;
        email: string;
        status: string;
      }>("SELECT id, full_name, email, status FROM users WHERE id = ? AND role = 'member'", req.params.id);

      if (!existing) {
        res.status(404).json({ error: 'Cliente não encontrada.' });
        return;
      }

      const now = nowIso();
      const nextHash = await hashPassword(parsed.data.password);
      const nextStatus =
        parsed.data.activateIfPending && existing.status === 'pending' ? 'active' : existing.status;

      await db.run(
        'UPDATE users SET password_hash = ?, status = ?, updated_at = ? WHERE id = ?',
        nextHash,
        nextStatus,
        now,
        existing.id,
      );
      await revokeUserSessions(db, existing.id);

      const loginUrl = `${env.appUrl.replace(/\/+$/, '')}/membros/login`;

      if (parsed.data.sendEmailNotification && nextStatus === 'active') {
        await sendEmail({
          to: existing.email,
          subject: 'Nova senha de acesso — Mentoria ELO',
          text: [
            `Olá ${existing.full_name}!`,
            '',
            'Uma nova senha provisória foi definida para a sua Área de Membros da Mentoria ELO.',
            '',
            `Link de acesso: ${loginUrl}`,
            `E-mail: ${existing.email}`,
            `Nova senha: ${parsed.data.password}`,
          ].join('\n'),
        }).catch(() => {});
      }

      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'client.password_reset',
        entityType: 'user',
        entityId: existing.id,
        summary: `Senha manual definida para ${existing.full_name} (${existing.email})`,
        ipAddress: req.ip,
      });

      res.json({ ok: true, status: nextStatus, loginUrl });
    } catch (err) {
      next(err);
    }
  });

  router.post('/clients/:id/enrollments', async (req, res, next) => {
    try {
      const parsed = manualEnrollmentSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Dados de liberação inválidos.' });
        return;
      }

      const db = getDb();
      const client = await db.get<{ id: string; full_name: string }>(
        "SELECT id, full_name FROM users WHERE id = ? AND role = 'member'",
        req.params.id,
      );
      if (!client) {
        res.status(404).json({ error: 'Cliente não encontrada.' });
        return;
      }

      const product = await db.get<{
        id: string;
        name: string;
        individual_mentorships_count: number;
        group_mentorships_access: number;
        access_duration_days: number | null;
      }>('SELECT * FROM products WHERE id = ?', parsed.data.productId);
      if (!product) {
        res.status(404).json({ error: 'Produto não encontrado.' });
        return;
      }

      const now = nowIso();
      const durationDays =
        parsed.data.accessDurationDays !== undefined
          ? parsed.data.accessDurationDays
          : product.access_duration_days;
      const expiresAt = durationDays ? addDaysIso(now, durationDays) : null;
      const enrollmentId = newId();

      await db.run(
        `INSERT INTO enrollments (
          id, user_id, product_id, source, status,
          individual_mentorships_granted, group_mentorships_access,
          granted_at, expires_at, created_at, updated_at
        ) VALUES (?, ?, ?, 'manual', 'active', ?, ?, ?, ?, ?, ?)`,
        enrollmentId,
        client.id,
        product.id,
        parsed.data.individualMentorshipsGranted ?? product.individual_mentorships_count,
        parsed.data.groupMentorshipsAccess !== undefined
          ? parsed.data.groupMentorshipsAccess
            ? 1
            : 0
          : product.group_mentorships_access,
        now,
        expiresAt,
        now,
        now,
      );

      await db.run(
        "UPDATE users SET status = 'active', updated_at = ? WHERE id = ? AND status = 'pending'",
        now,
        client.id,
      );

      await createNotification(db, {
        userId: client.id,
        type: 'access_granted',
        title: `Acesso liberado: ${product.name}`,
        body: 'Camila liberou seu acesso ao programa na área de membros.',
        linkUrl: '/app/conteudos',
      });

      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'enrollment.manual_grant',
        entityType: 'enrollment',
        entityId: enrollmentId,
        summary: `Acesso manual liberado para ${client.full_name}: ${product.name}`,
        ipAddress: req.ip,
      });

      res.status(201).json({ id: enrollmentId });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/clients/:id', async (req, res, next) => {
    try {
      const db = getDb();
      const target = await db.get<{ id: string; full_name: string; email: string }>(
        "SELECT id, full_name, email FROM users WHERE id = ? AND role = 'member' LIMIT 1",
        req.params.id,
      );

      if (!target) {
        res.status(404).json({ error: 'Cliente não encontrada.' });
        return;
      }

      const localFiles = await db.all<{ storage_filename: string }>(
        'SELECT storage_filename FROM lesson_exercise_attachments WHERE user_id = ?',
        target.id,
      );

      await db.transaction(async (tx) => {
        await tx.run("DELETE FROM users WHERE id = ? AND role = 'member'", target.id);
        await recordAuditLog(tx, {
          actorId: req.user!.id,
          actorRole: 'admin',
          action: 'client.deleted',
          entityType: 'user',
          entityId: target.id,
          summary: `Cliente excluída definitivamente: ${target.full_name} (${target.email})`,
          ipAddress: req.ip,
        });
      });

      for (const f of localFiles) {
        if (!isR2StorageRef(f.storage_filename)) {
          const p = path.join(env.uploadsDir, 'protected', path.basename(f.storage_filename));
          if (fs.existsSync(p)) {
            try {
              fs.unlinkSync(p);
            } catch {
              // Ignore local cleanup failure
            }
          }
        }
      }

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/clients/:id/enrollments/:enrollmentId', async (req, res, next) => {
    try {
      const db = getDb();
      await db.run(
        "UPDATE enrollments SET status = 'revoked', updated_at = ? WHERE id = ? AND user_id = ?",
        nowIso(),
        req.params.enrollmentId,
        req.params.id,
      );

      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'enrollment.revoked',
        entityType: 'enrollment',
        entityId: req.params.enrollmentId,
        summary: `Matrícula ${req.params.enrollmentId} revogada`,
        ipAddress: req.ip,
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/clients/:id/overrides', async (req, res, next) => {
    try {
      const parsed = overrideSchema.safeParse(req.body);
      if (!parsed.success || (!parsed.data.moduleId && !parsed.data.lessonId)) {
        res.status(400).json({ error: 'Selecione um módulo ou aula e o modo de acesso.' });
        return;
      }

      const db = getDb();
      const client = await db.get<{ id: string; full_name: string }>(
        "SELECT id, full_name FROM users WHERE id = ? AND role = 'member' LIMIT 1",
        req.params.id,
      );
      if (!client) {
        res.status(404).json({ error: 'Cliente não encontrada.' });
        return;
      }

      const isLessonTarget = Boolean(parsed.data.lessonId);
      const targetModuleId = isLessonTarget ? null : (parsed.data.moduleId ?? null);
      const targetLessonId = isLessonTarget ? (parsed.data.lessonId ?? null) : null;
      let targetLabel = '';

      if (targetLessonId) {
        const lesson = await db.get<{ id: string; title: string }>(
          'SELECT id, title FROM lessons WHERE id = ?',
          targetLessonId,
        );
        if (!lesson) {
          res.status(404).json({ error: 'Aula/conteúdo não encontrado.' });
          return;
        }
        targetLabel = lesson.title;
      } else if (targetModuleId) {
        const mod = await db.get<{ id: string; title: string }>(
          'SELECT id, title FROM modules WHERE id = ?',
          targetModuleId,
        );
        if (!mod) {
          res.status(404).json({ error: 'Módulo não encontrado.' });
          return;
        }
        targetLabel = mod.title;
      }

      const isGift = parsed.data.accessMode === 'grant' && parsed.data.isGift ? 1 : 0;
      const id = newId();
      const now = nowIso();

      await withTransaction(db, async (tx) => {
        if (targetLessonId) {
          await tx.run(
            'DELETE FROM user_content_overrides WHERE user_id = ? AND lesson_id = ?',
            client.id,
            targetLessonId,
          );
        } else if (targetModuleId) {
          await tx.run(
            'DELETE FROM user_content_overrides WHERE user_id = ? AND module_id = ? AND lesson_id IS NULL',
            client.id,
            targetModuleId,
          );
        }

        await tx.run(
          `INSERT INTO user_content_overrides (id, user_id, module_id, lesson_id, access_mode, is_gift, reason, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          id,
          client.id,
          targetModuleId,
          targetLessonId,
          parsed.data.accessMode,
          isGift,
          parsed.data.reason.trim(),
          now,
        );

        await recordAuditLog(tx, {
          actorId: req.user!.id,
          actorRole: 'admin',
          action: isGift ? 'content_override.gift' : `content_override.${parsed.data.accessMode}`,
          entityType: 'user',
          entityId: client.id,
          summary: isGift
            ? `Brinde liberado para ${client.full_name}: ${targetLabel}`
            : `Regra individual (${parsed.data.accessMode}) aplicada a ${client.full_name}: ${targetLabel}`,
          ipAddress: req.ip,
        });
      });

      if (isGift === 1 && parsed.data.notifyClient) {
        await createNotification(db, {
          userId: client.id,
          type: 'gift_granted',
          title: 'Você recebeu um conteúdo de brinde!',
          body: parsed.data.reason.trim()
            ? `"${targetLabel}" foi liberado para você: ${parsed.data.reason.trim()}`
            : `"${targetLabel}" já está disponível como brinde na sua área de membros.`,
          linkUrl: targetLessonId ? `/app/conteudos/aula/${targetLessonId}` : '/app/conteudos',
          metadata: { moduleId: targetModuleId, lessonId: targetLessonId },
        });
      }

      res.status(201).json({ id });
    } catch (err) {
      next(err);
    }
  });

  router.post('/clients/:id/gifts', async (req, res, next) => {
    try {
      const parsed = createClientGiftSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados do brinde inválidos.' });
        return;
      }

      const d = parsed.data;
      if (d.kind === 'module' && !d.module) {
        res.status(400).json({ error: 'Informe os dados do novo módulo de brinde.' });
        return;
      }
      if (d.kind === 'lesson' && !d.lesson) {
        res.status(400).json({ error: 'Informe os dados do novo vídeo ou conteúdo de brinde.' });
        return;
      }

      const db = getDb();
      const client = await db.get<{ id: string; full_name: string }>(
        "SELECT id, full_name FROM users WHERE id = ? AND role = 'member' LIMIT 1",
        req.params.id,
      );
      if (!client) {
        res.status(404).json({ error: 'Cliente não encontrada.' });
        return;
      }

      if (d.kind === 'lesson' && d.targetModuleId) {
        const targetMod = await db.get<{ id: string }>(
          'SELECT id FROM modules WHERE id = ?',
          d.targetModuleId,
        );
        if (!targetMod) {
          res.status(404).json({ error: 'Módulo de destino não encontrado.' });
          return;
        }
      }

      const now = nowIso();
      let createdModuleId: string | null = null;
      let createdLessonId: string | null = null;
      let overrideId = newId();
      let giftTitle = '';

      await withTransaction(db, async (tx) => {
        if (d.kind === 'module' && d.module) {
          const modId = newId();
          createdModuleId = modId;
          giftTitle = d.module.title.trim();

          const maxRow = await tx.get<{ m: number }>('SELECT COALESCE(MAX(sort_order), 0) AS m FROM modules');
          const maxOrder = Number(maxRow?.m ?? 0);

          await tx.run(
            `INSERT INTO modules (id, category_id, title, description, cover_image_url, status, exclusive_user_id, sort_order, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 'published', ?, ?, ?, ?)`,
            modId,
            d.module.categoryId || null,
            giftTitle,
            d.module.description ?? '',
            d.module.coverImageUrl || null,
            client.id,
            maxOrder + 1,
            now,
            now,
          );

          await tx.run(
            `INSERT INTO user_content_overrides (id, user_id, module_id, lesson_id, access_mode, is_gift, reason, created_at)
             VALUES (?, ?, ?, NULL, 'grant', 1, ?, ?)`,
            overrideId,
            client.id,
            modId,
            d.reason.trim(),
            now,
          );

          if (d.lesson) {
            const lessonId = newId();
            createdLessonId = lessonId;
            await tx.run(
              `INSERT INTO lessons (
                id, module_id, title, summary, content_type, body_text, media_url,
                storage_filename, mime_type, file_size_bytes, external_url, cover_image_url,
                duration_seconds, status, exclusive_user_id, sort_order, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 'published', ?, 1, ?, ?)`,
              lessonId,
              modId,
              d.lesson.title.trim(),
              d.lesson.summary,
              d.lesson.contentType,
              d.lesson.bodyText,
              d.lesson.mediaUrl,
              d.lesson.storageFilename ?? null,
              d.lesson.mimeType ?? null,
              d.lesson.fileSizeBytes ?? null,
              d.lesson.externalUrl,
              d.lesson.durationSeconds,
              client.id,
              now,
              now,
            );
          }
        } else if (d.kind === 'lesson' && d.lesson) {
          let moduleId = d.targetModuleId || null;
          if (!moduleId) {
            const existingGiftMod = await tx.get<{ id: string }>(
              'SELECT id FROM modules WHERE exclusive_user_id = ? ORDER BY created_at ASC LIMIT 1',
              client.id,
            );
            if (existingGiftMod) {
              moduleId = existingGiftMod.id;
            } else {
              moduleId = newId();
              createdModuleId = moduleId;
              const maxModRow = await tx.get<{ m: number }>(
                'SELECT COALESCE(MAX(sort_order), 0) AS m FROM modules',
              );
              await tx.run(
                `INSERT INTO modules (id, category_id, title, description, cover_image_url, status, exclusive_user_id, sort_order, created_at, updated_at)
                 VALUES (?, NULL, ?, ?, NULL, 'published', ?, ?, ?, ?)`,
                moduleId,
                'Brindes Exclusivos',
                'Conteúdos especiais liberados exclusivamente para você.',
                client.id,
                Number(maxModRow?.m ?? 0) + 1,
                now,
                now,
              );
            }
          }

          const lessonId = newId();
          createdLessonId = lessonId;
          giftTitle = d.lesson.title.trim();

          const maxLessonRow = await tx.get<{ m: number }>(
            'SELECT COALESCE(MAX(sort_order), 0) AS m FROM lessons WHERE module_id = ?',
            moduleId,
          );

          await tx.run(
            `INSERT INTO lessons (
              id, module_id, title, summary, content_type, body_text, media_url,
              storage_filename, mime_type, file_size_bytes, external_url, cover_image_url,
              duration_seconds, status, exclusive_user_id, sort_order, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 'published', ?, ?, ?, ?)`,
            lessonId,
            moduleId,
            giftTitle,
            d.lesson.summary,
            d.lesson.contentType,
            d.lesson.bodyText,
            d.lesson.mediaUrl,
            d.lesson.storageFilename ?? null,
            d.lesson.mimeType ?? null,
            d.lesson.fileSizeBytes ?? null,
            d.lesson.externalUrl,
            d.lesson.durationSeconds,
            client.id,
            Number(maxLessonRow?.m ?? 0) + 1,
            now,
            now,
          );

          await tx.run(
            `INSERT INTO user_content_overrides (id, user_id, module_id, lesson_id, access_mode, is_gift, reason, created_at)
             VALUES (?, ?, NULL, ?, 'grant', 1, ?, ?)`,
            overrideId,
            client.id,
            lessonId,
            d.reason.trim(),
            now,
          );
        }

        await recordAuditLog(tx, {
          actorId: req.user!.id,
          actorRole: 'admin',
          action: 'gift.created',
          entityType: 'user',
          entityId: client.id,
          summary: `Brinde exclusivo criado para ${client.full_name}: ${giftTitle}`,
          ipAddress: req.ip,
        });
      });

      if (d.notifyClient) {
        await createNotification(db, {
          userId: client.id,
          type: 'gift_granted',
          title: 'Você ganhou um conteúdo exclusivo de brinde!',
          body: d.reason.trim()
            ? `"${giftTitle}" já está disponível para você: ${d.reason.trim()}`
            : `"${giftTitle}" foi adicionado como brinde na sua área de membros.`,
          linkUrl: createdLessonId
            ? `/app/conteudos/aula/${createdLessonId}`
            : createdModuleId
              ? `/app/conteudos?modulo=${createdModuleId}`
              : '/app/conteudos',
          metadata: { moduleId: createdModuleId, lessonId: createdLessonId },
        });
      }

      res.status(201).json({
        overrideId,
        moduleId: createdModuleId,
        lessonId: createdLessonId,
      });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/clients/:id/overrides/:overrideId', async (req, res, next) => {
    try {
      const db = getDb();
      await db.run(
        'DELETE FROM user_content_overrides WHERE id = ? AND user_id = ?',
        req.params.overrideId,
        req.params.id,
      );
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // --- SUBSCRIPTIONS / ASSINATURAS ---
  router.get('/subscriptions', async (req, res, next) => {
    try {
      const db = getDb();
      const status = typeof req.query.status === 'string' ? req.query.status : '';
      const cycle = typeof req.query.cycle === 'string' ? req.query.cycle : '';
      const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

      let sql = `
        SELECT e.*,
               u.full_name AS client_name, u.email AS client_email, u.phone AS client_phone, u.cpf AS client_cpf, u.status AS client_status,
               p.name AS product_name, p.billing_cycle, p.price_cents, p.access_duration_days,
               p.individual_mentorships_count AS product_sessions_count,
               (SELECT COUNT(*) FROM mentorships m WHERE m.user_id = u.id AND m.status = 'completed') AS completed_sessions,
               (SELECT COUNT(*) FROM mentorships m WHERE m.user_id = u.id AND m.status = 'scheduled') AS scheduled_sessions
        FROM enrollments e
        JOIN users u ON u.id = e.user_id
        JOIN products p ON p.id = e.product_id
        WHERE u.role = 'member'
      `;
      const params: string[] = [];

      if (status && ['active', 'expired', 'revoked'].includes(status)) {
        sql += ' AND e.status = ?';
        params.push(status);
      }
      if (cycle) {
        sql += ' AND p.billing_cycle = ?';
        params.push(cycle);
      }
      if (search) {
        const like = `%${search}%`;
        const digits = search.replace(/\D/g, '');
        if (digits.length >= 2) {
          const dLike = `%${digits}%`;
          sql += ` AND (
            LOWER(u.full_name) LIKE ? OR LOWER(u.email) LIKE ? OR LOWER(p.name) LIKE ?
            OR LOWER(COALESCE(u.phone, '')) LIKE ? OR LOWER(COALESCE(u.cpf, '')) LIKE ?
            OR REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(u.phone, ''), '(', ''), ')', ''), '-', ''), ' ', '') LIKE ?
            OR REPLACE(REPLACE(REPLACE(COALESCE(u.cpf, ''), '.', ''), '-', ''), ' ', '') LIKE ?
          )`;
          params.push(like, like, like, like, like, dLike, dLike);
        } else {
          sql +=
            " AND (LOWER(u.full_name) LIKE ? OR LOWER(u.email) LIKE ? OR LOWER(p.name) LIKE ? OR LOWER(COALESCE(u.phone, '')) LIKE ? OR LOWER(COALESCE(u.cpf, '')) LIKE ?)";
          params.push(like, like, like, like, like);
        }
      }
      sql += " ORDER BY CASE WHEN e.status = 'active' THEN 0 ELSE 1 END, e.created_at DESC";

      const rows = await db.all<Record<string, unknown>>(sql, ...params);
      const subscriptions = rows.map((r) => {
        const granted = Number(r.individual_mentorships_granted ?? 0);
        const completed = Number(r.completed_sessions ?? 0);
        return {
          ...r,
          granted_sessions: granted,
          completed_sessions: completed,
          scheduled_sessions: Number(r.scheduled_sessions ?? 0),
          remaining_sessions: Math.max(0, granted - completed),
          certificate_eligible: completed >= 6,
        };
      });

      res.json({ subscriptions });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/subscriptions/:id', async (req, res, next) => {
    try {
      const db = getDb();
      const existing = await db.get<{ client_name: string; product_name: string }>(
        `SELECT u.full_name AS client_name, p.name AS product_name
         FROM enrollments e
         JOIN users u ON u.id = e.user_id
         JOIN products p ON p.id = e.product_id
         WHERE e.id = ? LIMIT 1`,
        req.params.id,
      );
      if (!existing) {
        res.status(404).json({ error: 'Assinatura não encontrada.' });
        return;
      }
      await db.transaction(async (tx) => {
        await tx.run('DELETE FROM enrollments WHERE id = ?', req.params.id);
        await recordAuditLog(tx, {
          actorId: req.user!.id,
          actorRole: 'admin',
          action: 'subscription.deleted',
          entityType: 'enrollment',
          entityId: req.params.id,
          summary: `Assinatura excluída: ${existing.client_name} — ${existing.product_name}.`,
          ipAddress: req.ip,
        });
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/subscriptions/:id', async (req, res, next) => {
    try {
      const schema = z.object({
        status: z.enum(['active', 'expired', 'revoked']).optional(),
        individualMentorshipsGranted: z.number().int().min(0).max(500).optional(),
        extendDays: z.number().int().min(1).max(730).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }

      const db = getDb();
      const existing = await db.get<Record<string, unknown>>(
        'SELECT * FROM enrollments WHERE id = ?',
        req.params.id,
      );

      if (!existing) {
        res.status(404).json({ error: 'Assinatura não encontrada.' });
        return;
      }

      const now = nowIso();
      const nextStatus = parsed.data.status ?? String(existing.status);
      const nextGranted =
        parsed.data.individualMentorshipsGranted ?? Number(existing.individual_mentorships_granted);

      let nextExpires = existing.expires_at ? String(existing.expires_at) : null;
      if (parsed.data.extendDays) {
        const base =
          nextExpires && new Date(nextExpires).getTime() > Date.now() ? nextExpires : now;
        nextExpires = addDaysIso(base, parsed.data.extendDays);
      }

      await db.run(
        `UPDATE enrollments
         SET status = ?, individual_mentorships_granted = ?, expires_at = ?, updated_at = ?
         WHERE id = ?`,
        nextStatus,
        nextGranted,
        nextExpires,
        now,
        req.params.id,
      );

      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'subscription.updated',
        entityType: 'enrollment',
        entityId: req.params.id,
        summary: `Assinatura atualizada (${nextStatus}, ${nextGranted} sessões).`,
        ipAddress: req.ip,
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Action Plan 50/50 & Case Studies per client
  router.get('/clients/:id/action-plan', async (req, res, next) => {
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
        req.params.id,
      );
      res.json({
        items: rows.map((r) => ({
          ...r,
          submission_attachment_url: r.submission_attachment_storage
            ? `/api/media/action-plan/${String(r.id)}`
            : null,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/clients/:id/action-plan', async (req, res, next) => {
    try {
      const schema = z.object({
        ownerSide: z.enum(['member', 'mentor']).default('member'),
        itemType: z.enum(['task', 'case_study']).default('task'),
        title: z.string().trim().min(2, 'Informe o título do compromisso.').max(200),
        description: z.string().trim().max(4000).optional().default(''),
        dueDate: z.string().trim().max(32).nullable().optional(),
        mentorshipId: z.string().trim().nullable().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }

      const db = getDb();
      const client = await db.get<{ id: string; full_name: string }>(
        "SELECT id, full_name FROM users WHERE id = ? AND role = 'member'",
        req.params.id,
      );
      if (!client) {
        res.status(404).json({ error: 'Aluna não encontrada.' });
        return;
      }

      const id = newId();
      const now = nowIso();
      await db.run(
        `INSERT INTO action_plan_items (
          id, user_id, mentorship_id, owner_side, item_type, title, description, due_date,
          status, submission_text, mentor_feedback, created_by_role, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', '', '', 'admin', ?, ?)`,
        id,
        client.id,
        parsed.data.mentorshipId || null,
        parsed.data.ownerSide,
        parsed.data.itemType,
        parsed.data.title,
        parsed.data.description,
        parsed.data.dueDate || null,
        now,
        now,
      );

      await createNotification(db, {
        userId: client.id,
        type: 'action_plan_assigned',
        title:
          parsed.data.itemType === 'case_study'
            ? 'Novo estudo de caso no seu Plano 50/50'
            : 'Novo compromisso no seu Plano 50/50',
        body: parsed.data.title,
        linkUrl: '/app/plano-de-acao',
        metadata: { actionPlanItemId: id, ownerSide: parsed.data.ownerSide },
      });

      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'action_plan.created',
        entityType: 'action_plan_item',
        entityId: id,
        summary: `Item "${parsed.data.title}" (${parsed.data.ownerSide}) criado para ${client.full_name}.`,
        ipAddress: req.ip,
      });

      const created = await db.get<Record<string, unknown>>(
        'SELECT * FROM action_plan_items WHERE id = ?',
        id,
      );
      res.status(201).json({ item: created });
    } catch (err) {
      next(err);
    }
  });

  router.put('/clients/:id/action-plan/:itemId', async (req, res, next) => {
    try {
      const schema = z.object({
        ownerSide: z.enum(['member', 'mentor']).optional(),
        itemType: z.enum(['task', 'case_study']).optional(),
        title: z.string().trim().min(2).max(200).optional(),
        description: z.string().trim().max(4000).optional(),
        dueDate: z.string().trim().max(32).nullable().optional(),
        status: z.enum(['pending', 'in_progress', 'submitted', 'completed']).optional(),
        mentorFeedback: z.string().max(4000).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }

      const db = getDb();
      const existing = await db.get<Record<string, unknown>>(
        'SELECT * FROM action_plan_items WHERE id = ? AND user_id = ?',
        req.params.itemId,
        req.params.id,
      );
      if (!existing) {
        res.status(404).json({ error: 'Item do plano não encontrado.' });
        return;
      }

      const now = nowIso();
      const nextStatus = parsed.data.status ?? String(existing.status);
      const nextFeedback =
        parsed.data.mentorFeedback !== undefined
          ? parsed.data.mentorFeedback
          : String(existing.mentor_feedback ?? '');
      const completedAt =
        nextStatus === 'completed'
          ? (existing.completed_at as string | null) ?? now
          : null;

      await db.run(
        `UPDATE action_plan_items
         SET owner_side = ?, item_type = ?, title = ?, description = ?, due_date = ?,
             status = ?, mentor_feedback = ?, completed_at = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
        parsed.data.ownerSide ?? String(existing.owner_side),
        parsed.data.itemType ?? String(existing.item_type),
        parsed.data.title ?? String(existing.title),
        parsed.data.description ?? String(existing.description ?? ''),
        parsed.data.dueDate !== undefined ? parsed.data.dueDate || null : existing.due_date,
        nextStatus,
        nextFeedback,
        completedAt,
        now,
        req.params.itemId,
        req.params.id,
      );

      if (
        parsed.data.mentorFeedback !== undefined &&
        parsed.data.mentorFeedback.trim() !== String(existing.mentor_feedback ?? '').trim()
      ) {
        await createNotification(db, {
          userId: req.params.id,
          type: 'action_plan_feedback',
          title: 'Devolutiva da Camila no seu Plano 50/50',
          body: `Camila comentou em "${parsed.data.title ?? String(existing.title)}".`,
          linkUrl: '/app/plano-de-acao',
          metadata: { actionPlanItemId: req.params.itemId },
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

  router.delete('/clients/:id/action-plan/:itemId', async (req, res, next) => {
    try {
      const db = getDb();
      const deleted = await db.run(
        'DELETE FROM action_plan_items WHERE id = ? AND user_id = ?',
        req.params.itemId,
        req.params.id,
      );
      if (deleted.changes === 0) {
        res.status(404).json({ error: 'Item do plano não encontrado.' });
        return;
      }
      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'action_plan.deleted',
        entityType: 'action_plan_item',
        entityId: req.params.itemId,
        summary: 'Item do Plano 50/50 removido.',
        ipAddress: req.ip,
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
