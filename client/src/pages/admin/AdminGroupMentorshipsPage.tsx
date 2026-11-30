import React, { useEffect, useState } from 'react';
import { Calendar, Edit2, Plus, Users, Video } from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { BottomSheet } from '../../components/ui/BottomSheet';
import { apiFetch, ApiError, formatDateTimeSp, toSpInputDateAndTime } from '../../lib/api';
import { uploadFileSmart } from '../../lib/r2Upload';
import { useToast } from '../../context/ToastContext';

interface GroupRow {
  id: string;
  title: string;
  description: string;
  cover_image_url: string | null;
  starts_at: string;
  duration_minutes: number;
  status: 'draft' | 'published' | 'completed' | 'canceled';
  conference_status: string;
  meet_url: string | null;
  manual_meet_url: string | null;
  productIds: string[];
  memberIds: string[];
}

export function AdminGroupMentorshipsPage() {
  const { showToast } = useToast();
  const [list, setList] = useState<GroupRow[]>([]);
  const [products, setProducts] = useState<Array<{ id: string; name: string }>>([]);
  const [clients, setClients] = useState<Array<{ id: string; full_name: string }>>([]);

  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [coverImageUrl, setCoverImageUrl] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('19:00');
  const [durationMinutes, setDurationMinutes] = useState(120);
  const [status, setStatus] = useState<'draft' | 'published' | 'completed' | 'canceled'>('published');
  const [productIds, setProductIds] = useState<string[]>([]);
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [manualMeetUrl, setManualMeetUrl] = useState('');
  const [useGoogleMeet, setUseGoogleMeet] = useState(true);
  const [saving, setSaving] = useState(false);

  async function loadAll() {
    const [gRes, pRes, cRes] = await Promise.all([
      apiFetch<{ groupMentorships: GroupRow[] }>('/api/admin/group-mentorships'),
      apiFetch<{ products: Array<{ id: string; name: string }> }>('/api/admin/products'),
      apiFetch<{ clients: Array<{ id: string; full_name: string }> }>('/api/admin/clients'),
    ]);
    setList(gRes.groupMentorships);
    setProducts(pRes.products);
    setClients(cRes.clients);
  }

  useEffect(() => {
    void loadAll();
  }, []);

  function openNew() {
    setEditingId(null);
    setTitle('');
    setDescription('');
    setCoverImageUrl('');
    setDate('');
    setTime('19:00');
    setDurationMinutes(120);
    setStatus('published');
    setProductIds([]);
    setMemberIds([]);
    setManualMeetUrl('');
    setUseGoogleMeet(true);
    setOpen(true);
  }

  function openEdit(g: GroupRow) {
    const sp = toSpInputDateAndTime(g.starts_at);
    setEditingId(g.id);
    setTitle(g.title);
    setDescription(g.description);
    setCoverImageUrl(g.cover_image_url ?? '');
    setDate(sp.date);
    setTime(sp.time);
    setDurationMinutes(g.duration_minutes);
    setStatus(g.status);
    setProductIds(g.productIds);
    setMemberIds(g.memberIds);
    setManualMeetUrl(g.manual_meet_url ?? '');
    setOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const body = {
        title,
        description,
        coverImageUrl: coverImageUrl || null,
        date,
        time,
        durationMinutes: Number(durationMinutes),
        status,
        productIds,
        memberIds,
        manualMeetUrl: manualMeetUrl || null,
        useGoogleMeet,
      };
      if (editingId) {
        await apiFetch(`/api/admin/group-mentorships/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(body),
        });
      } else {
        await apiFetch('/api/admin/group-mentorships', {
          method: 'POST',
          body: JSON.stringify(body),
        });
      }
      setOpen(false);
      showToast('Mentoria em grupo salva.', 'success');
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao salvar.', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5 animate-fade-slide">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#3E0049]">
            Mentorias em Grupo
          </h1>
          <p className="text-sm text-[#665B69]">
            Encontros coletivos exclusivos para produtos ou membros selecionados.
          </p>
        </div>
        <Button onClick={openNew}>
          <Plus className="h-4 w-4" />
          Nova mentoria coletiva
        </Button>
      </div>

      {list.length === 0 ? (
        <Card>Nenhuma mentoria coletiva cadastrada.</Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {list.map((gm) => {
            const fmt = formatDateTimeSp(gm.starts_at);
            const link = gm.manual_meet_url || gm.meet_url;
            return (
              <Card key={gm.id} className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <Badge tone={gm.status === 'published' ? 'success' : gm.status === 'canceled' ? 'danger' : 'warning'}>
                      {gm.status}
                    </Badge>
                    <h2 className="mt-2 font-display text-2xl font-semibold text-[#3E0049]">{gm.title}</h2>
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => openEdit(gm)}>
                    <Edit2 className="h-3.5 w-3.5" />
                    Editar
                  </Button>
                </div>
                <p className="text-xs leading-relaxed text-[#564D58]">{gm.description}</p>
                <div className="flex flex-wrap gap-3 text-xs text-[#665B69]">
                  <span className="flex items-center gap-1">
                    <Calendar className="h-3.5 w-3.5 text-[#C98C0E]" />
                    {fmt.full} ({gm.duration_minutes}m)
                  </span>
                  <span className="flex items-center gap-1">
                    <Users className="h-3.5 w-3.5" />
                    {gm.productIds.length} produto(s) • {gm.memberIds.length} membro(s)
                  </span>
                </div>
                {link && (
                  <a href={link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1C6445]">
                    <Video className="h-3.5 w-3.5" />
                    {link}
                  </a>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <BottomSheet open={open} onClose={() => setOpen(false)} title={editingId ? 'Editar Mentoria em Grupo' : 'Nova Mentoria em Grupo'}>
        <form onSubmit={handleSubmit} className="space-y-4">
          <Input label="Título" value={title} onChange={(e) => setTitle(e.target.value)} required />
          <Textarea label="Descrição" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} required />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input label="Data" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
            <Input label="Horário" type="time" value={time} onChange={(e) => setTime(e.target.value)} required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Duração (min — mín. 2h)"
              type="number"
              min={120}
              max={480}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Number(e.target.value))}
              required
            />
            <Select label="Status" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
              <option value="draft">Rascunho</option>
              <option value="published">Publicada</option>
              <option value="completed">Realizada</option>
              <option value="canceled">Cancelada</option>
            </Select>
          </div>
          <div className="space-y-1.5">
            <label className="block text-sm font-medium">Imagem de capa</label>
            <input
              type="file"
              accept="image/*"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  const res = await uploadFileSmart({
                    file,
                    scope: 'cover',
                    presignEndpoint: '/api/admin/uploads/presign',
                    fallbackEndpoint: '/api/admin/upload-cover',
                    fallbackFieldName: 'file',
                  });
                  if (res.url) setCoverImageUrl(res.url);
                } catch (err) {
                  showToast(err instanceof Error ? err.message : 'Erro ao enviar capa.', 'error');
                }
              }}
              className="text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <p className="text-sm font-medium">Produtos participantes</p>
            <div className="max-h-28 space-y-1 overflow-y-auto rounded-xl border border-[#E8E1D9] p-2.5">
              {products.map((p) => (
                <label key={p.id} className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={productIds.includes(p.id)}
                    onChange={(e) =>
                      setProductIds((prev) =>
                        e.target.checked ? [...prev, p.id] : prev.filter((x) => x !== p.id),
                      )
                    }
                    className="h-4 w-4 accent-[#3E0049]"
                  />
                  <span>{p.name}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <p className="text-sm font-medium">Membros específicos (opcional)</p>
            <div className="max-h-28 space-y-1 overflow-y-auto rounded-xl border border-[#E8E1D9] p-2.5">
              {clients.map((c) => (
                <label key={c.id} className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={memberIds.includes(c.id)}
                    onChange={(e) =>
                      setMemberIds((prev) =>
                        e.target.checked ? [...prev, c.id] : prev.filter((x) => x !== c.id),
                      )
                    }
                    className="h-4 w-4 accent-[#3E0049]"
                  />
                  <span>{c.full_name}</span>
                </label>
              ))}
            </div>
          </div>
          {!editingId && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={useGoogleMeet} onChange={(e) => setUseGoogleMeet(e.target.checked)} className="h-4 w-4 accent-[#3E0049]" />
              <span>Gerar Google Meet automaticamente (se conectado)</span>
            </label>
          )}
          <Input label="Link manual (opcional)" type="url" value={manualMeetUrl} onChange={(e) => setManualMeetUrl(e.target.value)} />
          <Button type="submit" fullWidth size="lg" loading={saving}>Salvar mentoria coletiva</Button>
        </form>
      </BottomSheet>
    </div>
  );
}
