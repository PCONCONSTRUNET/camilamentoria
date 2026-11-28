import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { getPublicVapidKey } from '../services/notifications/WebPushService.js';
import { listGatewayStatuses } from '../services/payments/PaymentService.js';
import { env } from '../config/env.js';

export function createPublicRouter(getDb: () => DatabaseSync): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    res.json({ status: 'ok', timezone: env.timezone, environment: env.nodeEnv });
  });

  router.get('/config', (_req, res) => {
    const db = getDb();
    const settings = db.prepare('SELECT * FROM platform_settings WHERE id = 1').get() as Record<
      string,
      unknown
    >;

    const gateways = listGatewayStatuses().map((g) => ({
      name: g.name,
      label: g.label,
      configured: g.configured,
      supportedMethods: g.supportedMethods,
    }));

    const vapid = getPublicVapidKey();

    res.json({
      platformName: settings.platform_name,
      platformTagline: settings.platform_tagline,
      logoVariant: settings.logo_variant,
      primaryColor: settings.primary_color,
      accentColor: settings.accent_color,
      contact: {
        whatsappNumber: settings.whatsapp_number,
        contactEmail: settings.contact_email,
        instagramUrl: settings.instagram_url,
        youtubeUrl: settings.youtube_url,
        otherSocialUrl: settings.other_social_url,
        attendanceHours: settings.attendance_hours,
        supportMessage: settings.support_message,
      },
      mentorshipJoinLeadMinutes: settings.mentorship_join_lead_minutes,
      activePaymentGateway: settings.active_payment_gateway,
      availableGateways: gateways,
      termsOfUse: settings.terms_of_use,
      privacyPolicy: settings.privacy_policy,
      refundPolicy: settings.refund_policy,
      introVideo: {
        title: String(settings.intro_video_title ?? ''),
        description: String(settings.intro_video_description ?? ''),
        url: String(settings.intro_video_url ?? ''),
      },
      vapidPublicKey: vapid.publicKey,
      isDevelopment: !env.isProd,
    });
  });

  router.get('/products', (_req, res) => {
    const db = getDb();
    const products = db
      .prepare(
        `SELECT id, slug, name, description, cover_image_url, price_cents, currency,
                billing_cycle, mentorship_format,
                individual_mentorships_count, group_mentorships_access, access_duration_days, featured, show_on_landing
         FROM products
         WHERE status = 'active' AND show_on_landing = 1
         ORDER BY featured DESC, sort_order ASC, created_at DESC`,
      )
      .all() as Array<Record<string, unknown>>;

    res.json({
      products: products.map((p) => ({
        ...p,
        group_mentorships_access: p.group_mentorships_access === 1,
        featured: p.featured === 1,
        show_on_landing: p.show_on_landing !== 0,
      })),
    });
  });

  router.get('/products/:slug', (req, res) => {
    const db = getDb();
    const rawSlug = String(req.params.slug || '')
      .trim()
      .replace(/^checkout-/i, '');
    const product = db
      .prepare(
        `SELECT id, slug, name, description, cover_image_url, price_cents, currency,
                billing_cycle, mentorship_format,
                individual_mentorships_count, group_mentorships_access, access_duration_days, featured, show_on_landing
         FROM products
         WHERE (LOWER(slug) = LOWER(?) OR id = ?) AND status = 'active'
         LIMIT 1`,
      )
      .get(rawSlug, rawSlug) as Record<string, unknown> | undefined;

    if (!product) {
      res.status(404).json({ error: 'Produto não encontrado ou indisponível.' });
      return;
    }

    const modules = db
      .prepare(
        `SELECT m.id, m.title, m.description
         FROM modules m
         JOIN product_modules pm ON pm.module_id = m.id
         WHERE pm.product_id = ? AND m.status = 'published'
         ORDER BY m.sort_order ASC`,
      )
      .all(String(product.id));

    res.json({
      product: {
        ...product,
        group_mentorships_access: product.group_mentorships_access === 1,
        featured: product.featured === 1,
        modules,
      },
    });
  });

  router.get('/certificates/verify/:code', (req, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    if (!code) {
      res.status(400).json({ valid: false, error: 'Informe o código de autenticidade.' });
      return;
    }

    const db = getDb();
    const row = db
      .prepare(
        `SELECT c.certificate_code, c.participant_name, c.program_name,
                c.workload_hours, c.completion_date, c.sessions_completed, c.issued_at
         FROM certificates c
         WHERE UPPER(c.certificate_code) = ?
         LIMIT 1`,
      )
      .get(code) as
      | {
          certificate_code: string;
          participant_name: string;
          program_name: string;
          workload_hours: number;
          completion_date: string;
          sessions_completed: number;
          issued_at: string;
        }
      | undefined;

    if (!row) {
      res.status(404).json({
        valid: false,
        error: 'Certificado não encontrado ou revogado. Confira o código digitado.',
      });
      return;
    }

    res.json({
      valid: true,
      certificate: {
        certificateCode: row.certificate_code,
        participantName: row.participant_name,
        programName: row.program_name,
        workloadHours: row.workload_hours,
        completionDate: row.completion_date,
        sessionsCompleted: row.sessions_completed,
        issuedAt: row.issued_at,
      },
    });
  });

  return router;
}
