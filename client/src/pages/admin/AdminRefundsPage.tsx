import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Info,
  RotateCcw,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Textarea } from '../../components/ui/Input';
import { BottomSheet } from '../../components/ui/BottomSheet';
import { PageSkeleton } from '../../components/ui/PageSkeleton';
import { LoadMoreFooter, useVisiblePagination } from '../../components/ui/LoadMoreFooter';
import {
  apiFetch,
  ApiError,
  formatCurrencyBrl,
  formatDateTimeSp,
} from '../../lib/api';
import { useLiveRefresh } from '../../lib/liveRefresh';
import { usePageFilter, usePageLoading, usePageState } from '../../lib/pageCache';
import { useToast } from '../../context/ToastContext';

interface RefundRequestRow {
  id: string;
  payment_id: string;
  user_id: string;
  product_id: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  admin_notes: string;
  purchase_date_at: string;
  eligible_until: string;
  requested_at: string;
  reviewed_at: string | null;
  client_name: string;
  client_email: string;
  client_phone: string | null;
  product_name: string;
  amount_cents: number;
  gateway: string;
  payment_method: string;
  payment_status: string;
  enrollment_status: string | null;
}

const STATUS_BADGE: Record<
  RefundRequestRow['status'],
  { label: string; tone: 'warning' | 'success' | 'danger' }
> = {
  pending: { label: 'Em análise', tone: 'warning' },
  approved: { label: 'Aprovado e Reembolsado', tone: 'success' },
  rejected: { label: 'Recusado', tone: 'danger' },
};

export function AdminRefundsPage() {
  const { showToast } = useToast();
  const [requests, setRequests] = usePageState<RefundRequestRow[]>('admin/refunds', 'requests', []);
  const [counts, setCounts] = usePageState('admin/refunds', 'counts', { pending: 0, approved: 0, rejected: 0 });
  const [filter, setFilter] = usePageFilter<'all' | 'pending' | 'approved' | 'rejected'>('admin/refunds', 'filter', 'all');
  const [loading, setLoading] = usePageLoading('admin/refunds');
  const refundsPage = useVisiblePagination(requests, filter);

  const [selected, setSelected] = useState<RefundRequestRow | null>(null);
  const [decisionMode, setDecisionMode] = useState<'approve' | 'reject' | null>(null);
  const [adminNotes, setAdminNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function loadAll(nextFilter = filter) {
    if (requests.length === 0) setLoading(true);
    try {
      const qs = nextFilter !== 'all' ? `?status=${nextFilter}` : '';
      const res = await apiFetch<{
        refundRequests: RefundRequestRow[];
        counts: { pending: number; approved: number; rejected: number };
      }>(`/api/admin/refunds${qs}`);
      setRequests(res.refundRequests);
      setCounts(res.counts);
    } finally {
      setLoading(false);
    }
  }

  useLiveRefresh(() => loadAll());

  useEffect(() => {
    void loadAll(filter);
  }, [filter]);

  function openDecision(row: RefundRequestRow, mode: 'approve' | 'reject') {
    setSelected(row);
    setDecisionMode(mode);
    setAdminNotes('');
  }

  async function submitDecision(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !decisionMode) return;
    setSubmitting(true);
    try {
      await apiFetch(`/api/admin/refunds/${selected.id}/${decisionMode}`, {
        method: 'POST',
        body: JSON.stringify({ adminNotes }),
      });
      showToast(
        decisionMode === 'approve'
          ? 'Reembolso aprovado e acesso do produto revogado com sucesso.'
          : 'Solicitação de reembolso recusada. Cliente notificada.',
        'success',
      );
      setSelected(null);
      setDecisionMode(null);
      await loadAll(filter);
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : 'Erro ao processar solicitação.',
        'error',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5 animate-fade-slide">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#3E0049]">
            Central de Reembolsos
          </h1>
          <p className="mt-0.5 text-sm text-[#665B69]">
            Analise, aprove ou recuse pedidos solicitados pelos clientes dentro da garantia legal de 7 dias (Art. 49 do CDC).
          </p>
        </div>
      </div>

      {/* KPI counters */}
      <div className="grid grid-cols-3 gap-3">
        <Card padding="sm" className="border-[#E5C97B] bg-[#FFFDF8]">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#9A6306]">
            Em análise
          </p>
          <p className="mt-1 text-2xl font-bold text-[#3E0049]">{counts.pending}</p>
        </Card>
        <Card padding="sm" className="border-[#C5E4D3] bg-[#F4FBF7]">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#1C6445]">
            Aprovados
          </p>
          <p className="mt-1 text-2xl font-bold text-[#1C6445]">{counts.approved}</p>
        </Card>
        <Card padding="sm" className="border-[#EFEAE4] bg-white">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#594E5C]">
            Recusados
          </p>
          <p className="mt-1 text-2xl font-bold text-[#1F1722]">{counts.rejected}</p>
        </Card>
      </div>

      {/* Legal note */}
      <Card className="border-[#E2D6E7] bg-[#FAF6FB] p-4">
        <div className="flex items-start gap-2.5 text-xs text-[#433946]">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#3E0049]" />
          <p className="leading-relaxed">
            <strong>Regra automática de 7 dias:</strong> o sistema bloqueia pedidos enviados após{' '}
            <strong>7 dias corridos da data da compra</strong>. Ao aprovar um pedido abaixo, o
            pagamento passa para status <strong>Reembolsado</strong> e o acesso ao produto é
            automaticamente revogado. (Se pago pelo Mercado Pago, faça também o estorno na conta
            Mercado Pago caso necessário.)
          </p>
        </div>
      </Card>

      {/* Filter pills */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['all', 'Todos'],
            ['pending', `Em análise (${counts.pending})`],
            ['approved', 'Aprovados'],
            ['rejected', 'Recusados'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`min-h-[38px] rounded-full px-4 text-xs font-semibold transition ${
              filter === key
                ? 'bg-[#3E0049] text-white'
                : 'border border-[#D4C4D8] bg-white text-[#594E5C] hover:bg-[#FAF6FB]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* List */}
      {loading ? (
        <PageSkeleton variant="list" />
      ) : requests.length === 0 ? (
        <Card className="py-10 text-center">
          <RotateCcw className="mx-auto h-7 w-7 text-[#C98C0E]" />
          <p className="mt-2 text-sm font-medium text-[#594E5C]">
            Nenhuma solicitação de reembolso neste filtro.
          </p>
        </Card>
      ) : (
        <div className="space-y-3">
          {refundsPage.visibleItems.map((rr) => {
            const badge = STATUS_BADGE[rr.status];
            return (
              <Card key={rr.id} className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={badge.tone}>{badge.label}</Badge>
                      <span className="text-xs font-semibold text-[#3E0049]">
                        {formatCurrencyBrl(rr.amount_cents)}
                      </span>
                      <span className="text-xs text-[#665B69]">
                        • {rr.gateway.toUpperCase()} ({rr.payment_method})
                      </span>
                    </div>
                    <h3 className="text-base font-semibold text-[#1F1722]">{rr.product_name}</h3>
                    <p className="text-xs text-[#433946]">
                      Cliente: <strong>{rr.client_name}</strong> ({rr.client_email})
                    </p>
                  </div>

                  <div className="text-right text-xs text-[#665B69]">
                    <p>Compra: {formatDateTimeSp(rr.purchase_date_at).full}</p>
                    <p>Prazo 7d: até {formatDateTimeSp(rr.eligible_until).full}</p>
                    <p className="mt-0.5 font-medium text-[#3E0049]">
                      Solicitado em {formatDateTimeSp(rr.requested_at).full}
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-[#EFEAE4] bg-[#FAF8F5] p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#594E5C]">
                    Motivo informado pela cliente
                  </p>
                  <p className="mt-1 text-sm text-[#1F1722]">{rr.reason}</p>
                </div>

                {rr.admin_notes && (
                  <div className="rounded-xl border border-[#DFD2E3] bg-[#FAF6FB] p-3 text-xs text-[#3E0049]">
                    <strong>Resposta da administração:</strong> {rr.admin_notes}
                  </div>
                )}

                {rr.status === 'pending' && (
                  <div className="flex flex-wrap justify-end gap-2 pt-1">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => openDecision(rr, 'reject')}
                      className="text-[#9E2A3B]"
                    >
                      <XCircle className="h-4 w-4" />
                      Recusar pedido
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => openDecision(rr, 'approve')}
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      Aprovar reembolso
                    </Button>
                  </div>
                )}
              </Card>
            );
          })}
          <LoadMoreFooter
            visibleCount={refundsPage.visibleCount}
            totalCount={refundsPage.totalCount}
            onShowMore={refundsPage.showMore}
            onShowAll={refundsPage.showAll}
            itemLabel="solicitações"
          />
        </div>
      )}

      <BottomSheet
        open={Boolean(selected && decisionMode)}
        onClose={() => {
          setSelected(null);
          setDecisionMode(null);
        }}
        title={
          decisionMode === 'approve'
            ? 'Confirmar Aprovação do Reembolso'
            : 'Recusar Solicitação de Reembolso'
        }
        subtitle={
          selected
            ? `${selected.client_name} • ${selected.product_name} (${formatCurrencyBrl(selected.amount_cents)})`
            : undefined
        }
      >
        <form onSubmit={submitDecision} className="space-y-4">
          {decisionMode === 'approve' ? (
            <div className="rounded-xl border border-[#C5E4D3] bg-[#F4FBF7] p-3 text-xs leading-relaxed text-[#17553B]">
              Ao confirmar, a assinatura/acesso vinculado será revogado imediatamente e a
              cliente receberá a confirmação no portal.
            </div>
          ) : (
            <div className="rounded-xl border border-[#F2CAD0] bg-[#FDF0F2] p-3 text-xs leading-relaxed text-[#942435]">
              <ShieldAlert className="mb-1 inline h-4 w-4" /> Informe claramente o motivo da recusa
              para que a cliente visualize em seu perfil.
            </div>
          )}

          <Textarea
            label={
              decisionMode === 'approve'
                ? 'Observação para a cliente (opcional)'
                : 'Motivo da recusa (visível para a cliente)'
            }
            rows={3}
            placeholder={
              decisionMode === 'approve'
                ? 'Ex.: Reembolso aprovado e processado via Pix/Mercado Pago.'
                : 'Ex.: Solicitação não elegível conforme critérios descritos nos Termos.'
            }
            value={adminNotes}
            onChange={(e) => setAdminNotes(e.target.value)}
            required={decisionMode === 'reject'}
          />

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setSelected(null);
                setDecisionMode(null);
              }}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              variant={decisionMode === 'approve' ? 'primary' : 'danger'}
              loading={submitting}
            >
              {decisionMode === 'approve' ? 'Confirmar Reembolso' : 'Confirmar Recusa'}
            </Button>
          </div>
        </form>
      </BottomSheet>
    </div>
  );
}
