import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { DbClient } from '../../db/connection.js';
import { newId } from '../../utils/crypto.js';
import { nowIso } from '../../utils/timezone.js';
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
                ) AS billing_cycle
         FROM users u
         WHERE u.role = 'member'
         ORDER BY completed_sessions DESC, u.full_name ASC`,
      );

      res.json({
        requiredSessions: 6,
        certificates,
        clients: clientProgress.map((c) => ({
          ...c,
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

  return router;
}
