import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { env } from '../config/env.js';

const PUBLIC_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml']);
const PUBLIC_CERT_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/svg+xml',
  'application/pdf',
]);
const PUBLIC_VIDEO_MIMES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);
const LESSON_MEDIA_MIMES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/wav',
  'audio/ogg',
  'audio/webm',
  'audio/aac',
  'audio/x-m4a',
  'audio/mp4a-latm',
  'application/pdf',
  'application/zip',
  'application/x-zip-compressed',
  'text/plain',
  'text/csv',
  'application/csv',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/svg+xml',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

const EXERCISE_ATTACHMENT_MIMES = new Set([
  ...LESSON_MEDIA_MIMES,
]);

function createDiskStorage(subFolder: 'public' | 'protected') {
  return multer.diskStorage({
    destination: (_req, _file, cb) => {
      const dir = path.join(env.uploadsDir, subFolder);
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, '');
      cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`);
    },
  });
}

export const uploadPublicImage = multer({
  storage: createDiskStorage('public'),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (PUBLIC_IMAGE_MIMES.has(file.mimetype)) cb(null, true);
    else cb(new Error('Formato de imagem não suportado. Use PNG, JPG, WEBP ou SVG.'));
  },
});

export const uploadPublicCertificate = multer({
  storage: createDiskStorage('public'),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (PUBLIC_CERT_MIMES.has(file.mimetype)) cb(null, true);
    else cb(new Error('Formato não suportado. Envie imagem (PNG, JPG, WEBP, SVG) ou PDF.'));
  },
});

export const uploadPublicVideo = multer({
  storage: createDiskStorage('public'),
  limits: { fileSize: 250 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (PUBLIC_VIDEO_MIMES.has(file.mimetype)) cb(null, true);
    else cb(new Error('Formato de vídeo não suportado. Envie MP4, WebM ou MOV (ou cole um link do YouTube/Vimeo).'));
  },
});

export const uploadLessonMedia = multer({
  storage: createDiskStorage('protected'),
  limits: { fileSize: 250 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (LESSON_MEDIA_MIMES.has(file.mimetype)) cb(null, true);
    else cb(new Error(`Tipo de arquivo não suportado: ${file.mimetype}`));
  },
});

export const uploadExerciseAttachment = multer({
  storage: createDiskStorage('protected'),
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const cleanMime = file.mimetype.split(';')[0]?.trim().toLowerCase() ?? '';
    if (EXERCISE_ATTACHMENT_MIMES.has(cleanMime)) cb(null, true);
    else cb(new Error(`Tipo de arquivo não suportado: ${file.mimetype}`));
  },
});

export function parseTestimonialPhotos(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).slice(0, 2);
  }
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .slice(0, 2);
  } catch {
    return [];
  }
}
