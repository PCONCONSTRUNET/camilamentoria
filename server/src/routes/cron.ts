import crypto from 'node:crypto';
import { Router, type Request, type Response, type NextFunction } from 'express';
import { env } from '../config/env.js';
import type { DbClient } from '../db/connection.js';
import { runReminderSweep } from '../services/notifications/NotificationService.js';
import { expireStalePendingPayments } from '../services/payments/PaymentService.js';
import { nowIso } from '../utils/timezone.js';

function isCronAuthorized(req: Request): boolean {
  const expected = (process.env.CRON_SECRET ?? env.cronSecret ?? '').trim();
  if (!expected) return false;

  const authHeader = String(req.headers.authorization ?? '').trim();
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';
  const customHeader = String(req.headers['x-cron-secret'] ?? '').trim();
  const provided = bearerToken || customHeader;
  if (!provided) return false;

  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** Dedicated scheduled sweep endpoint (reminders, subscription expiry, stale orders). */
export function createCronRouter(getDb: () => DbClient): Router {
  const router = Router();

  const handleSweep = async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!isCronAuthorized(req)) {
        res.status(401).json({ error: 'Não autorizado para executar varredura agendada.' });
        return;
      }

      const db = getDb();
      const [remindersSent, expiredOrdersCanceled] = await Promise.all([
        runReminderSweep(db),
        expireStalePendingPayments(db),
      ]);

      res.json({
        ok: true,
        remindersSent,
        expiredOrdersCanceled,
        ranAt: nowIso(),
      });
    } catch (err) {
      next(err);
    }
  };

  router.get('/sweep', handleSweep);
  router.post('/sweep', handleSweep);

  return router;
}
