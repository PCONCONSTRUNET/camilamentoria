import crypto from 'node:crypto';
import path from 'node:path';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '../../config/env.js';

export type UploadScope =
  | 'cover'
  | 'logo'
  | 'mentor-photo'
  | 'avatar'
  | 'testimonial-photo'
  | 'mentor-cert'
  | 'intro-video'
  | 'lesson-media'
  | 'exercise-attachment'
  | 'generated-pdf';

const PUBLIC_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/svg+xml',
]);

const PUBLIC_CERT_MIMES = new Set([...PUBLIC_IMAGE_MIMES, 'application/pdf']);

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

interface ScopeRule {
  visibility: 'public' | 'private';
  prefix: string;
  maxBytes: number;
  allowedMimes: Set<string>;
}

const SCOPE_RULES: Record<UploadScope, ScopeRule> = {
  cover: {
    visibility: 'public',
    prefix: 'covers',
    maxBytes: 8 * 1024 * 1024,
    allowedMimes: PUBLIC_IMAGE_MIMES,
  },
  logo: {
    visibility: 'public',
    prefix: 'brand',
    maxBytes: 8 * 1024 * 1024,
    allowedMimes: PUBLIC_IMAGE_MIMES,
  },
  'mentor-photo': {
    visibility: 'public',
    prefix: 'mentor',
    maxBytes: 8 * 1024 * 1024,
    allowedMimes: PUBLIC_IMAGE_MIMES,
  },
  avatar: {
    visibility: 'public',
    prefix: 'avatars',
    maxBytes: 8 * 1024 * 1024,
    allowedMimes: PUBLIC_IMAGE_MIMES,
  },
  'testimonial-photo': {
    visibility: 'public',
    prefix: 'testimonials',
    maxBytes: 8 * 1024 * 1024,
    allowedMimes: PUBLIC_IMAGE_MIMES,
  },
  'mentor-cert': {
    visibility: 'public',
    prefix: 'mentor-certificates',
    maxBytes: 15 * 1024 * 1024,
    allowedMimes: PUBLIC_CERT_MIMES,
  },
  'intro-video': {
    visibility: 'public',
    prefix: 'intro-video',
    maxBytes: 1024 * 1024 * 1024,
    allowedMimes: PUBLIC_VIDEO_MIMES,
  },
  'lesson-media': {
    visibility: 'private',
    prefix: 'lessons',
    maxBytes: 1024 * 1024 * 1024,
    allowedMimes: LESSON_MEDIA_MIMES,
  },
  'exercise-attachment': {
    visibility: 'private',
    prefix: 'exercise-submissions',
    maxBytes: 50 * 1024 * 1024,
    allowedMimes: EXERCISE_ATTACHMENT_MIMES,
  },
  'generated-pdf': {
    visibility: 'private',
    prefix: 'pdfs',
    maxBytes: 25 * 1024 * 1024,
    allowedMimes: new Set(['application/pdf']),
  },
};

let cachedClient: S3Client | null = null;
let cachedCredKey = '';

export function isR2Configured(): boolean {
  return Boolean(
    env.r2AccountId &&
      env.r2AccessKeyId &&
      env.r2SecretAccessKey &&
      env.r2PublicBucket &&
      env.r2PrivateBucket,
  );
}

function getS3Client(): S3Client {
  const credKey = `${env.r2AccountId}:${env.r2AccessKeyId}:${env.r2SecretAccessKey}`;
  if (!cachedClient || cachedCredKey !== credKey) {
    cachedClient = new S3Client({
      region: 'auto',
      endpoint: `https://${env.r2AccountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: env.r2AccessKeyId,
        secretAccessKey: env.r2SecretAccessKey,
      },
    });
    cachedCredKey = credKey;
  }
  return cachedClient;
}

function buildSafeObjectKey(prefix: string, originalFilename: string): string {
  const rawExt = path.extname(originalFilename || '').toLowerCase();
  const safeExt = rawExt.replace(/[^a-z0-9.]/g, '').slice(0, 12);
  const token = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}`;
  return `${prefix}/${token}${safeExt}`;
}

export function validateUploadSpec(input: {
  scope: UploadScope;
  contentType: string;
  fileSize?: number;
}): { ok: true; rule: ScopeRule } | { ok: false; error: string } {
  const rule = SCOPE_RULES[input.scope];
  if (!rule) {
    return { ok: false, error: 'Escopo de upload inválido.' };
  }
  const normalizedMime = input.contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!rule.allowedMimes.has(normalizedMime)) {
    return {
      ok: false,
      error: `Tipo de arquivo não permitido para este envio (${normalizedMime || 'desconhecido'}).`,
    };
  }
  if (typeof input.fileSize === 'number' && input.fileSize > rule.maxBytes) {
    const maxMb = Math.round(rule.maxBytes / (1024 * 1024));
    return {
      ok: false,
      error: `Arquivo excede o tamanho máximo permitido de ${maxMb} MB.`,
    };
  }
  return { ok: true, rule };
}

export async function createPresignedUpload(input: {
  scope: UploadScope;
  filename: string;
  contentType: string;
  fileSize?: number;
}): Promise<
  | { mode: 'local' }
  | {
      mode: 'r2';
      uploadUrl: string;
      objectKey: string;
      publicUrl: string | null;
      storageFilename: string | null;
      mimeType: string;
    }
> {
  const validation = validateUploadSpec(input);
  if (!validation.ok) {
    const err = new Error(validation.error) as Error & { status?: number };
    err.status = 400;
    throw err;
  }

  if (!isR2Configured()) {
    return { mode: 'local' };
  }

  const { rule } = validation;
  const bucket = rule.visibility === 'public' ? env.r2PublicBucket : env.r2PrivateBucket;
  const objectKey = buildSafeObjectKey(rule.prefix, input.filename);
  const normalizedMime = input.contentType.split(';')[0]?.trim().toLowerCase() || 'application/octet-stream';

  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: objectKey,
    ContentType: normalizedMime,
  });

  const uploadUrl = await getSignedUrl(getS3Client(), command, { expiresIn: 900 });

  return {
    mode: 'r2',
    uploadUrl,
    objectKey,
    publicUrl:
      rule.visibility === 'public' && env.r2PublicUrl
        ? `${env.r2PublicUrl}/${objectKey}`
        : null,
    storageFilename: rule.visibility === 'private' ? `r2:${objectKey}` : null,
    mimeType: normalizedMime,
  };
}

export async function uploadBufferToR2(input: {
  scope: UploadScope;
  filename: string;
  contentType: string;
  body: Buffer;
}): Promise<{
  objectKey: string;
  publicUrl: string | null;
  storageFilename: string | null;
}> {
  const validation = validateUploadSpec({
    scope: input.scope,
    contentType: input.contentType,
    fileSize: input.body.length,
  });
  if (!validation.ok) {
    const err = new Error(validation.error) as Error & { status?: number };
    err.status = 400;
    throw err;
  }

  const { rule } = validation;
  const bucket = rule.visibility === 'public' ? env.r2PublicBucket : env.r2PrivateBucket;
  const objectKey = buildSafeObjectKey(rule.prefix, input.filename);

  await getS3Client().send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: objectKey,
      ContentType: input.contentType,
      Body: input.body,
    }),
  );

  return {
    objectKey,
    publicUrl:
      rule.visibility === 'public' && env.r2PublicUrl
        ? `${env.r2PublicUrl}/${objectKey}`
        : null,
    storageFilename: rule.visibility === 'private' ? `r2:${objectKey}` : null,
  };
}

export function isR2StorageRef(storageFilename: string | null | undefined): boolean {
  return typeof storageFilename === 'string' && storageFilename.startsWith('r2:');
}

export async function createPresignedDownloadUrl(
  storageRef: string,
  expiresInSeconds = 7200,
): Promise<string> {
  const objectKey = storageRef.replace(/^r2:/, '');
  const command = new GetObjectCommand({
    Bucket: env.r2PrivateBucket,
    Key: objectKey,
  });
  return getSignedUrl(getS3Client(), command, { expiresIn: expiresInSeconds });
}
