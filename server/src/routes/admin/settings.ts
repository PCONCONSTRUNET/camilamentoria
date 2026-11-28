import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import type { DatabaseSync } from 'node:sqlite';
import { env } from '../../config/env.js';
import { nowIso } from '../../utils/timezone.js';
import { GoogleCalendarMeetProvider } from '../../services/conference/GoogleCalendarMeetProvider.js';
import { LiveKitPlaceholderProvider } from '../../services/conference/LiveKitPlaceholderProvider.js';
import {
  listGatewayStatuses,
  readStoredGatewayCredentials,
  saveStoredGatewayConfig,
} from '../../services/payments/PaymentService.js';
import type { GatewayName } from '../../services/payments/PaymentGateway.js';
import { createDatabaseBackup, listDatabaseBackups } from '../../db/backup.js';
import { recordAuditLog } from '../../services/audit.js';
import { uploadPublicImage, uploadPublicVideo } from '../../utils/uploads.js';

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
});

export function createAdminSettingsRouter(getDb: () => DatabaseSync): Router {
  const router = Router();

  router.get('/settings', (_req, res) => {
    const db = getDb();
    const s = db.prepare('SELECT * FROM platform_settings WHERE id = 1').get() as Record<
      string,
      unknown
    >;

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
        updatedAt: s.updated_at,
      },
      integrations: {
        google: new GoogleCalendarMeetProvider(db).getConnectionStatus(),
        gateways: listGatewayStatuses(),
        livekitReady: LiveKitPlaceholderProvider.isConfigured(),
        vapidConfigured: Boolean(env.vapidPublicKey && env.vapidPrivateKey),
        smtpConfigured: Boolean(env.smtpHost && env.smtpUser),
      },
    });
  });

  router.put('/settings', (req, res) => {
    const parsed = settingsUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Configurações inválidas.' });
      return;
    }

    const db = getDb();
    const d = parsed.data;
    db.prepare(
      `UPDATE platform_settings
       SET platform_name = ?, platform_tagline = ?, logo_variant = ?, primary_color = ?, accent_color = ?,
           whatsapp_number = ?, contact_email = ?, instagram_url = ?, youtube_url = ?, other_social_url = ?,
           attendance_hours = ?, support_message = ?, mentorship_join_lead_minutes = ?,
           reminder_offsets_json = ?, active_payment_gateway = ?, terms_of_use = ?, privacy_policy = ?, refund_policy = ?,
           intro_video_title = ?, intro_video_description = ?, intro_video_url = ?, updated_at = ?
       WHERE id = 1`,
    ).run(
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
      nowIso(),
    );

    recordAuditLog(db, {
      actorId: req.user!.id,
      actorRole: 'admin',
      action: 'settings.updated',
      entityType: 'platform_settings',
      summary: 'Configurações administrativas atualizadas.',
      ipAddress: req.ip,
    });

    res.json({ ok: true });
  });

  router.post('/settings/logo', uploadPublicImage.single('logo'), (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'Selecione uma imagem de logomarca válida.' });
      return;
    }
    res.json({ ok: true, url: `/uploads/public/${req.file.filename}` });
  });

  router.post('/settings/intro-video', uploadPublicVideo.single('video'), (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'Selecione um arquivo de vídeo válido (MP4, WebM ou MOV).' });
      return;
    }
    const url = `/uploads/public/${req.file.filename}`;
    getDb()
      .prepare('UPDATE platform_settings SET intro_video_url = ?, updated_at = ? WHERE id = 1')
      .run(url, nowIso());
    res.json({ ok: true, url });
  });

  // Google Calendar & Meet OAuth management
  router.get('/integrations/google/status', (_req, res) => {
    res.json(new GoogleCalendarMeetProvider(getDb()).getConnectionStatus());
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

  router.post('/integrations/google/disconnect', (req, res) => {
    const db = getDb();
    new GoogleCalendarMeetProvider(db).disconnect();
    recordAuditLog(db, {
      actorId: req.user!.id,
      actorRole: 'admin',
      action: 'integration.google.disconnected',
      entityType: 'integration',
      summary: 'Conta Google desconectada pela administradora.',
      ipAddress: req.ip,
    });
    res.json({ ok: true });
  });

  // Database Backups
  router.get('/system/backups', (_req, res) => {
    res.json({ backups: listDatabaseBackups() });
  });

  router.post('/system/backups', async (req, res, next) => {
    try {
      const db = getDb();
      const backupInfo = await createDatabaseBackup(db);
      recordAuditLog(db, {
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
    if (!safeName.endsWith('.db') || !fs.existsSync(fullPath)) {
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

  router.get('/gateways', (_req, res) => {
    const db = getDb();
    const s = db
      .prepare('SELECT active_payment_gateway FROM platform_settings WHERE id = 1')
      .get() as { active_payment_gateway: string } | undefined;

    const statuses = listGatewayStatuses();
    const gateways = statuses.map((st) => {
      const stored = readStoredGatewayCredentials(db, st.name);
      const effectiveCreds = { ...currentEnvForProvider(st.name), ...stored.credentials };
      const fields = Object.entries(effectiveCreds).reduce(
        (acc, [key, val]) => {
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
      };
    });

    res.json({
      activeGateway: s?.active_payment_gateway ?? 'none',
      gateways,
    });
  });

  const gatewayConfigSchema = z.object({
    enabled: z.boolean().default(true),
    sandbox: z.boolean().default(true),
    makeActive: z.boolean().optional(),
    credentials: z.record(z.string()).default({}),
  });

  router.put('/gateways/:provider', (req, res) => {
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
    const prev = readStoredGatewayCredentials(db, provider);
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

    saveStoredGatewayConfig(db, provider, {
      enabled: parsed.data.enabled,
      sandbox: parsed.data.sandbox,
      credentials: merged,
    });

    if (parsed.data.makeActive && parsed.data.enabled) {
      db.prepare('UPDATE platform_settings SET active_payment_gateway = ?, updated_at = ? WHERE id = 1').run(
        provider,
        nowIso(),
      );
    } else if (!parsed.data.enabled) {
      const cur = db
        .prepare('SELECT active_payment_gateway FROM platform_settings WHERE id = 1')
        .get() as { active_payment_gateway: string } | undefined;
      if (cur?.active_payment_gateway === provider) {
        db.prepare("UPDATE platform_settings SET active_payment_gateway = 'none', updated_at = ? WHERE id = 1").run(
          nowIso(),
        );
      }
    }

    recordAuditLog(db, {
      actorId: req.user!.id,
      actorRole: 'admin',
      action: 'gateway.updated',
      entityType: 'gateway',
      entityId: provider,
      summary: `Credenciais/status do gateway ${provider} atualizados.`,
      ipAddress: req.ip,
    });

    res.json({ ok: true });
  });

  router.post('/gateways/active', (req, res) => {
    const schema = z.object({
      activeGateway: z.enum(['none', 'mercadopago', 'efi', 'stripe']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Gateway inválido.' });
      return;
    }

    const db = getDb();
    db.prepare('UPDATE platform_settings SET active_payment_gateway = ?, updated_at = ? WHERE id = 1').run(
      parsed.data.activeGateway,
      nowIso(),
    );

    if (parsed.data.activeGateway !== 'none') {
      const cur = readStoredGatewayCredentials(db, parsed.data.activeGateway);
      saveStoredGatewayConfig(db, parsed.data.activeGateway, {
        enabled: true,
        sandbox: cur.sandbox,
        credentials: cur.credentials,
      });
    }

    recordAuditLog(db, {
      actorId: req.user!.id,
      actorRole: 'admin',
      action: 'gateway.active_changed',
      entityType: 'platform_settings',
      summary: `Gateway ativo alterado para ${parsed.data.activeGateway}.`,
      ipAddress: req.ip,
    });

    res.json({ ok: true, activeGateway: parsed.data.activeGateway });
  });

  return router;
}
