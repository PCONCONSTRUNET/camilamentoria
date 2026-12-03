import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  ExternalLink,
  Lock,
  ShieldCheck,
  Sparkles,
  Tag,
  X,
  XCircle,
} from 'lucide-react';
import { BrandLogo } from '../../components/brand/BrandLogo';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { Badge } from '../../components/ui/Badge';
import { BottomSheet } from '../../components/ui/BottomSheet';
import { PaymentMethodIcon } from '../../components/ui/PaymentMethodIcon';
import { TransparentCardForm } from '../../components/checkout/TransparentCardForm';
import {
  apiFetch,
  ApiError,
  BILLING_CYCLE_LABELS,
  formatCpfMask,
  formatCurrencyBrl,
  formatPhoneBrMask,
  formatPriceWithCycle,
  isValidCpf,
  MENTORSHIP_FORMAT_LABELS,
  type BillingCycle,
  type MentorshipFormat,
} from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useConfig } from '../../context/ConfigContext';
import { useToast } from '../../context/ToastContext';
import {
  calculateCardInstallmentOption,
  calculateCardInstallmentTable,
  DEFAULT_CARD_FEE_CONFIG,
  formatPercentBr,
} from '../../lib/cardFees';
import seloGarantia from '../../assets/selo-garantia.webp';

interface PublicProduct {
  id: string;
  slug: string;
  name: string;
  description: string;
  cover_image_url: string | null;
  price_cents: number;
  billing_cycle?: BillingCycle;
  mentorship_format?: MentorshipFormat;
  individual_mentorships_count: number;
  group_mentorships_access: boolean;
  access_duration_days: number | null;
  featured: boolean;
  modules?: Array<{ id: string; title: string; description: string }>;
}

export function CheckoutPage({ directSlug }: { directSlug?: string } = {}) {
  const { slug } = useParams();
  const activeSlug = directSlug || slug;
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, refreshUser } = useAuth();
  const { config } = useConfig();
  const { showToast } = useToast();

  const [products, setProducts] = useState<PublicProduct[]>([]);
  const [directProduct, setDirectProduct] = useState<PublicProduct | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const [step, setStep] = useState<1 | 2 | 3>(activeSlug ? 2 : 1);
  const [loadingProducts, setLoadingProducts] = useState(true);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [cpf, setCpf] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [lgpdConsent, setLgpdConsent] = useState(false);
  const [useCustomCustomerForm, setUseCustomCustomerForm] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<'pix' | 'credit_card'>('pix');
  const [cardInstallments, setCardInstallments] = useState(1);
  const [selectedGateway, setSelectedGateway] = useState<string>('');

  const cardFeeConfig = config?.cardFees ?? DEFAULT_CARD_FEE_CONFIG;
  const isMemberSession = Boolean(user && user.role === 'member');
  const shouldCollectCustomerData = !isMemberSession || useCustomCustomerForm;

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [cardModalOpen, setCardModalOpen] = useState(false);
  const [directOfferExpanded, setDirectOfferExpanded] = useState(false);

  const [couponInput, setCouponInput] = useState(() =>
    (searchParams.get('cupom') ?? '').trim().toUpperCase(),
  );
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    description: string;
    originalAmountCents: number;
    discountCents: number;
    finalAmountCents: number;
  } | null>(null);
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState('');

  const [paymentOrder, setPaymentOrder] = useState<{
    id: string;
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
    mode?: string;
    message?: string;
    accessUnlocked?: boolean;
  } | null>(null);

  useEffect(() => {
    setLoadingProducts(true);
    const listPromise = apiFetch<{ products: PublicProduct[] }>('/api/public/products');
    const directPromise = activeSlug
      ? apiFetch<{ product: PublicProduct }>(`/api/public/products/${encodeURIComponent(activeSlug)}`).catch(
          () => null,
        )
      : Promise.resolve(null);

    Promise.all([listPromise, directPromise])
      .then(([listRes, directRes]) => {
        setProducts(listRes.products);
        if (directRes?.product) {
          setDirectProduct(directRes.product);
          setSelectedId(directRes.product.id);
          setStep(2);
        } else if (activeSlug) {
          const match = listRes.products.find(
            (p) => p.slug.toLowerCase() === activeSlug.toLowerCase() || p.id === activeSlug,
          );
          if (match) {
            setDirectProduct(match);
            setSelectedId(match.id);
            setStep(2);
          } else if (listRes.products[0]) {
            setSelectedId(listRes.products[0].id);
            setStep(1);
          }
        } else if (listRes.products[0]) {
          setSelectedId(listRes.products[0].id);
        }
      })
      .finally(() => setLoadingProducts(false));
  }, [activeSlug]);

  useEffect(() => {
    const configured = (config?.availableGateways ?? []).filter((g) => g.configured);
    if (configured.length > 0 && !selectedGateway) {
      const preferred =
        configured.find((g) => g.name === config?.activePaymentGateway) ?? configured[0];
      if (preferred) setSelectedGateway(preferred.name);
    }
  }, [config, selectedGateway]);

  useEffect(() => {
    if (cardInstallments > cardFeeConfig.maxInstallments) {
      setCardInstallments(cardFeeConfig.maxInstallments);
    }
  }, [cardFeeConfig.maxInstallments, cardInstallments]);

  useEffect(() => {
    const retPaymentId = searchParams.get('paymentId');
    if (!retPaymentId || !user) return;
    apiFetch<{
      payment: {
        id: string;
        status: string;
        gateway: string;
        payment_method: string;
        amount_cents: number;
        base_amount_cents?: number | null;
        installments?: number;
        card_fee_cents?: number;
        card_fee_rate_percent?: number;
        checkout_url?: string | null;
        pix_copy_paste?: string | null;
        pixQrCode?: string | null;
      };
      accessUnlocked: boolean;
    }>(`/api/checkout/status/${retPaymentId}`)
      .then((res) => {
        const inst = Math.max(1, Number(res.payment.installments ?? 1));
        setPaymentOrder({
          id: res.payment.id,
          status: res.payment.status,
          gateway: res.payment.gateway,
          paymentMethod: res.payment.payment_method,
          amountCents: res.payment.amount_cents,
          baseAmountCents: res.payment.base_amount_cents ?? res.payment.amount_cents,
          installments: inst,
          installmentAmountCents: Math.round(res.payment.amount_cents / inst),
          cardFeeCents: Number(res.payment.card_fee_cents ?? 0),
          cardFeeRatePercent: Number(res.payment.card_fee_rate_percent ?? 0),
          checkoutUrl: res.payment.checkout_url ?? null,
          pixCopyPaste: res.payment.pix_copy_paste ?? null,
          pixQrCode: res.payment.pixQrCode ?? null,
          accessUnlocked: res.accessUnlocked,
        });
      })
      .catch(() => {});
  }, [searchParams, user]);

  useEffect(() => {
    if (
      !paymentOrder ||
      paymentOrder.accessUnlocked ||
      paymentOrder.status !== 'pending' ||
      paymentOrder.mode === 'dev_sandbox' ||
      paymentOrder.mode === 'awaiting_configuration'
    ) {
      return;
    }

    const timer = window.setInterval(() => {
      apiFetch<{ payment: { status: string }; accessUnlocked: boolean }>(
        `/api/checkout/status/${paymentOrder.id}`,
      )
        .then(async (res) => {
          if (res.accessUnlocked || res.payment.status !== paymentOrder.status) {
            setPaymentOrder((prev) =>
              prev ? { ...prev, status: res.payment.status, accessUnlocked: res.accessUnlocked } : prev,
            );
            if (res.accessUnlocked) {
              setCardModalOpen(false);
              await refreshUser();
              showToast('Pagamento confirmado! Acesso liberado.', 'success');
            }
          }
        })
        .catch(() => {
          // Silent background poll
        });
    }, 4000);

    return () => window.clearInterval(timer);
  }, [paymentOrder?.id, paymentOrder?.status, paymentOrder?.accessUnlocked, paymentOrder?.mode]);

  const selectedProduct =
    (directProduct && directProduct.id === selectedId ? directProduct : null) ??
    products.find((p) => p.id === selectedId) ??
    directProduct ??
    null;
  const isDirectLinkMode = Boolean(activeSlug && directProduct && selectedProduct?.id === directProduct.id);
  const configuredGateways = (config?.availableGateways ?? []).filter((g) => g.configured);
  const subtotalCents = selectedProduct
    ? appliedCoupon
      ? appliedCoupon.finalAmountCents
      : selectedProduct.price_cents
    : 0;
  const cardInstallmentOptions = calculateCardInstallmentTable(subtotalCents, cardFeeConfig);
  const selectedCardQuote = calculateCardInstallmentOption(
    subtotalCents,
    cardInstallments,
    cardFeeConfig,
  );

  async function validateCouponCode(rawCode: string, productIdTarget: string, silent = false) {
    const clean = rawCode.trim().toUpperCase();
    if (!clean) {
      setAppliedCoupon(null);
      setCouponError('');
      return;
    }
    setCouponLoading(true);
    setCouponError('');
    try {
      const res = await apiFetch<{
        valid: boolean;
        coupon: {
          code: string;
          description: string;
          originalAmountCents: number;
          discountCents: number;
          finalAmountCents: number;
        };
      }>('/api/public/coupons/validate', {
        method: 'POST',
        body: JSON.stringify({ code: clean, productId: productIdTarget }),
      });
      setAppliedCoupon(res.coupon);
      setCouponInput(res.coupon.code);
      if (!silent) {
        showToast(`Cupom ${res.coupon.code} aplicado!`, 'success');
      }
    } catch (err) {
      setAppliedCoupon(null);
      if (!silent) {
        setCouponError(err instanceof ApiError ? err.message : 'Cupom inválido.');
      }
    } finally {
      setCouponLoading(false);
    }
  }

  useEffect(() => {
    if (!selectedProduct) return;
    const codeToCheck = appliedCoupon?.code || couponInput;
    if (codeToCheck.trim()) {
      void validateCouponCode(codeToCheck, selectedProduct.id, true);
    } else {
      setAppliedCoupon(null);
    }
  }, [selectedProduct?.id]);

  function handleAdvanceToPayment(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (shouldCollectCustomerData) {
      if (fullName.trim().length < 2) {
        setError('Informe seu nome completo.');
        return;
      }
      if (!email.includes('@')) {
        setError('Informe um e-mail válido.');
        return;
      }
      if (!isValidCpf(cpf)) {
        setError('Informe um CPF válido.');
        return;
      }
      if (phone.replace(/\D/g, '').length < 8) {
        setError('Informe um WhatsApp válido.');
        return;
      }
      if (password.length < 8) {
        setError('Crie uma senha com pelo menos 8 caracteres.');
        return;
      }
      if (!lgpdConsent) {
        setError('Aceite os Termos de Uso e a Política de Privacidade (LGPD).');
        return;
      }
    }
    setStep(3);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleCheckout(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedProduct) return;
    setError('');
    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        productId: selectedProduct.id,
        paymentMethod,
        installments: paymentMethod === 'credit_card' ? selectedCardQuote.installments : 1,
      };
      if (selectedGateway) {
        payload.gateway = selectedGateway;
      }
      if (appliedCoupon?.code) {
        payload.couponCode = appliedCoupon.code;
      }
      if (shouldCollectCustomerData) {
        payload.customer = {
          fullName,
          email,
          cpf,
          phone,
          password,
          lgpdConsent,
        };
      }
      const res = await apiFetch<{
        payment: {
          id: string;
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
        };
        mode: string;
        message?: string;
      }>('/api/checkout/initiate', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      setPaymentOrder({
        ...res.payment,
        mode: res.mode,
        message: res.message,
        accessUnlocked: res.payment.status === 'approved',
      });
      if (paymentMethod === 'credit_card' && res.payment.status !== 'approved') {
        setCardModalOpen(true);
      }
      void refreshUser();
      showToast('Pedido registrado com sucesso.', 'success');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao iniciar pagamento.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleBackStep() {
    setError('');
    if (paymentOrder && !(paymentOrder.accessUnlocked || paymentOrder.status === 'approved')) {
      setCardModalOpen(false);
      setPaymentOrder(null);
      setStep(3);
      return;
    }
    if (step === 3) {
      setStep(2);
      return;
    }
    if (step === 2 && !isDirectLinkMode) {
      setStep(1);
      return;
    }
    navigate('/');
  }

  async function refreshStatus() {
    if (!paymentOrder) return;
    try {
      const res = await apiFetch<{
        payment: { status: string };
        accessUnlocked: boolean;
      }>(`/api/checkout/status/${paymentOrder.id}`);
      setPaymentOrder((prev) =>
        prev ? { ...prev, status: res.payment.status, accessUnlocked: res.accessUnlocked } : prev,
      );
      if (res.accessUnlocked) {
        setCardModalOpen(false);
        await refreshUser();
        showToast('Acesso liberado na área de membros!', 'success');
      }
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Não foi possível verificar.', 'error');
    }
  }

  async function confirmDevSandboxWebhook() {
    if (!paymentOrder) return;
    try {
      await apiFetch('/api/webhooks/dev-confirm', {
        method: 'POST',
        body: JSON.stringify({ paymentId: paymentOrder.id, status: 'approved' }),
      });
      await refreshStatus();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Falha na confirmação de dev.', 'error');
    }
  }

  return (
    <div className="flex min-h-dvh flex-col bg-[#FAF8F5]">
      <header className="sticky top-0 z-30 border-b border-[#E8E1D9] bg-white/95 backdrop-blur-md pt-safe">
        <div className="mx-auto flex h-16 max-w-2xl items-center justify-between px-4">
          <button
            type="button"
            onClick={handleBackStep}
            className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-medium text-[#3E0049] transition hover:text-[#6B21A8]"
          >
            <ArrowLeft className="h-4 w-4" />
            Voltar
          </button>
          <Link to="/">
            <BrandLogo variant="transparent" size="sm" />
          </Link>
          <div className="w-14" />
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl flex-1 space-y-3.5 px-3.5 py-3.5 pb-10 sm:space-y-5 sm:px-4 sm:py-6 sm:pb-12">
        {paymentOrder ? (
          <Card padding="lg" className="animate-fade-slide space-y-5">
            {paymentOrder.accessUnlocked || paymentOrder.status === 'approved' ? (
              <div className="space-y-4 text-center">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#ECF7F1] text-[#1C6445]">
                  <CheckCircle2 className="h-7 w-7" />
                </div>
                <h1 className="font-display text-3xl font-semibold text-[#3E0049]">
                  Pagamento Confirmado!
                </h1>
                <p className="text-sm leading-relaxed text-[#665B69]">
                  Seu acesso foi liberado automaticamente. Você já pode explorar os conteúdos e
                  acompanhar o agendamento das suas mentorias com Camila.
                </p>
                <div className="rounded-2xl border border-[#E8E1D9] bg-[#FAF8F5] p-4 text-left text-xs text-[#564D58]">
                  <p>
                    <strong>Instruções de acesso:</strong> Entre na sua área de membros pelo botão
                    abaixo. Caso tenha adquirido sessões individuais, Camila fará o agendamento e
                    você receberá uma notificação.
                  </p>
                </div>
                <Button
                  fullWidth
                  size="lg"
                  onClick={async () => {
                    await refreshUser();
                    navigate('/app');
                  }}
                >
                  Acessar minha área de membros
                </Button>
              </div>
            ) : paymentOrder.status === 'canceled' || paymentOrder.status === 'refused' ? (
              <div className="space-y-4 text-center">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FDF0F2] text-[#942435]">
                  <XCircle className="h-7 w-7" />
                </div>
                <h1 className="font-display text-3xl font-semibold text-[#3E0049]">
                  {paymentOrder.status === 'refused'
                    ? 'Pagamento não autorizado'
                    : 'Pedido cancelado / expirado'}
                </h1>
                <p className="text-sm leading-relaxed text-[#665B69]">
                  {paymentOrder.status === 'refused'
                    ? 'O pagamento foi recusado pela operadora. Você pode tentar novamente com outro método.'
                    : 'Este pedido ficou pendente por mais de 15 minutos sem confirmação e foi cancelado automaticamente. Você pode gerar uma nova cobrança quando desejar.'}
                </p>
                <Button
                  fullWidth
                  size="lg"
                  onClick={() => {
                    setPaymentOrder(null);
                    setError('');
                  }}
                >
                  Gerar novo pedido
                </Button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <Badge tone="warning">Aguardando confirmação</Badge>
                  <div className="text-right">
                    <span className="text-sm font-bold text-[#3E0049]">
                      {formatCurrencyBrl(paymentOrder.amountCents)}
                    </span>
                    {paymentOrder.paymentMethod === 'credit_card' &&
                      (paymentOrder.installments ?? 1) > 1 && (
                        <p className="text-[11px] font-medium text-[#594E5C]">
                          {paymentOrder.installments}x de{' '}
                          {formatCurrencyBrl(
                            paymentOrder.installmentAmountCents ??
                              Math.round(paymentOrder.amountCents / (paymentOrder.installments ?? 1)),
                          )}
                        </p>
                      )}
                  </div>
                </div>
                {paymentOrder.paymentMethod === 'credit_card' &&
                  (paymentOrder.cardFeeCents ?? 0) > 0 && (
                    <div className="space-y-1 rounded-xl border border-[#DFD2E3] bg-[#FAF6FB] p-3 text-xs">
                      <div className="flex justify-between gap-2 text-[#594E5C]">
                        <span>Valor do programa</span>
                        <span className="font-semibold text-[#1F1722]">
                          {formatCurrencyBrl(
                            paymentOrder.baseAmountCents ??
                              paymentOrder.amountCents - (paymentOrder.cardFeeCents ?? 0),
                          )}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2 text-[#7A5106]">
                        <span>
                          Taxa / juros do cartão ({paymentOrder.installments ?? 1}x
                          {paymentOrder.cardFeeRatePercent
                            ? ` • ${formatPercentBr(paymentOrder.cardFeeRatePercent)}`
                            : ''}
                          )
                        </span>
                        <span className="font-semibold">
                          +{formatCurrencyBrl(paymentOrder.cardFeeCents ?? 0)}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2 border-t border-[#DFD2E3] pt-1.5 font-bold text-[#3E0049]">
                        <span>Total no cartão</span>
                        <span>{formatCurrencyBrl(paymentOrder.amountCents)}</span>
                      </div>
                    </div>
                  )}
                <div>
                  <h1 className="font-display text-xl font-semibold text-[#3E0049] sm:text-2xl">
                    Finalize seu pagamento
                  </h1>
                  <p className="mt-0.5 text-[11px] leading-snug text-[#665B69] sm:text-xs">
                    Liberação imediata após confirmação automática (expira em 15 min).
                  </p>
                </div>

                {(paymentOrder.pixQrCode || paymentOrder.pixCopyPaste) && (
                  <div className="space-y-2.5 rounded-2xl border border-[#E8E1D9] bg-[#FAF8F5] p-3 sm:p-3.5">
                    {paymentOrder.pixQrCode && (
                      <div className="flex flex-col items-center gap-1.5 rounded-xl border border-[#E8E1D9] bg-white p-2.5">
                        <img
                          src={
                            paymentOrder.pixQrCode.startsWith('data:')
                              ? paymentOrder.pixQrCode
                              : `data:image/png;base64,${paymentOrder.pixQrCode}`
                          }
                          alt="QR Code Pix"
                          className="h-32 w-32 object-contain sm:h-36 sm:w-36"
                        />
                        <p className="text-[11px] font-medium text-[#564D58]">
                          Escaneie o QR Code no aplicativo do seu banco
                        </p>
                      </div>
                    )}
                    {paymentOrder.pixCopyPaste && (
                      <div className="space-y-1.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-[#3E0049]">
                          Pix Copia e Cola
                        </p>
                        <p className="max-h-14 overflow-y-auto break-all rounded-xl border border-[#E8E1D9] bg-white px-2.5 py-2 font-mono text-[10px] leading-tight text-[#1F1722]">
                          {paymentOrder.pixCopyPaste}
                        </p>
                        <Button
                          size="sm"
                          variant="secondary"
                          fullWidth
                          onClick={() => {
                            void navigator.clipboard?.writeText(paymentOrder.pixCopyPaste ?? '');
                            showToast('Código Pix copiado.', 'success');
                          }}
                        >
                          Copiar código Pix
                        </Button>
                      </div>
                    )}
                  </div>
                )}

                {paymentOrder.paymentMethod === 'credit_card' && (
                  <Button
                    type="button"
                    fullWidth
                    size="lg"
                    variant="secondary"
                    onClick={() => setCardModalOpen(true)}
                  >
                    <CreditCard className="h-4 w-4" />
                    {config?.mercadoPagoPublicKey
                      ? 'Abrir formulário do cartão'
                      : 'Abrir detalhes do pagamento com cartão'}
                  </Button>
                )}

                {paymentOrder.checkoutUrl && (
                  <a
                    href={paymentOrder.checkoutUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="block"
                  >
                    <Button fullWidth size="lg">
                      Abrir página segura de pagamento
                      <ExternalLink className="h-4 w-4" />
                    </Button>
                  </a>
                )}

                {paymentOrder.message && (
                  <div className="rounded-xl border border-[#F0DCAD] bg-[#FBF4E3] p-3.5 text-xs leading-relaxed text-[#7A5106]">
                    {paymentOrder.message}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    fullWidth
                    onClick={handleBackStep}
                  >
                    <ArrowLeft className="h-4 w-4" />
                    Voltar
                  </Button>
                  <Button variant="outline" size="sm" fullWidth onClick={refreshStatus}>
                    Verificar pagamento
                  </Button>
                </div>
                {config?.isDevelopment && paymentOrder.mode === 'dev_sandbox' && (
                  <Button variant="gold" size="sm" fullWidth onClick={confirmDevSandboxWebhook}>
                    Simular Webhook Aprovado (Dev)
                  </Button>
                )}
              </div>
            )}
          </Card>
        ) : (
          <div className="space-y-3.5 sm:space-y-5">
            {/* Guided Stepper */}
            <nav
              aria-label="Etapas da inscrição"
              className={`grid gap-2 ${isDirectLinkMode ? 'grid-cols-2' : 'grid-cols-3'}`}
            >
              {(isDirectLinkMode
                ? [
                    { num: 2 as const, label: '1. Seus Dados' },
                    { num: 3 as const, label: '2. Pagamento' },
                  ]
                : [
                    { num: 1 as const, label: '1. Mentoria' },
                    { num: 2 as const, label: '2. Seus Dados' },
                    { num: 3 as const, label: '3. Pagamento' },
                  ]
              ).map((s) => {
                const isDone = step > s.num;
                const isCurrent = step === s.num;
                const canJump =
                  (isDirectLinkMode ? s.num >= 2 : s.num === 1 || (s.num === 2 && Boolean(selectedProduct)));
                return (
                  <button
                    key={s.num}
                    type="button"
                    disabled={!canJump || s.num > step}
                    onClick={() => {
                      if (s.num < step) {
                        setError('');
                        setStep(s.num);
                      }
                    }}
                    className={`flex min-h-[40px] sm:min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-2 text-xs font-semibold transition ${
                      isCurrent
                        ? 'border-[#3E0049] bg-[#3E0049] text-white'
                        : isDone
                          ? 'border-[#C6E6D4] bg-[#ECF7F1] text-[#1C6445]'
                          : 'border-[#E8E1D9] bg-white text-[#746978]'
                    }`}
                  >
                    {isDone && <Check className="h-3.5 w-3.5 shrink-0" />}
                    <span className="truncate">{s.label}</span>
                  </button>
                );
              })}
            </nav>

            {isDirectLinkMode && selectedProduct && step === 2 && (
              <Card
                padding="sm"
                className="border-[#E2C275]/80 bg-gradient-to-br from-[#FFFDF9] to-[#FAF6FB] space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone="gold">Oferta Direta</Badge>
                    <Badge tone="plum">
                      {BILLING_CYCLE_LABELS[selectedProduct.billing_cycle ?? 'avulsa']}
                    </Badge>
                  </div>
                  {(selectedProduct.description || (selectedProduct.modules && selectedProduct.modules.length > 0)) && (
                    <button
                      type="button"
                      onClick={() => setDirectOfferExpanded((prev) => !prev)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[#3E0049] transition hover:bg-[#3E0049]/5"
                    >
                      <span>{directOfferExpanded ? 'Ocultar detalhes' : 'Ver detalhes'}</span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform ${directOfferExpanded ? 'rotate-180' : ''}`}
                      />
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <div className="min-w-0 flex-1">
                    <h2 className="font-display text-lg font-semibold leading-snug text-[#3E0049] sm:text-xl">
                      {selectedProduct.name}
                    </h2>
                    <p className="mt-0.5 text-[11px] font-medium text-[#594E5C]">
                      {selectedProduct.individual_mentorships_count > 0 &&
                      selectedProduct.mentorship_format !== 'conteudo'
                        ? `${selectedProduct.individual_mentorships_count} sessão(ões) 1:1`
                        : 'Somente cursos (sem sessões 1:1)'}{' '}
                      •{' '}
                      {selectedProduct.access_duration_days
                        ? `${selectedProduct.access_duration_days} dias`
                        : 'Contínuo'}
                      {selectedProduct.modules && selectedProduct.modules.length > 0
                        ? ` • ${selectedProduct.modules.length} módulo(s)`
                        : ''}
                    </p>
                  </div>
                  <p className="shrink-0 whitespace-nowrap text-base font-extrabold text-[#3E0049] sm:text-lg">
                    {formatPriceWithCycle(selectedProduct.price_cents, selectedProduct.billing_cycle)}
                  </p>
                </div>

                {directOfferExpanded && (
                  <div className="space-y-2 border-t border-[#EFEAE4] pt-2 text-xs">
                    {selectedProduct.description && (
                      <p className="leading-relaxed text-[#433946]">{selectedProduct.description}</p>
                    )}
                    {selectedProduct.modules && selectedProduct.modules.length > 0 && (
                      <p className="text-[11px] leading-relaxed text-[#594E5C]">
                        Módulos incluídos:{' '}
                        <strong className="text-[#3E0049]">
                          {selectedProduct.modules.map((m) => m.title).join(' • ')}
                        </strong>
                      </p>
                    )}
                  </div>
                )}
              </Card>
            )}

            {/* STEP 1: SELECT MENTORSHIP / PROGRAM */}
            {step === 1 && (
              <div className="animate-fade-slide space-y-5">
                <div>
                  <h1 className="font-display text-3xl font-semibold text-[#3E0049]">
                    Escolha sua Mentoria
                  </h1>
                  <p className="mt-1 text-sm text-[#665B69]">
                    Selecione o programa ideal para avançar ao preenchimento dos seus dados.
                  </p>
                </div>

                {loadingProducts ? (
                  <Card>Carregando programas...</Card>
                ) : products.length === 0 ? (
                  <Card>Nenhum programa disponível no momento.</Card>
                ) : (
                  <div className="-mx-4 flex snap-x snap-mandatory gap-3.5 overflow-x-auto px-4 pb-3 md:mx-0 md:grid md:grid-cols-2 md:gap-4 md:overflow-visible md:px-0 md:pb-0">
                    {products.map((prod) => {
                      const isSelected = prod.id === selectedId;
                      return (
                        <button
                          key={prod.id}
                          type="button"
                          onClick={() => setSelectedId(prod.id)}
                          className={`flex w-[84vw] max-w-[340px] shrink-0 snap-center flex-col justify-between overflow-hidden rounded-2xl border text-left transition-all md:w-auto md:max-w-none ${
                            isSelected
                              ? 'border-[#3E0049] bg-white shadow-[0_8px_24px_rgba(62,0,73,0.12)] ring-2 ring-[#3E0049]/20'
                              : 'border-[#DFD4CA] bg-white/90 hover:border-[#C7B7CA]'
                          }`}
                        >
                          <div className="w-full">
                            <div
                              className={`h-1.5 w-full ${
                                isSelected ? 'bg-[#3E0049]' : prod.featured ? 'bg-[#C98C0E]' : 'bg-[#E8E1D9]'
                              }`}
                            />
                            <div className="p-4">
                              <div className="flex flex-wrap items-center justify-between gap-1.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {prod.featured && <Badge tone="gold">Destaque</Badge>}
                                  <Badge tone="plum">
                                    {BILLING_CYCLE_LABELS[prod.billing_cycle ?? 'avulsa']}
                                  </Badge>
                                </div>
                                {isSelected && <Badge tone="success">Selecionada</Badge>}
                              </div>

                              <h2 className="mt-2.5 font-display text-2xl font-semibold leading-snug text-[#3E0049]">
                                {prod.name}
                              </h2>
                              <p className="mt-0.5 text-[11px] font-semibold text-[#A86F05]">
                                {MENTORSHIP_FORMAT_LABELS[prod.mentorship_format ?? 'hibrida']}
                              </p>
                              <p className="mt-2 text-xs leading-relaxed text-[#665B69]">
                                {prod.description}
                              </p>

                              <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] font-medium text-[#564D58]">
                                {prod.individual_mentorships_count > 0 &&
                                prod.mentorship_format !== 'conteudo' ? (
                                  <span className="inline-flex items-center gap-1 rounded-lg bg-[#F4ECF6] px-2 py-1 text-[#3E0049]">
                                    <Sparkles className="h-3 w-3" />
                                    {prod.individual_mentorships_count} 1:1
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 rounded-lg bg-[#FAF6EC] px-2 py-1 text-[#945D06]">
                                    Somente cursos (sem sessões)
                                  </span>
                                )}
                                <span className="rounded-lg bg-[#F3EFEA] px-2 py-1">
                                  {prod.access_duration_days
                                    ? `${prod.access_duration_days} dias`
                                    : 'Contínuo'}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="flex w-full items-center justify-between border-t border-[#EFEAE4] bg-[#FAF8F5] px-4 py-3">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#665B69]">
                              Investimento
                            </span>
                            <span className="whitespace-nowrap text-base font-bold text-[#3E0049]">
                              {formatPriceWithCycle(prod.price_cents, prod.billing_cycle)}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                <Button
                  type="button"
                  fullWidth
                  size="lg"
                  disabled={!selectedProduct}
                  onClick={() => {
                    setError('');
                    setStep(2);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                >
                  Continuar com esta mentoria
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            )}

            {/* STEP 2: CUSTOMER DATA */}
            {step === 2 && selectedProduct && (
              <form onSubmit={handleAdvanceToPayment} className="animate-fade-slide space-y-4">
                {!isDirectLinkMode && (
                  <Card
                    padding="sm"
                    className="flex flex-wrap items-center justify-between gap-3 border-[#E3D0E8] bg-[#FAF6FB]"
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[#A86F05]">
                        Mentoria selecionada
                      </p>
                      <p className="truncate text-sm font-semibold text-[#3E0049]">
                        {selectedProduct.name} •{' '}
                        {formatPriceWithCycle(
                          selectedProduct.price_cents,
                          selectedProduct.billing_cycle,
                        )}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setError('');
                        setStep(1);
                      }}
                    >
                      Alterar
                    </Button>
                  </Card>
                )}

                {shouldCollectCustomerData ? (
                  <Card padding="sm" className="space-y-3 sm:p-5 sm:space-y-4">
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h1 className="font-display text-2xl font-semibold text-[#3E0049] sm:text-3xl">
                          Seus Dados de Acesso
                        </h1>
                        {isMemberSession && (
                          <button
                            type="button"
                            onClick={() => {
                              setUseCustomCustomerForm(false);
                              setError('');
                            }}
                            className="text-xs font-semibold text-[#3E0049] underline"
                          >
                            Usar minha conta atual
                          </button>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-[#665B69]">
                        {user?.role === 'admin'
                          ? 'Modo visualização/teste: preencha os dados do cliente para iniciar o pedido.'
                          : (
                              <>
                                Já tem conta?{' '}
                                <Link to="/membros/login" className="font-semibold text-[#3E0049] underline">
                                  Faça login primeiro
                                </Link>
                                .
                              </>
                            )}
                      </p>
                    </div>
                    <Input
                      label="Nome completo"
                      name="customer_full_name"
                      autoComplete="off"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      required
                    />
                    <Input
                      label="E-mail"
                      name="customer_email"
                      type="email"
                      autoComplete="off"
                      placeholder="cliente@exemplo.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                    />
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Input
                        label="CPF"
                        name="customer_cpf"
                        inputMode="numeric"
                        autoComplete="off"
                        placeholder="000.000.000-00"
                        maxLength={14}
                        value={cpf}
                        onChange={(e) => setCpf(formatCpfMask(e.target.value))}
                        required
                      />
                      <Input
                        label="WhatsApp"
                        name="customer_phone"
                        type="tel"
                        autoComplete="off"
                        placeholder="(11) 99999-9999"
                        maxLength={19}
                        value={phone}
                        onChange={(e) => setPhone(formatPhoneBrMask(e.target.value))}
                        required
                      />
                    </div>
                    <Input
                      label="Crie sua senha de acesso (mínimo 8 caracteres)"
                      name="customer_new_password"
                      type="password"
                      autoComplete="new-password"
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                    />
                    <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-[#564D58]">
                      <input
                        type="checkbox"
                        checked={lgpdConsent}
                        onChange={(e) => setLgpdConsent(e.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-[#3E0049]"
                        required
                      />
                      <span>
                        Concordo com os{' '}
                        <Link
                          to="/termos"
                          target="_blank"
                          className="font-semibold text-[#3E0049] underline"
                        >
                          Termos de Uso
                        </Link>{' '}
                        e com a{' '}
                        <Link
                          to="/privacidade"
                          target="_blank"
                          className="font-semibold text-[#3E0049] underline"
                        >
                          Política de Privacidade (LGPD)
                        </Link>
                        .
                      </span>
                    </label>
                  </Card>
                ) : (
                  <Card className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h1 className="font-display text-2xl font-semibold text-[#3E0049]">
                        Confirmar Conta
                      </h1>
                      <button
                        type="button"
                        onClick={() => {
                          setUseCustomCustomerForm(true);
                          setError('');
                        }}
                        className="text-xs font-semibold text-[#3E0049] underline"
                      >
                        Preencher outros dados
                      </button>
                    </div>
                    <p className="text-sm text-[#564D58]">
                      Comprando como <strong className="text-[#1F1722]">{user?.fullName}</strong> (
                      {user?.email}).
                    </p>
                  </Card>
                )}

                {error && (
                  <div className="rounded-xl border border-[#F2CAD0] bg-[#FDF0F2] px-4 py-3 text-sm text-[#942435]">
                    {error}
                  </div>
                )}

                  <div className="flex flex-col-reverse gap-2.5 sm:flex-row">
                    {!isDirectLinkMode && (
                      <Button
                        type="button"
                        variant="outline"
                        fullWidth
                        onClick={() => {
                          setError('');
                          setStep(1);
                        }}
                      >
                        Voltar
                      </Button>
                    )}
                    <Button type="submit" fullWidth size="lg">
                      Ir para pagamento
                      <ArrowRight className="h-4 w-4" />
                    </Button>
                  </div>
              </form>
            )}

            {/* STEP 3: PAYMENT METHOD */}
            {step === 3 && selectedProduct && (
              <form onSubmit={handleCheckout} className="animate-fade-slide space-y-4">
                <Card
                  padding="sm"
                  className="space-y-2 border-[#E3D0E8] bg-[#FAF6FB]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[#A86F05]">
                        Resumo do pedido
                      </p>
                      <p className="text-sm font-semibold text-[#3E0049]">{selectedProduct.name}</p>
                      <p className="text-xs text-[#665B69]">
                        {user ? user.email : `${fullName} • ${email}`}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      {appliedCoupon && (
                        <p className="text-[11px] text-[#746978] line-through">
                          {formatCurrencyBrl(appliedCoupon.originalAmountCents)}
                        </p>
                      )}
                      <span className="text-sm font-bold text-[#3E0049]">
                        {paymentMethod === 'credit_card'
                          ? formatCurrencyBrl(selectedCardQuote.totalAmountCents)
                          : appliedCoupon
                            ? formatCurrencyBrl(appliedCoupon.finalAmountCents)
                            : formatPriceWithCycle(
                                selectedProduct.price_cents,
                                selectedProduct.billing_cycle,
                              )}
                      </span>
                      {paymentMethod === 'credit_card' && (
                        <p className="text-[11px] font-medium text-[#7A5106]">
                          {selectedCardQuote.installments}x de{' '}
                          {formatCurrencyBrl(selectedCardQuote.installmentAmountCents)}
                          {selectedCardQuote.passThroughApplied ? ' c/ taxa' : ''}
                        </p>
                      )}
                    </div>
                  </div>

                  {paymentMethod === 'credit_card' && selectedCardQuote.passThroughApplied && (
                    <div className="space-y-1 border-t border-[#E3D0E8]/70 pt-2 text-[11px]">
                      <div className="flex items-center justify-between gap-2 text-[#594E5C]">
                        <span>Valor do programa{appliedCoupon ? ' (com cupom)' : ''}</span>
                        <span className="font-semibold text-[#1F1722]">
                          {formatCurrencyBrl(selectedCardQuote.baseAmountCents)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[#7A5106]">
                        <span>
                          Taxa / juros do cartão ({selectedCardQuote.installments}x •{' '}
                          {formatPercentBr(selectedCardQuote.feeRatePercent)})
                        </span>
                        <span className="font-semibold">
                          +{formatCurrencyBrl(selectedCardQuote.feeCents)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 font-bold text-[#3E0049]">
                        <span>Total no cartão</span>
                        <span>{formatCurrencyBrl(selectedCardQuote.totalAmountCents)}</span>
                      </div>
                    </div>
                  )}

                  {/* Coupon Box */}
                  <div className="border-t border-[#E3D0E8]/70 pt-2.5">
                    {appliedCoupon ? (
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-[#C5E4D3] bg-[#F4FBF7] px-3 py-2 text-xs text-[#17553B]">
                        <span className="inline-flex items-center gap-1.5 font-semibold">
                          <Tag className="h-3.5 w-3.5" />
                          Cupom <strong>{appliedCoupon.code}</strong> aplicado (-
                          {formatCurrencyBrl(appliedCoupon.discountCents)})
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setAppliedCoupon(null);
                            setCouponInput('');
                            setCouponError('');
                          }}
                          aria-label="Remover cupom"
                          className="rounded-md p-1 text-[#594E5C] hover:bg-white hover:text-[#942435]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            placeholder="Possui cupom de desconto? Ex.: INSTA10"
                            value={couponInput}
                            onChange={(e) => {
                              setCouponInput(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''));
                              setCouponError('');
                            }}
                            className="min-h-[38px] flex-1 rounded-xl border border-[#D8CCDC] bg-white px-3 text-xs font-medium text-[#1F1722] outline-none focus:border-[#3E0049]"
                          />
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            loading={couponLoading}
                            disabled={!couponInput.trim()}
                            onClick={() => void validateCouponCode(couponInput, selectedProduct.id)}
                          >
                            Aplicar
                          </Button>
                        </div>
                        {couponError && (
                          <p className="text-[11px] font-medium text-[#942435]">{couponError}</p>
                        )}
                      </div>
                    )}
                  </div>
                </Card>

                <Card className="space-y-3">
                  <h1 className="font-display text-3xl font-semibold text-[#3E0049]">
                    Forma de Pagamento
                  </h1>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('pix')}
                      className={`flex min-h-[68px] flex-col items-center justify-center gap-1 rounded-xl border px-3 py-2.5 text-sm font-semibold transition ${
                        paymentMethod === 'pix'
                          ? 'border-[#3E0049] bg-[#F4ECF6] text-[#3E0049] ring-2 ring-[#3E0049]/15'
                          : 'border-[#E8E1D9] bg-white text-[#564D58] hover:border-[#C7B7CA]'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <PaymentMethodIcon method="pix" size={24} />
                        <span>Pix</span>
                      </div>
                      <span className="text-[11px] font-medium text-[#1C6445]">
                        Sem taxas • {formatCurrencyBrl(subtotalCents)}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('credit_card')}
                      className={`flex min-h-[68px] flex-col items-center justify-center gap-1 rounded-xl border px-3 py-2.5 text-sm font-semibold transition ${
                        paymentMethod === 'credit_card'
                          ? 'border-[#3E0049] bg-[#F4ECF6] text-[#3E0049] ring-2 ring-[#3E0049]/15'
                          : 'border-[#E8E1D9] bg-white text-[#564D58] hover:border-[#C7B7CA]'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <PaymentMethodIcon method="credit_card" size={24} />
                        <span>Cartão de Crédito</span>
                      </div>
                      <span className="text-[11px] font-medium text-[#665B69]">
                        Em até {cardFeeConfig.maxInstallments}x
                        {cardFeeConfig.passThroughEnabled ? ' c/ taxa' : ' sem juros'}
                      </span>
                    </button>
                  </div>

                  {paymentMethod === 'credit_card' && (
                    <div className="space-y-3 rounded-2xl border border-[#DFD2E3] bg-[#FCF9FD] p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-bold uppercase tracking-wide text-[#3E0049]">
                          Escolha o parcelamento (1x a {cardFeeConfig.maxInstallments}x)
                        </p>
                        {cardFeeConfig.passThroughEnabled && (
                          <span className="rounded-full bg-[#FEF6E6] px-2.5 py-0.5 text-[10px] font-semibold text-[#945D06]">
                            Taxas do cartão incluídas
                          </span>
                        )}
                      </div>

                      <div className="grid gap-2 sm:grid-cols-2">
                        {cardInstallmentOptions.map((opt) => {
                          const active = selectedCardQuote.installments === opt.installments;
                          return (
                            <button
                              key={opt.installments}
                              type="button"
                              onClick={() => setCardInstallments(opt.installments)}
                              className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition ${
                                active
                                  ? 'border-[#3E0049] bg-[#F4ECF6] ring-1 ring-[#3E0049]'
                                  : 'border-[#E6DFD6] bg-white hover:border-[#C7B7CA]'
                              }`}
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-[#3E0049]">
                                  {opt.installments}x de {formatCurrencyBrl(opt.installmentAmountCents)}
                                </p>
                                <p className="text-[11px] text-[#594E5C]">
                                  Total: <strong>{formatCurrencyBrl(opt.totalAmountCents)}</strong>
                                </p>
                              </div>
                              <div className="shrink-0 text-right">
                                {opt.passThroughApplied ? (
                                  <span className="rounded-md bg-[#FEF6E6] px-1.5 py-0.5 text-[10px] font-semibold text-[#945D06]">
                                    +{formatCurrencyBrl(opt.feeCents)}
                                  </span>
                                ) : (
                                  <span className="rounded-md bg-[#ECF7F1] px-1.5 py-0.5 text-[10px] font-semibold text-[#1C6445]">
                                    Sem juros
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      <div className="space-y-1.5 rounded-xl border border-[#E6DFD6] bg-white p-3 text-xs">
                        <div className="flex items-center justify-between gap-2 text-[#594E5C]">
                          <span>Valor do programa</span>
                          <span className="font-semibold text-[#1F1722]">
                            {formatCurrencyBrl(selectedCardQuote.baseAmountCents)}
                          </span>
                        </div>
                        {selectedCardQuote.passThroughApplied && (
                          <div className="flex items-center justify-between gap-2 text-[#7A5106]">
                            <span>
                              Taxa / juros do cartão ({selectedCardQuote.installments}x •{' '}
                              {formatPercentBr(selectedCardQuote.feeRatePercent)})
                            </span>
                            <span className="font-semibold">
                              +{formatCurrencyBrl(selectedCardQuote.feeCents)}
                            </span>
                          </div>
                        )}
                        <div className="flex items-center justify-between gap-2 border-t border-[#EFEAE4] pt-2 text-sm font-bold text-[#3E0049]">
                          <span>
                            Total a pagar ({selectedCardQuote.installments}x de{' '}
                            {formatCurrencyBrl(selectedCardQuote.installmentAmountCents)})
                          </span>
                          <span>{formatCurrencyBrl(selectedCardQuote.totalAmountCents)}</span>
                        </div>
                        {selectedCardQuote.passThroughApplied && (
                          <p className="pt-0.5 text-[11px] text-[#1C6445]">
                            Dica: no <strong>Pix</strong> você paga{' '}
                            <strong>{formatCurrencyBrl(subtotalCents)}</strong> à vista, sem taxas de
                            cartão.
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                  {configuredGateways.length > 1 && (
                    <div className="space-y-1.5 pt-1">
                      <p className="text-xs font-semibold text-[#594E5C]">
                        Processador / Gateway de Pagamento
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {configuredGateways.map((gw) => (
                          <button
                            key={gw.name}
                            type="button"
                            onClick={() => setSelectedGateway(gw.name)}
                            className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                              selectedGateway === gw.name
                                ? 'border-[#3E0049] bg-[#3E0049] text-white'
                                : 'border-[#DDD3C8] bg-white text-[#433946]'
                            }`}
                          >
                            {gw.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <p className="flex items-center gap-1.5 text-xs text-[#665B69]">
                    <ShieldCheck className="h-4 w-4 shrink-0 text-[#1C6445]" />
                    Ambiente seguro. Nenhum dado completo de cartão é armazenado na plataforma.
                  </p>
                </Card>

                <Card padding="sm" className="flex items-center gap-3 border-[#F0DCAD] bg-[#FFFDF8]">
                  <img
                    src={seloGarantia}
                    alt="Selo Garantia 7 Dias"
                    className="h-14 w-14 shrink-0 object-contain"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#3E0049]">
                      Garantia incondicional de 7 dias
                    </p>
                    <p className="text-[11px] leading-relaxed text-[#564D58]">
                      Reembolso integral dentro de 7 dias corridos após a compra.{' '}
                      <Link to="/reembolso" target="_blank" className="font-semibold text-[#3E0049] underline">
                        Ler política
                      </Link>
                      .
                    </p>
                  </div>
                </Card>

                {error && (
                  <div className="rounded-xl border border-[#F2CAD0] bg-[#FDF0F2] px-4 py-3 text-sm text-[#942435]">
                    {error}
                  </div>
                )}

                <div className="flex flex-col-reverse gap-2.5 pt-1 sm:flex-row">
                  <Button
                    type="button"
                    variant="outline"
                    fullWidth
                    onClick={() => {
                      setError('');
                      setStep(2);
                    }}
                  >
                    Voltar
                  </Button>
                  <Button type="submit" fullWidth size="lg" loading={submitting}>
                    {paymentMethod === 'credit_card'
                      ? `Pagar no Cartão — ${formatCurrencyBrl(selectedCardQuote.totalAmountCents)} (${selectedCardQuote.installments}x de ${formatCurrencyBrl(selectedCardQuote.installmentAmountCents)})`
                      : `Continuar para pagamento (${formatCurrencyBrl(subtotalCents)})`}
                  </Button>
                </div>
              </form>
            )}
          </div>
        )}
      </main>

      {/* Checkout Footer */}
      <footer className="mt-auto border-t border-[#E8E1D9] bg-white px-4 py-8 pb-[max(2rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto flex max-w-2xl flex-col items-center gap-4 text-center">
          <BrandLogo variant="transparent" size="sm" />
          <p className="inline-flex items-center gap-1.5 text-xs text-[#665B69]">
            <Lock className="h-3.5 w-3.5 text-[#1C6445]" />
            Pagamento processado em ambiente protegido • Liberação automática na área de membros
          </p>
          <div className="flex flex-wrap items-center justify-center gap-4 text-xs text-[#746978]">
            <Link to="/" className="hover:text-[#3E0049]">
              Página inicial
            </Link>
            <span>•</span>
            <Link to="/membros/login" className="hover:text-[#3E0049]">
              Já sou membro
            </Link>
            <span>•</span>
            <Link to="/termos" className="hover:text-[#3E0049]">
              Termos de Uso
            </Link>
            <span>•</span>
            <Link to="/privacidade" className="hover:text-[#3E0049]">
              Privacidade (LGPD)
            </Link>
            <span>•</span>
            <Link to="/reembolso" className="hover:text-[#3E0049]">
              Reembolso (7 dias)
            </Link>
          </div>
          <p className="text-[11px] text-[#9A909D]">
            © {new Date().getFullYear()} Mentoria ELO
          </p>
        </div>
      </footer>
      {/* Credit Card Modal */}
      <BottomSheet
        open={
          cardModalOpen &&
          Boolean(paymentOrder) &&
          !(paymentOrder?.accessUnlocked || paymentOrder?.status === 'approved')
        }
        onClose={() => setCardModalOpen(false)}
        title="Pagamento com Cartão"
        subtitle={
          paymentOrder
            ? `Total: ${formatCurrencyBrl(paymentOrder.amountCents)}${
                (paymentOrder.installments ?? 1) > 1
                  ? ` (${paymentOrder.installments}x de ${formatCurrencyBrl(
                      paymentOrder.installmentAmountCents ??
                        Math.round(paymentOrder.amountCents / (paymentOrder.installments ?? 1)),
                    )})`
                  : ''
              }`
            : undefined
        }
        maxWidthClass="sm:max-w-md"
      >
        {paymentOrder && (
          <div className="space-y-3">
            {paymentOrder.gateway === 'mercadopago' && config?.mercadoPagoPublicKey ? (
              <TransparentCardForm
                publicKey={config.mercadoPagoPublicKey}
                paymentId={paymentOrder.id}
                amountCents={paymentOrder.amountCents}
                baseAmountCents={paymentOrder.baseAmountCents ?? paymentOrder.amountCents}
                initialInstallments={paymentOrder.installments ?? cardInstallments}
                cardFeeConfig={cardFeeConfig}
                defaultHolderName={user?.fullName || fullName}
                defaultEmail={user?.email || email}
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
                  await refreshStatus();
                }}
                onPendingOrRefused={(status, detail) => {
                  setPaymentOrder((prev) =>
                    prev
                      ? {
                          ...prev,
                          status,
                          message:
                            status === 'refused'
                              ? `Pagamento não autorizado${detail ? ` (${detail})` : ''}. Verifique os dados do cartão ou tente outro.`
                              : 'Pagamento em análise pelo emissor. Aguarde a confirmação automática.',
                        }
                      : prev,
                  );
                  if (status === 'refused') {
                    showToast('Pagamento recusado. Confira os dados do cartão.', 'error');
                  } else {
                    setCardModalOpen(false);
                  }
                }}
              />
            ) : paymentOrder.checkoutUrl ? (
              <>
                <div className="rounded-2xl border border-[#DFD2E3] bg-[#FAF6FB] p-4 text-xs leading-relaxed text-[#433946]">
                  Para sua segurança (PCI-DSS), os dados do cartão são preenchidos diretamente no
                  ambiente criptografado do gateway ({paymentOrder.gateway.toUpperCase()}).
                </div>
                <a
                  href={paymentOrder.checkoutUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="block"
                >
                  <Button fullWidth size="lg">
                    <CreditCard className="h-4 w-4" />
                    Preencher dados do cartão
                    <ExternalLink className="h-4 w-4" />
                  </Button>
                </a>
                <Button type="button" variant="outline" fullWidth onClick={refreshStatus}>
                  Já preenchi e paguei — Verificar
                </Button>
              </>
            ) : (
              <>
                <div className="rounded-2xl border border-[#F0DCAD] bg-[#FFFDF6] p-4 text-xs leading-relaxed text-[#6B4B06]">
                  <p className="font-semibold text-[#3E0049]">
                    Gateway de cartão ainda não configurado neste ambiente
                  </p>
                  <p className="mt-1">
                    {paymentOrder.message ||
                      'Configure o Access Token do Mercado Pago (ou Stripe) no painel Admin → Gateways para abrir o formulário seguro de cartão.'}
                  </p>
                </div>
                {config?.isDevelopment && paymentOrder.mode === 'dev_sandbox' && (
                  <Button
                    type="button"
                    variant="gold"
                    fullWidth
                    size="lg"
                    onClick={confirmDevSandboxWebhook}
                  >
                    Simular Pagamento Aprovado (Dev)
                  </Button>
                )}
              </>
            )}

            <Button type="button" variant="ghost" size="sm" fullWidth onClick={handleBackStep}>
              <ArrowLeft className="h-4 w-4" />
              Voltar e trocar método
            </Button>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
