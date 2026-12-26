import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Link2,
  PauseCircle,
  PlayCircle,
  Plus,
  Trash2,
} from 'lucide-react';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Input, Select, Textarea } from '../ui/Input';
import { BottomSheet } from '../ui/BottomSheet';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { PageSkeleton } from '../ui/PageSkeleton';
import { WhatsAppIcon } from '../ui/BrandChannelIcon';
import {
  apiFetch,
  ApiError,
  formatCurrencyBrl,
  formatCurrencyMask,
  formatDateTimeSp,
  parseBrlToCents,
} from '../../lib/api';
import { usePageLoading, usePageState } from '../../lib/pageCache';
import { useToast } from '../../context/ToastContext';

export interface PaymentLinkRow {
  id: string;
  slug: string;
  title: string;
  description: string;
  amount_cents: number;
  product_id: string | null;
  product_name: string | null;
  active: boolean;
  allow_pix: boolean;
  allow_card: boolean;
  orders_count: number;
  approved_count: number;
  approved_cents: number;
  url: string;
  created_at: string;
}

interface AdminPaymentLinksPanelProps {
  products: Array<{ id: string; name: string; price_cents: number }>;
  createSignal?: number;
  onLinksChanged?: () => void;
}

export function AdminPaymentLinksPanel({
  products,
  createSignal = 0,
  onLinksChanged,
}: AdminPaymentLinksPanelProps) {
  const { showToast } = useToast();
  const [links, setLinks] = usePageState<PaymentLinkRow[]>('admin/payment-links', 'links', []);
  const [loading, setLoading] = usePageLoading('admin/payment-links');

  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [amountBrl, setAmountBrl] = useState('');
  const [description, setDescription] = useState('');
  const [productId, setProductId] = useState('');
  const [allowPix, setAllowPix] = useState(true);
  const [allowCard, setAllowCard] = useState(true);
  const [saving, setSaving] = useState(false);

  const [createdShare, setCreatedShare] = useState<PaymentLinkRow | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PaymentLinkRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function loadLinks() {
    try {
      const res = await apiFetch<{ paymentLinks: PaymentLinkRow[] }>('/api/admin/finance/payment-links');
      setLinks(res.paymentLinks);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadLinks();
  }, []);

  useEffect(() => {
    if (createSignal > 0) {
      openNewLinkModal();
    }
  }, [createSignal]);

  function openNewLinkModal() {
    setTitle('');
    setAmountBrl('');
    setDescription('');
    setProductId('');
    setAllowPix(true);
    setAllowCard(true);
    setCreateOpen(true);
  }

  function resolveLinkUrl(row: PaymentLinkRow): string {
    if (typeof window !== 'undefined') {
      return `${window.location.origin}/pagar/${row.slug}`;
    }
    return row.url;
  }

  async function handleCopyLink(row: PaymentLinkRow) {
    const url = resolveLinkUrl(row);
    try {
      await navigator.clipboard?.writeText(url);
      setCopiedId(row.id);
      showToast('Link de pagamento copiado!', 'success');
      window.setTimeout(() => setCopiedId((prev) => (prev === row.id ? null : prev)), 2500);
    } catch {
      showToast('Não foi possível copiar o link.', 'error');
    }
  }

  function getWhatsAppShareUrl(row: PaymentLinkRow): string {
    const url = resolveLinkUrl(row);
    const message = [
      `Olá! Segue o link seguro da Mentoria ELO para realizar seu pagamento:`,
      `• Cobrança: ${row.title}`,
      `• Valor: ${formatCurrencyBrl(row.amount_cents)}`,
      '',
      url,
    ].join('\n');
    return `https://wa.me/?text=${encodeURIComponent(message)}`;
  }

  async function handleCreateLink(e: React.FormEvent) {
    e.preventDefault();
    const amountCents = parseBrlToCents(amountBrl);
    if (amountCents < 100) {
      showToast('Informe um valor válido de pelo menos R$ 1,00.', 'error');
      return;
    }
    if (!allowPix && !allowCard) {
      showToast('Habilite Pix e/ou Cartão de Crédito.', 'error');
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch<{ paymentLink: PaymentLinkRow }>(
        '/api/admin/finance/payment-links',
        {
          method: 'POST',
          body: JSON.stringify({
            title: title.trim(),
            description: description.trim(),
            amountCents,
            productId: productId || null,
            allowPix,
            allowCard,
          }),
        },
      );
      setCreateOpen(false);
      if (res.paymentLink) {
        setCreatedShare(res.paymentLink);
      }
      showToast('Link de pagamento gerado!', 'success');
      await loadLinks();
      onLinksChanged?.();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao criar link.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(row: PaymentLinkRow) {
    try {
      await apiFetch(`/api/admin/finance/payment-links/${row.id}`, {
        method: 'PUT',
        body: JSON.stringify({ active: !row.active }),
      });
      showToast(row.active ? 'Link pausado.' : 'Link reativado!', 'info');
      await loadLinks();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao atualizar link.', 'error');
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/admin/finance/payment-links/${deleteTarget.id}`, { method: 'DELETE' });
      showToast('Link removido.', 'info');
      setDeleteTarget(null);
      await loadLinks();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao excluir link.', 'error');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-center justify-between gap-3 border-[#DFD2E3] bg-gradient-to-br from-white via-[#FAF6FB] to-white">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#3E0049] text-white">
              <Link2 className="h-4 w-4" />
            </span>
            <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
              Links de Pagamento Avulsos
            </h2>
          </div>
          <p className="text-xs leading-relaxed text-[#594E5C]">
            Gere cobranças com título e valor personalizados. Sua cliente preenche apenas{' '}
            <strong>Nome e CPF</strong> e paga na hora via <strong>Pix ou Cartão de Crédito</strong>.
          </p>
        </div>
        <Button size="md" onClick={openNewLinkModal} className="w-full sm:w-auto">
          <Plus className="h-4 w-4" />
          Gerar link de pagamento
        </Button>
      </Card>

      {loading ? (
        <PageSkeleton variant="list" />
      ) : links.length === 0 ? (
        <Card className="py-10 text-center space-y-2.5">
          <CreditCard className="mx-auto h-7 w-7 text-[#C98C0E]" />
          <p className="text-sm font-medium text-[#433946]">Nenhum link de pagamento criado ainda.</p>
          <p className="text-xs text-[#665B69]">
            Clique em <strong>Gerar link de pagamento</strong> para cobrar sessões avulsas, entradas
            ou valores combinados pelo WhatsApp.
          </p>
        </Card>
      ) : (
        <div className="space-y-3">
          {links.map((item) => {
            const url = resolveLinkUrl(item);
            return (
              <Card key={item.id} padding="sm" className="space-y-3 sm:p-4">
                <div className="flex flex-wrap items-start justify-between gap-2.5">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-base font-semibold text-[#1F1722]">{item.title}</p>
                      <Badge tone={item.active ? 'success' : 'neutral'}>
                        {item.active ? 'Ativo' : 'Pausado'}
                      </Badge>
                    </div>
                    {item.description && (
                      <p className="text-xs text-[#594E5C]">{item.description}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#665B69]">
                      <span className="font-bold text-[#3E0049]">
                        {formatCurrencyBrl(item.amount_cents)}
                      </span>
                      <span>•</span>
                      <span>
                        {[item.allow_pix && 'Pix', item.allow_card && 'Cartão']
                          .filter(Boolean)
                          .join(' + ')}
                      </span>
                      {item.product_name && (
                        <>
                          <span>•</span>
                          <span className="text-[#1C6445] font-medium">
                            Libera: {item.product_name}
                          </span>
                        </>
                      )}
                    </div>
                    <p className="text-[11px] text-[#746978]">
                      {item.approved_count > 0
                        ? `${item.approved_count} pagamento(s) confirmado(s) • ${formatCurrencyBrl(item.approved_cents)}`
                        : `${item.orders_count} pedido(s) iniciado(s)`}{' '}
                      • Criado em {formatDateTimeSp(item.created_at).date}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-xl border border-[#EFEAE4] bg-[#FAF8F5] px-3 py-2 text-xs">
                  <span className="truncate font-mono text-[11px] text-[#3E0049]">{url}</span>
                  <button
                    type="button"
                    onClick={() => void handleCopyLink(item)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white px-2.5 py-1 font-semibold text-[#3E0049] border border-[#DFD2E3] hover:bg-[#F4ECF6]"
                  >
                    {copiedId === item.id ? (
                      <Check className="h-3.5 w-3.5 text-[#1C6445]" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedId === item.id ? 'Copiado' : 'Copiar'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <a href={getWhatsAppShareUrl(item)} target="_blank" rel="noreferrer">
                    <Button size="sm" variant="secondary">
                      <WhatsAppIcon size={15} />
                      WhatsApp
                    </Button>
                  </a>
                  <a href={url} target="_blank" rel="noreferrer">
                    <Button size="sm" variant="outline">
                      <ExternalLink className="h-3.5 w-3.5" />
                      Abrir checkout
                    </Button>
                  </a>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void handleToggleActive(item)}
                  >
                    {item.active ? (
                      <>
                        <PauseCircle className="h-3.5 w-3.5" />
                        Pausar
                      </>
                    ) : (
                      <>
                        <PlayCircle className="h-3.5 w-3.5" />
                        Reativar
                      </>
                    )}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="ml-auto text-[#942435]"
                    onClick={() => setDeleteTarget(item)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create Link Sheet */}
      <BottomSheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Gerar Link de Pagamento"
        subtitle="Crie uma cobrança personalizada com Pix e Cartão de Crédito."
      >
        <form onSubmit={handleCreateLink} className="space-y-4">
          <Input
            label="Título da cobrança"
            placeholder="Ex: Entrada Mentoria ELO ou Sessão Extra"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
          <Input
            label="Valor (R$)"
            inputMode="numeric"
            placeholder="0,00"
            value={amountBrl}
            onChange={(e) => setAmountBrl(formatCurrencyMask(e.target.value))}
            required
          />
          <Textarea
            label="Descrição / detalhes (opcional)"
            rows={2}
            placeholder="Ex: Condição combinada no WhatsApp — 1ª parcela"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <Select
            label="Vincular acesso a um programa ao pagar? (opcional)"
            value={productId}
            onChange={(e) => setProductId(e.target.value)}
          >
            <option value="">Somente cobrança avulsa (não libera curso)</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                Liberar: {p.name}
              </option>
            ))}
          </Select>

          <div className="space-y-2 rounded-2xl border border-[#EFEAE4] bg-[#FAF8F5] p-3.5">
            <p className="text-xs font-semibold text-[#3E0049]">Meios de pagamento aceitos</p>
            <div className="flex flex-wrap gap-4">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[#1F1722]">
                <input
                  type="checkbox"
                  checked={allowPix}
                  onChange={(e) => setAllowPix(e.target.checked)}
                  className="h-4 w-4 accent-[#3E0049]"
                />
                Pix (QR Code &amp; Copia e Cola)
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[#1F1722]">
                <input
                  type="checkbox"
                  checked={allowCard}
                  onChange={(e) => setAllowCard(e.target.checked)}
                  className="h-4 w-4 accent-[#3E0049]"
                />
                Cartão de Crédito (parcelado)
              </label>
            </div>
          </div>

          <Button type="submit" fullWidth size="lg" loading={saving}>
            <Link2 className="h-4 w-4" />
            Gerar link agora
          </Button>
        </form>
      </BottomSheet>

      {/* Created Link Share Sheet */}
      <BottomSheet
        open={Boolean(createdShare)}
        onClose={() => setCreatedShare(null)}
        title="Link de Pagamento Pronto!"
        subtitle={createdShare ? `${createdShare.title} • ${formatCurrencyBrl(createdShare.amount_cents)}` : undefined}
      >
        {createdShare && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-2xl border border-[#CBE7D8] bg-[#ECF7F1] p-3.5 text-xs text-[#17553B]">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <p className="leading-relaxed">
                Envie este link para sua cliente. Ela só precisará informar <strong>Nome</strong> e{' '}
                <strong>CPF</strong> e escolher <strong>Pix</strong> ou <strong>Cartão de Crédito</strong>.
              </p>
            </div>

            <div className="rounded-2xl border border-[#DFD2E3] bg-[#FAF8F5] p-3.5">
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-[#665B69]">
                URL do checkout
              </p>
              <p className="break-all font-mono text-xs font-semibold text-[#3E0049]">
                {resolveLinkUrl(createdShare)}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Button
                type="button"
                variant="secondary"
                fullWidth
                onClick={() => void handleCopyLink(createdShare)}
              >
                <Copy className="h-4 w-4" />
                Copiar link
              </Button>
              <a href={getWhatsAppShareUrl(createdShare)} target="_blank" rel="noreferrer">
                <Button type="button" variant="primary" fullWidth>
                  <WhatsAppIcon size={16} />
                  Enviar no WhatsApp
                </Button>
              </a>
            </div>
          </div>
        )}
      </BottomSheet>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        onConfirm={confirmDelete}
        loading={deleting}
        title="Excluir link de pagamento"
        message={
          deleteTarget
            ? `Remover o link "${deleteTarget.title}"? Pagamentos já realizados continuam registrados no Financeiro.`
            : ''
        }
        confirmLabel="Excluir link"
      />
    </div>
  );
}
