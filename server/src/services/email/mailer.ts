import nodemailer from 'nodemailer';
import { env } from '../../config/env.js';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export function isSmtpConfigured(): boolean {
  return Boolean(env.smtpHost && env.smtpUser && env.smtpPass);
}

export async function sendEmail(msg: EmailMessage): Promise<{ delivered: boolean; mode: 'smtp' | 'dev_log' }> {
  if (!isSmtpConfigured()) {
    if (!env.isProd) {
      console.info(`[MAILER DEV] To=${msg.to} | Subject="${msg.subject}"\n${msg.text}`);
    } else {
      console.warn(`[MAILER] SMTP não configurado. E-mail para ${msg.to} não enviado.`);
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
    subject: msg.subject,
    text: msg.text,
    html: msg.html,
  });

  return { delivered: true, mode: 'smtp' };
}
