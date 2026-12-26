import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Edit2,
  Instagram,
  Plus,
  ShieldCheck,
  Tag,
  Trash2,
} from 'lucide-react';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Input, Select } from '../ui/Input';
import { BottomSheet } from '../ui/BottomSheet';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { PageSkeleton } from '../ui/PageSkeleton';
import { LoadMoreFooter, useVisiblePagination } from '../ui/LoadMoreFooter';
import {
  apiFetch,
  ApiError,
  formatCentsAsInputBrl,
  formatCurrencyBrl,
  formatCurrencyMask,
  formatDateTimeSp,
  parseBrlToCents,
  toSpInputDateAndTime,
} from '../../lib/api';
import { usePageLoading, usePageState } from '../../lib/pageCache';
import { useToast } from '../../context/ToastContext';

type CouponDiscountType = 'percent' | 'fixed' | 'percent_and_fixed';

interface CouponItem {
  id: string;
  code: string;
  description: string;
  campaign_source: string;
  discount_type: CouponDiscountType;
  discount_value: number;
  discount_percent: number;
  discount_fixed_cents: number;
  single_use_per_user: boolean;
  max_uses: number | null;
  used_count: number;
  reserved_count?: number;
  expires_at: string | null;
  active: boolean;
  created_at: string;
}

function formatCouponDiscountLabel(c: CouponItem): string {
  const pct = c.discount_percent || (c.discount_type === 'percent' ? c.discount_value : 0);
  const fixed = c.discount_fixed_cents || (c.discount_type === 'fixed' ? c.discount_value : 0);
  if (c.discount_type === 'percent_and_fixed' || (pct > 0 && fixed > 0)) {
    return `${pct}% + ${formatCurrencyBrl(fixed)} OFF`;
  }
  if (c.discount_type === 'percent') {
    return `${pct}% OFF`;
  }
  return `${formatCurrencyBrl(fixed)} OFF`;
}

export function AdminCouponsPanel() {
  const { showToast } = useToast();
  const [coupons, setCoupons] = usePageState<CouponItem[]>('admin/coupons', 'coupons', []);
  const [loading, setLoading] = usePageLoading('admin/coupons');
  const [confirmDeleteCoupon, setConfirmDeleteCoupon] = useState<CouponItem | null>(null);

  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [campaignSource, setCampaignSource] = useState('Instagram');
  const [discountType, setDiscountType] = useState<CouponDiscountType>('percent');
  const [percentValue, setPercentValue] = useState('10');
  const [fixedBrl, setFixedBrl] = useState('50,00');
  const [maxUses, setMaxUses] = useState('');
  const [expiresDate, setExpiresDate] = useState('');
  const [expiresTime, setExpiresTime] = useState('23:59');
  const [singleUsePerUser, setSingleUsePerUser] = useState(true);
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
    setFixedBrl('50,00');
    setMaxUses('');
    setExpiresDate('');
    setExpiresTime('23:59');
    setSingleUsePerUser(true);
    setActive(true);
    setOpen(true);
  }

  function openEdit(c: CouponItem) {
    setEditingId(c.id);
    setCode(c.code);
    setDescription(c.description ?? '');
    setCampaignSource(c.campaign_source ?? '');
    setDiscountType(c.discount_type);
    const pct = c.discount_percent || (c.discount_type === 'percent' ? c.discount_value : 10);
    const fixed = c.discount_fixed_cents || (c.discount_type === 'fixed' ? c.discount_value : 5000);
    setPercentValue(String(pct || 10));
    setFixedBrl(formatCentsAsInputBrl(fixed || 5000));
    setMaxUses(c.max_uses !== null ? String(c.max_uses) : '');
    if (c.expires_at) {
      const sp = toSpInputDateAndTime(c.expires_at);
      setExpiresDate(sp.date);
      setExpiresTime(sp.time || '23:59');
    } else {
      setExpiresDate('');
      setExpiresTime('23:59');
    }
    setSingleUsePerUser(c.single_use_per_user !== false);
    setActive(c.active);
    setOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const pctNum = discountType === 'fixed' ? 0 : Math.max(0, Math.round(Number(percentValue) || 0));
      const fixedCents = discountType === 'percent' ? 0 : Math.max(0, parseBrlToCents(fixedBrl));
      const discountValue = discountType === 'percent' ? pctNum : fixedCents;
      const safeTime = /^\d{2}:\d{2}$/.test(expiresTime) ? expiresTime : '23:59';
      const expiresAtIso = expiresDate
        ? new Date(`${expiresDate}T${safeTime}:59-03:00`).toISOString()
        : null;

      const body = {
        code: code.trim().toUpperCase(),
        description: description.trim(),
        campaignSource: campaignSource.trim(),
        discountType,
        discountValue,
        discountPercent: pctNum,
        discountFixedCents: fixedCents,
        singleUsePerUser,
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

  const simSampleCents = 100_000; // R$ 1.000,00
  const simPct = discountType === 'fixed' ? 0 : Math.max(0, Math.min(95, Number(percentValue) || 0));
  const simFixed = discountType === 'percent' ? 0 : Math.max(0, parseBrlToCents(fixedBrl));
  const simPctCents = simPct > 0 ? Math.round((simSampleCents * simPct) / 100) : 0;
  const simTotalDiscount = Math.min(simSampleCents - 100, simPctCents + simFixed);
  const simFinalCents = Math.max(100, simSampleCents - simTotalDiscount);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-[#594E5C] sm:text-sm">
          Crie cupons em <strong>%</strong>, <strong>R$ fixo</strong> ou{' '}
          <strong>% + R$ combinados</strong>, com data de validade, limite de usos e trava de uso
          único por cliente.
        </p>
        <Button onClick={openNew}>
          <Plus className="h-4 w-4" />
          Novo cupom
        </Button>
      </div>

      {loading ? (
        <PageSkeleton variant="list" />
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
              const totalActive = c.used_count + (c.reserved_count ?? 0);
              const isExhausted = c.max_uses !== null && totalActive >= c.max_uses;
              const discountLabel = formatCouponDiscountLabel(c);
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
                      {c.single_use_per_user && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#ECF7F1] px-2 py-0.5 font-semibold text-[#1C6445]">
                          <ShieldCheck className="h-3 w-3" />
                          1x por cliente
                        </span>
                      )}
                      <span>
                        Usos: <strong>{c.used_count}</strong>
                        {c.max_uses !== null ? ` / ${c.max_uses}` : ' (ilimitado)'}
                        {(c.reserved_count ?? 0) > 0 && ` (+${c.reserved_count} em andamento)`}
                      </span>
                      {c.expires_at && (
                        <span>• Válido até {formatDateTimeSp(c.expires_at).full}</span>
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
        subtitle="Válido no checkout, links diretos, links de pagamento e renovação."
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
            placeholder="Ex.: Campanha Maio — 10% + R$ 50 de bônus"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />

          <Select
            label="Modelo de desconto"
            value={discountType}
            onChange={(e) => setDiscountType(e.target.value as CouponDiscountType)}
          >
            <option value="percent">Porcentagem (%)</option>
            <option value="fixed">Valor fixo (R$)</option>
            <option value="percent_and_fixed">Porcentagem + Valor fixo (% + R$)</option>
          </Select>

          <div
            className={`grid gap-3 ${discountType === 'percent_and_fixed' ? 'sm:grid-cols-2' : 'grid-cols-1'}`}
          >
            {(discountType === 'percent' || discountType === 'percent_and_fixed') && (
              <Input
                label="Desconto percentual (%)"
                type="number"
                min={1}
                max={95}
                value={percentValue}
                onChange={(e) => setPercentValue(e.target.value)}
                required
              />
            )}
            {(discountType === 'fixed' || discountType === 'percent_and_fixed') && (
              <Input
                label={
                  discountType === 'percent_and_fixed'
                    ? 'Desconto fixo adicional (R$)'
                    : 'Valor fixo de desconto (R$)'
                }
                inputMode="numeric"
                value={fixedBrl}
                onChange={(e) => setFixedBrl(formatCurrencyMask(e.target.value))}
                required
              />
            )}
          </div>

          <div className="rounded-xl border border-[#E6D9C4] bg-[#FFFDF8] px-3 py-2 text-xs text-[#433946]">
            Simulação em <strong>R$ 1.000,00</strong>: desconto de{' '}
            <strong className="text-[#1C6445]">{formatCurrencyBrl(simTotalDiscount)}</strong> →
            cliente paga <strong className="text-[#3E0049]">{formatCurrencyBrl(simFinalCents)}</strong>.
          </div>

          <div className="space-y-2 rounded-xl border border-[#E8E1D9] bg-[#FAF8F5] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-semibold text-[#3E0049]">
                Validade de uso (limite global)
              </label>
              <div className="flex flex-wrap gap-1">
                {[
                  { label: 'Uso único (1)', val: '1' },
                  { label: '10 usos', val: '10' },
                  { label: '50 usos', val: '50' },
                  { label: 'Ilimitado', val: '' },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setMaxUses(preset.val)}
                    className={`rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                      maxUses === preset.val
                        ? 'bg-[#3E0049] text-white'
                        : 'border border-[#DDD3C8] bg-white text-[#433946]'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
            <Input
              label="Quantidade máxima de usos (vazio = ilimitado)"
              type="number"
              min={1}
              placeholder="Vazio = ilimitado"
              value={maxUses}
              onChange={(e) => setMaxUses(e.target.value)}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Data de validade (opcional)"
              type="date"
              value={expiresDate}
              onChange={(e) => setExpiresDate(e.target.value)}
            />
            <Input
              label="Horário limite (Brasília)"
              type="time"
              value={expiresTime}
              onChange={(e) => setExpiresTime(e.target.value)}
              disabled={!expiresDate}
            />
          </div>

          <div className="space-y-2 rounded-xl border border-[#DFD2E3] bg-[#FAF6FB] p-3">
            <label className="flex items-start gap-2 text-xs font-medium text-[#1F1722]">
              <input
                type="checkbox"
                checked={singleUsePerUser}
                onChange={(e) => setSingleUsePerUser(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#3E0049]"
              />
              <span>
                <strong className="flex items-center gap-1 text-[#3E0049]">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#1C6445]" />
                  Uso único por cliente (anti-fraude)
                </strong>
                <span className="mt-0.5 block text-[11px] text-[#594E5C]">
                  Bloqueia o mesmo CPF, e-mail ou conta de usar este cupom mais de 1 vez e impede
                  múltiplos pedidos pendentes paralelos.
                </span>
              </span>
            </label>

            <label className="flex items-center gap-2 pt-1 text-xs font-medium text-[#1F1722]">
              <input
                type="checkbox"
                checked={active}
                onChange={(e) => setActive(e.target.checked)}
                className="h-4 w-4 accent-[#3E0049]"
              />
              <CheckCircle2 className="h-3.5 w-3.5 text-[#1C6445]" />
              Cupom ativo para clientes no checkout
            </label>
          </div>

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
