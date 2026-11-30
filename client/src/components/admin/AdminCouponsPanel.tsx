import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Edit2,
  Instagram,
  Plus,
  Tag,
  Trash2,
} from 'lucide-react';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Input, Select } from '../ui/Input';
import { BottomSheet } from '../ui/BottomSheet';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { LoadMoreFooter, useVisiblePagination } from '../ui/LoadMoreFooter';
import {
  apiFetch,
  ApiError,
  formatCentsAsInputBrl,
  formatCurrencyBrl,
  formatCurrencyMask,
  formatDateTimeSp,
  parseBrlToCents,
} from '../../lib/api';
import { useToast } from '../../context/ToastContext';

interface CouponItem {
  id: string;
  code: string;
  description: string;
  campaign_source: string;
  discount_type: 'percent' | 'fixed';
  discount_value: number;
  max_uses: number | null;
  used_count: number;
  expires_at: string | null;
  active: boolean;
  created_at: string;
}

export function AdminCouponsPanel() {
  const { showToast } = useToast();
  const [coupons, setCoupons] = useState<CouponItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirmDeleteCoupon, setConfirmDeleteCoupon] = useState<CouponItem | null>(null);

  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [campaignSource, setCampaignSource] = useState('Instagram');
  const [discountType, setDiscountType] = useState<'percent' | 'fixed'>('percent');
  const [percentValue, setPercentValue] = useState('10');
  const [fixedBrl, setFixedBrl] = useState('100,00');
  const [maxUses, setMaxUses] = useState('');
  const [expiresDate, setExpiresDate] = useState('');
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const couponsPage = useVisiblePagination(coupons);

  async function loadCoupons() {
    if (coupons.length === 0) setLoading(true);
    try {
      const res = await apiFetch<{ coupons: CouponItem[] }>('/api/admin/coupons');
      setCoupons(res.coupons);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadCoupons();
  }, []);

  function openNew() {
    setEditingId(null);
    setCode('');
    setDescription('');
    setCampaignSource('Instagram');
    setDiscountType('percent');
    setPercentValue('10');
    setFixedBrl('100,00');
    setMaxUses('');
    setExpiresDate('');
    setActive(true);
    setOpen(true);
  }

  function openEdit(c: CouponItem) {
    setEditingId(c.id);
    setCode(c.code);
    setDescription(c.description ?? '');
    setCampaignSource(c.campaign_source ?? '');
    setDiscountType(c.discount_type);
    if (c.discount_type === 'percent') {
      setPercentValue(String(c.discount_value));
    } else {
      setFixedBrl(formatCentsAsInputBrl(c.discount_value));
    }
    setMaxUses(c.max_uses !== null ? String(c.max_uses) : '');
    setExpiresDate(c.expires_at ? c.expires_at.slice(0, 10) : '');
    setActive(c.active);
    setOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const discountValue =
        discountType === 'percent' ? Number(percentValue) : parseBrlToCents(fixedBrl);
      const expiresAtIso = expiresDate ? `${expiresDate}T23:59:59.999Z` : null;
      const body = {
        code: code.trim().toUpperCase(),
        description: description.trim(),
        campaignSource: campaignSource.trim(),
        discountType,
        discountValue,
        maxUses: maxUses.trim() ? Number(maxUses) : null,
        expiresAt: expiresAtIso,
        active,
      };
      if (editingId) {
        await apiFetch(`/api/admin/coupons/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify(body),
        });
        showToast('Cupom atualizado.', 'success');
      } else {
        await apiFetch('/api/admin/coupons', {
          method: 'POST',
          body: JSON.stringify(body),
        });
        showToast('Cupom criado e pronto para divulgação!', 'success');
      }
      setOpen(false);
      await loadCoupons();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao salvar cupom.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(c: CouponItem) {
    try {
      await apiFetch(`/api/admin/coupons/${c.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !c.active }),
      });
      showToast(!c.active ? `Cupom ${c.code} ativado.` : `Cupom ${c.code} pausado.`, 'info');
      await loadCoupons();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao atualizar cupom.', 'error');
    }
  }

  function handleDelete(c: CouponItem) {
    setConfirmDeleteCoupon(c);
  }

  async function confirmDeleteCouponAction() {
    if (!confirmDeleteCoupon) return;
    const c = confirmDeleteCoupon;
    setConfirmDeleteCoupon(null);
    try {
      await apiFetch(`/api/admin/coupons/${c.id}`, { method: 'DELETE' });
      showToast('Cupom excluído.', 'info');
      await loadCoupons();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao excluir cupom.', 'error');
    }
  }

  function copyInstagramLink(couponCode: string) {
    const url = `${window.location.origin}/checkout?cupom=${encodeURIComponent(couponCode)}`;
    void navigator.clipboard?.writeText(url);
    showToast(`Link copiado com cupom ${couponCode}!`, 'success');
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-[#594E5C] sm:text-sm">
          Crie cupons em % ou R$ para campanhas do Instagram, lançamentos e indicações de ex-alunas.
        </p>
        <Button onClick={openNew}>
          <Plus className="h-4 w-4" />
          Novo cupom
        </Button>
      </div>

      {loading ? (
        <div className="h-36 animate-pulse rounded-2xl border border-[#E8E1D9] bg-white" />
      ) : coupons.length === 0 ? (
        <Card className="py-10 text-center space-y-2.5">
          <Tag className="mx-auto h-7 w-7 text-[#C98C0E]" />
          <p className="text-sm font-medium text-[#433946]">
            Nenhum cupom cadastrado ainda.
          </p>
          <p className="text-xs text-[#665B69]">
            Crie seu primeiro cupom (ex.: ELO10 ou CAMILA100) e copie o link direto para seus Stories.
          </p>
        </Card>
      ) : (
        <>
          <div className="grid gap-3 md:grid-cols-2">
            {couponsPage.visibleItems.map((c) => {
              const isExpired = Boolean(c.expires_at && new Date(c.expires_at).getTime() <= Date.now());
              const isExhausted = c.max_uses !== null && c.used_count >= c.max_uses;
              const discountLabel =
                c.discount_type === 'percent'
                  ? `${c.discount_value}% OFF`
                  : `${formatCurrencyBrl(c.discount_value)} OFF`;
              return (
                <Card key={c.id} className="flex flex-col justify-between gap-3">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-xl border border-[#DFC6E7] bg-[#FAF5FC] px-3 py-1 font-mono text-sm font-bold tracking-wide text-[#3E0049]">
                        <Tag className="h-3.5 w-3.5 text-[#A86F05]" />
                        {c.code}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone="gold">{discountLabel}</Badge>
                        {isExpired ? (
                          <Badge tone="danger">Expirado</Badge>
                        ) : isExhausted ? (
                          <Badge tone="warning">Esgotado</Badge>
                        ) : c.active ? (
                          <Badge tone="success">Ativo</Badge>
                        ) : (
                          <Badge tone="neutral">Pausado</Badge>
                        )}
                      </div>
                    </div>

                    {c.description && <p className="text-xs text-[#433946]">{c.description}</p>}

                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#594E5C]">
                      {c.campaign_source && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#FAF8F5] px-2 py-0.5 font-semibold text-[#3E0049]">
                          <Instagram className="h-3 w-3 text-[#C98C0E]" />
                          {c.campaign_source}
                        </span>
                      )}
                      <span>
                        Usos: <strong>{c.used_count}</strong>
                        {c.max_uses !== null ? ` / ${c.max_uses}` : ' (ilimitado)'}
                      </span>
                      {c.expires_at && (
                        <span>• Válido até {formatDateTimeSp(c.expires_at).date}</span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 border-t border-[#EFEAE4] pt-3">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => copyInstagramLink(c.code)}
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Link c/ cupom
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => openEdit(c)}>
                      <Edit2 className="h-3.5 w-3.5" />
                      Editar
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-xs"
                      onClick={() => void handleToggle(c)}
                    >
                      {c.active ? 'Pausar' : 'Ativar'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="ml-auto text-[#942435]"
                      onClick={() => void handleDelete(c)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
          <LoadMoreFooter
            visibleCount={couponsPage.visibleCount}
            totalCount={couponsPage.totalCount}
            onShowMore={couponsPage.showMore}
            onShowAll={couponsPage.showAll}
            itemLabel="cupons"
          />
        </>
      )}

      <BottomSheet
        open={open}
        onClose={() => setOpen(false)}
        title={editingId ? 'Editar Cupom' : 'Criar Cupom de Desconto'}
        subtitle="Aplicável diretamente no checkout público ou via link ?cupom=CODIGO"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Código do cupom"
              placeholder="Ex.: INSTA10 ou ELO200"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))}
              required
            />
            <Input
              label="Campanha / Origem"
              placeholder="Ex.: Instagram, Ex-alunas"
              value={campaignSource}
              onChange={(e) => setCampaignSource(e.target.value)}
            />
          </div>

          <Input
            label="Descrição interna / chamada"
            placeholder="Ex.: Campanha Stories Maio — 10% de desconto"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />

          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label="Tipo de desconto"
              value={discountType}
              onChange={(e) => setDiscountType(e.target.value as 'percent' | 'fixed')}
            >
              <option value="percent">Porcentagem (%)</option>
              <option value="fixed">Valor fixo (R$)</option>
            </Select>

            {discountType === 'percent' ? (
              <Input
                label="Percentual (%)"
                type="number"
                min={1}
                max={95}
                value={percentValue}
                onChange={(e) => setPercentValue(e.target.value)}
                required
              />
            ) : (
              <Input
                label="Valor do desconto (R$)"
                inputMode="numeric"
                value={fixedBrl}
                onChange={(e) => setFixedBrl(formatCurrencyMask(e.target.value))}
                required
              />
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Limite de usos (opcional)"
              type="number"
              min={1}
              placeholder="Vazio = ilimitado"
              value={maxUses}
              onChange={(e) => setMaxUses(e.target.value)}
            />
            <Input
              label="Validade (opcional)"
              type="date"
              value={expiresDate}
              onChange={(e) => setExpiresDate(e.target.value)}
            />
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-[#1F1722]">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
            />
            <CheckCircle2 className="h-3.5 w-3.5 text-[#1C6445]" />
            Cupom ativo para clientes no checkout
          </label>

          <Button type="submit" fullWidth size="lg" loading={saving}>
            {editingId ? 'Salvar alterações' : 'Criar cupom'}
          </Button>
        </form>
      </BottomSheet>

      <ConfirmDialog
        open={Boolean(confirmDeleteCoupon)}
        onClose={() => setConfirmDeleteCoupon(null)}
        onConfirm={confirmDeleteCouponAction}
        title="Excluir cupom"
        message={
          confirmDeleteCoupon
            ? `Excluir permanentemente o cupom "${confirmDeleteCoupon.code}"?`
            : ''
        }
        confirmLabel="Excluir"
      />
    </div>
  );
}
