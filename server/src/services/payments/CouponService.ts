import type { DbExecutor } from '../../db/connection.js';
import { newId } from '../../utils/crypto.js';
import { nowIso } from '../../utils/timezone.js';

export type CouponDiscountType = 'percent' | 'fixed' | 'percent_and_fixed';

export interface CouponRow {
  id: string;
  code: string;
  description: string;
  campaign_source: string;
  discount_type: CouponDiscountType;
  discount_value: number;
  discount_percent: number;
  discount_fixed_cents: number;
  single_use_per_user: number;
  max_uses: number | null;
  used_count: number;
  expires_at: string | null;
  active: number;
}

export interface CouponIdentity {
  userId?: string | null;
  email?: string | null;
  cpf?: string | null;
}

export interface ValidatedCouponResult {
  couponId: string;
  code: string;
  description: string;
  campaignSource: string;
  discountType: CouponDiscountType;
  discountValue: number;
  discountPercent: number;
  discountFixedCents: number;
  percentDiscountCents: number;
  fixedDiscountCents: number;
  singleUsePerUser: boolean;
  originalAmountCents: number;
  discountCents: number;
  finalAmountCents: number;
}

export function normalizeCouponCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
}

export function normalizeIdentityEmail(raw?: string | null): string {
  return (raw ?? '').trim().toLowerCase();
}

export function normalizeIdentityCpf(raw?: string | null): string {
  const digits = (raw ?? '').replace(/\D/g, '');
  return digits.length === 11 ? digits : '';
}

export function resolveCouponComponents(coupon: CouponRow): {
  percent: number;
  fixedCents: number;
} {
  if (coupon.discount_type === 'percent') {
    const pct = Number(coupon.discount_percent || coupon.discount_value || 0);
    return { percent: Math.max(0, Math.min(95, pct)), fixedCents: 0 };
  }
  if (coupon.discount_type === 'fixed') {
    const fixed = Number(coupon.discount_fixed_cents || coupon.discount_value || 0);
    return { percent: 0, fixedCents: Math.max(0, fixed) };
  }
  const pct = Number(coupon.discount_percent || 0);
  const fixed = Number(coupon.discount_fixed_cents || coupon.discount_value || 0);
  return {
    percent: Math.max(0, Math.min(95, pct)),
    fixedCents: Math.max(0, fixed),
  };
}

export function computeCouponDiscount(
  coupon: CouponRow,
  productPriceCents: number,
): {
  percent: number;
  fixedCents: number;
  percentDiscountCents: number;
  fixedDiscountCents: number;
  discountCents: number;
  finalAmountCents: number;
} {
  const { percent, fixedCents } = resolveCouponComponents(coupon);
  const percentDiscountRaw = percent > 0 ? Math.round((productPriceCents * percent) / 100) : 0;
  const fixedDiscountRaw = fixedCents > 0 ? fixedCents : 0;
  const rawDiscount = percentDiscountRaw + fixedDiscountRaw;

  const maxDiscount = Math.max(0, productPriceCents - 100);
  const discountCents = Math.min(Math.max(0, rawDiscount), maxDiscount);
  const finalAmountCents = Math.max(100, productPriceCents - discountCents);

  const percentDiscountCents = Math.min(percentDiscountRaw, discountCents);
  const fixedDiscountCents = Math.max(0, discountCents - percentDiscountCents);

  return {
    percent,
    fixedCents,
    percentDiscountCents,
    fixedDiscountCents,
    discountCents,
    finalAmountCents,
  };
}

function buildIdentityPredicate(identity: CouponIdentity): {
  clauses: string[];
  params: string[];
} {
  const clauses: string[] = [];
  const params: string[] = [];
  const uid = (identity.userId ?? '').trim();
  const email = normalizeIdentityEmail(identity.email);
  const cpf = normalizeIdentityCpf(identity.cpf);

  if (uid) {
    clauses.push('user_id = ?');
    params.push(uid);
  }
  if (email) {
    clauses.push("(customer_email != '' AND LOWER(customer_email) = ?)");
    params.push(email);
  }
  if (cpf) {
    clauses.push("(customer_cpf != '' AND customer_cpf = ?)");
    params.push(cpf);
  }
  return { clauses, params };
}

async function getActiveUsageCount(db: DbExecutor, couponId: string, legacyUsedCount: number): Promise<number> {
  const row = await db.get<{ cnt: number }>(
    "SELECT COUNT(*) AS cnt FROM coupon_redemptions WHERE coupon_id = ? AND status IN ('reserved', 'redeemed')",
    couponId,
  );
  return Math.max(Number(row?.cnt ?? 0), Number(legacyUsedCount ?? 0));
}

async function checkCustomerSingleUseConflict(
  db: DbExecutor,
  coupon: CouponRow,
  identity?: CouponIdentity,
  allowOwnPendingUserId?: string | null,
): Promise<string | null> {
  if (coupon.single_use_per_user === 0 || !identity) return null;
  const { clauses, params } = buildIdentityPredicate(identity);
  if (clauses.length === 0) return null;

  const redeemed = await db.get<{ id: string }>(
    `SELECT id FROM coupon_redemptions
     WHERE coupon_id = ? AND status = 'redeemed' AND (${clauses.join(' OR ')})
     LIMIT 1`,
    coupon.id,
    ...params,
  );
  if (redeemed) {
    return 'Este cupom é de uso único por cliente e já foi utilizado anteriormente.';
  }

  if (allowOwnPendingUserId) {
    const otherReserved = await db.get<{ id: string }>(
      `SELECT id FROM coupon_redemptions
       WHERE coupon_id = ? AND status = 'reserved'
         AND COALESCE(user_id, '') != ?
         AND (${clauses.join(' OR ')})
       LIMIT 1`,
      coupon.id,
      allowOwnPendingUserId,
      ...params,
    );
    if (otherReserved) {
      return 'Já existe um pedido em andamento com este cupom para os seus dados (CPF/e-mail).';
    }
  } else {
    const anyReserved = await db.get<{ id: string }>(
      `SELECT id FROM coupon_redemptions
       WHERE coupon_id = ? AND status = 'reserved' AND (${clauses.join(' OR ')})
       LIMIT 1`,
      coupon.id,
      ...params,
    );
    if (anyReserved) {
      return 'Você já possui um pagamento pendente utilizando este cupom.';
    }
  }

  return null;
}

/**
 * Validates a coupon against active/expiry/max_uses/single-use-per-user rules and computes
 * the discounted total (preserving a 100-cent minimum so online gateways never receive zero/negative totals).
 */
export async function validateAndCalculateCoupon(
  db: DbExecutor,
  rawCode: string,
  productPriceCents: number,
  referenceIso = nowIso(),
  identity?: CouponIdentity,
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

  const singleUseError = await checkCustomerSingleUseConflict(
    db,
    coupon,
    identity,
    identity?.userId ?? null,
  );
  if (singleUseError) {
    return { ok: false, error: singleUseError };
  }

  const activeUses = await getActiveUsageCount(db, coupon.id, coupon.used_count);
  if (coupon.max_uses !== null && activeUses >= Number(coupon.max_uses)) {
    return { ok: false, error: 'Este cupom atingiu o limite de usos.' };
  }

  const calc = computeCouponDiscount(coupon, productPriceCents);

  return {
    ok: true,
    data: {
      couponId: coupon.id,
      code: coupon.code,
      description: coupon.description,
      campaignSource: coupon.campaign_source,
      discountType: coupon.discount_type,
      discountValue: coupon.discount_value,
      discountPercent: calc.percent,
      discountFixedCents: calc.fixedCents,
      percentDiscountCents: calc.percentDiscountCents,
      fixedDiscountCents: calc.fixedDiscountCents,
      singleUsePerUser: coupon.single_use_per_user !== 0,
      originalAmountCents: productPriceCents,
      discountCents: calc.discountCents,
      finalAmountCents: calc.finalAmountCents,
    },
  };
}

/**
 * Step 1 (inside transaction): Atomically locks the coupon row, validates expiry, active state,
 * single-use per user (userId / email / CPF), supersedes any stale unpaid reservation by THIS
 * same userId, checks max_uses against reserved+redeemed, and computes exact discount totals.
 * Follow up with `insertCouponReservationInTx` after inserting the `payments` row.
 */
export async function lockAndPrepareCouponInTx(
  tx: DbExecutor,
  isPostgres: boolean,
  params: {
    rawCode: string;
    productPriceCents: number;
    userId: string;
    customerEmail?: string | null;
    customerCpf?: string | null;
    referenceIso?: string;
  },
): Promise<{ ok: true; data: ValidatedCouponResult } | { ok: false; error: string }> {
  const code = normalizeCouponCode(params.rawCode);
  if (!code) {
    return { ok: false, error: 'Informe um código de cupom.' };
  }

  const now = params.referenceIso ?? nowIso();
  const lockSql = isPostgres
    ? 'SELECT * FROM coupons WHERE code = ? LIMIT 1 FOR UPDATE'
    : 'SELECT * FROM coupons WHERE code = ? LIMIT 1';
  const coupon = await tx.get<CouponRow>(lockSql, code);

  if (!coupon || coupon.active !== 1) {
    return { ok: false, error: 'Cupom inválido ou inativo.' };
  }

  if (coupon.expires_at && coupon.expires_at <= now) {
    return { ok: false, error: 'Este cupom expirou.' };
  }

  const cleanEmail = normalizeIdentityEmail(params.customerEmail);
  const cleanCpf = normalizeIdentityCpf(params.customerCpf);
  const identity: CouponIdentity = {
    userId: params.userId,
    email: cleanEmail,
    cpf: cleanCpf,
  };

  const singleUseErr = await checkCustomerSingleUseConflict(tx, coupon, identity, params.userId);
  if (singleUseErr) {
    return { ok: false, error: singleUseErr };
  }

  // Supersede any prior unpaid pending reservation made by THIS same userId for this coupon
  // so clicking "Voltar" in checkout works cleanly without ever allowing 2 active reservations.
  const ownPending = await tx.all<{ id: string; payment_id: string }>(
    `SELECT id, payment_id FROM coupon_redemptions
     WHERE coupon_id = ? AND user_id = ? AND status = 'reserved'`,
    coupon.id,
    params.userId,
  );
  for (const prev of ownPending) {
    await tx.run(
      `UPDATE payments
       SET status = 'canceled',
           notes = COALESCE(NULLIF(notes, ''), '') || ' | Substituído por nova tentativa de pagamento.',
           updated_at = ?
       WHERE id = ? AND status = 'pending'`,
      now,
      prev.payment_id,
    );
    await tx.run(
      "UPDATE coupon_redemptions SET status = 'released', updated_at = ? WHERE id = ? AND status = 'reserved'",
      now,
      prev.id,
    );
  }

  const activeUses = await getActiveUsageCount(tx, coupon.id, coupon.used_count);
  if (coupon.max_uses !== null && activeUses >= Number(coupon.max_uses)) {
    return { ok: false, error: 'Este cupom atingiu o limite de usos.' };
  }

  const calc = computeCouponDiscount(coupon, params.productPriceCents);

  return {
    ok: true,
    data: {
      couponId: coupon.id,
      code: coupon.code,
      description: coupon.description,
      campaignSource: coupon.campaign_source,
      discountType: coupon.discount_type,
      discountValue: coupon.discount_value,
      discountPercent: calc.percent,
      discountFixedCents: calc.fixedCents,
      percentDiscountCents: calc.percentDiscountCents,
      fixedDiscountCents: calc.fixedDiscountCents,
      singleUsePerUser: coupon.single_use_per_user !== 0,
      originalAmountCents: params.productPriceCents,
      discountCents: calc.discountCents,
      finalAmountCents: calc.finalAmountCents,
    },
  };
}

export async function insertCouponReservationInTx(
  tx: DbExecutor,
  params: {
    couponId: string;
    paymentId: string;
    userId: string;
    customerEmail?: string | null;
    customerCpf?: string | null;
    discountCents: number;
    now?: string;
  },
): Promise<void> {
  const ts = params.now ?? nowIso();
  await tx.run(
    `INSERT INTO coupon_redemptions (
       id, coupon_id, payment_id, user_id, customer_email, customer_cpf,
       discount_cents, status, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 'reserved', ?, ?)`,
    newId(),
    params.couponId,
    params.paymentId,
    params.userId,
    normalizeIdentityEmail(params.customerEmail),
    normalizeIdentityCpf(params.customerCpf),
    params.discountCents,
    ts,
    ts,
  );
}

export async function releaseCouponReservationForPayment(
  tx: DbExecutor,
  paymentId: string,
  now = nowIso(),
): Promise<void> {
  await tx.run(
    "UPDATE coupon_redemptions SET status = 'released', updated_at = ? WHERE payment_id = ? AND status = 'reserved'",
    now,
    paymentId,
  );
}

export async function markCouponRedeemedForPayment(
  tx: DbExecutor,
  payment: {
    id: string;
    coupon_id?: string | null;
    user_id?: string | null;
    discount_cents?: number | null;
  },
  now = nowIso(),
): Promise<void> {
  if (!payment.coupon_id) return;

  const existing = await tx.get<{ id: string; status: string }>(
    'SELECT id, status FROM coupon_redemptions WHERE payment_id = ? LIMIT 1',
    payment.id,
  );

  if (existing) {
    if (existing.status !== 'redeemed') {
      await tx.run(
        "UPDATE coupon_redemptions SET status = 'redeemed', updated_at = ? WHERE id = ?",
        now,
        existing.id,
      );
    }
  } else {
    const userRow = payment.user_id
      ? await tx.get<{ email: string | null; cpf: string | null }>(
          'SELECT email, cpf FROM users WHERE id = ? LIMIT 1',
          payment.user_id,
        )
      : undefined;
    await tx.run(
      `INSERT INTO coupon_redemptions (
         id, coupon_id, payment_id, user_id, customer_email, customer_cpf,
         discount_cents, status, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 'redeemed', ?, ?)`,
      newId(),
      payment.coupon_id,
      payment.id,
      payment.user_id ?? null,
      normalizeIdentityEmail(userRow?.email),
      normalizeIdentityCpf(userRow?.cpf),
      Number(payment.discount_cents ?? 0),
      now,
      now,
    );
  }

  const redeemedRow = await tx.get<{ cnt: number }>(
    "SELECT COUNT(*) AS cnt FROM coupon_redemptions WHERE coupon_id = ? AND status = 'redeemed'",
    payment.coupon_id,
  );
  await tx.run(
    'UPDATE coupons SET used_count = ?, updated_at = ? WHERE id = ?',
    Number(redeemedRow?.cnt ?? 0),
    now,
    payment.coupon_id,
  );
}
