import React, { useEffect, useState } from 'react';
import { Megaphone, Trash2 } from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input, Textarea } from '../../components/ui/Input';
import { LoadMoreFooter, useVisiblePagination } from '../../components/ui/LoadMoreFooter';
import { apiFetch, formatDateTimeSp } from '../../lib/api';
import { useToast } from '../../context/ToastContext';

interface AnnouncementRow {
  id: string;
  title: string;
  body: string;
  status: string;
  created_at: string;
}

export function AdminAnnouncementsPage() {
  const { showToast } = useToast();
  const [list, setList] = useState<AnnouncementRow[]>([]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);
  const announcementsPage = useVisiblePagination(list);

  async function load() {
    const res = await apiFetch<{ announcements: AnnouncementRow[] }>('/api/admin/announcements');
    setList(res.announcements);
  }

  useEffect(() => {
    void load();
  }, []);

  async function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/admin/announcements', {
        method: 'POST',
        body: JSON.stringify({ title, body, status: 'published' }),
      });
      setTitle('');
      setBody('');
      showToast('Aviso publicado e notificado aos membros.', 'success');
      await load();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5 animate-fade-slide">
      <h1 className="font-display text-3xl font-semibold text-[#3E0049]">Avisos & Comunicados</h1>

      <Card>
        <form onSubmit={handlePublish} className="space-y-3.5">
          <Input label="Título do aviso" value={title} onChange={(e) => setTitle(e.target.value)} required />
          <Textarea label="Mensagem" rows={3} value={body} onChange={(e) => setBody(e.target.value)} required />
          <Button type="submit" loading={saving}>
            <Megaphone className="h-4 w-4" />
            Publicar para membros ativos
          </Button>
        </form>
      </Card>

      <div className="space-y-2.5">
        {announcementsPage.visibleItems.map((item) => (
          <Card key={item.id} padding="sm" className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold">{item.title}</p>
              <p className="mt-1 text-xs text-[#564D58]">{item.body}</p>
              <p className="mt-1.5 text-[11px] text-[#746978]">{formatDateTimeSp(item.created_at).full}</p>
            </div>
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                await apiFetch(`/api/admin/announcements/${item.id}`, { method: 'DELETE' });
                await load();
              }}
            >
              <Trash2 className="h-4 w-4 text-[#9E2A3B]" />
            </Button>
          </Card>
        ))}
        <LoadMoreFooter
          visibleCount={announcementsPage.visibleCount}
          totalCount={announcementsPage.totalCount}
          onShowMore={announcementsPage.showMore}
          onShowAll={announcementsPage.showAll}
          itemLabel="avisos"
        />
      </div>
    </div>
  );
}
