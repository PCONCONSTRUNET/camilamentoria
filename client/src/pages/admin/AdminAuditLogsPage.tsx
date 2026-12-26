import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronRight,
  Download,
  FileText,
  Globe,
  Search,
  ShieldCheck,
  User,
} from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { BottomSheet } from '../../components/ui/BottomSheet';
import { PageSkeleton } from '../../components/ui/PageSkeleton';
import { LoadMoreFooter, useVisiblePagination } from '../../components/ui/LoadMoreFooter';
import {
  downloadAuditReportPdf,
  downloadSingleAuditProofPdf,
  type AuditLogRecord,
} from '../../lib/auditPdfGenerator';
import {
  apiFetch,
  formatActorRolePtBr,
  formatAuditActionPtBr,
  formatDateTimeSp,
} from '../../lib/api';
import { useLiveRefresh } from '../../lib/liveRefresh';
import { usePageLoading, usePageState } from '../../lib/pageCache';
import { useToast } from '../../context/ToastContext';

export function AdminAuditLogsPage() {
  const { showToast } = useToast();
  const [logs, setLogs] = usePageState<AuditLogRecord[]>('admin/audit', 'logs', []);
  const [loading, setLoading] = usePageLoading('admin/audit');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<AuditLogRecord | null>(null);
  const [generatingPdf, setGeneratingPdf] = useState(false);

  useLiveRefresh(() =>
    apiFetch<{ logs: AuditLogRecord[] }>('/api/admin/audit-logs?limit=200').then((res) =>
      setLogs(res.logs),
    ),
  );

  useEffect(() => {
    setLoading(true);
    apiFetch<{ logs: AuditLogRecord[] }>('/api/admin/audit-logs?limit=200')
      .then((res) => setLogs(res.logs))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (l) =>
        l.summary.toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q) ||
        formatAuditActionPtBr(l.action).toLowerCase().includes(q) ||
        (l.actor_name ?? '').toLowerCase().includes(q) ||
        (l.actor_email ?? '').toLowerCase().includes(q) ||
        (l.ip_address ?? '').toLowerCase().includes(q) ||
        l.id.toLowerCase().includes(q),
    );
  }, [logs, search]);

  const logsPage = useVisiblePagination(filteredLogs, search);

  async function handleExportSinglePdf(entry: AuditLogRecord) {
    setGeneratingPdf(true);
    try {
      await downloadSingleAuditProofPdf(entry);
      showToast('Certidão PDF de auditoria gerada com sucesso!', 'success');
    } catch {
      showToast('Erro ao gerar comprovante PDF de auditoria.', 'error');
    } finally {
      setGeneratingPdf(false);
    }
  }

  async function handleExportFullReport() {
    if (filteredLogs.length === 0) {
      showToast('Nenhum registro para exportar.', 'info');
      return;
    }
    setGeneratingPdf(true);
    try {
      await downloadAuditReportPdf(filteredLogs);
      showToast('Relatório PDF completo exportado!', 'success');
    } catch {
      showToast('Erro ao exportar relatório PDF.', 'error');
    } finally {
      setGeneratingPdf(false);
    }
  }

  let parsedMeta: Record<string, unknown> = {};
  if (selected?.metadata_json) {
    try {
      parsedMeta = JSON.parse(selected.metadata_json) as Record<string, unknown>;
    } catch {
      parsedMeta = {};
    }
  }

  return (
    <div className="space-y-4 animate-fade-slide">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#3E0049]">
            Registro de Auditoria
          </h1>
          <p className="text-sm text-[#665B69]">
            Histórico de segurança, rastreabilidade de IP e emissão de certidão PDF para fins
            jurídicos / LGPD. Toque em qualquer registro para ver detalhes.
          </p>
        </div>

        <Button
          variant="secondary"
          size="sm"
          disabled={filteredLogs.length === 0}
          onClick={handleExportFullReport}
        >
          <Download className="h-4 w-4" />
          Exportar Relatório PDF ({filteredLogs.length})
        </Button>
      </div>

      {/* Search Bar */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#665B69]" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por ação, nome, e-mail, IP ou ID..."
          className="h-11 w-full rounded-xl border border-[#DDD3C8] bg-white pl-10 pr-4 text-sm text-[#1F1722] outline-none transition focus:border-[#3E0049]"
        />
      </div>

      {loading ? (
        <PageSkeleton variant="list" />
      ) : filteredLogs.length === 0 ? (
        <Card className="py-10 text-center text-sm text-[#594E5C]">
          Nenhum registro encontrado neste filtro.
        </Card>
      ) : (
        <div className="space-y-2">
          {logsPage.visibleItems.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => setSelected(l)}
              className="w-full text-left"
            >
              <Card
                padding="sm"
                className="space-y-1.5 transition hover:border-[#3E0049] hover:shadow-[0_6px_18px_rgba(41,0,49,0.08)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="plum">{formatAuditActionPtBr(l.action)}</Badge>
                    {l.ip_address && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#FAF8F5] px-2 py-0.5 font-mono text-[10px] text-[#594E5C]">
                        <Globe className="h-3 w-3 text-[#C98C0E]" />
                        {l.ip_address}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] font-medium text-[#746978]">
                    {formatDateTimeSp(l.created_at).full}
                  </span>
                </div>
                <p className="text-sm font-medium text-[#1F1722]">{l.summary}</p>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px] text-[#665B69]">
                  <span>
                    Responsável: <strong>{l.actor_name || formatActorRolePtBr(l.actor_role)}</strong>
                    {l.actor_email ? ` (${l.actor_email})` : ''}
                  </span>
                  <span className="inline-flex items-center gap-1 font-semibold text-[#3E0049]">
                    Ver detalhes / Gerar PDF
                    <ChevronRight className="h-3.5 w-3.5" />
                  </span>
                </div>
              </Card>
            </button>
          ))}
          <LoadMoreFooter
            visibleCount={logsPage.visibleCount}
            totalCount={logsPage.totalCount}
            onShowMore={logsPage.showMore}
            onShowAll={logsPage.showAll}
            itemLabel="registros"
          />
        </div>
      )}

      {/* Forensic Detail & Legal PDF Proof Modal */}
      <BottomSheet
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title="Comprovante de Auditoria"
        subtitle={selected ? `Registro #${selected.id.slice(0, 12)}` : undefined}
        maxWidthClass="md:max-w-xl"
      >
        {selected && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-[#DFD2E3] bg-[#FAF6FB] p-4">
              <div className="flex items-center justify-between gap-2">
                <Badge tone="plum">{formatAuditActionPtBr(selected.action)}</Badge>
                <span className="font-mono text-[11px] text-[#594E5C]">{selected.action}</span>
              </div>
              <p className="mt-2 text-sm font-semibold text-[#1F1722]">{selected.summary}</p>
            </div>

            <Button
              fullWidth
              variant="primary"
              loading={generatingPdf}
              onClick={() => void handleExportSinglePdf(selected)}
            >
              <FileText className="h-4 w-4" />
              Gerar Certidão PDF para Auditoria / Caso Judicial
            </Button>

            <div className="space-y-2 rounded-2xl border border-[#EFEAE4] bg-[#FAF8F5] p-3.5 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-[#665B69]">UUID do Registro:</span>
                <span className="select-all font-mono font-semibold text-[#1F1722]">{selected.id}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#665B69]">Data/Hora (Brasília):</span>
                <span className="font-semibold text-[#1F1722]">
                  {formatDateTimeSp(selected.created_at).full}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#665B69]">Timestamp UTC (ISO):</span>
                <span className="select-all font-mono text-[#433946]">{selected.created_at}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="flex items-center gap-1 text-[#665B69]">
                  <User className="h-3.5 w-3.5" />
                  Responsável:
                </span>
                <span className="font-semibold text-[#1F1722]">
                  {selected.actor_name || formatActorRolePtBr(selected.actor_role)}
                  {selected.actor_email ? ` • ${selected.actor_email}` : ''}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="flex items-center gap-1 text-[#665B69]">
                  <Globe className="h-3.5 w-3.5" />
                  Endereço IP de Origem:
                </span>
                <span className="select-all font-mono font-semibold text-[#3E0049]">
                  {selected.ip_address || 'Não informado'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#665B69]">Entidade / ID:</span>
                <span className="font-mono text-[#1F1722]">
                  {selected.entity_type} {selected.entity_id ? `• ${selected.entity_id}` : ''}
                </span>
              </div>
            </div>

            {Object.keys(parsedMeta).length > 0 && (
              <div className="rounded-2xl border border-[#EFEAE4] bg-white p-3.5">
                <p className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-[#3E0049]">
                  <ShieldCheck className="h-4 w-4 text-[#C98C0E]" />
                  Metadados Técnicos Registrados
                </p>
                <pre className="max-h-48 overflow-auto rounded-xl bg-[#FAF8F5] p-3 font-mono text-[11px] text-[#3B323E]">
                  {JSON.stringify(parsedMeta, null, 2)}
                </pre>
              </div>
            )}
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
