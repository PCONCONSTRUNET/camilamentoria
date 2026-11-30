import crypto from 'node:crypto';
import type { DbClient } from '../../db/connection.js';
import { env } from '../../config/env.js';
import { decryptSecret, encryptSecret, safeCompareHex } from '../../utils/crypto.js';
import { nowIso } from '../../utils/timezone.js';
import {
  applyGatewayCredentialsToEnv,
  readStoredGatewayCredentials,
  saveStoredGatewayConfig,
} from './PaymentService.js';

type FetchLike = typeof fetch;

interface MpStatePayload {
  uid: string;
  ru: string;
  cv?: string;
  nonce: string;
  ts: number;
}

interface MpOAuthTokenResponse {
  access_token?: string;
  public_key?: string;
  refresh_token?: string;
  live_mode?: boolean;
  user_id?: string | number;
  expires_in?: number;
  scope?: string;
  message?: string;
  error?: string;
  error_description?: string;
}

export interface MpConnectedAccountInfo {
  userId: string | null;
  email: string | null;
  nickname: string | null;
  connectedAt: string | null;
  expiresAt: string | null;
}

const REFRESH_BUFFER_MS = 24 * 60 * 60 * 1000; // Renew 24h before 180-day expiry
const STATE_TTL_MS = 15 * 60 * 1000;

let refreshInFlight: Promise<{ refreshed: boolean; accessToken: string }> | null = null;

export function isMercadoPagoOAuthAppConfigured(): boolean {
  return Boolean(env.mercadoPagoClientId && env.mercadoPagoClientSecret);
}

export function getMercadoPagoRedirectUri(runtimeOrigin?: string): string {
  if (env.mercadoPagoRedirectUri) {
    return env.mercadoPagoRedirectUri.replace(/\/+$/, '');
  }
  const candidate =
    env.appUrl && !env.appUrl.includes('localhost')
      ? env.appUrl
      : env.apiUrl && !env.apiUrl.includes('localhost')
        ? env.apiUrl
        : runtimeOrigin && !runtimeOrigin.includes('localhost')
          ? runtimeOrigin
          : env.apiUrl || runtimeOrigin || 'http://localhost:3001';

  return `${candidate.replace(/\/+$/, '')}/api/integrations/mercadopago/callback`;
}

export function createMercadoPagoSignedState(
  adminUserId: string,
  redirectUri: string,
  codeVerifier?: string,
): string {
  const payloadObj: MpStatePayload = {
    uid: adminUserId,
    ru: redirectUri,
    ...(codeVerifier ? { cv: codeVerifier } : {}),
    nonce: crypto.randomBytes(12).toString('hex'),
    ts: Date.now(),
  };
  const enc = Buffer.from(encryptSecret(JSON.stringify(payloadObj)), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', env.sessionSecret).update(enc).digest('hex');
  return `${enc}.${sig}`;
}

export function verifyMercadoPagoSignedState(
  state: string,
): { uid: string; redirectUri: string; codeVerifier?: string } | null {
  const [enc, sig] = state.split('.');
  if (!enc || !sig) return null;
  const expected = crypto.createHmac('sha256', env.sessionSecret).update(enc).digest('hex');
  if (!safeCompareHex(sig, expected)) return null;

  try {
    const rawEnc = Buffer.from(enc, 'base64url').toString('utf8');
    const parsed = JSON.parse(decryptSecret(rawEnc)) as MpStatePayload;
    if (!parsed.uid || !parsed.ru || !parsed.ts) return null;
    if (Date.now() - parsed.ts > STATE_TTL_MS) return null;
    return {
      uid: parsed.uid,
      redirectUri: parsed.ru,
      ...(parsed.cv ? { codeVerifier: parsed.cv } : {}),
    };
  } catch {
    return null;
  }
}

export function buildMercadoPagoAuthorizationUrl(
  adminUserId: string,
  runtimeOrigin?: string,
): { url: string; redirectUri: string } {
  if (!isMercadoPagoOAuthAppConfigured()) {
    throw new Error(
      'Credenciais do aplicativo Mercado Pago (MERCADOPAGO_CLIENT_ID e MERCADOPAGO_CLIENT_SECRET) ainda não configuradas no servidor.',
    );
  }

  const redirectUri = getMercadoPagoRedirectUri(runtimeOrigin);
  let codeVerifier: string | undefined;
  let codeChallenge: string | undefined;

  if (env.mercadoPagoOAuthPkce) {
    codeVerifier = crypto.randomBytes(32).toString('base64url');
    codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  }

  const state = createMercadoPagoSignedState(adminUserId, redirectUri, codeVerifier);
  const params = new URLSearchParams({
    client_id: env.mercadoPagoClientId,
    response_type: 'code',
    platform_id: 'mp',
    state,
    redirect_uri: redirectUri,
  });

  if (codeChallenge) {
    params.set('code_challenge', codeChallenge);
    params.set('code_challenge_method', 'S256');
  }

  return {
    url: `https://auth.mercadopago.com.br/authorization?${params.toString()}`,
    redirectUri,
  };
}

function parseMpOAuthError(data: MpOAuthTokenResponse, status: number): string {
  const detail = data.error_description || data.message || data.error;
  return detail
    ? `Falha OAuth Mercado Pago (${status}): ${detail}`
    : `Falha ao autenticar com o Mercado Pago (HTTP ${status}).`;
}

export async function exchangeMercadoPagoCodeAndConnect(
  db: DbClient,
  input: {
    adminUserId: string;
    code: string;
    redirectUri: string;
    codeVerifier?: string;
  },
  fetchFn: FetchLike = fetch,
): Promise<{
  userId: string | null;
  email: string | null;
  nickname: string | null;
  liveMode: boolean;
}> {
  if (!isMercadoPagoOAuthAppConfigured()) {
    throw new Error('Aplicativo Mercado Pago OAuth não configurado nas variáveis de ambiente.');
  }

  const form = new URLSearchParams({
    client_id: env.mercadoPagoClientId,
    client_secret: env.mercadoPagoClientSecret,
    grant_type: 'authorization_code',
    code: input.code,
    redirect_uri: input.redirectUri,
  });
  if (input.codeVerifier) {
    form.set('code_verifier', input.codeVerifier);
  }

  const tokenRes = await fetchFn('https://api.mercadopago.com/oauth/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: form.toString(),
  });

  const tokenData = (await tokenRes.json().catch(() => ({}))) as MpOAuthTokenResponse;
  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error(parseMpOAuthError(tokenData, tokenRes.status));
  }

  let sellerEmail: string | null = null;
  let sellerNickname: string | null = null;
  let sellerId = tokenData.user_id ? String(tokenData.user_id) : null;

  try {
    const meRes = await fetchFn('https://api.mercadopago.com/users/me', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    if (meRes.ok) {
      const me = (await meRes.json()) as {
        id?: string | number;
        email?: string;
        nickname?: string;
      };
      if (me.id) sellerId = String(me.id);
      sellerEmail = me.email ?? null;
      sellerNickname = me.nickname ?? null;
    }
  } catch {
    // Optional profile lookup; token already succeeded
  }

  const prev = await readStoredGatewayCredentials(db, 'mercadopago');
  const now = nowIso();
  const expiresAt = tokenData.expires_in
    ? new Date(Date.now() + tokenData.expires_in * 1000).toISOString()
    : '';
  const liveMode = tokenData.live_mode !== false;

  const mergedCredentials: Record<string, string> = {
    ...prev.credentials,
    accessToken: tokenData.access_token,
    publicKey: tokenData.public_key ?? prev.credentials.publicKey ?? env.mercadoPagoPublicKey ?? '',
    webhookSecret: prev.credentials.webhookSecret || env.mercadoPagoWebhookSecret || '',
    refreshToken: tokenData.refresh_token ?? prev.credentials.refreshToken ?? '',
    tokenExpiresAt: expiresAt,
    oauthUserId: sellerId ?? '',
    oauthEmail: sellerEmail ?? '',
    oauthNickname: sellerNickname ?? '',
    connectionMode: 'oauth',
    connectedAt: now,
  };

  await saveStoredGatewayConfig(db, 'mercadopago', {
    enabled: true,
    sandbox: !liveMode,
    credentials: mergedCredentials,
  });

  await db.run(
    "UPDATE platform_settings SET active_payment_gateway = 'mercadopago', updated_at = ? WHERE id = 1",
    now,
  );

  return {
    userId: sellerId,
    email: sellerEmail,
    nickname: sellerNickname,
    liveMode,
  };
}

export async function ensureFreshMercadoPagoToken(
  db: DbClient,
  options: { forceRefresh?: boolean; fetchFn?: FetchLike } = {},
): Promise<{ refreshed: boolean; accessToken: string }> {
  if (refreshInFlight) {
    return refreshInFlight;
  }

  const run = async (): Promise<{ refreshed: boolean; accessToken: string }> => {
    const stored = await readStoredGatewayCredentials(db, 'mercadopago');
    const creds = stored.credentials;

    if (Object.keys(creds).length > 0) {
      applyGatewayCredentialsToEnv('mercadopago', creds, stored.sandbox);
    }

    if (
      creds.connectionMode !== 'oauth' ||
      !creds.refreshToken ||
      !isMercadoPagoOAuthAppConfigured()
    ) {
      return { refreshed: false, accessToken: env.mercadoPagoAccessToken };
    }

    const expiresMs = creds.tokenExpiresAt ? new Date(creds.tokenExpiresAt).getTime() : 0;
    const needsRefresh =
      Boolean(options.forceRefresh) || !expiresMs || expiresMs - Date.now() < REFRESH_BUFFER_MS;

    if (!needsRefresh) {
      return { refreshed: false, accessToken: creds.accessToken || env.mercadoPagoAccessToken };
    }

    const fetchFn = options.fetchFn ?? fetch;
    const form = new URLSearchParams({
      client_id: env.mercadoPagoClientId,
      client_secret: env.mercadoPagoClientSecret,
      grant_type: 'refresh_token',
      refresh_token: creds.refreshToken,
    });

    const res = await fetchFn('https://api.mercadopago.com/oauth/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: form.toString(),
    });

    const data = (await res.json().catch(() => ({}))) as MpOAuthTokenResponse;
    if (!res.ok || !data.access_token) {
      throw new Error(parseMpOAuthError(data, res.status));
    }

    const nextExpiresAt = data.expires_in
      ? new Date(Date.now() + data.expires_in * 1000).toISOString()
      : '';

    const updatedCredentials: Record<string, string> = {
      ...creds,
      accessToken: data.access_token,
      publicKey: data.public_key ?? creds.publicKey ?? '',
      refreshToken: data.refresh_token ?? creds.refreshToken,
      tokenExpiresAt: nextExpiresAt,
    };

    await saveStoredGatewayConfig(db, 'mercadopago', {
      enabled: stored.enabled,
      sandbox: data.live_mode !== undefined ? data.live_mode === false : stored.sandbox,
      credentials: updatedCredentials,
    });

    return { refreshed: true, accessToken: data.access_token };
  };

  refreshInFlight = run().finally(() => {
    refreshInFlight = null;
  });

  return refreshInFlight;
}

export async function disconnectMercadoPagoOAuth(db: DbClient): Promise<void> {
  const prev = await readStoredGatewayCredentials(db, 'mercadopago');
  const nextCredentials: Record<string, string> = {
    accessToken: '',
    publicKey: '',
    ...(prev.credentials.webhookSecret ? { webhookSecret: prev.credentials.webhookSecret } : {}),
  };

  await saveStoredGatewayConfig(db, 'mercadopago', {
    enabled: false,
    sandbox: prev.sandbox,
    credentials: nextCredentials,
  });

  const cur = await db.get<{ active_payment_gateway: string }>(
    'SELECT active_payment_gateway FROM platform_settings WHERE id = 1',
  );
  if (cur?.active_payment_gateway === 'mercadopago') {
    await db.run(
      "UPDATE platform_settings SET active_payment_gateway = 'none', updated_at = ? WHERE id = 1",
      nowIso(),
    );
  }
}

export function extractMpOAuthMeta(creds: Record<string, string>): {
  connectionMode: 'oauth' | 'manual' | 'none';
  connectedAccount: MpConnectedAccountInfo | null;
} {
  if (creds.connectionMode === 'oauth' && creds.accessToken) {
    return {
      connectionMode: 'oauth',
      connectedAccount: {
        userId: creds.oauthUserId || null,
        email: creds.oauthEmail || null,
        nickname: creds.oauthNickname || null,
        connectedAt: creds.connectedAt || null,
        expiresAt: creds.tokenExpiresAt || null,
      },
    };
  }
  if (creds.accessToken || env.mercadoPagoAccessToken) {
    return { connectionMode: 'manual', connectedAccount: null };
  }
  return { connectionMode: 'none', connectedAccount: null };
}
