import { Router } from 'express';
import { z } from 'zod';
import type { DbClient } from '../db/connection.js';
import {
  clearSessionCookie,
  createRateLimiter,
  createSession,
  inferAuthScope,
  requireAuth,
  resolveScopedSessionUsers,
  revokeUserSessions,
  setSessionCookie,
} from '../middleware/auth.js';
import {
  generateOpaqueToken,
  hashPassword,
  newId,
  sha256Hex,
  verifyPassword,
} from '../utils/crypto.js';
import { nowIso } from '../utils/timezone.js';
import { sendEmail } from '../services/email/mailer.js';
import { env } from '../config/env.js';
import { recordAuditLog } from '../services/audit.js';

const loginSchema = z.object({
  email: z.string().email('Informe um e-mail válido.'),
  password: z.string().min(1, 'Informe sua senha.'),
  portal: z.enum(['admin', 'member']).optional(),
});

const forgotSchema = z.object({
  email: z.string().email('Informe um e-mail válido.'),
});

const resetSchema = z.object({
  token: z.string().min(16, 'Token inválido.'),
  password: z.string().min(8, 'A nova senha deve ter no mínimo 8 caracteres.'),
});

export function createAuthRouter(getDb: () => DbClient): Router {
  const router = Router();
  const authLimiter = createRateLimiter(20, 15 * 60_000);

  router.get('/me', async (req, res, next) => {
    try {
      const db = getDb();
      const { adminUser, memberUser, legacyUser } = await resolveScopedSessionUsers(db, req);
      const scope = inferAuthScope(req);
      const scopedUser =
        scope === 'admin'
          ? adminUser
          : scope === 'member'
            ? memberUser
            : legacyUser ?? adminUser ?? memberUser;

      const serialize = (u?: typeof scopedUser) =>
        u
          ? {
              id: u.id,
              role: u.role,
              fullName: u.fullName,
              email: u.email,
              phone: u.phone,
              avatarUrl: u.avatarUrl,
              status: u.status,
            }
          : null;

      res.json({
        user: serialize(scopedUser),
        adminUser: serialize(adminUser),
        memberUser: serialize(memberUser),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/login', authLimiter, async (req, res, next) => {
    try {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }

      const db = getDb();
      const email = parsed.data.email.trim().toLowerCase();
      const user = await db.get<{
        id: string;
        role: 'admin' | 'member';
        full_name: string;
        email: string;
        phone: string | null;
        avatar_url: string | null;
        password_hash: string;
        status: 'active' | 'pending' | 'suspended' | 'canceled';
      }>(
        `SELECT id, role, full_name, email, phone, avatar_url, password_hash, status
         FROM users WHERE email = ? LIMIT 1`,
        email,
      );

      if (!user) {
        res.status(401).json({ error: 'E-mail ou senha incorretos.' });
        return;
      }

      const valid = await verifyPassword(parsed.data.password, user.password_hash);
      if (!valid) {
        res.status(401).json({ error: 'E-mail ou senha incorretos.' });
        return;
      }

      if (parsed.data.portal === 'admin' && user.role !== 'admin') {
        res.status(403).json({
          error: 'Esta conta pertence à área de membros. Utilize o acesso de clientes.',
        });
        return;
      }
      if (parsed.data.portal === 'member' && user.role !== 'member') {
        res.status(403).json({
          error: 'Conta administrativa detectada. Utilize o painel privado administrativo.',
        });
        return;
      }

      if (user.status === 'pending') {
        res.status(403).json({
          error: 'Seu acesso à Área de Membros é liberado somente após a confirmação da compra.',
        });
        return;
      }

      if (user.status === 'suspended' || user.status === 'canceled') {
        res.status(403).json({
          error: 'Seu acesso está suspenso ou cancelado. Entre em contato pelo suporte.',
        });
        return;
      }

      const now = nowIso();
      await db.run('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?', now, now, user.id);

      const session = await createSession(db, user.id, req);
      setSessionCookie(res, session.rawToken, session.expiresAt, user.role);

      if (user.role === 'admin') {
        await recordAuditLog(db, {
          actorId: user.id,
          actorRole: 'admin',
          action: 'admin.login',
          entityType: 'user',
          entityId: user.id,
          summary: 'Login administrativo realizado com sucesso.',
          ipAddress: req.ip,
        });
      }

      res.json({
        user: {
          id: user.id,
          role: user.role,
          fullName: user.full_name,
          email: user.email,
          phone: user.phone ?? '',
          avatarUrl: user.avatar_url,
          status: user.status,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout', async (req, res, next) => {
    try {
      const db = getDb();
      const rawBody = req.body as { portal?: unknown; scope?: unknown } | undefined;
      const bodyPortal =
        rawBody && typeof rawBody.portal === 'string'
          ? rawBody.portal
          : rawBody && typeof rawBody.scope === 'string'
            ? rawBody.scope
            : undefined;
      const explicitScope =
        bodyPortal === 'admin' || bodyPortal === 'member' ? bodyPortal : inferAuthScope(req);
      const { adminUser, memberUser, legacyUser } = await resolveScopedSessionUsers(db, req);

      const target =
        explicitScope === 'admin'
          ? adminUser
          : explicitScope === 'member'
            ? memberUser
            : legacyUser ?? req.user;

      if (target?.sessionId) {
        await db.run('UPDATE sessions SET revoked_at = ? WHERE id = ?', nowIso(), target.sessionId);
      }
      clearSessionCookie(res, explicitScope);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/forgot-password', authLimiter, async (req, res, next) => {
    try {
      const parsed = forgotSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'E-mail inválido.' });
        return;
      }

      const db = getDb();
      const email = parsed.data.email.trim().toLowerCase();
      const user = await db.get<{ id: string; full_name: string; email: string; role: 'admin' | 'member' }>(
        'SELECT id, full_name, email, role FROM users WHERE email = ? LIMIT 1',
        email,
      );

      if (user) {
        const { raw, hash } = generateOpaqueToken(24);
        const expiresAt = new Date(Date.now() + 60 * 60_000).toISOString();
        await db.run(
          `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at)
           VALUES (?, ?, ?, ?, ?)`,
          newId(),
          user.id,
          hash,
          expiresAt,
          nowIso(),
        );

        const resetUrl = `${env.appUrl}/redefinir-senha?token=${encodeURIComponent(raw)}`;
        await sendEmail({
          to: user.email,
          subject: 'Recuperação de senha — Camila Integrativa Mentoria',
          text: `Olá ${user.full_name},\n\nRecebemos uma solicitação para redefinir sua senha.\nAcesse o link abaixo (válido por 1 hora):\n${resetUrl}\n\nSe não foi você, ignore este e-mail.`,
        });
      }

      res.json({
        ok: true,
        message:
          'Se o e-mail estiver cadastrado, você receberá as instruções de recuperação em instantes.',
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/reset-password', authLimiter, async (req, res, next) => {
    try {
      const parsed = resetSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }

      const db = getDb();
      const tokenHash = sha256Hex(parsed.data.token);
      const record = await db.get<{
        id: string;
        user_id: string;
        expires_at: string;
        used_at: string | null;
      }>(
        `SELECT id, user_id, expires_at, used_at
         FROM password_reset_tokens WHERE token_hash = ? LIMIT 1`,
        tokenHash,
      );

      if (!record || record.used_at || new Date(record.expires_at).getTime() <= Date.now()) {
        res.status(400).json({ error: 'Link de recuperação inválido ou expirado.' });
        return;
      }

      const newHash = await hashPassword(parsed.data.password);
      const now = nowIso();

      await db.run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', newHash, now, record.user_id);
      await db.run('UPDATE password_reset_tokens SET used_at = ? WHERE id = ?', now, record.id);
      await revokeUserSessions(db, record.user_id);

      res.json({ ok: true, message: 'Senha redefinida com sucesso. Faça seu login.' });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
