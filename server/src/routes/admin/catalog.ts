import { Router } from 'express';
import { z } from 'zod';
import type { DatabaseSync } from 'node:sqlite';
import { newId } from '../../utils/crypto.js';
import { nowIso } from '../../utils/timezone.js';
import { withTransaction } from '../../db/connection.js';
import { uploadLessonMedia, uploadPublicImage } from '../../utils/uploads.js';
import { recordAuditLog } from '../../services/audit.js';
import { notifyUsers } from '../../services/notifications/NotificationService.js';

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

const productSchema = z.object({
  name: z.string().min(2, 'Nome obrigatório.'),
  slug: z.string().max(100).optional(),
  description: z.string().min(2, 'Descrição obrigatória.'),
  coverImageUrl: z.string().nullable().optional(),
  priceCents: z.number().int().min(0),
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

export function createAdminCatalogRouter(getDb: () => DatabaseSync): Router {
  const router = Router();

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
  router.get('/categories', (_req, res) => {
    const db = getDb();
    const categories = db.prepare('SELECT * FROM categories ORDER BY sort_order ASC, name ASC').all();
    res.json({ categories });
  });

  router.post('/categories', (req, res) => {
    const parsed = categorySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Nome de categoria inválido.' });
      return;
    }
    const db = getDb();
    const id = newId();
    const slug = `${slugify(parsed.data.name)}-${id.slice(0, 4)}`;
    db.prepare('INSERT INTO categories (id, name, slug, sort_order, created_at) VALUES (?, ?, ?, 0, ?)').run(
      id,
      parsed.data.name.trim(),
      slug,
      nowIso(),
    );
    res.status(201).json({ id, name: parsed.data.name.trim(), slug });
  });

  router.delete('/categories/:id', (req, res) => {
    getDb().prepare('DELETE FROM categories WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  // Products
  router.get('/products', (_req, res) => {
    const db = getDb();
    const products = db
      .prepare('SELECT * FROM products ORDER BY featured DESC, sort_order ASC, created_at DESC')
      .all() as Array<Record<string, unknown>>;

    const links = db.prepare('SELECT product_id, module_id FROM product_modules').all() as Array<{
      product_id: string;
      module_id: string;
    }>;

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
  });

  router.post('/products', (req, res) => {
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
    const dupSlug = db.prepare('SELECT id FROM products WHERE LOWER(slug) = ? LIMIT 1').get(slug);
    if (dupSlug) {
      res.status(409).json({ error: 'Já existe um pacote usando esse link de checkout.' });
      return;
    }

    const sessionsCount =
      parsed.data.mentorshipFormat === 'conteudo' ? 0 : parsed.data.individualMentorshipsCount;

    withTransaction(db, () => {
      db.prepare(
        `INSERT INTO products (
          id, slug, name, description, cover_image_url, price_cents, currency,
          billing_cycle, mentorship_format,
          individual_mentorships_count, group_mentorships_access, access_duration_days,
          status, featured, show_on_landing, sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'BRL', ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      ).run(
        id,
        slug,
        parsed.data.name.trim(),
        parsed.data.description.trim(),
        parsed.data.coverImageUrl ?? null,
        parsed.data.priceCents,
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
        db.prepare('INSERT OR IGNORE INTO product_modules (product_id, module_id) VALUES (?, ?)').run(
          id,
          modId,
        );
      }

      recordAuditLog(db, {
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
  });

  router.put('/products/:id', (req, res) => {
    const parsed = productSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
      return;
    }

    const db = getDb();
    const existing = db
      .prepare('SELECT id, slug FROM products WHERE id = ?')
      .get(req.params.id) as { id: string; slug: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Produto não encontrado.' });
      return;
    }

    const requestedSlug = parsed.data.slug ? sanitizeCheckoutSlug(parsed.data.slug) : '';
    const nextSlug = requestedSlug || existing.slug;
    const dupSlug = db
      .prepare('SELECT id FROM products WHERE LOWER(slug) = ? AND id != ? LIMIT 1')
      .get(nextSlug, req.params.id);
    if (dupSlug) {
      res.status(409).json({ error: 'Já existe outro pacote usando esse link de checkout.' });
      return;
    }

    const sessionsCount =
      parsed.data.mentorshipFormat === 'conteudo' ? 0 : parsed.data.individualMentorshipsCount;

    withTransaction(db, () => {
      db.prepare(
        `UPDATE products
         SET slug = ?, name = ?, description = ?, cover_image_url = ?, price_cents = ?,
             billing_cycle = ?, mentorship_format = ?,
             individual_mentorships_count = ?, group_mentorships_access = ?, access_duration_days = ?,
             status = ?, featured = ?, show_on_landing = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        nextSlug,
        parsed.data.name.trim(),
        parsed.data.description.trim(),
        parsed.data.coverImageUrl ?? null,
        parsed.data.priceCents,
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

      db.prepare('DELETE FROM product_modules WHERE product_id = ?').run(req.params.id);
      for (const modId of parsed.data.moduleIds) {
        db.prepare('INSERT OR IGNORE INTO product_modules (product_id, module_id) VALUES (?, ?)').run(
          req.params.id,
          modId,
        );
      }

      recordAuditLog(db, {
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
  });

  router.delete('/products/:id', (req, res) => {
    const db = getDb();
    const existing = db
      .prepare('SELECT id, name FROM products WHERE id = ?')
      .get(req.params.id) as { id: string; name: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Pacote/produto não encontrado.' });
      return;
    }

    const usedEnrollment = db
      .prepare('SELECT 1 FROM enrollments WHERE product_id = ? LIMIT 1')
      .get(req.params.id);
    const usedPayment = db
      .prepare('SELECT 1 FROM payments WHERE product_id = ? LIMIT 1')
      .get(req.params.id);

    if (usedEnrollment || usedPayment) {
      db.prepare(
        "UPDATE products SET status = 'archived', featured = 0, updated_at = ? WHERE id = ?",
      ).run(nowIso(), req.params.id);
      recordAuditLog(db, {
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

    withTransaction(db, () => {
      db.prepare('DELETE FROM product_modules WHERE product_id = ?').run(req.params.id);
      db.prepare('DELETE FROM products WHERE id = ?').run(req.params.id);
      recordAuditLog(db, {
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
  });

  // Modules & Lessons
  router.get('/contents', (_req, res) => {
    const db = getDb();
    const modules = db
      .prepare(
        `SELECT m.*, c.name AS category_name
         FROM modules m
         LEFT JOIN categories c ON c.id = m.category_id
         ORDER BY m.sort_order ASC, m.created_at ASC`,
      )
      .all() as Array<Record<string, unknown>>;

    const lessons = db
      .prepare('SELECT * FROM lessons ORDER BY sort_order ASC, created_at ASC')
      .all() as Array<Record<string, unknown>>;

    const prodLinks = db.prepare('SELECT product_id, module_id FROM product_modules').all() as Array<{
      product_id: string;
      module_id: string;
    }>;

    res.json({
      modules: modules.map((m) => ({
        ...m,
        productIds: prodLinks.filter((l) => l.module_id === m.id).map((l) => l.product_id),
        lessons: lessons
          .filter((l) => l.module_id === m.id)
          .map((l) => ({
            ...l,
            secureMediaUrl: l.storage_filename ? `/api/media/lessons/${l.id}` : l.media_url,
          })),
      })),
    });
  });

  router.post('/modules', (req, res) => {
    const parsed = moduleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados de módulo inválidos.' });
      return;
    }

    const db = getDb();
    const id = newId();
    const now = nowIso();
    const maxOrder = (
      db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM modules').get() as { m: number }
    ).m;

    withTransaction(db, () => {
      db.prepare(
        `INSERT INTO modules (id, category_id, title, description, cover_image_url, status, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        parsed.data.categoryId ?? null,
        parsed.data.title.trim(),
        parsed.data.description,
        parsed.data.coverImageUrl ?? null,
        parsed.data.status,
        maxOrder + 1,
        now,
        now,
      );

      for (const productId of parsed.data.productIds) {
        db.prepare('INSERT OR IGNORE INTO product_modules (product_id, module_id) VALUES (?, ?)').run(
          productId,
          id,
        );
      }

      recordAuditLog(db, {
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
  });

  router.put('/modules/reorder', (req, res) => {
    const parsed = reorderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Lista de ordem inválida.' });
      return;
    }
    const db = getDb();
    withTransaction(db, () => {
      parsed.data.orderedIds.forEach((id, index) => {
        db.prepare('UPDATE modules SET sort_order = ?, updated_at = ? WHERE id = ?').run(
          index + 1,
          nowIso(),
          id,
        );
      });
    });
    res.json({ ok: true });
  });

  router.put('/modules/:id', (req, res) => {
    const parsed = moduleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
      return;
    }

    const db = getDb();
    withTransaction(db, () => {
      db.prepare(
        `UPDATE modules
         SET category_id = ?, title = ?, description = ?, cover_image_url = ?, status = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        parsed.data.categoryId ?? null,
        parsed.data.title.trim(),
        parsed.data.description,
        parsed.data.coverImageUrl ?? null,
        parsed.data.status,
        nowIso(),
        req.params.id,
      );

      db.prepare('DELETE FROM product_modules WHERE module_id = ?').run(req.params.id);
      for (const productId of parsed.data.productIds) {
        db.prepare('INSERT OR IGNORE INTO product_modules (product_id, module_id) VALUES (?, ?)').run(
          productId,
          req.params.id,
        );
      }
    });

    res.json({ ok: true });
  });

  router.delete('/modules/:id', (req, res) => {
    getDb().prepare('DELETE FROM modules WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  router.post('/lessons', (req, res) => {
    const parsed = lessonSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados da aula inválidos.' });
      return;
    }

    const db = getDb();
    const id = newId();
    const now = nowIso();
    const maxOrder = (
      db
        .prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM lessons WHERE module_id = ?')
        .get(parsed.data.moduleId) as { m: number }
    ).m;

    db.prepare(
      `INSERT INTO lessons (
        id, module_id, title, summary, content_type, body_text, media_url,
        storage_filename, mime_type, file_size_bytes, external_url, cover_image_url,
        duration_seconds, status, sort_order, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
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
      notifyModuleMembers(db, parsed.data.moduleId, parsed.data.title.trim(), id);
    }

    recordAuditLog(db, {
      actorId: req.user!.id,
      actorRole: 'admin',
      action: 'lesson.created',
      entityType: 'lesson',
      entityId: id,
      summary: `Conteúdo criado (${parsed.data.contentType}): ${parsed.data.title}`,
      ipAddress: req.ip,
    });

    res.status(201).json({ id });
  });

  router.put('/lessons/reorder', (req, res) => {
    const parsed = reorderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Lista de ordem inválida.' });
      return;
    }
    const db = getDb();
    withTransaction(db, () => {
      parsed.data.orderedIds.forEach((id, index) => {
        db.prepare('UPDATE lessons SET sort_order = ?, updated_at = ? WHERE id = ?').run(
          index + 1,
          nowIso(),
          id,
        );
      });
    });
    res.json({ ok: true });
  });

  router.put('/lessons/:id', (req, res) => {
    const parsed = lessonSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
      return;
    }

    const db = getDb();
    const prev = db
      .prepare('SELECT status, storage_filename, mime_type, file_size_bytes FROM lessons WHERE id = ?')
      .get(req.params.id) as
      | {
          status: string;
          storage_filename: string | null;
          mime_type: string | null;
          file_size_bytes: number | null;
        }
      | undefined;

    if (!prev) {
      res.status(404).json({ error: 'Aula não encontrada.' });
      return;
    }

    db.prepare(
      `UPDATE lessons
       SET module_id = ?, title = ?, summary = ?, content_type = ?, body_text = ?,
           media_url = ?, storage_filename = ?, mime_type = ?, file_size_bytes = ?,
           external_url = ?, cover_image_url = ?, duration_seconds = ?, status = ?, updated_at = ?
       WHERE id = ?`,
    ).run(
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
      notifyModuleMembers(db, parsed.data.moduleId, parsed.data.title.trim(), req.params.id);
    }

    res.json({ ok: true });
  });

  router.delete('/lessons/:id', (req, res) => {
    getDb().prepare('DELETE FROM lessons WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  return router;
}

function notifyModuleMembers(
  db: DatabaseSync,
  moduleId: string,
  lessonTitle: string,
  lessonId: string,
): void {
  const mod = db
    .prepare("SELECT status FROM modules WHERE id = ?")
    .get(moduleId) as { status: string } | undefined;
  if (!mod || mod.status !== 'published') return;

  const members = db
    .prepare(
      `SELECT DISTINCT e.user_id
       FROM enrollments e
       JOIN product_modules pm ON pm.product_id = e.product_id
       JOIN users u ON u.id = e.user_id
       WHERE pm.module_id = ?
         AND e.status = 'active'
         AND (e.expires_at IS NULL OR e.expires_at > ?)
         AND u.status = 'active'`,
    )
    .all(moduleId, nowIso()) as Array<{ user_id: string }>;

  if (members.length > 0) {
    notifyUsers(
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
