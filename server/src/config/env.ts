import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = path.resolve(__dirname, '../../..');

dotenv.config({ path: path.join(ROOT_DIR, '.env') });

const isServerlessRuntime = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);

function resolveFromRoot(p: string | undefined, fallback: string): string {
  const target = p && p.trim().length > 0 ? p.trim() : fallback;
  return path.isAbsolute(target) ? target : path.resolve(ROOT_DIR, target);
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  isProd: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT ?? 3001),
  appUrl: (process.env.APP_URL ?? 'http://localhost:5173').replace(/\/+$/, ''),
  apiUrl: (process.env.API_URL ?? 'http://localhost:3001').replace(/\/+$/, ''),
  timezone: process.env.TIMEZONE ?? 'America/Sao_Paulo',

  databaseUrl: (process.env.DATABASE_URL ?? '').trim(),
  databasePath: resolveFromRoot(process.env.DATABASE_PATH, './data/camila-mentoria.db'),
  uploadsDir: resolveFromRoot(
    process.env.UPLOADS_DIR,
    isServerlessRuntime ? '/tmp/uploads' : './uploads',
  ),
  backupsDir: resolveFromRoot(
    process.env.BACKUPS_DIR,
    isServerlessRuntime ? '/tmp/backups' : './backups',
  ),
  clientDistDir: resolveFromRoot(process.env.CLIENT_DIST_DIR, './client/dist'),

  sessionSecret: process.env.SESSION_SECRET ?? 'dev-session-secret-change-in-production-32bytes',
  encryptionSecret: process.env.ENCRYPTION_SECRET ?? 'dev-encryption-secret-32-chars-min!!',
  cronSecret: (process.env.CRON_SECRET ?? '').trim(),
  cookieSecure: process.env.COOKIE_SECURE === 'true',

  adminName: process.env.ADMIN_NAME ?? 'Camila',
  adminEmail: (process.env.ADMIN_EMAIL ?? 'camila@camilaintegrativa.com.br').toLowerCase(),
  adminInitialPassword: process.env.ADMIN_INITIAL_PASSWORD ?? 'TrocarSenhaForte!2026',

  googleClientId: process.env.GOOGLE_CLIENT_ID ?? '',
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET ?? '',
  googleRedirectUri:
    process.env.GOOGLE_REDIRECT_URI ?? 'http://localhost:3001/api/integrations/google/callback',

  activePaymentGateway: process.env.ACTIVE_PAYMENT_GATEWAY ?? 'none',
  efiClientId: process.env.EFI_CLIENT_ID ?? '',
  efiClientSecret: process.env.EFI_CLIENT_SECRET ?? '',
  efiPixKey: process.env.EFI_PIX_KEY ?? '',
  efiSandbox: process.env.EFI_SANDBOX === 'true',
  efiCertPath: process.env.EFI_CERT_PATH ?? '',
  efiWebhookHmacSecret: process.env.EFI_WEBHOOK_HMAC_SECRET ?? '',

  mercadoPagoAccessToken: process.env.MERCADOPAGO_ACCESS_TOKEN ?? '',
  mercadoPagoPublicKey: process.env.MERCADOPAGO_PUBLIC_KEY ?? '',
  mercadoPagoWebhookSecret: process.env.MERCADOPAGO_WEBHOOK_SECRET ?? '',
  mercadoPagoClientId: (process.env.MERCADOPAGO_CLIENT_ID ?? '').trim(),
  mercadoPagoClientSecret: (process.env.MERCADOPAGO_CLIENT_SECRET ?? '').trim(),
  mercadoPagoRedirectUri: (process.env.MERCADOPAGO_REDIRECT_URI ?? '').trim(),
  mercadoPagoOAuthPkce: process.env.MERCADOPAGO_OAUTH_PKCE === 'true',

  stripeSecretKey: process.env.STRIPE_SECRET_KEY ?? '',
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET ?? '',

  // OneSignal Web Push
  oneSignalAppId: (process.env.ONESIGNAL_APP_ID ?? '').trim(),
  oneSignalSafariWebId: (process.env.ONESIGNAL_SAFARI_WEB_ID ?? '').trim(),
  oneSignalRestApiKey: (process.env.ONESIGNAL_REST_API_KEY ?? '').trim(),

  vapidPublicKey: process.env.VAPID_PUBLIC_KEY ?? '',
  vapidPrivateKey: process.env.VAPID_PRIVATE_KEY ?? '',
  vapidSubject: process.env.VAPID_SUBJECT ?? 'mailto:contato@camilaintegrativa.com.br',

  // Resend (transactional e-mail). Takes precedence over SMTP when set.
  resendApiKey: (process.env.RESEND_API_KEY ?? '').trim(),
  resendFrom: process.env.RESEND_FROM?.trim() || 'Mentoria ELO <contato@camilamentoriaelo.site>',

  smtpHost: process.env.SMTP_HOST ?? '',
  smtpPort: Number(process.env.SMTP_PORT ?? 587),
  smtpUser: process.env.SMTP_USER ?? '',
  smtpPass: process.env.SMTP_PASS ?? '',
  smtpFrom: process.env.SMTP_FROM ?? 'Mentoria ELO <no-reply@mentoriaelo.com.br>',

  livekitUrl: process.env.LIVEKIT_URL ?? '',
  livekitApiKey: process.env.LIVEKIT_API_KEY ?? '',
  livekitApiSecret: process.env.LIVEKIT_API_SECRET ?? '',

  // Cloudflare R2 Object Storage
  r2AccountId: (process.env.R2_ACCOUNT_ID ?? '035bd9883c0e81fccfb11fa57143752a').trim(),
  r2AccessKeyId: (process.env.R2_ACCESS_KEY_ID ?? '').trim(),
  r2SecretAccessKey: (process.env.R2_SECRET_ACCESS_KEY ?? '').trim(),
  r2PublicBucket: (process.env.R2_PUBLIC_BUCKET ?? 'camila-mentoria-public').trim(),
  r2PrivateBucket: (process.env.R2_PRIVATE_BUCKET ?? 'camila-mentoria-private').trim(),
  r2PublicUrl: (process.env.R2_PUBLIC_URL ?? 'https://pub-d8a1670e07b54525873bc529f12f30a9.r2.dev')
    .trim()
    .replace(/\/+$/, ''),
};
