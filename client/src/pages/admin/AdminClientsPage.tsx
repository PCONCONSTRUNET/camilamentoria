import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Clock,
  CreditCard,
  Eye,
  MoreVertical,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Input, Select } from '../../components/ui/Input';
import { BottomSheet } from '../../components/ui/BottomSheet';
import { EmptyState } from '../../components/ui/EmptyState';
import { LoadMoreFooter, useVisiblePagination } from '../../components/ui/LoadMoreFooter';
import { WhatsAppIcon } from '../../components/ui/BrandChannelIcon';
import {
  apiFetch,
  ApiError,
  formatCurrencyBrl,
  formatDateTimeSp,
  formatPhoneBrMask,
} from '../../lib/api';
import { formatCpfBrMask } from '../../components/admin/ClientSearchPicker';
import { useToast } from '../../context/ToastContext';

interface ClientRow {
  id: string;
  full_name: string;
  email: string;
  phone: string;
  cpf?: string;
  status: 'active' | 'pending' | 'suspended' | 'canceled';
  active_products_count: number;
  upcoming_mentorships_count: number;
  pending_payments_count: number;
  approved_payments_count: number;
  latest_payment_id: string | null;
  latest_payment_status: 'pending' | 'approved' | 'refused' | 'refunded' | 'canceled' | null;
  latest_payment_method: 'pix' | 'credit_card' | 'manual' | null;
  latest_payment_gateway: string | null;
  latest_payment_amount_cents: number | null;
  latest_payment_created_at: string | null;
  latest_payment_product_name: string | null;
  created_at: string;
}

interface ClientSummary {
  total: number;
  active: number;
  pending: number;
  suspended: number;
  canceled: number;
}

interface ProductOption {
  id: string;
  name: string;
}

const STATUS_BADGE: Record<
  ClientRow['status'],
  { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }
> = {
  active: { label: 'Ativo', tone: 'success' },
  pending: { label: 'Pendente', tone: 'warning' },
  suspended: { label: 'Suspenso', tone: 'danger' },
  canceled: { label: 'Cancelado', tone: 'neutral' },
};

const PAYMENT_STATUS_LABELS: Record<
  string,
  { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }
> = {
  approved: { label: 'Aprovado', tone: 'success' },
  pending: { label: 'Pendente', tone: 'warning' },
  refused: { label: 'Recusado', tone: 'danger' },
  refunded: { label: 'Reembolsado', tone: 'neutral' },
  canceled: { label: 'Cancelado', tone: 'danger' },
};

const METHOD_LABELS: Record<string, string> = {
  pix: 'Pix',
  credit_card: 'Cartão de Crédito',
  manual: 'Manual',
};

const GATEWAY_LABELS: Record<string, string> = {
  mercadopago: 'Mercado Pago',
  efi: 'Efí Bank',
  stripe: 'Stripe',
  manual: 'Registro Manual',
};

function getClientStatusReason(c: ClientRow): string {
  if (c.status === 'pending') {
    if (c.latest_payment_status === 'pending' && c.latest_payment_product_name) {
      const method = c.latest_payment_method
        ? METHOD_LABELS[c.latest_payment_method] ?? c.latest_payment_method
        : 'pagamento';
      const value =
        typeof c.latest_payment_amount_cents === 'number'
          ? ` (${formatCurrencyBrl(c.latest_payment_amount_cents)})`
          : '';
      return `Iniciou checkout de "${c.latest_payment_product_name}"${value} via ${method}, mas o pagamento ainda não foi confirmado.`;
    }
    if (c.latest_payment_status === 'refused' || c.latest_payment_status === 'canceled') {
      return `Última tentativa de pagamento (${c.latest_payment_product_name ?? 'produto'}) foi ${
        c.latest_payment_status === 'refused' ? 'recusada' : 'cancelada'
      }. O acesso segue pendente.`;
    }
    return 'Cadastro aguardando confirmação ou liberação de um produto para acessar a área de membros.';
  }
  if (c.status === 'active') {
    if (c.active_products_count > 0) {
      return `Acesso ativo com ${c.active_products_count} produto(s) liberado(s).`;
    }
    if (c.latest_payment_status === 'canceled' && c.latest_payment_product_name) {
      return `Cadastro ativo sem produto vinculado. O último pedido (${c.latest_payment_product_name}) foi cancelado (expirou após 15 min ou foi cancelado).`;
    }
    return 'Cadastro ativo, mas sem produto ativo vinculado no momento.';
  }
  if (c.status === 'suspended') {
    return 'Acesso bloqueado temporariamente pela administração. A cliente não consegue entrar no app.';
  }
  if (c.latest_payment_status === 'canceled' && c.latest_payment_product_name) {
    const value =
      typeof c.latest_payment_amount_cents === 'number'
        ? ` (${formatCurrencyBrl(c.latest_payment_amount_cents)})`
        : '';
    return `Pedido de "${c.latest_payment_product_name}"${value} foi cancelado (expirado após 15 minutos pendente ou cancelado).`;
  }
  return 'Conta encerrada / cancelada.';
}

export function AdminClientsPage() {
  const { showToast } = useToast();
  const [clients, setClients] = useState<ClientRow[]>([]);
  const [summary, setSummary] = useState<ClientSummary>({
    total: 0,
    active: 0,
    pending: 0,
    suspended: 0,
    canceled: 0,
  });
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const clientsPage = useVisiblePagination(clients, `${search}|${statusFilter}`);

  // Quick Status Inspection BottomSheet & 3-dots Action Menu
  const [inspectClient, setInspectClient] = useState<ClientRow | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ClientRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!openMenuId) return;
    function handleCloseMenu() {
      setOpenMenuId(null);
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpenMenuId(null);
    }
    window.addEventListener('click', handleCloseMenu);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('click', handleCloseMenu);
      window.removeEventListener('keydown', handleKey);
    };
  }, [openMenuId]);

  // Create Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [initialProductId, setInitialProductId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function loadClients(q = search, st = statusFilter): Promise<ClientRow[]> {
    if (!hasLoaded) setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (q) qs.set('search', q);
      if (st) qs.set('status', st);
      const res = await apiFetch<{ clients: ClientRow[]; summary?: ClientSummary }>(
        `/api/admin/clients?${qs.toString()}`
      );
      setClients(res.clients);
      if (res.summary) setSummary(res.summary);
      if (inspectClient) {
        const refreshed = res.clients.find((item) => item.id === inspectClient.id) ?? null;
        setInspectClient(refreshed);
      }
      return res.clients;
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }

  useEffect(() => {
    void loadClients();
    apiFetch<{ products: ProductOption[] }>('/api/admin/products')
      .then((res) => setProducts(res.products))
      .catch(() => {});
  }, []);

  async function handleConfirmPayment(client: ClientRow) {
    if (!client.latest_payment_id) return;
    setActionBusyId(client.id);
    try {
      await apiFetch(`/api/admin/finance/payments/${client.latest_payment_id}/status`, {
        method: 'PUT',
        body: JSON.stringify({ status: 'approved' }),
      });
      showToast(`Pagamento de ${client.full_name} confirmado e acesso liberado!`, 'success');
      await loadClients();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao confirmar pagamento.', 'error');
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleChangePaymentStatus(
    client: ClientRow,
    targetStatus: 'approved' | 'canceled'
  ) {
    if (!client.latest_payment_id) return;
    setActionBusyId(client.id);
    try {
      await apiFetch(`/api/admin/finance/payments/${client.latest_payment_id}/status`, {
        method: 'PUT',
        body: JSON.stringify({ status: targetStatus }),
      });
      showToast(
        targetStatus === 'approved'
          ? `Pagamento confirmado e acesso de ${client.full_name} liberado!`
          : 'Cobrança cancelada.',
        targetStatus === 'approved' ? 'success' : 'info'
      );
      await loadClients();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao atualizar cobrança.', 'error');
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleChangeClientStatus(
    client: ClientRow,
    targetStatus: ClientRow['status']
  ) {
    setActionBusyId(client.id);
    try {
      await apiFetch(`/api/admin/clients/${client.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: targetStatus }),
      });
      const label = STATUS_BADGE[targetStatus].label;
      showToast(`Status de ${client.full_name} atualizado para ${label}.`, 'success');
      await loadClients();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao atualizar status.', 'error');
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleDeleteClient() {
    if (!deleteTarget) return;
    const removed = deleteTarget;
    setDeleting(true);
    try {
      await apiFetch(`/api/admin/clients/${removed.id}`, { method: 'DELETE' });
      setClients((prev) => prev.filter((item) => item.id !== removed.id));
      setSummary((prev) => ({
        ...prev,
        total: Math.max(0, prev.total - 1),
        [removed.status]: Math.max(0, prev[removed.status] - 1),
      }));
      showToast(`Cliente ${removed.full_name} excluída definitivamente.`, 'success');
      if (inspectClient?.id === removed.id) setInspectClient(null);
      setDeleteTarget(null);
      void loadClients();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao excluir cliente.', 'error');
    } finally {
      setDeleting(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch('/api/admin/clients', {
        method: 'POST',
        body: JSON.stringify({
          fullName,
          email,
          phone,
          password,
          status: 'active',
          initialProductId: initialProductId || undefined,
        }),
      });
      showToast('Cliente cadastrada com sucesso!', 'success');
      setCreateOpen(false);
      setFullName('');
      setEmail('');
      setPhone('');
      setPassword('');
      setInitialProductId('');
      await loadClients();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao cadastrar cliente.', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  function applyStatusPill(nextStatus: string) {
    setStatusFilter(nextStatus);
    void loadClients(search, nextStatus);
  }

  return (
    <div className="space-y-5 animate-fade-slide">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#3E0049]">Clientes</h1>
          <p className="text-sm text-[#665B69]">
            Gerencie acessos, verifique pendências de pagamento, confirme ativações e abra fichas.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          Nova cliente
        </Button>
      </div>

      {/* Summary Quick Filter Pills */}
      <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-0.5">
        {[
          { value: '', label: 'Todas', count: summary.total, accent: 'default' as const },
          { value: 'active', label: 'Ativos', count: summary.active, accent: 'success' as const },
          { value: 'pending', label: 'Pendentes', count: summary.pending, accent: 'warning' as const },
          { value: 'suspended', label: 'Suspensos', count: summary.suspended, accent: 'danger' as const },
          { value: 'canceled', label: 'Cancelados', count: summary.canceled, accent: 'default' as const },
        ].map((pill) => {
          const active = statusFilter === pill.value;
          return (
            <button
              key={pill.value || 'all'}
              type="button"
              onClick={() => applyStatusPill(pill.value)}
              className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                active
                  ? 'border-[#3E0049] bg-[#3E0049] text-white shadow-xs'
                  : 'border-[#E2D6E6] bg-white text-[#433946] hover:border-[#3E0049]/40'
              }`}
            >
              <span>{pill.label}</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold ${
                  active
                    ? 'bg-white/20 text-white'
                    : pill.accent === 'warning' && pill.count > 0
                      ? 'bg-[#FBF4E3] text-[#9A6306]'
                      : pill.accent === 'success'
                        ? 'bg-[#EAF6EF] text-[#1C6445]'
                        : pill.accent === 'danger' && pill.count > 0
                          ? 'bg-[#FDF0F2] text-[#942435]'
                          : 'bg-[#F4ECF6] text-[#3E0049]'
                }`}
              >
                {pill.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filters */}
      <Card padding="sm" className="grid gap-3 sm:grid-cols-[1fr_180px_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-[#746978]" />
          <input
            type="search"
            placeholder="Buscar por nome, CPF, telefone ou e-mail..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              void loadClients(e.target.value, statusFilter);
            }}
            onKeyDown={(e) => e.key === 'Enter' && void loadClients(search, statusFilter)}
            className="min-h-[46px] w-full rounded-xl border-[1.5px] border-[#CBB9CE] bg-white pl-10 pr-3.5 text-sm focus:border-[#3E0049] focus:outline-none"
          />
        </div>
        <Select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            void loadClients(search, e.target.value);
          }}
        >
          <option value="">Todos os status</option>
          <option value="active">Ativo</option>
          <option value="pending">Pendente</option>
          <option value="suspended">Suspenso</option>
          <option value="canceled">Cancelado</option>
        </Select>
        <Button variant="secondary" onClick={() => void loadClients(search, statusFilter)}>
          Filtrar
        </Button>
      </Card>

      {loading && !hasLoaded ? (
        <div className="h-40 animate-pulse rounded-2xl border border-[#E8E1D9] bg-white" />
      ) : clients.length === 0 ? (
        <EmptyState
          icon={<Users className="h-6 w-6" />}
          title="Nenhuma cliente encontrada"
          description="Ajuste a busca ou cadastre uma nova cliente manualmente."
        />
      ) : (
        <div className="space-y-3">
          {clientsPage.visibleItems.map((c) => {
            const st = STATUS_BADGE[c.status];
            const isBusy = actionBusyId === c.id;
            const hasPendingPayment =
              c.latest_payment_status === 'pending' && Boolean(c.latest_payment_id);
            const digits = (c.phone || '').replace(/\D/g, '');
            const waPhone = digits ? (digits.startsWith('55') ? digits : `55${digits}`) : '';

            const isMenuOpen = openMenuId === c.id;

            return (
              <Card
                key={c.id}
                padding="sm"
                className={`relative overflow-visible transition hover:border-[#CBB9CE] sm:p-4 ${
                  isMenuOpen ? 'z-20 border-[#3E0049]/40' : ''
                } ${c.status === 'pending' ? 'border-[#EED8A6] bg-[#FFFDF8]' : ''}`}
              >
                <div className="flex items-start justify-between gap-3">
                  {/* Left: Client Identity + Why Status */}
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/studio-elo-7k9m/clientes/${c.id}`}
                        className="truncate text-base font-semibold text-[#1F1722] hover:text-[#3E0049] hover:underline"
                      >
                        {c.full_name}
                      </Link>
                      <Badge tone={st.tone}>{st.label}</Badge>
                      {hasPendingPayment && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-[#F0DCAD] bg-[#FBF4E3] px-2.5 py-0.5 text-[11px] font-semibold text-[#9A6306]">
                          <Clock className="h-3 w-3" />
                          Aguardando pagamento
                        </span>
                      )}
                    </div>

                    <p className="truncate text-xs text-[#665B69]">
                      {c.email}
                      {c.cpf ? ` • CPF ${formatCpfBrMask(c.cpf)}` : ''}
                      {c.phone ? ` • ${formatPhoneBrMask(c.phone)}` : ''}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#746978]">
                      <span>{c.active_products_count} produto(s) ativo(s)</span>
                      <span>•</span>
                      <span>{c.upcoming_mentorships_count} mentoria(s) agendada(s)</span>
                      <span>•</span>
                      <span>Cadastro em {formatDateTimeSp(c.created_at).date}</span>
                    </div>

                    {/* Clear Reason Callout for Pending / Canceled / Unlinked Latest Payment */}
                    {(c.status === 'pending' ||
                      c.status === 'canceled' ||
                      hasPendingPayment ||
                      (c.active_products_count === 0 && c.latest_payment_status === 'canceled')) && (
                      <div
                        className={`mt-1.5 flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${
                          c.status === 'pending' || hasPendingPayment
                            ? 'border-[#F0DCAD] bg-[#FBF4E3]/80 text-[#7A5106]'
                            : 'border-[#E5DCE8] bg-[#F8F5FA] text-[#594E5C]'
                        }`}
                      >
                        <AlertCircle
                          className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                            c.status === 'pending' || hasPendingPayment
                              ? 'text-[#B07408]'
                              : 'text-[#746978]'
                          }`}
                        />
                        <span>{getClientStatusReason(c)}</span>
                      </div>
                    )}
                  </div>

                  {/* Right: Compact 3-dots Action Menu */}
                  <div
                    className="relative shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      disabled={isBusy}
                      aria-label={`Ações de ${c.full_name}`}
                      aria-expanded={isMenuOpen}
                      aria-haspopup="menu"
                      onClick={() => setOpenMenuId((prev) => (prev === c.id ? null : c.id))}
                      className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#E2D6E6] bg-white text-[#3E0049] transition hover:border-[#3E0049]/50 hover:bg-[#FAF6FB] disabled:opacity-50"
                    >
                      <MoreVertical className="h-4 w-4" />
                    </button>

                    {isMenuOpen && (
                      <div
                        role="menu"
                        aria-label={`Menu de ações para ${c.full_name}`}
                        className="absolute right-0 top-12 z-30 w-56 rounded-2xl border border-[#DFD2E3] bg-white p-1.5 shadow-[0_14px_34px_rgba(41,0,49,0.16)]"
                      >
                        {hasPendingPayment ? (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setOpenMenuId(null);
                              void handleConfirmPayment(c);
                            }}
                            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-[#1C6445] transition hover:bg-[#ECF7F1]"
                          >
                            <CheckCircle2 className="h-4 w-4 shrink-0" />
                            Confirmar pagamento
                          </button>
                        ) : c.status === 'pending' ? (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setOpenMenuId(null);
                              void handleChangeClientStatus(c, 'active');
                            }}
                            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-[#1C6445] transition hover:bg-[#ECF7F1]"
                          >
                            <UserCheck className="h-4 w-4 shrink-0" />
                            Ativar cliente
                          </button>
                        ) : null}

                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenMenuId(null);
                            setInspectClient(c);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[#1F1722] transition hover:bg-[#FAF6FB]"
                        >
                          <Eye className="h-4 w-4 shrink-0 text-[#3E0049]" />
                          Ver status
                        </button>

                        {waPhone && (
                          <a
                            role="menuitem"
                            href={`https://wa.me/${waPhone}?text=${encodeURIComponent(
                              c.status === 'pending'
                                ? `Olá ${c.full_name.split(' ')[0]}! Vi seu cadastro na Mentoria ELO e quero confirmar se você precisa de ajuda para concluir seu acesso.`
                                : `Olá ${c.full_name.split(' ')[0]}! Tudo bem?`
                            )}`}
                            target="_blank"
                            rel="noreferrer"
                            onClick={() => setOpenMenuId(null)}
                            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[#1F1722] transition hover:bg-[#F4FBF7]"
                          >
                            <WhatsAppIcon size={16} />
                            WhatsApp
                          </a>
                        )}

                        <Link
                          role="menuitem"
                          to={`/studio-elo-7k9m/clientes/${c.id}`}
                          onClick={() => setOpenMenuId(null)}
                          className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-[#1F1722] transition hover:bg-[#FAF6FB]"
                        >
                          <span className="inline-flex items-center gap-2.5">
                            <Users className="h-4 w-4 shrink-0 text-[#3E0049]" />
                            Ficha completa
                          </span>
                          <ChevronRight className="h-3.5 w-3.5 text-[#746978]" />
                        </Link>

                        <div className="my-1 border-t border-[#EFEAE4]" />

                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenMenuId(null);
                            setDeleteTarget(c);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-[#942435] transition hover:bg-[#FDF0F2]"
                        >
                          <Trash2 className="h-4 w-4 shrink-0" />
                          Excluir cliente
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
          <LoadMoreFooter
            visibleCount={clientsPage.visibleCount}
            totalCount={clientsPage.totalCount}
            onShowMore={clientsPage.showMore}
            onShowAll={clientsPage.showAll}
            itemLabel="clientes"
          />
        </div>
      )}

      {/* Status & Payment Quick Inspection Sheet */}
      <BottomSheet
        open={Boolean(inspectClient)}
        onClose={() => setInspectClient(null)}
        title={inspectClient ? inspectClient.full_name : 'Status da Cliente'}
        subtitle={inspectClient ? inspectClient.email : undefined}
      >
        {inspectClient && (
          <div className="space-y-4">
            {/* Status + Reason */}
            <div className="rounded-2xl border border-[#E8E1D9] bg-[#FAF8F5] p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-[#665B69]">
                  Situação atual da conta
                </span>
                <Badge tone={STATUS_BADGE[inspectClient.status].tone}>
                  {STATUS_BADGE[inspectClient.status].label}
                </Badge>
              </div>
              <p className="text-sm leading-relaxed text-[#2C2230]">
                {getClientStatusReason(inspectClient)}
              </p>
              <div className="flex flex-wrap gap-3 pt-1 text-xs text-[#665B69]">
                <span>
                  Produtos ativos: <strong className="text-[#1F1722]">{inspectClient.active_products_count}</strong>
                </span>
                <span>•</span>
                <span>
                  Mentorias agendadas:{' '}
                  <strong className="text-[#1F1722]">{inspectClient.upcoming_mentorships_count}</strong>
                </span>
              </div>
            </div>

            {/* Latest Payment Summary */}
            <div className="rounded-2xl border border-[#E8E1D9] bg-white p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#3E0049]">
                  <CreditCard className="h-3.5 w-3.5" />
                  Último Pagamento / Checkout
                </span>
                {inspectClient.latest_payment_status && (
                  <Badge
                    tone={
                      PAYMENT_STATUS_LABELS[inspectClient.latest_payment_status]?.tone ?? 'neutral'
                    }
                  >
                    {PAYMENT_STATUS_LABELS[inspectClient.latest_payment_status]?.label ??
                      inspectClient.latest_payment_status}
                  </Badge>
                )}
              </div>

              {inspectClient.latest_payment_id ? (
                <div className="space-y-1 text-xs text-[#564D58]">
                  <p className="text-sm font-semibold text-[#1F1722]">
                    {inspectClient.latest_payment_product_name ?? 'Produto'} —{' '}
                    {formatCurrencyBrl(inspectClient.latest_payment_amount_cents ?? 0)}
                  </p>
                  <p>
                    Método:{' '}
                    <strong>
                      {METHOD_LABELS[inspectClient.latest_payment_method ?? ''] ??
                        inspectClient.latest_payment_method}
                    </strong>{' '}
                    • Gateway:{' '}
                    <strong>
                      {GATEWAY_LABELS[inspectClient.latest_payment_gateway ?? ''] ??
                        inspectClient.latest_payment_gateway}
                    </strong>
                  </p>
                  {inspectClient.latest_payment_created_at && (
                    <p>
                      Registrado em {formatDateTimeSp(inspectClient.latest_payment_created_at).full}
                    </p>
                  )}

                  {inspectClient.latest_payment_status === 'pending' && (
                    <div className="space-y-2 pt-2">
                      <p className="rounded-lg border border-[#EFEAE4] bg-[#FAF8F5] px-2.5 py-2 text-[11px] text-[#564D58]">
                        Quando o pagamento for confirmado via <strong>webhook do Mercado Pago</strong>,
                        o acesso é liberado automaticamente. Pedidos online pendentes são cancelados
                        automaticamente após <strong>15 minutos</strong>.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant="primary"
                          loading={actionBusyId === inspectClient.id}
                          onClick={() => void handleChangePaymentStatus(inspectClient, 'approved')}
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          Confirmar manualmente e liberar acesso
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          loading={actionBusyId === inspectClient.id}
                          onClick={() => void handleChangePaymentStatus(inspectClient, 'canceled')}
                        >
                          <XCircle className="h-4 w-4" />
                          Cancelar cobrança
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-xs text-[#665B69]">
                  Nenhum checkout ou pagamento registrado para esta cliente ainda.
                </p>
              )}
            </div>

            {/* Direct Account Status Controls */}
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#665B69]">
                Alterar status do cadastro manualmente
              </p>
              <div className="flex flex-wrap gap-2">
                {inspectClient.status !== 'active' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={actionBusyId === inspectClient.id}
                    onClick={() => void handleChangeClientStatus(inspectClient, 'active')}
                  >
                    <UserCheck className="h-4 w-4" />
                    Ativar conta
                  </Button>
                )}
                {inspectClient.status !== 'pending' && (
                  <Button
                    size="sm"
                    variant="outline"
                    loading={actionBusyId === inspectClient.id}
                    onClick={() => void handleChangeClientStatus(inspectClient, 'pending')}
                  >
                    <Clock className="h-4 w-4" />
                    Marcar pendente
                  </Button>
                )}
                {inspectClient.status !== 'suspended' && (
                  <Button
                    size="sm"
                    variant="outline"
                    loading={actionBusyId === inspectClient.id}
                    onClick={() => void handleChangeClientStatus(inspectClient, 'suspended')}
                    className="border-[#EBC3CA] text-[#942435] hover:bg-[#FDF0F2]"
                  >
                    <ShieldAlert className="h-4 w-4" />
                    Suspender acesso
                  </Button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFEAE4] pt-3">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setDeleteTarget(inspectClient)}
                className="border-[#EBC3CA] text-[#942435] hover:bg-[#FDF0F2]"
              >
                <Trash2 className="h-4 w-4" />
                Excluir cliente
              </Button>
              <Link to={`/studio-elo-7k9m/clientes/${inspectClient.id}`} className="w-full sm:w-auto">
                <Button fullWidth variant="primary">
                  Abrir ficha completa da cliente
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </Link>
            </div>
          </div>
        )}
      </BottomSheet>

      <BottomSheet
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        title="Excluir Cliente Definitivamente"
        subtitle={deleteTarget ? `${deleteTarget.full_name} (${deleteTarget.email})` : undefined}
      >
        {deleteTarget && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-[#F2CAD0] bg-[#FDF0F2] p-4 text-xs leading-relaxed text-[#7F1D2C]">
              <strong>Atenção:</strong> esta ação remove definitivamente a conta de membro,
              matrículas, agendamentos, atividades enviadas, certificados e histórico financeiro
              vinculado a <strong>{deleteTarget.full_name}</strong>. Não é possível desfazer.
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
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
        )}
      </BottomSheet>

      <BottomSheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Cadastrar Cliente"
        subtitle="Crie uma conta de membro e libere um programa opcionalmente."
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <Input
            label="Nome completo"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            required
          />
          <Input
            label="E-mail"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <Input
            label="Telefone / WhatsApp"
            type="tel"
            placeholder="(11) 99999-9999"
            maxLength={19}
            value={phone}
            onChange={(e) => setPhone(formatPhoneBrMask(e.target.value))}
          />
          <Input
            label="Senha provisória (mínimo 8 caracteres)"
            type="password"
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <Select
            label="Liberar produto imediatamente (opcional)"
            value={initialProductId}
            onChange={(e) => setInitialProductId(e.target.value)}
          >
            <option value="">Nenhum no momento</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
          <Button type="submit" fullWidth size="lg" loading={submitting}>
            Cadastrar cliente
          </Button>
        </form>
      </BottomSheet>
    </div>
  );
}
