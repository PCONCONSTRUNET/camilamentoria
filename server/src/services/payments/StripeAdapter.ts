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

export class StripeAdapter implements PaymentGatewayAdapter {
  readonly name = 'stripe' as const;
  readonly label = 'Stripe (Cartão de Crédito)';
  readonly supportedMethods = ['credit_card'] as const;

  getStatus(): GatewayStatusInfo {
    const missing: string[] = [];
    if (!env.stripeSecretKey) missing.push('STRIPE_SECRET_KEY');
    const configured = missing.length === 0;
    const isTest = env.stripeSecretKey.startsWith('sk_test_');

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
    if (!env.stripeSecretKey) {
      throw new Error(
        'Stripe não configurada (STRIPE_SECRET_KEY). Configure as credenciais para criar sessões reais.',
      );
    }

    const params = new URLSearchParams({
      mode: 'payment',
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      customer_email: input.customerEmail,
      client_reference_id: input.paymentId,
      'line_items[0][price_data][currency]': input.currency.toLowerCase(),
      'line_items[0][price_data][product_data][name]': input.productName,
      'line_items[0][price_data][unit_amount]': String(input.amountCents),
      'line_items[0][quantity]': '1',
      'metadata[paymentId]': input.paymentId,
    });

    const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.stripeSecretKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params,
    });

    if (!res.ok) {
      throw new Error(`Erro ao criar sessão Stripe (${res.status}).`);
    }

    const session = (await res.json()) as { id: string; url?: string };
    return {
      providerPaymentId: session.id,
      status: 'pending',
      checkoutUrl: session.url,
    };
  }

  verifyWebhook(args: {
    headers: Record<string, string | string[] | undefined>;
    rawBody: Buffer;
    parsedBody: unknown;
  }): VerifiedWebhookEvent {
    const secret = env.stripeWebhookSecret;
    if (!secret) {
      return {
        verified: false,
        eventId: '',
        providerPaymentId: '',
        targetStatus: 'pending',
        eventType: 'stripe_webhook',
        reason: 'STRIPE_WEBHOOK_SECRET não configurado.',
      };
    }

    const sigHeader = String(args.headers['stripe-signature'] ?? '');
    const parts = Object.fromEntries(
      sigHeader.split(',').map((item) => {
        const [k, v] = item.trim().split('=');
        return [k, v];
      }),
    );

    if (!parts.t || !parts.v1) {
      return {
        verified: false,
        eventId: '',
        providerPaymentId: '',
        targetStatus: 'pending',
        eventType: 'stripe_webhook',
        reason: 'Cabeçalho Stripe-Signature ausente ou inválido.',
      };
    }

    const signedPayload = `${parts.t}.${args.rawBody.toString('utf8')}`;
    const expected = crypto.createHmac('sha256', secret).update(signedPayload).digest('hex');

    if (!safeCompareHex(parts.v1, expected)) {
      return {
        verified: false,
        eventId: '',
        providerPaymentId: '',
        targetStatus: 'pending',
        eventType: 'stripe_webhook',
        reason: 'Assinatura Stripe inválida.',
      };
    }

    const evt = args.parsedBody as {
      id?: string;
      type?: string;
      data?: { object?: { id?: string; client_reference_id?: string; payment_intent?: string } };
    };

    const eventType = evt.type ?? 'unknown';
    let targetStatus: NormalizedPaymentStatus = 'pending';
    if (eventType === 'checkout.session.completed' || eventType === 'payment_intent.succeeded') {
      targetStatus = 'approved';
    } else if (eventType === 'payment_intent.payment_failed') {
      targetStatus = 'refused';
    } else if (eventType === 'charge.refunded') {
      targetStatus = 'refunded';
    } else if (eventType === 'checkout.session.expired') {
      targetStatus = 'canceled';
    }

    const providerPaymentId =
      evt.data?.object?.id ?? evt.data?.object?.client_reference_id ?? '';

    return {
      verified: Boolean(evt.id && providerPaymentId),
      eventId: evt.id ?? '',
      providerPaymentId,
      targetStatus,
      eventType,
    };
  }
}
