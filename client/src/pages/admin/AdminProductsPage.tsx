import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  Copy,
  Edit2,
  ExternalLink,
  Link2,
  Package,
  Plus,
  Sparkles,
  Tag,
  Trash2,
} from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { BottomSheet } from '../../components/ui/BottomSheet';
import { PageSkeleton } from '../../components/ui/PageSkeleton';
import { LoadMoreFooter, useVisiblePagination } from '../../components/ui/LoadMoreFooter';
import { AdminCouponsPanel } from '../../components/admin/AdminCouponsPanel';
import {
  apiFetch,
  ApiError,
  BILLING_CYCLE_DAYS,
  BILLING_CYCLE_LABELS,
  formatCentsAsInputBrl,
  formatCurrencyMask,
  formatCurrencyBrl,
  formatPriceWithCycle,
  MENTORSHIP_FORMAT_LABELS,
  parseBrlToCents,
  type BillingCycle,
  type MentorshipFormat,
} from '../../lib/api';
import { usePageLoading, usePageState } from '../../lib/pageCache';
import { uploadFileSmart } from '../../lib/r2Upload';
import { useToast } from '../../context/ToastContext';

interface ProductRow {
  id: string;
  slug: string;
  name: string;
  description: string;
  cover_image_url: string | null;
  price_cents: number;
  original_price_cents?: number | null;
  billing_cycle?: BillingCycle;
  mentorship_format?: MentorshipFormat;
  individual_mentorships_count: number;
  group_mentorships_access: boolean;
  access_duration_days: number | null;
  status: 'active' | 'inactive' | 'archived';
  featured: boolean;
  show_on_landing?: boolean;
  moduleIds: string[];
}

function toCheckoutSlug(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^\/?(checkout[-\/])?/i, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

const CYCLE_OPTIONS: BillingCycle[] = [
  'mensal',
  'trimestral',
  'semestral',
  'anual',
  'avulsa',
  'personalizado',
];

const SESSION_QUICK_COUNTS = [1, 2, 4, 6, 12];

export function AdminProductsPage() {
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const adminTab: 'pacotes' | 'cupons' = searchParams.get('aba') === 'cupons' ? 'cupons' : 'pacotes';
  const [products, setProducts] = usePageState<ProductRow[]>('admin/products', 'products', []);
  const [modules, setModules] = usePageState<Array<{ id: string; title: string }>>('admin/products', 'modules', []);
  const [loading, setLoading] = usePageLoading('admin/products');
  const [statusFilter, setStatusFilter] = useState<'visible' | 'active' | 'archived' | 'all'>('visible');

  // Create / Edit modal state
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [description, setDescription] = useState('');
  const [coverImageUrl, setCoverImageUrl] = useState('');
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('mensal');
  const [mentorshipFormat, setMentorshipFormat] = useState<MentorshipFormat>('hibrida');
  const [priceBrl, setPriceBrl] = useState('497,00');
  const [originalPriceBrl, setOriginalPriceBrl] = useState('');
  const [indCount, setIndCount] = useState(2);
  const [continuousAccess, setContinuousAccess] = useState(false);
  const [durationDays, setDurationDays] = useState('30');
  const [status, setStatus] = useState<'active' | 'inactive' | 'archived'>('active');
  const [featured, setFeatured] = useState(false);
  const [showOnLanding, setShowOnLanding] = useState(true);
  const [selectedModules, setSelectedModules] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  // Delete confirmation modal state
  const [deleteTarget, setDeleteTarget] = useState<ProductRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function loadAll() {
    if (products.length === 0) setLoading(true);
    try {
      const [pRes, cRes] = await Promise.all([
        apiFetch<{ products: ProductRow[] }>('/api/admin/products'),
        apiFetch<{ modules: Array<{ id: string; title: string }> }>('/api/admin/contents'),
      ]);
      setProducts(pRes.products);
      setModules(cRes.modules);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  const filteredProducts = useMemo(() => {
    if (statusFilter === 'all') return products;
    if (statusFilter === 'visible') return products.filter((p) => p.status !== 'archived');
    return products.filter((p) => p.status === statusFilter);
  }, [products, statusFilter]);

  const productsPage = useVisiblePagination(filteredProducts, statusFilter);

  /** Swaps a package with its neighbour in the visible list; the landing page follows this order. */
  async function moveProduct(id: string, delta: -1 | 1) {
    const at = filteredProducts.findIndex((p) => p.id === id);
    const neighbour = filteredProducts[at + delta];
    if (at < 0 || !neighbour) return;
    const previous = products;
    const next = [...products];
    const i = next.findIndex((p) => p.id === id);
    const j = next.findIndex((p) => p.id === neighbour.id);
    [next[i], next[j]] = [next[j], next[i]];
    setProducts(next);
    try {
      await apiFetch('/api/admin/products/reorder', {
        method: 'PUT',
        body: JSON.stringify({ orderedIds: next.map((p) => p.id) }),
      });
    } catch (err) {
      setProducts(previous);
      showToast(err instanceof ApiError ? err.message : 'Erro ao mudar a ordem.', 'error');
    }
  }

  function handleCycleChange(nextCycle: BillingCycle) {
    setBillingCycle(nextCycle);
    const presetDays = BILLING_CYCLE_DAYS[nextCycle];
    if (presetDays) {
      setContinuousAccess(false);
      setDurationDays(String(presetDays));
    } else {
      setContinuousAccess(true);
      setDurationDays('');
    }
  }

  function handleFormatChange(nextFormat: MentorshipFormat) {
    setMentorshipFormat(nextFormat);
    if (nextFormat === 'conteudo') {
      setIndCount(0);
    } else if (indCount === 0) {
      setIndCount(billingCycle === 'semestral' ? 6 : 2);
    }
  }

  function applyPreset(preset: 'mensal_sessoes' | 'pacote_6' | 'curso_anual' | 'curso_continuo') {
    if (preset === 'mensal_sessoes') {
      setBillingCycle('mensal');
      setMentorshipFormat('hibrida');
      setIndCount(2);
      setContinuousAccess(false);
      setDurationDays('30');
      setPriceBrl('497,00');
      if (!name) setName('Mentoria ELO — Plano Mensal (2 Sessões)');
    } else if (preset === 'pacote_6') {
      setBillingCycle('semestral');
      setMentorshipFormat('hibrida');
      setIndCount(6);
      setContinuousAccess(false);
      setDurationDays('180');
      setPriceBrl('1.997,00');
      if (!name) setName('Pacote Mentoria ELO — 6 Sessões');
    } else if (preset === 'curso_anual') {
      setBillingCycle('anual');
      setMentorshipFormat('conteudo');
      setIndCount(0);
      setContinuousAccess(false);
      setDurationDays('365');
      setPriceBrl('997,00');
      if (!name) setName('Formação Anual — Cursos & Conteúdos');
    } else {
      setBillingCycle('avulsa');
      setMentorshipFormat('conteudo');
      setIndCount(0);
      setContinuousAccess(true);
      setDurationDays('');
      setPriceBrl('397,00');
      if (!name) setName('Pacote de Cursos — Acesso Contínuo');
    }
  }

  function openNew() {
    setEditingId(null);
    setName('');
    setSlug('');
    setSlugTouched(false);
    setDescription('');
    setCoverImageUrl('');
    setBillingCycle('mensal');
    setMentorshipFormat('hibrida');
    setPriceBrl('497,00');
    setOriginalPriceBrl('');
    setIndCount(2);
    setContinuousAccess(false);
    setDurationDays('30');
    setStatus('active');
    setFeatured(false);
    setShowOnLanding(true);
    setSelectedModules(modules.map((m) => m.id));
    setOpen(true);
  }

  function openEdit(p: ProductRow) {
    setEditingId(p.id);
    setName(p.name);
    setSlug(p.slug);
    setSlugTouched(true);
    setDescription(p.description);
    setCoverImageUrl(p.cover_image_url ?? '');
    setBillingCycle(p.billing_cycle ?? 'avulsa');
    const resolvedFormat =
      p.mentorship_format === 'grupo' ? 'individual' : (p.mentorship_format ?? 'hibrida');
    setMentorshipFormat(resolvedFormat);
    setPriceBrl(formatCentsAsInputBrl(p.price_cents));
    setOriginalPriceBrl(p.original_price_cents ? formatCentsAsInputBrl(p.original_price_cents) : '');
    setIndCount(resolvedFormat === 'conteudo' ? 0 : p.individual_mentorships_count);
    const hasDays = Boolean(p.access_duration_days);
    setContinuousAccess(!hasDays);
    setDurationDays(p.access_duration_days ? String(p.access_duration_days) : '');
    setStatus(p.status);
    setFeatured(p.featured);
    setShowOnLanding(p.show_on_landing !== false);
    setSelectedModules(p.moduleIds ?? []);
    setOpen(true);
  }

  function copyCheckoutUrl(productSlug: string) {
    const clean = toCheckoutSlug(productSlug);
    const fullUrl = `${window.location.origin}/checkout-${clean}`;
    void navigator.clipboard?.writeText(fullUrl);
    showToast(`Link de checkout copiado: /checkout-${clean}`, 'success');
  }

  async function handleCoverUpload(e: React.ChangeEvent<HTMLInputElement>) {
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
      showToast('Imagem de capa enviada.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao enviar capa.', 'error');
    }
  }

  const previewCents = parseBrlToCents(priceBrl);
  const originalCents = parseBrlToCents(originalPriceBrl);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const cents = parseBrlToCents(priceBrl);
      const isContentOnly = mentorshipFormat === 'conteudo';
      const body = {
        name,
        slug: toCheckoutSlug(slug || name),
        description,
        coverImageUrl: coverImageUrl || null,
        priceCents: Number.isFinite(cents) ? cents : 0,
        originalPriceCents: originalCents || null,
        billingCycle,
        mentorshipFormat,
        individualMentorshipsCount: isContentOnly ? 0 : Math.max(0, Number(indCount)),
        groupMentorshipsAccess: false,
        accessDurationDays: continuousAccess || !durationDays ? null : Number(durationDays),
        status,
        featured,
        showOnLanding,
        moduleIds: selectedModules,
      };
      if (editingId) {
        await apiFetch(`/api/admin/products/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(body),
        });
      } else {
        await apiFetch('/api/admin/products', {
          method: 'POST',
          body: JSON.stringify(body),
        });
      }
      setOpen(false);
      showToast(
        editingId ? 'Pacote / plano atualizado com sucesso.' : 'Novo pacote / plano criado com sucesso.',
        'success',
      );
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao salvar pacote.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await apiFetch<{ ok: boolean; archived?: boolean; deleted?: boolean }>(
        `/api/admin/products/${deleteTarget.id}`,
        { method: 'DELETE' },
      );
      setDeleteTarget(null);
      if (res.archived) {
        showToast(
          'Pacote ocultado e arquivado com segurança (já possuía vendas/matrículas vinculadas).',
          'info',
        );
      } else {
        showToast('Pacote excluído definitivamente.', 'success');
      }
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao excluir pacote.', 'error');
    } finally {
      setDeleting(false);
    }
  }

  const includesSessions = mentorshipFormat !== 'conteudo';

  return (
    <div className="space-y-5 animate-fade-slide">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#3E0049]">
            Pacotes, Cursos & Cupons
          </h1>
          <p className="text-sm text-[#433946]">
            {adminTab === 'pacotes'
              ? 'Crie, edite ou exclua pacotes de cursos e mentorias — com quantidade de sessões ou acesso somente aos conteúdos.'
              : 'Gerencie cupons de desconto (% ou R$) para campanhas de Instagram, lançamentos e ex-alunas.'}
          </p>
        </div>
        {adminTab === 'pacotes' && (
          <Button onClick={openNew}>
            <Plus className="h-4 w-4" />
            Criar pacote / plano
          </Button>
        )}
      </div>

      {/* Section Switcher */}
      <div className="grid grid-cols-2 gap-2 sm:max-w-md">
        <button
          type="button"
          onClick={() => setSearchParams({}, { replace: true })}
          className={`flex min-h-[42px] items-center justify-center gap-2 rounded-xl border-[1.5px] px-3 text-xs font-semibold transition sm:text-sm ${
            adminTab === 'pacotes'
              ? 'border-[#3E0049] bg-[#3E0049] text-white shadow-xs'
              : 'border-[#D4C4D8] bg-white text-[#564D58] hover:border-[#3E0049]'
          }`}
        >
          <Package className="h-4 w-4" />
          Pacotes & Planos
        </button>
        <button
          type="button"
          onClick={() => setSearchParams({ aba: 'cupons' }, { replace: true })}
          className={`flex min-h-[42px] items-center justify-center gap-2 rounded-xl border-[1.5px] px-3 text-xs font-semibold transition sm:text-sm ${
            adminTab === 'cupons'
              ? 'border-[#3E0049] bg-[#3E0049] text-white shadow-xs'
              : 'border-[#D4C4D8] bg-white text-[#564D58] hover:border-[#3E0049]'
          }`}
        >
          <Tag className="h-4 w-4" />
          Cupons & Campanhas
        </button>
      </div>

      {adminTab === 'cupons' ? (
        <AdminCouponsPanel />
      ) : (
        <>

      {/* Filter Tabs */}
      <div className="no-scrollbar -mx-3.5 flex gap-1.5 overflow-x-auto px-3.5 pb-0.5 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
        {[
          { key: 'visible', label: 'Ativos e Inativos' },
          { key: 'active', label: 'Somente Ativos' },
          { key: 'archived', label: 'Arquivados' },
          { key: 'all', label: 'Todos' },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setStatusFilter(tab.key as typeof statusFilter)}
            className={`min-h-[38px] shrink-0 whitespace-nowrap rounded-xl border px-3 text-xs font-semibold transition ${
              statusFilter === tab.key
                ? 'border-[#3E0049] bg-[#3E0049] text-white'
                : 'border-[#DDD3C8] bg-white text-[#564D58] hover:bg-[#FAF6F1]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <PageSkeleton variant="cards" />
      ) : filteredProducts.length === 0 ? (
        <Card className="py-10 text-center">
          <p className="text-sm text-[#665B69]">Nenhum pacote encontrado neste filtro.</p>
        </Card>
      ) : (
        <>
          <div className="grid gap-3 md:grid-cols-2">
            {productsPage.visibleItems.map((p) => {
            const cycle = p.billing_cycle ?? 'avulsa';
            const format = p.mentorship_format === 'grupo' ? 'individual' : (p.mentorship_format ?? 'hibrida');
            const isContentOnly = format === 'conteudo' || p.individual_mentorships_count === 0;
            return (
              <Card key={p.id} className="flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Package className="h-4 w-4 shrink-0 text-[#3E0049]" />
                      <h2 className="text-base font-semibold text-[#1F1722]">{p.name}</h2>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        aria-label={`Mostrar ${p.name} antes`}
                        title="Mostrar antes no site"
                        disabled={filteredProducts[0]?.id === p.id}
                        onClick={() => void moveProduct(p.id, -1)}
                        className="rounded-lg p-1.5 text-[#3E0049] hover:bg-[#F4ECF6] disabled:opacity-30"
                      >
                        <ArrowUp className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Mostrar ${p.name} depois`}
                        title="Mostrar depois no site"
                        disabled={filteredProducts[filteredProducts.length - 1]?.id === p.id}
                        onClick={() => void moveProduct(p.id, 1)}
                        className="rounded-lg p-1.5 text-[#3E0049] hover:bg-[#F4ECF6] disabled:opacity-30"
                      >
                        <ArrowDown className="h-4 w-4" />
                      </button>
                      {p.featured && <Badge tone="gold">Destaque</Badge>}
                      <Badge
                        tone={
                          p.status === 'active'
                            ? 'success'
                            : p.status === 'inactive'
                              ? 'warning'
                              : 'neutral'
                        }
                      >
                        {p.status === 'active'
                          ? 'Ativo'
                          : p.status === 'inactive'
                            ? 'Inativo'
                            : 'Arquivado'}
                      </Badge>
                    </div>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-[#665B69]">{p.description}</p>
                  <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] font-medium">
                    <Badge tone="plum">
                      {p.original_price_cents ? (
                        <s className="mr-1.5 font-normal opacity-70">
                          {formatCurrencyBrl(p.original_price_cents)}
                        </s>
                      ) : null}
                      {formatPriceWithCycle(p.price_cents, cycle)}
                    </Badge>
                    <Badge tone="gold">{BILLING_CYCLE_LABELS[cycle]}</Badge>
                    <Badge tone="neutral">{MENTORSHIP_FORMAT_LABELS[format]}</Badge>
                    {!isContentOnly ? (
                      <Badge tone="success">
                        <Sparkles className="mr-1 inline h-3 w-3" />
                        {p.individual_mentorships_count} sessão(ões) 1:1
                      </Badge>
                    ) : (
                      <Badge tone="neutral">
                        <BookOpen className="mr-1 inline h-3 w-3" />
                        Sem sessões 1:1
                      </Badge>
                    )}
                    <Badge tone="neutral">
                      {p.access_duration_days ? `${p.access_duration_days} dias` : 'Contínuo'}
                    </Badge>
                    <Badge tone={p.show_on_landing === false ? 'warning' : 'neutral'}>
                      {p.show_on_landing === false ? 'Somente Link Direto' : 'Na Landing Page'}
                    </Badge>
                  </div>

                  {/* Direct Checkout Link Bar */}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#EFEAE4] bg-[#FAF8F5] px-3 py-2 text-xs">
                    <span className="flex min-w-0 items-center gap-1.5 font-mono text-[11px] text-[#3E0049]">
                      <Link2 className="h-3.5 w-3.5 shrink-0 text-[#C98C0E]" />
                      <span className="truncate">/checkout-{p.slug}</span>
                    </span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => copyCheckoutUrl(p.slug)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#D4C4D8] bg-white px-2 py-1 text-[11px] font-semibold text-[#3E0049] hover:bg-[#F4ECF6]"
                      >
                        <Copy className="h-3 w-3" />
                        Copiar link
                      </button>
                      <a
                        href={`/checkout-${p.slug}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-[#D4C4D8] bg-white px-2 py-1 text-[11px] font-semibold text-[#1C6445] hover:bg-[#ECF7F1]"
                      >
                        <ExternalLink className="h-3 w-3" />
                        Abrir
                      </a>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFEAE4] pt-3">
                  <span className="text-xs text-[#665B69]">
                    {p.moduleIds.length} módulo(s) de curso vinculado(s)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button size="sm" variant="secondary" onClick={() => openEdit(p)}>
                      <Edit2 className="h-3.5 w-3.5" />
                      Editar
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-[#9E2A3B]"
                      onClick={() => setDeleteTarget(p)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Excluir
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
          </div>
          <LoadMoreFooter
            visibleCount={productsPage.visibleCount}
            totalCount={productsPage.totalCount}
            onShowMore={productsPage.showMore}
            onShowAll={productsPage.showAll}
            itemLabel="pacotes"
          />
        </>
      )}
        </>
      )}

      {/* Create / Edit BottomSheet */}
      <BottomSheet
        open={open}
        onClose={() => setOpen(false)}
        title={editingId ? 'Editar Pacote / Plano' : 'Criar Novo Pacote / Plano'}
        subtitle="Configure cursos incluídos, periodicidade (mensal, anual, avulso...) e se possui sessões ou não."
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {!editingId && (
            <div className="space-y-1.5 rounded-xl border border-[#EFEAE4] bg-[#FAF8F5] p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#A86F05]">
                Modelos rápidos (opcional)
              </p>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => applyPreset('mensal_sessoes')}
                  className="rounded-lg border border-[#DDD3C8] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#3E0049] hover:bg-[#F4ECF6]"
                >
                  Mensal (2 sessões)
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('pacote_6')}
                  className="rounded-lg border border-[#DDD3C8] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#3E0049] hover:bg-[#F4ECF6]"
                >
                  Pacote 6 Sessões
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('curso_anual')}
                  className="rounded-lg border border-[#DDD3C8] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#945D06] hover:bg-[#FEF6E6]"
                >
                  Curso Anual (sem sessões)
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('curso_continuo')}
                  className="rounded-lg border border-[#DDD3C8] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#945D06] hover:bg-[#FEF6E6]"
                >
                  Curso Avulso (contínuo)
                </button>
              </div>
            </div>
          )}

          <Input
            label="Nome do pacote, curso ou mentoria"
            placeholder="Ex: Formação Anual Mentoria ELO ou Pacote 6 Sessões"
            value={name}
            onChange={(e) => {
              const nextName = e.target.value;
              setName(nextName);
              if (!slugTouched) setSlug(toCheckoutSlug(nextName));
            }}
            required
          />

          <div className="space-y-1.5 rounded-xl border border-[#EFEAE4] bg-[#FAF8F5] p-3">
            <Input
              label="Identificador do link direto (Slug)"
              placeholder="Ex: elo6sessoes"
              value={slug}
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(toCheckoutSlug(e.target.value));
              }}
            />
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="truncate font-mono text-[#3E0049]">
                {typeof window !== 'undefined' ? window.location.origin : ''}/checkout-
                {toCheckoutSlug(slug || name) || 'seu-plano'}
              </span>
              <button
                type="button"
                onClick={() => copyCheckoutUrl(slug || name || 'seu-plano')}
                className="inline-flex items-center gap-1 font-semibold text-[#3E0049] hover:underline"
              >
                <Copy className="h-3 w-3" />
                Copiar URL
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-[#1F1722]">
              Periodicidade / Duração do plano
            </label>
            <div className="grid grid-cols-3 gap-2">
              {CYCLE_OPTIONS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => handleCycleChange(c)}
                  className={`min-h-[44px] rounded-xl border px-2 text-xs font-semibold transition ${
                    billingCycle === c
                      ? 'border-[#3E0049] bg-[#3E0049] text-white'
                      : 'border-[#DDD3C8] bg-white text-[#564D58] hover:bg-[#FAF6F1]'
                  }`}
                >
                  {BILLING_CYCLE_LABELS[c]}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-[#1F1722]">
              Tipo de entrega (Com sessões ou Somente Cursos)
            </label>
            <div className="grid gap-2 sm:grid-cols-3">
              {(
                [
                  {
                    value: 'hibrida',
                    title: 'Sessões + Cursos',
                    desc: 'Mentorias 1:1 e aulas',
                  },
                  {
                    value: 'individual',
                    title: 'Somente Sessões',
                    desc: 'Apenas encontros 1:1',
                  },
                  {
                    value: 'conteudo',
                    title: 'Somente Cursos',
                    desc: 'Sem sessões 1:1 (ex: Anual)',
                  },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => handleFormatChange(opt.value)}
                  className={`rounded-xl border p-2.5 text-left transition ${
                    mentorshipFormat === opt.value
                      ? 'border-[#3E0049] bg-[#F4ECF6] text-[#3E0049]'
                      : 'border-[#DDD3C8] bg-white text-[#433946] hover:bg-[#FAF6F1]'
                  }`}
                >
                  <p className="text-xs font-bold">{opt.title}</p>
                  <p className="mt-0.5 text-[11px] opacity-80">{opt.desc}</p>
                </button>
              ))}
            </div>
          </div>

          {includesSessions ? (
            <div className="space-y-2 rounded-xl border border-[#E8DFC8] bg-[#FFFDF8] p-3">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-[#3E0049]">
                  Quantidade de sessões individuais incluídas
                </label>
                <div className="flex flex-wrap gap-1">
                  {SESSION_QUICK_COUNTS.map((qty) => (
                    <button
                      key={qty}
                      type="button"
                      onClick={() => setIndCount(qty)}
                      className={`rounded-lg px-2 py-1 text-xs font-semibold transition ${
                        indCount === qty
                          ? 'bg-[#3E0049] text-white'
                          : 'border border-[#DDD3C8] bg-white text-[#433946]'
                      }`}
                    >
                      {qty}
                    </button>
                  ))}
                </div>
              </div>
              <Input
                label="Número exato de sessões 1:1"
                type="number"
                min={1}
                value={indCount}
                onChange={(e) => setIndCount(Math.max(1, Number(e.target.value)))}
              />
            </div>
          ) : (
            <div className="rounded-xl border border-[#EFEAE4] bg-[#FAF8F5] p-3 text-xs leading-relaxed text-[#433946]">
              <strong className="text-[#3E0049]">Pacote sem sessões 1:1:</strong> libera exclusivamente os
              módulos/cursos selecionados abaixo pelo prazo definido (ex.: plano Anual de 365 dias ou
              acesso contínuo).
            </div>
          )}

          <Textarea
            label="Descrição e o que está incluído"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            required
          />

          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Valor original (opcional)"
              inputMode="numeric"
              placeholder="Sem promoção"
              value={originalPriceBrl}
              onChange={(e) => {
                const masked = formatCurrencyMask(e.target.value);
                setOriginalPriceBrl(parseBrlToCents(masked) ? masked : '');
              }}
              hint={
                !originalCents
                  ? 'Preencha para mostrar o preço riscado no site.'
                  : originalCents > previewCents
                    ? `No site: de ${formatCurrencyBrl(originalCents)} por ${formatCurrencyBrl(previewCents)}`
                    : 'Precisa ser maior que o valor cobrado.'
              }
            />
            <Input
              label={originalCents ? 'Valor promocional (R$)' : 'Valor (R$)'}
              inputMode="numeric"
              placeholder="0,00"
              value={priceBrl}
              onChange={(e) => setPriceBrl(formatCurrencyMask(e.target.value))}
              hint={`Exibição: ${formatPriceWithCycle(previewCents, billingCycle)}`}
              required
            />
            <Select
              label="Disponibilidade no site"
              value={status}
              onChange={(e) => setStatus(e.target.value as typeof status)}
            >
              <option value="active">Ativo (na Landing e Checkout)</option>
              <option value="inactive">Inativo (oculto do público)</option>
              <option value="archived">Arquivado</option>
            </Select>
          </div>

          <div className="space-y-2 rounded-xl border border-[#EFEAE4] p-3">
            <label className="flex items-center gap-2 text-sm font-medium text-[#1F1722]">
              <input
                type="checkbox"
                checked={continuousAccess}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setContinuousAccess(checked);
                  if (checked) setDurationDays('');
                  else if (!durationDays) setDurationDays(String(BILLING_CYCLE_DAYS[billingCycle] ?? 365));
                }}
                className="h-4 w-4 accent-[#3E0049]"
              />
              Acesso contínuo (sem data de expiração)
            </label>
            {!continuousAccess && (
              <Input
                label="Prazo de validade (em dias)"
                type="number"
                min={1}
                placeholder="Ex: 30, 180 ou 365"
                value={durationDays}
                onChange={(e) => setDurationDays(e.target.value)}
                required
              />
            )}
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-medium">Imagem de capa</label>
            <input type="file" accept="image/*" onChange={handleCoverUpload} className="text-xs" />
            {coverImageUrl && <p className="text-xs text-[#1C6445]">Capa: {coverImageUrl}</p>}
          </div>

          <div className="space-y-2 rounded-xl border border-[#EFEAE4] bg-[#FAF8F5] p-3">
            <label className="flex items-center gap-2 text-sm font-medium text-[#1F1722]">
              <input
                type="checkbox"
                checked={showOnLanding}
                onChange={(e) => setShowOnLanding(e.target.checked)}
                className="h-4 w-4 accent-[#3E0049]"
              />
              Exibir este pacote na Landing Page (página inicial)
            </label>
            <p className="text-[11px] text-[#594E5C]">
              {showOnLanding
                ? 'Visível na página inicial e também no link direto /checkout-' +
                  (toCheckoutSlug(slug || name) || '...')
                : 'Oculto da Landing Page: acessível exclusivamente pelo link direto de checkout (/checkout-' +
                  (toCheckoutSlug(slug || name) || '...') +
                  ').'}
            </p>
            <label className="flex items-center gap-2 pt-1 text-sm">
              <input
                type="checkbox"
                checked={featured}
                onChange={(e) => setFeatured(e.target.checked)}
                className="h-4 w-4 accent-[#3E0049]"
              />
              Destacar na Landing Page e Checkout
            </label>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">Módulos / Cursos liberados neste pacote</p>
              {modules.length > 0 && (
                <div className="flex gap-2 text-[11px] font-semibold text-[#3E0049]">
                  <button
                    type="button"
                    onClick={() => setSelectedModules(modules.map((m) => m.id))}
                    className="hover:underline"
                  >
                    Marcar todos
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedModules([])}
                    className="text-[#665B69] hover:underline"
                  >
                    Limpar
                  </button>
                </div>
              )}
            </div>
            <div className="max-h-40 space-y-1.5 overflow-y-auto rounded-xl border border-[#E8E1D9] p-3">
              {modules.length === 0 ? (
                <p className="text-xs text-[#665B69]">Nenhum módulo cadastrado em Conteúdos.</p>
              ) : (
                modules.map((m) => (
                  <label key={m.id} className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={selectedModules.includes(m.id)}
                      onChange={(e) =>
                        setSelectedModules((prev) =>
                          e.target.checked ? [...prev, m.id] : prev.filter((x) => x !== m.id),
                        )
                      }
                      className="h-4 w-4 accent-[#3E0049]"
                    />
                    <span>{m.title}</span>
                  </label>
                ))
              )}
            </div>
          </div>

          <Button type="submit" fullWidth size="lg" loading={saving}>
            <CheckCircle2 className="h-4 w-4" />
            {editingId ? 'Salvar alterações do pacote' : 'Salvar pacote / plano'}
          </Button>
        </form>
      </BottomSheet>

      {/* Delete Confirmation BottomSheet */}
      <BottomSheet
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Excluir pacote / plano"
      >
        {deleteTarget && (
          <div className="space-y-4">
            <p className="text-sm leading-relaxed text-[#433946]">
              Deseja excluir o pacote <strong className="text-[#3E0049]">{deleteTarget.name}</strong>?
            </p>
            <p className="rounded-xl border border-[#EFEAE4] bg-[#FAF8F5] p-3 text-xs leading-relaxed text-[#594E5C]">
              Se nenhuma cliente tiver comprado ou sido matriculada neste pacote, ele será removido
              definitivamente. Caso já existam vendas/matrículas vinculadas, ele será{' '}
              <strong>arquivado e removido do site</strong> preservando o histórico das clientes.
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                fullWidth
                onClick={() => setDeleteTarget(null)}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                variant="primary"
                fullWidth
                loading={deleting}
                className="bg-[#9E2A3B] hover:bg-[#7D1F2D]"
                onClick={() => void handleConfirmDelete()}
              >
                <Trash2 className="h-4 w-4" />
                Confirmar exclusão
              </Button>
            </div>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
