import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  CalendarClock,
  Camera,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  CreditCard,
  Download,
  Eye,
  Gift,
  LogOut,
  MessageSquareQuote,
  Package,
  RefreshCw,
  RotateCcw,
  Shield,
  ShoppingBag,
  Sparkles,
  Star,
  User,
} from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Input, Textarea } from '../../components/ui/Input';
import { BottomSheet } from '../../components/ui/BottomSheet';
import { PageSkeleton } from '../../components/ui/PageSkeleton';
import { PushDeviceControl } from '../../components/ui/PushDeviceControl';
import { PaymentMethodIcon } from '../../components/ui/PaymentMethodIcon';
import { CertificatePreviewModal } from '../../components/certificates/CertificatePreviewModal';
import {
  RenewalCheckoutModal,
  type RenewableSubscriptionInfo,
} from '../../components/member/RenewalCheckoutModal';
import {
  TestimonialPromptModal,
  type MemberTestimonialPrompt,
} from '../../components/member/TestimonialPromptModal';
import {
  MemberDiagnosticModal,
  type MemberDiagnosticData,
} from '../../components/member/MemberDiagnosticModal';
import {
  downloadCertificatePdf,
  type CertificateRenderInput,
} from '../../lib/certificateGenerator';
import {
  apiFetch,
  ApiError,
  BILLING_CYCLE_LABELS,
  formatCurrencyBrl,
  formatDateTimeSp,
  formatPhoneBrMask,
  type BillingCycle,
} from '../../lib/api';
import { usePageState } from '../../lib/pageCache';
import { uploadFileSmart } from '../../lib/r2Upload';
import { useAuth } from '../../context/AuthContext';
import { useConfig } from '../../context/ConfigContext';
import { useToast } from '../../context/ToastContext';

type ProfileSection = 'hub' | 'gifts' | 'purchases' | 'certificates' | 'personal' | 'security';

interface MemberGiftItem {
  kind: 'module' | 'lesson';
  id: string;
  moduleId: string;
  lessonId: string | null;
  title: string;
  moduleTitle: string;
  description: string;
  contentType?: string;
  coverImageUrl: string | null;
  totalLessons?: number;
  linkUrl: string;
}

interface RefundRequestInfo {
  id: string;
  payment_id: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  admin_notes: string;
  purchase_date_at: string;
  eligible_until: string;
  requested_at: string;
  reviewed_at: string | null;
}

interface PaymentWithRefund {
  id: string;
  product_id?: string;
  product_name: string;
  billing_cycle?: BillingCycle;
  amount_cents: number;
  base_amount_cents?: number | null;
  installments?: number;
  card_fee_cents?: number;
  card_fee_rate_percent?: number;
  original_amount_cents?: number | null;
  discount_cents?: number;
  coupon_code?: string | null;
  gateway: string;
  payment_method: string;
  provider_payment_id?: string | null;
  card_brand?: string | null;
  card_last4?: string | null;
  notes?: string | null;
  status: string;
  paid_at: string | null;
  created_at: string;
  refundWindow: {
    purchaseDateAt: string;
    eligibleUntil: string;
    within7Days: boolean;
    daysSincePurchase: number;
    daysRemaining: number;
  };
  refundRequest: RefundRequestInfo | null;
}

interface EnrollmentRow {
  id: string;
  product_id: string;
  product_name: string;
  product_slug?: string;
  billing_cycle?: BillingCycle;
  price_cents?: number;
  access_duration_days?: number | null;
  individual_mentorships_count?: number;
  individual_mentorships_granted?: number;
  payment_id: string | null;
  status: string;
  is_expired?: boolean;
  expires_at: string | null;
  granted_at: string;
}

interface ProfileData {
  user: {
    id: string;
    fullName: string;
    email: string;
    phone: string;
    avatarUrl: string | null;
    status: string;
  };
  enrollments: EnrollmentRow[];
  gifts?: MemberGiftItem[];
  payments: PaymentWithRefund[];
  sessionsProgress?: {
    granted?: number;
    completed: number;
    scheduled: number;
    remaining?: number;
    requiredForCertificate: number;
    eligible: boolean;
  };
  certificates?: Array<{
    id: string;
    certificate_code: string;
    participant_name: string;
    program_name: string;
    workload_hours: number;
    completion_date: string;
    issued_at: string;
  }>;
  testimonialPrompt?: MemberTestimonialPrompt;
}

const PAY_STATUS_LABEL: Record<
  string,
  { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }
> = {
  approved: { label: 'Aprovado', tone: 'success' },
  pending: { label: 'Pendente', tone: 'warning' },
  refused: { label: 'Recusado', tone: 'danger' },
  refunded: { label: 'Reembolsado', tone: 'neutral' },
  canceled: { label: 'Cancelado', tone: 'neutral' },
};

const REFUND_STATUS_LABEL: Record<
  RefundRequestInfo['status'],
  { label: string; tone: 'warning' | 'success' | 'danger' }
> = {
  pending: { label: 'Reembolso em análise', tone: 'warning' },
  approved: { label: 'Reembolso aprovado', tone: 'success' },
  rejected: { label: 'Reembolso recusado', tone: 'danger' },
};

const GATEWAY_LABELS: Record<string, string> = {
  mercadopago: 'Mercado Pago',
  efi: 'Efí Bank',
  stripe: 'Stripe',
  manual: 'Manual / Administração',
};

function daysUntilExpiry(expiresAt: string | null): number | null {
  if (!expiresAt) return null;
  const diff = new Date(expiresAt).getTime() - Date.now();
  return Math.ceil(diff / 86_400_000);
}

export function MemberProfilePage() {
  const { refreshUser, logout } = useAuth();
  const { config } = useConfig();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [section, setSection] = useState<ProfileSection>('hub');
  const [profile, setProfile] = usePageState<ProfileData | null>('member/profile', 'profile', null);
  const [fullName, setFullName] = useState(profile?.user.fullName ?? '');
  const [phone, setPhone] = useState(formatPhoneBrMask(profile?.user.phone ?? ''));
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [changingPass, setChangingPass] = useState(false);
  const [previewCert, setPreviewCert] = useState<CertificateRenderInput | null>(null);

  // Transaction detail & nested refund modal
  const [selectedPayment, setSelectedPayment] = useState<PaymentWithRefund | null>(null);
  const [refundModalOpen, setRefundModalOpen] = useState(false);
  const [refundReason, setRefundReason] = useState('');
  const [submittingRefund, setSubmittingRefund] = useState(false);

  // Monthly renewal checkout modal
  const [renewTarget, setRenewTarget] = useState<RenewableSubscriptionInfo | null>(null);
  const [evalModalOpen, setEvalModalOpen] = useState(false);
  const [diagnostic, setDiagnostic] = usePageState<MemberDiagnosticData | null>('member/profile', 'diagnostic', null);
  const [diagnosticOpen, setDiagnosticOpen] = useState(false);

  async function loadProfile() {
    const [res, diagRes] = await Promise.all([
      apiFetch<ProfileData>('/api/member/profile'),
      apiFetch<{ diagnostic: MemberDiagnosticData | null }>('/api/member/diagnostic').catch(() => ({
        diagnostic: null,
      })),
    ]);
    setProfile(res);
    // Only refresh fields the member has not edited since the data on screen was loaded
    const shown = profile?.user;
    const maskedPhone = formatPhoneBrMask(res.user.phone ?? '');
    setFullName((v) => (!shown || v === shown.fullName ? res.user.fullName : v));
    setPhone((v) => (!shown || v === formatPhoneBrMask(shown.phone ?? '') ? maskedPhone : v));
    setDiagnostic(diagRes.diagnostic);
  }

  useEffect(() => {
    void loadProfile();
  }, []);

  useEffect(() => {
    if (!profile) return;
    if (searchParams.get('renovar') === '1') {
      const monthly =
        profile.enrollments.find((en) => en.billing_cycle === 'mensal' && en.status !== 'revoked') ??
        null;
      if (monthly) {
        openRenewalModal(monthly);
      } else {
        setSection('purchases');
      }
      const next = new URLSearchParams(searchParams);
      next.delete('renovar');
      setSearchParams(next, { replace: true });
    }
  }, [profile, searchParams]);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await apiFetch('/api/member/profile', {
        method: 'PUT',
        body: JSON.stringify({ fullName, phone }),
      });
      await refreshUser();
      await loadProfile();
      showToast('Dados atualizados com sucesso.', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao atualizar perfil.', 'error');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleAvatarChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await uploadFileSmart({
        file,
        scope: 'avatar',
        presignEndpoint: '/api/member/uploads/presign',
        fallbackEndpoint: '/api/member/profile/avatar',
        fallbackFieldName: 'avatar',
        confirmEndpoint: '/api/member/profile/avatar',
        confirmPayloadKey: 'avatarUrl',
      });
      if (res.url) {
        setProfile((prev) =>
          prev ? { ...prev, user: { ...prev.user, avatarUrl: res.url } } : prev,
        );
      }
      await refreshUser();
      showToast('Foto de perfil atualizada.', 'success');
    } catch (err) {
      showToast(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Erro ao enviar foto.',
        'error',
      );
    }
  }

  async function handlePasswordChange(e: React.FormEvent) {
    e.preventDefault();
    setChangingPass(true);
    try {
      await apiFetch('/api/member/profile/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      showToast('Senha alterada com sucesso.', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao alterar senha.', 'error');
    } finally {
      setChangingPass(false);
    }
  }

  async function handleSubmitRefund(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPayment) return;
    setSubmittingRefund(true);
    try {
      await apiFetch('/api/member/refund-requests', {
        method: 'POST',
        body: JSON.stringify({
          paymentId: selectedPayment.id,
          reason: refundReason,
        }),
      });
      showToast('Solicitação de reembolso enviada para nossa central de análise.', 'success');
      setRefundModalOpen(false);
      setSelectedPayment(null);
      setRefundReason('');
      await loadProfile();
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : 'Não foi possível enviar o pedido de reembolso.',
        'error',
      );
    } finally {
      setSubmittingRefund(false);
    }
  }

  async function handleLogout() {
    await logout('member');
    navigate('/app/entrar');
  }

  function openRenewalModal(en: EnrollmentRow) {
    setRenewTarget({
      productId: en.product_id,
      productName: en.product_name,
      priceCents: en.price_cents ?? 59700,
      sessionsPerCycle: en.individual_mentorships_count || 2,
      durationDays: en.access_duration_days || 30,
      isExpired: Boolean(en.is_expired || en.status === 'expired'),
    });
  }

  if (!profile) {
    return <PageSkeleton variant="detail" />;
  }

  const primarySubscription =
    profile.enrollments.find((en) => en.status === 'active' && !en.is_expired) ??
    profile.enrollments.find((en) => en.status !== 'revoked') ??
    null;

  const isMonthlySub = primarySubscription?.billing_cycle === 'mensal';
  const subExpired = Boolean(
    primarySubscription && (primarySubscription.is_expired || primarySubscription.status === 'expired'),
  );
  const expiryDays = primarySubscription ? daysUntilExpiry(primarySubscription.expires_at) : null;
  const certCount = profile.certificates?.length ?? 0;
  const gifts = profile.gifts ?? [];
  const submittedFeedback = profile.testimonialPrompt?.submitted ?? null;

  function renderSubHeader(title: string, subtitle: string) {
    return (
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setSection('hub')}
          className="inline-flex items-center gap-1.5 rounded-full border border-[#DFD2E3] bg-white px-3 py-1.5 text-xs font-semibold text-[#3E0049] transition hover:bg-[#FAF5FC]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Voltar para Meu Perfil
        </button>
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#3E0049]">{title}</h1>
          <p className="text-xs text-[#594E5C] sm:text-sm">{subtitle}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-fade-slide">
      {section === 'hub' && (
        <>
          {/* Luxury Identity Hero */}
          <Card className="relative overflow-hidden border-[#5D136B]/25 bg-gradient-to-br from-[#3E0049] via-[#4C0659] to-[#2B0033] p-5 text-white shadow-[0_16px_36px_rgba(41,0,49,0.18)]">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-[#C98C0E]/20 blur-2xl"
            />
            <div className="relative z-10 flex items-center gap-4">
              <div className="relative shrink-0">
                {profile.user.avatarUrl ? (
                  <img
                    src={profile.user.avatarUrl}
                    alt={profile.user.fullName}
                    className="h-16 w-16 rounded-full border-2 border-[#F0DCAD]/60 object-cover"
                  />
                ) : (
                  <div className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-[#F0DCAD]/50 bg-white/15 font-display text-2xl font-bold text-[#F6D37E]">
                    {profile.user.fullName.charAt(0).toUpperCase()}
                  </div>
                )}
                <label
                  aria-label="Alterar foto de perfil"
                  className="absolute -bottom-1 -right-1 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-white/80 bg-[#C98C0E] text-white shadow transition hover:bg-[#A86F05]"
                >
                  <Camera className="h-3.5 w-3.5" />
                  <input type="file" accept="image/*" className="hidden" onChange={handleAvatarChange} />
                </label>
              </div>
              <div className="min-w-0 flex-1">
                <span className="inline-flex items-center gap-1 rounded-full border border-[#4ADE80]/40 bg-[#1C6445]/35 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#86EFAC]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#4ADE80]" />
                  Conta ativa
                </span>
                <h1 className="mt-1.5 truncate font-display text-2xl font-semibold text-white">
                  {profile.user.fullName}
                </h1>
                <p className="truncate text-xs text-white/75">{profile.user.email}</p>
              </div>
            </div>
          </Card>

          {/* Active Subscription Showcase Card */}
          <Card className="border-[#E4D8C6] bg-gradient-to-b from-[#FFFDF9] to-white p-4 shadow-[0_10px_28px_rgba(41,0,49,0.05)] sm:p-5">
            {primarySubscription ? (
              <div className="space-y-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#A86F05]">
                      Sua Assinatura
                    </p>
                    <h2 className="mt-0.5 font-display text-xl font-semibold text-[#3E0049]">
                      {primarySubscription.product_name}
                    </h2>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {primarySubscription.billing_cycle && (
                      <Badge tone="plum">
                        {BILLING_CYCLE_LABELS[primarySubscription.billing_cycle] ??
                          primarySubscription.billing_cycle}
                      </Badge>
                    )}
                    <Badge tone={subExpired ? 'danger' : 'success'}>
                      {subExpired ? 'Expirado' : 'Ativo'}
                    </Badge>
                  </div>
                </div>

                <div className="grid gap-2 rounded-2xl border border-[#EFEAE4] bg-[#FAF8F5] p-3 text-xs sm:grid-cols-2">
                  <div className="flex items-center gap-2">
                    <CalendarClock
                      className={`h-4 w-4 shrink-0 ${subExpired ? 'text-[#942435]' : 'text-[#A86F05]'}`}
                    />
                    <div>
                      <p className="text-[11px] text-[#665B69]">
                        {subExpired ? 'Expiração' : 'Validade do acesso'}
                      </p>
                      <p className="font-semibold text-[#1F1722]">
                        {primarySubscription.expires_at
                          ? `${subExpired ? 'Expirou em' : 'Até'} ${formatDateTimeSp(primarySubscription.expires_at).date}${
                              !subExpired && expiryDays !== null && expiryDays > 0
                                ? ` (${expiryDays} dia${expiryDays === 1 ? '' : 's'})`
                                : ''
                            }`
                          : 'Acesso contínuo'}
                      </p>
                    </div>
                  </div>
                  {profile.sessionsProgress && (
                    <div className="flex items-center gap-2">
                      <Sparkles className="h-4 w-4 shrink-0 text-[#3E0049]" />
                      <div>
                        <p className="text-[11px] text-[#665B69]">Sessões 1:1</p>
                        <p className="font-semibold text-[#1F1722]">
                          {profile.sessionsProgress.completed} realizadas •{' '}
                          {profile.sessionsProgress.remaining ?? 0} disponíveis
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                {isMonthlySub && (
                  <div className="space-y-2 border-t border-[#EFEAE4] pt-3">
                    {subExpired ? (
                      <div className="rounded-xl border border-[#F2CAD0] bg-[#FDF0F2] px-3 py-2 text-xs text-[#942435]">
                        Sua mensalidade expirou. Renove via Pix ou Cartão para liberar mais{' '}
                        {primarySubscription.access_duration_days || 30} dias e contabilizar{' '}
                        <strong>+{primarySubscription.individual_mentorships_count || 2} sessões</strong>.
                      </div>
                    ) : (
                      <p className="text-[11px] text-[#594E5C]">
                        Plano mensal: ao renovar para o próximo mês, você soma{' '}
                        <strong>+{primarySubscription.individual_mentorships_count || 2} sessões</strong>{' '}
                        e estende sua validade em {primarySubscription.access_duration_days || 30} dias.
                      </p>
                    )}
                    <Button
                      fullWidth
                      variant={subExpired ? 'primary' : 'secondary'}
                      onClick={() => openRenewalModal(primarySubscription)}
                    >
                      <RefreshCw className="h-4 w-4" />
                      {subExpired
                        ? 'Renovar assinatura agora (Pix ou Cartão)'
                        : 'Renovar para o próximo mês (+2 sessões)'}
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#A86F05]">
                    Sua Assinatura
                  </p>
                  <p className="mt-0.5 text-sm font-semibold text-[#1F1722]">
                    Nenhum plano ativo vinculado no momento
                  </p>
                </div>
                <Link to="/checkout">
                  <Button size="sm" variant="primary">
                    Ver planos
                  </Button>
                </Link>
              </div>
            )}
          </Card>

          {/* Feedback & Rating Highlight Card */}
          <Card className="border-[#DFC6E7] bg-gradient-to-br from-white to-[#FAF6FB] p-4 shadow-xs sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#FBF4E3] text-[#A86F05]">
                  <MessageSquareQuote className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-sm font-bold text-[#3E0049]">Seu Feedback & Avaliação</h2>
                  <p className="text-xs text-[#665B69]">
                    Nota em estrelas (até 5 ★), seu nome e até 2 fotos opcionais
                  </p>
                </div>
              </div>
              {submittedFeedback && (
                <Badge
                  tone={
                    submittedFeedback.status === 'approved'
                      ? 'success'
                      : submittedFeedback.status === 'rejected'
                        ? 'danger'
                        : 'warning'
                  }
                >
                  {submittedFeedback.status === 'approved'
                    ? 'Publicado'
                    : submittedFeedback.status === 'rejected'
                      ? 'Recusado'
                      : 'Aguardando aprovação'}
                </Badge>
              )}
            </div>

            {submittedFeedback ? (
              <div className="mt-3 space-y-2 rounded-2xl border border-[#E5DCE7] bg-white p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#3E0049]">
                    {submittedFeedback.author_name || profile.user.fullName}
                  </span>
                  <span className="inline-flex items-center gap-0.5 text-xs font-bold text-[#A86F05]">
                    {Array.from({ length: submittedFeedback.rating }).map((_, idx) => (
                      <Star key={idx} className="h-3.5 w-3.5 fill-[#C98C0E] text-[#C98C0E]" />
                    ))}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-[#433946]">“{submittedFeedback.quote}”</p>
                {submittedFeedback.photos && submittedFeedback.photos.length > 0 && (
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    {submittedFeedback.photos.map((photoUrl, idx) => (
                      <img
                        key={`${photoUrl}-${idx}`}
                        src={photoUrl}
                        alt={`Foto enviada ${idx + 1}`}
                        className="h-24 w-full rounded-xl border border-[#EFEAE4] object-cover"
                      />
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-[#594E5C]">
                  Conte como está sendo a sua jornada com a Camila.
                </p>
                <Button size="sm" variant="primary" onClick={() => setEvalModalOpen(true)}>
                  <Star className="h-4 w-4 fill-[#F6D37E] text-[#F6D37E]" />
                  Enviar feedback
                </Button>
              </div>
            )}
          </Card>

          {/* Clean Navigation Menu Buttons */}
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => setDiagnosticOpen(true)}
              className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[#E5DCE7] bg-white p-4 text-left shadow-xs transition hover:border-[#3E0049] hover:shadow-[0_6px_18px_rgba(41,0,49,0.08)]"
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#F4ECF6] text-[#3E0049]">
                  <ClipboardCheck className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#1F1722]">
                    Diagnóstico de Posicionamento
                  </p>
                  <p className="truncate text-xs text-[#665B69]">
                    {diagnostic
                      ? `${diagnostic.profession} • Atualizado`
                      : 'Preencha seu momento profissional e metas'}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Badge tone={diagnostic ? 'success' : 'warning'}>
                  {diagnostic ? 'Enviado' : 'Pendente'}
                </Badge>
                <ChevronRight className="h-4 w-4 text-[#746978]" />
              </div>
            </button>

            <button
              type="button"
              onClick={() => setSection('gifts')}
              className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[#F0DCAD] bg-[#FFFDF8] p-4 text-left shadow-xs transition hover:border-[#C98C0E] hover:shadow-[0_6px_18px_rgba(168,111,5,0.1)]"
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#FBF4E3] text-[#A86F05]">
                  <Gift className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#1F1722]">Meus Brindes Exclusivos</p>
                  <p className="truncate text-xs text-[#665B69]">
                    {gifts.length > 0
                      ? gifts.map((g) => g.title).join(', ')
                      : 'Vídeos e módulos bônus liberados para você'}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {gifts.length > 0 && <Badge tone="gold">{gifts.length}</Badge>}
                <ChevronRight className="h-4 w-4 text-[#746978]" />
              </div>
            </button>

            <button
              type="button"
              onClick={() => setSection('purchases')}
              className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[#E5DCE7] bg-white p-4 text-left shadow-xs transition hover:border-[#3E0049] hover:shadow-[0_6px_18px_rgba(41,0,49,0.08)]"
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#F4ECF6] text-[#3E0049]">
                  <ShoppingBag className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#1F1722]">Compras & Transações</p>
                  <p className="text-xs text-[#665B69]">
                    Planos ativos, pagamentos, comprovantes e renovações
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {profile.payments.length > 0 && (
                  <Badge tone="plum">{profile.payments.length}</Badge>
                )}
                <ChevronRight className="h-4 w-4 text-[#746978]" />
              </div>
            </button>

            <button
              type="button"
              onClick={() => setSection('certificates')}
              className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[#E5DCE7] bg-white p-4 text-left shadow-xs transition hover:border-[#3E0049] hover:shadow-[0_6px_18px_rgba(41,0,49,0.08)]"
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#FBF4E3] text-[#A86F05]">
                  <Award className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#1F1722]">Certificado de Conclusão</p>
                  <p className="text-xs text-[#665B69]">
                    {profile.sessionsProgress
                      ? `${profile.sessionsProgress.completed}/${profile.sessionsProgress.requiredForCertificate} sessões • ${certCount} emitido(s)`
                      : 'Acompanhe sua meta e baixe certificados'}
                  </p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-[#746978]" />
            </button>

            <button
              type="button"
              onClick={() => setSection('personal')}
              className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[#E5DCE7] bg-white p-4 text-left shadow-xs transition hover:border-[#3E0049] hover:shadow-[0_6px_18px_rgba(41,0,49,0.08)]"
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#ECF7F1] text-[#1C6445]">
                  <User className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#1F1722]">Dados Pessoais</p>
                  <p className="text-xs text-[#665B69]">
                    Editar nome completo e telefone / WhatsApp
                  </p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-[#746978]" />
            </button>

            <button
              type="button"
              onClick={() => setSection('security')}
              className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[#E5DCE7] bg-white p-4 text-left shadow-xs transition hover:border-[#3E0049] hover:shadow-[0_6px_18px_rgba(41,0,49,0.08)]"
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#F3EFEA] text-[#433946]">
                  <Shield className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#1F1722]">Segurança, Senha & Alertas</p>
                  <p className="text-xs text-[#665B69]">
                    Notificações push, troca de senha e políticas LGPD
                  </p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-[#746978]" />
            </button>
          </div>

          <Button variant="danger" fullWidth onClick={handleLogout}>
            <LogOut className="h-4 w-4" />
            Sair da conta
          </Button>
        </>
      )}

      {/* SUB-TAB 0: Meus Brindes Exclusivos */}
      {section === 'gifts' && (
        <div className="space-y-5">
          {renderSubHeader(
            'Meus Brindes Exclusivos',
            'Vídeos, aulas e módulos extras liberados especialmente para você.',
          )}

          {gifts.length === 0 ? (
            <Card className="py-8 text-center space-y-2">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FBF4E3] text-[#A86F05]">
                <Gift className="h-6 w-6" />
              </div>
              <p className="text-sm font-semibold text-[#3E0049]">Nenhum brinde exclusivo no momento</p>
              <p className="mx-auto max-w-sm text-xs text-[#665B69]">
                Quando a Camila liberar vídeos ou módulos extras de presente para sua conta, todos aparecerão listados aqui.
              </p>
            </Card>
          ) : (
            <div className="space-y-3">
              {gifts.map((gift) => (
                <Card
                  key={`${gift.kind}-${gift.id}`}
                  className="border-[#E8CE8E] bg-gradient-to-br from-[#FFFDF8] to-[#FCF6E8] p-4 sm:p-5"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone="gold">
                          <Gift className="h-3 w-3" />
                          Brinde
                        </Badge>
                        <Badge tone="plum">
                          {gift.kind === 'module'
                            ? `Módulo completo • ${gift.totalLessons ?? 0} aula(s)`
                            : `Conteúdo avulso • ${gift.moduleTitle}`}
                        </Badge>
                      </div>
                      <h3 className="font-display text-xl font-semibold text-[#3E0049]">
                        {gift.title}
                      </h3>
                      {gift.description && (
                        <p className="line-clamp-2 text-xs leading-relaxed text-[#564D58]">
                          {gift.description}
                        </p>
                      )}
                    </div>
                    <Link to={gift.linkUrl} className="shrink-0">
                      <Button size="sm" variant="primary" fullWidth>
                        Acessar brinde
                        <ChevronRight className="h-4 w-4" />
                      </Button>
                    </Link>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 1: Compras & Transações */}
      {section === 'purchases' && (
        <div className="space-y-5">
          {renderSubHeader(
            'Compras & Transações',
            'Veja seus planos contratados, detalhes dos pagamentos e opções de renovação.',
          )}

          {/* Acquired Subscriptions / Plans */}
          <Card className="space-y-3">
            <div className="flex items-center gap-2">
              <Package className="h-5 w-5 text-[#3E0049]" />
              <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
                Planos & Mentorias
              </h2>
            </div>
            {profile.enrollments.length === 0 ? (
              <p className="text-sm text-[#665B69]">Nenhum plano vinculado no momento.</p>
            ) : (
              <div className="space-y-2.5">
                {profile.enrollments.map((en) => {
                  const isExp = Boolean(en.is_expired || en.status === 'expired');
                  const isMonthly = en.billing_cycle === 'mensal';
                  return (
                    <div
                      key={en.id}
                      className="space-y-2.5 rounded-2xl border border-[#EFEAE4] bg-[#FAF8F5] p-3.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-[#1F1722]">{en.product_name}</p>
                          <p className="mt-0.5 text-xs text-[#665B69]">
                            {en.expires_at
                              ? `${isExp ? 'Expirado em' : 'Válido até'} ${formatDateTimeSp(en.expires_at).date}`
                              : 'Acesso contínuo'}
                            {typeof en.individual_mentorships_granted === 'number' &&
                            en.individual_mentorships_granted > 0
                              ? ` • ${en.individual_mentorships_granted} sessões liberadas neste ciclo`
                              : ''}
                          </p>
                        </div>
                        <Badge tone={isExp ? 'danger' : en.status === 'active' ? 'success' : 'neutral'}>
                          {isExp
                            ? 'Expirado'
                            : en.status === 'active'
                              ? 'Ativo'
                              : en.status === 'revoked'
                                ? 'Revogado'
                                : en.status}
                        </Badge>
                      </div>
                      {isMonthly && en.status !== 'revoked' && (
                        <Button
                          size="sm"
                          variant={isExp ? 'primary' : 'outline'}
                          className="bg-white"
                          onClick={() => openRenewalModal(en)}
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          {isExp ? 'Renovar assinatura agora' : 'Renovar próximo mês (+2 sessões)'}
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* Clean Transactions List (No refund trigger exposed directly on list row) */}
          <Card className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CreditCard className="h-5 w-5 text-[#3E0049]" />
                <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
                  Transações
                </h2>
              </div>
              <span className="text-[11px] text-[#665B69]">Toque para ver detalhes</span>
            </div>

            {profile.payments.length === 0 ? (
              <p className="text-sm text-[#665B69]">Nenhuma transação registrada.</p>
            ) : (
              <div className="space-y-2.5">
                {profile.payments.map((pay) => {
                  const st = PAY_STATUS_LABEL[pay.status] ?? {
                    label: pay.status,
                    tone: 'neutral' as const,
                  };
                  const rr = pay.refundRequest;
                  return (
                    <button
                      key={pay.id}
                      type="button"
                      onClick={() => {
                        setRefundModalOpen(false);
                        setRefundReason('');
                        setSelectedPayment(pay);
                      }}
                      className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[#E5DCE7] bg-white p-3.5 text-left transition hover:border-[#3E0049] hover:bg-[#FCF9FD]"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#EFEAE4] bg-[#FAF8F5]">
                          <PaymentMethodIcon method={pay.payment_method} size={22} />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-[#1F1722]">
                            {pay.product_name}
                          </p>
                          <p className="text-xs text-[#665B69]">
                            {formatDateTimeSp(pay.created_at).date} •{' '}
                            {pay.payment_method === 'pix'
                              ? 'Pix'
                              : pay.payment_method === 'credit_card'
                                ? 'Cartão de Crédito'
                                : 'Manual'}
                          </p>
                          {rr && (
                            <div className="mt-1">
                              <Badge tone={REFUND_STATUS_LABEL[rr.status].tone}>
                                {REFUND_STATUS_LABEL[rr.status].label}
                              </Badge>
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="shrink-0 text-right space-y-1">
                        <p className="text-sm font-bold text-[#3E0049]">
                          {formatCurrencyBrl(pay.amount_cents)}
                        </p>
                        <div className="flex items-center justify-end gap-1">
                          <Badge tone={st.tone}>{st.label}</Badge>
                          <ChevronRight className="h-3.5 w-3.5 text-[#746978]" />
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* SUB-TAB 2: Certificados */}
      {section === 'certificates' && (
        <div className="space-y-5">
          {renderSubHeader(
            'Certificado de Conclusão',
            'Acompanhe o cumprimento das 6 sessões individuais e baixe seu certificado oficial.',
          )}

          <Card className="space-y-4 border-[#E2C275] bg-[#FFFDF8]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Award className="h-5 w-5 text-[#A86F05]" />
                <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
                  Meta do Certificado
                </h2>
              </div>
              {profile.sessionsProgress && (
                <Badge tone={profile.sessionsProgress.eligible ? 'success' : 'gold'}>
                  {profile.sessionsProgress.completed} /{' '}
                  {profile.sessionsProgress.requiredForCertificate} sessões realizadas
                </Badge>
              )}
            </div>

            {profile.sessionsProgress && (
              <div className="space-y-1.5">
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#EFEAE4]">
                  <div
                    className={`h-full rounded-full transition-all ${
                      profile.sessionsProgress.eligible ? 'bg-[#1C6445]' : 'bg-[#C98C0E]'
                    }`}
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          (profile.sessionsProgress.completed /
                            profile.sessionsProgress.requiredForCertificate) *
                            100,
                        ),
                      )}%`,
                    }}
                  />
                </div>
                <p className="text-xs text-[#594E5C]">
                  {profile.sessionsProgress.eligible
                    ? 'Você completou as 6 sessões individuais da Mentoria ELO!'
                    : `Ao concluir ${profile.sessionsProgress.requiredForCertificate} sessões individuais realizadas, seu certificado oficial ficará disponível para emissão pela Camila.`}
                </p>
              </div>
            )}

            {profile.certificates && profile.certificates.length > 0 ? (
              <div className="space-y-2.5 pt-1">
                {profile.certificates.map((cert) => {
                  const renderInput: CertificateRenderInput = {
                    participantName: cert.participant_name,
                    workloadHours: cert.workload_hours,
                    completionDate: cert.completion_date,
                    certificateCode: cert.certificate_code,
                  };
                  const dateBr = cert.completion_date.split('-').reverse().join('/');
                  return (
                    <div
                      key={cert.id}
                      className="flex flex-col justify-between gap-3 rounded-xl border border-[#D4C4D8] bg-white p-3.5 sm:flex-row sm:items-center"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone="gold">{cert.certificate_code}</Badge>
                          <span className="text-xs font-medium text-[#594E5C]">
                            {cert.workload_hours}h • Concluído em {dateBr}
                          </span>
                        </div>
                        <p className="mt-1 text-sm font-semibold text-[#3E0049]">
                          {cert.program_name} — {cert.participant_name}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => void downloadCertificatePdf(renderInput)}
                        >
                          <Download className="h-3.5 w-3.5" />
                          Baixar PDF
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setPreviewCert(renderInput)}
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Visualizar
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-[#594E5C]">
                Nenhum certificado emitido ainda para sua conta.
              </p>
            )}
          </Card>

          {profile.testimonialPrompt?.eligible && (
            <Card className="border-[#DFC6E7] bg-white p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-[#3E0049]">
                  Pesquisa de Satisfação & Depoimento
                </p>
                {profile.testimonialPrompt.submitted && (
                  <Badge
                    tone={
                      profile.testimonialPrompt.submitted.status === 'approved'
                        ? 'success'
                        : profile.testimonialPrompt.submitted.status === 'rejected'
                          ? 'danger'
                          : 'warning'
                    }
                  >
                    {profile.testimonialPrompt.submitted.status === 'approved'
                      ? 'Publicado'
                      : profile.testimonialPrompt.submitted.status === 'rejected'
                        ? 'Recusado'
                        : 'Aguardando aprovação'}
                  </Badge>
                )}
              </div>
              {profile.testimonialPrompt.submitted ? (
                <p className="text-xs leading-relaxed text-[#564D58]">
                  “{profile.testimonialPrompt.submitted.quote}” (
                  {profile.testimonialPrompt.submitted.rating}/5 ★)
                </p>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-[#594E5C]">
                    Compartilhe sua experiência após concluir sua jornada.
                  </p>
                  <Button size="sm" variant="primary" onClick={() => setEvalModalOpen(true)}>
                    <Star className="h-4 w-4 fill-[#F6D37E] text-[#F6D37E]" />
                    Avaliar e enviar depoimento
                  </Button>
                </div>
              )}
            </Card>
          )}
        </div>
      )}

      {/* SUB-TAB 3: Dados Pessoais */}
      {section === 'personal' && (
        <div className="space-y-5">
          {renderSubHeader('Dados Pessoais', 'Mantenha seus dados de contato sempre atualizados.')}
          <Card>
            <form onSubmit={handleSaveProfile} className="space-y-3.5">
              <Input
                label="Nome completo"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
              />
              <Input label="E-mail" value={profile.user.email} disabled />
              <Input
                label="Telefone / WhatsApp"
                type="tel"
                placeholder="(11) 99999-9999"
                maxLength={19}
                value={phone}
                onChange={(e) => setPhone(formatPhoneBrMask(e.target.value))}
              />
              <Button type="submit" loading={savingProfile}>
                Salvar alterações
              </Button>
            </form>
          </Card>
        </div>
      )}

      {/* SUB-TAB 4: Segurança & Alertas */}
      {section === 'security' && (
        <div className="space-y-5">
          {renderSubHeader(
            'Segurança, Senha & Alertas',
            'Gerencie suas notificações, senha de acesso e documentos legais.',
          )}
          <Card className="space-y-4">
            <PushDeviceControl userId={profile.user.id} role="member" />

            <form
              onSubmit={handlePasswordChange}
              className="space-y-3 border-t border-[#EFEAE4] pt-4"
            >
              <p className="text-sm font-semibold text-[#1F1722]">Alterar senha</p>
              <Input
                label="Senha atual"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
              <Input
                label="Nova senha (mínimo 8 caracteres)"
                type="password"
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
              <Button type="submit" variant="outline" loading={changingPass}>
                Atualizar senha
              </Button>
            </form>

            <div className="flex flex-wrap gap-4 border-t border-[#EFEAE4] pt-3 text-xs text-[#665B69]">
              <Link to="/termos" className="underline hover:text-[#3E0049]">
                Termos de Uso
              </Link>
              <Link to="/privacidade" className="underline hover:text-[#3E0049]">
                Política de Privacidade (LGPD)
              </Link>
              <Link to="/reembolso" className="underline hover:text-[#3E0049]">
                Política de Reembolso (7 dias)
              </Link>
            </div>
          </Card>
        </div>
      )}

      <CertificatePreviewModal
        open={Boolean(previewCert)}
        onClose={() => setPreviewCert(null)}
        certificate={previewCert}
      />

      {/* Transaction Full Details Modal (Discreet "Solicitar reembolso" button at bottom) */}
      <BottomSheet
        open={Boolean(selectedPayment) && !refundModalOpen}
        onClose={() => setSelectedPayment(null)}
        title="Detalhes da Transação"
        subtitle={
          selectedPayment
            ? `${selectedPayment.product_name} • ${formatCurrencyBrl(selectedPayment.amount_cents)}`
            : undefined
        }
      >
        {selectedPayment && (
          <div className="space-y-4">
            <div className="space-y-2.5 rounded-2xl border border-[#EFEAE4] bg-[#FAF8F5] p-4 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-[#665B69]">Status:</span>
                <Badge
                  tone={
                    (PAY_STATUS_LABEL[selectedPayment.status] ?? { tone: 'neutral' }).tone
                  }
                >
                  {(PAY_STATUS_LABEL[selectedPayment.status] ?? { label: selectedPayment.status }).label}
                </Badge>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#665B69]">Plano / Produto:</span>
                <span className="text-right font-semibold text-[#1F1722]">
                  {selectedPayment.product_name}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#665B69]">Valor total:</span>
                <span className="font-bold text-[#3E0049]">
                  {formatCurrencyBrl(selectedPayment.amount_cents)}
                </span>
              </div>
              {selectedPayment.payment_method === 'credit_card' &&
                (selectedPayment.card_fee_cents ?? 0) > 0 && (
                  <>
                    <div className="flex justify-between gap-2 text-[#594E5C]">
                      <span>Valor do plano:</span>
                      <span className="font-semibold text-[#1F1722]">
                        {formatCurrencyBrl(
                          selectedPayment.base_amount_cents ??
                            selectedPayment.amount_cents - (selectedPayment.card_fee_cents ?? 0),
                        )}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2 text-[#7A5106]">
                      <span>
                        Taxa / juros do cartão ({selectedPayment.installments ?? 1}x):
                      </span>
                      <span className="font-semibold">
                        +{formatCurrencyBrl(selectedPayment.card_fee_cents ?? 0)}
                      </span>
                    </div>
                  </>
                )}
              {selectedPayment.coupon_code && (selectedPayment.discount_cents ?? 0) > 0 && (
                <div className="flex justify-between gap-2 text-[#1C6445]">
                  <span>Cupom ({selectedPayment.coupon_code}):</span>
                  <span className="font-semibold">
                    -{formatCurrencyBrl(selectedPayment.discount_cents ?? 0)}
                  </span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-[#665B69]">Forma de pagamento:</span>
                <span className="font-semibold text-[#1F1722]">
                  {selectedPayment.payment_method === 'pix'
                    ? 'Pix'
                    : selectedPayment.payment_method === 'credit_card'
                      ? `Cartão de Crédito${
                          (selectedPayment.installments ?? 1) > 1
                            ? ` (${selectedPayment.installments}x de ${formatCurrencyBrl(Math.round(selectedPayment.amount_cents / (selectedPayment.installments ?? 1)))})`
                            : ''
                        }${
                          selectedPayment.card_last4
                            ? ` • ${selectedPayment.card_brand ?? ''} **** ${selectedPayment.card_last4}`
                            : ''
                        }`
                      : 'Manual'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#665B69]">Gateway:</span>
                <span className="font-semibold text-[#1F1722]">
                  {GATEWAY_LABELS[selectedPayment.gateway] ?? selectedPayment.gateway}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#665B69]">Data do pedido:</span>
                <span className="font-semibold text-[#1F1722]">
                  {formatDateTimeSp(selectedPayment.created_at).full}
                </span>
              </div>
              {selectedPayment.paid_at && (
                <div className="flex justify-between gap-2">
                  <span className="text-[#665B69]">Confirmado em:</span>
                  <span className="font-semibold text-[#1C6445]">
                    {formatDateTimeSp(selectedPayment.paid_at).full}
                  </span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-[#665B69]">ID interno:</span>
                <span className="font-mono text-[11px] text-[#433946]">
                  #{selectedPayment.id.slice(0, 12).toUpperCase()}
                </span>
              </div>
              {selectedPayment.provider_payment_id && (
                <div className="flex justify-between gap-2">
                  <span className="text-[#665B69]">Ref. Gateway:</span>
                  <span className="truncate font-mono text-[11px] text-[#433946]">
                    {selectedPayment.provider_payment_id}
                  </span>
                </div>
              )}
            </div>

            {selectedPayment.refundRequest ? (
              <div className="space-y-2 rounded-2xl border border-[#DFD2E3] bg-[#FAF6FB] p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-bold text-[#3E0049]">Solicitação de Reembolso</p>
                  <Badge tone={REFUND_STATUS_LABEL[selectedPayment.refundRequest.status].tone}>
                    {REFUND_STATUS_LABEL[selectedPayment.refundRequest.status].label}
                  </Badge>
                </div>
                <p className="text-xs text-[#433946]">
                  <strong>Motivo informado:</strong> {selectedPayment.refundRequest.reason}
                </p>
                {selectedPayment.refundRequest.admin_notes && (
                  <p className="rounded-xl bg-white p-2.5 text-xs text-[#1F1722]">
                    <strong>Resposta da administração:</strong>{' '}
                    {selectedPayment.refundRequest.admin_notes}
                  </p>
                )}
              </div>
            ) : selectedPayment.status === 'refunded' ? (
              <div className="rounded-2xl border border-[#C5E4D3] bg-[#F4FBF7] p-3.5 text-xs text-[#17553B]">
                Esta transação já foi reembolsada.
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFEAE4] pt-3">
              {selectedPayment.status === 'approved' && !selectedPayment.refundRequest ? (
                <button
                  type="button"
                  onClick={() => setRefundModalOpen(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#7B7080] underline hover:text-[#942435]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Solicitar reembolso
                </button>
              ) : (
                <span />
              )}
              <Button variant="outline" size="sm" onClick={() => setSelectedPayment(null)}>
                Fechar
              </Button>
            </div>
          </div>
        )}
      </BottomSheet>

      {/* Dedicated Refund Reason Modal (opens only when user clicks "Solicitar reembolso") */}
      <BottomSheet
        open={Boolean(selectedPayment) && refundModalOpen}
        onClose={() => setRefundModalOpen(false)}
        title="Solicitar Reembolso"
        subtitle={
          selectedPayment
            ? `${selectedPayment.product_name} • ${formatCurrencyBrl(selectedPayment.amount_cents)}`
            : undefined
        }
      >
        {selectedPayment && (
          <div className="space-y-4">
            {!selectedPayment.refundWindow.within7Days ? (
              <div className="space-y-2.5 rounded-2xl border border-[#F2CAD0] bg-[#FDF0F2] p-4 text-xs leading-relaxed text-[#942435]">
                <p className="flex items-center gap-1.5 font-bold">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  Prazo legal de 7 dias encerrado
                </p>
                <p>
                  Conforme o Art. 49 do Código de Defesa do Consumidor e nossa{' '}
                  <Link to="/reembolso" className="font-semibold underline">
                    Política de Reembolso
                  </Link>
                  , solicitações podem ser feitas em até <strong>7 dias corridos</strong> após a
                  compra (encerrado em{' '}
                  {formatDateTimeSp(selectedPayment.refundWindow.eligibleUntil).full}).
                </p>
                <div className="pt-1">
                  <Button size="sm" variant="outline" onClick={() => setRefundModalOpen(false)}>
                    Voltar aos detalhes
                  </Button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmitRefund} className="space-y-3.5">
                <div className="rounded-xl border border-[#E5C97B] bg-[#FFFDF8] p-3 text-xs leading-relaxed text-[#7A5106]">
                  Garantia legal (CDC Art. 49): você tem{' '}
                  <strong>{selectedPayment.refundWindow.daysRemaining} dia(s)</strong> restante(s)
                  (até {formatDateTimeSp(selectedPayment.refundWindow.eligibleUntil).full}).
                </div>

                <Textarea
                  label="Por que você deseja solicitar o reembolso?"
                  rows={3}
                  placeholder="Conte brevemente o motivo da sua solicitação..."
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  required
                />

                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setRefundModalOpen(false)}
                  >
                    Cancelar
                  </Button>
                  <Button type="submit" variant="danger" loading={submittingRefund}>
                    <RotateCcw className="h-4 w-4" />
                    Enviar solicitação
                  </Button>
                </div>
              </form>
            )}
          </div>
        )}
      </BottomSheet>

      <RenewalCheckoutModal
        subscription={renewTarget}
        onClose={() => setRenewTarget(null)}
        onRenewed={loadProfile}
      />

      <TestimonialPromptModal
        open={evalModalOpen}
        defaultAuthorName={profile.user.fullName}
        onClose={() => setEvalModalOpen(false)}
        onSubmitted={loadProfile}
      />

      <MemberDiagnosticModal
        open={diagnosticOpen}
        onClose={() => setDiagnosticOpen(false)}
        initialDiagnostic={diagnostic}
        onSaved={(saved) => setDiagnostic(saved)}
      />
    </div>
  );
}
