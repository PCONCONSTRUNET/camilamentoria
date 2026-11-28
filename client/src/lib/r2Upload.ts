import { apiFetch } from './api';

export type ClientUploadScope =
  | 'cover'
  | 'logo'
  | 'mentor-photo'
  | 'avatar'
  | 'mentor-cert'
  | 'intro-video'
  | 'lesson-media'
  | 'exercise-attachment';

interface PresignResponse {
  mode: 'local' | 'r2';
  uploadUrl?: string;
  objectKey?: string;
  publicUrl?: string | null;
  storageFilename?: string | null;
  mimeType?: string;
}

export interface SmartUploadResult {
  url: string | null;
  storageFilename: string | null;
  mimeType: string;
  fileSizeBytes: number;
}

/**
 * Uploads directly to Cloudflare R2 via presigned URL when R2 is configured,
 * transparently falling back to legacy multipart FormData in local dev/tests.
 */
export async function uploadFileSmart(options: {
  file: File;
  scope: ClientUploadScope;
  presignEndpoint: '/api/admin/uploads/presign' | '/api/member/uploads/presign';
  fallbackEndpoint: string;
  fallbackFieldName?: string;
  confirmEndpoint?: string;
  confirmPayloadKey?: string;
}): Promise<SmartUploadResult> {
  const contentType = options.file.type || 'application/octet-stream';

  const presign = await apiFetch<PresignResponse>(options.presignEndpoint, {
    method: 'POST',
    body: JSON.stringify({
      scope: options.scope,
      filename: options.file.name,
      contentType,
      fileSize: options.file.size,
    }),
  });

  if (presign.mode === 'r2' && presign.uploadUrl) {
    const putRes = await fetch(presign.uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': presign.mimeType || contentType,
      },
      body: options.file,
    });

    if (!putRes.ok) {
      throw new Error(`Falha ao enviar arquivo para o Cloudflare R2 (${putRes.status}).`);
    }

    if (options.confirmEndpoint && presign.publicUrl) {
      await apiFetch(options.confirmEndpoint, {
        method: 'POST',
        body: JSON.stringify({
          [options.confirmPayloadKey ?? 'url']: presign.publicUrl,
        }),
      });
    }

    return {
      url: presign.publicUrl ?? null,
      storageFilename: presign.storageFilename ?? null,
      mimeType: presign.mimeType || contentType,
      fileSizeBytes: options.file.size,
    };
  }

  // Fallback to legacy FormData multipart route (local dev / isolated tests)
  const fd = new FormData();
  fd.append(options.fallbackFieldName ?? 'file', options.file);
  const res = await apiFetch<{
    url?: string;
    avatarUrl?: string;
    storageFilename?: string;
    mimeType?: string;
    fileSizeBytes?: number;
  }>(options.fallbackEndpoint, {
    method: 'POST',
    body: fd,
  });

  return {
    url: res.url ?? res.avatarUrl ?? null,
    storageFilename: res.storageFilename ?? null,
    mimeType: res.mimeType ?? contentType,
    fileSizeBytes: res.fileSizeBytes ?? options.file.size,
  };
}
