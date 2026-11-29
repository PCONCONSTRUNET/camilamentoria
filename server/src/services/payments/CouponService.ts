import type { DbExecutor } from '../../db/connection.js';
import { nowIso } from '../../utils/timezone.js';

export interface CouponRow {
  id: string;
  code: string;
  description: string;
  campaign_source: string;
  discount_type: 'percent' | 'fixed';
  discount_value: number;
  max_uses: number | null;
  used_count: number;
  expires_at: string | null;
  active: number;
}

export interface ValidatedCouponResult {
  couponId: string;
  code: string;
  description: string;
  campaignSource: string;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  originalAmountCents: number;
  discountCents: number;
  finalAmountCents: number;
}

export function normalizeCouponCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

/**
 * Validates a coupon against active/expiry/max_uses rules and computes the discounted total
 * (preserving a 100-cent minimum so online payment gateways never receive zero/sub-minimum totals).
 */
export async function validateAndCalculateCoupon(
  db: DbExecutor,
  rawCode: string,
  productPriceCents: number,
  referenceIso = nowIso(),
): Promise<{ ok: true; data: ValidatedCouponResult } | { ok: false; error: string }> {
  const code = normalizeCouponCode(rawCode);
  if (!code) {
    return { ok: false, error: 'Informe um código de cupom.' };
  }

  const coupon = await db.get<CouponRow>(
    'SELECT * FROM coupons WHERE code = ? LIMIT 1',
    code,
  );

  if (!coupon || coupon.active !== 1) {
    return { ok: false, error: 'Cupom inválido ou inativo.' };
  }

  if (coupon.expires_at && coupon.expires_at <= referenceIso) {
    return { ok: false, error: 'Este cupom expirou.' };
  }

  if (coupon.max_uses !== null && Number(coupon.used_count) >= Number(coupon.max_uses)) {
    return { ok: false, error: 'Este cupom atingiu o limite de usos.' };
  }

  const rawDiscount =
    coupon.discount_type === 'percent'
      ? Math.round((productPriceCents * coupon.discount_value) / 100)
      : coupon.discount_value;

  const maxDiscount = Math.max(0, productPriceCents - 100);
  const discountCents = Math.min(Math.max(0, rawDiscount), maxDiscount);
  const finalAmountCents = Math.max(100, productPriceCents - discountCents);

  return {
    ok: true,
    data: {
      couponId: coupon.id,
      code: coupon.code,
      description: coupon.description,
      campaignSource: coupon.campaign_source,
      discountType: coupon.discount_type,
      discountValue: coupon.discount_value,
      originalAmountCents: productPriceCents,
      discountCents,
      finalAmountCents,
    },
  };
}
