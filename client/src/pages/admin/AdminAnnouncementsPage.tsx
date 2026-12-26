import React, { useEffect, useState } from 'react';
import { BellRing, CheckCircle2, Megaphone, Package, Send, Trash2, User, Users } from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { PageSkeleton } from '../../components/ui/PageSkeleton';
import { LoadMoreFooter, useVisiblePagination } from '../../components/ui/LoadMoreFooter';
import {
  ClientSearchPicker,
  type SearchableClient,
} from '../../components/admin/ClientSearchPicker';
import { apiFetch, ApiError, formatDateTimeSp } from '../../lib/api';
import { usePageLoading, usePageState } from '../../lib/pageCache';
import { useToast } from '../../context/ToastContext';

interface AnnouncementRow {
  id: string;
  title: string;
  body: string;
  status: string;
  created_at: string;
}

interface ProductOption {
  id: string;
  name: string;
}

type AudienceType = 'all' | 'product' | 'client';
type PushDestination = '/app' | '/app/conteudos' | '/app/mentorias' | '/app/perfil' | '/app/contato';

export function AdminAnnouncementsPage() {
  const { showToast } = useToast();
  const [list, setList] = usePageState<AnnouncementRow[]>('admin/announcements', 'list', []);
  const [products, setProducts] = usePageState<ProductOption[]>('admin/announcements', 'products', []);
  const [clients, setClients] = usePageState<SearchableClient[]>('admin/announcements', 'clients', []);
  const [oneSignalConfigured, setOneSignalConfigured] = usePageState('admin/announcements', 'oneSignalConfigured', false);
  const [loading, setLoading] = usePageLoading('admin/announcements');

  const [audience, setAudience] = useState<AudienceType>('all');
  const [productId, setProductId] = useState('');
  const [clientId, setClientId] = useState('');
  const [linkUrl, setLinkUrl] = useState<PushDestination>('/app');
  const [saveToBoard, setSaveToBoard] = useState(true);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);
  const [testingPush, setTestingPush] = useState(false);

  const announcementsPage = useVisiblePagination(list);

  async function load() {
    try {
      const [annRes, prodRes, cliRes] = await Promise.all([
        apiFetch<{ announcements: AnnouncementRow[]; oneSignalConfigured?: boolean }>(
          '/api/admin/announcements',
        ),
        apiFetch<{ products: ProductOption[] }>('/api/admin/products'),
        apiFetch<{ clients: SearchableClient[] }>('/api/admin/clients?status=active'),
      ]);
      setList(annRes.announcements);
      setOneSignalConfigured(Boolean(annRes.oneSignalConfigured));
      setProducts(prodRes.products);
      setClients(cliRes.clients);
      if (!productId && prodRes.products[0]) {
        setProductId(prodRes.products[0].id);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    if (audience === 'product' && !productId) {
      showToast('Selecione o programa de destino.', 'error');
      return;
    }
    if (audience === 'client' && !clientId) {
      showToast('Selecione a cliente de destino.', 'error');
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch<{
        id: string;
        recipientsCount?: number;
        savedToBoard?: boolean;
      }>('/api/admin/announcements', {
        method: 'POST',
        body: JSON.stringify({
          title,
          body,
          status: 'published',
          audience,
          productId: audience === 'product' ? productId : undefined,
          userId: audience === 'client' ? clientId : undefined,
          linkUrl,
          saveToBoard: audience === 'all' ? saveToBoard : false,
        }),
      });
      setTitle('');
      setBody('');
      const count = res.recipientsCount ?? 0;
      showToast(
        count > 0
          ? `Aviso e push enviados para ${count} ${count === 1 ? 'aluna' : 'alunas'}!`
          : 'Aviso salvo (nenhuma aluna ativa neste filtro no momento).',
        count > 0 ? 'success' : 'info',
      );
      await load();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao enviar aviso.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleSendTestPush() {
    setTestingPush(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        oneSignalConfigured: boolean;
        result?: { recipients?: number; error?: string };
      }>('/api/admin/announcements/test-push', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim() || undefined,
          body: body.trim() || undefined,
        }),
      });
      if (res.ok) {
        showToast(
          res.result?.recipients === 0
            ? 'Solicitado ao OneSignal, mas este aparelho ainda não ativou o push em Configurações.'
            : 'Push de teste enviado para seu aparelho!',
          res.result?.recipients === 0 ? 'info' : 'success',
        );
      } else {
        showToast(res.result?.error || 'Não foi possível disparar push de teste.', 'error');
      }
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao testar push.', 'error');
    } finally {
      setTestingPush(false);
    }
  }

  return (
    <div className="space-y-5 animate-fade-slide">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#3E0049]">
            Central de Avisos &amp; Push
          </h1>
          <p className="text-sm text-[#665B69]">
            Envie comunicados no mural, sininho e notificação push (OneSignal) para todas ou de
            forma segmentada.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={oneSignalConfigured ? 'success' : 'warning'}>
            <CheckCircle2 className="h-3.5 w-3.5" />
            {oneSignalConfigured ? 'OneSignal Push ativo' : 'OneSignal não configurado'}
          </Badge>
          <Button
            type="button"
            size="sm"
            variant="outline"
            loading={testingPush}
            disabled={!oneSignalConfigured}
            onClick={() => void handleSendTestPush()}
          >
            <BellRing className="h-3.5 w-3.5" />
            Testar push no meu aparelho
          </Button>
        </div>
      </div>

      <Card>
        <form onSubmit={handlePublish} className="space-y-4">
          <div className="space-y-1.5">
            <p className="text-sm font-medium text-[#1F1722]">Quem vai receber</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {[
                { id: 'all' as const, label: 'Todas as alunas ativas', Icon: Users },
                { id: 'product' as const, label: 'Por programa', Icon: Package },
                { id: 'client' as const, label: 'Cliente específica', Icon: User },
              ].map(({ id, label, Icon }) => {
                const selected = audience === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setAudience(id)}
                    className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                      selected
                        ? 'border-[#3E0049] bg-[#3E0049] text-white shadow-xs'
                        : 'border-[#D4C4D8] bg-white text-[#433946] hover:border-[#3E0049]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {audience === 'product' && (
            <Select
              label="Programa de destino"
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
              required
            >
              {products.length === 0 ? (
                <option value="">Nenhum programa cadastrado</option>
              ) : (
                products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))
              )}
            </Select>
          )}

          {audience === 'client' && (
            <ClientSearchPicker
              label="Cliente de destino"
              clients={clients}
              value={clientId}
              onChange={(selectedId) => setClientId(selectedId)}
            />
          )}

          <Input
            label="Título do aviso / notificação push"
            placeholder="Ex: Nova aula liberada ou lembrete especial"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
          <Textarea
            label="Mensagem"
            rows={3}
            placeholder="Escreva a mensagem que aparecerá no sininho e no alerta push..."
            value={body}
            onChange={(e) => setBody(e.target.value)}
            required
          />

          <Select
            label="Ao tocar no push ou sininho, abrir"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value as PushDestination)}
          >
            <option value="/app">Início da Área de Membros (/app)</option>
            <option value="/app/conteudos">Aulas &amp; Conteúdos (/app/conteudos)</option>
            <option value="/app/mentorias">Agenda de Mentorias (/app/mentorias)</option>
            <option value="/app/perfil">Perfil / Renovação (/app/perfil)</option>
            <option value="/app/contato">Suporte &amp; Contato (/app/contato)</option>
          </Select>

          {audience === 'all' && (
            <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[#EFEAE4] bg-[#FAF8F5] px-3.5 py-2.5 text-xs font-medium text-[#433946]">
              <input
                type="checkbox"
                checked={saveToBoard}
                onChange={(e) => setSaveToBoard(e.target.checked)}
                className="h-4 w-4 accent-[#3E0049]"
              />
              <span>
                Fixar também no mural da Área de Membros (desmarque para disparar somente Sininho +
                Push)
              </span>
            </label>
          )}

          <Button type="submit" loading={saving} className="w-full sm:w-auto">
            {audience === 'all' && saveToBoard ? (
              <Megaphone className="h-4 w-4" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            {audience === 'all'
              ? saveToBoard
                ? 'Publicar no mural e enviar Push'
                : 'Enviar Push direto para todas'
              : 'Enviar Push segmentado'}
          </Button>
        </form>
      </Card>

      <div className="space-y-2.5">
        <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
          Avisos publicados no mural
        </h2>
        {loading ? (
          <PageSkeleton variant="list" />
        ) : list.length === 0 ? (
          <Card className="py-8 text-center text-sm text-[#594E5C]">
            Nenhum aviso fixado no mural ainda.
          </Card>
        ) : (
          <>
            {announcementsPage.visibleItems.map((item) => (
              <Card key={item.id} padding="sm" className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#1F1722]">{item.title}</p>
                  <p className="mt-1 text-xs leading-relaxed text-[#564D58]">{item.body}</p>
                  <p className="mt-1.5 text-[11px] text-[#746978]">
                    {formatDateTimeSp(item.created_at).full}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="Excluir aviso"
                  onClick={async () => {
                    await apiFetch(`/api/admin/announcements/${item.id}`, { method: 'DELETE' });
                    showToast('Aviso removido do mural.', 'info');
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
          </>
        )}
      </div>
    </div>
  );
}
