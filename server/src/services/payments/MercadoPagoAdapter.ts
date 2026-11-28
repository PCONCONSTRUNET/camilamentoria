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

  async createCheckout(input: CreateGatewayCheckoutInput): Promise<CreateGatewayCheckoutOutput> {
    if (!env.mercadoPagoAccessToken) {
      throw new Error(
        'Mercado Pago não configurado (MERCADOPAGO_ACCESS_TOKEN). Configure no .env para gerar cobranças reais.',
      );
    }

    if (input.paymentMethod === 'pix') {
      const res = await fetch('https://api.mercadopago.com/v1/payments', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.mercadoPagoAccessToken}`,
          'Content-Type': 'application/json',
          'X-Idempotency-Key': input.paymentId,
        },
        body: JSON.stringify({
          transaction_amount: Number((input.amountCents / 100).toFixed(2)),
          description: input.productName,
          payment_method_id: 'pix',
          external_reference: input.paymentId,
          payer: {
            email: input.customerEmail,
            first_name: input.customerName.split(' ')[0] ?? input.customerName,
          },
        }),
      });

      if (!res.ok) {
        throw new Error(`Erro ao gerar Pix Mercado Pago (${res.status}).`);
      }

      const data = (await res.json()) as {
        id: number;
        point_of_interaction?: {
          transaction_data?: { qr_code?: string; qr_code_base64?: string };
        };
      };

      return {
        providerPaymentId: String(data.id),
        status: 'pending',
        pixCopyPaste: data.point_of_interaction?.transaction_data?.qr_code,
        pixQrCode: data.point_of_interaction?.transaction_data?.qr_code_base64,
      };
    }

    const prefRes = await fetch('https://api.mercadopago.com/checkout/preferences', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.mercadoPagoAccessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        external_reference: input.paymentId,
        items: [
          {
            title: input.productName,
            quantity: 1,
            currency_id: 'BRL',
            unit_price: Number((input.amountCents / 100).toFixed(2)),
          },
        ],
        payer: { email: input.customerEmail, name: input.customerName },
        back_urls: {
          success: input.successUrl,
          failure: input.cancelUrl,
          pending: input.successUrl,
        },
        auto_return: 'approved',
      }),
    });

    if (!prefRes.ok) {
      throw new Error(`Erro ao criar preferência Mercado Pago (${prefRes.status}).`);
    }

    const pref = (await prefRes.json()) as { id: string; init_point?: string };
    return {
      providerPaymentId: pref.id,
      status: 'pending',
      checkoutUrl: pref.init_point,
    };
  }

  verifyWebhook(args: {
    headers: Record<string, string | string[] | undefined>;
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

    const dataId = String(body?.data?.id ?? '');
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

    const manifest = `id:${dataId};request-id:${xReqId};ts:${parts.ts};`;
    const expected = crypto.createHmac('sha256', secret).update(manifest).digest('hex');

    if (!safeCompareHex(parts.v1, expected)) {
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
    if (body.action === 'payment.updated' || body.type === 'payment') {
      const s = body.data?.status;
      if (s === 'approved') targetStatus = 'approved';
      else if (s === 'rejected') targetStatus = 'refused';
      else if (s === 'refunded') targetStatus = 'refunded';
      else if (s === 'cancelled') targetStatus = 'canceled';
    }

    return {
      verified: true,
      eventId: String(body.id ?? `${dataId}:${body.action ?? 'event'}`),
      providerPaymentId: dataId,
      targetStatus,
      eventType: body.action ?? body.type ?? 'payment',
    };
  }
}
