import type { Request, Response, NextFunction } from 'express';
import type { DbExecutor } from '../db/connection.js';
import { env } from '../config/env.js';
import { generateOpaqueToken, sha256Hex, newId } from '../utils/crypto.js';
import { nowIso } from '../utils/timezone.js';

export const SESSION_COOKIE_NAME = 'cim_session';
const SESSION_DAYS = 14;

export interface AuthUser {
  id: string;
  role: 'admin' | 'member';
  fullName: string;
  email: string;
  phone: string;
  avatarUrl: string | null;
  status: 'active' | 'pending' | 'suspended' | 'canceled';
  sessionId: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export async function createSession(
  db: DbExecutor,
  userId: string,
  req: Request,
): Promise<{ rawToken: string; expiresAt: string }> {
  const { raw, hash } = generateOpaqueToken(32);
  const expires = new Date();
  expires.setUTCDate(expires.getUTCDate() + SESSION_DAYS);
  const expiresAt = expires.toISOString();

  await db.run(
    `INSERT INTO sessions (id, user_id, token_hash, user_agent, ip_address, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    newId(),
    userId,
    hash,
    (req.headers['user-agent'] ?? '').slice(0, 250),
    req.ip ?? '',
    expiresAt,
    nowIso(),
  );

  return { rawToken: raw, expiresAt };
}

export function setSessionCookie(res: Response, rawToken: string, expiresAt: string): void {
  res.cookie(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.cookieSecure,
    expires: new Date(expiresAt),
    path: '/',
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.cookieSecure,
    path: '/',
  });
}

export async function revokeUserSessions(db: DbExecutor, userId: string): Promise<void> {
  await db.run(
    'UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL',
    nowIso(),
    userId,
  );
}

export async function resolveUserFromRequest(
  db: DbExecutor,
  req: Request,
): Promise<AuthUser | undefined> {
  const token = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  if (!token || typeof token !== 'string' || token.length < 16) return undefined;

  const tokenHash = sha256Hex(token);
  const row = await db.get<{
    session_id: string;
    expires_at: string;
    revoked_at: string | null;
    id: string;
    role: 'admin' | 'member';
    full_name: string;
    email: string;
    phone: string | null;
    avatar_url: string | null;
    status: 'active' | 'pending' | 'suspended' | 'canceled';
  }>(
    `SELECT s.id AS session_id, s.expires_at, s.revoked_at,
            u.id, u.role, u.full_name, u.email, u.phone, u.avatar_url, u.status
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ?
     LIMIT 1`,
    tokenHash,
  );

  if (!row) return undefined;
  if (row.revoked_at) return undefined;
  if (new Date(row.expires_at).getTime() <= Date.now()) return undefined;
  if (row.status === 'suspended' || row.status === 'canceled') return undefined;

  return {
    id: row.id,
    role: row.role,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone ?? '',
    avatarUrl: row.avatar_url,
    status: row.status,
    sessionId: row.session_id,
  };
}

export function attachAuthMiddleware(getDb: () => DbExecutor) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.path.startsWith('/api/')) {
        next();
        return;
      }
      req.user = await resolveUserFromRequest(getDb(), req);
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Autenticação necessária para acessar este recurso.' });
    return;
  }
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Autenticação administrativa necessária.' });
    return;
  }
  if (req.user.role !== 'admin') {
    res.status(403).json({ error: 'Acesso restrito exclusivamente à administração.' });
    return;
  }
  next();
}

export function requireMember(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Faça login para acessar a área de membros.' });
    return;
  }
  if (req.user.role !== 'member') {
    res.status(403).json({ error: 'Recurso exclusivo da área de membros.' });
    return;
  }
  if (req.user.status === 'pending') {
    res.status(403).json({
      error: 'Seu acesso à Área de Membros é liberado somente após a confirmação da compra.',
    });
    return;
  }
  if (req.user.status !== 'active') {
    res.status(403).json({ error: 'Seu acesso está suspenso ou cancelado. Entre em contato com o suporte.' });
    return;
  }
  next();
}

/** Simple sliding-window in-memory rate limiter for sensitive auth endpoints. */
export function createRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  return (req: Request, res: Response, next: NextFunction): void => {
    if (env.nodeEnv === 'test') {
      next();
      return;
    }
    const key = `${req.ip ?? 'unknown'}:${req.path}`;
    const now = Date.now();
    const valid = (hits.get(key) ?? []).filter((ts) => now - ts < windowMs);
    if (valid.length >= maxRequests) {
      res.status(429).json({
        error: 'Muitas tentativas em sequência. Aguarde alguns instantes e tente novamente.',
      });
      return;
    }
    valid.push(now);
    hits.set(key, valid);
    next();
  };
}
