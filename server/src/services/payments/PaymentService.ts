import type { DatabaseSync } from 'node:sqlite';
import { env } from '../../config/env.js';
import { withTransaction } from '../../db/connection.js';
import { decryptSecret, encryptSecret, newId } from '../../utils/crypto.js';
import { addDaysIso, nowIso } from '../../utils/timezone.js';
import { recordAuditLog } from '../audit.js';
import { createNotification } from '../notifications/NotificationService.js';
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
    if (creds.webhookSecret !== undefined) env.mercadoPagoWebhookSecret = creds.webhookSecret;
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

export function readStoredGatewayCredentials(
  db: DatabaseSync,
  provider: GatewayName,
): { enabled: boolean; sandbox: boolean; credentials: Record<string, string> } {
  const row = db
    .prepare(
      'SELECT enabled, sandbox, credentials_enc FROM payment_gateway_configs WHERE provider = ?',
    )
    .get(provider) as { enabled: number; sandbox: number; credentials_enc: string } | undefined;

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
    sandbox: row ? row.sandbox === 1 : true,
    credentials,
  };
}

export function saveStoredGatewayConfig(
  db: DatabaseSync,
  provider: GatewayName,
  input: { enabled: boolean; sandbox: boolean; credentials: Record<string, string> },
): void {
  const enc = encryptSecret(JSON.stringify(input.credentials));
  db.prepare(
    `INSERT INTO payment_gateway_configs (provider, enabled, sandbox, credentials_enc, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(provider) DO UPDATE SET
       enabled = excluded.enabled,
       sandbox = excluded.sandbox,
       credentials_enc = excluded.credentials_enc,
       updated_at = excluded.updated_at`,
  ).run(provider, input.enabled ? 1 : 0, input.sandbox ? 1 : 0, enc, nowIso());

  applyGatewayCredentialsToEnv(provider, input.credentials, input.sandbox);
}

export function syncGatewayConfigsFromDb(db: DatabaseSync): void {
  const providers: GatewayName[] = ['mercadopago', 'efi', 'stripe'];
  for (const provider of providers) {
    const stored = readStoredGatewayCredentials(db, provider);
    if (Object.keys(stored.credentials).length > 0) {
      applyGatewayCredentialsToEnv(provider, stored.credentials, stored.sandbox);
    }
  }
}

export interface ProcessPaymentStatusInput {
  db: DatabaseSync;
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
 * Idempotently transitions a payment and, ONLY upon first transition to 'approved',
 * unlocks product enrollment, updates client status, notifies member, and audits.
 */
export function applyPaymentStatusTransition(input: ProcessPaymentStatusInput): {
  ok: boolean;
  deduplicated: boolean;
  paymentId: string | null;
  enrollmentCreated: boolean;
} {
  return withTransaction(input.db, () => {
    if (input.provider && input.eventId) {
      const existingEvent = input.db
        .prepare('SELECT id FROM webhook_events WHERE provider = ? AND event_id = ?')
        .get(input.provider, input.eventId);

      if (existingEvent) {
        return {
          ok: true,
          deduplicated: true,
          paymentId: null,
          enrollmentCreated: false,
        };
      }
    }

    const payment = (
      input.paymentId
        ? input.db.prepare('SELECT * FROM payments WHERE id = ?').get(input.paymentId)
        : input.db
            .prepare('SELECT * FROM payments WHERE provider_payment_id = ? LIMIT 1')
            .get(input.providerPaymentId ?? '')
    ) as
      | {
          id: string;
          user_id: string;
          product_id: string;
          amount_cents: number;
          gateway: string;
          status: NormalizedPaymentStatus;
        }
      | undefined;

    if (!payment) {
      return { ok: false, deduplicated: false, paymentId: null, enrollmentCreated: false };
    }

    const now = nowIso();
    if (input.provider && input.eventId) {
      input.db
        .prepare(
          `INSERT INTO webhook_events (id, provider, event_id, provider_payment_id, event_type, payload_json, processed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          newId(),
          input.provider,
          input.eventId,
          input.providerPaymentId ?? payment.id,
          input.eventType ?? input.targetStatus,
          input.rawPayload ?? '{}',
          now,
        );
    }

    // Never re-process an already identical terminal status
    if (payment.status === input.targetStatus) {
      return {
        ok: true,
        deduplicated: true,
        paymentId: payment.id,
        enrollmentCreated: false,
      };
    }

    const paidAt = input.targetStatus === 'approved' ? now : null;
    const refundedAt = input.targetStatus === 'refunded' ? now : null;

    input.db
      .prepare(
        `UPDATE payments
         SET status = ?,
             paid_at = COALESCE(?, paid_at),
             refunded_at = COALESCE(?, refunded_at),
             updated_at = ?
         WHERE id = ?`,
      )
      .run(input.targetStatus, paidAt, refundedAt, now, payment.id);

    let enrollmentCreated = false;

    if (input.targetStatus === 'approved') {
      const existingEnrollment = input.db
        .prepare('SELECT id, status FROM enrollments WHERE payment_id = ? LIMIT 1')
        .get(payment.id) as { id: string; status: string } | undefined;

      if (existingEnrollment && existingEnrollment.status !== 'active') {
        input.db
          .prepare("UPDATE enrollments SET status = 'active', updated_at = ? WHERE id = ?")
          .run(now, existingEnrollment.id);
        input.db
          .prepare(
            "UPDATE users SET status = 'active', updated_at = ? WHERE id = ? AND status = 'pending'",
          )
          .run(now, payment.user_id);
        enrollmentCreated = true;
      } else if (!existingEnrollment) {
        const product = input.db
          .prepare('SELECT * FROM products WHERE id = ?')
          .get(payment.product_id) as
          | {
              id: string;
              name: string;
              individual_mentorships_count: number;
              group_mentorships_access: number;
              access_duration_days: number | null;
            }
          | undefined;

        if (product) {
          const expiresAt = product.access_duration_days
            ? addDaysIso(now, product.access_duration_days)
            : null;

          input.db
            .prepare(
              `INSERT INTO enrollments (
                id, user_id, product_id, payment_id, source, status,
                individual_mentorships_granted, group_mentorships_access,
                granted_at, expires_at, created_at, updated_at
              ) VALUES (?, ?, ?, ?, 'checkout', 'active', ?, ?, ?, ?, ?, ?)`,
            )
            .run(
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

          // Activate member if previously pending
          input.db
            .prepare(
              `UPDATE users SET status = 'active', updated_at = ?
               WHERE id = ? AND status = 'pending'`,
            )
            .run(now, payment.user_id);

          enrollmentCreated = true;

          createNotification(input.db, {
            userId: payment.user_id,
            type: 'payment_approved',
            title: 'Pagamento aprovado!',
            body: `Seu pagamento de ${product.name} foi confirmado com sucesso.`,
            linkUrl: '/app/perfil',
            metadata: { paymentId: payment.id },
          });

          createNotification(input.db, {
            userId: payment.user_id,
            type: 'access_granted',
            title: `Acesso liberado: ${product.name}`,
            body: 'Seus conteúdos e benefícios já estão disponíveis na área de membros.',
            linkUrl: '/app/conteudos',
            metadata: { productId: product.id },
          });
        }
      }
    } else {
      input.db
        .prepare(
          `UPDATE enrollments SET status = 'revoked', updated_at = ?
           WHERE payment_id = ? AND status = 'active'`,
        )
        .run(now, payment.id);
    }

    recordAuditLog(input.db, {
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
}
