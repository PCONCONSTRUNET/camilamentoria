import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import type { DbClient } from '../db/connection.js';
import { env } from '../config/env.js';
import { requireAuth } from '../middleware/auth.js';
import { canMemberAccessLesson } from '../services/access/AccessService.js';
import {
  createPresignedDownloadUrl,
  isR2Configured,
  isR2StorageRef,
} from '../services/storage/R2StorageService.js';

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

      // Cloudflare R2 protected object -> issue short-lived signed URL and redirect
      if (isR2StorageRef(lesson.storage_filename)) {
        if (!isR2Configured()) {
          res.status(503).json({ error: 'Armazenamento Cloudflare R2 não configurado.' });
          return;
        }
        res.setHeader('Cache-Control', 'private, no-store');
        const signedUrl = await createPresignedDownloadUrl(lesson.storage_filename, 7200);
        res.redirect(302, signedUrl);
        return;
      }

      // Legacy local filesystem fallback (dev / tests)
      const safeFile = path.basename(lesson.storage_filename);
      const fullPath = path.join(env.uploadsDir, 'protected', safeFile);
      if (!fs.existsSync(fullPath)) {
        res.status(404).json({ error: 'Arquivo não encontrado no armazenamento.' });
        return;
      }

      const stat = fs.statSync(fullPath);
      const fileSize = stat.size;
      const mimeType = lesson.mime_type || 'application/octet-stream';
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
    } catch (err) {
      next(err);
    }
  });

  return router;
}
