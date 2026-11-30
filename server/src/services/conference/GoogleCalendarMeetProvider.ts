import crypto from 'node:crypto';
import type { DbExecutor } from '../../db/connection.js';
import { env } from '../../config/env.js';
import { decryptSecret, encryptSecret, newId, safeCompareHex } from '../../utils/crypto.js';
import { formatIsoWithOffset, nowIso, SAO_PAULO_TZ } from '../../utils/timezone.js';
import type {
  ConferenceProvider,
  ConferenceResult,
  CreateConferenceInput,
} from './ConferenceProvider.js';

type FetchLike = typeof fetch;

interface GoogleTokenRow {
  id: string;
  user_id: string;
  google_email: string | null;
  access_token_enc: string;
  refresh_token_enc: string | null;
  scope: string | null;
  expires_at: string | null;
  last_error: string | null;
  connected_at: string;
  updated_at: string;
}

interface GoogleEventPayload {
  id?: string;
  hangoutLink?: string;
  conferenceData?: {
    createRequest?: {
      requestId?: string;
      status?: {
        statusCode?: 'pending' | 'success' | 'failure';
      };
    };
    entryPoints?: Array<{
      entryPointType?: string;
      uri?: string;
    }>;
  };
}

export class GoogleCalendarMeetProvider implements ConferenceProvider {
  readonly kind = 'google_meet' as const;
  private readonly db: DbExecutor;
  private readonly fetchFn: FetchLike;

  constructor(db: DbExecutor, fetchFn: FetchLike = fetch) {
    this.db = db;
    this.fetchFn = fetchFn;
  }

  static isOAuthAppConfigured(): boolean {
    return Boolean(env.googleClientId && env.googleClientSecret && env.googleRedirectUri);
  }

  static createSignedState(adminUserId: string): string {
    const payload = Buffer.from(
      JSON.stringify({ uid: adminUserId, nonce: crypto.randomBytes(12).toString('hex'), ts: Date.now() }),
    ).toString('base64url');
    const sig = crypto.createHmac('sha256', env.sessionSecret).update(payload).digest('hex');
    return `${payload}.${sig}`;
  }

  static verifySignedState(state: string): { uid: string } | null {
    const [payload, sig] = state.split('.');
    if (!payload || !sig) return null;
    const expected = crypto.createHmac('sha256', env.sessionSecret).update(payload).digest('hex');
    if (!safeCompareHex(sig, expected)) return null;
    try {
      const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
        uid?: string;
        ts?: number;
      };
      if (!parsed.uid || !parsed.ts) return null;
      if (Date.now() - parsed.ts > 15 * 60_000) return null;
      return { uid: parsed.uid };
    } catch {
      return null;
    }
  }

  static buildAuthorizationUrl(adminUserId: string): string {
    if (!GoogleCalendarMeetProvider.isOAuthAppConfigured()) {
      throw new Error(
        'Credenciais OAuth do Google (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET) não configuradas no servidor.',
      );
    }
    const state = GoogleCalendarMeetProvider.createSignedState(adminUserId);
    const params = new URLSearchParams({
      client_id: env.googleClientId,
      redirect_uri: env.googleRedirectUri,
      response_type: 'code',
      scope: 'https://www.googleapis.com/auth/calendar https://www.googleapis.com/auth/userinfo.email',
      access_type: 'offline',
      prompt: 'consent',
      state,
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  async getConnectionStatus(): Promise<{
    oauthAppConfigured: boolean;
    connected: boolean;
    googleEmail: string | null;
    connectedAt: string | null;
    lastError: string | null;
  }> {
    const oauthAppConfigured = GoogleCalendarMeetProvider.isOAuthAppConfigured();
    const row = await this.db.get<{
      google_email: string | null;
      connected_at: string;
      last_error: string | null;
    }>('SELECT google_email, connected_at, last_error FROM google_oauth_tokens LIMIT 1');

    return {
      oauthAppConfigured,
      connected: Boolean(row),
      googleEmail: row?.google_email ?? null,
      connectedAt: row?.connected_at ?? null,
      lastError: row?.last_error ?? null,
    };
  }

  async exchangeCodeAndConnect(adminUserId: string, code: string): Promise<{ googleEmail: string | null }> {
    if (!GoogleCalendarMeetProvider.isOAuthAppConfigured()) {
      throw new Error('Aplicativo OAuth do Google não configurado nas variáveis de ambiente.');
    }

    const body = new URLSearchParams({
      code,
      client_id: env.googleClientId,
      client_secret: env.googleClientSecret,
      redirect_uri: env.googleRedirectUri,
      grant_type: 'authorization_code',
    });

    const tokenRes = await this.fetchFn('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });

    if (!tokenRes.ok) {
      const errText = await tokenRes.text();
      throw new Error(`Falha ao trocar código OAuth Google (${tokenRes.status}): ${errText}`);
    }

    const tokenData = (await tokenRes.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
    };

    let googleEmail: string | null = null;
    try {
      const infoRes = await this.fetchFn('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      if (infoRes.ok) {
        const info = (await infoRes.json()) as { email?: string };
        googleEmail = info.email ?? null;
      }
    } catch {
      // Optional userinfo lookup
    }

    const now = nowIso();
    const expiresAt = tokenData.expires_in
      ? new Date(Date.now() + tokenData.expires_in * 1000).toISOString()
      : null;

    const existing = await this.db.get<{ id: string; refresh_token_enc: string | null }>(
      'SELECT id, refresh_token_enc FROM google_oauth_tokens WHERE user_id = ?',
      adminUserId,
    );

    const accessEnc = encryptSecret(tokenData.access_token);
    const refreshEnc = tokenData.refresh_token
      ? encryptSecret(tokenData.refresh_token)
      : existing?.refresh_token_enc ?? null;

    if (existing) {
      await this.db.run(
        `UPDATE google_oauth_tokens
         SET google_email = ?, access_token_enc = ?, refresh_token_enc = ?, scope = ?,
             expires_at = ?, last_error = NULL, updated_at = ?
         WHERE id = ?`,
        googleEmail,
        accessEnc,
        refreshEnc,
        tokenData.scope ?? null,
        expiresAt,
        now,
        existing.id,
      );
    } else {
      await this.db.run(
        `INSERT INTO google_oauth_tokens (
          id, user_id, google_email, access_token_enc, refresh_token_enc, scope,
          expires_at, last_error, connected_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
        newId(),
        adminUserId,
        googleEmail,
        accessEnc,
        refreshEnc,
        tokenData.scope ?? null,
        expiresAt,
        now,
        now,
      );
    }

    return { googleEmail };
  }

  async disconnect(): Promise<void> {
    const rows = await this.db.all<{ access_token_enc: string; refresh_token_enc: string | null }>(
      'SELECT access_token_enc, refresh_token_enc FROM google_oauth_tokens',
    );
    for (const row of rows) {
      const encToken = row.refresh_token_enc ?? row.access_token_enc;
      if (!encToken) continue;
      try {
        const token = decryptSecret(encToken);
        await this.fetchFn('https://oauth2.googleapis.com/revoke', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ token }).toString(),
        });
      } catch {
        // Best-effort remote revocation; always purge local tokens below
      }
    }
    await this.db.run('DELETE FROM google_oauth_tokens');
  }

  private async getValidAccessToken(forceRefresh = false): Promise<string | null> {
    const row = await this.db.get<GoogleTokenRow>('SELECT * FROM google_oauth_tokens LIMIT 1');

    if (!row) return null;

    const isExpiringSoon =
      !row.expires_at || new Date(row.expires_at).getTime() - Date.now() < 60_000;

    if (!forceRefresh && !isExpiringSoon) {
      return decryptSecret(row.access_token_enc);
    }

    if (!row.refresh_token_enc || !GoogleCalendarMeetProvider.isOAuthAppConfigured()) {
      return forceRefresh ? null : decryptSecret(row.access_token_enc);
    }

    const refreshToken = decryptSecret(row.refresh_token_enc);
    const refreshBody = new URLSearchParams({
      client_id: env.googleClientId,
      client_secret: env.googleClientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    });

    const res = await this.fetchFn('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: refreshBody,
    });

    if (!res.ok) {
      const msg = `Token Google expirado ou revogado (${res.status}). Reconecte a conta Google nas configurações.`;
      await this.db.run(
        'UPDATE google_oauth_tokens SET last_error = ?, updated_at = ? WHERE id = ?',
        msg,
        nowIso(),
        row.id,
      );
      throw new Error(msg);
    }

    const data = (await res.json()) as { access_token: string; expires_in?: number };
    const expiresAt = data.expires_in
      ? new Date(Date.now() + data.expires_in * 1000).toISOString()
      : null;

    await this.db.run(
      `UPDATE google_oauth_tokens
       SET access_token_enc = ?, expires_at = ?, last_error = NULL, updated_at = ?
       WHERE id = ?`,
      encryptSecret(data.access_token),
      expiresAt,
      nowIso(),
      row.id,
    );

    return data.access_token;
  }

  private async callCalendarApi(
    url: string,
    init: RequestInit,
  ): Promise<Response> {
    const token = await this.getValidAccessToken(false);
    if (!token) {
      throw new Error('GOOGLE_NOT_CONNECTED');
    }

    const doReq = (bearer: string) =>
      this.fetchFn(url, {
        ...init,
        headers: {
          ...(init.headers ?? {}),
          Authorization: `Bearer ${bearer}`,
          'Content-Type': 'application/json',
        },
      });

    let res = await doReq(token);
    if (res.status === 401) {
      const refreshed = await this.getValidAccessToken(true);
      if (refreshed) {
        res = await doReq(refreshed);
      }
    }
    return res;
  }

  private parseConferencePayload(data: GoogleEventPayload): ConferenceResult {
    const videoEntry = data.conferenceData?.entryPoints?.find(
      (e) => e.entryPointType === 'video' && Boolean(e.uri),
    );
    const meetUrl = videoEntry?.uri ?? data.hangoutLink ?? null;
    const statusCode = data.conferenceData?.createRequest?.status?.statusCode;

    if (statusCode === 'failure') {
      return {
        provider: 'google_meet',
        externalEventId: data.id ?? null,
        conferenceStatus: 'failure',
        meetUrl: null,
        errorMessage: 'O Google Calendar não conseguiu gerar a sala Google Meet.',
      };
    }

    if (meetUrl) {
      return {
        provider: 'google_meet',
        externalEventId: data.id ?? null,
        conferenceStatus: 'success',
        meetUrl,
        errorMessage: null,
      };
    }

    return {
      provider: 'google_meet',
      externalEventId: data.id ?? null,
      conferenceStatus: statusCode === 'pending' ? 'pending' : 'pending',
      meetUrl: null,
      errorMessage: null,
    };
  }

  async createConference(input: CreateConferenceInput): Promise<ConferenceResult> {
    if (!GoogleCalendarMeetProvider.isOAuthAppConfigured()) {
      return {
        provider: 'google_meet',
        externalEventId: null,
        conferenceStatus: 'not_configured',
        meetUrl: null,
        errorMessage:
          'Integração Google não configurada no servidor. Insira o link manualmente ou configure GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET.',
      };
    }

    try {
      const payload = {
        summary: input.summary,
        description: input.description ?? '',
        start: {
          dateTime: formatIsoWithOffset(new Date(input.startsAtIso), SAO_PAULO_TZ),
          timeZone: SAO_PAULO_TZ,
        },
        end: {
          dateTime: formatIsoWithOffset(new Date(input.endsAtIso), SAO_PAULO_TZ),
          timeZone: SAO_PAULO_TZ,
        },
        attendees: (input.attendeeEmails ?? []).map((email) => ({ email })),
        conferenceData: {
          createRequest: {
            requestId: input.requestId,
            conferenceSolutionKey: { type: 'hangoutsMeet' },
          },
        },
      };

      const res = await this.callCalendarApi(
        'https://www.googleapis.com/calendar/v3/calendars/primary/events?conferenceDataVersion=1&sendUpdates=all',
        { method: 'POST', body: JSON.stringify(payload) },
      );

      if (!res.ok) {
        const errBody = await res.text();
        return {
          provider: 'google_meet',
          externalEventId: null,
          conferenceStatus: 'failure',
          meetUrl: null,
          errorMessage: `Erro Google Calendar (${res.status}): ${errBody.slice(0, 220)}`,
        };
      }

      const data = (await res.json()) as GoogleEventPayload;
      return this.parseConferencePayload(data);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro desconhecido na integração Google.';
      if (msg === 'GOOGLE_NOT_CONNECTED') {
        return {
          provider: 'google_meet',
          externalEventId: null,
          conferenceStatus: 'not_configured',
          meetUrl: null,
          errorMessage:
            'Conta Google da administradora não conectada. Conecte em Configurações ou informe um link manualmente.',
        };
      }
      return {
        provider: 'google_meet',
        externalEventId: null,
        conferenceStatus: 'failure',
        meetUrl: null,
        errorMessage: msg,
      };
    }
  }

  async refreshConference(externalEventId: string): Promise<ConferenceResult> {
    try {
      const res = await this.callCalendarApi(
        `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(externalEventId)}?conferenceDataVersion=1`,
        { method: 'GET' },
      );

      if (!res.ok) {
        return {
          provider: 'google_meet',
          externalEventId,
          conferenceStatus: 'failure',
          meetUrl: null,
          errorMessage: `Falha ao consultar evento Google (${res.status}).`,
        };
      }

      const data = (await res.json()) as GoogleEventPayload;
      return this.parseConferencePayload(data);
    } catch (err: unknown) {
      return {
        provider: 'google_meet',
        externalEventId,
        conferenceStatus: 'failure',
        meetUrl: null,
        errorMessage: err instanceof Error ? err.message : 'Erro ao consultar Google Calendar.',
      };
    }
  }

  async updateConference(
    externalEventId: string,
    input: Partial<CreateConferenceInput>,
  ): Promise<ConferenceResult> {
    try {
      const body: Record<string, unknown> = {};
      if (input.summary !== undefined) body.summary = input.summary;
      if (input.description !== undefined) body.description = input.description;
      if (input.startsAtIso) {
        body.start = {
          dateTime: formatIsoWithOffset(new Date(input.startsAtIso), SAO_PAULO_TZ),
          timeZone: SAO_PAULO_TZ,
        };
      }
      if (input.endsAtIso) {
        body.end = {
          dateTime: formatIsoWithOffset(new Date(input.endsAtIso), SAO_PAULO_TZ),
          timeZone: SAO_PAULO_TZ,
        };
      }

      const res = await this.callCalendarApi(
        `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(externalEventId)}?conferenceDataVersion=1&sendUpdates=all`,
        { method: 'PATCH', body: JSON.stringify(body) },
      );

      if (!res.ok) {
        return {
          provider: 'google_meet',
          externalEventId,
          conferenceStatus: 'failure',
          meetUrl: null,
          errorMessage: `Erro ao atualizar evento no Google Calendar (${res.status}).`,
        };
      }

      const data = (await res.json()) as GoogleEventPayload;
      return this.parseConferencePayload(data);
    } catch (err: unknown) {
      return {
        provider: 'google_meet',
        externalEventId,
        conferenceStatus: 'failure',
        meetUrl: null,
        errorMessage: err instanceof Error ? err.message : 'Erro ao atualizar evento Google.',
      };
    }
  }

  async cancelConference(externalEventId: string): Promise<void> {
    try {
      await this.callCalendarApi(
        `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(externalEventId)}?sendUpdates=all`,
        { method: 'DELETE' },
      );
    } catch {
      // Do not block cancellation in DB if remote event was already removed
    }
  }
}
