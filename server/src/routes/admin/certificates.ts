import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { DbClient } from '../../db/connection.js';
import { newId } from '../../utils/crypto.js';
import { nowIso } from '../../utils/timezone.js';
import { uploadPublicCertificate } from '../../utils/uploads.js';
import { createNotification } from '../../services/notifications/NotificationService.js';
import { recordAuditLog } from '../../services/audit.js';

const issueCertificateSchema = z.object({
  userId: z.string().min(1, 'Selecione o(a) participante.'),
  participantName: z.string().min(2, 'Informe o nome completo para constar no certificado.').max(140),
  programName: z.string().min(2).max(140).optional().default('Mentoria ELO'),
  workloadHours: z.number().int().min(1, 'Informe a carga horária (horas).').max(2000),
  completionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data de conclusão inválida (YYYY-MM-DD).'),
  notes: z.string().max(500).optional().default(''),
});

const mentorCertificateSchema = z.object({
  title: z.string().min(2, 'Informe o título da certificação.').max(160),
  institution: z.string().max(140).optional().default(''),
  issuedYear: z.string().max(20).optional().default(''),
  description: z.string().max(500).optional().default(''),
  fileUrl: z.string().min(1, 'Envie a imagem ou PDF do certificado.'),
  mimeType: z.string().max(100).optional().default('image/jpeg'),
  featured: z.boolean().optional().default(true),
  sortOrder: z.number().int().min(0).max(9999).optional().default(0),
});

async function generateCertificateCode(db: DbClient): Promise<string> {
  for (let i = 0; i < 8; i += 1) {
    const code = `ELO-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const exists = await db.get(
      'SELECT id FROM certificates WHERE certificate_code = ? LIMIT 1',
      code,
    );
    if (!exists) return code;
  }
  return `ELO-${Date.now().toString(36).toUpperCase()}`;
}

export function createAdminCertificatesRouter(getDb: () => DbClient): Router {
  const router = Router();

  router.get('/certificates', async (_req, res, next) => {
    try {
      const db = getDb();

      const certificates = await db.all(
        `SELECT c.*, u.full_name AS client_name, u.email AS client_email, u.phone AS client_phone, u.cpf AS client_cpf
         FROM certificates c
         JOIN users u ON u.id = c.user_id
         ORDER BY c.issued_at DESC`,
      );

      const clientProgress = await db.all<Record<string, unknown>>(
        `SELECT u.id, u.full_name, u.email, u.phone, u.cpf, u.status,
                (SELECT COUNT(*) FROM mentorships m WHERE m.user_id = u.id AND m.status = 'completed') AS completed_sessions,
                (SELECT COUNT(*) FROM mentorships m WHERE m.user_id = u.id AND m.status = 'scheduled') AS scheduled_sessions,
                (SELECT COUNT(*) FROM certificates cert WHERE cert.user_id = u.id) AS certificates_count,
                (
                  SELECT p.name FROM enrollments e JOIN products p ON p.id = e.product_id
                  WHERE e.user_id = u.id
                  ORDER BY CASE WHEN e.status = 'active' THEN 0 ELSE 1 END, e.created_at DESC
                  LIMIT 1
                ) AS plan_name,
                (
                  SELECT p.billing_cycle FROM enrollments e JOIN products p ON p.id = e.product_id
                  WHERE e.user_id = u.id
                  ORDER BY CASE WHEN e.status = 'active' THEN 0 ELSE 1 END, e.created_at DESC
                  LIMIT 1
                ) AS billing_cycle,
                (
                  SELECT COUNT(*) FROM enrollments e
                  WHERE e.user_id = u.id AND e.status = 'active'
                    AND (e.expires_at IS NULL OR e.expires_at > ?)
                ) AS active_plans
         FROM users u
         WHERE u.role = 'member'
         ORDER BY completed_sessions DESC, u.full_name ASC`,
        nowIso(),
      );

      res.json({
        requiredSessions: 6,
        certificates,
        clients: clientProgress.map((c) => ({
          ...c,
          hasActivePlan: Number(c.active_plans ?? 0) > 0,
          eligibleForCertificate: Number(c.completed_sessions ?? 0) >= 6,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/certificates', async (req, res, next) => {
    try {
      const parsed = issueCertificateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }

      const db = getDb();
      const d = parsed.data;
      const member = await db.get<{ id: string; full_name: string; email: string }>(
        "SELECT id, full_name, email FROM users WHERE id = ? AND role = 'member' LIMIT 1",
        d.userId,
      );

      if (!member) {
        res.status(404).json({ error: 'Cliente não encontrado.' });
        return;
      }

      const completedRow = await db.get<{ cnt: number }>(
        "SELECT COUNT(*) AS cnt FROM mentorships WHERE user_id = ? AND status = 'completed'",
        member.id,
      );
      const completedCount = Number(completedRow?.cnt ?? 0);

      const id = newId();
      const certificateCode = await generateCertificateCode(db);
      const now = nowIso();

      await db.run(
        `INSERT INTO certificates (
          id, user_id, certificate_code, participant_name, program_name,
          workload_hours, completion_date, sessions_completed, notes, issued_by, issued_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        member.id,
        certificateCode,
        d.participantName.trim(),
        d.programName.trim(),
        d.workloadHours,
        d.completionDate,
        completedCount,
        d.notes.trim(),
        req.user!.id,
        now,
      );

      await createNotification(db, {
        userId: member.id,
        type: 'access_granted',
        title: 'Certificado de Conclusão Emitido!',
        body: `Seu certificado da ${d.programName.trim()} (${d.workloadHours}h) já está disponível para download no seu perfil.`,
        linkUrl: '/app/perfil',
        metadata: { certificateId: id, certificateCode },
      });

      const existingTestimonial = await db.get<{ id: string }>(
        'SELECT id FROM testimonials WHERE user_id = ? LIMIT 1',
        member.id,
      );
      if (!existingTestimonial) {
        await createNotification(db, {
          userId: member.id,
          type: 'testimonial_invite',
          title: 'Parabéns! Que tal avaliar sua jornada?',
          body: 'Você concluiu seu ciclo e recebeu o certificado. Deixe uma nota e um breve depoimento sobre sua experiência na Mentoria ELO!',
          linkUrl: '/app?avaliar=1',
          metadata: { certificateId: id },
        });
      }

      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'certificate.issued',
        entityType: 'certificate',
        entityId: id,
        summary: `Certificado ${certificateCode} emitido para ${d.participantName.trim()} (${d.workloadHours}h).`,
        metadata: { userId: member.id, certificateCode, workloadHours: d.workloadHours },
        ipAddress: req.ip,
      });

      const created = await db.get(
        `SELECT c.*, u.full_name AS client_name, u.email AS client_email
         FROM certificates c
         JOIN users u ON u.id = c.user_id
         WHERE c.id = ?`,
        id,
      );

      res.status(201).json({ certificate: created });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/certificates/:id', async (req, res, next) => {
    try {
      const db = getDb();
      const existing = await db.get<{
        id: string;
        certificate_code: string;
        participant_name: string;
      }>(
        'SELECT id, certificate_code, participant_name FROM certificates WHERE id = ?',
        req.params.id,
      );

      if (!existing) {
        res.status(404).json({ error: 'Certificado não encontrado.' });
        return;
      }

      await db.run('DELETE FROM certificates WHERE id = ?', existing.id);
      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'certificate.revoked',
        entityType: 'certificate',
        entityId: existing.id,
        summary: `Certificado ${existing.certificate_code} (${existing.participant_name}) removido.`,
        ipAddress: req.ip,
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // ---------------------------------------------------------------------------
  // Mentor Showcase Certificates (Landing Page public gallery)
  // ---------------------------------------------------------------------------
  router.get('/mentor-certificates', async (_req, res, next) => {
    try {
      const db = getDb();
      const rows = await db.all<Record<string, unknown>>(
        `SELECT * FROM mentor_certificates ORDER BY sort_order ASC, created_at DESC`,
      );
      res.json({
        certificates: rows.map((r) => ({ ...r, featured: r.featured === 1 })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/mentor-certificates/upload', uploadPublicCertificate.single('file'), (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'Selecione uma imagem (PNG, JPG, WEBP, SVG) ou PDF.' });
      return;
    }
    res.json({
      url: `/uploads/public/${req.file.filename}`,
      mimeType: req.file.mimetype,
    });
  });

  router.post('/mentor-certificates', async (req, res, next) => {
    try {
      const parsed = mentorCertificateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }

      const db = getDb();
      const d = parsed.data;
      const id = newId();
      const now = nowIso();

      await db.run(
        `INSERT INTO mentor_certificates (
          id, title, institution, issued_year, description, file_url, mime_type,
          featured, sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        d.title.trim(),
        d.institution.trim(),
        d.issuedYear.trim(),
        d.description.trim(),
        d.fileUrl.trim(),
        d.mimeType.trim() || 'image/jpeg',
        d.featured ? 1 : 0,
        d.sortOrder,
        now,
        now,
      );

      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'mentor_certificate.created',
        entityType: 'mentor_certificate',
        entityId: id,
        summary: `Certificado da mentora "${d.title.trim()}" adicionado à vitrine.`,
        ipAddress: req.ip,
      });

      const created = await db.get<Record<string, unknown>>(
        'SELECT * FROM mentor_certificates WHERE id = ?',
        id,
      );
      res.status(201).json({
        certificate: created ? { ...created, featured: created.featured === 1 } : null,
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/mentor-certificates/:id', async (req, res, next) => {
    try {
      const parsed = mentorCertificateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }

      const db = getDb();
      const existing = await db.get<{ id: string }>(
        'SELECT id FROM mentor_certificates WHERE id = ?',
        req.params.id,
      );
      if (!existing) {
        res.status(404).json({ error: 'Certificado da mentora não encontrado.' });
        return;
      }

      const d = parsed.data;
      const now = nowIso();
      await db.run(
        `UPDATE mentor_certificates
         SET title = ?, institution = ?, issued_year = ?, description = ?,
             file_url = ?, mime_type = ?, featured = ?, sort_order = ?, updated_at = ?
         WHERE id = ?`,
        d.title.trim(),
        d.institution.trim(),
        d.issuedYear.trim(),
        d.description.trim(),
        d.fileUrl.trim(),
        d.mimeType.trim() || 'image/jpeg',
        d.featured ? 1 : 0,
        d.sortOrder,
        now,
        existing.id,
      );

      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'mentor_certificate.updated',
        entityType: 'mentor_certificate',
        entityId: existing.id,
        summary: `Certificado da mentora "${d.title.trim()}" atualizado.`,
        ipAddress: req.ip,
      });

      const updated = await db.get<Record<string, unknown>>(
        'SELECT * FROM mentor_certificates WHERE id = ?',
        existing.id,
      );
      res.json({
        certificate: updated ? { ...updated, featured: updated.featured === 1 } : null,
      });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/mentor-certificates/:id', async (req, res, next) => {
    try {
      const db = getDb();
      const existing = await db.get<{ id: string; title: string }>(
        'SELECT id, title FROM mentor_certificates WHERE id = ?',
        req.params.id,
      );
      if (!existing) {
        res.status(404).json({ error: 'Certificado da mentora não encontrado.' });
        return;
      }

      await db.run('DELETE FROM mentor_certificates WHERE id = ?', existing.id);
      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'mentor_certificate.deleted',
        entityType: 'mentor_certificate',
        entityId: existing.id,
        summary: `Certificado da mentora "${existing.title}" removido.`,
        ipAddress: req.ip,
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
