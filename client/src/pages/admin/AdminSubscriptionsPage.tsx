import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  CalendarPlus,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Plus,
  Repeat,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Select } from '../../components/ui/Input';
import { PageSkeleton } from '../../components/ui/PageSkeleton';
import { LoadMoreFooter, useVisiblePagination } from '../../components/ui/LoadMoreFooter';
import { ReceiptPreviewModal } from '../../components/receipts/ReceiptPreviewModal';
import { formatCpfBrMask } from '../../components/admin/ClientSearchPicker';
import type { ReceiptDocumentInput } from '../../lib/receiptGenerator';
import {
  apiFetch,
  ApiError,
  BILLING_CYCLE_LABELS,
  formatCurrencyBrl,
  formatDateTimeSp,
  formatPhoneBrMask,
  type BillingCycle,
} from '../../lib/api';
import { useLiveRefresh } from '../../lib/liveRefresh';
import { usePageFilter, usePageLoading, usePageState } from '../../lib/pageCache';
import { useToast } from '../../context/ToastContext';

interface SubscriptionRow {
  id: string;
  user_id: string;
  product_id: string;
  client_name: string;
  client_email: string;
  client_phone: string;
  client_cpf?: string;
  client_status: string;
  product_name: string;
  billing_cycle: BillingCycle;
  price_cents: number;
  status: 'active' | 'expired' | 'revoked';
  expires_at: string | null;
  granted_at: string;
  granted_sessions: number;
  completed_sessions: number;
  scheduled_sessions: number;
  remaining_sessions: number;
  certificate_eligible: boolean;
}

export function AdminSubscriptionsPage() {
  const { showToast } = useToast();
  const [subscriptions, setSubscriptions] = usePageState<SubscriptionRow[]>('admin/subscriptions', 'subscriptions', []);
  const [loading, setLoading] = usePageLoading('admin/subscriptions');
  const [statusFilter, setStatusFilter] = usePageFilter<string>('admin/subscriptions', 'statusFilter', 'all');
  const [cycleFilter, setCycleFilter] = usePageFilter<string>('admin/subscriptions', 'cycleFilter', 'all');
  const [search, setSearch] = usePageFilter('admin/subscriptions', 'search', '');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [receiptModal, setReceiptModal] = useState<ReceiptDocumentInput | null>(null);
  const subsPage = useVisiblePagination(subscriptions, `${statusFilter}|${cycleFilter}|${search}`);

  function openSubscriptionReceipt(sub: SubscriptionRow) {
    const statusLabel =
      sub.status === 'active'
        ? 'Assinatura Ativa'
        : sub.status === 'expired'
          ? 'Assinatura Expirada'
          : 'Assinatura Revogada';
    const statusTone =
      sub.status === 'active' ? 'success' : sub.status === 'expired' ? 'warning' : 'danger';
    setReceiptModal({
      kind: 'subscription',
      documentNumber: `SUB-${sub.id.slice(0, 8).toUpperCase()}`,
      statusLabel,
      statusTone,
      clientName: sub.client_name,
      clientEmail: sub.client_email,
      clientPhone: sub.client_phone ? formatPhoneBrMask(sub.client_phone) : null,
      clientCpf: sub.client_cpf ? formatCpfBrMask(sub.client_cpf) : null,
      productName: sub.product_name,
      planCycleLabel: BILLING_CYCLE_LABELS[sub.billing_cycle] ?? sub.billing_cycle,
      amountFormatted: formatCurrencyBrl(sub.price_cents),
      startedAtLabel: formatDateTimeSp(sub.granted_at).full,
      expiresAtLabel: sub.expires_at
        ? `Válida até ${formatDateTimeSp(sub.expires_at).full}`
        : 'Acesso contínuo (sem expiração)',
      sessionsSummary: {
        granted: sub.granted_sessions,
        completed: sub.completed_sessions,
        scheduled: sub.scheduled_sessions,
        remaining: sub.remaining_sessions,
      },
      issuedAtLabel: formatDateTimeSp(new Date().toISOString()).full,
    });
  }

  const [deleteTarget, setDeleteTarget] = useState<SubscriptionRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/admin/subscriptions/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      showToast('Assinatura excluída.', 'success');
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao excluir assinatura.', 'error');
    } finally {
      setDeleting(false);
    }
  }

  // Last search actually applied: a background refresh must not use text still being typed
  const applied = useRef(search);

  async function loadAll(query = search) {
    applied.current = query;
    if (subscriptions.length === 0) setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (cycleFilter !== 'all') qs.set('cycle', cycleFilter);
      if (query.trim()) qs.set('search', query.trim());
      const res = await apiFetch<{ subscriptions: SubscriptionRow[] }>(
        `/api/admin/subscriptions?${qs.toString()}`,
      );
      setSubscriptions(res.subscriptions);
    } finally {
      setLoading(false);
    }
  }

  useLiveRefresh(() => loadAll(applied.current));

  useEffect(() => {
    void loadAll();
  }, [statusFilter, cycleFilter]);

  const kpis = useMemo(() => {
    const active = subscriptions.filter((s) => s.status === 'active');
    const mensal = active.filter((s) => s.billing_cycle === 'mensal').length;
    const pkg6 = active.filter((s) => s.billing_cycle !== 'mensal').length;
    const totalDone = subscriptions.reduce((acc, s) => acc + s.completed_sessions, 0);
    return { activeCount: active.length, mensal, pkg6, totalDone };
  }, [subscriptions]);

  async function handleRecordCompletedSession(sub: SubscriptionRow) {
    setBusyId(sub.id);
    try {
      const res = await apiFetch<{ completedSessions: number }>(
        '/api/admin/mentorships/record-completed',
        {
          method: 'POST',
          body: JSON.stringify({
            userId: sub.user_id,
            title: `Sessão Individual — ${sub.product_name}`,
          }),
        },
      );
      showToast(
        `Sessão contabilizada para ${sub.client_name} (${res.completedSessions}/6 para certificado)!`,
        'success',
      );
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao contabilizar sessão.', 'error');
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleStatus(sub: SubscriptionRow) {
    const next = sub.status === 'active' ? 'revoked' : 'active';
    setBusyId(sub.id);
    try {
      await apiFetch(`/api/admin/subscriptions/${sub.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: next }),
      });
      showToast(
        next === 'active' ? 'Assinatura reativada.' : 'Assinatura revogada.',
        next === 'active' ? 'success' : 'info',
      );
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao atualizar status.', 'error');
    } finally {
      setBusyId(null);
    }
  }

  async function handleExtend(sub: SubscriptionRow, days: number) {
    setBusyId(sub.id);
    try {
      await apiFetch(`/api/admin/subscriptions/${sub.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'active', extendDays: days }),
      });
      showToast(`Prazo estendido em +${days} dias.`, 'success');
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao estender validade.', 'error');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5 animate-fade-slide">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#3E0049]">
            Assinaturas & Controle de Sessões
          </h1>
          <p className="text-sm text-[#433946]">
            Gerencie clientes dos planos Mensais (1–2 sessões) e Pacote 6 Sessões (até 6 meses),
            validades e contagem de sessões realizadas.
          </p>
        </div>
        <Link to="/studio-elo-7k9m/clientes">
          <Button variant="secondary">
            <Plus className="h-4 w-4" />
            Nova cliente / acesso
          </Button>
        </Link>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card padding="sm" className="border-t-[3px] border-t-[#1C6445]">
          <p className="text-xs font-semibold text-[#594E5C]">Assinaturas Ativas</p>
          <p className="mt-1 text-2xl font-bold text-[#1C6445]">{kpis.activeCount}</p>
        </Card>
        <Card padding="sm" className="border-t-[3px] border-t-[#3E0049]">
          <p className="text-xs font-semibold text-[#594E5C]">Plano Mensal (1–2 sessões)</p>
          <p className="mt-1 text-2xl font-bold text-[#3E0049]">{kpis.mensal}</p>
        </Card>
        <Card padding="sm" className="border-t-[3px] border-t-[#C98C0E]">
          <p className="text-xs font-semibold text-[#594E5C]">Pacote 6 Sessões / Outros</p>
          <p className="mt-1 text-2xl font-bold text-[#945D06]">{kpis.pkg6}</p>
        </Card>
        <Card padding="sm" className="border-t-[3px] border-t-[#6B5A70]">
          <p className="text-xs font-semibold text-[#594E5C]">Sessões Realizadas</p>
          <p className="mt-1 text-2xl font-bold text-[#1F1722]">{kpis.totalDone}</p>
        </Card>
      </div>

      {/* Filters */}
      <Card padding="sm" className="p-3 sm:p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void loadAll();
          }}
          className="grid grid-cols-2 gap-2 md:grid-cols-4 md:gap-2.5"
        >
          <div className="relative col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#665B69]" />
            <input
              type="search"
              placeholder="Buscar por nome, CPF, telefone, e-mail ou plano..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="min-h-[42px] w-full rounded-xl border-[1.5px] border-[#C9BCCB] bg-white pl-9 pr-3 text-sm text-[#1F1722] outline-none focus:border-[#3E0049]"
            />
          </div>
          <Select value={cycleFilter} onChange={(e) => setCycleFilter(e.target.value)}>
            <option value="all">Todos modelos</option>
            <option value="mensal">Mensal (1–2)</option>
            <option value="semestral">Pacote 6 Sessões</option>
            <option value="avulsa">Avulsa / Única</option>
          </Select>
          <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="all">Todos status</option>
            <option value="active">Ativas</option>
            <option value="expired">Expiradas</option>
            <option value="revoked">Revogadas</option>
          </Select>
        </form>
      </Card>

      {loading ? (
        <PageSkeleton variant="list" />
      ) : subscriptions.length === 0 ? (
        <Card className="py-8 text-center space-y-2">
          <Repeat className="mx-auto h-6 w-6 text-[#A86F05]" />
          <p className="text-sm text-[#433946]">Nenhuma assinatura encontrada para esses filtros.</p>
        </Card>
      ) : (
        <div className="space-y-3">
          {subsPage.visibleItems.map((sub) => {
            const pct =
              sub.granted_sessions > 0
                ? Math.min(100, Math.round((sub.completed_sessions / sub.granted_sessions) * 100))
                : 0;
            const digitsPhone = (sub.client_phone ?? '').replace(/\D/g, '');
            const waHref = digitsPhone
              ? `https://wa.me/${digitsPhone.startsWith('55') ? digitsPhone : `55${digitsPhone}`}?text=${encodeURIComponent(
                  `Olá ${sub.client_name}! Aqui é da Mentoria ELO (Camila Machado). Sobre o seu acompanhamento (${sub.product_name})...`,
                )}`
              : '';

            return (
              <Card key={sub.id} className="space-y-3 p-3.5 sm:p-5">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        tone={
                          sub.status === 'active'
                            ? 'success'
                            : sub.status === 'expired'
                              ? 'warning'
                              : 'danger'
                        }
                      >
                        {sub.status === 'active'
                          ? 'Ativa'
                          : sub.status === 'expired'
                            ? 'Expirada'
                            : 'Revogada'}
                      </Badge>
                      <Badge tone={sub.billing_cycle === 'mensal' ? 'plum' : 'gold'}>
                        {BILLING_CYCLE_LABELS[sub.billing_cycle] ?? sub.billing_cycle}
                      </Badge>
                      {sub.certificate_eligible && (
                        <Badge tone="success">
                          <Award className="h-3 w-3" />
                          Certificado (6+)
                        </Badge>
                      )}
                    </div>

                    <h2 className="text-sm font-semibold text-[#1F1722] sm:text-base">
                      {sub.client_name}{' '}
                      <span className="font-normal text-[#594E5C]">• {sub.product_name}</span>
                    </h2>
                    <p className="truncate text-[11px] text-[#433946] sm:text-xs">
                      {sub.client_email}
                      {sub.client_phone ? ` • ${formatPhoneBrMask(sub.client_phone)}` : ''} •{' '}
                      <strong>{formatCurrencyBrl(sub.price_cents)}</strong>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[#594E5C] sm:block sm:text-right sm:text-xs">
                    <p className="flex items-center gap-1 font-medium text-[#3E0049] sm:justify-end">
                      <Clock className="h-3.5 w-3.5 text-[#C98C0E]" />
                      {sub.expires_at
                        ? `Válida até ${formatDateTimeSp(sub.expires_at).date}`
                        : 'Acesso contínuo'}
                    </p>
                    <p className="sm:mt-0.5">
                      Início: {formatDateTimeSp(sub.granted_at).date}
                    </p>
                  </div>
                </div>

                {/* Progress Bar for Sessions */}
                <div className="rounded-xl border border-[#E6DFD6] bg-[#FAF8F5] p-2.5 sm:p-3">
                  <div className="flex items-center justify-between gap-2 text-[11px] sm:text-xs">
                    <span className="font-semibold text-[#3E0049]">
                      Sessões: {sub.completed_sessions}/{sub.granted_sessions} ({sub.remaining_sessions}{' '}
                      disp.)
                    </span>
                    <span className="shrink-0 font-bold text-[#945D06]">
                      Certificado: {Math.min(6, sub.completed_sessions)}/6
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#E8E1D9]">
                    <div
                      className="h-full rounded-full bg-[#3E0049] transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                {/* Compact Responsive Management Actions */}
                <div className="grid grid-cols-2 gap-1.5 pt-0.5 sm:flex sm:flex-wrap sm:items-center sm:gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    loading={busyId === sub.id}
                    className="col-span-2 whitespace-nowrap text-xs sm:col-span-1"
                    onClick={() => void handleRecordCompletedSession(sub)}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    +1 Sessão realizada
                  </Button>
                  <Link to="/studio-elo-7k9m/mentorias" className="block">
                    <Button size="sm" variant="secondary" fullWidth className="whitespace-nowrap text-xs">
                      <CalendarPlus className="h-3.5 w-3.5" />
                      Agendar 1:1
                    </Button>
                  </Link>
                  <Button
                    size="sm"
                    variant="outline"
                    className="whitespace-nowrap text-xs"
                    onClick={() => openSubscriptionReceipt(sub)}
                  >
                    <FileText className="h-3.5 w-3.5 text-[#3E0049]" />
                    Comprovante
                  </Button>
                  {waHref && (
                    <a href={waHref} target="_blank" rel="noreferrer" className="block">
                      <Button size="sm" variant="outline" fullWidth className="whitespace-nowrap text-xs">
                        <ExternalLink className="h-3.5 w-3.5" />
                        WhatsApp
                      </Button>
                    </a>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    className="whitespace-nowrap text-xs"
                    onClick={() => void handleExtend(sub, sub.billing_cycle === 'mensal' ? 30 : 180)}
                  >
                    {sub.billing_cycle === 'mensal' ? '+30 dias' : '+6 meses'}
                  </Button>
                  {sub.certificate_eligible && (
                    <Link to="/studio-elo-7k9m/certificados" className="block">
                      <Button size="sm" variant="gold" fullWidth className="whitespace-nowrap text-xs">
                        <Sparkles className="h-3.5 w-3.5" />
                        Certificado
                      </Button>
                    </Link>
                  )}
                  {sub.billing_cycle === 'mensal' && digitsPhone && (
                    <a
                      href={`https://wa.me/${digitsPhone.startsWith('55') ? digitsPhone : `55${digitsPhone}`}?text=${encodeURIComponent(
                        `Olá ${sub.client_name.split(' ')[0]}! Aqui é da Mentoria ELO. Sua assinatura mensal (${sub.product_name}) ${
                          sub.expires_at
                            ? `vence em ${formatDateTimeSp(sub.expires_at).date}`
                            : 'está próxima da renovação'
                        }. Para renovar em 1 clique via Pix ou Cartão (+30 dias e +2 sessões), acesse: ${window.location.origin}/app/perfil?renovar=1`,
                      )}`}
                      target="_blank"
                      rel="noreferrer"
                      className="block"
                    >
                      <Button size="sm" variant="gold" fullWidth className="whitespace-nowrap text-xs">
                        Aviso renovação
                      </Button>
                    </a>
                  )}
                  <Link to={`/studio-elo-7k9m/clientes/${sub.user_id}`} className="block sm:ml-auto">
                    <Button size="sm" variant="ghost" fullWidth className="whitespace-nowrap text-xs">
                      Gerenciar
                    </Button>
                  </Link>
                  <Button
                    size="sm"
                    variant="ghost"
                    className={`whitespace-nowrap text-xs ${
                      sub.status === 'active' ? 'text-[#942435]' : 'text-[#1C6445]'
                    }`}
                    onClick={() => void handleToggleStatus(sub)}
                  >
                    <ShieldAlert className="h-3.5 w-3.5" />
                    {sub.status === 'active' ? 'Revogar' : 'Reativar'}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Excluir assinatura de ${sub.client_name}`}
                    className="whitespace-nowrap text-xs text-[#942435]"
                    onClick={() => setDeleteTarget(sub)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Excluir
                  </Button>
                </div>
              </Card>
            );
          })}
          <LoadMoreFooter
            visibleCount={subsPage.visibleCount}
            totalCount={subsPage.totalCount}
            onShowMore={subsPage.showMore}
            onShowAll={subsPage.showAll}
            itemLabel="assinaturas"
          />
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        loading={deleting}
        title="Excluir assinatura?"
        message={
          deleteTarget
            ? `A assinatura "${deleteTarget.product_name}" de ${deleteTarget.client_name} será excluída de vez, e ela perde o acesso a esse pacote. A conta da cliente e os pagamentos continuam no sistema.`
            : ''
        }
        confirmLabel="Excluir assinatura"
      />

      <ReceiptPreviewModal
        open={Boolean(receiptModal)}
        onClose={() => setReceiptModal(null)}
        receipt={receiptModal}
      />
    </div>
  );
}
