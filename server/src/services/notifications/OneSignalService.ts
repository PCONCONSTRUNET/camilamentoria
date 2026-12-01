import { env } from '../../config/env.js';

export interface OneSignalPushPayload {
  externalUserIds: string[];
  title: string;
  body: string;
  url?: string;
  data?: Record<string, unknown>;
}

export interface OneSignalPushResult {
  sent: boolean;
  id?: string;
  recipients?: number;
  error?: string;
}

export function isOneSignalConfigured(): boolean {
  return Boolean(env.oneSignalAppId && env.oneSignalRestApiKey);
}

function resolveAbsoluteUrl(url?: string): string {
  const base = env.appUrl.replace(/\/+$/, '');
  const path = url && url.trim() ? url.trim() : '/app';
  if (/^https?:\/\//i.test(path)) return path;
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

/**
 * Dispatches a push notification through OneSignal REST API targeting
 * logged-in users by their canonical `external_id` (user.id).
 */
export async function sendOneSignalPush(
  payload: OneSignalPushPayload,
): Promise<OneSignalPushResult> {
  if (!isOneSignalConfigured()) {
    return { sent: false, error: 'OneSignal não configurado.' };
  }

  const externalIds = Array.from(
    new Set(payload.externalUserIds.map((id) => id.trim()).filter(Boolean)),
  );
  if (externalIds.length === 0) {
    return { sent: false, error: 'Nenhum destinatário informado.' };
  }

  try {
    const res = await fetch('https://api.onesignal.com/notifications?c=push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Basic ${env.oneSignalRestApiKey}`,
      },
      body: JSON.stringify({
        app_id: env.oneSignalAppId,
        target_channel: 'push',
        include_aliases: {
          external_id: externalIds,
        },
        headings: {
          pt: payload.title,
          en: payload.title,
        },
        contents: {
          pt: payload.body,
          en: payload.body,
        },
        url: resolveAbsoluteUrl(payload.url),
        data: {
          url: payload.url ?? '/app',
          ...(payload.data ?? {}),
        },
      }),
    });

    const json = (await res.json().catch(() => ({}))) as {
      id?: string;
      recipients?: number;
      errors?: unknown;
    };

    if (!res.ok) {
      const errMsg = `OneSignal HTTP ${res.status}`;
      if (env.nodeEnv !== 'test') {
        console.warn('[ONESIGNAL PUSH ERROR]', errMsg, json.errors ?? json);
      }
      return { sent: false, error: errMsg };
    }

    return {
      sent: true,
      id: json.id,
      recipients: typeof json.recipients === 'number' ? json.recipients : undefined,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Falha de rede no OneSignal.';
    if (env.nodeEnv !== 'test') {
      console.warn('[ONESIGNAL PUSH ERROR]', errMsg);
    }
    return { sent: false, error: errMsg };
  }
}
