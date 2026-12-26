import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Award,
  Calendar,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  Download,
  FileEdit,
  FileText,
  Gift,
  KeyRound,
  Layers,
  Megaphone,
  MessageCircle,
  Mic,
  PackageCheck,
  Plus,
  ShieldAlert,
  Sparkles,
  Target,
  Trash2,
  UserCheck,
  Video,
} from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { BottomSheet } from '../../components/ui/BottomSheet';
import { PageSkeleton } from '../../components/ui/PageSkeleton';
import { GoogleMeetIcon, WhatsAppIcon } from '../../components/ui/BrandChannelIcon';
import { formatCpfBrMask } from '../../components/admin/ClientSearchPicker';
import {
  ClientGiftModal,
  type CatalogModuleOption,
  type GiftModalMode,
} from '../../components/admin/ClientGiftModal';
import {
  generateManualAccessPassword,
  ManualAccessCredentialsSheet,
  type ManualAccessCredentials,
} from '../../components/admin/ManualAccessCredentialsSheet';
import { AdminClientActionPlanPanel } from '../../components/admin/AdminClientActionPlanPanel';
import type { MemberDiagnosticData } from '../../components/member/MemberDiagnosticModal';
import type { ActionPlanItem } from '../../pages/member/MemberActionPlanPage';
import { apiFetch, ApiError, formatCurrencyBrl, formatDateTimeSp } from '../../lib/api';
import { useLiveRefresh } from '../../lib/liveRefresh';
import { usePageLoading, usePageState } from '../../lib/pageCache';
import { useToast } from '../../context/ToastContext';

interface ClientDetailData {
  client: {
    id: string;
    full_name: string;
    email: string;
    phone: string;
    cpf?: string | null;
    status: 'active' | 'pending' | 'suspended' | 'canceled';
    admin_notes: string;
  };
  enrollments: Array<{
    id: string;
    product_id: string;
    product_name: string;
    status: string;
    expires_at: string | null;
    individual_mentorships_granted?: number;
  }>;
  payments: Array<{
    id: string;
    product_name: string;
    amount_cents: number;
    gateway: string;
    payment_method?: string;
    status: string;
    created_at: string;
  }>;
  mentorships: Array<{
    id: string;
    title: string;
    starts_at: string;
    duration_minutes: number;
    status: string;
    conference_status: string;
    meet_url: string | null;
    manual_meet_url: string | null;
    meeting_channel?: 'meet' | 'whatsapp';
  }>;
  overrides: Array<{
    id: string;
    access_mode: 'grant' | 'restrict';
    is_gift?: boolean;
    module_id?: string | null;
    lesson_id?: string | null;
    module_title: string | null;
    lesson_title: string | null;
    lesson_module_title?: string | null;
    reason: string;
  }>;
  exerciseResponses?: Array<{
    lessonId: string;
    lessonTitle: string;
    moduleTitle: string;
    completed: boolean;
    completedAt: string | null;
    exerciseNotes: string;
    lastAccessedAt: string;
    attachments: Array<{
      id: string;
      kind: 'file' | 'audio';
      title: string;
      mimeType: string;
      fileSizeBytes: number;
      durationSeconds: number;
      createdAt: string;
      url: string;
    }>;
  }>;
  diagnostic?: MemberDiagnosticData | null;
  actionPlan?: ActionPlanItem[];
}

type DetailTab = 'overview' | 'action_plan' | 'activities' | 'access' | 'payments' | 'profile';

const CLIENT_STATUS_LABELS: Record<string, { label: string; tone: 'success' | 'warning' | 'danger' }> = {
  active: { label: 'Ativo', tone: 'success' },
  pending: { label: 'Pendente', tone: 'warning' },
  suspended: { label: 'Suspenso', tone: 'danger' },
  canceled: { label: 'Cancelado', tone: 'danger' },
};

const ENROLLMENT_STATUS_LABELS: Record<string, string> = {
  active: 'Ativo',
  pending: 'Pendente',
  expired: 'Expirado',
  canceled: 'Cancelado',
  revoked: 'Revogado',
};

const PAYMENT_STATUS_LABELS: Record<string, { label: string; tone: 'success' | 'warning' | 'danger' }> = {
  approved: { label: 'Aprovado', tone: 'success' },
  pending: { label: 'Pendente', tone: 'warning' },
  rejected: { label: 'Recusado', tone: 'danger' },
  refunded: { label: 'Reembolsado', tone: 'warning' },
  canceled: { label: 'Cancelado', tone: 'danger' },
};

const GATEWAY_LABELS: Record<string, string> = {
  mercadopago: 'Mercado Pago',
  efi: 'Efí Bank',
  stripe: 'Stripe',
  manual: 'Registro Manual',
};

export function AdminClientDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [data, setData] = usePageState<ClientDetailData | null>(`admin/client/${id}`, 'data', null);
  const [products, setProducts] = usePageState<Array<{ id: string; name: string }>>(`admin/client/${id}`, 'products', []);
  const [modules, setModules] = usePageState<CatalogModuleOption[]>(`admin/client/${id}`, 'modules', []);
  const [categories, setCategories] = usePageState<Array<{ id: string; name: string }>>(`admin/client/${id}`, 'categories', []);
  const [loading, setLoading] = usePageLoading(`admin/client/${id}`);
  const [activeTab, setActiveTab] = useState<DetailTab>('overview');

  const [fullName, setFullName] = useState(data?.client.full_name ?? '');
  const [phone, setPhone] = useState(data?.client.phone ?? '');
  const [status, setStatus] = useState<'active' | 'pending' | 'suspended' | 'canceled'>(
    data?.client.status ?? 'active',
  );
  const [adminNotes, setAdminNotes] = useState(data?.client.admin_notes ?? '');
  const [saving, setSaving] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Modals
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [selectedProductId, setSelectedProductId] = useState('');

  const [giftModalOpen, setGiftModalOpen] = useState(false);
  const [giftModalMode, setGiftModalMode] = useState<GiftModalMode>('new');

  const [resetPassOpen, setResetPassOpen] = useState(false);
  const [resetPassValue, setResetPassValue] = useState('');
  const [resettingPass, setResettingPass] = useState(false);
  const [sharedCredentials, setSharedCredentials] = useState<ManualAccessCredentials | null>(null);

  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [mTitle, setMTitle] = useState('Mentoria Individual Integrativa');
  const [mDate, setMDate] = useState('');
  const [mTime, setMTime] = useState('14:00');
  const [mDuration, setMDuration] = useState(120);
  const [mNotes, setMNotes] = useState('');
  const [mChannel, setMChannel] = useState<'meet' | 'whatsapp'>('meet');
  const [mManualLink, setMManualLink] = useState('');
  const [scheduling, setScheduling] = useState(false);

  async function loadAll() {
    if (!id) return;
    if (!data) setLoading(true);
    try {
      const [detail, prods, cont, cats] = await Promise.all([
        apiFetch<ClientDetailData>(`/api/admin/clients/${id}`),
        apiFetch<{ products: Array<{ id: string; name: string }> }>('/api/admin/products'),
        apiFetch<{ modules: CatalogModuleOption[] }>('/api/admin/contents'),
        apiFetch<{ categories: Array<{ id: string; name: string }> }>('/api/admin/categories'),
      ]);
      setData(detail);
      // Only refresh fields the admin has not edited since the data on screen was loaded
      const shown = data?.client;
      const c = detail.client;
      setFullName((v) => (!shown || v === shown.full_name ? c.full_name : v));
      setPhone((v) => (!shown || v === (shown.phone ?? '') ? (c.phone ?? '') : v));
      setStatus((v) => (!shown || v === shown.status ? c.status : v));
      setAdminNotes((v) => (!shown || v === (shown.admin_notes ?? '') ? (c.admin_notes ?? '') : v));
      setProducts(prods.products);
      setModules(cont.modules);
      setCategories(cats.categories);
      if (prods.products[0]) setSelectedProductId(prods.products[0].id);
    } finally {
      setLoading(false);
    }
  }

  useLiveRefresh(() => loadAll());

  useEffect(() => {
    void loadAll();
  }, [id]);

  async function handleSaveClient(e: React.FormEvent) {
    e.preventDefault();
    if (!id) return;
    setSaving(true);
    try {
      await apiFetch(`/api/admin/clients/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ fullName, phone, status, adminNotes }),
      });
      showToast('Dados da cliente atualizados.', 'success');
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao atualizar.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleGrantProduct(e: React.FormEvent) {
    e.preventDefault();
    if (!id || !selectedProductId) return;
    try {
      await apiFetch(`/api/admin/clients/${id}/enrollments`, {
        method: 'POST',
        body: JSON.stringify({ productId: selectedProductId }),
      });
      setEnrollOpen(false);
      showToast('Acesso ao produto liberado.', 'success');
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao liberar.', 'error');
    }
  }

  async function handleRevokeEnrollment(enrollmentId: string) {
    if (!id) return;
    await apiFetch(`/api/admin/clients/${id}/enrollments/${enrollmentId}`, { method: 'DELETE' });
    showToast('Matrícula revogada.', 'info');
    await loadAll();
  }

  function openGiftModal(mode: GiftModalMode) {
    setGiftModalMode(mode);
    setGiftModalOpen(true);
  }

  function openResetPassModal() {
    setResetPassValue(generateManualAccessPassword());
    setResetPassOpen(true);
  }

  async function handleResetClientPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!id || !data) return;
    setResettingPass(true);
    try {
      const res = await apiFetch<{ ok: boolean; loginUrl?: string }>(
        `/api/admin/clients/${id}/password`,
        {
          method: 'PUT',
          body: JSON.stringify({
            password: resetPassValue,
            activateIfPending: true,
          }),
        },
      );
      setResetPassOpen(false);
      setSharedCredentials({
        clientId: id,
        fullName: data.client.full_name,
        email: data.client.email,
        phone: data.client.phone,
        password: resetPassValue,
        loginUrl: res.loginUrl,
        isPasswordReset: true,
      });
      showToast('Nova senha definida com sucesso!', 'success');
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao definir senha.', 'error');
    } finally {
      setResettingPass(false);
    }
  }

  async function handleScheduleMentorship(e: React.FormEvent) {
    e.preventDefault();
    if (!id) return;
    setScheduling(true);
    try {
      await apiFetch('/api/admin/mentorships', {
        method: 'POST',
        body: JSON.stringify({
          userId: id,
          title: mTitle,
          date: mDate,
          time: mTime,
          durationMinutes: Number(mDuration),
          notes: mNotes,
          meetingChannel: mChannel,
          manualMeetUrl: mManualLink || null,
          useGoogleMeet: mChannel === 'meet',
        }),
      });
      setScheduleOpen(false);
      setMNotes('');
      setMManualLink('');
      setMChannel('meet');
      showToast('Mentoria individual agendada!', 'success');
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao agendar.', 'error');
    } finally {
      setScheduling(false);
    }
  }

  async function handleCompleteMentorship(mentorshipId: string) {
    try {
      await apiFetch(`/api/admin/mentorships/${mentorshipId}/complete`, { method: 'POST' });
      showToast('Sessão contabilizada como realizada!', 'success');
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao concluir sessão.', 'error');
    }
  }

  async function handleAnnounceMentorship(mentorshipId: string) {
    try {
      await apiFetch(`/api/admin/mentorships/${mentorshipId}/announce`, { method: 'POST' });
      showToast('Anúncio da sessão enviado no aplicativo da cliente.', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao anunciar sessão.', 'error');
    }
  }

  async function handleQuickRecordSession() {
    if (!id) return;
    try {
      const res = await apiFetch<{ completedSessions: number }>(
        '/api/admin/mentorships/record-completed',
        {
          method: 'POST',
          body: JSON.stringify({
            userId: id,
            title: 'Sessão Mentoria ELO realizada',
            durationMinutes: 120,
          }),
        }
      );
      showToast(
        `+1 sessão contabilizada! Total: ${res.completedSessions}/6 para certificado.`,
        'success'
      );
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao contabilizar sessão.', 'error');
    }
  }

  async function handleApprovePendingPayment(paymentId: string) {
    try {
      await apiFetch(`/api/admin/finance/payments/${paymentId}/status`, {
        method: 'PUT',
        body: JSON.stringify({ status: 'approved' }),
      });
      showToast('Pagamento confirmado e acesso da cliente liberado!', 'success');
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao confirmar pagamento.', 'error');
    }
  }

  async function handleQuickActivateClient() {
    if (!id) return;
    try {
      await apiFetch(`/api/admin/clients/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: 'active' }),
      });
      showToast('Cadastro ativado com sucesso!', 'success');
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao ativar cliente.', 'error');
    }
  }

  async function handleDeleteClient() {
    if (!id) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/admin/clients/${id}`, { method: 'DELETE' });
      showToast('Cliente excluída definitivamente.', 'success');
      navigate('/studio-elo-7k9m/clientes', { replace: true });
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao excluir cliente.', 'error');
    } finally {
      setDeleting(false);
    }
  }

  if (!data && loading) {
    return <PageSkeleton variant="detail" />;
  }
  if (!data) {
    return <PageSkeleton variant="detail" />;
  }

  const pendingPayment = data.payments.find((p) => p.status === 'pending') ?? null;

  const completedSessions = data.mentorships.filter((m) => m.status === 'completed').length;
  const scheduledSessions = data.mentorships.filter((m) => m.status === 'scheduled').length;
  const grantedSessions = data.enrollments
    .filter((e) => e.status === 'active')
    .reduce((acc, e) => acc + (e.individual_mentorships_granted ?? 0), 0);
  const remainingSessions = Math.max(0, grantedSessions - completedSessions - scheduledSessions);
  const planProgressGoal = grantedSessions > 0 ? grantedSessions : 6;
  const planProgressDone = Math.min(planProgressGoal, completedSessions);
  const planProgressPercent = Math.round((planProgressDone / planProgressGoal) * 100);
  const certProgress = Math.min(6, completedSessions);
  const certPercent = Math.round((certProgress / 6) * 100);

  const digits = (data.client.phone || '').replace(/\D/g, '');
  const waPhone = digits ? (digits.startsWith('55') ? digits : `55${digits}`) : '';
  const statusInfo = CLIENT_STATUS_LABELS[data.client.status] ?? {
    label: data.client.status,
    tone: 'warning' as const,
  };
  const initials = data.client.full_name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <div className="space-y-4 animate-fade-slide">
      {/* Compact Breadcrumb & Primary Action Row */}
      <div className="flex items-center justify-between gap-2">
        <Link
          to="/studio-elo-7k9m/clientes"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#3E0049] hover:underline sm:text-sm"
        >
          <ArrowLeft className="h-4 w-4" />
          Voltar para clientes
        </Link>
        <Button size="sm" onClick={() => setScheduleOpen(true)} className="whitespace-nowrap">
          <Calendar className="h-3.5 w-3.5" />
          Agendar 1:1
        </Button>
      </div>

      {/* Executive Client Header + Compact 4-Col KPI Bar */}
      <Card padding="sm" className="space-y-3.5 border-[#DFD2E3] bg-white sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#DFD2E3] bg-[#F4ECF6] font-display text-lg font-bold text-[#3E0049] sm:h-12 sm:w-12">
              {initials}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate font-display text-xl font-semibold leading-tight text-[#3E0049] sm:text-2xl">
                  {data.client.full_name}
                </h1>
                <Badge tone={statusInfo.tone}>{statusInfo.label}</Badge>
              </div>
              <p className="truncate text-xs text-[#665B69]">
                {data.client.email}
                {data.client.cpf ? ` • CPF ${formatCpfBrMask(data.client.cpf)}` : ''}
                {data.client.phone ? ` • ${data.client.phone}` : ''}
              </p>
            </div>
          </div>
        </div>

        {(data.client.status === 'pending' || pendingPayment) && (
          <div className="flex flex-col gap-2.5 rounded-xl border border-[#F0DCAD] bg-[#FBF4E3] p-3 text-xs text-[#7A5106] sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B07408]" />
              <div>
                <p className="font-semibold text-[#613E03]">
                  {pendingPayment
                    ? `Pagamento pendente: ${pendingPayment.product_name} (${formatCurrencyBrl(pendingPayment.amount_cents)})`
                    : 'Cadastro aguardando ativação'}
                </p>
                <p className="mt-0.5 text-[#7A5106]">
                  {pendingPayment
                    ? `Checkout iniciado via ${GATEWAY_LABELS[pendingPayment.gateway] ?? pendingPayment.gateway}, aguardando confirmação para liberar o acesso.`
                    : 'Esta conta está como Pendente e ainda não possui confirmação de pagamento ou liberação manual.'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              {pendingPayment ? (
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => void handleApprovePendingPayment(pendingPayment.id)}
                  className="text-xs"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Confirmar pagamento e liberar
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => void handleQuickActivateClient()}
                  className="text-xs"
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  Ativar cadastro
                </Button>
              )}
            </div>
          </div>
        )}

        {/* Compact Quick Actions Row */}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="primary"
            onClick={() => void handleQuickRecordSession()}
            className="whitespace-nowrap text-xs"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            +1 Sessão realizada
          </Button>
          <Button
            size="sm"
            variant="gold"
            onClick={() => openGiftModal('new')}
            className="whitespace-nowrap text-xs"
          >
            <Gift className="h-3.5 w-3.5" />
            Adicionar brinde
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={openResetPassModal}
            className="whitespace-nowrap text-xs"
          >
            <KeyRound className="h-3.5 w-3.5" />
            Acesso &amp; Senha
          </Button>
          {waPhone && (
            <a
              href={`https://wa.me/${waPhone}?text=${encodeURIComponent(
                `Olá ${data.client.full_name.split(' ')[0]}! Passando para alinhar a sua próxima sessão da Mentoria ELO.`
              )}`}
              target="_blank"
              rel="noreferrer"
            >
              <Button size="sm" variant="outline" className="whitespace-nowrap text-xs">
                <WhatsAppIcon size={15} />
                WhatsApp
              </Button>
            </a>
          )}
          <Link to="/studio-elo-7k9m/certificados">
            <Button size="sm" variant="secondary" className="whitespace-nowrap text-xs">
              <Award className="h-3.5 w-3.5" />
              Certificados
            </Button>
          </Link>
        </div>

        {/* Tight 4-column Ledger Strip (saves vertical space on mobile) */}
        <div className="overflow-hidden rounded-xl border border-[#EAE2EC] bg-[#FAF8FC]">
          <div className="grid grid-cols-4 divide-x divide-[#EAE2EC] text-center">
            <div className="px-2 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#665B69]">
                Contrat.
              </p>
              <p className="mt-0.5 text-sm font-bold text-[#3E0049] sm:text-base">{grantedSessions}</p>
            </div>
            <div className="px-2 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#665B69]">
                Realiz.
              </p>
              <p className="mt-0.5 text-sm font-bold text-[#1C6445] sm:text-base">
                {completedSessions}
              </p>
            </div>
            <div className="px-2 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#665B69]">
                Agend.
              </p>
              <p className="mt-0.5 text-sm font-bold text-[#945D06] sm:text-base">
                {scheduledSessions}
              </p>
            </div>
            <div className="px-2 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#665B69]">
                Rest.
              </p>
              <p className="mt-0.5 text-sm font-bold text-[#1F1722] sm:text-base">
                {remainingSessions}
              </p>
            </div>
          </div>
          <div className="border-t border-[#EAE2EC] bg-white px-3 py-2.5 space-y-2">
            {grantedSessions > 0 && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] font-semibold">
                  <span className="text-[#564D58]">Progresso das Sessões Contratadas</span>
                  <span className={planProgressDone >= planProgressGoal ? 'text-[#1C6445]' : 'text-[#3E0049]'}>
                    {planProgressDone}/{planProgressGoal} sessões ({planProgressPercent}%)
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-[#EFEAE4]">
                  <div
                    className="h-full rounded-full bg-[#1C6445] transition-all"
                    style={{ width: `${planProgressPercent}%` }}
                  />
                </div>
              </div>
            )}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] font-semibold">
                <span className="text-[#564D58]">Progresso para Certificado</span>
                <span className={certProgress >= 6 ? 'text-[#1C6445]' : 'text-[#3E0049]'}>
                  {certProgress}/6 ({certPercent}%)
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-[#EFEAE4]">
                <div
                  className="h-full rounded-full bg-[#3E0049] transition-all"
                  style={{ width: `${certPercent}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* Segmented Navigation Tabs */}
      <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {[
          { key: 'overview' as const, label: 'Resumo & Agenda', icon: Calendar, count: data.mentorships.length },
          {
            key: 'action_plan' as const,
            label: 'Plano 50/50',
            icon: Target,
            count: (data.actionPlan ?? []).length,
          },
          {
            key: 'activities' as const,
            label: 'Atividades & Caso',
            icon: ClipboardList,
            count: (data.exerciseResponses ?? []).length,
          },
          {
            key: 'access' as const,
            label: 'Produtos & Regras',
            icon: Layers,
            count: data.enrollments.length + data.overrides.length,
          },
          { key: 'payments' as const, label: 'Pagamentos', icon: CreditCard, count: data.payments.length },
          { key: 'profile' as const, label: 'Cadastro & Notas', icon: FileEdit },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                active
                  ? 'border-[#3E0049] bg-[#3E0049] text-white shadow-xs'
                  : 'border-[#DFD2E3] bg-white text-[#433946] hover:border-[#3E0049]/40'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && (
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold ${
                    active ? 'bg-white/20 text-white' : 'bg-[#F4ECF6] text-[#3E0049]'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: Overview & Agenda */}
      {activeTab === 'overview' && (
        <div className="grid gap-4 md:grid-cols-2">
          <Card padding="sm" className="space-y-2.5 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[#3E0049] sm:text-lg">Mentorias 1:1</h2>
              <Button size="sm" variant="outline" onClick={() => setScheduleOpen(true)} className="whitespace-nowrap text-xs">
                <Plus className="h-3.5 w-3.5" />
                Agendar
              </Button>
            </div>
            {data.mentorships.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[#E4DBE7] py-5 text-center text-xs text-[#665B69]">
                Nenhuma sessão agendada ou registrada.
              </p>
            ) : (
              <div className="space-y-2">
                {data.mentorships.map((m) => {
                  const fmt = formatDateTimeSp(m.starts_at);
                  const link = m.manual_meet_url || m.meet_url;
                  const channel = m.meeting_channel === 'whatsapp' ? 'WhatsApp' : 'Google Meet';
                  return (
                    <div key={m.id} className="space-y-2 rounded-xl border border-[#EFEAE4] bg-[#FCFBFD] p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-[#1F1722]">{m.title}</p>
                          <p className="text-xs text-[#665B69]">
                            {fmt.full} • {m.duration_minutes} min • {channel}
                          </p>
                        </div>
                        <Badge
                          tone={
                            m.status === 'completed'
                              ? 'success'
                              : m.status === 'canceled'
                                ? 'danger'
                                : 'warning'
                          }
                        >
                          {m.status === 'completed'
                            ? 'Realizada'
                            : m.status === 'canceled'
                              ? 'Cancelada'
                              : 'Agendada'}
                        </Badge>
                      </div>
                      {m.status === 'scheduled' && (
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={() => void handleCompleteMentorship(m.id)}
                            className="text-xs"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Concluir
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void handleAnnounceMentorship(m.id)}
                            className="text-xs"
                          >
                            <Megaphone className="h-3.5 w-3.5" />
                            Anunciar
                          </Button>
                          {waPhone && (
                            <a
                              href={`https://wa.me/${waPhone}?text=${encodeURIComponent(
                                `Olá ${data.client.full_name.split(' ')[0]}! Sua sessão da Mentoria ELO (${m.title}) está marcada para ${fmt.full}.${link ? ` Link: ${link}` : ''}`
                              )}`}
                              target="_blank"
                              rel="noreferrer"
                            >
                              <Button size="sm" variant="outline" className="text-xs">
                                <WhatsAppIcon size={15} />
                                WhatsApp
                              </Button>
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <div className="space-y-4">
            <Card padding="sm" className="space-y-2.5 sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#3E0049] sm:text-lg">Produtos Ativos</h2>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setEnrollOpen(true)}
                  className="whitespace-nowrap text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Liberar
                </Button>
              </div>
              {data.enrollments.length === 0 ? (
                <p className="text-xs text-[#665B69]">Nenhum produto liberado.</p>
              ) : (
                <div className="space-y-2">
                  {data.enrollments.map((e) => {
                    const pkgTotal = e.individual_mentorships_granted ?? 0;
                    const pkgDone = Math.min(pkgTotal, completedSessions);
                    const pkgPct = pkgTotal > 0 ? Math.round((pkgDone / pkgTotal) * 100) : 0;
                    return (
                      <div
                        key={e.id}
                        className="space-y-2 rounded-xl border border-[#EFEAE4] px-3 py-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-[#1F1722] sm:text-sm">
                              {e.product_name}
                            </p>
                            <p className="text-[11px] text-[#665B69]">
                              {e.expires_at ? `Expira em ${formatDateTimeSp(e.expires_at).date}` : 'Sem expiração'} •{' '}
                              {ENROLLMENT_STATUS_LABELS[e.status] ?? e.status}
                            </p>
                          </div>
                          {e.status === 'active' && (
                            <button
                              type="button"
                              onClick={() => void handleRevokeEnrollment(e.id)}
                              aria-label="Revogar produto"
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#9E2A3B] hover:bg-[#FDF0F2]"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                        {pkgTotal > 0 && (
                          <div className="space-y-1 border-t border-[#F3EEF5] pt-1.5">
                            <div className="flex items-center justify-between text-[11px] font-semibold">
                              <span className="text-[#564D58]">Sessões do pacote</span>
                              <span className={pkgDone >= pkgTotal ? 'text-[#1C6445]' : 'text-[#3E0049]'}>
                                {pkgDone}/{pkgTotal} concluída(s) ({pkgPct}%)
                              </span>
                            </div>
                            <div className="h-1.5 overflow-hidden rounded-full bg-[#EFEAE4]">
                              <div
                                className="h-full rounded-full bg-[#3E0049] transition-all"
                                style={{ width: `${pkgPct}%` }}
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>

            {data.client.admin_notes && (
              <Card padding="sm" className="border-[#E5D3A7] bg-[#FFFDF8] space-y-1 sm:p-4">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#9A6306]">
                  Observações da Camila
                </p>
                <p className="text-xs leading-relaxed text-[#433946]">{data.client.admin_notes}</p>
              </Card>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: Products & Individual Content Rules */}
      {activeTab === 'access' && (
        <div className="grid gap-4 md:grid-cols-2">
          <Card padding="sm" className="space-y-2.5 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <PackageCheck className="h-4 w-4 text-[#3E0049]" />
                <h2 className="text-base font-bold text-[#3E0049]">Produtos e Acessos</h2>
              </div>
              <Button size="sm" variant="secondary" onClick={() => setEnrollOpen(true)} className="whitespace-nowrap text-xs">
                <Plus className="h-3.5 w-3.5" />
                Liberar
              </Button>
            </div>
            {data.enrollments.length === 0 ? (
              <p className="text-xs text-[#665B69]">Nenhum produto liberado.</p>
            ) : (
              <div className="space-y-2">
                {data.enrollments.map((e) => (
                  <div key={e.id} className="flex items-center justify-between gap-2 rounded-xl border border-[#EFEAE4] px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{e.product_name}</p>
                      <p className="text-xs text-[#665B69]">
                        {e.expires_at ? `Expira em ${formatDateTimeSp(e.expires_at).date}` : 'Sem expiração'} •{' '}
                        {ENROLLMENT_STATUS_LABELS[e.status] ?? e.status}
                      </p>
                    </div>
                    {e.status === 'active' && (
                      <Button size="sm" variant="ghost" onClick={() => void handleRevokeEnrollment(e.id)}>
                        <Trash2 className="h-4 w-4 text-[#9E2A3B]" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card padding="sm" className="space-y-3 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Gift className="h-4 w-4 text-[#C98C0E]" />
                <h2 className="text-base font-bold text-[#3E0049]">Brindes & Regras de Conteúdo</h2>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => openGiftModal('existing')}
                  className="whitespace-nowrap text-xs"
                >
                  <ShieldAlert className="h-3.5 w-3.5" />
                  Liberar existente
                </Button>
                <Button
                  size="sm"
                  variant="gold"
                  onClick={() => openGiftModal('new')}
                  className="whitespace-nowrap text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Novo brinde
                </Button>
              </div>
            </div>
            {data.client.status !== 'active' && data.overrides.length > 0 && (
              <p className="rounded-xl border border-[#F0DCAD] bg-[#FBF4E3] px-3 py-2 text-[11px] font-medium text-[#7A5106]">
                A conta desta cliente está como <strong>{statusInfo.label}</strong>. Ative o cadastro para ela acessar os brindes no aplicativo.
              </p>
            )}
            {data.overrides.length === 0 ? (
              <p className="text-xs text-[#665B69]">
                Segue exatamente as regras dos produtos adquiridos. Use "Novo brinde" para subir um vídeo/módulo exclusivo ou "Liberar existente" para destravar módulos ou aulas ocultas.
              </p>
            ) : (
              <div className="space-y-2">
                {data.overrides.map((ov) => (
                  <div key={ov.id} className="flex items-center justify-between gap-2 rounded-xl border border-[#EFEAE4] px-3 py-2.5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {ov.access_mode === 'restrict' ? (
                          <Badge tone="danger">Restringido</Badge>
                        ) : ov.is_gift ? (
                          <Badge tone="gold">
                            <Gift className="h-3 w-3" />
                            Brinde
                          </Badge>
                        ) : (
                          <Badge tone="success">Liberado manualmente</Badge>
                        )}
                        <span className="text-[11px] font-medium text-[#665B69]">
                          {ov.lesson_title ? 'Conteúdo avulso' : 'Módulo inteiro'}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-xs font-semibold text-[#1F1722] sm:text-sm">
                        {ov.lesson_title
                          ? `${ov.lesson_module_title ? `${ov.lesson_module_title} → ` : ''}${ov.lesson_title}`
                          : ov.module_title}
                      </p>
                      {ov.reason && (
                        <p className="mt-0.5 truncate text-[11px] text-[#665B69]">{ov.reason}</p>
                      )}
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        await apiFetch(`/api/admin/clients/${id}/overrides/${ov.id}`, { method: 'DELETE' });
                        showToast('Regra / brinde removido da cliente.', 'info');
                        await loadAll();
                      }}
                    >
                      <Trash2 className="h-4 w-4 text-[#9E2A3B]" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* TAB: Plano 50/50 & Diagnóstico */}
      {activeTab === 'action_plan' && (
        <AdminClientActionPlanPanel
          clientId={data.client.id}
          diagnostic={data.diagnostic ?? null}
          actionPlan={data.actionPlan ?? []}
          mentorships={data.mentorships}
          onRefresh={loadAll}
        />
      )}

      {/* TAB: Activities & Client Case Responses */}
      {activeTab === 'activities' && (
        <div className="space-y-4">
          {(data.exerciseResponses ?? []).length === 0 ? (
            <Card padding="lg" className="text-center space-y-1.5">
              <p className="text-sm font-semibold text-[#3E0049]">
                Nenhuma resposta ou arquivo enviado ainda
              </p>
              <p className="text-xs text-[#665B69]">
                Quando a cliente preencher a atividade inicial por texto, arquivos ou áudio, tudo
                aparecerá aqui para você preparar o início da mentoria.
              </p>
            </Card>
          ) : (
            (data.exerciseResponses ?? []).map((resp) => {
              const audios = resp.attachments.filter((a) => a.kind === 'audio');
              const files = resp.attachments.filter((a) => a.kind === 'file');
              return (
                <Card key={resp.lessonId} padding="sm" className="space-y-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#EFEAE4] pb-3">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[#665B69]">{resp.moduleTitle}</p>
                      <h2 className="text-base font-bold text-[#3E0049] sm:text-lg">
                        {resp.lessonTitle}
                      </h2>
                    </div>
                    <Badge tone={resp.completed ? 'success' : 'warning'}>
                      {resp.completed ? 'Atividade concluída' : 'Em preenchimento'}
                    </Badge>
                  </div>

                  {/* Text response */}
                  <div className="space-y-1.5">
                    <p className="text-xs font-bold uppercase tracking-wider text-[#665B69]">
                      Relato por escrito
                    </p>
                    {resp.exerciseNotes ? (
                      <div className="whitespace-pre-line rounded-xl border border-[#EFEAE4] bg-[#FAF8F5] p-3.5 text-sm leading-relaxed text-[#1F1722]">
                        {resp.exerciseNotes}
                      </div>
                    ) : (
                      <p className="text-xs text-[#746978]">Sem texto digitado.</p>
                    )}
                  </div>

                  {/* Recorded Audios */}
                  {audios.length > 0 && (
                    <div className="space-y-2">
                      <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#3E0049]">
                        <Mic className="h-3.5 w-3.5" />
                        Áudios gravados pela cliente ({audios.length})
                      </p>
                      <div className="space-y-2">
                        {audios.map((att) => (
                          <div
                            key={att.id}
                            className="space-y-2 rounded-xl border border-[#E3D0E8] bg-[#FAF6FB] p-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <p className="text-sm font-semibold text-[#1F1722]">{att.title}</p>
                                <p className="text-[11px] text-[#665B69]">
                                  {formatDateTimeSp(att.createdAt).full}
                                </p>
                              </div>
                              <a href={att.url} target="_blank" rel="noreferrer">
                                <Button size="sm" variant="outline" className="text-xs">
                                  <Download className="h-3.5 w-3.5" />
                                  Baixar áudio
                                </Button>
                              </a>
                            </div>
                            <audio controls preload="metadata" src={att.url} className="w-full" />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Attached Files */}
                  {files.length > 0 && (
                    <div className="space-y-2">
                      <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#3E0049]">
                        <FileText className="h-3.5 w-3.5" />
                        Arquivos anexados ({files.length})
                      </p>
                      <div className="space-y-2">
                        {files.map((att) => (
                          <div
                            key={att.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#EFEAE4] bg-[#FAF8F5] px-3 py-2.5"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-[#1F1722]">
                                {att.title}
                              </p>
                              <p className="text-[11px] text-[#665B69]">
                                {formatDateTimeSp(att.createdAt).full}
                              </p>
                            </div>
                            <a href={att.url} target="_blank" rel="noreferrer">
                              <Button size="sm" variant="outline" className="text-xs">
                                <Download className="h-3.5 w-3.5" />
                                Abrir / Baixar
                              </Button>
                            </a>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </Card>
              );
            })
          )}
        </div>
      )}

      {/* TAB 3: Payments */}
      {activeTab === 'payments' && (
        <Card padding="sm" className="space-y-2.5 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[#3E0049] sm:text-lg">Histórico de Pagamentos</h2>
            <Link to="/studio-elo-7k9m/financeiro" className="text-xs font-semibold text-[#3E0049] hover:underline">
              Abrir financeiro completo
            </Link>
          </div>
          {data.payments.length === 0 ? (
            <p className="py-4 text-center text-xs text-[#665B69]">Nenhum pagamento registrado.</p>
          ) : (
            <div className="space-y-2">
              {data.payments.map((p) => {
                const payStatus = PAYMENT_STATUS_LABELS[p.status] ?? {
                  label: p.status,
                  tone: 'warning' as const,
                };
                return (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[#EFEAE4] px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[#1F1722] sm:text-sm">
                        {p.product_name}
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#665B69]">
                        <span>{GATEWAY_LABELS[p.gateway] ?? p.gateway}</span>
                        <span>•</span>
                        <span>{formatDateTimeSp(p.created_at).date}</span>
                        <Badge tone={payStatus.tone}>{payStatus.label}</Badge>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <span className="text-sm font-bold text-[#3E0049]">
                        {formatCurrencyBrl(p.amount_cents)}
                      </span>
                      {p.status === 'pending' && (
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => void handleApprovePendingPayment(p.id)}
                          className="text-xs"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Confirmar pagamento
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}

      {/* TAB 4: Editable Profile & Notes */}
      {activeTab === 'profile' && (
        <div className="space-y-4">
          <Card padding="sm" className="sm:p-5">
            <h2 className="mb-3 text-base font-bold text-[#3E0049] sm:text-lg">
              Dados Cadastrais & Anotações
            </h2>
            <form onSubmit={handleSaveClient} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  label="Nome completo"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                />
                <Input
                  label="WhatsApp"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>
              <Select
                label="Situação do acesso"
                value={status}
                onChange={(e) => setStatus(e.target.value as typeof status)}
              >
                <option value="active">Ativo</option>
                <option value="pending">Pendente</option>
                <option value="suspended">Suspenso (bloqueia imediatamente)</option>
                <option value="canceled">Cancelado</option>
              </Select>
              <Textarea
                label="Observações internas da Camila"
                rows={3}
                value={adminNotes}
                onChange={(e) => setAdminNotes(e.target.value)}
              />
              <div className="flex justify-end">
                <Button type="submit" size="md" loading={saving}>
                  Salvar informações
                </Button>
              </div>
            </form>
          </Card>

          <Card padding="sm" className="border-[#F2CAD0] bg-[#FFF9FA] sm:p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-bold text-[#942435]">Zona de exclusão</p>
                <p className="mt-0.5 text-xs text-[#665B69]">
                  Remove permanentemente esta cliente, matrículas, sessões e registros vinculados.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="danger"
                onClick={() => setDeleteOpen(true)}
                className="shrink-0"
              >
                <Trash2 className="h-4 w-4" />
                Excluir cliente definitivamente
              </Button>
            </div>
          </Card>
        </div>
      )}

      <BottomSheet
        open={deleteOpen}
        onClose={() => !deleting && setDeleteOpen(false)}
        title="Excluir Cliente Definitivamente"
        subtitle={`${data.client.full_name} (${data.client.email})`}
      >
        <div className="space-y-4">
          <div className="rounded-2xl border border-[#F2CAD0] bg-[#FDF0F2] p-4 text-xs leading-relaxed text-[#7F1D2C]">
            <strong>Atenção:</strong> todos os dados desta cliente (conta, acessos, atividades,
            sessões, certificados e pedidos) serão apagados definitivamente.
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={deleting}
              onClick={() => setDeleteOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="danger"
              loading={deleting}
              onClick={() => void handleDeleteClient()}
            >
              <Trash2 className="h-4 w-4" />
              Confirmar exclusão
            </Button>
          </div>
        </div>
      </BottomSheet>

      {/* Grant Product Sheet */}
      <BottomSheet open={enrollOpen} onClose={() => setEnrollOpen(false)} title="Liberar Produto">
        <form onSubmit={handleGrantProduct} className="space-y-4">
          <Select label="Produto ou Programa" value={selectedProductId} onChange={(e) => setSelectedProductId(e.target.value)}>
            {products.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </Select>
          <Button type="submit" fullWidth>Confirmar liberação</Button>
        </form>
      </BottomSheet>

      {/* Gift & Individual Content Access Sheet */}
      <ClientGiftModal
        open={giftModalOpen}
        initialMode={giftModalMode}
        clientId={id ?? ''}
        clientName={data.client.full_name}
        modules={modules}
        categories={categories}
        onClose={() => setGiftModalOpen(false)}
        onSuccess={loadAll}
      />

      {/* Schedule Individual Mentorship directly from Client Profile */}
      <BottomSheet
        open={scheduleOpen}
        onClose={() => setScheduleOpen(false)}
        title="Agendar Mentoria Individual"
        subtitle={`Cliente: ${data.client.full_name} (Fuso America/Sao_Paulo)`}
      >
        <form onSubmit={handleScheduleMentorship} className="space-y-4">
          <Input label="Título da mentoria" value={mTitle} onChange={(e) => setMTitle(e.target.value)} required />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input label="Data" type="date" value={mDate} onChange={(e) => setMDate(e.target.value)} required />
            <Input label="Horário" type="time" value={mTime} onChange={(e) => setMTime(e.target.value)} required />
          </div>
          <Input
            label="Duração (minutos — mín. 2h)"
            type="number"
            min={120}
            max={480}
            value={mDuration}
            onChange={(e) => setMDuration(Number(e.target.value))}
            hint="Mínimo obrigatório: 120 min (2 horas)"
            required
          />
          <div className="space-y-2">
            <label className="block text-sm font-medium text-[#1F1722]">Onde será realizada a sessão?</label>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setMChannel('meet')}
                className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-3 text-sm font-semibold transition ${
                  mChannel === 'meet'
                    ? 'border-[#3E0049] bg-[#3E0049] text-white'
                    : 'border-[#DDD3C8] bg-white text-[#433946]'
                }`}
              >
                <GoogleMeetIcon size={17} />
                Google Meet
              </button>
              <button
                type="button"
                onClick={() => setMChannel('whatsapp')}
                className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-3 text-sm font-semibold transition ${
                  mChannel === 'whatsapp'
                    ? 'border-[#1C6445] bg-[#1C6445] text-white'
                    : 'border-[#DDD3C8] bg-white text-[#433946]'
                }`}
              >
                <WhatsAppIcon size={17} />
                WhatsApp
              </button>
            </div>
            <p
              className={`rounded-xl border px-3 py-2 text-xs font-medium ${
                mChannel === 'whatsapp'
                  ? 'border-[#CFEAD9] bg-[#F4FBF7] text-[#17553B]'
                  : 'border-[#DFD2E3] bg-[#FAF6FB] text-[#3E0049]'
              }`}
            >
              {mChannel === 'whatsapp'
                ? 'Esta sessão será realizada pelo WhatsApp com a cliente.'
                : 'Esta sessão será realizada pelo Google Meet.'}
            </p>
          </div>
          <Input
            label={
              mChannel === 'whatsapp'
                ? 'Link direto do WhatsApp (opcional — vazio usa o oficial)'
                : 'Link manual do Google Meet (opcional)'
            }
            type="url"
            placeholder={mChannel === 'whatsapp' ? 'https://wa.me/55...' : 'https://meet.google.com/...'}
            value={mManualLink}
            onChange={(e) => setMManualLink(e.target.value)}
          />
          <Textarea label="Observações" rows={2} value={mNotes} onChange={(e) => setMNotes(e.target.value)} />
          <Button type="submit" fullWidth size="md" loading={scheduling}>
            Confirmar agendamento
          </Button>
        </form>
      </BottomSheet>

      <BottomSheet
        open={resetPassOpen}
        onClose={() => !resettingPass && setResetPassOpen(false)}
        title="Definir Acesso & Senha"
        subtitle={data ? `${data.client.full_name} • ${data.client.email}` : undefined}
      >
        <form onSubmit={handleResetClientPassword} className="space-y-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-sm font-medium text-[#1F1722]">
                Nova senha provisória (mín. 8 caracteres)
              </label>
              <button
                type="button"
                onClick={() => setResetPassValue(generateManualAccessPassword())}
                className="inline-flex items-center gap-1 rounded-full border border-[#DFD2E3] bg-[#FAF6FB] px-2.5 py-0.5 text-[11px] font-semibold text-[#3E0049] hover:bg-[#F4ECF6]"
              >
                <Sparkles className="h-3 w-3 text-[#C98C0E]" />
                Gerar senha
              </button>
            </div>
            <Input
              type="text"
              minLength={8}
              value={resetPassValue}
              onChange={(e) => setResetPassValue(e.target.value)}
              required
            />
          </div>
          <Button type="submit" fullWidth size="lg" loading={resettingPass}>
            <KeyRound className="h-4 w-4" />
            Salvar senha e enviar acesso
          </Button>
        </form>
      </BottomSheet>

      <ManualAccessCredentialsSheet
        credentials={sharedCredentials}
        onClose={() => setSharedCredentials(null)}
      />
    </div>
  );
}
