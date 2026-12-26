import type { DbClient } from '../../db/connection.js';
import { env } from '../../config/env.js';
import { decryptSecret, encryptSecret, newId } from '../../utils/crypto.js';
import { addDaysIso, nowIso } from '../../utils/timezone.js';
import { recordAuditLog } from '../audit.js';
import { sendPurchaseApprovedEmail } from '../email/purchaseEmail.js';
import { createNotification, notifyAdminsPush } from '../notifications/NotificationService.js';
import {
  markCouponRedeemedForPayment,
  releaseCouponReservationForPayment,
} from './CouponService.js';
import { EfiAdapter } from './EfiAdapter.js';
import { MercadoPagoAdapter } from './MercadoPagoAdapter.js';
import { StripeAdapter } from './StripeAdapter.js';
import type {
  GatewayName,
  GatewayStatusInfo,
  NormalizedPaymentStatus,
  PaymentGatewayAdapter,
} from './PaymentGateway.js';

const adapters: Record<GatewayName, PaymentGatewayAdapter> = {
  efi: new EfiAdapter(),
  mercadopago: new MercadoPagoAdapter(),
  stripe: new StripeAdapter(),
};

export function getGatewayAdapter(name: GatewayName): PaymentGatewayAdapter {
  return adapters[name];
}

export function listGatewayStatuses(): GatewayStatusInfo[] {
  return [
    adapters.mercadopago.getStatus(),
    adapters.efi.getStatus(),
    adapters.stripe.getStatus(),
  ];
}

export function applyGatewayCredentialsToEnv(
  provider: GatewayName,
  creds: Record<string, string>,
  sandbox: boolean,
): void {
  if (provider === 'mercadopago') {
    if (creds.accessToken !== undefined) env.mercadoPagoAccessToken = creds.accessToken;
    if (creds.publicKey !== undefined) env.mercadoPagoPublicKey = creds.publicKey;
    if (creds.webhookSecret) env.mercadoPagoWebhookSecret = creds.webhookSecret;
  } else if (provider === 'efi') {
    env.efiSandbox = sandbox;
    if (creds.clientId !== undefined) env.efiClientId = creds.clientId;
    if (creds.clientSecret !== undefined) env.efiClientSecret = creds.clientSecret;
    if (creds.pixKey !== undefined) env.efiPixKey = creds.pixKey;
    if (creds.webhookHmacSecret !== undefined) env.efiWebhookHmacSecret = creds.webhookHmacSecret;
  } else if (provider === 'stripe') {
    if (creds.secretKey !== undefined) env.stripeSecretKey = creds.secretKey;
    if (creds.webhookSecret !== undefined) env.stripeWebhookSecret = creds.webhookSecret;
  }
}

export async function readStoredGatewayCredentials(
  db: DbClient,
  provider: GatewayName,
): Promise<{ enabled: boolean; sandbox: boolean; credentials: Record<string, string> }> {
  const row = await db.get<{ enabled: number; sandbox: number; credentials_enc: string }>(
    'SELECT enabled, sandbox, credentials_enc FROM payment_gateway_configs WHERE provider = ?',
    provider,
  );

  let credentials: Record<string, string> = {};
  if (row?.credentials_enc) {
    try {
      credentials = JSON.parse(decryptSecret(row.credentials_enc)) as Record<string, string>;
    } catch {
      credentials = {};
    }
  }

  return {
    enabled: row ? row.enabled === 1 : false,
    sandbox: row ? row.sandbox === 1 : false,
    credentials,
  };
}

export async function saveStoredGatewayConfig(
  db: DbClient,
  provider: GatewayName,
  input: { enabled: boolean; sandbox: boolean; credentials: Record<string, string> },
): Promise<void> {
  const enc = encryptSecret(JSON.stringify(input.credentials));
  await db.run(
    `INSERT INTO payment_gateway_configs (provider, enabled, sandbox, credentials_enc, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(provider) DO UPDATE SET
       enabled = excluded.enabled,
       sandbox = excluded.sandbox,
       credentials_enc = excluded.credentials_enc,
       updated_at = excluded.updated_at`,
    provider,
    input.enabled ? 1 : 0,
    input.sandbox ? 1 : 0,
    enc,
    nowIso(),
  );

  applyGatewayCredentialsToEnv(provider, input.credentials, input.sandbox);
}

export async function syncGatewayConfigsFromDb(db: DbClient): Promise<void> {
  const providers: GatewayName[] = ['mercadopago', 'efi', 'stripe'];
  for (const provider of providers) {
    const stored = await readStoredGatewayCredentials(db, provider);
    if (Object.keys(stored.credentials).length > 0) {
      applyGatewayCredentialsToEnv(provider, stored.credentials, stored.sandbox);
    }
  }
}

export interface ProcessPaymentStatusInput {
  db: DbClient;
  paymentId?: string;
  provider?: string;
  providerPaymentId?: string;
  eventId?: string;
  eventType?: string;
  rawPayload?: string;
  targetStatus: NormalizedPaymentStatus;
  actorId?: string | null;
  actorRole?: string | null;
  ipAddress?: string | null;
}

/**
 * Mercado Pago notices that must not touch a settled order: disputes under review or late
 * "pending" notices, other (e.g. declined) attempts for the same order, and any later notice
 * about an order already refunded here. Real refunds and chargebacks still go through.
 */
function isStaleMercadoPagoUpdate(
  payment: {
    status: NormalizedPaymentStatus;
    provider_payment_id: string | null;
    payment_method: string;
  },
  input: ProcessPaymentStatusInput,
): boolean {
  if (input.provider !== 'mercadopago') return false;
  if (payment.status === 'refunded') return true;
  if (
    payment.status === 'pending' &&
    payment.payment_method === 'credit_card' &&
    // Mercado Pago cancels the attempt when the bank confirmation is not completed in time
    (input.targetStatus === 'refused' || input.targetStatus === 'canceled')
  ) {
    return true; // One card was declined: the order stays open for another card until it expires
  }
  if (payment.status !== 'approved') return false;
  if (input.targetStatus === 'pending') return true;
  const paidId = payment.provider_payment_id ?? '';
  return (
    /^\d+$/.test(paidId) && Boolean(input.providerPaymentId) && input.providerPaymentId !== paidId
  );
}

/**
 * Idempotently transitions a payment and, ONLY upon first transition to 'approved',
 * unlocks product enrollment, updates client status, notifies member, and audits.
 */
export async function applyPaymentStatusTransition(input: ProcessPaymentStatusInput): Promise<{
  ok: boolean;
  deduplicated: boolean;
  paymentId: string | null;
  enrollmentCreated: boolean;
}> {
  // Serialize concurrent notices for the same payment so the guards below see the latest status
  const lockClause = input.db.kind === 'postgres' ? ' FOR UPDATE' : '';
  const result = await input.db.transaction(async (tx) => {
    if (input.provider && input.eventId) {
      const existingEvent = await tx.get(
        'SELECT id FROM webhook_events WHERE provider = ? AND event_id = ?',
        input.provider,
        input.eventId,
      );

      if (existingEvent) {
        return {
          ok: true,
          deduplicated: true,
          paymentId: null,
          enrollmentCreated: false,
        };
      }
    }

    const payment = input.paymentId
      ? await tx.get<{
          id: string;
          user_id: string;
          product_id: string;
          amount_cents: number;
          gateway: string;
          provider_payment_id: string | null;
          payment_method: string;
          coupon_id?: string | null;
          discount_cents?: number | null;
          custom_title?: string | null;
          status: NormalizedPaymentStatus;
        }>(`SELECT * FROM payments WHERE id = ?${lockClause}`, input.paymentId)
      : await tx.get<{
          id: string;
          user_id: string;
          product_id: string;
          amount_cents: number;
          gateway: string;
          provider_payment_id: string | null;
          payment_method: string;
          coupon_id?: string | null;
          discount_cents?: number | null;
          custom_title?: string | null;
          status: NormalizedPaymentStatus;
        }>(
          `SELECT * FROM payments WHERE provider_payment_id = ? LIMIT 1${lockClause}`,
          input.providerPaymentId ?? '',
        );

    if (!payment) {
      return { ok: false, deduplicated: false, paymentId: null, enrollmentCreated: false };
    }

    const now = nowIso();
    if (input.provider && input.eventId) {
      await tx.run(
        `INSERT INTO webhook_events (id, provider, event_id, provider_payment_id, event_type, payload_json, processed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        newId(),
        input.provider,
        input.eventId,
        input.providerPaymentId ?? payment.id,
        input.eventType ?? input.targetStatus,
        input.rawPayload ?? '{}',
        now,
      );
    }

    if (payment.status === input.targetStatus || isStaleMercadoPagoUpdate(payment, input)) {
      if (
        payment.status === 'pending' &&
        (input.targetStatus === 'refused' || input.targetStatus === 'canceled') &&
        input.providerPaymentId === payment.provider_payment_id
      ) {
        // The review ended in a refusal: release the order so another card can be tried
        await tx.run(
          'UPDATE payments SET provider_payment_id = ?, notes = ?, updated_at = ? WHERE id = ?',
          `pending-mercadopago-${payment.id.slice(0, 12)}`,
          'Cartão recusado após análise do Mercado Pago.',
          now,
          payment.id,
        );
      }
      return {
        ok: true,
        deduplicated: true,
        paymentId: payment.id,
        enrollmentCreated: false,
      };
    }

    const paidAt = input.targetStatus === 'approved' ? now : null;
    const refundedAt = input.targetStatus === 'refunded' ? now : null;

    await tx.run(
      `UPDATE payments
       SET status = ?,
           paid_at = COALESCE(?, paid_at),
           refunded_at = COALESCE(?, refunded_at),
           updated_at = ?
       WHERE id = ?`,
      input.targetStatus,
      paidAt,
      refundedAt,
      now,
      payment.id,
    );

    let enrollmentCreated = false;

    if (input.targetStatus === 'approved') {
      if (input.provider === 'mercadopago' && /^\d+$/.test(input.providerPaymentId ?? '')) {
        // Remember which attempt actually paid, so notices about other attempts are ignored
        await tx.run(
          'UPDATE payments SET provider_payment_id = ? WHERE id = ?',
          input.providerPaymentId,
          payment.id,
        );
      }
      const existingEnrollment = await tx.get<{ id: string; status: string }>(
        'SELECT id, status FROM enrollments WHERE payment_id = ? LIMIT 1',
        payment.id,
      );

      if (existingEnrollment && existingEnrollment.status !== 'active') {
        await tx.run(
          "UPDATE enrollments SET status = 'active', updated_at = ? WHERE id = ?",
          now,
          existingEnrollment.id,
        );
        await tx.run(
          "UPDATE users SET status = 'active', updated_at = ? WHERE id = ? AND status IN ('pending', 'canceled')",
          now,
          payment.user_id,
        );
        enrollmentCreated = true;
      } else if (!existingEnrollment) {
        const product = await tx.get<{
          id: string;
          name: string;
          individual_mentorships_count: number;
          group_mentorships_access: number;
          access_duration_days: number | null;
        }>('SELECT * FROM products WHERE id = ?', payment.product_id);

        if (product && product.id !== 'custom-link-avulso') {
          const prevEnroll = await tx.get<{
            id: string;
            status: string;
            expires_at: string | null;
          }>(
            `SELECT id, status, expires_at
             FROM enrollments
             WHERE user_id = ? AND product_id = ? AND status != 'revoked'
             ORDER BY granted_at DESC
             LIMIT 1`,
            payment.user_id,
            product.id,
          );

          if (prevEnroll && prevEnroll.status === 'active' && prevEnroll.expires_at && prevEnroll.expires_at <= now) {
            await tx.run(
              "UPDATE enrollments SET status = 'expired', updated_at = ? WHERE id = ?",
              now,
              prevEnroll.id,
            );
          }

          const durationBase =
            prevEnroll?.expires_at && prevEnroll.expires_at > now ? prevEnroll.expires_at : now;
          const expiresAt = product.access_duration_days
            ? addDaysIso(durationBase, product.access_duration_days)
            : null;

          await tx.run(
            `INSERT INTO enrollments (
              id, user_id, product_id, payment_id, source, status,
              individual_mentorships_granted, group_mentorships_access,
              granted_at, expires_at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, 'checkout', 'active', ?, ?, ?, ?, ?, ?)`,
            newId(),
            payment.user_id,
            product.id,
            payment.id,
            product.individual_mentorships_count,
            product.group_mentorships_access,
            now,
            expiresAt,
            now,
            now,
          );

          await tx.run(
            `UPDATE users SET status = 'active', updated_at = ?
             WHERE id = ? AND status IN ('pending', 'canceled')`,
            now,
            payment.user_id,
          );

          enrollmentCreated = true;

          await createNotification(tx, {
            userId: payment.user_id,
            type: 'payment_approved',
            title: 'Pagamento aprovado!',
            body: `Seu pagamento de ${product.name} foi confirmado com sucesso.`,
            linkUrl: '/app/perfil',
            metadata: { paymentId: payment.id },
          });

          await createNotification(tx, {
            userId: payment.user_id,
            type: 'access_granted',
            title: `Acesso liberado: ${product.name}`,
            body: 'Seus conteúdos e benefícios já estão disponíveis na área de membros.',
            linkUrl: '/app/conteudos',
            metadata: { productId: product.id },
          });
        }
      }
      await markCouponRedeemedForPayment(tx, payment, now);
    } else {
      await tx.run(
        `UPDATE enrollments SET status = 'revoked', updated_at = ?
         WHERE payment_id = ? AND status = 'active'`,
        now,
        payment.id,
      );
      if (input.targetStatus === 'canceled' || input.targetStatus === 'refused') {
        await releaseCouponReservationForPayment(tx, payment.id, now);
      }
    }

    await recordAuditLog(tx, {
      actorId: input.actorId ?? null,
      actorRole: input.actorRole ?? 'webhook',
      action: `payment.${input.targetStatus}`,
      entityType: 'payment',
      entityId: payment.id,
      summary: `Pagamento ${payment.id} atualizado para ${input.targetStatus} (${payment.gateway})`,
      metadata: {
        provider: input.provider ?? payment.gateway,
        enrollmentCreated,
      },
      ipAddress: input.ipAddress ?? null,
    });

    return {
      ok: true,
      deduplicated: false,
      paymentId: payment.id,
      enrollmentCreated,
    };
  });

  if (result.ok && !result.deduplicated && input.targetStatus === 'approved') {
    void notifyAdminsPush(input.db, {
      title: 'Novo pagamento aprovado!',
      body: `Pagamento confirmado (${input.provider ?? 'gateway'}). Acesse o financeiro para ver detalhes.`,
      url: '/studio-elo-7k9m/financeiro',
    }).catch(() => {});
    // Awaited because the serverless function may be frozen as soon as the response is sent
    if (result.paymentId) await sendPurchaseApprovedEmail(input.db, result.paymentId);
  }

  return result;
}

/** Mercado Pago may take up to 2 business days to review a card; only then a numeric ID is stored. */
const CARD_REVIEW_MAX_MS = 5 * 24 * 60 * 60_000;

export function isCardUnderReview(p: {
  payment_method: string;
  provider_payment_id: string | null;
  created_at: string;
}): boolean {
  return (
    p.payment_method === 'credit_card' &&
    /^\d+$/.test(p.provider_payment_id ?? '') &&
    Date.now() - new Date(p.created_at).getTime() < CARD_REVIEW_MAX_MS
  );
}

export const PENDING_PAYMENT_EXPIRY_MINUTES = 15;

/**
 * Automatically cancels online checkout payments that remain 'pending' past TTL (default 15 min)
 * and marks any pending-only customer without active enrollments/orders as 'canceled'.
 */
export async function expireStalePendingPayments(
  db: DbClient,
  ttlMinutes = PENDING_PAYMENT_EXPIRY_MINUTES,
): Promise<number> {
  const cutoffIso = new Date(Date.now() - ttlMinutes * 60_000).toISOString();
  const candidates = await db.all<{
    id: string;
    user_id: string;
    gateway: string;
    payment_method: string;
    provider_payment_id: string | null;
    created_at: string;
    notes: string | null;
  }>(
    `SELECT id, user_id, gateway, payment_method, provider_payment_id, created_at, notes
     FROM payments
     WHERE status = 'pending'
       AND gateway != 'manual'
       AND created_at <= ?`,
    cutoffIso,
  );

  const stale = candidates.filter((p) => !isCardUnderReview(p));
  if (stale.length === 0) return 0;

  const now = nowIso();
  const reasonNote = `Pedido cancelado automaticamente após ${ttlMinutes} min sem confirmação de pagamento.`;

  await db.transaction(async (tx) => {
    for (const row of stale) {
      const nextNotes = row.notes && row.notes.trim()
        ? row.notes.includes('Cancelado automaticamente') || row.notes.includes('cancelado automaticamente')
          ? row.notes
          : `${row.notes} | ${reasonNote}`
        : reasonNote;

      const updated = await tx.run(
        `UPDATE payments
         SET status = 'canceled', notes = ?, updated_at = ?
         WHERE id = ? AND status = 'pending'`,
        nextNotes,
        now,
        row.id,
      );

      if (updated.changes === 0) continue;

      await releaseCouponReservationForPayment(tx, row.id, now);

      const activeEnroll = await tx.get<{ cnt: number }>(
        "SELECT COUNT(*) AS cnt FROM enrollments WHERE user_id = ? AND status = 'active'",
        row.user_id,
      );
      const openOrPaidPayments = await tx.get<{ cnt: number }>(
        "SELECT COUNT(*) AS cnt FROM payments WHERE user_id = ? AND status IN ('pending', 'approved')",
        row.user_id,
      );

      if (
        Number(activeEnroll?.cnt ?? 0) === 0 &&
        Number(openOrPaidPayments?.cnt ?? 0) === 0
      ) {
        await tx.run(
          "UPDATE users SET status = 'canceled', updated_at = ? WHERE id = ? AND status = 'pending'",
          now,
          row.user_id,
        );
      }

      await recordAuditLog(tx, {
        actorId: null,
        actorRole: 'system',
        action: 'payment.expired_canceled',
        entityType: 'payment',
        entityId: row.id,
        summary: `Pedido ${row.id} (${row.gateway}) cancelado automaticamente após ${ttlMinutes} min pendente.`,
        metadata: { ttlMinutes, gateway: row.gateway },
        ipAddress: null,
      });
    }
  });

  return stale.length;
}
