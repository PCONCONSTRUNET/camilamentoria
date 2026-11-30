import React, { useEffect, useMemo, useState } from 'react';
import { CreditCard, Lock } from 'lucide-react';
import { BrandLogo } from '../brand/BrandLogo';
import { MercadoPagoIcon } from '../ui/BrandChannelIcon';
import { Button } from '../ui/Button';
import { Input, Select } from '../ui/Input';
import { apiFetch, ApiError, formatCurrencyBrl } from '../../lib/api';
import {
  calculateCardInstallmentOption,
  calculateCardInstallmentTable,
  DEFAULT_CARD_FEE_CONFIG,
  formatPercentBr,
  type CardFeeConfig,
  type CardInstallmentOption,
} from '../../lib/cardFees';

interface MercadoPagoSdkInstance {
  getPaymentMethods: (args: { bin: string }) => Promise<{
    results?: Array<{ id: string; issuer?: { id?: string | number } }>;
  }>;
  createCardToken: (args: {
    cardNumber: string;
    cardholderName: string;
    cardExpirationMonth: string;
    cardExpirationYear: string;
    securityCode: string;
    identificationType?: string;
    identificationNumber?: string;
  }) => Promise<{ id: string }>;
}

declare global {
  interface Window {
    MercadoPago?: new (publicKey: string, options?: { locale?: string }) => MercadoPagoSdkInstance;
  }
}

interface TransparentCardFormProps {
  publicKey: string;
  paymentId: string;
  amountCents: number;
  baseAmountCents?: number;
  initialInstallments?: number;
  cardFeeConfig?: CardFeeConfig;
  defaultHolderName?: string;
  defaultEmail?: string;
  defaultCpf?: string;
  onInstallmentsChange?: (quote: CardInstallmentOption) => void;
  onApproved: () => Promise<void> | void;
  onPendingOrRefused: (status: string, detail?: string) => void;
}

function formatCardNumberInput(val: string): string {
  const digits = val.replace(/\D/g, '').slice(0, 19);
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ').trim();
}

function formatExpiryInput(val: string): string {
  const digits = val.replace(/\D/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
}

/**
 * Mercado Pago Transparent Card form: tokenizes card data directly via Mercado Pago's SDK v2
 * so raw card numbers and CVV never touch our backend.
 */
export function TransparentCardForm({
  publicKey,
  paymentId,
  amountCents,
  baseAmountCents,
  initialInstallments = 1,
  cardFeeConfig,
  defaultHolderName = '',
  defaultEmail = '',
  defaultCpf = '',
  onInstallmentsChange,
  onApproved,
  onPendingOrRefused,
}: TransparentCardFormProps) {
  const effectiveConfig = cardFeeConfig ?? DEFAULT_CARD_FEE_CONFIG;
  const effectiveBaseCents = baseAmountCents ?? amountCents;
  const clampedInitial = Math.max(
    1,
    Math.min(effectiveConfig.maxInstallments, Math.round(initialInstallments || 1)),
  );

  const [sdkReady, setSdkReady] = useState(Boolean(typeof window !== 'undefined' && window.MercadoPago));
  const [cardNumber, setCardNumber] = useState('');
  const [holderName, setHolderName] = useState(defaultHolderName);
  const [expiry, setExpiry] = useState('');
  const [cvv, setCvv] = useState('');
  const [installments, setInstallments] = useState(clampedInitial);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setInstallments(clampedInitial);
  }, [clampedInitial, paymentId]);

  const installmentOptions = useMemo(
    () => calculateCardInstallmentTable(effectiveBaseCents, effectiveConfig),
    [effectiveBaseCents, effectiveConfig],
  );

  const selectedQuote = useMemo(
    () => calculateCardInstallmentOption(effectiveBaseCents, installments, effectiveConfig),
    [effectiveBaseCents, installments, effectiveConfig],
  );

  useEffect(() => {
    onInstallmentsChange?.(selectedQuote);
  }, [selectedQuote.installments, selectedQuote.totalAmountCents, selectedQuote.feeCents]);

  useEffect(() => {
    if (window.MercadoPago) {
      setSdkReady(true);
      return;
    }
    const existing = document.querySelector<HTMLScriptElement>('script[data-mp-sdk="v2"]');
    if (existing) {
      existing.addEventListener('load', () => setSdkReady(true), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://sdk.mercadopago.com/js/v2';
    script.async = true;
    script.dataset.mpSdk = 'v2';
    script.onload = () => setSdkReady(true);
    script.onerror = () => setError('Não foi possível carregar o SDK seguro do Mercado Pago.');
    document.head.appendChild(script);
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');

    const rawCard = cardNumber.replace(/\D/g, '');
    const [expMonth, expYearShort] = expiry.split('/');
    const cleanCvv = cvv.replace(/\D/g, '');
    const cleanCpf = defaultCpf.replace(/\D/g, '');

    if (rawCard.length < 13) {
      setError('Número do cartão inválido.');
      return;
    }
    if (!expMonth || !expYearShort || expMonth.length !== 2 || expYearShort.length !== 2) {
      setError('Informe a validade no formato MM/AA.');
      return;
    }
    if (cleanCvv.length < 3) {
      setError('Informe o código de segurança (CVV).');
      return;
    }
    if (!window.MercadoPago) {
      setError('SDK de pagamento ainda está carregando. Tente novamente.');
      return;
    }

    setProcessing(true);
    try {
      const mp = new window.MercadoPago(publicKey, { locale: 'pt-BR' });
      const bin = rawCard.slice(0, 6);
      const pmRes = await mp.getPaymentMethods({ bin });
      const pm = pmRes.results?.[0];
      if (!pm?.id) {
        throw new Error('Não foi possível identificar a bandeira do cartão. Confira os dígitos.');
      }

      const tokenRes = await mp.createCardToken({
        cardNumber: rawCard,
        cardholderName: holderName.trim(),
        cardExpirationMonth: expMonth,
        cardExpirationYear: `20${expYearShort}`,
        securityCode: cleanCvv,
        ...(cleanCpf.length === 11
          ? { identificationType: 'CPF', identificationNumber: cleanCpf }
          : {}),
      });

      const res = await apiFetch<{
        status: string;
        statusDetail?: string;
        accessUnlocked: boolean;
      }>('/api/checkout/mercadopago-card', {
        method: 'POST',
        body: JSON.stringify({
          paymentId,
          token: tokenRes.id,
          paymentMethodId: pm.id,
          issuerId: pm.issuer?.id ? String(pm.issuer.id) : undefined,
          installments: selectedQuote.installments,
          payerEmail: defaultEmail || undefined,
          payerCpf: cleanCpf || undefined,
        }),
      });

      // Clear sensitive inputs immediately from memory
      setCardNumber('');
      setCvv('');

      if (res.accessUnlocked || res.status === 'approved') {
        await onApproved();
      } else {
        onPendingOrRefused(res.status, res.statusDetail);
      }
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : 'Erro ao processar cartão.');
    } finally {
      setProcessing(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-2.5">
      <div className="flex items-center justify-between gap-2 rounded-xl border border-[#DFD2E3] bg-[#FAF6FB] px-3 py-2">
        <BrandLogo variant="transparent" size="xs" />
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#C7E5F5] bg-white px-2 py-0.5 text-[10px] font-semibold text-[#0F3F5C]">
          <MercadoPagoIcon size={15} />
          <Lock className="h-3 w-3 text-[#1C6445]" />
          Seguro
        </span>
      </div>

      <Input
        label="Número do cartão"
        inputMode="numeric"
        autoComplete="cc-number"
        placeholder="0000 0000 0000 0000"
        value={cardNumber}
        onChange={(e) => setCardNumber(formatCardNumberInput(e.target.value))}
        required
      />

      <Input
        label="Nome impresso no cartão"
        autoComplete="cc-name"
        placeholder="NOME COMO NO CARTÃO"
        value={holderName}
        onChange={(e) => setHolderName(e.target.value.toUpperCase())}
        required
      />

      <div className="grid grid-cols-2 gap-3">
        <Input
          label="Validade (MM/AA)"
          inputMode="numeric"
          autoComplete="cc-exp"
          placeholder="MM/AA"
          maxLength={5}
          value={expiry}
          onChange={(e) => setExpiry(formatExpiryInput(e.target.value))}
          required
        />
        <Input
          label="CVV"
          inputMode="numeric"
          autoComplete="cc-csc"
          placeholder="123"
          maxLength={4}
          value={cvv}
          onChange={(e) => setCvv(e.target.value.replace(/\D/g, '').slice(0, 4))}
          required
        />
      </div>

      <Select
        label={`Parcelamento (até ${effectiveConfig.maxInstallments}x)`}
        value={String(selectedQuote.installments)}
        onChange={(e) => setInstallments(Number(e.target.value))}
      >
        {installmentOptions.map((opt) => (
          <option key={opt.installments} value={opt.installments}>
            {opt.installments}x de {formatCurrencyBrl(opt.installmentAmountCents)} — Total{' '}
            {formatCurrencyBrl(opt.totalAmountCents)}
            {opt.passThroughApplied
              ? opt.installments === 1
                ? ` (à vista • taxa ${formatPercentBr(opt.feeRatePercent)})`
                : ` (com juros/taxa)`
              : opt.installments === 1
                ? ' (à vista)'
                : ' (sem juros)'}
          </option>
        ))}
      </Select>

      {/* Live Transparent Breakdown */}
      <div className="space-y-1 rounded-xl border border-[#DFD2E3] bg-[#FAF6FB] p-2.5 text-[11px]">
        <div className="flex items-center justify-between gap-2 text-[#594E5C]">
          <span>Valor do plano</span>
          <span className="font-semibold text-[#1F1722]">
            {formatCurrencyBrl(selectedQuote.baseAmountCents)}
          </span>
        </div>
        {selectedQuote.passThroughApplied && (
          <div className="flex items-center justify-between gap-2 text-[#7A5106]">
            <span>
              Taxa do cartão ({selectedQuote.installments}x •{' '}
              {formatPercentBr(selectedQuote.feeRatePercent)})
            </span>
            <span className="font-semibold">+{formatCurrencyBrl(selectedQuote.feeCents)}</span>
          </div>
        )}
        <div className="flex items-center justify-between gap-2 border-t border-[#DFD2E3] pt-1.5 text-xs font-bold text-[#3E0049]">
          <span>
            Total{' '}
            <span className="text-[11px] font-semibold text-[#594E5C]">
              ({selectedQuote.installments}x de {formatCurrencyBrl(selectedQuote.installmentAmountCents)})
            </span>
          </span>
          <span>{formatCurrencyBrl(selectedQuote.totalAmountCents)}</span>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[#F2CAD0] bg-[#FDF0F2] px-3 py-2 text-xs text-[#942435]">
          {error}
        </div>
      )}

      <Button type="submit" fullWidth size="md" loading={processing} disabled={!sdkReady}>
        <CreditCard className="h-4 w-4" />
        {sdkReady
          ? `Pagar ${formatCurrencyBrl(selectedQuote.totalAmountCents)}${
              selectedQuote.installments > 1
                ? ` (${selectedQuote.installments}x de ${formatCurrencyBrl(selectedQuote.installmentAmountCents)})`
                : ''
            }`
          : 'Carregando ambiente seguro...'}
      </Button>
    </form>
  );
}
