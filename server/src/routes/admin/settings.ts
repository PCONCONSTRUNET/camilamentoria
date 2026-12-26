import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import type { DbClient } from '../../db/connection.js';
import { isEmailConfigured } from '../../services/email/mailer.js';
import { sendPurchaseEmailSample } from '../../services/email/purchaseEmail.js';
import { env } from '../../config/env.js';
import { nowIso } from '../../utils/timezone.js';
import { GoogleCalendarMeetProvider } from '../../services/conference/GoogleCalendarMeetProvider.js';
import { LiveKitPlaceholderProvider } from '../../services/conference/LiveKitPlaceholderProvider.js';
import {
  listGatewayStatuses,
  readStoredGatewayCredentials,
  saveStoredGatewayConfig,
  syncGatewayConfigsFromDb,
} from '../../services/payments/PaymentService.js';
import { MercadoPagoAdapter } from '../../services/payments/MercadoPagoAdapter.js';
import {
  buildMercadoPagoAuthorizationUrl,
  disconnectMercadoPagoOAuth,
  ensureFreshMercadoPagoToken,
  extractMpOAuthMeta,
  getMercadoPagoRedirectUri,
  isMercadoPagoOAuthAppConfigured,
} from '../../services/payments/MercadoPagoOAuthService.js';
import { normalizeCardFeeConfig } from '../../services/payments/CardFeeService.js';
import type { GatewayName } from '../../services/payments/PaymentGateway.js';
import { createDatabaseBackup, listDatabaseBackups } from '../../db/backup.js';
import { recordAuditLog } from '../../services/audit.js';
import { parseTestimonialPhotos, uploadPublicImage, uploadPublicVideo } from '../../utils/uploads.js';
import { hashPassword, newId, verifyPassword } from '../../utils/crypto.js';
import { createSession, revokeUserSessions, setSessionCookie } from '../../middleware/auth.js';

const settingsUpdateSchema = z.object({
  platformName: z.string().min(2).max(120),
  platformTagline: z.string().min(2).max(200),
  logoVariant: z.enum(['transparent', 'solid']).default('transparent'),
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#3E0049'),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#C98C0E'),
  whatsappNumber: z.string().max(40).default(''),
  contactEmail: z.string().max(120).default(''),
  instagramUrl: z.string().max(200).default(''),
  youtubeUrl: z.string().max(200).default(''),
  otherSocialUrl: z.string().max(200).default(''),
  attendanceHours: z.string().max(200).default(''),
  supportMessage: z.string().max(500).default(''),
  mentorshipJoinLeadMinutes: z.number().int().min(1).max(120).default(15),
  reminderOffsets: z.array(z.number().int().positive()).default([1440, 60, 15]),
  activePaymentGateway: z.enum(['none', 'efi', 'mercadopago', 'stripe']).default('none'),
  termsOfUse: z.string().min(10),
  privacyPolicy: z.string().min(10),
  refundPolicy: z.string().min(10),
  introVideoTitle: z.string().max(160).optional().default(''),
  introVideoDescription: z.string().max(600).optional().default(''),
  introVideoUrl: z.string().max(500).optional().default(''),
  mentorBioTitle: z.string().max(160).optional().default(''),
  mentorBioText: z.string().max(3000).optional().default(''),
  mentorPhotoUrl: z.string().max(500).optional().default(''),
});

export function createAdminSettingsRouter(getDb: () => DbClient): Router {
  const router = Router();

  router.get('/settings', async (_req, res, next) => {
    try {
      const db = getDb();
      const s = (await db.get<Record<string, unknown>>(
        'SELECT * FROM platform_settings WHERE id = 1',
      ))!;

      let reminderOffsets: number[] = [1440, 60, 15];
      try {
        reminderOffsets = JSON.parse(String(s.reminder_offsets_json));
      } catch {
        // default
      }

      res.json({
        settings: {
          platformName: s.platform_name,
          platformTagline: s.platform_tagline,
          logoVariant: s.logo_variant,
          primaryColor: s.primary_color,
          accentColor: s.accent_color,
          whatsappNumber: s.whatsapp_number,
          contactEmail: s.contact_email,
          instagramUrl: s.instagram_url,
          youtubeUrl: s.youtube_url,
          otherSocialUrl: s.other_social_url,
          attendanceHours: s.attendance_hours,
          supportMessage: s.support_message,
          mentorshipJoinLeadMinutes: s.mentorship_join_lead_minutes,
          reminderOffsets,
          activePaymentGateway: s.active_payment_gateway,
          termsOfUse: s.terms_of_use,
          privacyPolicy: s.privacy_policy,
          refundPolicy: s.refund_policy,
          introVideoTitle: String(s.intro_video_title ?? ''),
          introVideoDescription: String(s.intro_video_description ?? ''),
          introVideoUrl: String(s.intro_video_url ?? ''),
          mentorBioTitle: String(s.mentor_bio_title ?? ''),
          mentorBioText: String(s.mentor_bio_text ?? ''),
          mentorPhotoUrl: String(s.mentor_photo_url ?? ''),
          updatedAt: s.updated_at,
        },
        integrations: {
          google: await new GoogleCalendarMeetProvider(db).getConnectionStatus(),
          gateways: listGatewayStatuses(),
          livekitReady: LiveKitPlaceholderProvider.isConfigured(),
          vapidConfigured: Boolean(env.vapidPublicKey && env.vapidPrivateKey),
          oneSignalConfigured: Boolean(env.oneSignalAppId && env.oneSignalRestApiKey),
          smtpConfigured: isEmailConfigured(),
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.put('/settings', async (req, res, next) => {
    try {
      const parsed = settingsUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Configurações inválidas.' });
        return;
      }

      const db = getDb();
      const d = parsed.data;
      await db.run(
        `UPDATE platform_settings
         SET platform_name = ?, platform_tagline = ?, logo_variant = ?, primary_color = ?, accent_color = ?,
             whatsapp_number = ?, contact_email = ?, instagram_url = ?, youtube_url = ?, other_social_url = ?,
             attendance_hours = ?, support_message = ?, mentorship_join_lead_minutes = ?,
             reminder_offsets_json = ?, active_payment_gateway = ?, terms_of_use = ?, privacy_policy = ?, refund_policy = ?,
             intro_video_title = ?, intro_video_description = ?, intro_video_url = ?,
             mentor_bio_title = ?, mentor_bio_text = ?, mentor_photo_url = ?, updated_at = ?
         WHERE id = 1`,
        d.platformName.trim(),
        d.platformTagline.trim(),
        d.logoVariant,
        d.primaryColor,
        d.accentColor,
        d.whatsappNumber.trim(),
        d.contactEmail.trim(),
        d.instagramUrl.trim(),
        d.youtubeUrl.trim(),
        d.otherSocialUrl.trim(),
        d.attendanceHours.trim(),
        d.supportMessage.trim(),
        d.mentorshipJoinLeadMinutes,
        JSON.stringify(d.reminderOffsets),
        d.activePaymentGateway,
        d.termsOfUse,
        d.privacyPolicy,
        d.refundPolicy,
        d.introVideoTitle.trim(),
        d.introVideoDescription.trim(),
        d.introVideoUrl.trim(),
        d.mentorBioTitle.trim(),
        d.mentorBioText.trim(),
        d.mentorPhotoUrl.trim(),
        nowIso(),
      );

      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'settings.updated',
        entityType: 'platform_settings',
        summary: 'Configurações administrativas atualizadas.',
        ipAddress: req.ip,
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/settings/test-purchase-email', async (req, res, next) => {
    try {
      const parsed = z.object({ email: z.string().trim().email() }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Informe um e-mail válido.' });
        return;
      }
      if (!isEmailConfigured()) {
        res.status(503).json({ error: 'O envio de e-mails ainda não está configurado.' });
        return;
      }
      const db = getDb();
      try {
        await sendPurchaseEmailSample(db, parsed.data.email, req.user!.fullName);
      } catch (err) {
        console.error('[MAILER] Falha no e-mail de teste:', err instanceof Error ? err.message : err);
        res.status(502).json({ error: 'O serviço de e-mail recusou o envio. Tente de novo em instantes.' });
        return;
      }
      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'email.purchase_test_sent',
        entityType: 'settings',
        entityId: '1',
        summary: `E-mail de teste de compra aprovada enviado para ${parsed.data.email}`,
        ipAddress: req.ip,
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.put('/settings/password', async (req, res, next) => {
    try {
      const schema = z.object({
        currentPassword: z.string().min(1, 'Informe a senha atual.'),
        newPassword: z.string().min(8, 'A nova senha deve ter no mínimo 8 caracteres.'),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }

      const db = getDb();
      const adminUser = await db.get<{ id: string; password_hash: string }>(
        'SELECT id, password_hash FROM users WHERE id = ? LIMIT 1',
        req.user!.id,
      );

      if (!adminUser) {
        res.status(404).json({ error: 'Conta administrativa não encontrada.' });
        return;
      }

      const validCurrent = await verifyPassword(parsed.data.currentPassword, adminUser.password_hash);
      if (!validCurrent) {
        res.status(400).json({ error: 'Senha atual incorreta.' });
        return;
      }

      const newHash = await hashPassword(parsed.data.newPassword);
      const now = nowIso();
      await db.run(
        'UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?',
        newHash,
        now,
        adminUser.id,
      );

      await revokeUserSessions(db, adminUser.id);
      const freshSession = await createSession(db, adminUser.id, req);
      setSessionCookie(res, freshSession.rawToken, freshSession.expiresAt, 'admin');

      await recordAuditLog(db, {
        actorId: adminUser.id,
        actorRole: 'admin',
        action: 'admin.password_changed',
        entityType: 'user',
        entityId: adminUser.id,
        summary: 'Senha administrativa atualizada pelo painel.',
        ipAddress: req.ip,
      });

      res.json({ ok: true, message: 'Senha administrativa atualizada com sucesso.' });
    } catch (err) {
      next(err);
    }
  });

  router.post('/settings/logo', uploadPublicImage.single('logo'), (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'Selecione uma imagem de logomarca válida.' });
      return;
    }
    res.json({ ok: true, url: `/uploads/public/${req.file.filename}` });
  });

  router.post('/settings/mentor-photo', uploadPublicImage.single('photo'), async (req, res, next) => {
    try {
      const directUrl =
        typeof (req.body as { url?: unknown })?.url === 'string'
          ? (req.body as { url: string }).url.trim()
          : '';
      let url = '';
      if (req.file) {
        url = `/uploads/public/${req.file.filename}`;
      } else if (/^(https:\/\/|\/uploads\/)/i.test(directUrl)) {
        url = directUrl;
      } else {
        res.status(400).json({ error: 'Selecione uma imagem PNG, JPG, WEBP ou SVG.' });
        return;
      }
      await getDb().run(
        'UPDATE platform_settings SET mentor_photo_url = ?, updated_at = ? WHERE id = 1',
        url,
        nowIso(),
      );
      res.json({ ok: true, url });
    } catch (err) {
      next(err);
    }
  });

  router.post('/settings/intro-video', uploadPublicVideo.single('video'), async (req, res, next) => {
    try {
      const directUrl =
        typeof (req.body as { url?: unknown })?.url === 'string'
          ? (req.body as { url: string }).url.trim()
          : '';
      let url = '';
      if (req.file) {
        url = `/uploads/public/${req.file.filename}`;
      } else if (/^(https:\/\/|\/uploads\/)/i.test(directUrl)) {
        url = directUrl;
      } else {
        res.status(400).json({ error: 'Selecione um arquivo de vídeo válido (MP4, WebM ou MOV).' });
        return;
      }
      await getDb().run(
        'UPDATE platform_settings SET intro_video_url = ?, updated_at = ? WHERE id = 1',
        url,
        nowIso(),
      );
      res.json({ ok: true, url });
    } catch (err) {
      next(err);
    }
  });

  // Google Calendar & Meet OAuth management
  router.get('/integrations/google/status', async (_req, res, next) => {
    try {
      res.json(await new GoogleCalendarMeetProvider(getDb()).getConnectionStatus());
    } catch (err) {
      next(err);
    }
  });

  router.get('/integrations/google/auth-url', (req, res) => {
    try {
      const url = GoogleCalendarMeetProvider.buildAuthorizationUrl(req.user!.id);
      res.json({ url });
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Integração Google não configurada.',
      });
    }
  });

  router.post('/integrations/google/disconnect', async (req, res, next) => {
    try {
      const db = getDb();
      await new GoogleCalendarMeetProvider(db).disconnect();
      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'integration.google.disconnected',
        entityType: 'integration',
        summary: 'Conta Google desconectada pela administradora.',
        ipAddress: req.ip,
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Database Backups
  router.get('/system/backups', (_req, res) => {
    res.json({ backups: listDatabaseBackups() });
  });

  router.post('/system/backups', async (req, res, next) => {
    try {
      const db = getDb();
      const backupInfo = await createDatabaseBackup(db);
      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'system.backup_created',
        entityType: 'backup',
        summary: `Backup gerado: ${backupInfo.filename}`,
        ipAddress: req.ip,
      });
      res.status(201).json({ backup: backupInfo });
    } catch (err) {
      next(err);
    }
  });

  router.get('/system/backups/:filename', (req, res) => {
    const safeName = path.basename(req.params.filename);
    const fullPath = path.join(env.backupsDir, safeName);
    if ((!safeName.endsWith('.db') && !safeName.endsWith('.json')) || !fs.existsSync(fullPath)) {
      res.status(404).json({ error: 'Arquivo de backup não encontrado.' });
      return;
    }
    res.download(fullPath, safeName);
  });

  // Dedicated Payment Gateways Configuration Routes
  function maskSecret(val: string): string {
    if (!val) return '';
    if (val.length <= 8) return '••••••';
    return `${val.slice(0, 4)}••••${val.slice(-4)}`;
  }

  function currentEnvForProvider(provider: GatewayName): Record<string, string> {
    if (provider === 'mercadopago') {
      return {
        accessToken: env.mercadoPagoAccessToken,
        publicKey: env.mercadoPagoPublicKey,
        webhookSecret: env.mercadoPagoWebhookSecret,
      };
    }
    if (provider === 'efi') {
      return {
        clientId: env.efiClientId,
        clientSecret: env.efiClientSecret,
        pixKey: env.efiPixKey,
        webhookHmacSecret: env.efiWebhookHmacSecret,
      };
    }
    return {
      secretKey: env.stripeSecretKey,
      webhookSecret: env.stripeWebhookSecret,
    };
  }

  router.get('/gateways', async (req, res, next) => {
    try {
      const db = getDb();
      await syncGatewayConfigsFromDb(db);
      const s = await db.get<{
        active_payment_gateway: string;
        card_fee_passthrough_enabled: number;
        card_max_installments: number;
        card_interest_free_installments: number;
        card_fee_rates_json: string;
      }>(
        'SELECT active_payment_gateway, card_fee_passthrough_enabled, card_max_installments, card_interest_free_installments, card_fee_rates_json FROM platform_settings WHERE id = 1',
      );

      const hostHeader = req.get('host') || '';
      const runtimeBaseUrl =
        env.appUrl && !env.appUrl.includes('localhost')
          ? env.appUrl
          : hostHeader && !hostHeader.includes('localhost')
            ? `${req.protocol}://${hostHeader}`
            : 'https://www.camilamentoriaelo.site';

      const publicFieldKeys: Record<GatewayName, string[]> = {
        mercadopago: ['accessToken', 'publicKey', 'webhookSecret'],
        efi: ['clientId', 'clientSecret', 'pixKey', 'webhookHmacSecret'],
        stripe: ['secretKey', 'webhookSecret'],
      };

      const statuses = listGatewayStatuses();
      const gateways = await Promise.all(
        statuses.map(async (st) => {
          const stored = await readStoredGatewayCredentials(db, st.name);
          const effectiveCreds = { ...currentEnvForProvider(st.name), ...stored.credentials };
          const fields = publicFieldKeys[st.name].reduce(
            (acc, key) => {
              const val = effectiveCreds[key] ?? '';
              acc[key] = { configured: Boolean(val), masked: maskSecret(val) };
              return acc;
            },
            {} as Record<string, { configured: boolean; masked: string }>,
          );

          return {
            ...st,
            enabled: stored.enabled || s?.active_payment_gateway === st.name,
            sandbox: st.name === 'efi' ? env.efiSandbox : stored.sandbox,
            fields,
            ...(st.name === 'mercadopago'
              ? {
                  oauth: {
                    appConfigured: isMercadoPagoOAuthAppConfigured(),
                    redirectUri: getMercadoPagoRedirectUri(runtimeBaseUrl),
                    ...extractMpOAuthMeta(effectiveCreds),
                  },
                }
              : {}),
          };
        }),
      );

      res.json({
        activeGateway: s?.active_payment_gateway ?? 'none',
        productionWebhookUrl: `${runtimeBaseUrl.replace(/\/+$/, '')}/api/webhooks/mercadopago`,
        cardFees: normalizeCardFeeConfig(s),
        gateways,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/integrations/mercadopago/auth-url', (req, res) => {
    try {
      const hostHeader = req.get('host') || '';
      const runtimeOrigin = hostHeader ? `${req.protocol}://${hostHeader}` : undefined;
      const result = buildMercadoPagoAuthorizationUrl(req.user!.id, runtimeOrigin);
      res.json(result);
    } catch (err: unknown) {
      res.status(400).json({
        error:
          err instanceof Error
            ? err.message
            : 'Aplicativo Mercado Pago OAuth ainda não configurado no servidor.',
      });
    }
  });

  router.post('/integrations/mercadopago/disconnect', async (req, res, next) => {
    try {
      const db = getDb();
      await disconnectMercadoPagoOAuth(db);
      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'integration.mercadopago.disconnected',
        entityType: 'gateway',
        entityId: 'mercadopago',
        summary: 'Conta Mercado Pago desconectada pela administradora.',
        ipAddress: req.ip,
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  const cardFeesUpdateSchema = z.object({
    passThroughEnabled: z.boolean(),
    maxInstallments: z.number().int().min(1).max(12),
    interestFreeInstallments: z.number().int().min(0).max(12).optional().default(0),
    ratesByInstallment: z.record(z.number().min(0).max(49.99)).optional(),
  });

  router.put('/gateways/card-fees', async (req, res, next) => {
    try {
      const parsed = cardFeesUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message ?? 'Configuração de taxas do cartão inválida.',
        });
        return;
      }

      // Lock ratesByInstallment to the official Mercado Pago fee table
      const normalized = normalizeCardFeeConfig({
        passThroughEnabled: parsed.data.passThroughEnabled,
        maxInstallments: parsed.data.maxInstallments,
        interestFreeInstallments: parsed.data.interestFreeInstallments,
      });
      const db = getDb();
      await db.run(
        `UPDATE platform_settings
         SET card_fee_passthrough_enabled = ?,
             card_max_installments = ?,
             card_interest_free_installments = ?,
             card_fee_rates_json = ?,
             updated_at = ?
         WHERE id = 1`,
        normalized.passThroughEnabled ? 1 : 0,
        normalized.maxInstallments,
        normalized.interestFreeInstallments,
        JSON.stringify(normalized.ratesByInstallment),
        nowIso(),
      );

      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'gateway.card_fees_updated',
        entityType: 'platform_settings',
        summary: `Taxas de cartão atualizadas: repasse ${normalized.passThroughEnabled ? 'ATIVADO' : 'DESATIVADO'}, até ${normalized.maxInstallments}x, sem juros ${normalized.interestFreeInstallments > 0 ? `até ${normalized.interestFreeInstallments}x` : 'desativado'}.`,
        ipAddress: req.ip,
      });

      res.json({ ok: true, cardFees: normalized });
    } catch (err) {
      next(err);
    }
  });

  const gatewayConfigSchema = z.object({
    enabled: z.boolean().default(true),
    sandbox: z.boolean().default(false),
    makeActive: z.boolean().optional(),
    credentials: z.record(z.string()).default({}),
  });

  router.put('/gateways/:provider', async (req, res, next) => {
    try {
      const provider = req.params.provider as GatewayName;
      if (!['mercadopago', 'efi', 'stripe'].includes(provider)) {
        res.status(400).json({ error: 'Gateway inválido.' });
        return;
      }

      const parsed = gatewayConfigSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Dados inválidos de configuração.' });
        return;
      }

      const db = getDb();
      const prev = await readStoredGatewayCredentials(db, provider);
      const merged: Record<string, string> = {
        ...currentEnvForProvider(provider),
        ...prev.credentials,
      };

      for (const [key, rawVal] of Object.entries(parsed.data.credentials)) {
        const trimmed = rawVal.trim();
        if (trimmed === '__CLEAR__') {
          merged[key] = '';
        } else if (trimmed.length > 0) {
          merged[key] = trimmed;
        }
      }

      if (provider === 'mercadopago' && parsed.data.credentials.accessToken?.trim()) {
        merged.connectionMode = 'manual';
        delete merged.refreshToken;
        delete merged.tokenExpiresAt;
        delete merged.oauthUserId;
        delete merged.oauthEmail;
        delete merged.oauthNickname;
        delete merged.connectedAt;
      }

      await saveStoredGatewayConfig(db, provider, {
        enabled: parsed.data.enabled,
        sandbox: parsed.data.sandbox,
        credentials: merged,
      });

      if (parsed.data.makeActive && parsed.data.enabled) {
        await db.run(
          'UPDATE platform_settings SET active_payment_gateway = ?, updated_at = ? WHERE id = 1',
          provider,
          nowIso(),
        );
      } else if (!parsed.data.enabled) {
        const cur = await db.get<{ active_payment_gateway: string }>(
          'SELECT active_payment_gateway FROM platform_settings WHERE id = 1',
        );
        if (cur?.active_payment_gateway === provider) {
          await db.run(
            "UPDATE platform_settings SET active_payment_gateway = 'none', updated_at = ? WHERE id = 1",
            nowIso(),
          );
        }
      }

      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'gateway.updated',
        entityType: 'gateway',
        entityId: provider,
        summary: `Credenciais/status do gateway ${provider} atualizados.`,
        ipAddress: req.ip,
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/gateways/active', async (req, res, next) => {
    try {
      const schema = z.object({
        activeGateway: z.enum(['none', 'mercadopago', 'efi', 'stripe']),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Gateway inválido.' });
        return;
      }

      const db = getDb();
      await db.run(
        'UPDATE platform_settings SET active_payment_gateway = ?, updated_at = ? WHERE id = 1',
        parsed.data.activeGateway,
        nowIso(),
      );

      if (parsed.data.activeGateway !== 'none') {
        const cur = await readStoredGatewayCredentials(db, parsed.data.activeGateway);
        await saveStoredGatewayConfig(db, parsed.data.activeGateway, {
          enabled: true,
          sandbox: cur.sandbox,
          credentials: cur.credentials,
        });
      }

      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'gateway.active_changed',
        entityType: 'platform_settings',
        summary: `Gateway ativo alterado para ${parsed.data.activeGateway}.`,
        ipAddress: req.ip,
      });

      res.json({ ok: true, activeGateway: parsed.data.activeGateway });
    } catch (err) {
      next(err);
    }
  });

  router.post('/gateways/mercadopago/test', async (_req, res) => {
    try {
      await ensureFreshMercadoPagoToken(getDb()).catch(() => null);
      const adapter = new MercadoPagoAdapter();
      const result = await adapter.testConnection();
      if (!result.ok) {
        res.status(400).json(result);
        return;
      }
      res.json(result);
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Falha ao consultar API do Mercado Pago.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // Testimonials CRUD (Landing Page Social Proof)
  // ---------------------------------------------------------------------------
  const testimonialSchema = z.object({
    authorName: z.string().min(2, 'Informe o nome da aluna.').max(120),
    authorRole: z.string().max(120).optional().default(''),
    quote: z.string().min(10, 'Escreva o depoimento (mínimo 10 caracteres).').max(800),
    rating: z.number().int().min(1).max(5).optional().default(5),
    photos: z.array(z.string().trim()).max(2, 'Máximo de 2 fotos.').optional().default([]),
    status: z.enum(['pending', 'approved', 'rejected']).optional().default('approved'),
    featured: z.boolean().optional().default(true),
    sortOrder: z.number().int().min(0).max(9999).optional().default(0),
  });

  router.get('/testimonials', async (_req, res, next) => {
    try {
      const db = getDb();
      const rows = await db.all<Record<string, unknown>>(
        `SELECT * FROM testimonials
         ORDER BY CASE WHEN status = 'pending' THEN 0 ELSE 1 END, sort_order ASC, created_at DESC`,
      );
      res.json({
        testimonials: rows.map((r) => ({
          ...r,
          featured: r.featured === 1,
          photos: parseTestimonialPhotos(r.photos_json),
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/testimonials', async (req, res, next) => {
    try {
      const parsed = testimonialSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }

      const db = getDb();
      const d = parsed.data;
      const id = newId();
      const now = nowIso();
      await db.run(
        `INSERT INTO testimonials (
          id, author_name, author_role, quote, rating, photos_json, featured, sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        d.authorName.trim(),
        d.authorRole.trim(),
        d.quote.trim(),
        d.rating,
        JSON.stringify(d.photos),
        d.featured ? 1 : 0,
        d.sortOrder,
        now,
        now,
      );

      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'testimonial.created',
        entityType: 'testimonial',
        entityId: id,
        summary: `Depoimento de "${d.authorName.trim()}" adicionado.`,
        ipAddress: req.ip,
      });

      const created = await db.get<Record<string, unknown>>(
        'SELECT * FROM testimonials WHERE id = ?',
        id,
      );
      res.status(201).json({
        testimonial: created
          ? {
              ...created,
              featured: created.featured === 1,
              photos: parseTestimonialPhotos(created.photos_json),
            }
          : null,
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/testimonials/:id', async (req, res, next) => {
    try {
      const parsed = testimonialSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }

      const db = getDb();
      const existing = await db.get<{ id: string }>(
        'SELECT id FROM testimonials WHERE id = ?',
        req.params.id,
      );
      if (!existing) {
        res.status(404).json({ error: 'Depoimento não encontrado.' });
        return;
      }

      const d = parsed.data;
      await db.run(
        `UPDATE testimonials
         SET author_name = ?, author_role = ?, quote = ?, rating = ?, photos_json = ?, status = ?, featured = ?, sort_order = ?, updated_at = ?
         WHERE id = ?`,
        d.authorName.trim(),
        d.authorRole.trim(),
        d.quote.trim(),
        d.rating,
        JSON.stringify(d.photos),
        d.status,
        d.status === 'approved' ? (d.featured ? 1 : 0) : 0,
        d.sortOrder,
        nowIso(),
        existing.id,
      );

      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'testimonial.updated',
        entityType: 'testimonial',
        entityId: existing.id,
        summary: `Depoimento de "${d.authorName.trim()}" atualizado.`,
        ipAddress: req.ip,
      });

      const updated = await db.get<Record<string, unknown>>(
        'SELECT * FROM testimonials WHERE id = ?',
        existing.id,
      );
      res.json({
        testimonial: updated
          ? {
              ...updated,
              featured: updated.featured === 1,
              photos: parseTestimonialPhotos(updated.photos_json),
            }
          : null,
      });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/testimonials/:id', async (req, res, next) => {
    try {
      const db = getDb();
      const existing = await db.get<{ id: string; author_name: string }>(
        'SELECT id, author_name FROM testimonials WHERE id = ?',
        req.params.id,
      );
      if (!existing) {
        res.status(404).json({ error: 'Depoimento não encontrado.' });
        return;
      }

      await db.run('DELETE FROM testimonials WHERE id = ?', existing.id);
      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'testimonial.deleted',
        entityType: 'testimonial',
        entityId: existing.id,
        summary: `Depoimento de "${existing.author_name}" removido.`,
        ipAddress: req.ip,
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
