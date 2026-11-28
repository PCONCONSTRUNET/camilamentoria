import crypto from 'node:crypto';
import { env } from '../../config/env.js';
import { safeCompareHex } from '../../utils/crypto.js';
import type {
  CreateGatewayCheckoutInput,
  CreateGatewayCheckoutOutput,
  GatewayStatusInfo,
  PaymentGatewayAdapter,
  VerifiedWebhookEvent,
} from './PaymentGateway.js';

export class EfiAdapter implements PaymentGatewayAdapter {
  readonly name = 'efi' as const;
  readonly label = 'Efí Bank (Pix & Cartão)';
  readonly supportedMethods = ['pix', 'credit_card'] as const;

  getStatus(): GatewayStatusInfo {
    const missing: string[] = [];
    if (!env.efiClientId) missing.push('EFI_CLIENT_ID');
    if (!env.efiClientSecret) missing.push('EFI_CLIENT_SECRET');
    if (!env.efiPixKey) missing.push('EFI_PIX_KEY');

    const configured = missing.length === 0;
    return {
      name: this.name,
      label: this.label,
      configured,
      mode: configured ? (env.efiSandbox ? 'sandbox' : 'production') : 'unconfigured',
      supportedMethods: [...this.supportedMethods],
      missingEnvVars: missing,
    };
  }

  async createCheckout(input: CreateGatewayCheckoutInput): Promise<CreateGatewayCheckoutOutput> {
    const status = this.getStatus();
    if (!status.configured) {
      throw new Error(
        `Efí Bank não configurada (${status.missingEnvVars.join(', ')}). Configure as credenciais para processar cobranças reais.`,
      );
    }

    const baseUrl = env.efiSandbox
      ? 'https://pix-h.api.efipay.com.br'
      : 'https://pix.api.efipay.com.br';

    const authHeader = Buffer.from(`${env.efiClientId}:${env.efiClientSecret}`).toString('base64');
    const oauthRes = await fetch(`${baseUrl}/oauth/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authHeader}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ grant_type: 'client_credentials' }),
    });

    if (!oauthRes.ok) {
      throw new Error(`Falha na autenticação Efí Bank (${oauthRes.status}).`);
    }

    const { access_token } = (await oauthRes.json()) as { access_token: string };
    const txid = input.paymentId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 32);

    const cobRes = await fetch(`${baseUrl}/v2/cob/${txid}`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        calendario: { expiracao: 3600 },
        valor: { original: (input.amountCents / 100).toFixed(2) },
        chave: env.efiPixKey,
        solicitacaoPagador: input.productName.slice(0, 140),
      }),
    });

    if (!cobRes.ok) {
      throw new Error(`Erro ao criar cobrança Pix na Efí Bank (${cobRes.status}).`);
    }

    const cobData = (await cobRes.json()) as { txid: string; pixCopiaECola?: string };
    return {
      providerPaymentId: cobData.txid ?? txid,
      status: 'pending',
      pixCopyPaste: cobData.pixCopiaECola,
    };
  }

  verifyWebhook(args: {
    headers: Record<string, string | string[] | undefined>;
    rawBody: Buffer;
    parsedBody: unknown;
  }): VerifiedWebhookEvent {
    const secret = env.efiWebhookHmacSecret;
    const body = args.parsedBody as {
      pix?: Array<{ txid?: string; endToEndId?: string; valor?: string }>;
      txid?: string;
    };

    if (!secret) {
      return {
        verified: false,
        eventId: '',
        providerPaymentId: '',
        targetStatus: 'pending',
        eventType: 'efi_webhook',
        reason: 'EFI_WEBHOOK_HMAC_SECRET não configurado.',
      };
    }

    const sig = String(args.headers['x-efi-signature'] ?? '');
    const expected = crypto.createHmac('sha256', secret).update(args.rawBody).digest('hex');
    if (!sig || !safeCompareHex(sig, expected)) {
      return {
        verified: false,
        eventId: '',
        providerPaymentId: '',
        targetStatus: 'pending',
        eventType: 'efi_webhook',
        reason: 'Assinatura HMAC Efí inválida.',
      };
    }

    const firstPix = body?.pix?.[0];
    const txid = firstPix?.txid ?? body?.txid ?? '';
    const eventId = firstPix?.endToEndId ?? `efi:${txid}:approved`;

    return {
      verified: Boolean(txid),
      eventId,
      providerPaymentId: txid,
      targetStatus: 'approved',
      eventType: 'pix.received',
    };
  }
}
