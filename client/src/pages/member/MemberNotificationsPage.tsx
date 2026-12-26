import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, Check, CheckCheck } from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageSkeleton } from '../../components/ui/PageSkeleton';
import { LoadMoreFooter, useVisiblePagination } from '../../components/ui/LoadMoreFooter';
import { apiFetch, ApiError, formatDateTimeSp } from '../../lib/api';
import { usePageLoading, usePageState } from '../../lib/pageCache';
import { useToast } from '../../context/ToastContext';

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  link_url: string | null;
  read_at: string | null;
  created_at: string;
}

export function MemberNotificationsPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const [items, setItems] = usePageState<NotificationItem[]>('member/notifications', 'items', []);
  const [loading, setLoading] = usePageLoading('member/notifications');
  const [markingAll, setMarkingAll] = useState(false);
  const notifsPage = useVisiblePagination(items);

  async function load() {
    try {
      const res = await apiFetch<{ notifications: NotificationItem[] }>('/api/member/notifications');
      setItems(res.notifications);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function markAllRead() {
    setMarkingAll(true);
    try {
      await apiFetch('/api/member/notifications/read-all', { method: 'POST' });
      setItems((prev) => prev.map((n) => ({ ...n, read_at: n.read_at || new Date().toISOString() })));
      showToast('Todas as notificações marcadas como lidas.', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao marcar como lidas.', 'error');
    } finally {
      setMarkingAll(false);
    }
  }

  async function markOneRead(id: string) {
    try {
      await apiFetch(`/api/member/notifications/${id}/read`, { method: 'POST' });
      setItems((prev) =>
        prev.map((n) => (n.id === id ? { ...n, read_at: new Date().toISOString() } : n)),
      );
    } catch {
      // ignore silently
    }
  }

  async function openNotification(item: NotificationItem) {
    if (!item.read_at) {
      await markOneRead(item.id);
    }
    navigate(item.link_url || '/app');
  }

  if (loading) {
    return <PageSkeleton variant="list" />;
  }

  return (
    <div className="space-y-4 animate-fade-slide">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-semibold text-[#3E0049]">Notificações</h1>
        {items.some((n) => !n.read_at) && (
          <Button size="sm" variant="secondary" loading={markingAll} onClick={markAllRead}>
            <CheckCheck className="h-4 w-4" />
            Marcar todas como lidas
          </Button>
        )}
      </div>

      {items.length === 0 ? (
        <EmptyState
          icon={<Bell className="h-6 w-6" />}
          title="Tudo em dia"
          description="Você receberá avisos aqui sempre que houver novos conteúdos, confirmações ou mentorias agendadas."
        />
      ) : (
        <div className="space-y-2.5">
          {notifsPage.visibleItems.map((n) => (
            <Card
              key={n.id}
              padding="sm"
              className={`cursor-pointer transition hover:border-[#3E0049] ${
                n.read_at ? 'bg-white' : 'border-[#E3D0E8] bg-[#FAF6FB]'
              }`}
              onClick={() => void openNotification(n)}
            >
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-semibold text-[#1F1722]">{n.title}</p>
                {!n.read_at && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void markOneRead(n.id);
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#DFD2E3] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#3E0049] hover:bg-[#F4ECF6]"
                  >
                    <Check className="h-3 w-3" />
                    Marcar lida
                  </button>
                )}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[#564D58]">{n.body}</p>
              <p className="mt-2 text-[11px] text-[#746978]">
                {formatDateTimeSp(n.created_at).full}
              </p>
            </Card>
          ))}
          <LoadMoreFooter
            visibleCount={notifsPage.visibleCount}
            totalCount={notifsPage.totalCount}
            onShowMore={notifsPage.showMore}
            onShowAll={notifsPage.showAll}
            itemLabel="notificações"
          />
        </div>
      )}
    </div>
  );
}
