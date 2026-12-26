import { Router } from 'express';
import { z } from 'zod';
import { withTransaction, type DbClient } from '../../db/connection.js';
import { newId } from '../../utils/crypto.js';
import { nowIso } from '../../utils/timezone.js';
import { uploadLessonMedia, uploadPublicImage } from '../../utils/uploads.js';
import { recordAuditLog } from '../../services/audit.js';
import { notifyUsers } from '../../services/notifications/NotificationService.js';
import { normalizeCouponCode } from '../../services/payments/CouponService.js';
import { createPresignedUpload, isR2Configured, type UploadScope } from '../../services/storage/R2StorageService.js';

const presignSchema = z.object({
  scope: z.enum([
    'cover',
    'logo',
    'mentor-photo',
    'testimonial-photo',
    'mentor-cert',
    'intro-video',
    'lesson-media',
    'generated-pdf',
  ]),
  filename: z.string().min(1).max(240),
  contentType: z.string().min(1).max(160),
  fileSize: z.number().int().positive().optional(),
});

function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

function sanitizeCheckoutSlug(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^\/?(checkout[-\/])?/i, '');
  return slugify(cleaned);
}

const productSchema = z
  .object({
    name: z.string().min(2, 'Nome obrigatório.'),
    slug: z.string().max(100).optional(),
    description: z.string().min(2, 'Descrição obrigatória.'),
    coverImageUrl: z.string().nullable().optional(),
    priceCents: z.number().int().min(0),
    /** Reference price shown struck through on promotions; never charged. */
    originalPriceCents: z.number().int().positive().nullable().optional(),
    billingCycle: z
      .enum(['avulsa', 'mensal', 'trimestral', 'semestral', 'anual', 'personalizado'])
      .default('avulsa'),
    mentorshipFormat: z
      .enum(['individual', 'grupo', 'hibrida', 'conteudo'])
      .default('hibrida'),
    individualMentorshipsCount: z.number().int().min(0).default(0),
    groupMentorshipsAccess: z.boolean().default(false),
    accessDurationDays: z.number().int().positive().nullable().optional(),
    status: z.enum(['active', 'inactive', 'archived']).default('active'),
    featured: z.boolean().default(false),
    showOnLanding: z.boolean().default(true),
    moduleIds: z.array(z.string()).default([]),
  })
  .refine((p) => !p.originalPriceCents || p.originalPriceCents > p.priceCents, {
    message: 'O valor original precisa ser maior que o valor promocional.',
    path: ['originalPriceCents'],
  });

const categorySchema = z.object({
  name: z.string().min(2, 'Nome obrigatório.'),
});

const moduleSchema = z.object({
  title: z.string().min(2, 'Título do módulo obrigatório.'),
  description: z.string().optional().default(''),
  categoryId: z.string().nullable().optional(),
  coverImageUrl: z.string().nullable().optional(),
  status: z.enum(['draft', 'published']).default('draft'),
  comingSoon: z.boolean().default(false),
  productIds: z.array(z.string()).default([]),
});

const lessonSchema = z.object({
  moduleId: z.string().min(1),
  title: z.string().min(2, 'Título da aula obrigatório.'),
  summary: z.string().optional().default(''),
  contentType: z.enum(['video', 'text', 'pdf', 'audio', 'material', 'link', 'exercise']),
  bodyText: z.string().optional().default(''),
  mediaUrl: z.string().optional().default(''),
  storageFilename: z.string().nullable().optional(),
  mimeType: z.string().nullable().optional(),
  fileSizeBytes: z.number().int().nullable().optional(),
  externalUrl: z.string().optional().default(''),
  coverImageUrl: z.string().nullable().optional(),
  durationSeconds: z.number().int().min(0).default(0),
  status: z.enum(['draft', 'published']).default('draft'),
});

const reorderSchema = z.object({
  orderedIds: z.array(z.string().min(1)).min(1),
});

export function createAdminCatalogRouter(getDb: () => DbClient): Router {
  const router = Router();

  router.post('/uploads/presign', async (req, res, next) => {
    try {
      const parsed = presignSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Parâmetros de upload inválidos.' });
        return;
      }
      const result = await createPresignedUpload({
        scope: parsed.data.scope as UploadScope,
        filename: parsed.data.filename,
        contentType: parsed.data.contentType,
        fileSize: parsed.data.fileSize,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/upload-cover', uploadPublicImage.single('file'), (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'Selecione uma imagem PNG, JPG, WEBP ou SVG.' });
      return;
    }
    res.json({ url: `/uploads/public/${req.file.filename}` });
  });

  router.post('/upload-lesson-media', uploadLessonMedia.single('file'), (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'Envie um arquivo de vídeo, áudio, PDF ou material válido.' });
      return;
    }
    res.json({
      storageFilename: req.file.filename,
      mimeType: req.file.mimetype,
      fileSizeBytes: req.file.size,
      originalName: req.file.originalname,
    });
  });

  // Categories
  router.get('/categories', async (_req, res, next) => {
    try {
      const db = getDb();
      const categories = await db.all('SELECT * FROM categories ORDER BY sort_order ASC, name ASC');
      res.json({ categories });
    } catch (err) {
      next(err);
    }
  });

  router.post('/categories', async (req, res, next) => {
    try {
      const parsed = categorySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Nome de categoria inválido.' });
        return;
      }
      const db = getDb();
      const id = newId();
      const slug = `${slugify(parsed.data.name)}-${id.slice(0, 4)}`;
      await db.run(
        'INSERT INTO categories (id, name, slug, sort_order, created_at) VALUES (?, ?, ?, 0, ?)',
        id,
        parsed.data.name.trim(),
        slug,
        nowIso(),
      );
      res.status(201).json({ id, name: parsed.data.name.trim(), slug });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/categories/:id', async (req, res, next) => {
    try {
      await getDb().run('DELETE FROM categories WHERE id = ?', req.params.id);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Products
  router.get('/products', async (_req, res, next) => {
    try {
      const db = getDb();
      const products = await db.all<Record<string, unknown>>(
        "SELECT * FROM products WHERE id != 'custom-link-avulso' ORDER BY sort_order ASC, created_at DESC",
      );

      const links = await db.all<{ product_id: string; module_id: string }>(
        'SELECT product_id, module_id FROM product_modules',
      );

      const moduleMap = new Map<string, string[]>();
      for (const l of links) {
        const list = moduleMap.get(l.product_id) ?? [];
        list.push(l.module_id);
        moduleMap.set(l.product_id, list);
      }

      res.json({
        products: products.map((p) => ({
          ...p,
          group_mentorships_access: p.group_mentorships_access === 1,
          featured: p.featured === 1,
          show_on_landing: p.show_on_landing !== 0,
          moduleIds: moduleMap.get(String(p.id)) ?? [],
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/products', async (req, res, next) => {
    try {
      const parsed = productSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados de produto inválidos.' });
        return;
      }

      const db = getDb();
      const id = newId();
      const now = nowIso();
      const customSlug = parsed.data.slug ? sanitizeCheckoutSlug(parsed.data.slug) : '';
      const slug = customSlug || `${slugify(parsed.data.name)}-${id.slice(0, 4)}`;
      const dupSlug = await db.get('SELECT id FROM products WHERE LOWER(slug) = ? LIMIT 1', slug);
      if (dupSlug) {
        res.status(409).json({ error: 'Já existe um pacote usando esse link de checkout.' });
        return;
      }

      const sessionsCount =
        parsed.data.mentorshipFormat === 'conteudo' ? 0 : parsed.data.individualMentorshipsCount;

      await withTransaction(db, async (tx) => {
        await tx.run(
          `INSERT INTO products (
            id, slug, name, description, cover_image_url, price_cents, original_price_cents, currency,
            billing_cycle, mentorship_format,
            individual_mentorships_count, group_mentorships_access, access_duration_days,
            status, featured, show_on_landing, sort_order, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'BRL', ?, ?, ?, ?, ?, ?, ?, ?,
            (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM products WHERE id != 'custom-link-avulso'), ?, ?)`,
          id,
          slug,
          parsed.data.name.trim(),
          parsed.data.description.trim(),
          parsed.data.coverImageUrl ?? null,
          parsed.data.priceCents,
          parsed.data.originalPriceCents ?? null,
          parsed.data.billingCycle,
          parsed.data.mentorshipFormat,
          sessionsCount,
          parsed.data.groupMentorshipsAccess ? 1 : 0,
          parsed.data.accessDurationDays ?? null,
          parsed.data.status,
          parsed.data.featured ? 1 : 0,
          parsed.data.showOnLanding ? 1 : 0,
          now,
          now,
        );

        for (const modId of parsed.data.moduleIds) {
          await tx.run(
            'INSERT INTO product_modules (product_id, module_id) VALUES (?, ?) ON CONFLICT DO NOTHING',
            id,
            modId,
          );
        }

        await recordAuditLog(tx, {
          actorId: req.user!.id,
          actorRole: 'admin',
          action: 'product.created',
          entityType: 'product',
          entityId: id,
          summary: `Produto criado: ${parsed.data.name}`,
          ipAddress: req.ip,
        });
      });

      res.status(201).json({ id, slug });
    } catch (err) {
      next(err);
    }
  });

  router.put('/products/reorder', async (req, res, next) => {
    try {
      const parsed = reorderSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Lista de ordem inválida.' });
        return;
      }
      await withTransaction(getDb(), async (tx) => {
        for (const [index, id] of parsed.data.orderedIds.entries()) {
          await tx.run('UPDATE products SET sort_order = ? WHERE id = ?', index + 1, id);
        }
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.put('/products/:id', async (req, res, next) => {
    try {
      const parsed = productSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }

      const db = getDb();
      const existing = await db.get<{ id: string; slug: string }>(
        'SELECT id, slug FROM products WHERE id = ?',
        req.params.id,
      );
      if (!existing) {
        res.status(404).json({ error: 'Produto não encontrado.' });
        return;
      }

      const requestedSlug = parsed.data.slug ? sanitizeCheckoutSlug(parsed.data.slug) : '';
      const nextSlug = requestedSlug || existing.slug;
      const dupSlug = await db.get(
        'SELECT id FROM products WHERE LOWER(slug) = ? AND id != ? LIMIT 1',
        nextSlug,
        req.params.id,
      );
      if (dupSlug) {
        res.status(409).json({ error: 'Já existe outro pacote usando esse link de checkout.' });
        return;
      }

      const sessionsCount =
        parsed.data.mentorshipFormat === 'conteudo' ? 0 : parsed.data.individualMentorshipsCount;

      await withTransaction(db, async (tx) => {
        await tx.run(
          `UPDATE products
           SET slug = ?, name = ?, description = ?, cover_image_url = ?, price_cents = ?,
               original_price_cents = ?,
               billing_cycle = ?, mentorship_format = ?,
               individual_mentorships_count = ?, group_mentorships_access = ?, access_duration_days = ?,
               status = ?, featured = ?, show_on_landing = ?, updated_at = ?
           WHERE id = ?`,
          nextSlug,
          parsed.data.name.trim(),
          parsed.data.description.trim(),
          parsed.data.coverImageUrl ?? null,
          parsed.data.priceCents,
          parsed.data.originalPriceCents ?? null,
          parsed.data.billingCycle,
          parsed.data.mentorshipFormat,
          sessionsCount,
          parsed.data.groupMentorshipsAccess ? 1 : 0,
          parsed.data.accessDurationDays ?? null,
          parsed.data.status,
          parsed.data.featured ? 1 : 0,
          parsed.data.showOnLanding ? 1 : 0,
          nowIso(),
          req.params.id,
        );

        await tx.run('DELETE FROM product_modules WHERE product_id = ?', req.params.id);
        for (const modId of parsed.data.moduleIds) {
          await tx.run(
            'INSERT INTO product_modules (product_id, module_id) VALUES (?, ?) ON CONFLICT DO NOTHING',
            req.params.id,
            modId,
          );
        }

        await recordAuditLog(tx, {
          actorId: req.user!.id,
          actorRole: 'admin',
          action: 'product.updated',
          entityType: 'product',
          entityId: req.params.id,
          summary: `Produto atualizado: ${parsed.data.name}`,
          ipAddress: req.ip,
        });
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/products/:id', async (req, res, next) => {
    try {
      const db = getDb();
      const existing = await db.get<{ id: string; name: string }>(
        'SELECT id, name FROM products WHERE id = ?',
        req.params.id,
      );
      if (!existing) {
        res.status(404).json({ error: 'Pacote/produto não encontrado.' });
        return;
      }

      const usedEnrollment = await db.get(
        'SELECT 1 FROM enrollments WHERE product_id = ? LIMIT 1',
        req.params.id,
      );
      const usedPayment = await db.get(
        'SELECT 1 FROM payments WHERE product_id = ? LIMIT 1',
        req.params.id,
      );

      if (usedEnrollment || usedPayment) {
        await db.run(
          "UPDATE products SET status = 'archived', featured = 0, updated_at = ? WHERE id = ?",
          nowIso(),
          req.params.id,
        );
        await recordAuditLog(db, {
          actorId: req.user!.id,
          actorRole: 'admin',
          action: 'product.archived',
          entityType: 'product',
          entityId: req.params.id,
          summary: `Pacote arquivado (possuía histórico financeiro/matrículas): ${existing.name}`,
          ipAddress: req.ip,
        });
        res.json({ ok: true, archived: true });
        return;
      }

      await withTransaction(db, async (tx) => {
        await tx.run('DELETE FROM product_modules WHERE product_id = ?', req.params.id);
        await tx.run('DELETE FROM products WHERE id = ?', req.params.id);
        await recordAuditLog(tx, {
          actorId: req.user!.id,
          actorRole: 'admin',
          action: 'product.deleted',
          entityType: 'product',
          entityId: req.params.id,
          summary: `Pacote excluído: ${existing.name}`,
          ipAddress: req.ip,
        });
      });

      res.json({ ok: true, deleted: true });
    } catch (err) {
      next(err);
    }
  });

  // Modules & Lessons
  router.get('/storage-usage', async (_req, res, next) => {
    try {
      const db = getDb();
      const [lessonStats, attachStats, modAttachStats] = await Promise.all([
        db.get<{ total_bytes: number; video_count: number; r2_video_count: number }>(
          `SELECT COALESCE(SUM(file_size_bytes), 0) AS total_bytes,
                  SUM(CASE WHEN content_type = 'video' THEN 1 ELSE 0 END) AS video_count,
                  SUM(CASE WHEN content_type = 'video' AND storage_filename LIKE 'r2:%' THEN 1 ELSE 0 END) AS r2_video_count
           FROM lessons`,
        ),
        db.get<{ total_bytes: number }>(
          'SELECT COALESCE(SUM(file_size_bytes), 0) AS total_bytes FROM lesson_exercise_attachments',
        ),
        db.get<{ total_bytes: number }>(
          'SELECT COALESCE(SUM(file_size_bytes), 0) AS total_bytes FROM module_attachments',
        ),
      ]);

      const usedBytes =
        Number(lessonStats?.total_bytes ?? 0) +
        Number(attachStats?.total_bytes ?? 0) +
        Number(modAttachStats?.total_bytes ?? 0);
      const freeTierLimitBytes = 10 * 1024 * 1024 * 1024;
      const percentUsed = Math.min(100, Number(((usedBytes / freeTierLimitBytes) * 100).toFixed(2)));

      res.json({
        r2Configured: isR2Configured(),
        usedBytes,
        freeTierLimitBytes,
        remainingBytes: Math.max(0, freeTierLimitBytes - usedBytes),
        percentUsed,
        videoCount: Number(lessonStats?.video_count ?? 0),
        r2VideoCount: Number(lessonStats?.r2_video_count ?? 0),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/contents', async (_req, res, next) => {
    try {
      const db = getDb();
      const modules = await db.all<Record<string, unknown>>(
        `SELECT m.*, c.name AS category_name, eu.full_name AS exclusive_client_name
         FROM modules m
         LEFT JOIN categories c ON c.id = m.category_id
         LEFT JOIN users eu ON eu.id = m.exclusive_user_id
         ORDER BY m.sort_order ASC, m.created_at ASC`,
      );

      const lessons = await db.all<Record<string, unknown>>(
        `SELECT l.*, eu.full_name AS exclusive_client_name
         FROM lessons l
         LEFT JOIN users eu ON eu.id = l.exclusive_user_id
         ORDER BY l.sort_order ASC, l.created_at ASC`,
      );

      const prodLinks = await db.all<{ product_id: string; module_id: string }>(
        'SELECT product_id, module_id FROM product_modules',
      );

      const modAttachments = await db.all<{
        id: string;
        module_id: string;
        lesson_id: string | null;
        title: string;
        mime_type: string;
        file_size_bytes: number;
        created_at: string;
      }>(
        `SELECT id, module_id, lesson_id, title, mime_type, file_size_bytes, created_at
         FROM module_attachments
         ORDER BY created_at ASC`,
      );

      res.json({
        modules: modules.map((m) => ({
          ...m,
          productIds: prodLinks.filter((l) => l.module_id === m.id).map((l) => l.product_id),
          attachments: modAttachments
            .filter((a) => a.module_id === m.id)
            .map((a) => ({
              id: a.id,
              lessonId: a.lesson_id,
              title: a.title,
              mimeType: a.mime_type,
              fileSizeBytes: Number(a.file_size_bytes ?? 0),
              createdAt: a.created_at,
              url: `/api/media/module-attachments/${a.id}`,
            })),
          lessons: lessons
            .filter((l) => l.module_id === m.id)
            .map((l) => ({
              ...l,
              secureMediaUrl: l.storage_filename ? `/api/media/lessons/${l.id}` : l.media_url,
            })),
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/modules', async (req, res, next) => {
    try {
      const parsed = moduleSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados de módulo inválidos.' });
        return;
      }

      const db = getDb();
      const id = newId();
      const now = nowIso();
      const maxRow = await db.get<{ m: number }>('SELECT COALESCE(MAX(sort_order), 0) AS m FROM modules');
      const maxOrder = Number(maxRow?.m ?? 0);

      await withTransaction(db, async (tx) => {
        await tx.run(
          `INSERT INTO modules (id, category_id, title, description, cover_image_url, status, coming_soon, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          id,
          parsed.data.categoryId ?? null,
          parsed.data.title.trim(),
          parsed.data.description,
          parsed.data.coverImageUrl ?? null,
          parsed.data.status,
          parsed.data.comingSoon ? 1 : 0,
          maxOrder + 1,
          now,
          now,
        );

        for (const productId of parsed.data.productIds) {
          await tx.run(
            'INSERT INTO product_modules (product_id, module_id) VALUES (?, ?) ON CONFLICT DO NOTHING',
            productId,
            id,
          );
        }

        await recordAuditLog(tx, {
          actorId: req.user!.id,
          actorRole: 'admin',
          action: 'module.created',
          entityType: 'module',
          entityId: id,
          summary: `Módulo criado: ${parsed.data.title}`,
          ipAddress: req.ip,
        });
      });

      res.status(201).json({ id });
    } catch (err) {
      next(err);
    }
  });

  router.put('/modules/reorder', async (req, res, next) => {
    try {
      const parsed = reorderSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Lista de ordem inválida.' });
        return;
      }
      const db = getDb();
      await withTransaction(db, async (tx) => {
        for (let index = 0; index < parsed.data.orderedIds.length; index += 1) {
          const modId = parsed.data.orderedIds[index];
          await tx.run(
            'UPDATE modules SET sort_order = ?, updated_at = ? WHERE id = ?',
            index + 1,
            nowIso(),
            modId,
          );
        }
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.put('/modules/:id', async (req, res, next) => {
    try {
      const parsed = moduleSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }

      const db = getDb();
      await withTransaction(db, async (tx) => {
        await tx.run(
          `UPDATE modules
           SET category_id = ?, title = ?, description = ?, cover_image_url = ?, status = ?, coming_soon = ?, updated_at = ?
           WHERE id = ?`,
          parsed.data.categoryId ?? null,
          parsed.data.title.trim(),
          parsed.data.description,
          parsed.data.coverImageUrl ?? null,
          parsed.data.status,
          parsed.data.comingSoon ? 1 : 0,
          nowIso(),
          req.params.id,
        );

        await tx.run('DELETE FROM product_modules WHERE module_id = ?', req.params.id);
        for (const productId of parsed.data.productIds) {
          await tx.run(
            'INSERT INTO product_modules (product_id, module_id) VALUES (?, ?) ON CONFLICT DO NOTHING',
            productId,
            req.params.id,
          );
        }
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/modules/:id', async (req, res, next) => {
    try {
      const db = getDb();
      const existing = await db.get<{ title: string }>(
        'SELECT title FROM modules WHERE id = ?',
        req.params.id,
      );
      if (!existing) {
        res.status(404).json({ error: 'Módulo não encontrado.' });
        return;
      }
      await db.run('DELETE FROM modules WHERE id = ?', req.params.id);
      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'module.deleted',
        entityType: 'module',
        entityId: req.params.id,
        summary: `Módulo excluído: ${existing.title}`,
        ipAddress: req.ip,
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/modules/:moduleId/attachments', async (req, res, next) => {
    try {
      const schema = z.object({
        title: z.string().trim().min(1, 'Informe o nome do arquivo.').max(200),
        storageFilename: z.string().trim().min(1).max(500),
        mimeType: z.string().trim().min(1).max(160),
        fileSizeBytes: z.number().int().min(0).default(0),
        /** When set, the file belongs to this lesson instead of the whole module. */
        lessonId: z.string().min(1).nullable().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados do anexo inválidos.' });
        return;
      }

      const db = getDb();
      const mod = await db.get<{ id: string; title: string }>(
        'SELECT id, title FROM modules WHERE id = ?',
        req.params.moduleId,
      );
      if (!mod) {
        res.status(404).json({ error: 'Módulo não encontrado.' });
        return;
      }

      const lessonId = parsed.data.lessonId ?? null;
      if (
        lessonId &&
        !(await db.get('SELECT id FROM lessons WHERE id = ? AND module_id = ?', lessonId, mod.id))
      ) {
        res.status(404).json({ error: 'Aula não encontrada neste módulo.' });
        return;
      }

      const id = newId();
      const now = nowIso();
      await db.run(
        `INSERT INTO module_attachments (id, module_id, lesson_id, title, storage_filename, mime_type, file_size_bytes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        mod.id,
        lessonId,
        parsed.data.title,
        parsed.data.storageFilename,
        parsed.data.mimeType,
        parsed.data.fileSizeBytes,
        now,
      );

      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'module_attachment.created',
        entityType: 'module',
        entityId: mod.id,
        summary: `Arquivo "${parsed.data.title}" anexado ao módulo "${mod.title}".`,
        ipAddress: req.ip,
      });

      res.status(201).json({
        attachment: {
          id,
          lessonId,
          title: parsed.data.title,
          mimeType: parsed.data.mimeType,
          fileSizeBytes: parsed.data.fileSizeBytes,
          createdAt: now,
          url: `/api/media/module-attachments/${id}`,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/modules/:moduleId/attachments/:attachmentId', async (req, res, next) => {
    try {
      const db = getDb();
      const existing = await db.get<{ id: string; title: string }>(
        'SELECT id, title FROM module_attachments WHERE id = ? AND module_id = ?',
        req.params.attachmentId,
        req.params.moduleId,
      );
      if (!existing) {
        res.status(404).json({ error: 'Arquivo do módulo não encontrado.' });
        return;
      }

      await db.run('DELETE FROM module_attachments WHERE id = ?', existing.id);
      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'module_attachment.deleted',
        entityType: 'module',
        entityId: req.params.moduleId,
        summary: `Arquivo "${existing.title}" removido do módulo.`,
        ipAddress: req.ip,
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/lessons', async (req, res, next) => {
    try {
      const parsed = lessonSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados da aula inválidos.' });
        return;
      }

      const db = getDb();
      const id = newId();
      const now = nowIso();
      const maxRow = await db.get<{ m: number }>(
        'SELECT COALESCE(MAX(sort_order), 0) AS m FROM lessons WHERE module_id = ?',
        parsed.data.moduleId,
      );
      const maxOrder = Number(maxRow?.m ?? 0);

      await db.run(
        `INSERT INTO lessons (
          id, module_id, title, summary, content_type, body_text, media_url,
          storage_filename, mime_type, file_size_bytes, external_url, cover_image_url,
          duration_seconds, status, sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        parsed.data.moduleId,
        parsed.data.title.trim(),
        parsed.data.summary,
        parsed.data.contentType,
        parsed.data.bodyText,
        parsed.data.mediaUrl,
        parsed.data.storageFilename ?? null,
        parsed.data.mimeType ?? null,
        parsed.data.fileSizeBytes ?? null,
        parsed.data.externalUrl,
        parsed.data.coverImageUrl ?? null,
        parsed.data.durationSeconds,
        parsed.data.status,
        maxOrder + 1,
        now,
        now,
      );

      if (parsed.data.status === 'published') {
        await notifyModuleMembers(db, parsed.data.moduleId, parsed.data.title.trim(), id);
      }

      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'lesson.created',
        entityType: 'lesson',
        entityId: id,
        summary: `Conteúdo criado (${parsed.data.contentType}): ${parsed.data.title}`,
        ipAddress: req.ip,
      });

      res.status(201).json({ id });
    } catch (err) {
      next(err);
    }
  });

  router.put('/lessons/reorder', async (req, res, next) => {
    try {
      const parsed = reorderSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Lista de ordem inválida.' });
        return;
      }
      const db = getDb();
      await withTransaction(db, async (tx) => {
        for (let index = 0; index < parsed.data.orderedIds.length; index += 1) {
          const lessonId = parsed.data.orderedIds[index];
          await tx.run(
            'UPDATE lessons SET sort_order = ?, updated_at = ? WHERE id = ?',
            index + 1,
            nowIso(),
            lessonId,
          );
        }
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.put('/lessons/:id', async (req, res, next) => {
    try {
      const parsed = lessonSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }

      const db = getDb();
      const prev = await db.get<{
        status: string;
        storage_filename: string | null;
        mime_type: string | null;
        file_size_bytes: number | null;
      }>(
        'SELECT status, storage_filename, mime_type, file_size_bytes FROM lessons WHERE id = ?',
        req.params.id,
      );

      if (!prev) {
        res.status(404).json({ error: 'Aula não encontrada.' });
        return;
      }

      await db.run(
        `UPDATE lessons
         SET module_id = ?, title = ?, summary = ?, content_type = ?, body_text = ?,
             media_url = ?, storage_filename = ?, mime_type = ?, file_size_bytes = ?,
             external_url = ?, cover_image_url = ?, duration_seconds = ?, status = ?, updated_at = ?
         WHERE id = ?`,
        parsed.data.moduleId,
        parsed.data.title.trim(),
        parsed.data.summary,
        parsed.data.contentType,
        parsed.data.bodyText,
        parsed.data.mediaUrl,
        parsed.data.storageFilename !== undefined ? parsed.data.storageFilename : prev.storage_filename,
        parsed.data.mimeType !== undefined ? parsed.data.mimeType : prev.mime_type,
        parsed.data.fileSizeBytes !== undefined ? parsed.data.fileSizeBytes : prev.file_size_bytes,
        parsed.data.externalUrl,
        parsed.data.coverImageUrl ?? null,
        parsed.data.durationSeconds,
        parsed.data.status,
        nowIso(),
        req.params.id,
      );

      if (prev.status === 'draft' && parsed.data.status === 'published') {
        await notifyModuleMembers(db, parsed.data.moduleId, parsed.data.title.trim(), req.params.id);
      }

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/lessons/:id', async (req, res, next) => {
    try {
      const db = getDb();
      const existing = await db.get<{ title: string }>(
        'SELECT title FROM lessons WHERE id = ?',
        req.params.id,
      );
      if (!existing) {
        res.status(404).json({ error: 'Aula não encontrada.' });
        return;
      }
      await db.run('DELETE FROM lessons WHERE id = ?', req.params.id);
      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'lesson.deleted',
        entityType: 'lesson',
        entityId: req.params.id,
        summary: `Aula excluída: ${existing.title}`,
        ipAddress: req.ip,
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // ---------------------------------------------------------------------------
  // Discount Coupons & Instagram Campaign Codes
  // ---------------------------------------------------------------------------
  const couponSchema = z.object({
    code: z.string().min(2, 'Informe o código do cupom.').max(32),
    description: z.string().max(180).optional().default(''),
    campaignSource: z.string().max(80).optional().default(''),
    discountType: z.enum(['percent', 'fixed', 'percent_and_fixed']),
    discountValue: z.number().int().min(0).optional(),
    discountPercent: z.number().int().min(0).max(95).optional(),
    discountFixedCents: z.number().int().min(0).max(100_000_000).optional(),
    singleUsePerUser: z.boolean().optional().default(true),
    maxUses: z.number().int().positive().nullable().optional(),
    expiresAt: z.string().nullable().optional(),
    active: z.boolean().optional().default(true),
  });

  function resolveAndValidateCouponPayload(input: {
    discountType: 'percent' | 'fixed' | 'percent_and_fixed';
    discountValue?: number;
    discountPercent?: number;
    discountFixedCents?: number;
  }):
    | { ok: true; discountPercent: number; discountFixedCents: number; discountValue: number }
    | { ok: false; error: string } {
    if (input.discountType === 'percent') {
      const pct = input.discountPercent ?? input.discountValue ?? 0;
      if (pct < 1 || pct > 95) {
        return { ok: false, error: 'Desconto percentual deve ficar entre 1% e 95%.' };
      }
      return { ok: true, discountPercent: pct, discountFixedCents: 0, discountValue: pct };
    }
    if (input.discountType === 'fixed') {
      const fixed = input.discountFixedCents ?? input.discountValue ?? 0;
      if (fixed < 100) {
        return { ok: false, error: 'Valor fixo de desconto deve ser de pelo menos R$ 1,00.' };
      }
      return { ok: true, discountPercent: 0, discountFixedCents: fixed, discountValue: fixed };
    }
    const pct = input.discountPercent ?? 0;
    const fixed = input.discountFixedCents ?? input.discountValue ?? 0;
    if (pct < 1 || pct > 95) {
      return { ok: false, error: 'No cupom combinado, o percentual deve ficar entre 1% e 95%.' };
    }
    if (fixed < 100) {
      return { ok: false, error: 'No cupom combinado, o valor fixo deve ser de pelo menos R$ 1,00.' };
    }
    return { ok: true, discountPercent: pct, discountFixedCents: fixed, discountValue: fixed };
  }

  function mapCouponRow(r: Record<string, unknown>) {
    return {
      ...r,
      active: r.active === 1,
      single_use_per_user: r.single_use_per_user !== 0,
      discount_percent: Number(r.discount_percent ?? 0),
      discount_fixed_cents: Number(r.discount_fixed_cents ?? 0),
      reserved_count: Number(r.reserved_count ?? 0),
    };
  }

  router.get('/coupons', async (_req, res, next) => {
    try {
      const db = getDb();
      const rows = await db.all<Record<string, unknown>>(
        `SELECT c.*,
                (SELECT COUNT(*) FROM coupon_redemptions cr
                 WHERE cr.coupon_id = c.id AND cr.status = 'reserved') AS reserved_count
         FROM coupons c
         ORDER BY c.created_at DESC`,
      );
      res.json({
        coupons: rows.map(mapCouponRow),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/coupons', async (req, res, next) => {
    try {
      const parsed = couponSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }

      const d = parsed.data;
      const values = resolveAndValidateCouponPayload(d);
      if (!values.ok) {
        res.status(400).json({ error: values.error });
        return;
      }

      const normalizedExpiresAt = d.expiresAt?.trim() || null;
      if (normalizedExpiresAt && Number.isNaN(new Date(normalizedExpiresAt).getTime())) {
        res.status(400).json({ error: 'Data de validade inválida.' });
        return;
      }

      const db = getDb();
      const code = normalizeCouponCode(d.code);
      if (code.length < 2) {
        res.status(400).json({ error: 'Código do cupom inválido (use letras ou números).' });
        return;
      }
      const exists = await db.get<{ id: string }>('SELECT id FROM coupons WHERE code = ?', code);
      if (exists) {
        res.status(409).json({ error: `Já existe um cupom com o código ${code}.` });
        return;
      }

      const id = newId();
      const now = nowIso();
      await db.run(
        `INSERT INTO coupons (
          id, code, description, campaign_source, discount_type, discount_value,
          discount_percent, discount_fixed_cents, single_use_per_user,
          max_uses, used_count, expires_at, active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
        id,
        code,
        d.description.trim(),
        d.campaignSource.trim(),
        d.discountType,
        values.discountValue,
        values.discountPercent,
        values.discountFixedCents,
        d.singleUsePerUser ? 1 : 0,
        d.maxUses ?? null,
        normalizedExpiresAt,
        d.active ? 1 : 0,
        now,
        now,
      );

      const summaryParts: string[] = [];
      if (values.discountPercent > 0) summaryParts.push(`${values.discountPercent}%`);
      if (values.discountFixedCents > 0) summaryParts.push(`R$ ${(values.discountFixedCents / 100).toFixed(2)}`);
      await recordAuditLog(db, {
        actorId: req.user!.id,
        actorRole: 'admin',
        action: 'coupon.created',
        entityType: 'coupon',
        entityId: id,
        summary: `Cupom ${code} criado (${summaryParts.join(' + ')}).`,
        ipAddress: req.ip,
      });

      const created = await db.get<Record<string, unknown>>(
        `SELECT c.*,
                (SELECT COUNT(*) FROM coupon_redemptions cr
                 WHERE cr.coupon_id = c.id AND cr.status = 'reserved') AS reserved_count
         FROM coupons c WHERE c.id = ?`,
        id,
      );
      res.status(201).json({ coupon: created ? mapCouponRow(created) : null });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/coupons/:id', async (req, res, next) => {
    try {
      const patchSchema = couponSchema.partial();
      const parsed = patchSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }

      const db = getDb();
      const existing = await db.get<Record<string, unknown>>(
        'SELECT * FROM coupons WHERE id = ?',
        req.params.id,
      );
      if (!existing) {
        res.status(404).json({ error: 'Cupom não encontrado.' });
        return;
      }

      const d = parsed.data;
      const nextCode = d.code ? normalizeCouponCode(d.code) : String(existing.code);
      if (nextCode.length < 2) {
        res.status(400).json({ error: 'Código do cupom inválido.' });
        return;
      }
      if (nextCode !== String(existing.code)) {
        const dup = await db.get<{ id: string }>(
          'SELECT id FROM coupons WHERE code = ? AND id != ?',
          nextCode,
          req.params.id,
        );
        if (dup) {
          res.status(409).json({ error: `Já existe um cupom com o código ${nextCode}.` });
          return;
        }
      }

      const nextType = (d.discountType ?? existing.discount_type) as
        | 'percent'
        | 'fixed'
        | 'percent_and_fixed';
      const nextPct =
        d.discountPercent !== undefined
          ? d.discountPercent
          : d.discountType === 'fixed'
            ? 0
            : d.discountValue !== undefined && nextType === 'percent'
              ? d.discountValue
              : Number(existing.discount_percent ?? 0);
      const nextFixed =
        d.discountFixedCents !== undefined
          ? d.discountFixedCents
          : d.discountType === 'percent'
            ? 0
            : d.discountValue !== undefined && nextType !== 'percent'
              ? d.discountValue
              : Number(existing.discount_fixed_cents ?? 0);

      const values = resolveAndValidateCouponPayload({
        discountType: nextType,
        discountPercent: nextPct,
        discountFixedCents: nextFixed,
        discountValue: d.discountValue,
      });
      if (!values.ok) {
        res.status(400).json({ error: values.error });
        return;
      }

      const nextExpiresAt =
        d.expiresAt !== undefined ? (d.expiresAt?.trim() || null) : (existing.expires_at as string | null);
      if (nextExpiresAt && Number.isNaN(new Date(nextExpiresAt).getTime())) {
        res.status(400).json({ error: 'Data de validade inválida.' });
        return;
      }

      await db.run(
        `UPDATE coupons
         SET code = ?, description = ?, campaign_source = ?, discount_type = ?,
             discount_value = ?, discount_percent = ?, discount_fixed_cents = ?,
             single_use_per_user = ?, max_uses = ?, expires_at = ?, active = ?, updated_at = ?
         WHERE id = ?`,
        nextCode,
        d.description !== undefined ? d.description.trim() : String(existing.description ?? ''),
        d.campaignSource !== undefined
          ? d.campaignSource.trim()
          : String(existing.campaign_source ?? ''),
        nextType,
        values.discountValue,
        values.discountPercent,
        values.discountFixedCents,
        d.singleUsePerUser !== undefined
          ? d.singleUsePerUser
            ? 1
            : 0
          : Number(existing.single_use_per_user ?? 1),
        d.maxUses !== undefined ? d.maxUses : (existing.max_uses as number | null),
        nextExpiresAt,
        d.active !== undefined ? (d.active ? 1 : 0) : Number(existing.active),
        nowIso(),
        req.params.id,
      );

      const updated = await db.get<Record<string, unknown>>(
        `SELECT c.*,
                (SELECT COUNT(*) FROM coupon_redemptions cr
                 WHERE cr.coupon_id = c.id AND cr.status = 'reserved') AS reserved_count
         FROM coupons c WHERE c.id = ?`,
        req.params.id,
      );
      res.json({ coupon: updated ? mapCouponRow(updated) : null });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/coupons/:id', async (req, res, next) => {
    try {
      const db = getDb();
      await db.run('DELETE FROM coupons WHERE id = ?', req.params.id);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

async function notifyModuleMembers(
  db: DbClient,
  moduleId: string,
  lessonTitle: string,
  lessonId: string,
): Promise<void> {
  const mod = await db.get<{ status: string; exclusive_user_id: string | null }>(
    'SELECT status, exclusive_user_id FROM modules WHERE id = ?',
    moduleId,
  );
  if (!mod || mod.status !== 'published') return;

  if (mod.exclusive_user_id) {
    await notifyUsers(db, [mod.exclusive_user_id], {
      type: 'content_published',
      title: 'Novo conteúdo exclusivo disponível',
      body: `"${lessonTitle}" foi adicionado para você na área de membros.`,
      linkUrl: `/app/conteudos/aula/${lessonId}`,
      metadata: { lessonId, moduleId },
    });
    return;
  }

  const members = await db.all<{ user_id: string }>(
    `SELECT DISTINCT e.user_id
     FROM enrollments e
     JOIN product_modules pm ON pm.product_id = e.product_id
     JOIN users u ON u.id = e.user_id
     WHERE pm.module_id = ?
       AND e.status = 'active'
       AND (e.expires_at IS NULL OR e.expires_at > ?)
       AND u.status = 'active'`,
    moduleId,
    nowIso(),
  );

  if (members.length > 0) {
    await notifyUsers(
      db,
      members.map((m) => m.user_id),
      {
        type: 'content_published',
        title: 'Novo conteúdo publicado',
        body: `"${lessonTitle}" já está disponível para você na área de membros.`,
        linkUrl: `/app/conteudos/aula/${lessonId}`,
        metadata: { lessonId, moduleId },
      },
    );
  }
}
