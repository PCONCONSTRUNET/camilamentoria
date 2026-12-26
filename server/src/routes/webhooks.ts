import { Router, type Request } from 'express';
import { z } from 'zod';
import type { DbClient } from '../db/connection.js';
import { env } from '../config/env.js';
import { createSession, setSessionCookie } from '../middleware/auth.js';
import {
  applyPaymentStatusTransition,
  getGatewayAdapter,
} from '../services/payments/PaymentService.js';
import { MercadoPagoAdapter } from '../services/payments/MercadoPagoAdapter.js';
import { ensureFreshMercadoPagoToken } from '../services/payments/MercadoPagoOAuthService.js';
import type { GatewayName } from '../services/payments/PaymentGateway.js';

type RawBodyRequest = Request & { rawBody?: Buffer };

const devConfirmSchema = z.object({
  paymentId: z.string().min(1),
  eventId: z.string().min(1).optional(),
  status: z.enum(['approved', 'refused', 'refunded', 'canceled']).default('approved'),
});

export function createWebhooksRouter(getDb: () => DbClient): Router {
  const router = Router();

  router.post('/dev-confirm', async (req, res, next) => {
    try {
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
      const result = await applyPaymentStatusTransition({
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
        const paymentRow = await db.get<{ user_id: string }>(
          'SELECT user_id FROM payments WHERE id = ? LIMIT 1',
          parsed.data.paymentId,
        );
        if (paymentRow) {
          const session = await createSession(db, paymentRow.user_id, req);
          setSessionCookie(res, session.rawToken, session.expiresAt, 'member');
        }
      }

      res.json({
        ok: true,
        deduplicated: result.deduplicated,
        enrollmentCreated: result.enrollmentCreated,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:provider', async (req: RawBodyRequest, res, next) => {
    try {
      const providerParam = req.params.provider as GatewayName;
      if (!['efi', 'mercadopago', 'stripe'].includes(providerParam)) {
        res.status(404).json({ error: 'Provedor de pagamento desconhecido.' });
        return;
      }

      const adapter = getGatewayAdapter(providerParam);
      const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));

      const verification = adapter.verifyWebhook({
        headers: req.headers,
        query: req.query,
        rawBody,
        parsedBody: req.body,
      });

      if (!verification.verified) {
        res.status(401).json({
          error: verification.reason ?? 'Assinatura de webhook inválida ou não autorizada.',
        });
        return;
      }

      let resolvedPaymentId: string | undefined;
      let resolvedTargetStatus = verification.targetStatus;
      let resolvedProviderPaymentId = verification.providerPaymentId;

      const bodyWithStatus = req.body as { data?: { status?: string }; type?: string; action?: string };
      const isMercadoPagoPaymentNotice =
        providerParam === 'mercadopago' &&
        !bodyWithStatus?.data?.status &&
        (bodyWithStatus?.type === 'payment' ||
          String(bodyWithStatus?.action ?? '').startsWith('payment.') ||
          verification.providerPaymentId.length > 0);

      const db = getDb();
      if (isMercadoPagoPaymentNotice) {
        await ensureFreshMercadoPagoToken(db).catch(() => null);
      }
      if (isMercadoPagoPaymentNotice) {
        // The notice carries no status. Without the real one, answer 503 so Mercado Pago resends it
        // instead of acknowledging (and losing) an approval or guessing "pending".
        const retryLater = () =>
          res.status(503).json({ error: 'Status do pagamento indisponível no momento. Reenvie o aviso.' });

        if (!env.mercadoPagoAccessToken) {
          retryLater();
          return;
        }
        let details;
        try {
          details = await (adapter as MercadoPagoAdapter).fetchPaymentDetails(
            verification.providerPaymentId,
          );
        } catch (err) {
          console.error('[MP WEBHOOK] Falha ao consultar pagamento', err);
          retryLater();
          return;
        }
        if (!details) {
          const known = await db.get(
            'SELECT id FROM payments WHERE provider_payment_id = ? LIMIT 1',
            verification.providerPaymentId,
          );
          if (known) {
            retryLater();
            return;
          }
          res.status(200).json({
            received: true,
            matchedPayment: false,
            deduplicated: false,
            enrollmentCreated: false,
          });
          return;
        }
        resolvedTargetStatus = details.status;
        resolvedProviderPaymentId = details.providerPaymentId;
        if (details.externalReference) {
          resolvedPaymentId = details.externalReference;
        }
      }

      const result = await applyPaymentStatusTransition({
        db,
        paymentId: resolvedPaymentId,
        provider: providerParam,
        providerPaymentId: resolvedProviderPaymentId,
        eventId: `${verification.eventId}:${resolvedTargetStatus}`,
        eventType: verification.eventType,
        rawPayload: rawBody.toString('utf8'),
        targetStatus: resolvedTargetStatus,
        actorRole: `webhook:${providerParam}`,
        ipAddress: req.ip,
      });

      res.status(200).json({
        received: true,
        matchedPayment: result.ok,
        deduplicated: result.deduplicated,
        enrollmentCreated: result.enrollmentCreated,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
