export type GatewayName = 'efi' | 'mercadopago' | 'stripe';
export type PaymentMethod = 'pix' | 'credit_card';
export type NormalizedPaymentStatus = 'pending' | 'approved' | 'refused' | 'refunded' | 'canceled';

export interface GatewayStatusInfo {
  name: GatewayName;
  label: string;
  configured: boolean;
  mode: 'sandbox' | 'production' | 'unconfigured';
  supportedMethods: PaymentMethod[];
  missingEnvVars: string[];
}

export interface CreateGatewayCheckoutInput {
  paymentId: string;
  amountCents: number;
  currency: string;
  productName: string;
  customerName: string;
  customerEmail: string;
  customerCpf?: string;
  paymentMethod: PaymentMethod;
  installments?: number;
  maxInstallments?: number;
  successUrl: string;
  cancelUrl: string;
}

export interface CreateGatewayCheckoutOutput {
  providerPaymentId: string;
  status: NormalizedPaymentStatus;
  checkoutUrl?: string;
  pixCopyPaste?: string;
  pixQrCode?: string;
}

export interface VerifiedWebhookEvent {
  verified: boolean;
  eventId: string;
  providerPaymentId: string;
  targetStatus: NormalizedPaymentStatus;
  eventType: string;
  reason?: string;
}

export interface PaymentGatewayAdapter {
  readonly name: GatewayName;
  readonly label: string;
  readonly supportedMethods: readonly PaymentMethod[];
  getStatus(): GatewayStatusInfo;
  createCheckout(input: CreateGatewayCheckoutInput): Promise<CreateGatewayCheckoutOutput>;
  verifyWebhook(args: {
    headers: Record<string, string | string[] | undefined>;
    query?: Record<string, unknown>;
    rawBody: Buffer;
    parsedBody: unknown;
  }): VerifiedWebhookEvent;
}
