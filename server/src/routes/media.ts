import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response } from 'express';
import { Router } from 'express';
import type { DbClient } from '../db/connection.js';
import { env } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { canMemberAccessLesson, canMemberAccessModule } from '../services/access/AccessService.js';
import {
  createPresignedDownloadUrl,
  isR2Configured,
  isR2StorageRef,
} from '../services/storage/R2StorageService.js';

async function serveProtectedMedia(
  storageFilename: string,
  mimeTypeFallback: string,
  req: Request,
  res: Response,
): Promise<void> {
  if (isR2StorageRef(storageFilename)) {
    if (!isR2Configured()) {
      res.status(503).json({ error: 'Armazenamento Cloudflare R2 não configurado.' });
      return;
    }
    res.setHeader('Cache-Control', 'private, no-store');
    const signedUrl = await createPresignedDownloadUrl(storageFilename, 7200);
    res.redirect(302, signedUrl);
    return;
  }

  const safeFile = path.basename(storageFilename);
  const fullPath = path.join(env.uploadsDir, 'protected', safeFile);
  if (!fs.existsSync(fullPath)) {
    res.status(404).json({ error: 'Arquivo não encontrado no armazenamento.' });
    return;
  }

  const stat = fs.statSync(fullPath);
  const fileSize = stat.size;
  const mimeType = mimeTypeFallback || 'application/octet-stream';
  const range = req.headers.range;

  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Accept-Ranges', 'bytes');

  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0] || '0', 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
    if (isNaN(start) || isNaN(end) || start >= fileSize || end >= fileSize || start > end) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }

    const chunkSize = end - start + 1;
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
    res.setHeader('Content-Length', String(chunkSize));
    res.setHeader('Content-Type', mimeType);
    fs.createReadStream(fullPath, { start, end }).pipe(res);
    return;
  }

  res.setHeader('Content-Length', String(fileSize));
  res.setHeader('Content-Type', mimeType);
  fs.createReadStream(fullPath).pipe(res);
}

export function createMediaRouter(getDb: () => DbClient): Router {
  const router = Router();

  router.get('/lessons/:lessonId', requireAuth, async (req, res, next) => {
    try {
      const db = getDb();
      const lessonId = String(req.params.lessonId);
      const lesson = await db.get<{
        id: string;
        title: string;
        storage_filename: string | null;
        mime_type: string | null;
      }>(
        `SELECT id, title, storage_filename, mime_type
         FROM lessons WHERE id = ? LIMIT 1`,
        lessonId,
      );

      if (!lesson || !lesson.storage_filename) {
        res.status(404).json({ error: 'Arquivo não encontrado.' });
        return;
      }

      if (req.user!.role === 'member') {
        const allowed = await canMemberAccessLesson(db, req.user!.id, lesson.id);
        if (!allowed) {
          res.status(403).json({ error: 'Você não possui permissão para acessar este conteúdo.' });
          return;
        }
      }

      await serveProtectedMedia(
        lesson.storage_filename,
        lesson.mime_type || 'application/octet-stream',
        req,
        res,
      );
    } catch (err) {
      next(err);
    }
  });

  router.get('/exercise-attachments/:attachmentId', requireAuth, async (req, res, next) => {
    try {
      const db = getDb();
      const attachmentId = String(req.params.attachmentId);
      const attachment = await db.get<{
        id: string;
        user_id: string;
        storage_filename: string;
        mime_type: string;
      }>(
        `SELECT id, user_id, storage_filename, mime_type
         FROM lesson_exercise_attachments
         WHERE id = ? LIMIT 1`,
        attachmentId,
      );

      if (!attachment) {
        res.status(404).json({ error: 'Anexo não encontrado.' });
        return;
      }

      if (req.user!.role !== 'admin' && attachment.user_id !== req.user!.id) {
        res.status(403).json({ error: 'Você não possui permissão para acessar este anexo.' });
        return;
      }

      await serveProtectedMedia(
        attachment.storage_filename,
        attachment.mime_type || 'application/octet-stream',
        req,
        res,
      );
    } catch (err) {
      next(err);
    }
  });

  router.get('/action-plan/:itemId', requireAuth, async (req, res, next) => {
    try {
      const db = getDb();
      const itemId = String(req.params.itemId);
      const item = await db.get<{
        id: string;
        user_id: string;
        submission_attachment_storage: string | null;
        submission_attachment_mime: string | null;
      }>(
        `SELECT id, user_id, submission_attachment_storage, submission_attachment_mime
         FROM action_plan_items
         WHERE id = ? LIMIT 1`,
        itemId,
      );

      if (!item || !item.submission_attachment_storage) {
        res.status(404).json({ error: 'Anexo do estudo de caso não encontrado.' });
        return;
      }

      if (req.user!.role !== 'admin' && item.user_id !== req.user!.id) {
        res.status(403).json({ error: 'Você não possui permissão para acessar este anexo.' });
        return;
      }

      await serveProtectedMedia(
        item.submission_attachment_storage,
        item.submission_attachment_mime || 'application/octet-stream',
        req,
        res,
      );
    } catch (err) {
      next(err);
    }
  });

  router.get('/module-attachments/:attachmentId', requireAuth, async (req, res, next) => {
    try {
      const db = getDb();
      const attachmentId = String(req.params.attachmentId);
      const attachment = await db.get<{
        id: string;
        module_id: string;
        storage_filename: string;
        mime_type: string;
      }>(
        `SELECT id, module_id, storage_filename, mime_type
         FROM module_attachments
         WHERE id = ? LIMIT 1`,
        attachmentId,
      );

      if (!attachment) {
        res.status(404).json({ error: 'Arquivo do módulo não encontrado.' });
        return;
      }

      if (req.user!.role === 'member') {
        const allowed = await canMemberAccessModule(db, req.user!.id, attachment.module_id);
        if (!allowed) {
          res.status(403).json({ error: 'Você não possui permissão para acessar este arquivo.' });
          return;
        }
      }

      await serveProtectedMedia(
        attachment.storage_filename,
        attachment.mime_type || 'application/octet-stream',
        req,
        res,
      );
    } catch (err) {
      next(err);
    }
  });

  return router;
}
