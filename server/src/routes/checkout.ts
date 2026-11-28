import { Router } from 'express';
import { z } from 'zod';
import type { DatabaseSync } from 'node:sqlite';
import { env } from '../config/env.js';
import { createSession, setSessionCookie } from '../middleware/auth.js';
import { hashPassword, newId, verifyPassword } from '../utils/crypto.js';
import { nowIso } from '../utils/timezone.js';
import { getGatewayAdapter } from '../services/payments/PaymentService.js';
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
  gateway: z.enum(['efi', 'mercadopago', 'stripe']).optional(),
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

export function createCheckoutRouter(getDb: () => DatabaseSync): Router {
  const router = Router();

  router.post('/initiate', async (req, res, next) => {
    try {
      const parsed = checkoutSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados de checkout inválidos.' });
        return;
      }

      const db = getDb();
      const product = db
        .prepare("SELECT * FROM products WHERE id = ? AND status = 'active' LIMIT 1")
        .get(parsed.data.productId) as
        | {
            id: string;
            slug: string;
            name: string;
            price_cents: number;
            currency: string;
          }
        | undefined;

      if (!product) {
        res.status(404).json({ error: 'Produto selecionado não está disponível.' });
        return;
      }

      let userId: string;
      let customerName: string;
      let customerEmail: string;

      if (req.user && req.user.role === 'member' && !parsed.data.customer) {
        userId = req.user.id;
        customerName = req.user.fullName;
        customerEmail = req.user.email;
      } else {
        if (!parsed.data.customer) {
          res.status(400).json({ error: 'Preencha seu cadastro para continuar o pagamento.' });
          return;
        }

        const email = parsed.data.customer.email.trim().toLowerCase();
        const existingUser = db
          .prepare('SELECT id, role, full_name, password_hash, status FROM users WHERE email = ? LIMIT 1')
          .get(email) as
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
          db.prepare("UPDATE users SET cpf = ?, updated_at = ? WHERE id = ? AND (cpf IS NULL OR cpf = '')").run(
            cleanCpf,
            now,
            userId,
          );
        } else {
          userId = newId();
          customerName = parsed.data.customer.fullName.trim();
          customerEmail = email;
          const passwordHash = await hashPassword(parsed.data.customer.password);
          db.prepare(
            `INSERT INTO users (
              id, role, full_name, email, cpf, phone, password_hash, status, lgpd_consent_at, created_at, updated_at
            ) VALUES (?, 'member', ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
          ).run(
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

        const session = createSession(db, userId, req);
        setSessionCookie(res, session.rawToken, session.expiresAt);
      }

      const settings = db
        .prepare('SELECT active_payment_gateway FROM platform_settings WHERE id = 1')
        .get() as { active_payment_gateway: string };

      const selectedGateway = (parsed.data.gateway ??
        (settings.active_payment_gateway !== 'none'
          ? settings.active_payment_gateway
          : 'mercadopago')) as GatewayName;

      const adapter = getGatewayAdapter(selectedGateway);
      const adapterStatus = adapter.getStatus();

      const paymentId = newId();
      const now = nowIso();

      if (adapterStatus.configured) {
        const gatewayResult = await adapter.createCheckout({
          paymentId,
          amountCents: product.price_cents,
          currency: product.currency,
          productName: product.name,
          customerName,
          customerEmail,
          paymentMethod: parsed.data.paymentMethod,
          successUrl: `${env.appUrl}/checkout/${product.slug}?paymentId=${paymentId}&status=retorno`,
          cancelUrl: `${env.appUrl}/checkout/${product.slug}?paymentId=${paymentId}&status=cancelado`,
        });

        db.prepare(
          `INSERT INTO payments (
            id, user_id, product_id, amount_cents, currency, gateway, payment_method,
            provider_payment_id, status, checkout_url, pix_copy_paste, pix_qr_code, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          paymentId,
          userId,
          product.id,
          product.price_cents,
          product.currency,
          selectedGateway,
          parsed.data.paymentMethod,
          gatewayResult.providerPaymentId,
          gatewayResult.status,
          gatewayResult.checkoutUrl ?? null,
          gatewayResult.pixCopyPaste ?? null,
          gatewayResult.pixQrCode ?? null,
          now,
          now,
        );

        recordAuditLog(db, {
          actorId: userId,
          actorRole: 'member',
          action: 'checkout.initiated',
          entityType: 'payment',
          entityId: paymentId,
          summary: `Novo pedido iniciado (${parsed.data.paymentMethod.toUpperCase()}): ${customerName} — ${product.name}`,
          ipAddress: req.ip,
        });

        res.status(201).json({
          payment: {
            id: paymentId,
            status: gatewayResult.status,
            gateway: selectedGateway,
            paymentMethod: parsed.data.paymentMethod,
            amountCents: product.price_cents,
            checkoutUrl: gatewayResult.checkoutUrl ?? null,
            pixCopyPaste: gatewayResult.pixCopyPaste ?? null,
            pixQrCode: gatewayResult.pixQrCode ?? null,
          },
          gatewayConfigured: true,
          mode: adapterStatus.mode,
        });
        return;
      }

      // Gateway credentials not yet configured
      const providerPaymentId = `pending-${selectedGateway}-${paymentId.slice(0, 12)}`;
      db.prepare(
        `INSERT INTO payments (
          id, user_id, product_id, amount_cents, currency, gateway, payment_method,
          provider_payment_id, status, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
      ).run(
        paymentId,
        userId,
        product.id,
        product.price_cents,
        product.currency,
        selectedGateway,
        parsed.data.paymentMethod,
        providerPaymentId,
        `Gateway ${selectedGateway} aguardando configuração de credenciais`,
        now,
        now,
      );

      recordAuditLog(db, {
        actorId: userId,
        actorRole: 'member',
        action: 'checkout.initiated',
        entityType: 'payment',
        entityId: paymentId,
        summary: `Novo pedido pendente (${parsed.data.paymentMethod.toUpperCase()}): ${customerName} — ${product.name}`,
        ipAddress: req.ip,
      });

      res.status(201).json({
        payment: {
          id: paymentId,
          providerPaymentId,
          status: 'pending',
          gateway: selectedGateway,
          paymentMethod: parsed.data.paymentMethod,
          amountCents: product.price_cents,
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

  router.get('/status/:paymentId', (req, res) => {
    if (!req.user) {
      res.status(401).json({ error: 'Autenticação necessária para consultar o pagamento.' });
      return;
    }

    const db = getDb();
    const row = db
      .prepare(
        `SELECT p.id, p.status, p.gateway, p.payment_method, p.amount_cents, p.paid_at,
                p.checkout_url, p.pix_copy_paste, pr.name AS product_name,
                e.id AS enrollment_id, e.expires_at
         FROM payments p
         JOIN products pr ON pr.id = p.product_id
         LEFT JOIN enrollments e ON e.payment_id = p.id AND e.status = 'active'
         WHERE p.id = ? AND (p.user_id = ? OR ? = 'admin')
         LIMIT 1`,
      )
      .get(req.params.paymentId, req.user.id, req.user.role) as Record<string, unknown> | undefined;

    if (!row) {
      res.status(404).json({ error: 'Pagamento não encontrado.' });
      return;
    }

    res.json({ payment: row, accessUnlocked: Boolean(row.enrollment_id) });
  });

  return router;
}
