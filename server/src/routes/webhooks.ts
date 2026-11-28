import { Router, type Request } from 'express';
import { z } from 'zod';
import type { DatabaseSync } from 'node:sqlite';
import { env } from '../config/env.js';
import { createSession, setSessionCookie } from '../middleware/auth.js';
import {
  applyPaymentStatusTransition,
  getGatewayAdapter,
} from '../services/payments/PaymentService.js';
import type { GatewayName } from '../services/payments/PaymentGateway.js';

type RawBodyRequest = Request & { rawBody?: Buffer };

const devConfirmSchema = z.object({
  paymentId: z.string().min(1),
  eventId: z.string().min(1).optional(),
  status: z.enum(['approved', 'refused', 'refunded', 'canceled']).default('approved'),
});

export function createWebhooksRouter(getDb: () => DatabaseSync): Router {
  const router = Router();

  // Development-only webhook simulator for end-to-end validation without live gateway secrets
  router.post('/dev-confirm', (req, res) => {
    if (env.isProd) {
      res.status(404).json({ error: 'Not found' });
      return;
    }

    const parsed = devConfirmSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Payload inválido.' });
      return;
    }

    const db = getDb();
    const result = applyPaymentStatusTransition({
      db,
      paymentId: parsed.data.paymentId,
      provider: 'dev_sandbox',
      eventId: parsed.data.eventId ?? `dev-${parsed.data.paymentId}-${parsed.data.status}`,
      eventType: `dev.${parsed.data.status}`,
      rawPayload: JSON.stringify(parsed.data),
      targetStatus: parsed.data.status,
      actorRole: 'dev_webhook',
      ipAddress: req.ip,
    });

    if (!result.ok) {
      res.status(404).json({ error: 'Pagamento não encontrado.' });
      return;
    }

    if (parsed.data.status === 'approved' && (!req.user || req.user.role === 'admin')) {
      const paymentRow = db
        .prepare('SELECT user_id FROM payments WHERE id = ? LIMIT 1')
        .get(parsed.data.paymentId) as { user_id: string } | undefined;
      if (paymentRow) {
        const session = createSession(db, paymentRow.user_id, req);
        setSessionCookie(res, session.rawToken, session.expiresAt);
      }
    }

    res.json({
      ok: true,
      deduplicated: result.deduplicated,
      enrollmentCreated: result.enrollmentCreated,
    });
  });

  router.post('/:provider', (req: RawBodyRequest, res) => {
    const providerParam = req.params.provider as GatewayName;
    if (!['efi', 'mercadopago', 'stripe'].includes(providerParam)) {
      res.status(404).json({ error: 'Provedor de pagamento desconhecido.' });
      return;
    }

    const adapter = getGatewayAdapter(providerParam);
    const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));

    const verification = adapter.verifyWebhook({
      headers: req.headers,
      rawBody,
      parsedBody: req.body,
    });

    if (!verification.verified) {
      res.status(401).json({
        error: verification.reason ?? 'Assinatura de webhook inválida ou não autorizada.',
      });
      return;
    }

    const db = getDb();
    const result = applyPaymentStatusTransition({
      db,
      provider: providerParam,
      providerPaymentId: verification.providerPaymentId,
      eventId: verification.eventId,
      eventType: verification.eventType,
      rawPayload: rawBody.toString('utf8'),
      targetStatus: verification.targetStatus,
      actorRole: `webhook:${providerParam}`,
      ipAddress: req.ip,
    });

    res.status(200).json({
      received: true,
      matchedPayment: result.ok,
      deduplicated: result.deduplicated,
      enrollmentCreated: result.enrollmentCreated,
    });
  });

  return router;
}
