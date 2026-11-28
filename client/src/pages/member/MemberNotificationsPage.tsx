import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck } from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { apiFetch, formatDateTimeSp } from '../../lib/api';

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
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);

  async function load() {
    const res = await apiFetch<{ notifications: NotificationItem[] }>('/api/member/notifications');
    setItems(res.notifications);
    setLoading(false);
  }

  useEffect(() => {
    void load();
  }, []);

  async function markAllRead() {
    await apiFetch('/api/member/notifications/read-all', { method: 'POST' });
    await load();
  }

  async function openNotification(item: NotificationItem) {
    if (!item.read_at) {
      await apiFetch(`/api/member/notifications/${item.id}/read`, { method: 'POST' });
    }
    navigate(item.link_url || '/app');
  }

  if (loading) {
    return <div className="h-44 animate-pulse rounded-2xl bg-white border border-[#E8E1D9]" />;
  }

  return (
    <div className="space-y-4 animate-fade-slide">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-semibold text-[#3E0049]">Notificações</h1>
        {items.some((n) => !n.read_at) && (
          <Button size="sm" variant="secondary" onClick={markAllRead}>
            <CheckCheck className="h-4 w-4" />
            Marcar lidas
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
          {items.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => void openNotification(n)}
              className="w-full text-left"
            >
              <Card
                padding="sm"
                className={`transition hover:border-[#3E0049] ${
                  n.read_at ? 'bg-white' : 'border-[#E3D0E8] bg-[#FAF6FB]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-semibold text-[#1F1722]">{n.title}</p>
                  {!n.read_at && (
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#C98C0E]" />
                  )}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[#564D58]">{n.body}</p>
                <p className="mt-2 text-[11px] text-[#746978]">
                  {formatDateTimeSp(n.created_at).full}
                </p>
              </Card>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
