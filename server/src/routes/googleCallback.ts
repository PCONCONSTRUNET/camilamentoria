import { Router } from 'express';
import type { DbClient } from '../db/connection.js';
import { env } from '../config/env.js';
import { GoogleCalendarMeetProvider } from '../services/conference/GoogleCalendarMeetProvider.js';
import { recordAuditLog } from '../services/audit.js';

export function createGoogleCallbackRouter(getDb: () => DbClient): Router {
  const router = Router();

  router.get('/callback', async (req, res) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const errParam = typeof req.query.error === 'string' ? req.query.error : '';

    if (errParam) {
      res.redirect(`${env.appUrl}/studio-elo-7k9m/configuracoes?google=error&reason=${encodeURIComponent(errParam)}`);
      return;
    }

    const verifiedState = GoogleCalendarMeetProvider.verifySignedState(state);
    if (!code || !verifiedState) {
      res.redirect(`${env.appUrl}/studio-elo-7k9m/configuracoes?google=error&reason=invalid_state`);
      return;
    }

    try {
      const db = getDb();
      const provider = new GoogleCalendarMeetProvider(db);
      const { googleEmail } = await provider.exchangeCodeAndConnect(verifiedState.uid, code);

      await recordAuditLog(db, {
        actorId: verifiedState.uid,
        actorRole: 'admin',
        action: 'integration.google.connected',
        entityType: 'integration',
        summary: `Conta Google conectada (${googleEmail ?? 'sem e-mail'})`,
        ipAddress: req.ip,
      });

      res.redirect(`${env.appUrl}/studio-elo-7k9m/configuracoes?google=connected`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'oauth_error';
      res.redirect(`${env.appUrl}/studio-elo-7k9m/configuracoes?google=error&reason=${encodeURIComponent(msg)}`);
    }
  });

  return router;
}
