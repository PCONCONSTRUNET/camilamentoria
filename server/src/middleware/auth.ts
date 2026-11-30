import type { Request, Response, NextFunction } from 'express';
import type { DbExecutor } from '../db/connection.js';
import { env } from '../config/env.js';
import { generateOpaqueToken, sha256Hex, newId } from '../utils/crypto.js';
import { nowIso } from '../utils/timezone.js';

export const SESSION_COOKIE_NAME = 'cim_session';
export const ADMIN_SESSION_COOKIE_NAME = 'cim_admin_session';
export const MEMBER_SESSION_COOKIE_NAME = 'cim_member_session';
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

export function setSessionCookie(
  res: Response,
  rawToken: string,
  expiresAt: string,
  role?: 'admin' | 'member',
): void {
  const cookieOpts = {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: env.cookieSecure,
    expires: new Date(expiresAt),
    path: '/',
  };
  if (role === 'admin') {
    res.cookie(ADMIN_SESSION_COOKIE_NAME, rawToken, cookieOpts);
    return;
  }
  if (role === 'member') {
    res.cookie(MEMBER_SESSION_COOKIE_NAME, rawToken, cookieOpts);
    return;
  }
  res.cookie(SESSION_COOKIE_NAME, rawToken, cookieOpts);
}

export function clearSessionCookie(res: Response, scope?: 'admin' | 'member'): void {
  const clearOpts = {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: env.cookieSecure,
    path: '/',
  };
  if (scope === 'admin') {
    res.clearCookie(ADMIN_SESSION_COOKIE_NAME, clearOpts);
    return;
  }
  if (scope === 'member') {
    res.clearCookie(MEMBER_SESSION_COOKIE_NAME, clearOpts);
    return;
  }
  res.clearCookie(ADMIN_SESSION_COOKIE_NAME, clearOpts);
  res.clearCookie(MEMBER_SESSION_COOKIE_NAME, clearOpts);
  res.clearCookie(SESSION_COOKIE_NAME, clearOpts);
}

export async function revokeUserSessions(db: DbExecutor, userId: string): Promise<void> {
  await db.run(
    'UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL',
    nowIso(),
    userId,
  );
}

async function resolveUserByToken(
  db: DbExecutor,
  token: string | undefined,
): Promise<AuthUser | undefined> {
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

export function inferAuthScope(req: Request): 'admin' | 'member' | undefined {
  const queryScope = typeof req.query.scope === 'string' ? req.query.scope : '';
  const headerScope =
    typeof req.headers['x-auth-scope'] === 'string' ? req.headers['x-auth-scope'] : '';
  const explicit = queryScope || headerScope;
  if (explicit === 'admin' || explicit === 'member') return explicit;

  const fullPath = `${req.baseUrl ?? ''}${req.path ?? ''}`;
  if (fullPath.startsWith('/api/admin')) return 'admin';
  if (
    fullPath.startsWith('/api/member') ||
    fullPath.startsWith('/api/media') ||
    fullPath.startsWith('/api/checkout')
  ) {
    return 'member';
  }
  return undefined;
}

export async function resolveScopedSessionUsers(
  db: DbExecutor,
  req: Request,
): Promise<{ adminUser?: AuthUser; memberUser?: AuthUser; legacyUser?: AuthUser }> {
  const cookies = req.cookies as Record<string, string | undefined> | undefined;
  const [adminFromCookie, memberFromCookie, legacyUser] = await Promise.all([
    resolveUserByToken(db, cookies?.[ADMIN_SESSION_COOKIE_NAME]),
    resolveUserByToken(db, cookies?.[MEMBER_SESSION_COOKIE_NAME]),
    resolveUserByToken(db, cookies?.[SESSION_COOKIE_NAME]),
  ]);

  const adminUser =
    adminFromCookie?.role === 'admin'
      ? adminFromCookie
      : legacyUser?.role === 'admin'
        ? legacyUser
        : undefined;
  const memberUser =
    memberFromCookie?.role === 'member'
      ? memberFromCookie
      : legacyUser?.role === 'member'
        ? legacyUser
        : undefined;

  return { adminUser, memberUser, legacyUser };
}

export async function resolveUserFromRequest(
  db: DbExecutor,
  req: Request,
): Promise<AuthUser | undefined> {
  const scope = inferAuthScope(req);
  const { adminUser, memberUser, legacyUser } = await resolveScopedSessionUsers(db, req);

  if (scope === 'admin') return adminUser ?? memberUser;
  if (scope === 'member') return memberUser ?? adminUser;
  return legacyUser ?? adminUser ?? memberUser;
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
