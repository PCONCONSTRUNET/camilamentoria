import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  Check,
  CheckCheck,
  CheckCircle2,
  Clock,
  ExternalLink,
  Info,
  Sparkles,
  X,
  XCircle,
  Trash2,
} from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { BottomSheet } from '../../components/ui/BottomSheet';
import { Button } from '../../components/ui/Button';
import { TEST_SALE_EVENT } from '../../components/admin/SaleAlerts';
import { isSaleSoundMuted, setSaleSoundMuted } from '../../lib/saleSound';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { PageSkeleton } from '../../components/ui/PageSkeleton';
import { LoadMoreFooter, useVisiblePagination } from '../../components/ui/LoadMoreFooter';
import {
  apiFetch,
  ApiError,
  formatActorRolePtBr,
  formatAuditActionPtBr,
  formatDateTimeSp,
} from '../../lib/api';
import { useLiveRefresh } from '../../lib/liveRefresh';
import { usePageLoading, usePageState } from '../../lib/pageCache';
import { useBodyScrollLock } from '../../lib/scrollLock';
import { useToast } from '../../context/ToastContext';

interface AdminNotificationRow {
  id: string;
  actor_id: string | null;
  actor_role: string | null;
  actor_name: string | null;
  actor_email: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  summary: string;
  metadata_json: string;
  created_at: string;
  tone: 'success' | 'warning' | 'danger' | 'plum';
  read: boolean;
}

const TONE_STYLES: Record<
  AdminNotificationRow['tone'],
  {
    borderLeft: string;
    bgTint: string;
    badgeTone: 'success' | 'warning' | 'danger' | 'plum';
    badgeLabel: string;
    accentHex: string;
    Icon: typeof CheckCircle2;
  }
> = {
  success: {
    borderLeft: 'border-l-[5px] border-l-[#1C6445]',
    bgTint: 'bg-[#F7FCF9]',
    badgeTone: 'success',
    badgeLabel: 'Concluído / Aprovado',
    accentHex: '#1C6445',
    Icon: CheckCircle2,
  },
  warning: {
    borderLeft: 'border-l-[5px] border-l-[#C98C0E]',
    bgTint: 'bg-[#FFFDF6]',
    badgeTone: 'warning',
    badgeLabel: 'Aviso / Pendente',
    accentHex: '#C98C0E',
    Icon: Clock,
  },
  danger: {
    borderLeft: 'border-l-[5px] border-l-[#9E2A3B]',
    bgTint: 'bg-[#FFF9FA]',
    badgeTone: 'danger',
    badgeLabel: 'Alerta / Cancelamento',
    accentHex: '#9E2A3B',
    Icon: XCircle,
  },
  plum: {
    borderLeft: 'border-l-[5px] border-l-[#3E0049]',
    bgTint: 'bg-[#FAF6FB]',
    badgeTone: 'plum',
    badgeLabel: 'Atualização do Sistema',
    accentHex: '#3E0049',
    Icon: Info,
  },
};

function getEntityDestination(item: AdminNotificationRow): { label: string; to: string } | null {
  switch (item.entity_type) {
    case 'payment':
      return { label: 'Abrir Financeiro', to: '/studio-elo-7k9m/financeiro' };
    case 'refund_request':
      return { label: 'Abrir Central de Reembolsos', to: '/studio-elo-7k9m/reembolsos' };
    case 'enrollment':
      return { label: 'Abrir Assinaturas', to: '/studio-elo-7k9m/assinaturas' };
    case 'mentorship':
      return { label: 'Abrir Agenda 1:1', to: '/studio-elo-7k9m/mentorias' };
    case 'certificate':
      return { label: 'Abrir Certificados', to: '/studio-elo-7k9m/certificados' };
    case 'product':
      return { label: 'Abrir Pacotes & Cursos', to: '/studio-elo-7k9m/produtos' };
    case 'gateway':
    case 'platform_settings':
      return { label: 'Abrir Gateways', to: '/studio-elo-7k9m/gateways' };
    case 'coupon':
      return { label: 'Abrir Cupons & Pacotes', to: '/studio-elo-7k9m/produtos?aba=cupons' };
    case 'testimonial':
      return {
        label: 'Aprovar Depoimento',
        to: '/studio-elo-7k9m/configuracoes?secao=depoimentos',
      };
    case 'user':
    case 'client':
      return item.entity_id
        ? { label: 'Ver Perfil do Cliente', to: `/studio-elo-7k9m/clientes/${item.entity_id}` }
        : { label: 'Abrir Clientes', to: '/studio-elo-7k9m/clientes' };
    default:
      return null;
  }
}

function broadcastUnreadCount(unreadCount: number) {
  window.dispatchEvent(
    new CustomEvent('cim:admin-notifications-updated', { detail: { unreadCount } }),
  );
}

export function AdminNotificationsPage() {
  const { showToast } = useToast();
  const [notifications, setNotifications] = usePageState<AdminNotificationRow[]>('admin/notifications', 'notifications', []);
  const [unreadCount, setUnreadCount] = usePageState('admin/notifications', 'unreadCount', 0);
  const [loading, setLoading] = usePageLoading('admin/notifications');
  const [soundOn, setSoundOn] = useState(() => !isSaleSoundMuted());
  const [markingAll, setMarkingAll] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [filterTone, setFilterTone] = useState<'all' | 'unread' | AdminNotificationRow['tone']>('all');
  const [selected, setSelected] = useState<AdminNotificationRow | null>(null);
  useBodyScrollLock(Boolean(selected));

  async function loadAll() {
    if (notifications.length === 0) setLoading(true);
    try {
      const res = await apiFetch<{
        notifications: AdminNotificationRow[];
        unreadCount: number;
      }>('/api/admin/notifications?limit=300');
      setNotifications(res.notifications);
      setUnreadCount(res.unreadCount);
      broadcastUnreadCount(res.unreadCount);
    } finally {
      setLoading(false);
    }
  }

  useLiveRefresh(() => loadAll());

  useEffect(() => {
    void loadAll();
  }, []);

  async function markAsRead(ids: string[], notifyToast = false) {
    if (ids.length === 0) return;
    if (ids.length === 1) setMarkingId(ids[0]);
    try {
      const res = await apiFetch<{ ok: boolean; unreadCount?: number }>(
        '/api/admin/notifications/read',
        {
          method: 'POST',
          body: JSON.stringify({ ids }),
        },
      );
      setNotifications((prev) => {
        const next = prev.map((n) => (ids.includes(n.id) ? { ...n, read: true } : n));
        const nextUnread =
          typeof res.unreadCount === 'number'
            ? res.unreadCount
            : next.filter((n) => !n.read).length;
        setUnreadCount(nextUnread);
        broadcastUnreadCount(nextUnread);
        return next;
      });
      setSelected((prev) => (prev && ids.includes(prev.id) ? { ...prev, read: true } : prev));
      if (notifyToast) {
        showToast('Notificação marcada como lida.', 'success');
      }
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : 'Erro ao marcar notificação como lida.',
        'error',
      );
    } finally {
      setMarkingId(null);
    }
  }

  async function clearAll() {
    setClearing(true);
    try {
      await apiFetch('/api/admin/notifications/clear', { method: 'POST', body: '{}' });
      setNotifications([]);
      setUnreadCount(0);
      broadcastUnreadCount(0);
      setClearOpen(false);
      showToast('Notificações limpas.', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao limpar notificações.', 'error');
    } finally {
      setClearing(false);
    }
  }

  async function markAllRead() {
    setMarkingAll(true);
    try {
      const res = await apiFetch<{ ok: boolean; unreadCount?: number }>(
        '/api/admin/notifications/read',
        {
          method: 'POST',
          body: JSON.stringify({ all: true }),
        },
      );
      const nextUnread = typeof res.unreadCount === 'number' ? res.unreadCount : 0;
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
      setUnreadCount(nextUnread);
      broadcastUnreadCount(nextUnread);
      showToast('Todas as notificações marcadas como lidas.', 'success');
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : 'Erro ao marcar todas como lidas.',
        'error',
      );
    } finally {
      setMarkingAll(false);
    }
  }

  function handleOpenModal(item: AdminNotificationRow) {
    setSelected(item);
    if (!item.read) {
      void markAsRead([item.id]);
    }
  }

  const filtered = useMemo(() => {
    if (filterTone === 'all') return notifications;
    if (filterTone === 'unread') return notifications.filter((n) => !n.read);
    return notifications.filter((n) => n.tone === filterTone);
  }, [notifications, filterTone]);

  const notifsPage = useVisiblePagination(filtered, filterTone);

  let parsedMeta: Record<string, unknown> = {};
  if (selected?.metadata_json) {
    try {
      parsedMeta = JSON.parse(selected.metadata_json) as Record<string, unknown>;
    } catch {
      parsedMeta = {};
    }
  }

  return (
    <div className="space-y-5 animate-fade-slide">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-display text-3xl font-semibold text-[#3E0049]">
              Notificações do Sistema
            </h1>
            {unreadCount > 0 && <Badge tone="gold">{unreadCount} nova(s)</Badge>}
          </div>
          <p className="text-sm text-[#433946]">
            Acompanhe em tempo real todos os pedidos, pagamentos, sessões, certificados e cadastros da
            plataforma.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
        {unreadCount > 0 && (
          <Button
            variant="secondary"
            size="sm"
            loading={markingAll}
            onClick={() => void markAllRead()}
          >
            <CheckCheck className="h-4 w-4" />
            Marcar todas como lidas
          </Button>
        )}
        {notifications.length > 0 && (
          <Button variant="outline" size="sm" onClick={() => setClearOpen(true)}>
            <Trash2 className="h-4 w-4 text-[#9E2A3B]" />
            Limpar todas
          </Button>
        )}
        </div>
      </div>

      <ConfirmDialog
        open={clearOpen}
        onClose={() => setClearOpen(false)}
        onConfirm={clearAll}
        loading={clearing}
        title="Limpar notificações?"
        message="Todas as notificações do sistema saem desta lista. O histórico continua guardado na aba Auditoria."
        confirmLabel="Limpar todas"
      />

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#BFE3D0] bg-[#F4FBF7] px-4 py-3">
        <div>
          <p className="text-sm font-semibold text-[#1C6445]">Alerta de venda com som</p>
          <p className="text-xs text-[#3B5A4A]">
            Com o painel aberto, cada pagamento aprovado aparece na tela e toca um som.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#1C6445]">
            <input
              type="checkbox"
              checked={soundOn}
              onChange={(e) => {
                setSoundOn(e.target.checked);
                setSaleSoundMuted(!e.target.checked);
              }}
              className="h-4 w-4 accent-[#1C6445]"
            />
            Som ligado
          </label>
          <Button
            size="sm"
            variant="outline"
            onClick={() => window.dispatchEvent(new Event(TEST_SALE_EVENT))}
          >
            Testar alerta
          </Button>
        </div>
      </div>

      {/* Category Filter Strip */}
      <div className="flex flex-wrap gap-2">
        {[
          { key: 'all', label: `Todas (${notifications.length})` },
          { key: 'unread', label: `Não lidas (${unreadCount})` },
          { key: 'success', label: 'Aprovações / Concluídas' },
          { key: 'warning', label: 'Pendências / Agendamentos' },
          { key: 'plum', label: 'Cadastros / Sistema' },
          { key: 'danger', label: 'Alertas / Cancelamentos' },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setFilterTone(tab.key as typeof filterTone)}
            className={`min-h-[38px] rounded-xl border px-3 text-xs font-semibold transition ${
              filterTone === tab.key
                ? 'border-[#3E0049] bg-[#3E0049] text-white'
                : 'border-[#DDD3C8] bg-white text-[#564D58] hover:bg-[#FAF6F1]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <PageSkeleton variant="list" />
      ) : filtered.length === 0 ? (
        <Card className="py-10 text-center">
          <Bell className="mx-auto h-7 w-7 text-[#C98C0E]" />
          <p className="mt-2 text-sm text-[#594E5C]">Nenhuma notificação neste filtro.</p>
        </Card>
      ) : (
        <div className="space-y-2.5">
          {notifsPage.visibleItems.map((item) => {
            const meta = TONE_STYLES[item.tone];
            const Icon = meta.Icon;
            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={() => handleOpenModal(item)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleOpenModal(item);
                  }
                }}
                className={`block w-full cursor-pointer rounded-2xl border border-[#DFD4CA] ${meta.borderLeft} ${
                  item.read ? 'bg-white opacity-90' : meta.bgTint
                } p-4 text-left shadow-xs transition hover:border-[#3E0049] hover:shadow-[0_6px_20px_rgba(41,0,49,0.08)]`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-3">
                    <span
                      className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white shadow-xs"
                      style={{ color: meta.accentHex }}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone={meta.badgeTone}>{meta.badgeLabel}</Badge>
                        {!item.read ? (
                          <Badge tone="gold">Nova</Badge>
                        ) : (
                          <span className="text-[11px] font-medium text-[#7B7080]">Lida</span>
                        )}
                        <span className="text-[11px] font-medium text-[#665B69]">
                          {formatAuditActionPtBr(item.action)}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-[#1F1722]">{item.summary}</p>
                      <p className="text-xs text-[#665B69]">
                        {item.actor_name ? `${item.actor_name} • ` : ''}
                        {formatDateTimeSp(item.created_at).full}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {!item.read && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        loading={markingId === item.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          void markAsRead([item.id], true);
                        }}
                      >
                        <Check className="h-3.5 w-3.5" />
                        Marcar como lida
                      </Button>
                    )}
                    <span className="text-xs font-semibold text-[#3E0049]">Ver detalhes →</span>
                  </div>
                </div>
              </div>
            );
          })}
          <LoadMoreFooter
            visibleCount={notifsPage.visibleCount}
            totalCount={notifsPage.totalCount}
            onShowMore={notifsPage.showMore}
            onShowAll={notifsPage.showAll}
            itemLabel="notificações"
          />
        </div>
      )}

      {/* Notification Detail Modal (BottomSheet portal prevents iOS fixed-positioning/navbar overlap) */}
      <BottomSheet
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title="Detalhes da Notificação"
        subtitle={selected ? TONE_STYLES[selected.tone].badgeLabel : undefined}
      >
        {selected && (() => {
          const meta = TONE_STYLES[selected.tone];
          const Icon = meta.Icon;
          const dest = getEntityDestination(selected);
          return (
            <div className="space-y-4">
              <div className={`rounded-2xl border border-[#EFEAE4] ${meta.borderLeft} ${meta.bgTint} p-4`}>
                <div className="mb-2 flex items-center gap-2">
                  <span
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/90 shadow-2xs"
                    style={{ color: meta.accentHex }}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <Badge tone={meta.badgeTone}>{meta.badgeLabel}</Badge>
                </div>
                <p className="text-base font-semibold leading-snug text-[#1F1722]">
                  {selected.summary}
                </p>
                <p className="mt-1.5 text-xs text-[#594E5C]">
                  Ocorrido em <strong>{formatDateTimeSp(selected.created_at).full}</strong>
                </p>
              </div>

              <div className="space-y-2 rounded-2xl border border-[#EFEAE4] bg-[#FAF8F5] p-3.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[#665B69]">Evento / Ação:</span>
                  <span className="text-right font-semibold text-[#3E0049]">
                    {formatAuditActionPtBr(selected.action)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[#665B69]">Origem:</span>
                  <span className="text-right font-semibold text-[#1F1722]">
                    {selected.actor_name || formatActorRolePtBr(selected.actor_role)}
                  </span>
                </div>
                {selected.actor_email && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[#665B69]">E-mail:</span>
                    <span className="break-all text-right text-[#1F1722]">{selected.actor_email}</span>
                  </div>
                )}
                {Object.keys(parsedMeta).length > 0 && (
                  <div className="border-t border-[#E8E1D9] pt-2">
                    <p className="mb-1 flex items-center gap-1 font-semibold text-[#594E5C]">
                      <Sparkles className="h-3.5 w-3.5 text-[#C98C0E]" />
                      Metadados registrados:
                    </p>
                    <pre className="overflow-x-auto whitespace-pre-wrap rounded-xl bg-white p-2 font-mono text-[11px] text-[#433946]">
                      {JSON.stringify(parsedMeta, null, 2)}
                    </pre>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                {dest && (
                  <Link to={dest.to} className="min-w-[160px] flex-1" onClick={() => setSelected(null)}>
                    <Button fullWidth variant="primary">
                      <ExternalLink className="h-4 w-4" />
                      {dest.label}
                    </Button>
                  </Link>
                )}
                <Button variant="outline" onClick={() => setSelected(null)}>
                  Fechar
                </Button>
              </div>
            </div>
          );
        })()}
      </BottomSheet>
    </div>
  );
}
