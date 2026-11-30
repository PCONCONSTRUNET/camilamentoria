import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { PaymentMethodIcon } from '../ui/PaymentMethodIcon';
import { TransparentCardForm } from '../checkout/TransparentCardForm';
import { apiFetch, ApiError, formatCurrencyBrl } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useConfig } from '../../context/ConfigContext';
import { useToast } from '../../context/ToastContext';
import {
  calculateCardInstallmentOption,
  calculateCardInstallmentTable,
  DEFAULT_CARD_FEE_CONFIG,
  formatPercentBr,
} from '../../lib/cardFees';

export interface RenewableSubscriptionInfo {
  productId: string;
  productName: string;
  priceCents: number;
  sessionsPerCycle: number;
  durationDays: number;
  isExpired: boolean;
}

interface RenewalCheckoutModalProps {
  subscription: RenewableSubscriptionInfo | null;
  onClose: () => void;
  onRenewed: () => Promise<void> | void;
}

interface RenewalOrderState {
  id: string;
  status: string;
  gateway: string;
  paymentMethod: 'pix' | 'credit_card';
  amountCents: number;
  baseAmountCents?: number;
  installments?: number;
  installmentAmountCents?: number;
  cardFeeCents?: number;
  cardFeeRatePercent?: number;
  checkoutUrl: string | null;
  pixCopyPaste: string | null;
  pixQrCode?: string | null;
  mode?: string;
  message?: string;
}

export function RenewalCheckoutModal({
  subscription,
  onClose,
  onRenewed,
}: RenewalCheckoutModalProps) {
  const { user } = useAuth();
  const { config } = useConfig();
  const { showToast } = useToast();

  const cardFeeConfig = config?.cardFees ?? DEFAULT_CARD_FEE_CONFIG;
  const [method, setMethod] = useState<'pix' | 'credit_card'>('pix');
  const [cardInstallments, setCardInstallments] = useState(1);
  const [creating, setCreating] = useState(false);
  const [order, setOrder] = useState<RenewalOrderState | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setMethod('pix');
    setCardInstallments(1);
    setOrder(null);
    setError('');
  }, [subscription?.productId]);

  const cardOptions = subscription
    ? calculateCardInstallmentTable(subscription.priceCents, cardFeeConfig)
    : [];
  const selectedCardQuote = subscription
    ? calculateCardInstallmentOption(subscription.priceCents, cardInstallments, cardFeeConfig)
    : null;

  useEffect(() => {
    if (!order || order.status !== 'pending') return;
    const timer = setInterval(async () => {
      try {
        const res = await apiFetch<{
          payment: { status: string };
          accessUnlocked: boolean;
        }>(`/api/checkout/status/${order.id}`);
        if (res.payment.status === 'approved' || res.accessUnlocked) {
          setOrder((prev) => (prev ? { ...prev, status: 'approved' } : prev));
          await onRenewed();
        } else if (res.payment.status === 'refused' || res.payment.status === 'canceled') {
          setOrder((prev) => (prev ? { ...prev, status: res.payment.status } : prev));
        }
      } catch {
        // Ignore transient polling failure
      }
    }, 4000);
    return () => clearInterval(timer);
  }, [order?.id, order?.status]);

  async function handleInitiate() {
    if (!subscription) return;
    setCreating(true);
    setError('');
    try {
      const res = await apiFetch<{
        payment: RenewalOrderState;
        mode?: string;
        message?: string;
      }>('/api/checkout/initiate', {
        method: 'POST',
        body: JSON.stringify({
          productId: subscription.productId,
          paymentMethod: method,
          installments: method === 'credit_card' ? (selectedCardQuote?.installments ?? 1) : 1,
          gateway: 'mercadopago',
        }),
      });
      setOrder({
        ...res.payment,
        mode: res.mode,
        message: res.message,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível iniciar a renovação.');
    } finally {
      setCreating(false);
    }
  }

  async function handleRefreshStatus() {
    if (!order) return;
    try {
      const res = await apiFetch<{ payment: { status: string }; accessUnlocked: boolean }>(
        `/api/checkout/status/${order.id}`,
      );
      if (res.payment.status === 'approved' || res.accessUnlocked) {
        setOrder((prev) => (prev ? { ...prev, status: 'approved' } : prev));
        await onRenewed();
      } else {
        setOrder((prev) => (prev ? { ...prev, status: res.payment.status } : prev));
      }
    } catch {
      // Ignore error
    }
  }

  async function handleDevSimulateApproved() {
    if (!order) return;
    try {
      await apiFetch('/api/webhooks/dev-simulate', {
        method: 'POST',
        body: JSON.stringify({ paymentId: order.id, targetStatus: 'approved' }),
      });
      setOrder((prev) => (prev ? { ...prev, status: 'approved' } : prev));
      await onRenewed();
      showToast('Renovação confirmada! Novo ciclo e sessões liberados.', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Falha na simulação.', 'error');
    }
  }

  return (
    <BottomSheet
      open={Boolean(subscription)}
      onClose={onClose}
      title="Renovar Assinatura Mensal"
      subtitle={
        subscription
          ? `${subscription.productName} • ${formatCurrencyBrl(subscription.priceCents)}`
          : undefined
      }
    >
      {subscription && (
        <div className="space-y-4">
          {order?.status === 'approved' ? (
            <div className="space-y-4 py-2 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#ECF7F1] text-[#1C6445]">
                <CheckCircle2 className="h-7 w-7" />
              </div>
              <div>
                <h3 className="font-display text-2xl font-semibold text-[#3E0049]">
                  Assinatura Renovada!
                </h3>
                <p className="mt-1 text-sm text-[#564D58]">
                  Mais {subscription.durationDays} dias de acesso e +{subscription.sessionsPerCycle}{' '}
                  sessões individuais contabilizadas no seu perfil.
                </p>
              </div>
              <Button fullWidth onClick={onClose}>
                Voltar ao Meu Perfil
              </Button>
            </div>
          ) : order && (order.status === 'refused' || order.status === 'canceled') ? (
            <div className="space-y-4 py-2 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FDF0F2] text-[#942435]">
                <XCircle className="h-7 w-7" />
              </div>
              <div>
                <h3 className="font-display text-2xl font-semibold text-[#3E0049]">
                  {order.status === 'refused'
                    ? 'Pagamento não autorizado'
                    : 'Cobrança cancelada'}
                </h3>
                <p className="mt-1 text-sm text-[#564D58]">
                  Você pode gerar uma nova cobrança via Pix ou Cartão de Crédito quando desejar.
                </p>
              </div>
              <Button fullWidth onClick={() => setOrder(null)}>
                Tentar novamente
              </Button>
            </div>
          ) : order ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <Badge tone="warning">Aguardando pagamento</Badge>
                <span className="text-sm font-bold text-[#3E0049]">
                  {formatCurrencyBrl(order.amountCents)}
                </span>
              </div>

              {order.paymentMethod === 'pix' && (order.pixQrCode || order.pixCopyPaste) && (
                <div className="space-y-2.5 rounded-2xl border border-[#E8E1D9] bg-[#FAF8F5] p-3">
                  {order.pixQrCode && (
                    <div className="flex flex-col items-center gap-1.5 rounded-xl border border-[#E8E1D9] bg-white p-2.5">
                      <img
                        src={
                          order.pixQrCode.startsWith('data:')
                            ? order.pixQrCode
                            : `data:image/png;base64,${order.pixQrCode}`
                        }
                        alt="QR Code Pix"
                        className="h-28 w-28 object-contain sm:h-32 sm:w-32"
                      />
                      <p className="text-[11px] font-medium text-[#564D58]">
                        Escaneie no app do seu banco para confirmar na hora
                      </p>
                    </div>
                  )}
                  {order.pixCopyPaste && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[#3E0049]">
                        Pix Copia e Cola
                      </p>
                      <p className="max-h-12 overflow-y-auto break-all rounded-xl border border-[#E8E1D9] bg-white px-2.5 py-1.5 font-mono text-[10px] leading-tight text-[#1F1722]">
                        {order.pixCopyPaste}
                      </p>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        fullWidth
                        onClick={() => {
                          void navigator.clipboard?.writeText(order.pixCopyPaste ?? '');
                          showToast('Código Pix copiado.', 'success');
                        }}
                      >
                        Copiar código Pix
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {order.paymentMethod === 'credit_card' && config?.mercadoPagoPublicKey && (
                <TransparentCardForm
                  publicKey={config.mercadoPagoPublicKey}
                  paymentId={order.id}
                  amountCents={order.amountCents}
                  baseAmountCents={order.baseAmountCents ?? subscription.priceCents}
                  initialInstallments={order.installments ?? cardInstallments}
                  cardFeeConfig={cardFeeConfig}
                  defaultHolderName={user?.fullName}
                  defaultEmail={user?.email}
                  onInstallmentsChange={(quote) => {
                    setCardInstallments(quote.installments);
                    setOrder((prev) =>
                      prev
                        ? {
                            ...prev,
                            amountCents: quote.totalAmountCents,
                            baseAmountCents: quote.baseAmountCents,
                            installments: quote.installments,
                            installmentAmountCents: quote.installmentAmountCents,
                            cardFeeCents: quote.feeCents,
                            cardFeeRatePercent: quote.feeRatePercent,
                          }
                        : prev,
                    );
                  }}
                  onApproved={async () => {
                    setOrder((prev) => (prev ? { ...prev, status: 'approved' } : prev));
                    await onRenewed();
                    showToast('Renovação aprovada no cartão!', 'success');
                  }}
                  onPendingOrRefused={(st, detail) => {
                    setOrder((prev) => (prev ? { ...prev, status: st } : prev));
                    if (st === 'refused') {
                      showToast(detail ?? 'Pagamento recusado no cartão.', 'error');
                    }
                  }}
                />
              )}

              {order.checkoutUrl && (
                <a href={order.checkoutUrl} target="_blank" rel="noreferrer" className="block">
                  <Button fullWidth>
                    Abrir pagamento seguro
                    <ExternalLink className="h-4 w-4" />
                  </Button>
                </a>
              )}

              {order.message && (
                <div className="rounded-xl border border-[#F0DCAD] bg-[#FBF4E3] p-3 text-xs text-[#7A5106]">
                  {order.message}
                </div>
              )}

              <div className="flex flex-col gap-2 sm:flex-row">
                <Button type="button" variant="ghost" fullWidth onClick={() => setOrder(null)}>
                  Trocar método
                </Button>
                <Button type="button" variant="outline" fullWidth onClick={handleRefreshStatus}>
                  Verificar confirmação
                </Button>
                {config?.isDevelopment && order.mode === 'dev_sandbox' && (
                  <Button type="button" variant="gold" fullWidth onClick={handleDevSimulateApproved}>
                    Simular Aprovação (Dev)
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <>
              <div className="rounded-2xl border border-[#E6D9C4] bg-[#FAF8F5] p-3.5 text-xs space-y-1.5">
                <div className="flex justify-between gap-2">
                  <span className="text-[#594E5C]">Benefícios da renovação:</span>
                  <span className="font-bold text-[#1C6445]">
                    +{subscription.durationDays} dias • +{subscription.sessionsPerCycle} sessões
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#594E5C]">Valor da mensalidade:</span>
                  <span className="font-bold text-[#3E0049]">
                    {formatCurrencyBrl(subscription.priceCents)}
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#594E5C]">
                  Escolha como pagar
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setMethod('pix')}
                    className={`flex flex-col items-center gap-1 rounded-2xl border p-3.5 text-xs font-semibold transition ${
                      method === 'pix'
                        ? 'border-[#3E0049] bg-[#FAF5FC] text-[#3E0049] ring-1 ring-[#3E0049]'
                        : 'border-[#DFD4CA] bg-white text-[#564D58] hover:border-[#B69BC0]'
                    }`}
                  >
                    <PaymentMethodIcon method="pix" size={26} />
                    <span>Pix Instantâneo</span>
                    <span className="text-[10px] font-medium text-[#1C6445]">Sem taxas</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMethod('credit_card')}
                    className={`flex flex-col items-center gap-1 rounded-2xl border p-3.5 text-xs font-semibold transition ${
                      method === 'credit_card'
                        ? 'border-[#3E0049] bg-[#FAF5FC] text-[#3E0049] ring-1 ring-[#3E0049]'
                        : 'border-[#DFD4CA] bg-white text-[#564D58] hover:border-[#B69BC0]'
                    }`}
                  >
                    <CreditCard className="h-6 w-6 text-[#3E0049]" />
                    <span>Cartão de Crédito</span>
                    <span className="text-[10px] font-medium text-[#665B69]">
                      Até {cardFeeConfig.maxInstallments}x
                      {cardFeeConfig.passThroughEnabled ? ' c/ taxa' : ''}
                    </span>
                  </button>
                </div>

                {method === 'credit_card' && selectedCardQuote && (
                  <div className="space-y-2.5 rounded-2xl border border-[#DFD2E3] bg-[#FCF9FD] p-3">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-[#3E0049]">
                      Parcelamento no cartão (1x a {cardFeeConfig.maxInstallments}x)
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      {cardOptions.map((opt) => {
                        const active = selectedCardQuote.installments === opt.installments;
                        return (
                          <button
                            key={opt.installments}
                            type="button"
                            onClick={() => setCardInstallments(opt.installments)}
                            className={`rounded-xl border px-2.5 py-2 text-left text-[11px] transition ${
                              active
                                ? 'border-[#3E0049] bg-[#F4ECF6] ring-1 ring-[#3E0049]'
                                : 'border-[#E6DFD6] bg-white hover:border-[#C7B7CA]'
                            }`}
                          >
                            <p className="font-bold text-[#3E0049]">
                              {opt.installments}x de {formatCurrencyBrl(opt.installmentAmountCents)}
                            </p>
                            <p className="text-[10px] text-[#594E5C]">
                              Total {formatCurrencyBrl(opt.totalAmountCents)}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                    <div className="space-y-1 rounded-xl border border-[#E6DFD6] bg-white p-2.5 text-[11px]">
                      <div className="flex justify-between gap-2 text-[#594E5C]">
                        <span>Mensalidade</span>
                        <span className="font-semibold text-[#1F1722]">
                          {formatCurrencyBrl(selectedCardQuote.baseAmountCents)}
                        </span>
                      </div>
                      {selectedCardQuote.passThroughApplied && (
                        <div className="flex justify-between gap-2 text-[#7A5106]">
                          <span>
                            Taxa / juros ({selectedCardQuote.installments}x •{' '}
                            {formatPercentBr(selectedCardQuote.feeRatePercent)})
                          </span>
                          <span className="font-semibold">
                            +{formatCurrencyBrl(selectedCardQuote.feeCents)}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between gap-2 border-t border-[#EFEAE4] pt-1 font-bold text-[#3E0049]">
                        <span>Total no cartão</span>
                        <span>{formatCurrencyBrl(selectedCardQuote.totalAmountCents)}</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {error && (
                <p className="rounded-xl bg-[#FDF0F2] px-3 py-2 text-xs font-medium text-[#942435]">
                  {error}
                </p>
              )}

              <Button type="button" fullWidth size="lg" loading={creating} onClick={handleInitiate}>
                <RefreshCw className="h-4 w-4" />
                {method === 'credit_card' && selectedCardQuote
                  ? `Pagar ${formatCurrencyBrl(selectedCardQuote.totalAmountCents)} (${selectedCardQuote.installments}x de ${formatCurrencyBrl(selectedCardQuote.installmentAmountCents)})`
                  : `Pagar ${formatCurrencyBrl(subscription.priceCents)} e renovar`}
              </Button>

              <p className="flex items-center justify-center gap-1.5 text-[11px] text-[#665B69]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#1C6445]" />
                Liberação automática após confirmação do pagamento
              </p>
            </>
          )}
        </div>
      )}
    </BottomSheet>
  );
}
