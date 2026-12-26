import type { DbClient } from '../../db/connection.js';
import { env } from '../../config/env.js';
import { generateOpaqueToken, newId } from '../../utils/crypto.js';
import { addDaysIso, formatDateTimeBr, nowIso } from '../../utils/timezone.js';
import { recordAuditLog } from '../audit.js';
import { sendEmail } from './mailer.js';

const SET_PASSWORD_LINK_DAYS = 7;
const NO_ACCESS_PRODUCT_ID = 'custom-link-avulso';

export interface PurchaseEmailData {
  customerName: string;
  customerEmail: string;
  productName: string;
  amountCents: number;
  paymentMethod: string;
  installments: number;
  paidAt: string;
  orderCode: string;
  /** Null when the purchase does not unlock anything in the members area. */
  accessUrl: string | null;
  accessExpiresAt: string | null;
  /** For buyers who paid through a link and never chose a password. */
  setPasswordUrl: string | null;
  whatsappUrl: string | null;
  logoUrl: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatBrl(cents: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
    .format(cents / 100)
    .replace(/\u00a0/g, ' ');
}

function paymentMethodLabel(method: string, installments: number): string {
  if (method === 'pix') return 'Pix';
  if (method === 'credit_card') return installments > 1 ? `Cartão em ${installments}x` : 'Cartão';
  return 'Registrado pela equipe';
}

export function buildPurchaseEmail(data: PurchaseEmailData): {
  subject: string;
  text: string;
  html: string;
} {
  const firstName = data.customerName.trim().split(/\s+/)[0] ?? '';
  const greeting = firstName ? `Olá, ${firstName}!` : 'Olá!';
  const intro = data.accessUrl
    ? 'Seu pagamento foi aprovado e o seu acesso já está liberado.'
    : 'Seu pagamento foi aprovado.';

  const details: Array<[string, string]> = [
    ['Compra', data.productName],
    ['Valor', formatBrl(data.amountCents)],
    ['Forma de pagamento', paymentMethodLabel(data.paymentMethod, data.installments)],
    ['Data', formatDateTimeBr(data.paidAt).full],
    ['Pedido', data.orderCode],
  ];
  if (data.accessUrl && data.accessExpiresAt) {
    details.push(['Acesso até', formatDateTimeBr(data.accessExpiresAt).date]);
  }

  const passwordHint = data.setPasswordUrl
    ? `Primeiro acesso ou esqueceu a senha? Crie sua senha (link válido por ${SET_PASSWORD_LINK_DAYS} dias):`
    : 'Entre com a senha que você criou na compra. Se esqueceu, use "Esqueci minha senha" na tela de login.';

  const text = [
    greeting,
    '',
    intro,
    '',
    ...details.map(([label, value]) => `${label}: ${value}`),
    ...(data.accessUrl
      ? ['', `Acessar meu conteúdo: ${data.accessUrl}`, `Seu login: ${data.customerEmail}`, passwordHint]
      : []),
    ...(data.accessUrl && data.setPasswordUrl ? [data.setPasswordUrl] : []),
    ...(data.whatsappUrl ? ['', `Precisa de ajuda? Fale no WhatsApp: ${data.whatsappUrl}`] : []),
    '',
    'Mentoria ELO',
  ].join('\n');

  const button = (href: string, label: string, background: string) =>
    `<a href="${escapeHtml(href)}" style="display:block;padding:14px 20px;border-radius:12px;background:${background};color:#ffffff;font-size:16px;font-weight:bold;text-align:center;text-decoration:none">${label}</a>`;

  const accessHtml = data.accessUrl
    ? `<div style="margin:24px 0 0">${button(data.accessUrl, 'Acessar meu conteúdo', '#3E0049')}</div>
       <p style="margin:16px 0 0;font-size:14px;line-height:1.6;color:#433946">Seu login: <strong>${escapeHtml(data.customerEmail)}</strong><br>${
         data.setPasswordUrl
           ? `Primeiro acesso ou esqueceu a senha? <a href="${escapeHtml(data.setPasswordUrl)}" style="color:#3E0049;font-weight:bold">Crie sua senha aqui</a> (link válido por ${SET_PASSWORD_LINK_DAYS} dias).`
           : escapeHtml(passwordHint)
       }</p>`
    : '';

  const whatsappHtml = data.whatsappUrl
    ? `<div style="margin:24px 0 0;padding:20px 0 0;border-top:1px solid #EFEAE4">
         <p style="margin:0 0 12px;font-size:14px;color:#433946">Ficou com alguma dúvida? Fale com a gente:</p>
         ${button(data.whatsappUrl, 'Falar no WhatsApp', '#157A43')}
       </div>`
    : '';

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pagamento aprovado</title></head>
<body style="margin:0;padding:24px 12px;background:#FAF8F5;font-family:Arial,Helvetica,sans-serif;color:#1F1722">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #DFD2E3;border-radius:16px;overflow:hidden">
    <div style="padding:24px;background:#ffffff;border-top:6px solid #3E0049;border-bottom:1px solid #EFEAE4;text-align:center">
      <img src="${escapeHtml(data.logoUrl)}" width="220" height="73" alt="Mentoria ELO" style="display:inline-block;width:220px;height:auto;border:0;color:#3E0049;font-family:Georgia,serif;font-size:24px">
    </div>
    <div style="padding:24px">
      <h1 style="margin:0;font-family:Georgia,serif;font-size:26px;line-height:1.3;color:#3E0049">Pagamento aprovado</h1>
      <p style="margin:12px 0 20px;font-size:16px;line-height:1.6;color:#433946">${escapeHtml(greeting)} ${escapeHtml(intro)}</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px">
        ${details
          .map(
            ([label, value]) =>
              `<tr><td style="padding:10px 12px 10px 0;border-bottom:1px solid #EFEAE4;color:#665B69">${escapeHtml(label)}</td><td align="right" style="padding:10px 0;border-bottom:1px solid #EFEAE4;font-weight:bold">${escapeHtml(value)}</td></tr>`,
          )
          .join('\n        ')}
      </table>
      ${accessHtml}
      ${whatsappHtml}
    </div>
  </div>
</body>
</html>`;

  return {
    subject: data.accessUrl
      ? 'Pagamento aprovado: seu acesso está liberado'
      : 'Pagamento aprovado',
    text,
    html,
  };
}

/** Sends a sample of the approval e-mail, built from the first active product. Records no sale. */
export async function sendPurchaseEmailSample(
  db: DbClient,
  to: string,
  customerName: string,
): Promise<{ delivered: boolean }> {
  const product = await db.get<{
    name: string;
    price_cents: number;
    access_duration_days: number | null;
  }>(
    `SELECT name, price_cents, access_duration_days FROM products
     WHERE status = 'active' AND id != ?
     ORDER BY show_on_landing DESC, sort_order ASC, created_at DESC LIMIT 1`,
    NO_ACCESS_PRODUCT_ID,
  );
  const settings = await db.get<{ whatsapp_number: string | null; contact_email: string | null }>(
    'SELECT whatsapp_number, contact_email FROM platform_settings WHERE id = 1',
  );
  const appUrl = env.appUrl.replace(/\/+$/, '');
  const whatsappDigits = (settings?.whatsapp_number ?? '').replace(/\D/g, '');
  const now = nowIso();
  const message = buildPurchaseEmail({
    customerName,
    customerEmail: to,
    productName: product?.name ?? 'Mentoria ELO',
    amountCents: Number(product?.price_cents ?? 0),
    paymentMethod: 'pix',
    installments: 1,
    paidAt: now,
    orderCode: 'TESTE',
    accessUrl: `${appUrl}/membros/login`,
    accessExpiresAt: product?.access_duration_days
      ? addDaysIso(now, product.access_duration_days)
      : null,
    setPasswordUrl: null,
    whatsappUrl: whatsappDigits ? `https://wa.me/${whatsappDigits}` : null,
    logoUrl: `${appUrl}/brand/logo-email.png`,
  });
  const { delivered } = await sendEmail({
    to,
    ...message,
    subject: `[Teste] ${message.subject}`,
    replyTo: settings?.contact_email?.trim() || undefined,
  });
  return { delivered };
}

/** Sends the approval e-mail for a payment. Never throws: a mail problem must not undo a sale. */
export async function sendPurchaseApprovedEmail(db: DbClient, paymentId: string): Promise<void> {
  try {
    const row = await db.get<{
      user_id: string;
      full_name: string;
      email: string;
      product_id: string;
      product_name: string;
      amount_cents: number;
      payment_method: string;
      installments: number;
      payment_link_id: string | null;
      paid_at: string | null;
      enrollment_id: string | null;
      expires_at: string | null;
    }>(
      `SELECT p.user_id, u.full_name, u.email, p.product_id,
              COALESCE(NULLIF(p.custom_title, ''), pr.name) AS product_name,
              p.amount_cents, p.payment_method, p.installments, p.payment_link_id, p.paid_at,
              e.id AS enrollment_id, e.expires_at
       FROM payments p
       JOIN users u ON u.id = p.user_id
       JOIN products pr ON pr.id = p.product_id
       LEFT JOIN enrollments e ON e.payment_id = p.id AND e.status = 'active'
       WHERE p.id = ? LIMIT 1`,
      paymentId,
    );
    if (!row) return;
    // Buyers who left the e-mail blank on a payment link get a made-up address
    if (/^pagador\+.*@mentoriaelo\.com\.br$/.test(row.email)) return;

    const settings = await db.get<{ whatsapp_number: string | null; contact_email: string | null }>(
      'SELECT whatsapp_number, contact_email FROM platform_settings WHERE id = 1',
    );
    const appUrl = env.appUrl.replace(/\/+$/, '');
    const hasAccess = Boolean(row.enrollment_id) && row.product_id !== NO_ACCESS_PRODUCT_ID;

    let setPasswordUrl: string | null = null;
    if (hasAccess && row.payment_link_id) {
      const { raw, hash } = generateOpaqueToken(24);
      const now = nowIso();
      await db.run(
        `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?)`,
        newId(),
        row.user_id,
        hash,
        addDaysIso(now, SET_PASSWORD_LINK_DAYS),
        now,
      );
      setPasswordUrl = `${appUrl}/redefinir-senha?token=${encodeURIComponent(raw)}`;
    }

    const whatsappDigits = (settings?.whatsapp_number ?? '').replace(/\D/g, '');
    const message = buildPurchaseEmail({
      customerName: row.full_name,
      customerEmail: row.email,
      productName: row.product_name,
      amountCents: Number(row.amount_cents),
      paymentMethod: row.payment_method,
      installments: Number(row.installments ?? 1),
      paidAt: row.paid_at ?? nowIso(),
      orderCode: paymentId.slice(0, 8).toUpperCase(),
      accessUrl: hasAccess ? `${appUrl}/membros/login` : null,
      accessExpiresAt: row.expires_at,
      setPasswordUrl,
      logoUrl: `${appUrl}/brand/logo-email.png`,
      whatsappUrl: whatsappDigits ? `https://wa.me/${whatsappDigits}` : null,
    });

    let delivered = false;
    try {
      delivered = (
        await sendEmail({
          to: row.email,
          ...message,
          replyTo: settings?.contact_email?.trim() || undefined,
          idempotencyKey: `purchase-approved-${paymentId}`,
        })
      ).delivered;
    } catch (err) {
      console.error('[MAILER] Falha no e-mail de compra aprovada:', err instanceof Error ? err.message : err);
    }

    await recordAuditLog(db, {
      actorRole: 'system',
      action: delivered ? 'email.purchase_approved_sent' : 'email.purchase_approved_failed',
      entityType: 'payment',
      entityId: paymentId,
      summary: delivered
        ? `E-mail de compra aprovada enviado para ${row.email}`
        : `E-mail de compra aprovada não enviado para ${row.email}`,
    });
  } catch (err) {
    console.error('[MAILER] Erro ao preparar e-mail de compra aprovada:', err instanceof Error ? err.message : err);
  }
}
