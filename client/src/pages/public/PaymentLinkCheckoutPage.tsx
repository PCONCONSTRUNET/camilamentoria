import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Check,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Lock,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { BrandLogo } from '../../components/brand/BrandLogo';
import { Badge } from '../../components/ui/Badge';
import { BottomSheet } from '../../components/ui/BottomSheet';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { PageSkeleton } from '../../components/ui/PageSkeleton';
import { PaymentMethodIcon } from '../../components/ui/PaymentMethodIcon';
import { CouponInputBox, type AppliedCouponInfo } from '../../components/checkout/CouponInputBox';
import { TransparentCardForm } from '../../components/checkout/TransparentCardForm';
import {
  apiFetch,
  ApiError,
  formatCpfMask,
  formatCurrencyBrl,
  isValidCpf,
} from '../../lib/api';
import { DEFAULT_CARD_FEE_CONFIG, formatInstallmentsLabel, formatInterestFreeOffer } from '../../lib/cardFees';
import { useConfig } from '../../context/ConfigContext';
import { useToast } from '../../context/ToastContext';

interface PublicPaymentLink {
  id: string;
  slug: string;
  title: string;
  description: string;
  amountCents: number;
  productId: string | null;
  productName: string | null;
  allowPix: boolean;
  allowCard: boolean;
}

export function PaymentLinkCheckoutPage() {
  const { slug } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { config } = useConfig();
  const { showToast } = useToast();

  const [link, setLink] = useState<PublicPaymentLink | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFoundMsg, setNotFoundMsg] = useState('');

  const [fullName, setFullName] = useState('');
  const [cpf, setCpf] = useState('');
  const [email, setEmail] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'pix' | 'credit_card'>('pix');
  const [cardInstallments, setCardInstallments] = useState(1);
  const initialCouponCode = (searchParams.get('cupom') ?? '').trim().toUpperCase();
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCouponInfo | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [cardModalOpen, setCardModalOpen] = useState(false);
  const [copiedPix, setCopiedPix] = useState(false);

  const [paymentOrder, setPaymentOrder] = useState<{
    id: string;
    checkoutToken?: string;
    status: string;
    gateway: string;
    paymentMethod: string;
    amountCents: number;
    baseAmountCents?: number;
    installments?: number;
    installmentAmountCents?: number;
    cardFeeCents?: number;
    cardFeeRatePercent?: number;
    checkoutUrl: string | null;
    pixCopyPaste: string | null;
    pixQrCode?: string | null;
    accessUnlocked?: boolean;
    /** Card payment being reviewed by Mercado Pago: must not be paid again meanwhile. */
    underReview?: boolean;
  } | null>(null);

  const cardFeeConfig = config?.cardFees ?? DEFAULT_CARD_FEE_CONFIG;
  const interestFreeOffer = link?.allowCard
    ? formatInterestFreeOffer(appliedCoupon?.finalAmountCents ?? link.amountCents, config?.cardFees)
    : null;

  useEffect(() => {
    if (!slug) return;
    setLoading(true);
    apiFetch<{ paymentLink: PublicPaymentLink }>(
      `/api/public/payment-links/${encodeURIComponent(slug)}`,
    )
      .then((res) => {
        setLink(res.paymentLink);
        if (!res.paymentLink.allowPix && res.paymentLink.allowCard) {
          setPaymentMethod('credit_card');
        } else {
          setPaymentMethod('pix');
        }
      })
      .catch((err) => {
        setNotFoundMsg(
          err instanceof ApiError
            ? err.message
            : 'Link de pagamento não encontrado ou indisponível.',
        );
      })
      .finally(() => setLoading(false));
  }, [slug]);

  useEffect(() => {
    if (
      !paymentOrder ||
      paymentOrder.accessUnlocked ||
      paymentOrder.status === 'approved' ||
      paymentOrder.status === 'canceled' ||
      paymentOrder.status === 'refused'
    ) {
      return;
    }

    const timer = window.setInterval(async () => {
      try {
        const res = await apiFetch<{
          payment: { status: string };
          accessUnlocked: boolean;
          underReview?: boolean;
        }>(`/api/checkout/status/${paymentOrder.id}`, {
          headers: { 'x-checkout-token': paymentOrder.checkoutToken ?? '' },
        });
        if (paymentOrder.underReview && !res.underReview && res.payment.status === 'pending') {
          setPaymentOrder((prev) => (prev ? { ...prev, underReview: false } : prev));
          showToast('O cartão foi recusado na análise. Tente outro cartão ou pague com Pix.', 'error');
          return;
        }
        if (res.accessUnlocked || res.payment.status !== paymentOrder.status) {
          setPaymentOrder((prev) =>
            prev
              ? {
                  ...prev,
                  status: res.payment.status,
                  accessUnlocked: res.accessUnlocked,
                }
              : prev,
          );
          if (res.payment.status === 'approved') {
            setCardModalOpen(false);
            showToast('Pagamento confirmado com sucesso!', 'success');
          }
        }
      } catch {
        // Silent retry
      }
    }, 4000);

    return () => window.clearInterval(timer);
  }, [paymentOrder?.id, paymentOrder?.status, paymentOrder?.accessUnlocked, paymentOrder?.underReview]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!link || !slug) return;
    setError('');

    if (fullName.trim().length < 2) {
      setError('Informe seu nome completo.');
      return;
    }
    if (!isValidCpf(cpf)) {
      setError('Informe um CPF válido.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{
        payment: NonNullable<typeof paymentOrder>;
      }>(`/api/checkout/payment-links/${encodeURIComponent(slug)}/initiate`, {
        method: 'POST',
        body: JSON.stringify({
          paymentMethod,
          installments: 1,
          couponCode: appliedCoupon?.code || undefined,
          customer: {
            fullName: fullName.trim(),
            cpf,
            email: email.trim(),
          },
        }),
      });
      setPaymentOrder(res.payment);
      if (paymentMethod === 'credit_card' && config?.mercadoPagoPublicKey && res.payment.status !== 'approved') {
        setCardModalOpen(true);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível gerar o pagamento.');
    } finally {
      setSubmitting(false);
    }
  }

  async function refreshStatusNow() {
    if (!paymentOrder) return;
    try {
      const res = await apiFetch<{ payment: { status: string }; accessUnlocked: boolean }>(
        `/api/checkout/status/${paymentOrder.id}`,
        { headers: { 'x-checkout-token': paymentOrder.checkoutToken ?? '' } },
      );
      setPaymentOrder((prev) =>
        prev
          ? {
              ...prev,
              status: res.payment.status,
              accessUnlocked: res.accessUnlocked,
            }
          : prev,
      );
      if (res.payment.status === 'approved') {
        showToast('Pagamento confirmado!', 'success');
      } else {
        showToast('Pagamento ainda em processamento. Tente novamente em instantes.', 'info');
      }
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao consultar status.', 'error');
    }
  }

  return (
    <div className="flex min-h-dvh flex-col bg-[#FAF8F5] text-[#1F1722]">
      <header className="border-b border-[#E8E1D9] bg-white px-4 py-3.5 pt-safe">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3">
          <Link to="/" className="inline-flex items-center">
            <BrandLogo variant="transparent" size="sm" />
          </Link>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#CBE7D8] bg-[#ECF7F1] px-3 py-1 text-[11px] font-semibold text-[#1C6445]">
            <Lock className="h-3.5 w-3.5" />
            Pagamento Seguro
          </span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-xl flex-1 space-y-5 px-4 py-6 pb-12">
        {loading ? (
          <PageSkeleton variant="detail" />
        ) : !link ? (
          <Card padding="lg" className="space-y-4 text-center">
            <XCircle className="mx-auto h-10 w-10 text-[#942435]" />
            <h1 className="font-display text-2xl font-semibold text-[#3E0049]">
              Link indisponível
            </h1>
            <p className="text-sm text-[#564D58]">{notFoundMsg}</p>
            <Link to="/" className="inline-block">
              <Button variant="primary">Ir para a página inicial</Button>
            </Link>
          </Card>
        ) : paymentOrder ? (
          <Card padding="lg" className="animate-fade-slide space-y-5">
            {paymentOrder.status === 'approved' ? (
              <div className="space-y-4 text-center">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#ECF7F1] text-[#1C6445]">
                  <CheckCircle2 className="h-7 w-7" />
                </div>
                <h1 className="font-display text-3xl font-semibold text-[#3E0049]">
                  Pagamento Confirmado!
                </h1>
                <p className="text-sm text-[#564D58]">
                  Recebemos seu pagamento para <strong>{link.title}</strong> no valor de{' '}
                  <strong>{formatCurrencyBrl(paymentOrder.amountCents)}</strong>.
                </p>
                <div className="rounded-2xl border border-[#E8E1D9] bg-[#FAF8F5] p-4 text-left text-xs text-[#564D58] space-y-1">
                  <p>
                    <strong>Pagador:</strong> {fullName}
                  </p>
                  <p>
                    <strong>CPF:</strong> {cpf}
                  </p>
                  <p>
                    <strong>Referência:</strong> #{paymentOrder.id.slice(0, 8)}
                  </p>
                </div>
                {link.productId && (
                  <Button
                    fullWidth
                    size="lg"
                    onClick={() => navigate(paymentOrder.accessUnlocked ? '/app' : '/membros/login')}
                  >
                    Acessar Área de Membros
                  </Button>
                )}
              </div>
            ) : paymentOrder.status === 'canceled' || paymentOrder.status === 'refused' ? (
              <div className="space-y-4 text-center">
                <XCircle className="mx-auto h-10 w-10 text-[#942435]" />
                <h1 className="font-display text-2xl font-semibold text-[#3E0049]">
                  {paymentOrder.status === 'refused'
                    ? 'Pagamento não autorizado'
                    : 'Cobrança cancelada'}
                </h1>
                <Button
                  fullWidth
                  onClick={() => {
                    setPaymentOrder(null);
                    setError('');
                  }}
                >
                  Tentar novamente
                </Button>
              </div>
            ) : paymentOrder.underReview ? (
              <div className="space-y-4 text-center">
                <Badge tone="gold">Pagamento em análise</Badge>
                <h1 className="font-display text-2xl font-semibold text-[#3E0049]">{link.title}</h1>
                <p className="text-sm text-[#564D58]">
                  O Mercado Pago está analisando seu pagamento. <strong>Não pague de novo:</strong> a
                  confirmação chega sozinha.
                </p>
                <Button variant="outline" fullWidth onClick={() => void refreshStatusNow()}>
                  Verificar agora
                </Button>
              </div>
            ) : paymentOrder.paymentMethod === 'pix' ? (
              <div className="space-y-4 text-center">
                <Badge tone="gold">Aguardando pagamento via Pix</Badge>
                <h1 className="font-display text-2xl font-semibold text-[#3E0049]">
                  {link.title}
                </h1>
                <p className="text-2xl font-bold text-[#1C6445]">
                  {formatCurrencyBrl(paymentOrder.amountCents)}
                </p>

                {paymentOrder.pixQrCode && (
                  <div className="mx-auto inline-block rounded-2xl border border-[#DFD2E3] bg-white p-3 shadow-xs">
                    <img
                      src={
                        paymentOrder.pixQrCode.startsWith('data:')
                          ? paymentOrder.pixQrCode
                          : `data:image/png;base64,${paymentOrder.pixQrCode}`
                      }
                      alt="QR Code Pix"
                      className="h-48 w-48 object-contain"
                    />
                  </div>
                )}

                {paymentOrder.pixCopyPaste && (
                  <div className="space-y-2 text-left">
                    <p className="text-xs font-semibold text-[#594E5C]">Código Pix Copia e Cola</p>
                    <div className="rounded-xl border border-[#DFD2E3] bg-[#FAF8F5] p-3 font-mono text-[11px] break-all text-[#3E0049]">
                      {paymentOrder.pixCopyPaste}
                    </div>
                    <Button
                      fullWidth
                      variant="primary"
                      onClick={() => {
                        void navigator.clipboard?.writeText(paymentOrder.pixCopyPaste || '');
                        setCopiedPix(true);
                        showToast('Código Pix copiado!', 'success');
                        window.setTimeout(() => setCopiedPix(false), 2500);
                      }}
                    >
                      {copiedPix ? <Check className="h-4 w-4" /> : null}
                      {copiedPix ? 'Código Pix copiado!' : 'Copiar código Pix'}
                    </Button>
                  </div>
                )}

                <div className="flex flex-col gap-2 pt-2">
                  <Button variant="outline" fullWidth onClick={() => void refreshStatusNow()}>
                    Já paguei — verificar confirmação
                  </Button>
                  <button
                    type="button"
                    onClick={() => setPaymentOrder(null)}
                    className="text-xs font-semibold text-[#665B69] underline"
                  >
                    Trocar forma de pagamento
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4 text-center">
                <Badge tone="plum">Pagamento com Cartão de Crédito</Badge>
                <h1 className="font-display text-2xl font-semibold text-[#3E0049]">{link.title}</h1>
                <p className="text-xl font-bold text-[#3E0049]">
                  {paymentOrder.installments && paymentOrder.installments > 1
                    ? `${paymentOrder.installments}x de ${formatCurrencyBrl(paymentOrder.installmentAmountCents ?? paymentOrder.amountCents)}`
                    : formatCurrencyBrl(paymentOrder.amountCents)}
                </p>

                {config?.mercadoPagoPublicKey ? (
                  <Button fullWidth size="lg" onClick={() => setCardModalOpen(true)}>
                    <CreditCard className="h-4 w-4" />
                    Inserir dados do cartão
                  </Button>
                ) : paymentOrder.checkoutUrl ? (
                  <a href={paymentOrder.checkoutUrl} target="_blank" rel="noreferrer">
                    <Button fullWidth size="lg">
                      Pagar com Cartão
                      <ExternalLink className="h-4 w-4" />
                    </Button>
                  </a>
                ) : (
                  <p className="text-xs text-[#942435]">
                    Gateway de cartão ainda não configurado no painel administrativo.
                  </p>
                )}

                <button
                  type="button"
                  onClick={() => setPaymentOrder(null)}
                  className="text-xs font-semibold text-[#665B69] underline"
                >
                  Voltar e alterar dados ou escolher Pix
                </button>
              </div>
            )}
          </Card>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5 sm:space-y-4">
            {/* Cobrança summary */}
            <Card padding="sm" className="space-y-2 border-[#DFD2E3] bg-gradient-to-br from-[#FFFDF9] to-[#FAF6FB] sm:p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#A86F05]">
                    Cobrança Mentoria ELO
                  </p>
                  <h1 className="font-display text-lg font-semibold leading-snug text-[#3E0049] sm:text-2xl">
                    {link.title}
                  </h1>
                </div>
                <div className="shrink-0 text-right">
                  {appliedCoupon && (
                    <p className="text-[11px] text-[#746978] line-through">
                      {formatCurrencyBrl(appliedCoupon.originalAmountCents)}
                    </p>
                  )}
                  <span className="whitespace-nowrap text-lg font-extrabold text-[#3E0049] sm:text-2xl">
                    {formatCurrencyBrl(appliedCoupon ? appliedCoupon.finalAmountCents : link.amountCents)}
                  </span>
                  {interestFreeOffer && (
                    <p className="text-[11px] font-semibold text-[#1C6445] sm:text-xs">ou {interestFreeOffer}</p>
                  )}
                </div>
              </div>
              {link.description && (
                <p className="text-xs leading-relaxed text-[#564D58] sm:text-sm">{link.description}</p>
              )}
              <div className="border-t border-[#E8DCEB] pt-2">
                <CouponInputBox
                  appliedCoupon={appliedCoupon}
                  onApply={setAppliedCoupon}
                  paymentLinkSlug={slug}
                  email={email}
                  cpf={cpf}
                  initialCode={initialCouponCode}
                />
              </div>
            </Card>

            {/* Customer Nome & CPF */}
            <Card className="space-y-3.5">
              <p className="text-sm font-semibold text-[#3E0049]">Seus dados para o pagamento</p>
              <Input
                label="Nome completo"
                placeholder="Como consta no seu documento"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
              />
              <Input
                label="CPF"
                inputMode="numeric"
                placeholder="000.000.000-00"
                maxLength={14}
                value={cpf}
                onChange={(e) => setCpf(formatCpfMask(e.target.value))}
                required
              />
              <Input
                label="E-mail (opcional — para identificação e recibo)"
                type="email"
                placeholder="voce@exemplo.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Card>

            {/* Payment Method */}
            <Card className="space-y-3.5">
              <p className="text-sm font-semibold text-[#3E0049]">Como você quer pagar?</p>

              <div
                className={`grid gap-2.5 ${
                  link.allowPix && link.allowCard ? 'grid-cols-2' : 'grid-cols-1'
                }`}
              >
                {link.allowPix && (
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('pix')}
                    className={`flex items-center gap-3 rounded-2xl border-2 p-3 text-left transition ${
                      paymentMethod === 'pix'
                        ? 'border-[#3E0049] bg-[#FAF6FB]'
                        : 'border-[#E5DCE7] bg-white hover:border-[#CBB9CE]'
                    }`}
                  >
                    <PaymentMethodIcon method="pix" size={20} />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#1F1722]">Pix</p>
                      <p className="text-[11px] font-medium text-[#1C6445]">
                        {formatCurrencyBrl(appliedCoupon ? appliedCoupon.finalAmountCents : link.amountCents)} à vista
                      </p>
                    </div>
                  </button>
                )}

                {link.allowCard && (
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('credit_card')}
                    className={`flex items-center gap-3 rounded-2xl border-2 p-3 text-left transition ${
                      paymentMethod === 'credit_card'
                        ? 'border-[#3E0049] bg-[#FAF6FB]'
                        : 'border-[#E5DCE7] bg-white hover:border-[#CBB9CE]'
                    }`}
                  >
                    <PaymentMethodIcon method="credit_card" size={20} />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#1F1722]">Cartão</p>
                      <p className="text-[11px] text-[#594E5C]">
                        {formatInstallmentsLabel(cardFeeConfig)}
                      </p>
                    </div>
                  </button>
                )}
              </div>

              {error && (
                <div className="rounded-xl border border-[#F2CAD0] bg-[#FDF0F2] px-3.5 py-2.5 text-xs font-medium text-[#942435]">
                  {error}
                </div>
              )}

              <Button type="submit" fullWidth size="lg" loading={submitting}>
                {paymentMethod === 'pix'
                  ? `Gerar Pix — ${formatCurrencyBrl(appliedCoupon ? appliedCoupon.finalAmountCents : link.amountCents)}`
                  : 'Continuar para dados do cartão'}
              </Button>

              <p className="flex items-center justify-center gap-1.5 text-[11px] text-[#665B69]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#1C6445]" />
                Processamento protegido via Mercado Pago
              </p>
            </Card>
          </form>
        )}
      </main>

      <BottomSheet
        open={
          cardModalOpen &&
          Boolean(paymentOrder) &&
          paymentOrder?.status !== 'approved'
        }
        onClose={() => setCardModalOpen(false)}
        title="Cartão de Crédito"
        subtitle={link ? link.title : undefined}
      >
        {paymentOrder && config?.mercadoPagoPublicKey && (
          <TransparentCardForm
            publicKey={config.mercadoPagoPublicKey}
            paymentId={paymentOrder.id}
            checkoutToken={paymentOrder.checkoutToken}
            amountCents={paymentOrder.amountCents}
            baseAmountCents={paymentOrder.baseAmountCents}
            initialInstallments={paymentOrder.installments ?? cardInstallments}
            cardFeeConfig={cardFeeConfig}
            defaultHolderName={fullName}
            defaultEmail={email || undefined}
            defaultCpf={cpf}
            onInstallmentsChange={(quote) => {
              setCardInstallments(quote.installments);
              setPaymentOrder((prev) =>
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
              setCardModalOpen(false);
              setPaymentOrder((prev) =>
                prev ? { ...prev, status: 'approved' } : prev,
              );
              showToast('Pagamento no cartão aprovado!', 'success');
            }}
            onPending={() => {
              setCardModalOpen(false);
              setPaymentOrder((prev) => (prev ? { ...prev, underReview: true } : prev));
            }}
          />
        )}
      </BottomSheet>
    </div>
  );
}
