import { Router } from 'express';
import type { DbClient } from '../db/connection.js';
import { env } from '../config/env.js';
import { recordAuditLog } from '../services/audit.js';
import {
  exchangeMercadoPagoCodeAndConnect,
  verifyMercadoPagoSignedState,
} from '../services/payments/MercadoPagoOAuthService.js';

function resolveClientOrigin(redirectUri?: string): string {
  if (env.appUrl && !env.appUrl.includes('localhost')) {
    return env.appUrl.replace(/\/+$/, '');
  }
  if (redirectUri) {
    try {
      const origin = new URL(redirectUri).origin;
      if (!origin.includes('localhost:3001')) {
        return origin;
      }
    } catch {
      // Fallback below
    }
  }
  return env.appUrl.replace(/\/+$/, '');
}

export function createMercadoPagoCallbackRouter(getDb: () => DbClient): Router {
  const router = Router();

  router.get('/callback', async (req, res) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const errParam =
      typeof req.query.error_description === 'string'
        ? req.query.error_description
        : typeof req.query.error === 'string'
          ? req.query.error
          : '';

    const verified = state ? verifyMercadoPagoSignedState(state) : null;
    const baseUrl = resolveClientOrigin(verified?.redirectUri);

    if (errParam) {
      res.redirect(
        `${baseUrl}/studio-elo-7k9m/gateways?mp=error&reason=${encodeURIComponent(errParam)}`,
      );
      return;
    }

    if (!code || !verified) {
      res.redirect(`${baseUrl}/studio-elo-7k9m/gateways?mp=error&reason=invalid_state`);
      return;
    }

    try {
      const db = getDb();
      const connected = await exchangeMercadoPagoCodeAndConnect(db, {
        adminUserId: verified.uid,
        code,
        redirectUri: verified.redirectUri,
        codeVerifier: verified.codeVerifier,
      });

      await recordAuditLog(db, {
        actorId: verified.uid,
        actorRole: 'admin',
        action: 'integration.mercadopago.connected',
        entityType: 'gateway',
        entityId: 'mercadopago',
        summary: `Mercado Pago conectado via OAuth (${connected.email || connected.nickname || connected.userId || 'conta verificada'})`,
        metadata: {
          userId: connected.userId,
          liveMode: connected.liveMode,
        },
        ipAddress: req.ip,
      });

      res.redirect(`${baseUrl}/studio-elo-7k9m/gateways?mp=connected`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'oauth_error';
      res.redirect(`${baseUrl}/studio-elo-7k9m/gateways?mp=error&reason=${encodeURIComponent(msg)}`);
    }
  });

  return router;
}
