import React, { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, CreditCard, Lock } from 'lucide-react';
import { BrandLogo } from '../brand/BrandLogo';
import { MercadoPagoIcon } from '../ui/BrandChannelIcon';
import { BankChallenge, type BankChallengeInfo } from './BankChallenge';
import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { apiFetch, ApiError, formatCpfMask, formatCurrencyBrl, isValidCpf } from '../../lib/api';
import { brandFromMethodId, guessCardBrand, type CardBrand } from '../../lib/cardBrand';
import { describeCardRefusal } from '../../lib/cardErrors';
import {
  calculateCardInstallmentOption,
  calculateCardInstallmentTable,
  DEFAULT_CARD_FEE_CONFIG,
  formatPercentBr,
  type CardFeeConfig,
  type CardInstallmentOption,
} from '../../lib/cardFees';

interface CardMethod {
  id: string;
  payment_type_id?: string;
  issuer?: { id?: string | number };
}

interface MercadoPagoSdkInstance {
  getPaymentMethods: (args: { bin: string }) => Promise<{
    results?: CardMethod[];
  }>;
  getIssuers: (args: {
    paymentMethodId: string;
    bin: string;
  }) => Promise<Array<{ id: string | number }>>;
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
    MP_DEVICE_SESSION_ID?: string;
    MercadoPago?: new (publicKey: string, options?: { locale?: string }) => MercadoPagoSdkInstance;
  }
}

/**
 * Looks up the card's payment method for the chosen function. In Brazil, Mercado Pago only takes
 * online debit from Elo and CAIXA virtual cards.
 */
async function findCardMethod(
  mp: MercadoPagoSdkInstance,
  digits: string,
  /** Debit methods active in the seller account; omitted for credit. */
  debitIds?: string[],
): Promise<CardMethod | null> {
  for (const length of [8, 6]) {
    const res = await mp.getPaymentMethods({ bin: digits.slice(0, length) }).catch(() => null);
    const results = res?.results ?? [];
    if (debitIds) {
      const found = results.find((m) => debitIds.includes(m.id));
      if (found) return found;
      if (debitIds.includes('debelo') && results.some((m) => m.id === 'elo'))
        return { id: 'debelo', payment_type_id: 'debit_card' };
      continue;
    }
    const method = results.find((m) => m.payment_type_id === 'credit_card') ?? results[0];
    if (method?.id) return method;
  }
  return null;
}

/** Issuers that may own the card, most likely first; the server falls back through them. */
async function findIssuerIds(
  mp: MercadoPagoSdkInstance,
  method: CardMethod,
  digits: string,
): Promise<string[]> {
  const listed = await mp
    .getIssuers({ paymentMethodId: method.id, bin: digits.slice(0, 8) })
    .catch(() => []);
  const ids = [method.issuer?.id, ...listed.map((i) => i.id)].filter(Boolean).map(String);
  return [...new Set(ids)].slice(0, 3);
}

interface TransparentCardFormProps {
  publicKey: string;
  paymentId: string;
  checkoutToken?: string;
  amountCents: number;
  baseAmountCents?: number;
  initialInstallments?: number;
  cardFeeConfig?: CardFeeConfig;
  defaultHolderName?: string;
  defaultEmail?: string;
  defaultCpf?: string;
  onInstallmentsChange?: (quote: CardInstallmentOption) => void;
  onApproved: () => Promise<void> | void;
  /** The issuer is reviewing the payment. Declines are shown here, keeping the form open. */
  onPending: () => void;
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
  checkoutToken,
  amountCents,
  baseAmountCents,
  initialInstallments = 1,
  cardFeeConfig,
  defaultHolderName = '',
  defaultEmail = '',
  defaultCpf = '',
  onInstallmentsChange,
  onApproved,
  onPending,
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
  const [debit, setDebit] = useState(false);
  const [debitMethods, setDebitMethods] = useState<Array<{ id: string; name: string }>>([]);
  const debitNames = debitMethods.map((m) => m.name).join(', ');

  useEffect(() => {
    apiFetch<{ methods: Array<{ id: string; name: string }> }>('/api/checkout/debit-methods')
      .then((res) => setDebitMethods(res.methods))
      .catch(() => {
        // Without the list, debit is not offered
      });
  }, []);
  const [challenge, setChallenge] = useState<BankChallengeInfo | null>(null);
  const [confirmed, setConfirmed] = useState<{ bin: string; brand: CardBrand | null } | null>(null);
  const [holderCpf, setHolderCpf] = useState(formatCpfMask(defaultCpf));
  const [installments, setInstallments] = useState(clampedInitial);
  const [installmentsSheetOpen, setInstallmentsSheetOpen] = useState(false);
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
    () => calculateCardInstallmentOption(effectiveBaseCents, debit ? 1 : installments, effectiveConfig),
    [effectiveBaseCents, debit, installments, effectiveConfig],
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

  const cardDigits = cardNumber.replace(/\D/g, '');
  const bin = cardDigits.length >= 8 ? cardDigits.slice(0, 8) : '';
  const brand = (confirmed && confirmed.bin === bin ? confirmed.brand : null) ?? guessCardBrand(cardDigits);

  useEffect(() => {
    if (!bin || !sdkReady || !window.MercadoPago) return;
    let active = true;
    findCardMethod(new window.MercadoPago(publicKey, { locale: 'pt-BR' }), bin)
      .then((method) => {
        if (active && method) setConfirmed({ bin, brand: brandFromMethodId(method.id) });
      })
      .catch(() => {
        // The local guess stays on screen; payment looks the brand up again
      });
    return () => {
      active = false;
    };
  }, [bin, sdkReady, publicKey]);

  // While the bank confirmation is open, the order status tells when it was accepted or declined
  useEffect(() => {
    if (!challenge) return;
    let active = true;
    const timer = window.setInterval(() => {
      apiFetch<{ payment: { status: string }; accessUnlocked: boolean; underReview?: boolean }>(
        `/api/checkout/status/${paymentId}`,
        { headers: checkoutToken ? { 'x-checkout-token': checkoutToken } : undefined },
      )
        .then((res) => {
          if (!active) return;
          if (res.accessUnlocked || res.payment.status === 'approved') {
            setChallenge(null);
            void onApproved();
          } else if (!res.underReview) {
            setChallenge(null);
            setError('O banco não confirmou o pagamento. Tente de novo, use outro cartão ou pague com Pix.');
          }
        })
        .catch(() => {
          // Next round tries again
        });
    }, 4000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [challenge, paymentId, checkoutToken]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');

    const rawCard = cardNumber.replace(/\D/g, '');
    const [expMonth, expYearShort] = expiry.split('/');
    const cleanCvv = cvv.replace(/\D/g, '');
    const cleanCpf = holderCpf.replace(/\D/g, '');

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
    if (!isValidCpf(cleanCpf)) {
      setError('Informe o CPF do titular do cartão.');
      return;
    }
    if (!window.MercadoPago) {
      setError('SDK de pagamento ainda está carregando. Tente novamente.');
      return;
    }

    setProcessing(true);
    try {
      const mp = new window.MercadoPago(publicKey, { locale: 'pt-BR' });
      const method = await findCardMethod(
        mp,
        rawCard,
        debit ? debitMethods.map((m) => m.id) : undefined,
      );
      if (!method && debit) {
        throw new Error(
          `Este cartão não é aceito no débito online (somente ${debitNames}). Escolha Crédito ou pague com Pix.`,
        );
      }
      if (!method) {
        throw new Error('Não foi possível identificar a bandeira do cartão. Confira os dígitos.');
      }

      const issuerIds = await findIssuerIds(mp, method, rawCard);
      const tokenRes = await mp.createCardToken({
        cardNumber: rawCard,
        cardholderName: holderName.trim(),
        cardExpirationMonth: expMonth,
        cardExpirationYear: `20${expYearShort}`,
        securityCode: cleanCvv,
        identificationType: 'CPF',
        identificationNumber: cleanCpf,
      });

      const res = await apiFetch<{
        status: string;
        statusDetail?: string;
        accessUnlocked: boolean;
        challenge?: BankChallengeInfo | null;
      }>('/api/checkout/mercadopago-card', {
        method: 'POST',
        headers: checkoutToken ? { 'x-checkout-token': checkoutToken } : undefined,
        body: JSON.stringify({
          paymentId,
          token: tokenRes.id,
          paymentMethodId: method.id,
          issuerIds,
          debit,
          installments: selectedQuote.installments,
          payerEmail: defaultEmail || undefined,
          payerCpf: cleanCpf,
          deviceId: window.MP_DEVICE_SESSION_ID || undefined,
          expectedAmountCents: selectedQuote.totalAmountCents,
        }),
      });

      // Clear sensitive inputs immediately from memory
      setCardNumber('');
      setCvv('');

      if (res.accessUnlocked || res.status === 'approved') {
        await onApproved();
      } else if (res.challenge) {
        setChallenge(res.challenge);
      } else if (res.status === 'pending') {
        onPending();
      } else {
        setError(describeCardRefusal(res.statusDetail));
      }
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : 'Erro ao processar cartão.');
    } finally {
      setProcessing(false);
    }
  }

  if (challenge) return <BankChallenge info={challenge} />;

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

      {debitMethods.length > 0 && (
      <div role="radiogroup" aria-label="Função do cartão" className="grid grid-cols-2 gap-2">
        {[
          { value: false, label: 'Crédito', hint: `Em até ${effectiveConfig.maxInstallments}x` },
          { value: true, label: 'Débito', hint: `À vista • ${debitNames}` },
        ].map((option) => (
          <button
            key={option.label}
            type="button"
            role="radio"
            aria-checked={debit === option.value}
            onClick={() => {
              setDebit(option.value);
              setError('');
            }}
            className={`rounded-xl border-2 px-3 py-2 text-left transition ${
              debit === option.value
                ? 'border-[#3E0049] bg-[#FAF6FB]'
                : 'border-[#E5DCE7] bg-white hover:border-[#CBB9CE]'
            }`}
          >
            <span className="block text-sm font-bold text-[#1F1722]">{option.label}</span>
            <span className="block text-[11px] text-[#594E5C]">{option.hint}</span>
          </button>
        ))}
      </div>
      )}

      <div className={debit ? 'hidden' : 'space-y-1'}>
        <label className="block text-sm font-medium text-[#1F1722]">
          Parcelamento (até {effectiveConfig.maxInstallments}x)
        </label>
        <button
          type="button"
          onClick={() => setInstallmentsSheetOpen(true)}
          className="flex min-h-[48px] w-full items-center justify-between gap-2 rounded-xl border-[1.5px] border-[#C9BCCB] bg-white px-3.5 py-2 text-left transition hover:border-[#3E0049] focus:border-[#3E0049] focus:outline-none"
        >
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-[#1F1722]">
              {selectedQuote.installments}x de {formatCurrencyBrl(selectedQuote.installmentAmountCents)}
            </p>
            <p className="truncate text-[11px] text-[#594E5C]">
              Total {formatCurrencyBrl(selectedQuote.totalAmountCents)}
              {selectedQuote.passThroughApplied
                ? ` • taxa ${formatPercentBr(selectedQuote.feeRatePercent)}`
                : selectedQuote.installments === 1
                  ? ' • à vista'
                  : ' • sem juros'}
            </p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#F4ECF6] px-2 py-1 text-[11px] font-semibold text-[#3E0049]">
            Alterar
            <ChevronDown className="h-3.5 w-3.5" />
          </span>
        </button>
      </div>

      <div className="relative">
        <Input
          label="Número do cartão"
          inputMode="numeric"
          autoComplete="cc-number"
          placeholder="0000 0000 0000 0000"
          value={cardNumber}
          onChange={(e) => setCardNumber(formatCardNumberInput(e.target.value))}
          required
        />
        {brand && (
          <span
            aria-live="polite"
            className={`absolute right-0 top-0 rounded-md px-2 py-0.5 text-[11px] font-bold ${brand.className}`}
          >
            {brand.label}
          </span>
        )}
      </div>

      <Input
        label="Nome impresso no cartão"
        autoComplete="cc-name"
        placeholder="NOME COMO NO CARTÃO"
        value={holderName}
        onChange={(e) => setHolderName(e.target.value.toUpperCase())}
        required
      />

      <Input
        label="CPF do titular do cartão"
        inputMode="numeric"
        placeholder="000.000.000-00"
        maxLength={14}
        value={holderCpf}
        onChange={(e) => setHolderCpf(formatCpfMask(e.target.value))}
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

      <BottomSheet
        open={installmentsSheetOpen}
        onClose={() => setInstallmentsSheetOpen(false)}
        title="Escolha o parcelamento"
        subtitle={`Cartão de crédito em até ${effectiveConfig.maxInstallments}x`}
        maxWidthClass="sm:max-w-md"
      >
        <div className="divide-y divide-[#EFEAE4] overflow-hidden rounded-2xl border border-[#E3D0E8] bg-white">
          {installmentOptions.map((opt) => {
            const active = selectedQuote.installments === opt.installments;
            return (
              <button
                key={opt.installments}
                type="button"
                onClick={() => {
                  setInstallments(opt.installments);
                  setInstallmentsSheetOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition ${
                  active ? 'bg-[#F4ECF6]' : 'bg-white hover:bg-[#FAF8F5]'
                }`}
              >
                <div className="min-w-0">
                  <p className={`text-sm font-bold ${active ? 'text-[#3E0049]' : 'text-[#1F1722]'}`}>
                    {opt.installments}x de {formatCurrencyBrl(opt.installmentAmountCents)}
                  </p>
                  <p className="text-xs text-[#594E5C]">
                    Total: <strong className="text-[#1F1722]">{formatCurrencyBrl(opt.totalAmountCents)}</strong>
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {opt.passThroughApplied ? (
                    <span className="rounded-md bg-[#FEF6E6] px-2 py-0.5 text-[11px] font-semibold text-[#945D06]">
                      +{formatCurrencyBrl(opt.feeCents)}
                    </span>
                  ) : (
                    <span className="rounded-md bg-[#ECF7F1] px-2 py-0.5 text-[11px] font-semibold text-[#1C6445]">
                      {opt.installments === 1 ? 'À vista' : 'Sem juros'}
                    </span>
                  )}
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-full border ${
                      active
                        ? 'border-[#3E0049] bg-[#3E0049] text-white'
                        : 'border-[#C9BCCB] bg-white'
                    }`}
                  >
                    {active && <Check className="h-3.5 w-3.5" />}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </BottomSheet>
    </form>
  );
}
