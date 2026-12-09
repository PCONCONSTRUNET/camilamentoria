import { useEffect, useState } from 'react';
import { Tag, X } from 'lucide-react';
import { Button } from '../ui/Button';
import { apiFetch, ApiError, formatCurrencyBrl } from '../../lib/api';
import { useToast } from '../../context/ToastContext';

export interface AppliedCouponInfo {
  code: string;
  description: string;
  originalAmountCents: number;
  discountCents: number;
  finalAmountCents: number;
}

interface CouponInputBoxProps {
  appliedCoupon: AppliedCouponInfo | null;
  onApply: (coupon: AppliedCouponInfo | null) => void;
  productId?: string;
  paymentLinkSlug?: string;
  email?: string;
  cpf?: string;
  initialCode?: string;
}

/**
 * Shared compact coupon selector/validator used across public checkout, payment links,
 * and subscription renewals. Starts collapsed to keep mobile checkouts distraction-free.
 */
export function CouponInputBox({
  appliedCoupon,
  onApply,
  productId,
  paymentLinkSlug,
  email,
  cpf,
  initialCode = '',
}: CouponInputBoxProps) {
  const { showToast } = useToast();
  const [couponInput, setCouponInput] = useState(initialCode.trim().toUpperCase());
  const [open, setOpen] = useState(Boolean(initialCode.trim()));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function validateCode(rawCode: string, silent = false) {
    const clean = rawCode.trim().toUpperCase();
    if (!clean || (!productId && !paymentLinkSlug)) {
      onApply(null);
      setError('');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{ valid: boolean; coupon: AppliedCouponInfo }>(
        '/api/public/coupons/validate',
        {
          method: 'POST',
          body: JSON.stringify({
            code: clean,
            productId: productId || undefined,
            paymentLinkSlug: paymentLinkSlug || undefined,
            email: email?.trim() || undefined,
            cpf: cpf?.trim() || undefined,
          }),
        },
      );
      onApply(res.coupon);
      setCouponInput(res.coupon.code);
      if (!silent) {
        showToast(`Cupom ${res.coupon.code} aplicado!`, 'success');
      }
    } catch (err) {
      onApply(null);
      const msg = err instanceof ApiError ? err.message : 'Cupom inválido.';
      if (!silent) {
        setError(msg);
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const activeCode = appliedCoupon?.code || initialCode;
    if (activeCode.trim() && (productId || paymentLinkSlug)) {
      void validateCode(activeCode, true);
    } else if (!activeCode.trim()) {
      onApply(null);
    }
  }, [productId, paymentLinkSlug]);

  if (appliedCoupon) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-xl border border-[#C5E4D3] bg-[#F4FBF7] px-3 py-1.5 text-xs text-[#17553B]">
        <span className="inline-flex items-center gap-1.5 font-semibold">
          <Tag className="h-3.5 w-3.5 shrink-0" />
          Cupom <strong>{appliedCoupon.code}</strong> aplicado (-
          {formatCurrencyBrl(appliedCoupon.discountCents)})
        </span>
        <button
          type="button"
          onClick={() => {
            onApply(null);
            setCouponInput('');
            setError('');
            setOpen(false);
          }}
          aria-label="Remover cupom"
          className="rounded-md p-1 text-[#594E5C] hover:bg-white hover:text-[#942435]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#3E0049] hover:underline"
      >
        <Tag className="h-3.5 w-3.5 text-[#A86F05]" />
        Possui cupom de desconto?
      </button>
    );
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <input
          type="text"
          placeholder="Digite o código. Ex.: INSTA10"
          value={couponInput}
          onChange={(e) => {
            setCouponInput(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''));
            setError('');
          }}
          className="min-h-[38px] flex-1 rounded-xl border border-[#D8CCDC] bg-white px-3 text-xs font-medium text-[#1F1722] outline-none focus:border-[#3E0049]"
        />
        <Button
          type="button"
          size="sm"
          variant="secondary"
          loading={loading}
          disabled={!couponInput.trim()}
          onClick={() => void validateCode(couponInput, false)}
        >
          Aplicar
        </Button>
      </div>
      {error && <p className="text-[11px] font-medium text-[#942435]">{error}</p>}
    </div>
  );
}
