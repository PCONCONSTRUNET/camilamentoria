import nodemailer from 'nodemailer';
import { env } from '../../config/env.js';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
  /** Lets a retried send be recognized by Resend instead of reaching the person twice. */
  idempotencyKey?: string;
}

export function isSmtpConfigured(): boolean {
  return Boolean(env.smtpHost && env.smtpUser && env.smtpPass);
}

export function isEmailConfigured(): boolean {
  return Boolean(env.resendApiKey) || isSmtpConfigured();
}

async function sendWithResend(msg: EmailMessage): Promise<void> {
  const attempt = () =>
    fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.resendApiKey}`,
        'Content-Type': 'application/json',
        ...(msg.idempotencyKey ? { 'Idempotency-Key': msg.idempotencyKey } : {}),
      },
      body: JSON.stringify({
        from: env.resendFrom,
        to: [msg.to],
        subject: msg.subject,
        text: msg.text,
        html: msg.html,
        reply_to: msg.replyTo,
      }),
      signal: AbortSignal.timeout(6000),
    });

  let res = await attempt().catch((err: unknown) => {
    if (!msg.idempotencyKey) throw err;
    return null;
  });
  // Only a send Resend can recognize as the same one is safe to repeat
  if (msg.idempotencyKey && (!res || res.status === 429 || res.status >= 500)) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    res = await attempt();
  }
  if (!res?.ok) {
    const detail = (await res?.text().catch(() => '')) ?? '';
    throw new Error(`Resend respondeu ${res?.status}: ${detail.slice(0, 300)}`);
  }
}

export async function sendEmail(
  msg: EmailMessage,
): Promise<{ delivered: boolean; mode: 'resend' | 'smtp' | 'dev_log' }> {
  if (env.resendApiKey) {
    await sendWithResend(msg);
    return { delivered: true, mode: 'resend' };
  }

  if (!isSmtpConfigured()) {
    if (!env.isProd) {
      console.info(`[MAILER DEV] To=${msg.to} | Subject="${msg.subject}"\n${msg.text}`);
    } else {
      console.warn(`[MAILER] Envio de e-mail não configurado. E-mail para ${msg.to} não enviado.`);
    }
    return { delivered: false, mode: 'dev_log' };
  }

  const transporter = nodemailer.createTransport({
    host: env.smtpHost,
    port: env.smtpPort,
    secure: env.smtpPort === 465,
    auth: {
      user: env.smtpUser,
      pass: env.smtpPass,
    },
  });

  await transporter.sendMail({
    from: env.smtpFrom,
    to: msg.to,
    replyTo: msg.replyTo,
    subject: msg.subject,
    text: msg.text,
    html: msg.html,
  });

  return { delivered: true, mode: 'smtp' };
}
