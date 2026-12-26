import { Router } from 'express';
import { z } from 'zod';
import type { DbClient } from '../db/connection.js';
import { env } from '../config/env.js';
import {
  createRateLimiter,
  createSession,
  MEMBER_SESSION_COOKIE_NAME,
  setSessionCookie,
} from '../middleware/auth.js';
import {
  createCheckoutToken,
  hashPassword,
  isValidCheckoutToken,
  newId,
  sha256Hex,
  verifyPassword,
} from '../utils/crypto.js';
import { nowIso } from '../utils/timezone.js';
import {
  applyPaymentStatusTransition,
  expireStalePendingPayments,
  isCardUnderReview,
  getGatewayAdapter,
} from '../services/payments/PaymentService.js';
import {
  insertCouponReservationInTx,
  lockAndPrepareCouponInTx,
  releaseCouponReservationForPayment,
  type ValidatedCouponResult,
} from '../services/payments/CouponService.js';
import {
  calculateCardInstallmentOption,
  maxInstallmentsForTotal,
  normalizeCardFeeConfig,
} from '../services/payments/CardFeeService.js';
import { CardNotChargedError, MercadoPagoAdapter } from '../services/payments/MercadoPagoAdapter.js';
import { ensureFreshMercadoPagoToken } from '../services/payments/MercadoPagoOAuthService.js';
import { recordAuditLog } from '../services/audit.js';
import type { GatewayName } from '../services/payments/PaymentGateway.js';

function normalizeCpf(value: string): string {
  return value.replace(/\D/g, '');
}

function isValidCpf(value: string): boolean {
  const digits = normalizeCpf(value);
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i += 1) sum += Number(digits[i]) * (10 - i);
  let check1 = (sum * 10) % 11;
  if (check1 === 10) check1 = 0;
  if (check1 !== Number(digits[9])) return false;
  sum = 0;
  for (let i = 0; i < 10; i += 1) sum += Number(digits[i]) * (11 - i);
  let check2 = (sum * 10) % 11;
  if (check2 === 10) check2 = 0;
  return check2 === Number(digits[10]);
}

const checkoutSchema = z.object({
  productId: z.string().min(1),
  paymentMethod: z.enum(['pix', 'credit_card']),
  installments: z.number().int().min(1).max(12).optional().default(1),
  gateway: z.enum(['efi', 'mercadopago', 'stripe']).optional(),
  couponCode: z.string().max(40).optional(),
  customer: z
    .object({
      fullName: z.string().min(2, 'Informe seu nome completo.'),
      email: z.string().email('E-mail inválido.'),
      cpf: z.string().refine(isValidCpf, 'Informe um CPF válido.'),
      phone: z.string().min(8, 'Informe um telefone/WhatsApp válido.'),
      password: z.string().min(8, 'Crie uma senha com pelo menos 8 caracteres.'),
      lgpdConsent: z.literal(true, {
        errorMap: () => ({ message: 'É necessário aceitar os Termos e Política de Privacidade.' }),
      }),
    })
    .optional(),
});

const paymentLinkCheckoutSchema = z.object({
  paymentMethod: z.enum(['pix', 'credit_card']),
  installments: z.number().int().min(1).max(12).optional().default(1),
  couponCode: z.string().max(40).optional(),
  customer: z.object({
    fullName: z.string().trim().min(2, 'Informe seu nome completo.'),
    cpf: z.string().refine(isValidCpf, 'Informe um CPF válido.'),
    email: z.string().trim().email('E-mail inválido.').optional().or(z.literal('')),
    phone: z.string().trim().max(30).optional().default(''),
  }),
});

const UNDER_REVIEW_MESSAGE =
  'Seu pagamento anterior ainda está em análise. Aguarde a resposta antes de tentar de novo, para não pagar duas vezes.';

/** True when this customer already has a card payment under review for the same purchase. */
async function hasPaymentUnderReview(
  db: DbClient,
  userId: string,
  column: 'product_id' | 'payment_link_id',
  value: string,
): Promise<boolean> {
  const rows = await db.all<{
    payment_method: string;
    provider_payment_id: string | null;
    created_at: string;
  }>(
    `SELECT payment_method, provider_payment_id, created_at FROM payments
     WHERE user_id = ? AND ${column} = ? AND status = 'pending' AND gateway = 'mercadopago'`,
    userId,
    value,
  );
  return rows.some(isCardUnderReview);
}

export function createCheckoutRouter(getDb: () => DbClient): Router {
  const router = Router();
  const checkoutLimiter = createRateLimiter(25, 15 * 60_000);

  router.post('/initiate', checkoutLimiter, async (req, res, next) => {
    try {
      const parsed = checkoutSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados de checkout inválidos.' });
        return;
      }

      const db = getDb();
      const useExistingMember = Boolean(req.user && req.user.role === 'member' && !parsed.data.customer);
      const emailLookup = parsed.data.customer?.email.trim().toLowerCase() ?? '';

      const [product, settings, userLookup] = await Promise.all([
        db.get<{
          id: string;
          slug: string;
          name: string;
          price_cents: number;
          currency: string;
        }>("SELECT * FROM products WHERE id = ? AND status = 'active' LIMIT 1", parsed.data.productId),
        db.get<{
          active_payment_gateway: string;
          card_fee_passthrough_enabled: number;
          card_max_installments: number;
          card_interest_free_installments: number;
          card_fee_rates_json: string;
        }>(
          'SELECT active_payment_gateway, card_fee_passthrough_enabled, card_max_installments, card_interest_free_installments, card_fee_rates_json FROM platform_settings WHERE id = 1',
        ),
        useExistingMember
          ? db.get<{ cpf?: string | null }>('SELECT cpf FROM users WHERE id = ? LIMIT 1', req.user!.id)
          : emailLookup
            ? db.get<{
                id: string;
                role: 'admin' | 'member';
                full_name: string;
                password_hash: string;
                status: string;
              }>('SELECT id, role, full_name, password_hash, status FROM users WHERE email = ? LIMIT 1', emailLookup)
            : Promise.resolve(undefined),
      ]);

      if (!product) {
        res.status(404).json({ error: 'Produto selecionado não está disponível.' });
        return;
      }

      let userId: string;
      let customerName: string;
      let customerEmail: string;
      let customerCpf = '';

      if (useExistingMember) {
        userId = req.user!.id;
        customerName = req.user!.fullName;
        customerEmail = req.user!.email;
        customerCpf = normalizeCpf((userLookup as { cpf?: string | null } | undefined)?.cpf ?? '');
      } else {
        if (!parsed.data.customer) {
          res.status(400).json({ error: 'Preencha seu cadastro para continuar o pagamento.' });
          return;
        }

        const email = emailLookup;
        const existingUser = userLookup as
          | {
              id: string;
              role: 'admin' | 'member';
              full_name: string;
              password_hash: string;
              status: string;
            }
          | undefined;

        const now = nowIso();
        const cleanCpf = normalizeCpf(parsed.data.customer.cpf);
        customerCpf = cleanCpf;
        if (existingUser) {
          if (existingUser.role !== 'member') {
            res.status(403).json({ error: 'Este e-mail pertence à administração.' });
            return;
          }
          const validPass = await verifyPassword(
            parsed.data.customer.password,
            existingUser.password_hash,
          );
          if (!validPass) {
            res.status(409).json({
              error:
                'Este e-mail já possui conta cadastrada. Informe sua senha correta ou faça login primeiro.',
            });
            return;
          }
          userId = existingUser.id;
          customerName = existingUser.full_name;
          customerEmail = email;
          if (existingUser.status === 'canceled') {
            await db.run(
              "UPDATE users SET status = 'pending', updated_at = ? WHERE id = ? AND status = 'canceled'",
              now,
              userId,
            );
          }
          await db.run(
            "UPDATE users SET cpf = ?, updated_at = ? WHERE id = ? AND (cpf IS NULL OR cpf = '')",
            cleanCpf,
            now,
            userId,
          );
        } else {
          userId = newId();
          customerName = parsed.data.customer.fullName.trim();
          customerEmail = email;
          const passwordHash = await hashPassword(parsed.data.customer.password);
          await db.run(
            `INSERT INTO users (
              id, role, full_name, email, cpf, phone, password_hash, status, lgpd_consent_at, created_at, updated_at
            ) VALUES (?, 'member', ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
            userId,
            customerName,
            customerEmail,
            cleanCpf,
            parsed.data.customer.phone.trim(),
            passwordHash,
            now,
            now,
            now,
          );
        }

        const session = await createSession(db, userId, req);
        setSessionCookie(res, session.rawToken, session.expiresAt, 'member');
      }

      const selectedGateway = (parsed.data.gateway ??
        (settings && settings.active_payment_gateway !== 'none'
          ? settings.active_payment_gateway
          : 'mercadopago')) as GatewayName;

      if (selectedGateway === 'mercadopago') {
        await ensureFreshMercadoPagoToken(db).catch(() => null);
      }

      const adapter = getGatewayAdapter(selectedGateway);
      const adapterStatus = adapter.getStatus();

      const cardFeeConfig = normalizeCardFeeConfig(settings);
      if (
        parsed.data.paymentMethod === 'credit_card' &&
        parsed.data.installments > cardFeeConfig.maxInstallments
      ) {
        res.status(400).json({
          error: `Parcelamento no cartão disponível em até ${cardFeeConfig.maxInstallments}x.`,
        });
        return;
      }

      const now = nowIso();
      await expireStalePendingPayments(db);
      if (await hasPaymentUnderReview(db, userId, 'product_id', product.id)) {
        res.status(409).json({ error: UNDER_REVIEW_MESSAGE });
        return;
      }

      const paymentId = newId();
      const rawCouponCode = parsed.data.couponCode?.trim() || '';

      type PreparedCheckoutTx =
        | { ok: false; error: string }
        | {
            ok: true;
            finalAmountCents: number;
            baseAmountCents: number;
            selectedInstallments: number;
            cardFeeCents: number;
            cardFeeRatePercent: number;
            installmentAmountCents: number;
            appliedCouponId: string | null;
            appliedCouponCode: string | null;
            discountCents: number;
            originalAmountCents: number | null;
            providerPaymentId: string;
          };

      const txRes: PreparedCheckoutTx = await db.transaction(async (tx) => {
        let subtotalCents = product.price_cents;
        let originalAmountCents: number | null = null;
        let discountCents = 0;
        let appliedCouponId: string | null = null;
        let appliedCouponCode: string | null = null;
        let couponData: ValidatedCouponResult | null = null;

        if (rawCouponCode) {
          const couponRes = await lockAndPrepareCouponInTx(tx, db.kind === 'postgres', {
            rawCode: rawCouponCode,
            productPriceCents: product.price_cents,
            userId,
            customerEmail,
            customerCpf,
            referenceIso: now,
          });
          if (!couponRes.ok) {
            return { ok: false, error: couponRes.error };
          }
          couponData = couponRes.data;
          appliedCouponId = couponData.couponId;
          appliedCouponCode = couponData.code;
          discountCents = couponData.discountCents;
          originalAmountCents = couponData.originalAmountCents;
          subtotalCents = couponData.finalAmountCents;
        }

        const cardCharge =
          parsed.data.paymentMethod === 'credit_card'
            ? calculateCardInstallmentOption(subtotalCents, parsed.data.installments, cardFeeConfig)
            : null;
        const finalAmountCents = cardCharge ? cardCharge.totalAmountCents : subtotalCents;
        const baseAmountCents = subtotalCents;
        const selectedInstallments = cardCharge ? cardCharge.installments : 1;
        const cardFeeCents = cardCharge ? cardCharge.feeCents : 0;
        const cardFeeRatePercent = cardCharge ? cardCharge.feeRatePercent : 0;
        const installmentAmountCents = cardCharge ? cardCharge.installmentAmountCents : subtotalCents;
        const initialProviderPaymentId = `pending-${selectedGateway}-${paymentId.slice(0, 12)}`;

        await tx.run(
          `INSERT INTO payments (
            id, user_id, product_id, amount_cents, base_amount_cents, installments,
            card_fee_cents, card_fee_rate_percent, currency, gateway, payment_method,
            provider_payment_id, status, coupon_id, coupon_code, discount_cents, original_amount_cents,
            notes, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?)`,
          paymentId,
          userId,
          product.id,
          finalAmountCents,
          baseAmountCents,
          selectedInstallments,
          cardFeeCents,
          cardFeeRatePercent,
          product.currency,
          selectedGateway,
          parsed.data.paymentMethod,
          initialProviderPaymentId,
          appliedCouponId,
          appliedCouponCode,
          discountCents,
          originalAmountCents,
          adapterStatus.configured
            ? `Iniciando checkout via ${selectedGateway}`
            : `Gateway ${selectedGateway} aguardando configuração de credenciais`,
          now,
          now,
        );

        if (couponData) {
          await insertCouponReservationInTx(tx, {
            couponId: couponData.couponId,
            paymentId,
            userId,
            customerEmail,
            customerCpf,
            discountCents: couponData.discountCents,
            now,
          });
        }

        return {
          ok: true,
          finalAmountCents,
          baseAmountCents,
          selectedInstallments,
          cardFeeCents,
          cardFeeRatePercent,
          installmentAmountCents,
          appliedCouponId,
          appliedCouponCode,
          discountCents,
          originalAmountCents,
          providerPaymentId: initialProviderPaymentId,
        };
      });

      if (!txRes.ok) {
        res.status(400).json({ error: txRes.error });
        return;
      }

      const {
        finalAmountCents,
        baseAmountCents,
        selectedInstallments,
        cardFeeCents,
        cardFeeRatePercent,
        installmentAmountCents,
        appliedCouponCode,
        discountCents,
        originalAmountCents,
        providerPaymentId,
      } = txRes;

      if (adapterStatus.configured) {
        let gatewayResult;
        try {
          gatewayResult = await adapter.createCheckout({
            paymentId,
            amountCents: finalAmountCents,
            currency: product.currency,
            productName: product.name,
            customerName,
            customerEmail,
            customerCpf,
            paymentMethod: parsed.data.paymentMethod,
            installments: selectedInstallments,
            maxInstallments: maxInstallmentsForTotal(cardFeeConfig, selectedInstallments),
            successUrl: `${env.appUrl}/checkout/${product.slug}?paymentId=${paymentId}&status=retorno`,
            cancelUrl: `${env.appUrl}/checkout/${product.slug}?paymentId=${paymentId}&status=cancelado`,
          });
        } catch (gatewayErr) {
          await db.transaction(async (tx) => {
            await tx.run(
              "UPDATE payments SET status = 'canceled', updated_at = ? WHERE id = ? AND status = 'pending'",
              nowIso(),
              paymentId,
            );
            await releaseCouponReservationForPayment(tx, paymentId, nowIso());
          });
          throw gatewayErr;
        }

        await db.run(
          `UPDATE payments
           SET provider_payment_id = ?, checkout_url = ?, pix_copy_paste = ?, pix_qr_code = ?,
               notes = '', updated_at = ?
           WHERE id = ?`,
          gatewayResult.providerPaymentId,
          gatewayResult.checkoutUrl ?? null,
          gatewayResult.pixCopyPaste ?? null,
          gatewayResult.pixQrCode ?? null,
          nowIso(),
          paymentId,
        );

        if (gatewayResult.status !== 'pending') {
          await applyPaymentStatusTransition({
            db,
            paymentId,
            provider: selectedGateway,
            providerPaymentId: gatewayResult.providerPaymentId,
            eventId: `init:${gatewayResult.providerPaymentId}:${gatewayResult.status}`,
            eventType: `${selectedGateway}.checkout_init`,
            rawPayload: JSON.stringify(gatewayResult),
            targetStatus: gatewayResult.status,
            actorId: userId,
            actorRole: 'member',
            ipAddress: req.ip,
          });
        }

        await recordAuditLog(db, {
          actorId: userId,
          actorRole: 'member',
          action: 'checkout.initiated',
          entityType: 'payment',
          entityId: paymentId,
          summary: `Novo pedido iniciado (${parsed.data.paymentMethod.toUpperCase()}${parsed.data.paymentMethod === 'credit_card' ? ` ${selectedInstallments}x` : ''}): ${customerName} — ${product.name}${appliedCouponCode ? ` (Cupom ${appliedCouponCode})` : ''}`,
          ipAddress: req.ip,
        });

        res.status(201).json({
          payment: {
            id: paymentId,
            providerPaymentId: gatewayResult.providerPaymentId,
            status: gatewayResult.status,
            gateway: selectedGateway,
            paymentMethod: parsed.data.paymentMethod,
            amountCents: finalAmountCents,
            baseAmountCents,
            installments: selectedInstallments,
            installmentAmountCents,
            cardFeeCents,
            cardFeeRatePercent,
            originalAmountCents,
            discountCents,
            couponCode: appliedCouponCode,
            checkoutUrl: gatewayResult.checkoutUrl ?? null,
            pixCopyPaste: gatewayResult.pixCopyPaste ?? null,
            pixQrCode: gatewayResult.pixQrCode ?? null,
          },
          gatewayConfigured: true,
          mode: adapterStatus.mode,
        });
        return;
      }

      await recordAuditLog(db, {
        actorId: userId,
        actorRole: 'member',
        action: 'checkout.initiated',
        entityType: 'payment',
        entityId: paymentId,
        summary: `Novo pedido pendente (${parsed.data.paymentMethod.toUpperCase()}${parsed.data.paymentMethod === 'credit_card' ? ` ${selectedInstallments}x` : ''}): ${customerName} — ${product.name}${appliedCouponCode ? ` (Cupom ${appliedCouponCode})` : ''}`,
        ipAddress: req.ip,
      });

      res.status(201).json({
        payment: {
          id: paymentId,
          providerPaymentId,
          status: 'pending',
          gateway: selectedGateway,
          paymentMethod: parsed.data.paymentMethod,
          amountCents: finalAmountCents,
          baseAmountCents,
          installments: selectedInstallments,
          installmentAmountCents,
          cardFeeCents,
          cardFeeRatePercent,
          originalAmountCents,
          discountCents,
          couponCode: appliedCouponCode,
          checkoutUrl: null,
          pixCopyPaste: null,
          pixQrCode: null,
        },
        gatewayConfigured: false,
        mode: env.isProd ? 'awaiting_configuration' : 'dev_sandbox',
        missingEnvVars: adapterStatus.missingEnvVars,
        message: env.isProd
          ? 'Gateway de pagamento automático ainda não configurado. Seu pedido foi registrado e será liberado após confirmação.'
          : 'Modo desenvolvimento: as credenciais reais do gateway ainda não foram configuradas no .env. Utilize o simulador seguro de webhook de desenvolvimento para validar a liberação automática.',
      });
    } catch (err) {
      next(err);
    }
  });

  let debitCache: { until: number; methods: Array<{ id: string; name: string }> } | null = null;

  router.get('/debit-methods', async (_req, res) => {
    if (!debitCache || debitCache.until < Date.now()) {
      try {
        await ensureFreshMercadoPagoToken(getDb()).catch(() => null);
        const mpAdapter = getGatewayAdapter('mercadopago') as MercadoPagoAdapter;
        debitCache = {
          until: Date.now() + 10 * 60_000,
          methods: await mpAdapter.listActiveDebitMethods(),
        };
      } catch (err) {
        console.error('[MP CARD] Débito indisponível', err);
        res.json({ methods: [] }); // Debit simply is not offered
        return;
      }
    }
    res.json({ methods: debitCache.methods });
  });

  const transparentCardSchema = z.object({
    paymentId: z.string().min(1),
    token: z.string().min(8, 'Token do cartão inválido.'),
    paymentMethodId: z.string().min(1),
    issuerIds: z.array(z.string().max(40)).max(3).optional(),
    installments: z.number().int().min(1).max(12).default(1),
    payerEmail: z.string().email().optional(),
    payerCpf: z.string().optional(),
    deviceId: z.string().max(200).optional(),
    debit: z.boolean().optional().default(false),
    /** Total shown to the customer, so a price or fee change never charges something else. */
    expectedAmountCents: z.number().int().positive().optional(),
  });

  router.post('/mercadopago-card', checkoutLimiter, async (req, res, next) => {
    try {
      const parsed = transparentCardSchema.safeParse(req.body);
      const hasOrderToken =
        parsed.success &&
        isValidCheckoutToken(parsed.data.paymentId, req.headers['x-checkout-token']);
      if (!req.user && !hasOrderToken) {
        res.status(401).json({ error: 'Sessão de checkout expirada. Recarregue a página.' });
        return;
      }
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados do cartão inválidos.' });
        return;
      }

      const db = getDb();
      const [payment, settings] = await Promise.all([
        db.get<{
          id: string;
          user_id: string;
          product_id: string;
          amount_cents: number;
          base_amount_cents: number | null;
          status: string;
          provider_payment_id: string | null;
          product_name: string;
          full_name: string;
          email: string;
          cpf: string | null;
        }>(
          `SELECT p.id, p.user_id, p.product_id, p.amount_cents, p.base_amount_cents, p.status,
                  p.provider_payment_id,
                  COALESCE(NULLIF(p.custom_title, ''), pr.name) AS product_name, u.full_name, u.email, u.cpf
           FROM payments p
           JOIN products pr ON pr.id = p.product_id
           JOIN users u ON u.id = p.user_id
           WHERE p.id = ? AND (p.user_id = ? OR ? = 1)
           LIMIT 1`,
          parsed.data.paymentId,
          req.user?.id ?? '',
          hasOrderToken ? 1 : 0,
        ),
        db.get<{
          card_fee_passthrough_enabled: number;
          card_max_installments: number;
          card_interest_free_installments: number;
          card_fee_rates_json: string;
        }>(
          'SELECT card_fee_passthrough_enabled, card_max_installments, card_interest_free_installments, card_fee_rates_json FROM platform_settings WHERE id = 1',
        ),
      ]);

      if (!payment) {
        res.status(404).json({ error: 'Pedido não encontrado.' });
        return;
      }
      if (payment.status === 'approved') {
        res.json({ status: 'approved', accessUnlocked: true });
        return;
      }
      if (payment.status !== 'pending') {
        res.status(409).json({ error: 'Este pedido já foi cancelado ou expirado. Inicie um novo pagamento.' });
        return;
      }

      if (parsed.data.debit && parsed.data.installments !== 1) {
        res.status(400).json({ error: 'Cartão de débito é sempre à vista.' });
        return;
      }

      const cardFeeConfig = normalizeCardFeeConfig(settings);
      if (parsed.data.installments > cardFeeConfig.maxInstallments) {
        res.status(400).json({
          error: `Parcelamento no cartão disponível em até ${cardFeeConfig.maxInstallments}x.`,
        });
        return;
      }

      const baseAmountCents = payment.base_amount_cents ?? payment.amount_cents;
      const cardCharge = calculateCardInstallmentOption(
        baseAmountCents,
        parsed.data.installments,
        cardFeeConfig,
      );

      if (
        parsed.data.expectedAmountCents !== undefined &&
        parsed.data.expectedAmountCents !== cardCharge.totalAmountCents
      ) {
        res.status(409).json({
          error: 'O valor foi atualizado. Recarregue a página para conferir antes de pagar.',
        });
        return;
      }

      await ensureFreshMercadoPagoToken(db).catch(() => null);
      const mpAdapter = getGatewayAdapter('mercadopago') as MercadoPagoAdapter;

      // Never charge twice: a previous attempt may be under review, or approved without us knowing
      const previousId = payment.provider_payment_id ?? '';
      let previous: Awaited<ReturnType<MercadoPagoAdapter['fetchPaymentDetails']>> = null;
      if (/^\d+$/.test(previousId)) {
        try {
          previous = await mpAdapter.fetchPaymentDetails(previousId);
        } catch {
          res.status(503).json({
            error: 'Não foi possível conferir a tentativa anterior. Aguarde um instante e tente de novo.',
          });
          return;
        }
      } else {
        previous = await mpAdapter.findLatestPaymentByExternalReference(payment.id).catch(() => null);
      }
      if (previous?.status === 'approved') {
        await applyPaymentStatusTransition({
          db,
          paymentId: payment.id,
          provider: 'mercadopago',
          providerPaymentId: previous.providerPaymentId,
          eventId: `card:${previous.providerPaymentId}:approved`,
          eventType: 'mercadopago.transparent_card',
          targetStatus: 'approved',
          actorId: payment.user_id,
          actorRole: 'member',
          ipAddress: req.ip,
        });
        res.json({ status: 'approved', accessUnlocked: true });
        return;
      }
      if (previous?.status === 'pending') {
        res.status(409).json({
          error: UNDER_REVIEW_MESSAGE,
        });
        return;
      }

      const result = await mpAdapter.createTransparentCardPayment({
        paymentId: payment.id,
        amountCents: cardCharge.totalAmountCents,
        productName: payment.product_name,
        token: parsed.data.token,
        paymentMethodId: parsed.data.paymentMethodId,
        issuerIds: parsed.data.issuerIds,
        installments: cardCharge.installments,
        customerName: payment.full_name,
        customerEmail: parsed.data.payerEmail ?? payment.email,
        customerCpf: parsed.data.payerCpf ?? payment.cpf ?? undefined,
        deviceId: parsed.data.deviceId,
        debit: parsed.data.debit,
      }).catch(async (err: unknown) => {
        if (err instanceof CardNotChargedError) {
          await db.run(
            'UPDATE payments SET notes = ?, updated_at = ? WHERE id = ?',
            `Cartão não aceito pelo Mercado Pago (${parsed.data.paymentMethodId}) — ${err.detail}`,
            nowIso(),
            payment.id,
          );
        }
        throw err;
      });
      const refused = result.status === 'refused';
      const refusalNote = refused ? `Cartão recusado (${result.statusDetail ?? 'sem detalhe'}).` : '';

      await db.run(
        `UPDATE payments
         SET amount_cents = ?, base_amount_cents = ?, installments = ?,
             card_fee_cents = ?, card_fee_rate_percent = ?,
             provider_payment_id = ?, card_brand = ?, card_last4 = ?,
             notes = CASE WHEN ? = '' THEN notes ELSE ? END, updated_at = ?
         WHERE id = ?`,
        cardCharge.totalAmountCents,
        baseAmountCents,
        cardCharge.installments,
        cardCharge.feeCents,
        cardCharge.feeRatePercent,
        // A declined attempt leaves the order open for another card
        refused ? `pending-mercadopago-${payment.id.slice(0, 12)}` : result.providerPaymentId,
        result.cardBrand ?? null,
        result.cardLast4 ?? null,
        refusalNote,
        refusalNote,
        nowIso(),
        payment.id,
      );

      if (result.status !== 'pending' && !refused) {
        await applyPaymentStatusTransition({
          db,
          paymentId: payment.id,
          provider: 'mercadopago',
          providerPaymentId: result.providerPaymentId,
          eventId: `card:${result.providerPaymentId}:${result.status}`,
          eventType: 'mercadopago.transparent_card',
          rawPayload: JSON.stringify(result),
          targetStatus: result.status,
          actorId: payment.user_id,
          actorRole: 'member',
          ipAddress: req.ip,
        });
      }

      res.json({
        status: result.status,
        statusDetail: result.statusDetail,
        challenge: result.challenge ?? null,
        accessUnlocked: result.status === 'approved',
        amountCents: cardCharge.totalAmountCents,
        baseAmountCents,
        installments: cardCharge.installments,
        installmentAmountCents: cardCharge.installmentAmountCents,
        cardFeeCents: cardCharge.feeCents,
        cardFeeRatePercent: cardCharge.feeRatePercent,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/status/:paymentId', async (req, res, next) => {
    try {
      const hasOrderToken = isValidCheckoutToken(
        req.params.paymentId,
        req.headers['x-checkout-token'],
      );
      if (!req.user && !hasOrderToken) {
        res.status(401).json({ error: 'Autenticação necessária para consultar o pagamento.' });
        return;
      }

      const db = getDb();
      const loadStatusRow = () =>
        db.get<Record<string, unknown>>(
          `SELECT p.id, p.status, p.gateway, p.payment_method, p.provider_payment_id, p.created_at,
                  p.amount_cents, p.base_amount_cents, p.installments, p.card_fee_cents,
                  p.card_fee_rate_percent, p.paid_at, p.checkout_url, p.pix_copy_paste,
                  p.pix_qr_code AS "pixQrCode",
                  COALESCE(NULLIF(p.custom_title, ''), pr.name) AS product_name,
                  p.payment_link_id,
                  e.id AS enrollment_id, e.expires_at
           FROM payments p
           JOIN products pr ON pr.id = p.product_id
           LEFT JOIN enrollments e ON e.payment_id = p.id AND e.status = 'active'
           WHERE p.id = ? AND (p.user_id = ? OR ? = 1)
           LIMIT 1`,
          req.params.paymentId,
          req.user?.id ?? '',
          hasOrderToken || req.user?.role === 'admin' ? 1 : 0,
        );

      let row = await loadStatusRow();
      if (!row) {
        res.status(404).json({ error: 'Pagamento não encontrado.' });
        return;
      }

      if (
        row.status === 'pending' &&
        row.gateway === 'mercadopago'
      ) {
        await ensureFreshMercadoPagoToken(db).catch(() => null);
      }

      if (
        row.status === 'pending' &&
        row.gateway === 'mercadopago' &&
        env.mercadoPagoAccessToken
      ) {
        const mpAdapter = getGatewayAdapter('mercadopago') as MercadoPagoAdapter;
        const provId = String(row.provider_payment_id ?? '');
        const mpDetails = /^\d+$/.test(provId)
          ? await mpAdapter.fetchPaymentDetails(provId).catch(() => null)
          : await mpAdapter.findLatestPaymentByExternalReference(String(row.id)).catch(() => null);

        if (mpDetails && mpDetails.status !== 'pending') {
          await applyPaymentStatusTransition({
            db,
            paymentId: String(row.id),
            provider: 'mercadopago',
            providerPaymentId: mpDetails.providerPaymentId,
            eventId: `poll:${mpDetails.providerPaymentId}:${mpDetails.status}`,
            eventType: 'mercadopago.poll_sync',
            rawPayload: JSON.stringify(mpDetails),
            targetStatus: mpDetails.status,
            actorRole: 'poll:mercadopago',
            ipAddress: req.ip,
          });
          row = await loadStatusRow();
        }
      }

      if (row?.status === 'pending') {
        const expired = await expireStalePendingPayments(db);
        if (expired > 0) {
          row = await loadStatusRow();
        }
      }

      res.json({
        payment: row,
        accessUnlocked: Boolean(row?.enrollment_id),
        underReview:
          row?.status === 'pending' &&
          isCardUnderReview(row as unknown as Parameters<typeof isCardUnderReview>[0]),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/payment-links/:slug/initiate', checkoutLimiter, async (req, res, next) => {
    try {
      const parsed = paymentLinkCheckoutSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados de pagamento inválidos.' });
        return;
      }

      const db = getDb();
      const slug = String(req.params.slug || '').trim().toLowerCase();

      const [link, settings] = await Promise.all([
        db.get<{
          id: string;
          slug: string;
          title: string;
          description: string;
          amount_cents: number;
          product_id: string | null;
          allow_pix: number;
          allow_card: number;
          active: number;
        }>('SELECT * FROM payment_links WHERE LOWER(slug) = ? AND active = 1 LIMIT 1', slug),
        db.get<{
          active_payment_gateway: string;
          card_fee_passthrough_enabled: number;
          card_max_installments: number;
          card_interest_free_installments: number;
          card_fee_rates_json: string;
        }>(
          'SELECT active_payment_gateway, card_fee_passthrough_enabled, card_max_installments, card_interest_free_installments, card_fee_rates_json FROM platform_settings WHERE id = 1',
        ),
      ]);

      if (!link) {
        res.status(404).json({ error: 'Link de pagamento não encontrado ou encerrado.' });
        return;
      }
      if (parsed.data.paymentMethod === 'pix' && link.allow_pix !== 1) {
        res.status(400).json({ error: 'Este link aceita apenas pagamento por Cartão de Crédito.' });
        return;
      }
      if (parsed.data.paymentMethod === 'credit_card' && link.allow_card !== 1) {
        res.status(400).json({ error: 'Este link aceita apenas pagamento via Pix.' });
        return;
      }

      const cleanCpf = normalizeCpf(parsed.data.customer.cpf);
      const cleanName = parsed.data.customer.fullName.trim();
      const rawEmail = (parsed.data.customer.email ?? '').trim().toLowerCase();
      const cleanPhone = (parsed.data.customer.phone ?? '').trim();
      const now = nowIso();

      let userId = '';
      let customerEmail = rawEmail;
      let isNewAccount = false;

      const existingByEmail = rawEmail
        ? await db.get<{ id: string; role: string; cpf: string }>(
            'SELECT id, role, cpf FROM users WHERE email = ? LIMIT 1',
            rawEmail,
          )
        : undefined;

      if (existingByEmail) {
        if (existingByEmail.role !== 'member') {
          res.status(403).json({ error: 'Este e-mail pertence à administração.' });
          return;
        }
        userId = existingByEmail.id;
        if (!existingByEmail.cpf) {
          await db.run('UPDATE users SET cpf = ?, updated_at = ? WHERE id = ?', cleanCpf, now, userId);
        }
      } else {
        const existingByCpf = await db.get<{ id: string; email: string }>(
          "SELECT id, email FROM users WHERE role = 'member' AND cpf = ? LIMIT 1",
          cleanCpf,
        );
        if (existingByCpf) {
          userId = existingByCpf.id;
          customerEmail = rawEmail || existingByCpf.email;
        } else {
          userId = newId();
          isNewAccount = true;
          customerEmail =
            rawEmail || `pagador+${cleanCpf.slice(-4)}.${userId.slice(0, 6)}@mentoriaelo.com.br`;
          const randomPasswordHash = await hashPassword(newId() + newId());
          await db.run(
            `INSERT INTO users (
              id, role, full_name, email, cpf, phone, password_hash, status, lgpd_consent_at, created_at, updated_at
            ) VALUES (?, 'member', ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
            userId,
            cleanName,
            customerEmail,
            cleanCpf,
            cleanPhone,
            randomPasswordHash,
            now,
            now,
            now,
          );
        }
      }

      if (isNewAccount) {
        const session = await createSession(db, userId, req);
        setSessionCookie(res, session.rawToken, session.expiresAt, 'member');
      } else {
        // Typing someone's e-mail/CPF proves nothing: never open a session for an existing account.
        // Unpaid accounts may have been pre-created by a third party through a public link, so drop
        // their other sessions before this purchase activates them (the payer's own is kept).
        const cookies = req.cookies as Record<string, string | undefined> | undefined;
        await db.run(
          `UPDATE sessions SET revoked_at = ?
           WHERE user_id = ? AND revoked_at IS NULL AND token_hash != ?
             AND EXISTS (
               SELECT 1 FROM users u
               WHERE u.id = sessions.user_id AND u.status IN ('pending', 'canceled')
             )`,
          now,
          userId,
          sha256Hex(cookies?.[MEMBER_SESSION_COOKIE_NAME] ?? ''),
        );
      }

      const selectedGateway = (settings && settings.active_payment_gateway !== 'none'
        ? settings.active_payment_gateway
        : 'mercadopago') as GatewayName;

      if (selectedGateway === 'mercadopago') {
        await ensureFreshMercadoPagoToken(db).catch(() => null);
      }

      const adapter = getGatewayAdapter(selectedGateway);
      const adapterStatus = adapter.getStatus();
      const cardFeeConfig = normalizeCardFeeConfig(settings);

      if (
        parsed.data.paymentMethod === 'credit_card' &&
        parsed.data.installments > cardFeeConfig.maxInstallments
      ) {
        res.status(400).json({
          error: `Parcelamento no cartão disponível em até ${cardFeeConfig.maxInstallments}x.`,
        });
        return;
      }

      await expireStalePendingPayments(db);
      if (await hasPaymentUnderReview(db, userId, 'payment_link_id', link.id)) {
        res.status(409).json({ error: UNDER_REVIEW_MESSAGE });
        return;
      }
      const paymentId = newId();
      const productIdForRow = link.product_id || 'custom-link-avulso';
      const rawCouponCode = parsed.data.couponCode?.trim() || '';

      type PreparedLinkTx =
        | { ok: false; error: string }
        | {
            ok: true;
            finalAmountCents: number;
            baseAmountCents: number;
            selectedInstallments: number;
            cardFeeCents: number;
            cardFeeRatePercent: number;
            installmentAmountCents: number;
            appliedCouponCode: string | null;
            discountCents: number;
            originalAmountCents: number | null;
            providerPaymentId: string;
          };

      const txRes: PreparedLinkTx = await db.transaction(async (tx) => {
        let subtotalCents = link.amount_cents;
        let originalAmountCents: number | null = null;
        let discountCents = 0;
        let appliedCouponId: string | null = null;
        let appliedCouponCode: string | null = null;
        let couponData: ValidatedCouponResult | null = null;

        if (rawCouponCode) {
          const couponRes = await lockAndPrepareCouponInTx(tx, db.kind === 'postgres', {
            rawCode: rawCouponCode,
            productPriceCents: link.amount_cents,
            userId,
            customerEmail,
            customerCpf: cleanCpf,
            referenceIso: now,
          });
          if (!couponRes.ok) {
            return { ok: false, error: couponRes.error };
          }
          couponData = couponRes.data;
          appliedCouponId = couponData.couponId;
          appliedCouponCode = couponData.code;
          discountCents = couponData.discountCents;
          originalAmountCents = couponData.originalAmountCents;
          subtotalCents = couponData.finalAmountCents;
        }

        const cardCharge =
          parsed.data.paymentMethod === 'credit_card'
            ? calculateCardInstallmentOption(subtotalCents, parsed.data.installments, cardFeeConfig)
            : null;
        const finalAmountCents = cardCharge ? cardCharge.totalAmountCents : subtotalCents;
        const baseAmountCents = subtotalCents;
        const selectedInstallments = cardCharge ? cardCharge.installments : 1;
        const cardFeeCents = cardCharge ? cardCharge.feeCents : 0;
        const cardFeeRatePercent = cardCharge ? cardCharge.feeRatePercent : 0;
        const installmentAmountCents = cardCharge ? cardCharge.installmentAmountCents : subtotalCents;
        const initialProviderPaymentId = `pending-${selectedGateway}-${paymentId.slice(0, 12)}`;

        await tx.run(
          `INSERT INTO payments (
            id, user_id, product_id, payment_link_id, custom_title,
            amount_cents, base_amount_cents, installments, card_fee_cents, card_fee_rate_percent,
            currency, gateway, payment_method, provider_payment_id, status,
            coupon_id, coupon_code, discount_cents, original_amount_cents,
            notes, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'BRL', ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?)`,
          paymentId,
          userId,
          productIdForRow,
          link.id,
          link.title,
          finalAmountCents,
          baseAmountCents,
          selectedInstallments,
          cardFeeCents,
          cardFeeRatePercent,
          selectedGateway,
          parsed.data.paymentMethod,
          initialProviderPaymentId,
          appliedCouponId,
          appliedCouponCode,
          discountCents,
          originalAmountCents,
          `Link de pagamento: ${link.title}`,
          now,
          now,
        );

        if (couponData) {
          await insertCouponReservationInTx(tx, {
            couponId: couponData.couponId,
            paymentId,
            userId,
            customerEmail,
            customerCpf: cleanCpf,
            discountCents: couponData.discountCents,
            now,
          });
        }

        return {
          ok: true,
          finalAmountCents,
          baseAmountCents,
          selectedInstallments,
          cardFeeCents,
          cardFeeRatePercent,
          installmentAmountCents,
          appliedCouponCode,
          discountCents,
          originalAmountCents,
          providerPaymentId: initialProviderPaymentId,
        };
      });

      if (!txRes.ok) {
        res.status(400).json({ error: txRes.error });
        return;
      }

      const {
        finalAmountCents,
        baseAmountCents,
        selectedInstallments,
        cardFeeCents,
        cardFeeRatePercent,
        installmentAmountCents,
        appliedCouponCode,
        discountCents,
        originalAmountCents,
        providerPaymentId,
      } = txRes;

      if (adapterStatus.configured) {
        let gatewayResult;
        try {
          gatewayResult = await adapter.createCheckout({
            paymentId,
            amountCents: finalAmountCents,
            currency: 'BRL',
            productName: link.title,
            customerName: cleanName,
            customerEmail,
            customerCpf: cleanCpf,
            paymentMethod: parsed.data.paymentMethod,
            installments: selectedInstallments,
            maxInstallments: maxInstallmentsForTotal(cardFeeConfig, selectedInstallments),
            successUrl: `${env.appUrl}/pagar/${link.slug}?paymentId=${paymentId}&status=retorno`,
            cancelUrl: `${env.appUrl}/pagar/${link.slug}?paymentId=${paymentId}&status=cancelado`,
          });
        } catch (gatewayErr) {
          await db.transaction(async (tx) => {
            await tx.run(
              "UPDATE payments SET status = 'canceled', updated_at = ? WHERE id = ? AND status = 'pending'",
              nowIso(),
              paymentId,
            );
            await releaseCouponReservationForPayment(tx, paymentId, nowIso());
          });
          throw gatewayErr;
        }

        await db.run(
          `UPDATE payments
           SET provider_payment_id = ?, checkout_url = ?, pix_copy_paste = ?, pix_qr_code = ?, updated_at = ?
           WHERE id = ?`,
          gatewayResult.providerPaymentId,
          gatewayResult.checkoutUrl ?? null,
          gatewayResult.pixCopyPaste ?? null,
          gatewayResult.pixQrCode ?? null,
          nowIso(),
          paymentId,
        );

        if (gatewayResult.status !== 'pending') {
          await applyPaymentStatusTransition({
            db,
            paymentId,
            provider: selectedGateway,
            providerPaymentId: gatewayResult.providerPaymentId,
            eventId: `link:${gatewayResult.providerPaymentId}:${gatewayResult.status}`,
            eventType: `${selectedGateway}.payment_link_init`,
            rawPayload: JSON.stringify(gatewayResult),
            targetStatus: gatewayResult.status,
            actorId: userId,
            actorRole: 'member',
            ipAddress: req.ip,
          });
        }

        await recordAuditLog(db, {
          actorId: userId,
          actorRole: 'member',
          action: 'payment_link.checkout_initiated',
          entityType: 'payment',
          entityId: paymentId,
          summary: `Link de pagamento iniciado (${parsed.data.paymentMethod.toUpperCase()}): ${cleanName} — ${link.title}${appliedCouponCode ? ` (Cupom ${appliedCouponCode})` : ''}`,
          ipAddress: req.ip,
        });

        res.status(201).json({
          payment: {
            id: paymentId,
            checkoutToken: createCheckoutToken(paymentId),
            providerPaymentId: gatewayResult.providerPaymentId,
            status: gatewayResult.status,
            gateway: selectedGateway,
            paymentMethod: parsed.data.paymentMethod,
            amountCents: finalAmountCents,
            baseAmountCents,
            installments: selectedInstallments,
            installmentAmountCents,
            cardFeeCents,
            cardFeeRatePercent,
            originalAmountCents,
            discountCents,
            couponCode: appliedCouponCode,
            checkoutUrl: gatewayResult.checkoutUrl ?? null,
            pixCopyPaste: gatewayResult.pixCopyPaste ?? null,
            pixQrCode: gatewayResult.pixQrCode ?? null,
          },
          gatewayConfigured: true,
          mode: adapterStatus.mode,
        });
        return;
      }

      res.status(201).json({
        payment: {
          id: paymentId,
          checkoutToken: createCheckoutToken(paymentId),
          providerPaymentId,
          status: 'pending',
          gateway: selectedGateway,
          paymentMethod: parsed.data.paymentMethod,
          amountCents: finalAmountCents,
          baseAmountCents,
          installments: selectedInstallments,
          installmentAmountCents,
          cardFeeCents,
          cardFeeRatePercent,
          originalAmountCents,
          discountCents,
          couponCode: appliedCouponCode,
          checkoutUrl: null,
          pixCopyPaste: null,
          pixQrCode: null,
        },
        gatewayConfigured: false,
        mode: adapterStatus.mode,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
