import crypto from 'node:crypto';
import { env } from '../../config/env.js';
import { safeCompareHex } from '../../utils/crypto.js';
import type {
  CreateGatewayCheckoutInput,
  CreateGatewayCheckoutOutput,
  GatewayStatusInfo,
  NormalizedPaymentStatus,
  PaymentGatewayAdapter,
  VerifiedWebhookEvent,
} from './PaymentGateway.js';

export function normalizeMercadoPagoStatus(rawStatus: string | undefined): NormalizedPaymentStatus {
  switch ((rawStatus ?? '').toLowerCase()) {
    case 'approved':
    case 'authorized':
      return 'approved';
    case 'rejected':
    case 'charged_back':
      return 'refused';
    case 'refunded':
      return 'refunded';
    case 'cancelled':
      return 'canceled';
    default:
      return 'pending';
  }
}

/** Mercado Pago refused to create the charge; `detail` is its technical reason, for the admin. */
export class CardNotChargedError extends Error {
  readonly status = 422;
  constructor(
    message: string,
    readonly detail: string,
  ) {
    super(message);
  }
}

export class MercadoPagoAdapter implements PaymentGatewayAdapter {
  readonly name = 'mercadopago' as const;
  readonly label = 'Mercado Pago (Pix & Cartão)';
  readonly supportedMethods = ['pix', 'credit_card'] as const;

  getStatus(): GatewayStatusInfo {
    const missing: string[] = [];
    if (!env.mercadoPagoAccessToken) missing.push('MERCADOPAGO_ACCESS_TOKEN');
    const configured = missing.length === 0;
    const isTest = env.mercadoPagoAccessToken.startsWith('TEST-');

    return {
      name: this.name,
      label: this.label,
      configured,
      mode: configured ? (isTest ? 'sandbox' : 'production') : 'unconfigured',
      supportedMethods: [...this.supportedMethods],
      missingEnvVars: missing,
    };
  }

  async testConnection(): Promise<{
    ok: boolean;
    mode: 'sandbox' | 'production';
    accountId?: string;
    nickname?: string;
    email?: string;
    error?: string;
  }> {
    if (!env.mercadoPagoAccessToken) {
      return {
        ok: false,
        mode: 'sandbox',
        error: 'MERCADOPAGO_ACCESS_TOKEN não configurado.',
      };
    }

    const mode = env.mercadoPagoAccessToken.startsWith('TEST-') ? 'sandbox' : 'production';
    const res = await fetch('https://api.mercadopago.com/users/me', {
      headers: { Authorization: `Bearer ${env.mercadoPagoAccessToken}` },
    });

    if (!res.ok) {
      return {
        ok: false,
        mode,
        error: `Access Token rejeitado pelo Mercado Pago (HTTP ${res.status}).`,
      };
    }

    const data = (await res.json()) as {
      id?: number | string;
      nickname?: string;
      email?: string;
    };

    return {
      ok: true,
      mode,
      accountId: data.id ? String(data.id) : undefined,
      nickname: data.nickname,
      email: data.email,
    };
  }

  async createCheckout(input: CreateGatewayCheckoutInput): Promise<CreateGatewayCheckoutOutput> {
    if (!env.mercadoPagoAccessToken) {
      throw new Error(
        'Mercado Pago não configurado (MERCADOPAGO_ACCESS_TOKEN). Configure no .env ou em Gateways para gerar cobranças reais.',
      );
    }

    const isTest = env.mercadoPagoAccessToken.startsWith('TEST-');
    const notificationUrl = `${env.apiUrl}/api/webhooks/mercadopago`;
    const cleanCpf = (input.customerCpf ?? '').replace(/\D/g, '');
    const nameParts = input.customerName.trim().split(/\s+/);
    const firstName = nameParts[0] || input.customerName;
    const lastName = nameParts.slice(1).join(' ') || undefined;

    if (input.paymentMethod === 'pix') {
      const payer: Record<string, unknown> = {
        email: input.customerEmail,
        first_name: firstName,
        ...(lastName ? { last_name: lastName } : {}),
        ...(cleanCpf.length === 11
          ? { identification: { type: 'CPF', number: cleanCpf } }
          : {}),
      };
      const pixExpiresAt = new Date(Date.now() + 15 * 60_000 - 3 * 3600_000)
        .toISOString()
        .replace('Z', '-03:00');

      const res = await fetch('https://api.mercadopago.com/v1/payments', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.mercadoPagoAccessToken}`,
          'Content-Type': 'application/json',
          'X-Idempotency-Key': input.paymentId,
        },
        body: JSON.stringify({
          transaction_amount: Number((input.amountCents / 100).toFixed(2)),
          description: input.productName.slice(0, 200),
          payment_method_id: 'pix',
          external_reference: input.paymentId,
          notification_url: notificationUrl,
          date_of_expiration: pixExpiresAt,
          payer,
        }),
      });

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as {
          message?: string;
          cause?: Array<{ description?: string }>;
        };
        const detail = errBody.cause?.[0]?.description || errBody.message;
        throw new Error(
          detail
            ? `Erro ao gerar Pix Mercado Pago: ${detail}`
            : `Erro ao gerar Pix Mercado Pago (${res.status}).`,
        );
      }

      const data = (await res.json()) as {
        id: number;
        status?: string;
        point_of_interaction?: {
          transaction_data?: { qr_code?: string; qr_code_base64?: string };
        };
      };

      return {
        providerPaymentId: String(data.id),
        status: normalizeMercadoPagoStatus(data.status),
        pixCopyPaste: data.point_of_interaction?.transaction_data?.qr_code,
        pixQrCode: data.point_of_interaction?.transaction_data?.qr_code_base64,
      };
    }

    const prefRes = await fetch('https://api.mercadopago.com/checkout/preferences', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.mercadoPagoAccessToken}`,
        'Content-Type': 'application/json',
        'X-Idempotency-Key': `pref-${input.paymentId}`,
      },
      body: JSON.stringify({
        external_reference: input.paymentId,
        notification_url: notificationUrl,
        statement_descriptor: 'MENTORIA ELO',
        items: [
          {
            id: input.paymentId,
            title: input.productName.slice(0, 200),
            quantity: 1,
            currency_id: 'BRL',
            unit_price: Number((input.amountCents / 100).toFixed(2)),
          },
        ],
        payer: {
          email: input.customerEmail,
          name: firstName,
          surname: lastName,
          ...(cleanCpf.length === 11
            ? { identification: { type: 'CPF', number: cleanCpf } }
            : {}),
        },
        payment_methods: {
          excluded_payment_types: [{ id: 'ticket' }, { id: 'atm' }, { id: 'bank_transfer' }],
          installments: Math.max(1, Math.min(12, input.maxInstallments ?? 6)),
          ...(input.installments && input.installments > 1
            ? {
                default_installments: Math.max(
                  1,
                  Math.min(input.maxInstallments ?? 6, input.installments),
                ),
              }
            : {}),
        },
        back_urls: {
          success: input.successUrl,
          failure: input.cancelUrl,
          pending: input.successUrl,
        },
        auto_return: 'approved',
      }),
    });

    if (!prefRes.ok) {
      const errBody = (await prefRes.json().catch(() => ({}))) as {
        message?: string;
        cause?: Array<{ description?: string }>;
      };
      const detail = errBody.cause?.[0]?.description || errBody.message;
      throw new Error(
        detail
          ? `Erro ao criar checkout de cartão no Mercado Pago: ${detail}`
          : `Erro ao criar preferência Mercado Pago (${prefRes.status}).`,
      );
    }

    const pref = (await prefRes.json()) as {
      id: string;
      init_point?: string;
      sandbox_init_point?: string;
    };

    return {
      providerPaymentId: pref.id,
      status: 'pending',
      checkoutUrl: isTest ? (pref.sandbox_init_point || pref.init_point) : (pref.init_point || pref.sandbox_init_point),
    };
  }

  /** Process transparent card payment using a client-generated Mercado Pago card token. */
  async createTransparentCardPayment(input: {
    paymentId: string;
    amountCents: number;
    productName: string;
    token: string;
    paymentMethodId: string;
    /** Candidate issuers, tried in order and finally without one when Mercado Pago rejects them. */
    issuerIds?: string[];
    installments: number;
    customerName: string;
    customerEmail: string;
    customerCpf?: string;
    /** Device fingerprint from the Mercado Pago SDK; improves approval in their fraud analysis. */
    deviceId?: string;
    /** Debit cards may need the bank's own confirmation (3DS challenge). */
    debit?: boolean;
  }): Promise<{
    challenge?: { url: string; creq: string };
    providerPaymentId: string;
    status: NormalizedPaymentStatus;
    statusDetail?: string;
    cardLast4?: string;
    cardBrand?: string;
  }> {
    if (!env.mercadoPagoAccessToken) {
      throw new Error('Mercado Pago não configurado (MERCADOPAGO_ACCESS_TOKEN).');
    }

    const cleanCpf = (input.customerCpf ?? '').replace(/\D/g, '');
    const nameParts = input.customerName.trim().split(/\s+/);
    const firstName = nameParts[0] || input.customerName;
    const lastName = nameParts.slice(1).join(' ') || undefined;
    const notificationUrl = `${env.apiUrl}/api/webhooks/mercadopago`;

    const send = (issuerId: string | undefined, attempt: number) => fetch('https://api.mercadopago.com/v1/payments', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.mercadoPagoAccessToken}`,
        'Content-Type': 'application/json',
        ...(input.deviceId ? { 'X-meli-session-id': input.deviceId } : {}),
        'X-Idempotency-Key': `card-${input.paymentId}-${input.token.slice(0, 8)}${attempt > 0 ? `-${attempt}` : ''}`,
      },
      body: JSON.stringify({
        transaction_amount: Number((input.amountCents / 100).toFixed(2)),
        token: input.token,
        ...(input.debit ? { three_d_secure_mode: 'optional', capture: true, binary_mode: false } : {}),
        additional_info: {
          items: [
            {
              id: input.paymentId,
              title: input.productName.slice(0, 200),
              category_id: 'services',
              quantity: 1,
              unit_price: Number((input.amountCents / 100).toFixed(2)),
            },
          ],
          payer: { first_name: firstName, ...(lastName ? { last_name: lastName } : {}) },
        },
        description: input.productName.slice(0, 200),
        installments: input.installments,
        payment_method_id: input.paymentMethodId,
        ...(issuerId ? { issuer_id: Number(issuerId) || issuerId } : {}),
        external_reference: input.paymentId,
        notification_url: notificationUrl,
        statement_descriptor: 'MENTORIA ELO',
        payer: {
          email: input.customerEmail,
          first_name: firstName,
          ...(lastName ? { last_name: lastName } : {}),
          ...(cleanCpf.length === 11
            ? { identification: { type: 'CPF', number: cleanCpf } }
            : {}),
        },
      }),
    });

    // A 4xx here means no charge was created, so trying the next issuer cannot charge twice
    const candidates = [...(input.issuerIds ?? []), undefined];
    const failures: string[] = [];
    let res!: Response;
    for (const [attempt, issuerId] of candidates.entries()) {
      res = await send(issuerId, attempt);
      if (res.ok) break;
      const errBody = (await res.json().catch(() => ({}))) as {
        message?: string;
        cause?: Array<{ code?: string | number; description?: string }>;
      };
      const cause = Array.isArray(errBody.cause) ? errBody.cause[0] : undefined;
      const detail = cause?.description || errBody.message || 'sem detalhe';
      failures.push(`${cause?.code ?? res.status}: ${detail}`);
      const issuerProblem = res.status < 500 && /issuer|\bbin\b/i.test(detail);
      if (!issuerProblem) break;
    }

    if (!res.ok) {
      const detail = [...new Set(failures)].join(' | ').slice(0, 400);
      console.error('[MP CARD] Cobrança não criada', res.status, detail);
      throw new CardNotChargedError(
        res.status >= 500
          ? 'O Mercado Pago está instável no momento. Aguarde um instante e tente de novo, ou pague com Pix.'
          : /\b(10102|10111):/.test(detail)
            ? input.debit
              ? 'O Mercado Pago não aceita este cartão no débito online. Pague com Pix ou use um cartão de crédito.'
              : 'O Mercado Pago não aceita este cartão para compras no crédito. Use outro cartão de crédito ou pague com Pix.'
            : 'O Mercado Pago não aceitou este cartão. Confira número, validade, CVV e CPF do titular, use outro cartão ou pague com Pix.',
        detail,
      );
    }

    const data = (await res.json()) as {
      id: number | string;
      status?: string;
      status_detail?: string;
      payment_method_id?: string;
      card?: { last_four_digits?: string };
      three_ds_info?: { external_resource_url?: string; creq?: string };
    };
    const threeDs = data.three_ds_info;

    return {
      ...(data.status_detail === 'pending_challenge' &&
      threeDs?.creq &&
      threeDs.external_resource_url?.startsWith('https://')
        ? { challenge: { url: threeDs.external_resource_url, creq: threeDs.creq } }
        : {}),
      providerPaymentId: String(data.id),
      status: normalizeMercadoPagoStatus(data.status),
      statusDetail: data.status_detail,
      cardLast4: data.card?.last_four_digits,
      cardBrand: data.payment_method_id ?? input.paymentMethodId,
    };
  }

  /** Debit cards active for this seller account; the list differs from account to account. */
  async listActiveDebitMethods(): Promise<Array<{ id: string; name: string }>> {
    if (!env.mercadoPagoAccessToken) return [];
    const res = await fetch('https://api.mercadopago.com/v1/payment_methods', {
      headers: { Authorization: `Bearer ${env.mercadoPagoAccessToken}` },
    });
    if (!res.ok) throw new Error(`Falha ao listar meios de pagamento (${res.status}).`);
    const methods = (await res.json()) as Array<{
      id: string;
      name: string;
      status?: string;
      payment_type_id?: string;
    }>;
    return methods
      .filter((m) => m.payment_type_id === 'debit_card' && m.status === 'active')
      .map((m) => ({ id: m.id, name: m.name }));
  }

  /** Returns null when the payment does not exist; throws when Mercado Pago could not be consulted. */
  async fetchPaymentDetails(mpPaymentId: string): Promise<{
    providerPaymentId: string;
    externalReference: string | null;
    status: NormalizedPaymentStatus;
  } | null> {
    if (!env.mercadoPagoAccessToken || !mpPaymentId) return null;

    const res = await fetch(
      `https://api.mercadopago.com/v1/payments/${encodeURIComponent(mpPaymentId)}`,
      {
        headers: { Authorization: `Bearer ${env.mercadoPagoAccessToken}` },
      },
    );
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Falha ao consultar pagamento no Mercado Pago (${res.status}).`);

    const data = (await res.json()) as {
      id?: number | string;
      status?: string;
      external_reference?: string | null;
    };

    return {
      providerPaymentId: String(data.id ?? mpPaymentId),
      externalReference: data.external_reference ?? null,
      status: normalizeMercadoPagoStatus(data.status),
    };
  }

  async findLatestPaymentByExternalReference(externalRef: string): Promise<{
    providerPaymentId: string;
    externalReference: string | null;
    status: NormalizedPaymentStatus;
  } | null> {
    if (!env.mercadoPagoAccessToken || !externalRef) return null;

    const res = await fetch(
      `https://api.mercadopago.com/v1/payments/search?external_reference=${encodeURIComponent(externalRef)}&sort=date_created&criteria=desc&limit=1`,
      {
        headers: { Authorization: `Bearer ${env.mercadoPagoAccessToken}` },
      },
    );
    if (!res.ok) return null;

    const data = (await res.json()) as {
      results?: Array<{
        id?: number | string;
        status?: string;
        external_reference?: string | null;
      }>;
    };
    const item = data.results?.[0];
    if (!item?.id) return null;

    return {
      providerPaymentId: String(item.id),
      externalReference: item.external_reference ?? externalRef,
      status: normalizeMercadoPagoStatus(item.status),
    };
  }

  verifyWebhook(args: {
    headers: Record<string, string | string[] | undefined>;
    query?: Record<string, unknown>;
    rawBody: Buffer;
    parsedBody: unknown;
  }): VerifiedWebhookEvent {
    const secret = env.mercadoPagoWebhookSecret;
    if (!secret) {
      return {
        verified: false,
        eventId: '',
        providerPaymentId: '',
        targetStatus: 'pending',
        eventType: 'mercadopago_webhook',
        reason: 'MERCADOPAGO_WEBHOOK_SECRET não configurado.',
      };
    }

    const xSig = String(args.headers['x-signature'] ?? '');
    const xReqId = String(args.headers['x-request-id'] ?? '');
    const body = args.parsedBody as {
      id?: string | number;
      type?: string;
      action?: string;
      data?: { id?: string | number; status?: string };
    };

    const queryDataId = args.query?.['data.id'];
    const dataId = String(queryDataId ?? body?.data?.id ?? '').trim();
    const parts = Object.fromEntries(
      xSig.split(',').map((p) => {
        const [k, v] = p.trim().split('=');
        return [k, v];
      }),
    );

    if (!parts.ts || !parts.v1 || !dataId) {
      return {
        verified: false,
        eventId: '',
        providerPaymentId: '',
        targetStatus: 'pending',
        eventType: 'mercadopago_webhook',
        reason: 'Cabeçalho x-signature ou payload inválido.',
      };
    }

    const manifestLower = `id:${dataId.toLowerCase()};request-id:${xReqId};ts:${parts.ts};`;
    const manifestRaw = `id:${dataId};request-id:${xReqId};ts:${parts.ts};`;
    const expectedLower = crypto.createHmac('sha256', secret).update(manifestLower).digest('hex');
    const expectedRaw = crypto.createHmac('sha256', secret).update(manifestRaw).digest('hex');

    if (!safeCompareHex(parts.v1, expectedLower) && !safeCompareHex(parts.v1, expectedRaw)) {
      return {
        verified: false,
        eventId: '',
        providerPaymentId: '',
        targetStatus: 'pending',
        eventType: 'mercadopago_webhook',
        reason: 'Assinatura HMAC Mercado Pago inválida.',
      };
    }

    let targetStatus: NormalizedPaymentStatus = 'pending';
    if (body?.data?.status) {
      targetStatus = normalizeMercadoPagoStatus(body.data.status);
    }

    return {
      verified: true,
      eventId: String(body?.id ?? `${dataId}:${body?.action ?? 'event'}`),
      providerPaymentId: dataId,
      targetStatus,
      eventType: body?.action ?? body?.type ?? 'payment',
    };
  }
}
