import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChart3,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  Link2,
  Plus,
  RotateCcw,
  Search,
  TrendingUp,
  XCircle,
  Trash2,
} from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { BottomSheet } from '../../components/ui/BottomSheet';
import { PaymentMethodIcon } from '../../components/ui/PaymentMethodIcon';
import { LoadMoreFooter, useVisiblePagination } from '../../components/ui/LoadMoreFooter';
import { ReceiptPreviewModal } from '../../components/receipts/ReceiptPreviewModal';
import { AdminPaymentLinksPanel } from '../../components/admin/AdminPaymentLinksPanel';
import { ClearTestPaymentsButton } from '../../components/admin/ClearTestPaymentsButton';
import { formatCpfBrMask } from '../../components/admin/ClientSearchPicker';
import type { ReceiptDocumentInput } from '../../lib/receiptGenerator';
import {
  apiFetch,
  ApiError,
  BILLING_CYCLE_LABELS,
  formatCentsAsInputBrl,
  formatCurrencyBrl,
  formatCurrencyMask,
  formatDateTimeSp,
  formatPhoneBrMask,
  parseBrlToCents,
  toSpInputDateAndTime,
  type BillingCycle,
} from '../../lib/api';
import { useLiveRefresh } from '../../lib/liveRefresh';
import { usePageFilter, usePageState } from '../../lib/pageCache';
import { downloadJson } from '../../lib/downloadJson';
import { useToast } from '../../context/ToastContext';

interface FinanceSummary {
  byStatus: Record<string, { count: number; totalCents: number }>;
  byGateway: Array<{ gateway: string; count: number; total_cents: number }>;
  byMethod: Array<{ payment_method: string; count: number; total_cents: number }>;
  monthlySeries: Array<{ monthKey: string; label: string; totalCents: number; count: number }>;
  averageTicketCents: number;
  approvalRatePercent: number;
  totalOrders: number;
  gateways: Array<{
    name: string;
    label: string;
    configured: boolean;
    mode: string;
    missingEnvVars: string[];
  }>;
}

interface PaymentRow {
  id: string;
  user_id: string;
  product_id: string;
  client_name: string;
  client_email: string;
  client_phone: string | null;
  client_cpf?: string | null;
  product_name: string;
  product_billing_cycle?: BillingCycle;
  amount_cents: number;
  base_amount_cents?: number | null;
  installments?: number;
  card_fee_cents?: number;
  card_fee_rate_percent?: number;
  currency: string;
  gateway: string;
  payment_method: string;
  provider_payment_id: string | null;
  status: 'pending' | 'approved' | 'refused' | 'refunded' | 'canceled';
  checkout_url: string | null;
  pix_copy_paste: string | null;
  card_brand: string | null;
  card_last4: string | null;
  paid_at: string | null;
  refunded_at: string | null;
  notes: string;
  created_at: string;
  updated_at: string;
  enrollment_id: string | null;
  enrollment_status: string | null;
  enrollment_expires_at: string | null;
}

interface AuditHistoryItem {
  id: string;
  action: string;
  summary: string;
  actor_role: string | null;
  created_at: string;
}

const STATUS_META: Record<
  PaymentRow['status'],
  { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }
> = {
  approved: { label: 'Aprovado', tone: 'success' },
  pending: { label: 'Pendente', tone: 'warning' },
  refused: { label: 'Recusado', tone: 'danger' },
  refunded: { label: 'Reembolsado', tone: 'neutral' },
  canceled: { label: 'Cancelado', tone: 'danger' },
};

const GATEWAY_LABELS: Record<string, string> = {
  manual: 'Manual',
  efi: 'Efí Bank',
  mercadopago: 'Mercado Pago',
  stripe: 'Stripe',
};

const METHOD_LABELS: Record<string, string> = {
  pix: 'Pix',
  credit_card: 'Cartão de Crédito',
  manual: 'Manual / Transferência',
};

export function AdminFinancePage() {
  const { showToast } = useToast();
  const [summary, setSummary] = usePageState<FinanceSummary | null>('admin/finance', 'summary', null);
  const [payments, setPayments] = usePageState<PaymentRow[]>('admin/finance', 'payments', []);
  const [clients, setClients] = usePageState<Array<{ id: string; full_name: string }>>('admin/finance', 'clients', []);
  const [products, setProducts] = usePageState<
    Array<{ id: string; name: string; price_cents: number }>
  >('admin/finance', 'products', []);

  const [statusFilter, setStatusFilter] = usePageFilter('admin/finance', 'statusFilter', '');
  const [gatewayFilter, setGatewayFilter] = usePageFilter('admin/finance', 'gatewayFilter', '');
  const [search, setSearch] = usePageFilter('admin/finance', 'search', '');
  const [from, setFrom] = usePageFilter('admin/finance', 'from', '');
  const [to, setTo] = usePageFilter('admin/finance', 'to', '');
  const [showCustomDates, setShowCustomDates] = usePageFilter('admin/finance', 'showCustomDates', false);
  const [financeTab, setFinanceTab] = useState<'overview' | 'links'>('overview');
  const [linkCreateSignal, setLinkCreateSignal] = useState(0);
  const paymentsPage = useVisiblePagination(
    payments,
    `${statusFilter}|${gatewayFilter}|${search}|${from}|${to}`,
  );

  // Manual payment modal
  const [createOpen, setCreateOpen] = useState(false);
  const [userId, setUserId] = useState('');
  const [productId, setProductId] = useState('');
  const [amountBrl, setAmountBrl] = useState('');
  const [method, setMethod] = useState<'pix' | 'credit_card' | 'manual'>('pix');
  const [initialStatus, setInitialStatus] = useState<'approved' | 'pending'>('approved');
  const [manualNotes, setManualNotes] = useState('');

  // Detail modal
  const [selectedPayment, setSelectedPayment] = useState<PaymentRow | null>(null);
  const [detailHistory, setDetailHistory] = useState<AuditHistoryItem[]>([]);
  const [detailNotes, setDetailNotes] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [deletePaymentOpen, setDeletePaymentOpen] = useState(false);
  const [deletingPayment, setDeletingPayment] = useState(false);
  const [receiptModal, setReceiptModal] = useState<ReceiptDocumentInput | null>(null);

  function openPaymentReceipt(p: PaymentRow) {
    const st = STATUS_META[p.status];
    setReceiptModal({
      kind: 'payment',
      documentNumber: `PAG-${p.id.slice(0, 8).toUpperCase()}`,
      statusLabel: `Pagamento ${st.label}`,
      statusTone: st.tone,
      clientName: p.client_name,
      clientEmail: p.client_email,
      clientPhone: p.client_phone ? formatPhoneBrMask(p.client_phone) : null,
      clientCpf: p.client_cpf ? formatCpfBrMask(p.client_cpf) : null,
      productName: p.product_name,
      planCycleLabel: p.product_billing_cycle
        ? BILLING_CYCLE_LABELS[p.product_billing_cycle]
        : 'Plano / Mentoria',
      amountFormatted: formatCurrencyBrl(p.amount_cents),
      paymentMethodLabel:
        p.payment_method === 'credit_card' && (p.installments ?? 1) > 1
          ? `${METHOD_LABELS[p.payment_method]} (${p.installments}x de ${formatCurrencyBrl(Math.round(p.amount_cents / (p.installments ?? 1)))})`
          : (METHOD_LABELS[p.payment_method] ?? p.payment_method),
      gatewayLabel: GATEWAY_LABELS[p.gateway] ?? p.gateway,
      transactionId: p.id,
      gatewayTransactionId: p.provider_payment_id,
      startedAtLabel: formatDateTimeSp(p.created_at).full,
      paidAtLabel: p.paid_at ? formatDateTimeSp(p.paid_at).full : undefined,
      expiresAtLabel: p.enrollment_expires_at
        ? `Acesso até ${formatDateTimeSp(p.enrollment_expires_at).full}`
        : p.enrollment_status === 'active'
          ? 'Acesso contínuo ativo'
          : 'Aguardando liberação',
      issuedAtLabel: formatDateTimeSp(new Date().toISOString()).full,
    });
  }

  // Last search actually applied: a background refresh must not use text still being typed
  const applied = useRef({ from, to, search });

  async function loadAll(
    override?: Partial<{ from: string; to: string; status: string; gateway: string; search: string }>,
  ) {
    const f = override?.from !== undefined ? override.from : from;
    const t = override?.to !== undefined ? override.to : to;
    const st = override?.status !== undefined ? override.status : statusFilter;
    const gw = override?.gateway !== undefined ? override.gateway : gatewayFilter;
    const q = override?.search !== undefined ? override.search : search;

    applied.current = { from: f, to: t, search: q };

    const qsSum = new URLSearchParams();
    if (f) qsSum.set('from', f);
    if (t) qsSum.set('to', t);

    const qsPay = new URLSearchParams();
    if (st) qsPay.set('status', st);
    if (gw) qsPay.set('gateway', gw);
    if (q) qsPay.set('search', q);
    if (f) qsPay.set('from', f);
    if (t) qsPay.set('to', t);

    const [sRes, pRes, cRes, prRes] = await Promise.all([
      apiFetch<FinanceSummary>(`/api/admin/finance/summary?${qsSum.toString()}`),
      apiFetch<{ payments: PaymentRow[] }>(`/api/admin/finance/payments?${qsPay.toString()}`),
      apiFetch<{ clients: Array<{ id: string; full_name: string }> }>('/api/admin/clients'),
      apiFetch<{ products: Array<{ id: string; name: string; price_cents: number }> }>(
        '/api/admin/products',
      ),
    ]);

    setSummary(sRes);
    setPayments(pRes.payments);
    setClients(cRes.clients);
    setProducts(prRes.products);
    if (!userId && cRes.clients[0]) setUserId(cRes.clients[0].id);
    if (!productId && prRes.products[0]) {
      setProductId(prRes.products[0].id);
      setAmountBrl(formatCentsAsInputBrl(prRes.products[0].price_cents));
    }

    if (selectedPayment) {
      const updated = pRes.payments.find((x) => x.id === selectedPayment.id);
      if (updated) {
        setSelectedPayment(updated);
      }
    }
  }

  useLiveRefresh(() => loadAll(applied.current));

  useEffect(() => {
    void loadAll();
  }, [statusFilter, gatewayFilter]);

  async function openDetailModal(row: PaymentRow) {
    setSelectedPayment(row);
    setDetailNotes(row.notes ?? '');
    setDetailHistory([]);
    try {
      const res = await apiFetch<{ payment: PaymentRow; history: AuditHistoryItem[] }>(
        `/api/admin/finance/payments/${row.id}`,
      );
      setSelectedPayment(res.payment);
      setDetailNotes(res.payment.notes ?? '');
      setDetailHistory(res.history);
    } catch {
      // Keep row snapshot if fetch fails
    }
  }

  async function handleManualPayment(e: React.FormEvent) {
    e.preventDefault();
    try {
      const cents = parseBrlToCents(amountBrl);
      await apiFetch('/api/admin/finance/payments/manual', {
        method: 'POST',
        body: JSON.stringify({
          userId,
          productId,
          amountCents: cents,
          paymentMethod: method,
          status: initialStatus,
          notes: manualNotes,
        }),
      });
      setCreateOpen(false);
      setManualNotes('');
      showToast('Pagamento registrado com sucesso.', 'success');
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao registrar.', 'error');
    }
  }

  async function handleStatusChange(
    paymentId: string,
    nextStatus: PaymentRow['status'],
    notesToSave?: string,
  ) {
    setUpdatingStatus(true);
    try {
      await apiFetch(`/api/admin/finance/payments/${paymentId}/status`, {
        method: 'PUT',
        body: JSON.stringify({ status: nextStatus, notes: notesToSave }),
      });
      showToast(`Status alterado para ${STATUS_META[nextStatus].label}.`, 'success');
      await loadAll();
      const refreshed = await apiFetch<{ payment: PaymentRow; history: AuditHistoryItem[] }>(
        `/api/admin/finance/payments/${paymentId}`,
      );
      setSelectedPayment(refreshed.payment);
      setDetailHistory(refreshed.history);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao alterar status.', 'error');
    } finally {
      setUpdatingStatus(false);
    }
  }

  async function handleDeletePayment() {
    if (!selectedPayment) return;
    setDeletingPayment(true);
    try {
      const res = await apiFetch<{ backup: unknown }>(
        `/api/admin/finance/payments/${selectedPayment.id}`,
        { method: 'DELETE' },
      );
      downloadJson('pagamento-excluido', res.backup);
      setDeletePaymentOpen(false);
      setSelectedPayment(null);
      showToast('Pagamento excluído. A cópia foi baixada.', 'success');
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao excluir pagamento.', 'error');
    } finally {
      setDeletingPayment(false);
    }
  }

  async function handleSaveNotes() {
    if (!selectedPayment) return;
    setUpdatingStatus(true);
    try {
      await apiFetch(`/api/admin/finance/payments/${selectedPayment.id}/notes`, {
        method: 'PUT',
        body: JSON.stringify({ notes: detailNotes }),
      });
      showToast('Observações salvas.', 'success');
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao salvar notas.', 'error');
    } finally {
      setUpdatingStatus(false);
    }
  }

  function applyQuickPeriod(preset: 'today' | 'month' | '30d' | 'all') {
    const now = new Date();
    const toStr = toSpInputDateAndTime(now.toISOString()).date;
    if (preset === 'all') {
      setFrom('');
      setTo('');
      void loadAll({ from: '', to: '' });
      return;
    }
    if (preset === 'today') {
      setFrom(toStr);
      setTo(toStr);
      void loadAll({ from: toStr, to: toStr });
      return;
    }
    if (preset === 'month') {
      const first = `${toStr.slice(0, 7)}-01`;
      setFrom(first);
      setTo(toStr);
      void loadAll({ from: first, to: toStr });
      return;
    }
    const thirty = toSpInputDateAndTime(new Date(now.getTime() - 30 * 86_400_000).toISOString()).date;
    setFrom(thirty);
    setTo(toStr);
    void loadAll({ from: thirty, to: toStr });
  }

  function copyText(value: string, label: string) {
    void navigator.clipboard?.writeText(value);
    showToast(`${label} copiado.`, 'info');
  }

  const maxMonthCents = Math.max(
    1,
    ...(summary?.monthlySeries.map((m) => m.totalCents) ?? [1]),
  );
  const totalMethodCents = Math.max(
    1,
    summary?.byMethod.reduce((acc, m) => acc + m.total_cents, 0) ?? 1,
  );

  return (
    <div className="space-y-5 animate-fade-slide">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#3E0049]">
            Dashboard Financeiro
          </h1>
          <p className="text-sm text-[#665B69]">
            Faturamento, métricas de conversão, histórico detalhado e gestão de status.
          </p>
        </div>
        <div className="grid w-full grid-cols-3 gap-1.5 sm:flex sm:w-auto sm:items-center sm:gap-2">
          <Link to="/studio-elo-7k9m/reembolsos" className="min-w-0">
            <Button size="sm" variant="outline" fullWidth className="whitespace-nowrap px-2 sm:px-3">
              <RotateCcw className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Reembolsos</span>
            </Button>
          </Link>
          <Button
            size="sm"
            variant="secondary"
            fullWidth
            onClick={() => {
              setFinanceTab('links');
              setLinkCreateSignal((n) => n + 1);
            }}
            className="whitespace-nowrap px-2 sm:w-auto sm:px-3"
          >
            <Link2 className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Link pgto</span>
          </Button>
          <Button
            size="sm"
            fullWidth
            onClick={() => setCreateOpen(true)}
            className="whitespace-nowrap px-2 sm:w-auto sm:px-3"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Registrar</span>
          </Button>
        </div>
      </div>

      {/* Section Switcher: Visão & Lançamentos vs Links de Pagamento */}
      <div className="grid grid-cols-2 gap-2 sm:flex">
        <button
          type="button"
          onClick={() => setFinanceTab('overview')}
          className={`flex min-h-[42px] items-center justify-center gap-2 rounded-xl border px-4 text-xs font-semibold transition sm:text-sm ${
            financeTab === 'overview'
              ? 'border-[#3E0049] bg-[#3E0049] text-white shadow-xs'
              : 'border-[#D4C4D8] bg-white text-[#433946] hover:border-[#3E0049]'
          }`}
        >
          <BarChart3 className="h-4 w-4 shrink-0" />
          <span>Lançamentos &amp; Métricas</span>
        </button>
        <button
          type="button"
          onClick={() => setFinanceTab('links')}
          className={`flex min-h-[42px] items-center justify-center gap-2 rounded-xl border px-4 text-xs font-semibold transition sm:text-sm ${
            financeTab === 'links'
              ? 'border-[#3E0049] bg-[#3E0049] text-white shadow-xs'
              : 'border-[#D4C4D8] bg-white text-[#433946] hover:border-[#3E0049]'
          }`}
        >
          <Link2 className="h-4 w-4 shrink-0" />
          <span>Links de Pagamento</span>
        </button>
      </div>

      {financeTab === 'links' ? (
        <AdminPaymentLinksPanel
          products={products}
          createSignal={linkCreateSignal}
          onLinksChanged={() => void loadAll()}
        />
      ) : (
        <>

      {/* Compact Period Filter */}
      <Card padding="sm" className="space-y-2.5 p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#594E5C]">
            Período de análise
          </p>
          <button
            type="button"
            onClick={() => setShowCustomDates((v) => !v)}
            className="text-xs font-semibold text-[#3E0049] underline sm:hidden"
          >
            {showCustomDates ? 'Ocultar datas' : 'Personalizar datas'}
          </button>
        </div>

        <div className="grid grid-cols-4 gap-1.5 sm:flex sm:flex-wrap">
          <button
            type="button"
            onClick={() => applyQuickPeriod('today')}
            className="min-h-[36px] rounded-xl border border-[#D4C4D8] bg-[#FAF6FB] px-2 py-1 text-xs font-semibold text-[#3E0049] hover:bg-[#F4ECF6]"
          >
            Hoje
          </button>
          <button
            type="button"
            onClick={() => applyQuickPeriod('month')}
            className="min-h-[36px] rounded-xl border border-[#D4C4D8] bg-[#FAF6FB] px-2 py-1 text-xs font-semibold text-[#3E0049] hover:bg-[#F4ECF6]"
          >
            Este mês
          </button>
          <button
            type="button"
            onClick={() => applyQuickPeriod('30d')}
            className="min-h-[36px] rounded-xl border border-[#D4C4D8] bg-[#FAF6FB] px-2 py-1 text-xs font-semibold text-[#3E0049] hover:bg-[#F4ECF6]"
          >
            30 dias
          </button>
          <button
            type="button"
            onClick={() => applyQuickPeriod('all')}
            className="min-h-[36px] rounded-xl border border-[#D4C4D8] bg-white px-2 py-1 text-xs font-semibold text-[#564D58] hover:bg-[#FAF6FB]"
          >
            Tudo
          </button>
        </div>

        <div
          className={`${showCustomDates ? 'grid' : 'hidden sm:grid'} grid-cols-1 gap-2.5 sm:grid-cols-[1fr_1fr_auto]`}
        >
          <Input label="De" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          <Input label="Até" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          <div className="flex items-end">
            <Button variant="secondary" fullWidth onClick={() => void loadAll()}>
              Aplicar período
            </Button>
          </div>
        </div>
      </Card>

      {/* Executive KPI Cards */}
      {summary && (
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-5">
          <Card padding="sm" className="border-t-[3px] border-t-[#1C6445] p-3 sm:p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-[11px] font-semibold text-[#594E5C] sm:text-xs">
                  Faturamento Aprovado
                </p>
                <p className="mt-1 text-base font-bold text-[#1C6445] sm:mt-1.5 sm:text-lg">
                  {formatCurrencyBrl(summary.byStatus.approved?.totalCents ?? 0)}
                </p>
                <p className="mt-0.5 text-[10px] text-[#665B69] sm:text-[11px]">
                  {summary.byStatus.approved?.count ?? 0} venda(s) confirmada(s)
                </p>
              </div>
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#C6E6D4] bg-[#ECF7F1] text-[#1C6445] sm:h-9 sm:w-9 sm:rounded-xl">
                <CheckCircle2 className="h-4 w-4" />
              </span>
            </div>
          </Card>

          <Card padding="sm" className="border-t-[3px] border-t-[#C98C0E] p-3 sm:p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-[11px] font-semibold text-[#594E5C] sm:text-xs">
                  Pendentes
                </p>
                <p className="mt-1 text-base font-bold text-[#945D06] sm:mt-1.5 sm:text-lg">
                  {formatCurrencyBrl(summary.byStatus.pending?.totalCents ?? 0)}
                </p>
                <p className="mt-0.5 text-[10px] text-[#665B69] sm:text-[11px]">
                  {summary.byStatus.pending?.count ?? 0} em aberto
                </p>
              </div>
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#F4DBAB] bg-[#FEF6E6] text-[#945D06] sm:h-9 sm:w-9 sm:rounded-xl">
                <Clock className="h-4 w-4" />
              </span>
            </div>
          </Card>

          <Card padding="sm" className="border-t-[3px] border-t-[#9E2A3B] p-3 sm:p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-[11px] font-semibold text-[#594E5C] sm:text-xs">
                  Recusados / Cancel.
                </p>
                <p className="mt-1 text-base font-bold text-[#942435] sm:mt-1.5 sm:text-lg">
                  {formatCurrencyBrl(
                    (summary.byStatus.refused?.totalCents ?? 0) +
                      (summary.byStatus.canceled?.totalCents ?? 0),
                  )}
                </p>
                <p className="mt-0.5 text-[10px] text-[#665B69] sm:text-[11px]">
                  {(summary.byStatus.refused?.count ?? 0) + (summary.byStatus.canceled?.count ?? 0)}{' '}
                  pedido(s)
                </p>
              </div>
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#F2CAD0] bg-[#FDF0F2] text-[#942435] sm:h-9 sm:w-9 sm:rounded-xl">
                <XCircle className="h-4 w-4" />
              </span>
            </div>
          </Card>

          <Card padding="sm" className="border-t-[3px] border-t-[#665B69] p-3 sm:p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-[11px] font-semibold text-[#594E5C] sm:text-xs">
                  Reembolsos
                </p>
                <p className="mt-1 text-base font-bold text-[#483E4B] sm:mt-1.5 sm:text-lg">
                  {formatCurrencyBrl(summary.byStatus.refunded?.totalCents ?? 0)}
                </p>
                <p className="mt-0.5 text-[10px] text-[#665B69] sm:text-[11px]">
                  {summary.byStatus.refunded?.count ?? 0} reembolso(s)
                </p>
              </div>
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E6DFD6] bg-[#F3EFEA] text-[#564D58] sm:h-9 sm:w-9 sm:rounded-xl">
                <RotateCcw className="h-4 w-4" />
              </span>
            </div>
          </Card>

          <Card padding="sm" className="col-span-2 border-t-[3px] border-t-[#3E0049] p-3 sm:p-4 lg:col-span-1">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-[11px] font-semibold text-[#594E5C] sm:text-xs">
                  Ticket Médio
                </p>
                <p className="mt-1 text-base font-bold text-[#3E0049] sm:mt-1.5 sm:text-lg">
                  {formatCurrencyBrl(summary.averageTicketCents)}
                </p>
                <p className="mt-0.5 text-[10px] text-[#665B69] sm:text-[11px]">
                  Aprovação: {summary.approvalRatePercent}%
                </p>
              </div>
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E2D0E7] bg-[#F4ECF6] text-[#3E0049] sm:h-9 sm:w-9 sm:rounded-xl">
                <TrendingUp className="h-4 w-4" />
              </span>
            </div>
          </Card>
        </div>
      )}

      {/* Charts & Breakdown Dashboard Row */}
      {summary && (
        <div className="grid gap-4 md:grid-cols-2">
          {/* Monthly Revenue Bars */}
          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-[#3E0049]" />
                <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
                  Evolução por Mês
                </h2>
              </div>
              <span className="text-xs text-[#665B69]">Vendas aprovadas</span>
            </div>

            {summary.monthlySeries.length === 0 ? (
              <p className="py-4 text-xs text-[#665B69]">
                Nenhuma receita aprovada no período selecionado.
              </p>
            ) : (
              <div className="space-y-2.5">
                {summary.monthlySeries.map((m) => {
                  const pct = Math.max(8, Math.round((m.totalCents / maxMonthCents) * 100));
                  return (
                    <div key={m.monthKey} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold capitalize text-[#1F1722]">{m.label}</span>
                        <span className="font-bold text-[#3E0049]">
                          {formatCurrencyBrl(m.totalCents)} ({m.count})
                        </span>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#EFEAE4]">
                        <div
                          className="h-full rounded-full bg-[#3E0049] transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* Distribution by Payment Method & Gateways */}
          <Card className="space-y-4">
            <div className="flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-[#3E0049]" />
              <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
                Meios de Pagamento & Gateways
              </h2>
            </div>

            {summary.byMethod.length === 0 ? (
              <p className="text-xs text-[#665B69]">Sem pagamentos aprovados no período.</p>
            ) : (
              <div className="space-y-2.5">
                {summary.byMethod.map((m) => {
                  const pct = Math.round((m.total_cents / totalMethodCents) * 100);
                  return (
                    <div
                      key={m.payment_method}
                      className="flex items-center justify-between gap-3 rounded-xl border border-[#EFEAE4] bg-[#FAF8F5] px-3 py-2"
                    >
                      <div className="flex items-center gap-2.5">
                        <PaymentMethodIcon method={m.payment_method} size={22} />
                        <div>
                          <p className="text-xs font-semibold text-[#1F1722]">
                            {METHOD_LABELS[m.payment_method] ?? m.payment_method}
                          </p>
                          <p className="text-[11px] text-[#665B69]">
                            {m.count} transação(ões) • {pct}%
                          </p>
                        </div>
                      </div>
                      <span className="text-sm font-bold text-[#3E0049]">
                        {formatCurrencyBrl(m.total_cents)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 border-t border-[#EFEAE4] pt-3 text-xs">
              <span className="text-[#594E5C]">
                Taxas, credenciais e ativação ficam na aba <strong>Gateway de Pagamento</strong>.
              </span>
              <Link
                to="/studio-elo-7k9m/gateways"
                className="inline-flex shrink-0 items-center gap-1 font-semibold text-[#3E0049] hover:underline"
              >
                Configurar gateways
                <ExternalLink className="h-3 w-3" />
              </Link>
            </div>
          </Card>
        </div>
      )}

      {/* Search & Filters for Sales List */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
            Histórico de Vendas e Pagamentos
          </h2>
          <p className="text-xs text-[#665B69]">
            Toque em qualquer registro para ver o ID completo, detalhes e alterar o status.
          </p>
        </div>

        <Card padding="sm" className="grid gap-3 md:grid-cols-[1fr_170px_170px_auto]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-[#746978]" />
            <input
              type="search"
              placeholder="Buscar por cliente, produto ou ID da transação..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void loadAll()}
              className="min-h-[46px] w-full rounded-xl border-[1.5px] border-[#CBB9CE] bg-white pl-10 pr-3.5 text-sm focus:border-[#3E0049] focus:outline-none"
            />
          </div>
          <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">Todos os status</option>
            <option value="approved">Aprovados</option>
            <option value="pending">Pendentes</option>
            <option value="refused">Recusados</option>
            <option value="refunded">Reembolsados</option>
            <option value="canceled">Cancelados</option>
          </Select>
          <Select value={gatewayFilter} onChange={(e) => setGatewayFilter(e.target.value)}>
            <option value="">Todos os gateways</option>
            <option value="mercadopago">Mercado Pago</option>
            <option value="manual">Manual</option>
          </Select>
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={() => void loadAll()}>
              Buscar
            </Button>
            <a
              href={`/api/admin/finance/export.csv?${new URLSearchParams({
                ...(statusFilter ? { status: statusFilter } : {}),
                ...(gatewayFilter ? { gateway: gatewayFilter } : {}),
                ...(search ? { search } : {}),
                ...(from ? { from } : {}),
                ...(to ? { to } : {}),
              }).toString()}`}
              download
              className="shrink-0"
            >
              <Button type="button" variant="outline" title="Exportar relatório CSV com CPF para contabilidade">
                <Download className="h-4 w-4" />
                CSV
              </Button>
            </a>
          </div>
        </Card>
      </div>

      {/* Interactive Clickable Sales List */}
      <div className="space-y-2.5">
        {payments.length === 0 ? (
          <Card>
            <p className="text-sm text-[#665B69]">
              Nenhum pagamento encontrado com os filtros aplicados.
            </p>
          </Card>
        ) : (
          <>
            {paymentsPage.visibleItems.map((p) => {
            const st = STATUS_META[p.status];
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => void openDetailModal(p)}
                className="w-full text-left"
              >
                <Card
                  padding="sm"
                  className="space-y-2.5 transition hover:border-[#3E0049] hover:shadow-[0_6px_20px_rgba(41,0,49,0.1)] sm:flex sm:items-center sm:justify-between sm:space-y-0 sm:gap-3"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#DFD4CA] bg-[#FAF8F5]">
                      <PaymentMethodIcon method={p.payment_method} size={22} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-1.5 sm:justify-start">
                        <p className="truncate text-sm font-semibold text-[#1F1722]">{p.client_name}</p>
                        <Badge tone={st.tone}>{st.label}</Badge>
                      </div>
                      <p className="mt-0.5 truncate text-xs text-[#665B69]">
                        {p.product_name} • {formatDateTimeSp(p.created_at).full}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-[#EFEAE4] pt-2 sm:border-t-0 sm:pt-0 sm:justify-end">
                    <p className="text-base font-bold text-[#3E0049] sm:text-sm">
                      {formatCurrencyBrl(p.amount_cents)}
                    </p>
                    <div className="flex items-center gap-1.5 text-[11px] text-[#665B69]">
                      <Badge tone="plum">{GATEWAY_LABELS[p.gateway] ?? p.gateway}</Badge>
                      <span>{METHOD_LABELS[p.payment_method] ?? p.payment_method}</span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-[#9A909D]" />
                    </div>
                  </div>
                </Card>
              </button>
            );
            })}
            <LoadMoreFooter
              visibleCount={paymentsPage.visibleCount}
              totalCount={paymentsPage.totalCount}
              onShowMore={paymentsPage.showMore}
              onShowAll={paymentsPage.showAll}
              itemLabel="pagamentos"
            />
          </>
        )}
      </div>
      </>
      )}

      {/* Payment Detail & Status Management Modal */}
      <BottomSheet
        open={Boolean(selectedPayment)}
        onClose={() => setSelectedPayment(null)}
        title="Detalhes do Pagamento"
        subtitle={selectedPayment ? `ID: ${selectedPayment.id}` : undefined}
        maxWidthClass="md:max-w-xl"
      >
        {selectedPayment && (
          <div className="space-y-4">
            {/* Top Value & Status Summary */}
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#E3D0E8] bg-[#FAF6FB] p-3.5">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#DFD4CA] bg-white">
                  <PaymentMethodIcon method={selectedPayment.payment_method} size={24} />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-[#665B69]">Valor cobrado</p>
                  <p className="text-lg font-bold text-[#3E0049] sm:text-xl">
                    {formatCurrencyBrl(selectedPayment.amount_cents)}
                  </p>
                  {selectedPayment.payment_method === 'credit_card' &&
                    ((selectedPayment.installments ?? 1) > 1 ||
                      (selectedPayment.card_fee_cents ?? 0) > 0) && (
                      <p className="mt-0.5 text-[11px] font-medium text-[#594E5C]">
                        {selectedPayment.installments ?? 1}x de{' '}
                        {formatCurrencyBrl(
                          Math.round(
                            selectedPayment.amount_cents / (selectedPayment.installments ?? 1),
                          ),
                        )}
                        {(selectedPayment.card_fee_cents ?? 0) > 0 && (
                          <span className="text-[#945D06]">
                            {' '}
                            • Plano{' '}
                            {formatCurrencyBrl(
                              selectedPayment.base_amount_cents ??
                                selectedPayment.amount_cents - (selectedPayment.card_fee_cents ?? 0),
                            )}{' '}
                            + taxa {formatCurrencyBrl(selectedPayment.card_fee_cents ?? 0)}
                            {selectedPayment.card_fee_rate_percent
                              ? ` (${selectedPayment.card_fee_rate_percent.toFixed(2).replace('.', ',')}%)`
                              : ''}
                          </span>
                        )}
                      </p>
                    )}
                </div>
              </div>
              <div className="shrink-0 text-right">
                <Badge tone={STATUS_META[selectedPayment.status].tone}>
                  {STATUS_META[selectedPayment.status].label}
                </Badge>
                <p className="mt-1 text-[11px] text-[#665B69]">
                  {GATEWAY_LABELS[selectedPayment.gateway] ?? selectedPayment.gateway} •{' '}
                  {METHOD_LABELS[selectedPayment.payment_method] ?? selectedPayment.payment_method}
                </p>
              </div>
            </div>

            <Button
              type="button"
              size="sm"
              fullWidth
              variant="secondary"
              onClick={() => openPaymentReceipt(selectedPayment)}
            >
              <FileText className="h-4 w-4 text-[#3E0049]" />
              Gerar Comprovante (PDF / PNG)
            </Button>

            {/* IDs & Gateway Identifiers */}
            <div className="space-y-2 rounded-2xl border border-[#E6DFD6] bg-white p-3.5 text-xs">
              <p className="font-semibold uppercase tracking-wide text-[#594E5C]">
                Identificadores da Transação
              </p>
              <div className="flex items-center justify-between gap-2">
                <span className="shrink-0 text-[#665B69]">ID Interno:</span>
                <button
                  type="button"
                  onClick={() => copyText(selectedPayment.id, 'ID do pagamento')}
                  className="inline-flex min-w-0 items-center gap-1.5 font-mono font-semibold text-[#3E0049] hover:underline"
                >
                  <span className="truncate">{selectedPayment.id}</span>
                  <Copy className="h-3.5 w-3.5 shrink-0" />
                </button>
              </div>
              {selectedPayment.provider_payment_id && (
                <div className="flex items-center justify-between gap-2">
                  <span className="shrink-0 text-[#665B69]">ID Gateway:</span>
                  <button
                    type="button"
                    onClick={() =>
                      copyText(selectedPayment.provider_payment_id!, 'ID do gateway')
                    }
                    className="inline-flex min-w-0 items-center gap-1.5 font-mono font-semibold text-[#1F1722] hover:underline"
                  >
                    <span className="truncate">{selectedPayment.provider_payment_id}</span>
                    <Copy className="h-3.5 w-3.5 shrink-0" />
                  </button>
                </div>
              )}
              {selectedPayment.card_last4 && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#665B69]">Cartão:</span>
                  <span className="font-semibold">
                    {selectedPayment.card_brand ?? 'Cartão'} •••• {selectedPayment.card_last4}
                  </span>
                </div>
              )}
            </div>

            {/* Client & Product Info */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 rounded-2xl border border-[#E6DFD6] p-4 text-xs">
                <p className="font-semibold uppercase tracking-wide text-[#594E5C]">Cliente</p>
                <p className="text-sm font-semibold text-[#1F1722]">{selectedPayment.client_name}</p>
                <p className="text-[#665B69]">{selectedPayment.client_email}</p>
                {selectedPayment.client_phone && (
                  <p className="text-[#665B69]">WhatsApp: {selectedPayment.client_phone}</p>
                )}
                <Link
                  to={`/studio-elo-7k9m/clientes/${selectedPayment.user_id}`}
                  onClick={() => setSelectedPayment(null)}
                  className="mt-1 inline-flex items-center gap-1 font-semibold text-[#3E0049] hover:underline"
                >
                  Abrir perfil da cliente
                  <ExternalLink className="h-3 w-3" />
                </Link>
              </div>

              <div className="space-y-1.5 rounded-2xl border border-[#E6DFD6] p-4 text-xs">
                <p className="font-semibold uppercase tracking-wide text-[#594E5C]">
                  Programa & Acesso
                </p>
                <p className="text-sm font-semibold text-[#1F1722]">
                  {selectedPayment.product_name}
                </p>
                {selectedPayment.product_billing_cycle && (
                  <p className="text-[#A86F05] font-semibold">
                    Plano {BILLING_CYCLE_LABELS[selectedPayment.product_billing_cycle]}
                  </p>
                )}
                <p className="text-[#665B69]">
                  Matrícula:{' '}
                  <strong>
                    {selectedPayment.enrollment_status === 'active'
                      ? 'Liberada (Ativa)'
                      : selectedPayment.enrollment_status === 'revoked'
                        ? 'Revogada'
                        : 'Aguardando aprovação'}
                  </strong>
                </p>
                {selectedPayment.enrollment_expires_at && (
                  <p className="text-[#665B69]">
                    Prazo até {formatDateTimeSp(selectedPayment.enrollment_expires_at).date}
                  </p>
                )}
              </div>
            </div>

            {/* Timestamps */}
            <div className="grid grid-cols-2 gap-2 rounded-2xl border border-[#E6DFD6] bg-[#FAF8F5] p-3.5 text-xs">
              <div>
                <p className="text-[#665B69]">Criado em</p>
                <p className="font-semibold text-[#1F1722]">
                  {formatDateTimeSp(selectedPayment.created_at).full}
                </p>
              </div>
              <div>
                <p className="text-[#665B69]">Pago em</p>
                <p className="font-semibold text-[#1F1722]">
                  {selectedPayment.paid_at
                    ? formatDateTimeSp(selectedPayment.paid_at).full
                    : '—'}
                </p>
              </div>
              {selectedPayment.refunded_at && (
                <div>
                  <p className="text-[#665B69]">Reembolsado em</p>
                  <p className="font-semibold text-[#942435]">
                    {formatDateTimeSp(selectedPayment.refunded_at).full}
                  </p>
                </div>
              )}
              <div>
                <p className="text-[#665B69]">Última atualização</p>
                <p className="font-semibold text-[#1F1722]">
                  {formatDateTimeSp(selectedPayment.updated_at).full}
                </p>
              </div>
            </div>

            {/* Status Change Controls */}
            <div className="space-y-2.5 rounded-2xl border border-[#DFCFE4] bg-[#FAF6FB] p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#3E0049]">
                Alterar Status do Pagamento
              </p>
              <p className="text-[11px] text-[#594E5C]">
                Aprovar libera automaticamente o acesso na área de membros; recusar, cancelar ou
                reembolsar revoga o acesso vinculado a este pagamento.
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {(['approved', 'pending', 'refused', 'refunded', 'canceled'] as const).map(
                  (target) => {
                    const isCurrent = selectedPayment.status === target;
                    return (
                      <Button
                        key={target}
                        size="sm"
                        variant={isCurrent ? 'primary' : 'outline'}
                        disabled={isCurrent || updatingStatus}
                        onClick={() => void handleStatusChange(selectedPayment.id, target)}
                      >
                        {isCurrent && <Check className="h-3.5 w-3.5" />}
                        {STATUS_META[target].label}
                      </Button>
                    );
                  },
                )}
              </div>
            </div>

            {/* Editable Notes */}
            <div className="space-y-2">
              <Textarea
                label="Observações administrativas"
                rows={2}
                value={detailNotes}
                onChange={(e) => setDetailNotes(e.target.value)}
              />
              <Button
                size="sm"
                variant="secondary"
                loading={updatingStatus}
                onClick={() => void handleSaveNotes()}
              >
                Salvar observações
              </Button>
            </div>

            <Button
              size="sm"
              variant="ghost"
              className="text-[#942435]"
              onClick={() => setDeletePaymentOpen(true)}
            >
              <Trash2 className="h-4 w-4" />
              Excluir pagamento
            </Button>

            {/* Audit History for this payment */}
            {detailHistory.length > 0 && (
              <div className="space-y-2 border-t border-[#EFEAE4] pt-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#594E5C]">
                  Histórico de Alterações
                </p>
                <div className="space-y-1.5">
                  {detailHistory.map((h) => (
                    <div key={h.id} className="rounded-xl bg-[#FAF8F5] px-3 py-2 text-[11px]">
                      <p className="font-semibold text-[#1F1722]">{h.summary}</p>
                      <p className="text-[#665B69]">
                        {formatDateTimeSp(h.created_at).full} • {h.actor_role ?? 'Sistema'}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </BottomSheet>

      <ConfirmDialog
        open={deletePaymentOpen}
        onClose={() => setDeletePaymentOpen(false)}
        onConfirm={handleDeletePayment}
        loading={deletingPayment}
        title="Excluir este pagamento?"
        message={
          selectedPayment
            ? `${selectedPayment.client_name}, ${formatCurrencyBrl(selectedPayment.amount_cents)}. ` +
              (selectedPayment.status === 'approved' && selectedPayment.gateway !== 'manual'
                ? 'Este pagamento foi aprovado pelo gateway: excluir NÃO devolve o dinheiro, só apaga o registro daqui. '
                : '') +
              'Uma cópia será baixada. O acesso já liberado não muda; para remover, exclua também a assinatura.'
            : ''
        }
        confirmLabel="Excluir pagamento"
      />

      {/* Manual Payment Modal */}
      <BottomSheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Registrar Pagamento Manual"
      >
        <form onSubmit={handleManualPayment} className="space-y-4">
          <Select label="Cliente" value={userId} onChange={(e) => setUserId(e.target.value)} required>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.full_name}
              </option>
            ))}
          </Select>
          <Select
            label="Produto / Plano"
            value={productId}
            onChange={(e) => {
              setProductId(e.target.value);
              const found = products.find((p) => p.id === e.target.value);
              if (found) setAmountBrl(formatCentsAsInputBrl(found.price_cents));
            }}
            required
          >
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
          <Input
            label="Valor (R$)"
            inputMode="numeric"
            placeholder="0,00"
            value={amountBrl}
            onChange={(e) => setAmountBrl(formatCurrencyMask(e.target.value))}
            required
          />
          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Método"
              value={method}
              onChange={(e) => setMethod(e.target.value as typeof method)}
            >
              <option value="pix">Pix</option>
              <option value="credit_card">Cartão</option>
              <option value="manual">Manual / Transferência</option>
            </Select>
            <Select
              label="Status inicial"
              value={initialStatus}
              onChange={(e) => setInitialStatus(e.target.value as typeof initialStatus)}
            >
              <option value="approved">Aprovado (libera acesso)</option>
              <option value="pending">Pendente</option>
            </Select>
          </div>
          <Textarea
            label="Observações (opcional)"
            rows={2}
            value={manualNotes}
            onChange={(e) => setManualNotes(e.target.value)}
          />
          <Button type="submit" fullWidth size="lg">
            Registrar pagamento
          </Button>
        </form>
      </BottomSheet>

      {financeTab === 'overview' && <ClearTestPaymentsButton onCleared={() => loadAll()} />}

      <ReceiptPreviewModal
        open={Boolean(receiptModal)}
        onClose={() => setReceiptModal(null)}
        receipt={receiptModal}
      />
    </div>
  );
}
