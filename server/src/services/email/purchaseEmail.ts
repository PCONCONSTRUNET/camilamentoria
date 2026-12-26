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
  headerImageUrl: string;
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
    `<a href="${escapeHtml(href)}" style="display:block;padding:13px 16px;border-radius:12px;background:${background};color:#ffffff;font-size:16px;font-weight:bold;text-align:center;text-decoration:none">${label}</a>`;

  const headline = data.accessUrl
    ? `${firstName ? `${firstName}, seu` : 'Seu'} acesso está liberado!`
    : `${firstName ? `${firstName}, seu` : 'Seu'} pagamento foi aprovado!`;
  const smallPrint = [
    `${formatDateTimeBr(data.paidAt).full} · Pedido ${data.orderCode}`,
    ...(data.accessUrl && data.accessExpiresAt
      ? [`Acesso até ${formatDateTimeBr(data.accessExpiresAt).date}`]
      : []),
  ];

  const accessHtml = data.accessUrl
    ? `<div style="margin:18px 0 0">${button(data.accessUrl, 'Acessar meu conteúdo', '#3E0049')}</div>
      <p style="margin:12px 0 0;font-size:13px;line-height:1.5;text-align:center;color:#433946">Seu login: <strong>${escapeHtml(data.customerEmail)}</strong><br>${
        data.setPasswordUrl
          ? `Primeiro acesso? <a href="${escapeHtml(data.setPasswordUrl)}" style="color:#3E0049;font-weight:bold">Crie sua senha aqui</a> (válido por ${SET_PASSWORD_LINK_DAYS} dias)`
          : 'Use a senha que você criou na compra.'
      }</p>`
    : '';

  const whatsappHtml = data.whatsappUrl
    ? `<p style="margin:16px 0 0;padding:14px 0 0;border-top:1px solid #EFEAE4;font-size:14px;text-align:center;color:#433946">Precisa de ajuda? <a href="${escapeHtml(data.whatsappUrl)}" style="color:#157A43;font-weight:bold">Fale no WhatsApp</a></p>`
    : '';

  // The header is one picture with its own background: Gmail's dark mode recolors the rest of the
  // e-mail, and a logo laid over a recolored background ends up boxed or unreadable.
  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pagamento aprovado</title></head>
<body style="margin:0;padding:12px 8px;background:#FAF8F5;font-family:Arial,Helvetica,sans-serif;color:#1F1722">
  <div style="max-width:480px;margin:0 auto;background:#ffffff;border:1px solid #DFD2E3;border-radius:16px;overflow:hidden">
    <img src="${escapeHtml(data.headerImageUrl)}" width="480" alt="Mentoria ELO" style="display:block;width:100%;height:auto;border:0;color:#3E0049;font-family:Georgia,serif;font-size:24px;text-align:center">
    <div style="padding:20px">
      <h1 style="margin:0;font-family:Georgia,serif;font-size:22px;line-height:1.25;text-align:center;color:#3E0049">${escapeHtml(headline)}</h1>
      <p style="margin:6px 0 16px;font-size:14px;line-height:1.5;text-align:center;color:#433946">Pagamento aprovado. Que bom ter você aqui!</p>
      <div style="padding:14px 16px;border:1px solid #E3D0E8;border-radius:12px;background:#FAF6FB;text-align:center">
        <div style="font-size:15px;font-weight:bold;line-height:1.35">${escapeHtml(data.productName)}</div>
        <div style="margin:4px 0 0;font-size:15px;color:#433946"><strong style="color:#3E0049">${escapeHtml(formatBrl(data.amountCents))}</strong> &middot; ${escapeHtml(paymentMethodLabel(data.paymentMethod, data.installments))}</div>
        <div style="margin:6px 0 0;font-size:12px;line-height:1.5;color:#665B69">${smallPrint.map(escapeHtml).join('<br>')}</div>
      </div>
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
    headerImageUrl: `${appUrl}/brand/email-topo.jpg`,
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
      headerImageUrl: `${appUrl}/brand/email-topo.jpg`,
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
