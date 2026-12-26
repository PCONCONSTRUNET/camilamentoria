import { Router } from 'express';
import type { DbClient } from '../db/connection.js';
import { getPublicVapidKey } from '../services/notifications/WebPushService.js';
import { expireStalePendingPayments, listGatewayStatuses, syncGatewayConfigsFromDb } from '../services/payments/PaymentService.js';
import { validateAndCalculateCoupon } from '../services/payments/CouponService.js';
import { normalizeCardFeeConfig } from '../services/payments/CardFeeService.js';
import { createRateLimiter } from '../middleware/auth.js';
import { env } from '../config/env.js';
import { parseTestimonialPhotos } from '../utils/uploads.js';

export function createPublicRouter(getDb: () => DbClient): Router {
  const router = Router();
  const certVerifyLimiter = createRateLimiter(30, 5 * 60_000);
  const couponLimiter = createRateLimiter(30, 15 * 60_000);
  const linkLookupLimiter = createRateLimiter(60, 5 * 60_000);

  router.get('/health', (_req, res) => {
    res.json({ status: 'ok', timezone: env.timezone, environment: env.nodeEnv, db: getDb().kind });
  });

  router.get('/config', async (req, res, next) => {
    try {
      const db = getDb();
      const [settings] = await Promise.all([
        db.get<Record<string, unknown>>('SELECT * FROM platform_settings WHERE id = 1') as Promise<
          Record<string, unknown>
        >,
        syncGatewayConfigsFromDb(db),
      ]);

      const gateways = listGatewayStatuses().map((g) => ({
        name: g.name,
        label: g.label,
        configured: g.configured,
        supportedMethods: g.supportedMethods,
      }));

      const vapid = getPublicVapidKey();
      if (req.query.cached === '1') {
        res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=86400');
      }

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
        cardFees: normalizeCardFeeConfig(settings),
        termsOfUse: settings.terms_of_use,
        privacyPolicy: settings.privacy_policy,
        refundPolicy: settings.refund_policy,
        introVideo: {
          title: String(settings.intro_video_title ?? ''),
          description: String(settings.intro_video_description ?? ''),
          url: String(settings.intro_video_url ?? ''),
        },
        mentorBio: {
          title: String(settings.mentor_bio_title ?? ''),
          text: String(settings.mentor_bio_text ?? ''),
          photoUrl: String(settings.mentor_photo_url ?? ''),
        },
        mercadoPagoPublicKey: env.mercadoPagoPublicKey || null,
        vapidPublicKey: vapid.publicKey,
        oneSignalAppId: env.oneSignalAppId || null,
        oneSignalSafariWebId: env.oneSignalSafariWebId || null,
        isDevelopment: !env.isProd,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/products', async (req, res, next) => {
    try {
      const db = getDb();
      const includeAll = req.query.all === '1' || req.query.all === 'true';
      const whereClause = includeAll
        ? "WHERE status = 'active'"
        : "WHERE status = 'active' AND show_on_landing = 1";

      const products = await db.all<Record<string, unknown>>(
        `SELECT id, slug, name, description, cover_image_url, price_cents, original_price_cents, currency,
                billing_cycle, mentorship_format,
                individual_mentorships_count, group_mentorships_access, access_duration_days, featured, show_on_landing
         FROM products
         ${whereClause}
         ORDER BY sort_order ASC, created_at DESC`,
      );

      // Instant first paint on the landing page, which also requests the uncached list to correct it
      if (req.query.cached === '1') {
        res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=86400');
      }

      res.json({
        products: products.map((p) => ({
          ...p,
          group_mentorships_access: p.group_mentorships_access === 1,
          featured: p.featured === 1,
          show_on_landing: p.show_on_landing !== 0,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/mentor-certificates', async (_req, res, next) => {
    try {
      const db = getDb();
      const rows = await db.all<Record<string, unknown>>(
        `SELECT id, title, institution, issued_year, description, file_url, mime_type, sort_order
         FROM mentor_certificates
         WHERE featured = 1
         ORDER BY sort_order ASC, created_at DESC`,
      );
      res.json({ certificates: rows });
    } catch (err) {
      next(err);
    }
  });

  router.get('/testimonials', async (_req, res, next) => {
    try {
      const db = getDb();
      const rows = await db.all<Record<string, unknown>>(
        `SELECT id, author_name, author_role, quote, rating, photos_json, sort_order
         FROM testimonials
         WHERE featured = 1 AND status = 'approved'
         ORDER BY sort_order ASC, created_at DESC`,
      );
      res.json({
        testimonials: rows.map((r) => ({
          id: r.id,
          author_name: r.author_name,
          author_role: r.author_role,
          quote: r.quote,
          rating: r.rating,
          sort_order: r.sort_order,
          photos: parseTestimonialPhotos(r.photos_json),
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/coupons/validate', couponLimiter, async (req, res, next) => {
    try {
      const code = typeof req.body?.code === 'string' ? req.body.code : '';
      const productId = typeof req.body?.productId === 'string' ? req.body.productId.trim() : '';
      const paymentLinkSlug =
        typeof req.body?.paymentLinkSlug === 'string'
          ? req.body.paymentLinkSlug.trim().toLowerCase()
          : '';
      const email = typeof req.body?.email === 'string' ? req.body.email : undefined;
      const cpf = typeof req.body?.cpf === 'string' ? req.body.cpf : undefined;

      if (!code.trim() || (!productId && !paymentLinkSlug)) {
        res.status(400).json({ error: 'Informe o cupom e o item selecionado.' });
        return;
      }

      const db = getDb();
      await expireStalePendingPayments(db);

      let targetPriceCents: number | null = null;
      if (paymentLinkSlug) {
        const link = await db.get<{ amount_cents: number }>(
          'SELECT amount_cents FROM payment_links WHERE LOWER(slug) = ? AND active = 1 LIMIT 1',
          paymentLinkSlug,
        );
        if (!link) {
          res.status(404).json({ error: 'Link de pagamento não encontrado ou encerrado.' });
          return;
        }
        targetPriceCents = link.amount_cents;
      } else {
        const product = await db.get<{ id: string; price_cents: number }>(
          "SELECT id, price_cents FROM products WHERE id = ? AND status = 'active' LIMIT 1",
          productId,
        );
        if (!product) {
          res.status(404).json({ error: 'Produto não encontrado.' });
          return;
        }
        targetPriceCents = product.price_cents;
      }

      const check = await validateAndCalculateCoupon(db, code, targetPriceCents, undefined, {
        userId: req.user?.id ?? null,
        email,
        cpf,
      });
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }

      res.json({ valid: true, coupon: check.data });
    } catch (err) {
      next(err);
    }
  });

  router.get('/products/:slug', async (req, res, next) => {
    try {
      const db = getDb();
      const rawSlug = String(req.params.slug || '')
        .trim()
        .replace(/^checkout-/i, '');
      const product = await db.get<Record<string, unknown>>(
        `SELECT id, slug, name, description, cover_image_url, price_cents, original_price_cents, currency,
                billing_cycle, mentorship_format,
                individual_mentorships_count, group_mentorships_access, access_duration_days, featured, show_on_landing
         FROM products
         WHERE (LOWER(slug) = LOWER(?) OR id = ?) AND status = 'active'
         LIMIT 1`,
        rawSlug,
        rawSlug,
      );

      if (!product) {
        res.status(404).json({ error: 'Produto não encontrado ou indisponível.' });
        return;
      }

      const modules = await db.all(
        `SELECT m.id, m.description,
                CASE WHEN m.coming_soon = 1 THEN m.title || ' (em breve)' ELSE m.title END AS title
         FROM modules m
         JOIN product_modules pm ON pm.module_id = m.id
         WHERE pm.product_id = ? AND (m.status = 'published' OR m.coming_soon = 1)
         ORDER BY m.sort_order ASC`,
        String(product.id),
      );

      res.json({
        product: {
          ...product,
          group_mentorships_access: product.group_mentorships_access === 1,
          featured: product.featured === 1,
          modules,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/certificates/verify/:code', certVerifyLimiter, async (req, res, next) => {
    try {
      const code = String(req.params.code || '').trim().toUpperCase();
      if (!code) {
        res.status(400).json({ valid: false, error: 'Informe o código de autenticidade.' });
        return;
      }

      const db = getDb();
      const row = await db.get<{
        certificate_code: string;
        participant_name: string;
        program_name: string;
        workload_hours: number;
        completion_date: string;
        sessions_completed: number;
        issued_at: string;
      }>(
        `SELECT c.certificate_code, c.participant_name, c.program_name,
                c.workload_hours, c.completion_date, c.sessions_completed, c.issued_at
         FROM certificates c
         WHERE UPPER(c.certificate_code) = ?
         LIMIT 1`,
        code,
      );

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
    } catch (err) {
      next(err);
    }
  });

  router.get('/payment-links/:slug', linkLookupLimiter, async (req, res, next) => {
    try {
      const db = getDb();
      const slug = String(req.params.slug || '').trim().toLowerCase();
      const row = await db.get<{
        id: string;
        slug: string;
        title: string;
        description: string;
        amount_cents: number;
        product_id: string | null;
        product_name: string | null;
        allow_pix: number;
        allow_card: number;
        active: number;
      }>(
        `SELECT pl.id, pl.slug, pl.title, pl.description, pl.amount_cents, pl.product_id,
                pl.allow_pix, pl.allow_card, pl.active, pr.name AS product_name
         FROM payment_links pl
         LEFT JOIN products pr ON pr.id = pl.product_id
         WHERE LOWER(pl.slug) = ? AND pl.active = 1
         LIMIT 1`,
        slug,
      );

      if (!row) {
        res.status(404).json({ error: 'Link de pagamento não encontrado ou indisponível no momento.' });
        return;
      }

      res.json({
        paymentLink: {
          id: row.id,
          slug: row.slug,
          title: row.title,
          description: row.description,
          amountCents: row.amount_cents,
          productId: row.product_id,
          productName: row.product_name ?? null,
          allowPix: row.allow_pix === 1,
          allowCard: row.allow_card === 1,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
