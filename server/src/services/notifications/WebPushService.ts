import webPush from 'web-push';
import type { DbExecutor } from '../../db/connection.js';
import { env } from '../../config/env.js';
import { isOneSignalConfigured, sendOneSignalPush } from './OneSignalService.js';

let generatedDevKeys: { publicKey: string; privateKey: string } | null = null;

function getVapidKeys(): { publicKey: string; privateKey: string } | null {
  if (env.vapidPublicKey && env.vapidPrivateKey) {
    return { publicKey: env.vapidPublicKey, privateKey: env.vapidPrivateKey };
  }
  if (!env.isProd) {
    if (!generatedDevKeys) {
      generatedDevKeys = webPush.generateVAPIDKeys();
    }
    return generatedDevKeys;
  }
  return null;
}

export function getPublicVapidKey(): { publicKey: string | null; configured: boolean } {
  const keys = getVapidKeys();
  return {
    publicKey: keys?.publicKey ?? null,
    configured: Boolean(env.vapidPublicKey && env.vapidPrivateKey),
  };
}

export async function dispatchPushToUser(
  db: DbExecutor,
  userId: string,
  payload: { title: string; body: string; url?: string },
): Promise<void> {
  if (isOneSignalConfigured()) {
    await sendOneSignalPush({
      externalUserIds: [userId],
      title: payload.title,
      body: payload.body,
      url: payload.url ?? '/app',
    });
  }

  const keys = getVapidKeys();
  if (!keys) return;

  webPush.setVapidDetails(env.vapidSubject, keys.publicKey, keys.privateKey);

  const subs = await db.all<{ id: string; endpoint: string; p256dh: string; auth: string }>(
    'SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?',
    userId,
  );

  if (subs.length === 0) return;

  const message = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.url ?? '/app',
  });

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webPush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          message,
        );
      } catch (err: unknown) {
        const statusCode = (err as { statusCode?: number })?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          await db.run('DELETE FROM push_subscriptions WHERE id = ?', sub.id);
        }
      }
    }),
  );
}
