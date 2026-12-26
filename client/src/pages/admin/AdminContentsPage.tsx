import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Cloud,
  Download,
  Edit2,
  FileText,
  GripVertical,
  Image as ImageIcon,
  Paperclip,
  Plus,
  Trash2,
  Lock,
  Unlock,
  Youtube,
} from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { BottomSheet } from '../../components/ui/BottomSheet';
import { FilePickButton } from '../../components/admin/FilePickButton';
import { VideoLinkField } from '../../components/admin/VideoLinkField';
import { apiFetch, ApiError } from '../../lib/api';
import { usePageState } from '../../lib/pageCache';
import { uploadFileSmart } from '../../lib/r2Upload';
import { useToast } from '../../context/ToastContext';

interface LessonRow {
  id: string;
  module_id: string;
  title: string;
  summary: string;
  content_type: 'video' | 'text' | 'pdf' | 'audio' | 'material' | 'link' | 'exercise';
  body_text: string;
  media_url: string;
  storage_filename: string | null;
  mime_type?: string | null;
  file_size_bytes?: number | null;
  external_url: string;
  duration_seconds: number;
  status: 'draft' | 'published';
  exclusive_user_id?: string | null;
  exclusive_client_name?: string | null;
}

interface ModuleAttachment {
  id: string;
  lessonId?: string | null;
  title: string;
  mimeType: string;
  fileSizeBytes: number;
  url: string;
}

interface PendingModuleUpload {
  tempId: string;
  title: string;
  storageFilename: string;
  mimeType: string;
  fileSizeBytes: number;
}

interface ModuleRow {
  id: string;
  category_id: string | null;
  category_name: string | null;
  title: string;
  description: string;
  cover_image_url: string | null;
  status: 'draft' | 'published';
  coming_soon?: number;
  exclusive_user_id?: string | null;
  exclusive_client_name?: string | null;
  productIds: string[];
  attachments?: ModuleAttachment[];
  lessons: LessonRow[];
}

interface StorageUsageSummary {
  r2Configured: boolean;
  usedBytes: number;
  freeTierLimitBytes: number;
  remainingBytes: number;
  percentUsed: number;
  videoCount: number;
  r2VideoCount: number;
}

function formatStorageBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

const DOCUMENT_ACCEPT =
  'image/*,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.zip';

export function AdminContentsPage() {
  const { showToast } = useToast();
  const [modules, setModules] = usePageState<ModuleRow[]>('admin/contents', 'modules', []);
  const [categories, setCategories] = usePageState<Array<{ id: string; name: string }>>('admin/contents', 'categories', []);
  const [products, setProducts] = usePageState<Array<{ id: string; name: string }>>('admin/contents', 'products', []);
  const [storageUsage, setStorageUsage] = usePageState<StorageUsageSummary | null>('admin/contents', 'storageUsage', null);
  const [newCatName, setNewCatName] = useState('');

  // Module modal
  const [modOpen, setModOpen] = useState(false);
  const [editModId, setEditModId] = useState<string | null>(null);
  const [modTitle, setModTitle] = useState('');
  const [modDesc, setModDesc] = useState('');
  const [modCatId, setModCatId] = useState('');
  const [modCover, setModCover] = useState('');
  const [modStatus, setModStatus] = useState<'draft' | 'published'>('published');
  const [modProducts, setModProducts] = useState<string[]>([]);
  const [modComingSoon, setModComingSoon] = useState(false);
  const [modVideoUrl, setModVideoUrl] = useState('');
  const [modVideoTitle, setModVideoTitle] = useState('');
  const [modAttachments, setModAttachments] = useState<ModuleAttachment[]>([]);
  const [pendingModUploads, setPendingModUploads] = useState<PendingModuleUpload[]>([]);
  const [uploadingModFile, setUploadingModFile] = useState(false);
  const [modUploadPercent, setModUploadPercent] = useState(0);

  // Lesson modal
  const [lessonOpen, setLessonOpen] = useState(false);
  const [editLessonId, setEditLessonId] = useState<string | null>(null);
  const [lModuleId, setLModuleId] = useState('');
  const [lTitle, setLTitle] = useState('');
  const [lSummary, setLSummary] = useState('');
  const [lType, setLType] = useState<LessonRow['content_type']>('video');
  const [lBody, setLBody] = useState('');
  const [lMediaUrl, setLMediaUrl] = useState('');
  const [lStorageFile, setLStorageFile] = useState<string | null>(null);
  const [lMime, setLMime] = useState<string | null>(null);
  const [lFileSize, setLFileSize] = useState<number | null>(null);
  const [lExternalUrl, setLExternalUrl] = useState('');
  const [lDocs, setLDocs] = useState<ModuleAttachment[]>([]);
  const [lPendingDocs, setLPendingDocs] = useState<PendingModuleUpload[]>([]);
  const [lStatus, setLStatus] = useState<'draft' | 'published'>('published');
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);

  const [deleteTarget, setDeleteTarget] = useState<{
    kind: 'module' | 'lesson';
    id: string;
    title: string;
    lessonCount: number;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Lesson ordering
  const [draggedLesson, setDraggedLesson] = useState<{ moduleId: string; index: number } | null>(null);
  const [dropLessonId, setDropLessonId] = useState<string | null>(null);
  const lessonOrderQueue = useRef<Promise<void>>(Promise.resolve());

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    const isModule = deleteTarget.kind === 'module';
    setDeleting(true);
    try {
      await apiFetch(`/api/admin/${isModule ? 'modules' : 'lessons'}/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      setDeleteTarget(null);
      showToast(isModule ? 'Módulo excluído.' : 'Aula excluída.', 'success');
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao excluir.', 'error');
    } finally {
      setDeleting(false);
    }
  }

  async function loadAll() {
    const [cRes, catRes, pRes, stRes] = await Promise.all([
      apiFetch<{ modules: ModuleRow[] }>('/api/admin/contents'),
      apiFetch<{ categories: Array<{ id: string; name: string }> }>('/api/admin/categories'),
      apiFetch<{ products: Array<{ id: string; name: string }> }>('/api/admin/products'),
      apiFetch<StorageUsageSummary>('/api/admin/storage-usage').catch(() => null),
    ]);
    setModules(cRes.modules);
    setCategories(catRes.categories);
    setProducts(pRes.products);
    setStorageUsage(stRes);
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!newCatName.trim()) return;
    await apiFetch('/api/admin/categories', {
      method: 'POST',
      body: JSON.stringify({ name: newCatName }),
    });
    setNewCatName('');
    showToast('Categoria adicionada.', 'success');
    await loadAll();
  }

  function openNewModule() {
    setEditModId(null);
    setModTitle('');
    setModDesc('');
    setModCatId('');
    setModCover('');
    setModStatus('draft');
    setModProducts([]);
    setModComingSoon(false);
    setModVideoUrl('');
    setModVideoTitle('');
    setModAttachments([]);
    setPendingModUploads([]);
    setModOpen(true);
  }

  function openEditModule(m: ModuleRow) {
    setEditModId(m.id);
    setModTitle(m.title);
    setModDesc(m.description);
    setModCatId(m.category_id ?? '');
    setModCover(m.cover_image_url ?? '');
    setModStatus(m.status);
    setModProducts(m.productIds ?? []);
    setModComingSoon(m.coming_soon === 1);
    setModVideoUrl('');
    setModVideoTitle('');
    setModAttachments((m.attachments ?? []).filter((a) => !a.lessonId));
    setPendingModUploads([]);
    setModOpen(true);
  }

  async function handleUploadModuleFiles(files: FileList | null, targetModuleId?: string | null) {
    if (!files || files.length === 0) return;
    setUploadingModFile(true);
    try {
      for (const file of Array.from(files)) {
        setModUploadPercent(0);
        const uploaded = await uploadFileSmart({
          file,
          scope: 'lesson-media',
          presignEndpoint: '/api/admin/uploads/presign',
          fallbackEndpoint: '/api/admin/upload-lesson-media',
          fallbackFieldName: 'file',
          onProgress: (pct) => setModUploadPercent(pct),
        });
        const storageFilename = uploaded.storageFilename;
        if (!storageFilename) {
          throw new Error(`Falha ao armazenar "${file.name}".`);
        }

        if (targetModuleId) {
          const res = await apiFetch<{ attachment: ModuleAttachment }>(
            `/api/admin/modules/${targetModuleId}/attachments`,
            {
              method: 'POST',
              body: JSON.stringify({
                title: file.name,
                storageFilename,
                mimeType: uploaded.mimeType,
                fileSizeBytes: uploaded.fileSizeBytes,
              }),
            },
          );
          if (editModId === targetModuleId) {
            setModAttachments((prev) => [...prev, res.attachment]);
          }
        } else {
          setPendingModUploads((prev) => [
            ...prev,
            {
              tempId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              title: file.name,
              storageFilename,
              mimeType: uploaded.mimeType,
              fileSizeBytes: uploaded.fileSizeBytes,
            },
          ]);
        }
      }
      showToast('Arquivo(s) enviado(s) para o módulo!', 'success');
      if (targetModuleId) {
        await loadAll();
      }
    } catch (err) {
      showToast(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Erro ao enviar arquivo para o módulo.',
        'error',
      );
    } finally {
      setUploadingModFile(false);
    }
  }

  async function handleDeleteModuleAttachment(moduleId: string, attachmentId: string) {
    try {
      await apiFetch(`/api/admin/modules/${moduleId}/attachments/${attachmentId}`, {
        method: 'DELETE',
      });
      setModAttachments((prev) => prev.filter((a) => a.id !== attachmentId));
      showToast('Arquivo removido do módulo.', 'info');
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao remover arquivo.', 'error');
    }
  }

  async function handleSaveModule(e: React.FormEvent) {
    e.preventDefault();
    const body = {
      title: modTitle,
      description: modDesc,
      categoryId: modCatId || null,
      coverImageUrl: modCover || null,
      status: modStatus,
      comingSoon: modComingSoon,
      productIds: modProducts,
    };
    let savedModuleId = editModId;
    if (editModId) {
      await apiFetch(`/api/admin/modules/${editModId}`, { method: 'PUT', body: JSON.stringify(body) });
    } else {
      const created = await apiFetch<{ id: string }>('/api/admin/modules', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      savedModuleId = created.id;
      for (const att of pendingModUploads) {
        await apiFetch(`/api/admin/modules/${created.id}/attachments`, {
          method: 'POST',
          body: JSON.stringify({
            title: att.title,
            storageFilename: att.storageFilename,
            mimeType: att.mimeType,
            fileSizeBytes: att.fileSizeBytes,
          }),
        });
      }
    }
    if (savedModuleId && modVideoUrl.trim()) {
      await apiFetch('/api/admin/lessons', {
        method: 'POST',
        body: JSON.stringify({
          moduleId: savedModuleId,
          title: modVideoTitle.trim() || 'Videoaula',
          contentType: 'video',
          mediaUrl: modVideoUrl.trim(),
          status: 'published',
        }),
      });
    }
    setModOpen(false);
    showToast('Módulo salvo.', 'success');
    await loadAll();
  }

  /** Makes an announced module available to the clients. */
  async function releaseModule(m: ModuleRow) {
    try {
      await apiFetch(`/api/admin/modules/${m.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          title: m.title,
          description: m.description ?? '',
          categoryId: m.category_id,
          coverImageUrl: m.cover_image_url,
          status: 'published',
          comingSoon: false,
          productIds: m.productIds,
        }),
      });
      const hasContent =
        m.lessons.some((l) => l.status === 'published') || (m.attachments ?? []).length > 0;
      showToast(
        hasContent
          ? 'Módulo liberado para as clientes!'
          : 'Módulo liberado, mas ele só aparece quando tiver uma aula publicada ou arquivo.',
        hasContent ? 'success' : 'info',
      );
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao liberar módulo.', 'error');
    }
  }

  function openNewVideoLink(moduleId: string) {
    openNewLesson(moduleId);
    setLStatus('published');
  }

  async function moveModule(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= modules.length) return;
    const copy = [...modules];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    setModules(copy);
    await apiFetch('/api/admin/modules/reorder', {
      method: 'PUT',
      body: JSON.stringify({ orderedIds: copy.map((m) => m.id) }),
    });
  }

  function moveLesson(moduleId: string, from: number, to: number) {
    const mod = modules.find((m) => m.id === moduleId);
    if (!mod || from === to || to < 0 || to >= mod.lessons.length) return;
    const lessons = [...mod.lessons];
    const [moved] = lessons.splice(from, 1);
    lessons.splice(to, 0, moved);
    setModules(modules.map((m) => (m.id === moduleId ? { ...m, lessons } : m)));

    // One request at a time, so quick successive moves are stored in the order they were made
    lessonOrderQueue.current = lessonOrderQueue.current.then(async () => {
      try {
        await apiFetch('/api/admin/lessons/reorder', {
          method: 'PUT',
          body: JSON.stringify({ orderedIds: lessons.map((l) => l.id) }),
        });
      } catch (err) {
        showToast(
          err instanceof ApiError ? err.message : 'Não foi possível salvar a nova ordem.',
          'error',
        );
        await loadAll().catch(() => undefined);
      }
    });
  }

  function endLessonDrag() {
    setDraggedLesson(null);
    setDropLessonId(null);
  }

  function openNewLesson(moduleId: string) {
    setEditLessonId(null);
    setLModuleId(moduleId);
    setLTitle('');
    setLSummary('');
    setLType('video');
    setLBody('');
    setLMediaUrl('');
    setLStorageFile(null);
    setLMime(null);
    setLFileSize(null);
    setLExternalUrl('');
    setLDocs([]);
    setLPendingDocs([]);
    setLStatus('draft');
    setLessonOpen(true);
  }

  function openEditLesson(l: LessonRow) {
    setEditLessonId(l.id);
    setLModuleId(l.module_id);
    setLTitle(l.title);
    setLSummary(l.summary ?? '');
    setLType(l.content_type);
    setLBody(l.body_text ?? '');
    setLMediaUrl(l.media_url ?? '');
    setLStorageFile(l.storage_filename ?? null);
    setLMime(l.mime_type ?? null);
    setLDocs(
      (modules.find((m) => m.id === l.module_id)?.attachments ?? []).filter((a) => a.lessonId === l.id),
    );
    setLPendingDocs([]);
    setLFileSize(l.file_size_bytes ?? null);
    setLExternalUrl(l.external_url ?? '');
    setLStatus(l.status);
    setLessonOpen(true);
  }

  async function handleUploadLessonFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingMedia(true);
    setUploadPercent(0);
    try {
      const res = await uploadFileSmart({
        file,
        scope: 'lesson-media',
        presignEndpoint: '/api/admin/uploads/presign',
        fallbackEndpoint: '/api/admin/upload-lesson-media',
        fallbackFieldName: 'file',
        onProgress: (pct) => setUploadPercent(pct),
      });
      setLStorageFile(res.storageFilename);
      setLMime(res.mimeType);
      setLFileSize(res.fileSizeBytes);
      showToast('Arquivo enviado para o Cloudflare R2 com segurança!', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : (err instanceof Error ? err.message : 'Erro no upload.'), 'error');
    } finally {
      setUploadingMedia(false);
    }
  }

  async function handlePickLessonDocs(files: FileList | null) {
    if (!files || files.length === 0) return;
    const picked = Array.from(files); // the input is reset right after picking
    setUploadingMedia(true);
    try {
      for (const file of picked) {
        setUploadPercent(0);
        const res = await uploadFileSmart({
          file,
          scope: 'lesson-media',
          presignEndpoint: '/api/admin/uploads/presign',
          fallbackEndpoint: '/api/admin/upload-lesson-media',
          fallbackFieldName: 'file',
          onProgress: (pct) => setUploadPercent(pct),
        });
        const storageFilename = res.storageFilename;
        if (!storageFilename) throw new Error(`Falha ao enviar "${file.name}".`);
        setLPendingDocs((prev) => [
          ...prev,
          {
            tempId: storageFilename,
            title: file.name,
            storageFilename,
            mimeType: res.mimeType,
            fileSizeBytes: res.fileSizeBytes,
          },
        ]);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao enviar documento.', 'error');
    } finally {
      setUploadingMedia(false);
    }
  }

  async function handleSaveLesson(e: React.FormEvent) {
    e.preventDefault();
    const body = {
      moduleId: lModuleId,
      title: lTitle,
      summary: lSummary,
      contentType: lType,
      bodyText: lBody,
      mediaUrl: lMediaUrl,
      storageFilename: lStorageFile,
      mimeType: lMime,
      fileSizeBytes: lFileSize,
      externalUrl: lExternalUrl,
      status: lStatus,
    };
    try {
      let savedId = editLessonId;
      if (savedId) {
        await apiFetch(`/api/admin/lessons/${savedId}`, { method: 'PUT', body: JSON.stringify(body) });
      } else {
        const created = await apiFetch<{ id: string }>('/api/admin/lessons', {
          method: 'POST',
          body: JSON.stringify(body),
        });
        savedId = created.id;
        setEditLessonId(savedId); // a retry after a failed document must not create the lesson again
      }
      for (const doc of lPendingDocs) {
        const { tempId, ...file } = doc;
        await apiFetch(`/api/admin/modules/${lModuleId}/attachments`, {
          method: 'POST',
          body: JSON.stringify({ ...file, lessonId: savedId }),
        });
        setLPendingDocs((prev) => prev.filter((x) => x.tempId !== tempId));
      }
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao salvar conteúdo.', 'error');
      return;
    }
    setLessonOpen(false);
    showToast('Conteúdo salvo.', 'success');
    await loadAll();
  }

  return (
    <div className="space-y-5 animate-fade-slide">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#3E0049]">Conteúdos</h1>
          <p className="text-sm text-[#665B69]">
            Módulos, categorias, videoaulas, áudios terapêuticos, PDFs, links e exercícios.
          </p>
        </div>
        <Button onClick={openNewModule}>
          <Plus className="h-4 w-4" />
          Novo módulo
        </Button>
      </div>

      {/* Free-Tier Cloudflare R2 Storage Meter */}
      {storageUsage && (
        <Card padding="sm" className="space-y-2 border-[#E5DCE7] bg-[#FAF8FC]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Cloud className="h-4 w-4 text-[#3E0049]" />
              <span className="text-xs font-bold text-[#3E0049]">
                Cloudflare R2 — Plano Gratuito (10 GB/mês • Egress Ilimitado R$ 0)
              </span>
            </div>
            <Badge tone={storageUsage.percentUsed >= 85 ? 'warning' : 'success'}>
              {formatStorageBytes(storageUsage.usedBytes)} / 10 GB ({storageUsage.percentUsed}%)
            </Badge>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-[#EAE2EC]">
            <div
              className={`h-full rounded-full transition-all ${
                storageUsage.percentUsed >= 85 ? 'bg-[#C98C0E]' : 'bg-[#1C6445]'
              }`}
              style={{ width: `${Math.max(2, storageUsage.percentUsed)}%` }}
            />
          </div>
          <p className="text-[11px] leading-relaxed text-[#594E5C]">
            <strong>{storageUsage.videoCount} videoaula(s)</strong> cadastrada(s). Exporte seus vídeos em{' '}
            <strong>MP4 (H.264 / 720p, ~200–350 MB cada)</strong> com opção <em>Fast Start / Web Optimized</em> para
            caber 25–40 aulas 100% grátis dentro dos 10 GB do R2, ou use URL do <strong>YouTube Não Listado</strong>.
          </p>
        </Card>
      )}

      {/* Categories strip */}
      <Card padding="sm" className="space-y-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-[#665B69]">Categorias</p>
        <div className="flex flex-wrap gap-2">
          {categories.map((c) => (
            <Badge key={c.id} tone="plum">
              {c.name}
            </Badge>
          ))}
        </div>
        <form onSubmit={handleAddCategory} className="flex gap-2">
          <input
            type="text"
            placeholder="Nova categoria..."
            value={newCatName}
            onChange={(e) => setNewCatName(e.target.value)}
            className="min-h-[44px] flex-1 rounded-xl border border-[#DDD3C8] px-3 text-sm"
          />
          <Button type="submit" size="sm" variant="secondary">
            Adicionar
          </Button>
        </form>
      </Card>

      {/* Modules & Lessons */}
      <div className="space-y-4">
        {modules.map((mod, idx) => (
          <Card key={mod.id} className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  {mod.coming_soon === 1 ? (
                    <Badge tone="gold">
                      <Lock className="h-3 w-3" />
                      Em breve
                    </Badge>
                  ) : (
                    <Badge tone={mod.status === 'published' ? 'success' : 'warning'}>
                      {mod.status === 'published' ? 'Publicado' : 'Rascunho'}
                    </Badge>
                  )}
                  {mod.exclusive_user_id && (
                    <Badge tone="plum">
                      Exclusivo: {mod.exclusive_client_name || 'Cliente'}
                    </Badge>
                  )}
                  {!mod.exclusive_user_id &&
                    mod.status === 'published' &&
                    mod.productIds.length === 0 && (
                      <Badge tone="neutral">Oculto no catálogo (sem produto)</Badge>
                    )}
                  {mod.category_name && <Badge tone="gold">{mod.category_name}</Badge>}
                </div>
                <h2 className="mt-2 font-display text-2xl font-semibold text-[#3E0049]">
                  {mod.title}
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button size="sm" variant="ghost" onClick={() => void moveModule(idx, -1)} aria-label="Mover acima">
                  <ArrowUp className="h-4 w-4" />
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void moveModule(idx, 1)} aria-label="Mover abaixo">
                  <ArrowDown className="h-4 w-4" />
                </Button>
                <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-xl border border-[#DFD2E3] bg-white px-3 text-xs font-semibold text-[#3E0049] transition hover:border-[#3E0049]">
                  <Paperclip className="h-3.5 w-3.5" />
                  + Arquivo
                  <input
                    type="file"
                    multiple
                    accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.zip"
                    className="hidden"
                    onChange={(e) => {
                      void handleUploadModuleFiles(e.target.files, mod.id);
                      e.target.value = '';
                    }}
                  />
                </label>
                <Button size="sm" variant="outline" onClick={() => openNewVideoLink(mod.id)}>
                  <Youtube className="h-4 w-4 text-[#C4302B]" />
                  Link de vídeo
                </Button>
                {mod.coming_soon === 1 && (
                  <Button size="sm" variant="gold" onClick={() => void releaseModule(mod)}>
                    <Unlock className="h-3.5 w-3.5" />
                    Liberar agora
                  </Button>
                )}
                <Button size="sm" variant="outline" onClick={() => openEditModule(mod)}>
                  <Edit2 className="h-3.5 w-3.5" />
                  Editar
                </Button>
                <Button size="sm" variant="primary" onClick={() => openNewLesson(mod.id)}>
                  <Plus className="h-4 w-4" />
                  Aula
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Excluir ${mod.title}`}
                  onClick={() =>
                    setDeleteTarget({
                      kind: 'module',
                      id: mod.id,
                      title: mod.title,
                      lessonCount: mod.lessons.length,
                    })
                  }
                >
                  <Trash2 className="h-4 w-4 text-[#9E2A3B]" />
                  <span className="text-[#9E2A3B]">Excluir</span>
                </Button>
              </div>
            </div>

            {(mod.attachments ?? []).some((a) => !a.lessonId) && (
              <div className="space-y-2 rounded-xl border border-[#DFD2E3] bg-[#FAF6FB] p-3">
                <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#3E0049]">
                  <Paperclip className="h-3 w-3" />
                  Arquivos &amp; Materiais do Módulo ({mod.attachments!.filter((a) => !a.lessonId).length})
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {mod.attachments!.filter((a) => !a.lessonId).map((att) => {
                    const isImg = att.mimeType.startsWith('image/');
                    return (
                      <div
                        key={att.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-[#E5DCE7] bg-white px-2.5 py-2"
                      >
                        <a
                          href={att.url}
                          target="_blank"
                          rel="noreferrer"
                          className="flex min-w-0 flex-1 items-center gap-2 text-xs font-medium text-[#1F1722] hover:text-[#3E0049]"
                        >
                          {isImg ? (
                            <ImageIcon className="h-4 w-4 shrink-0 text-[#A86F05]" />
                          ) : (
                            <FileText className="h-4 w-4 shrink-0 text-[#3E0049]" />
                          )}
                          <span className="truncate">{att.title}</span>
                          <span className="shrink-0 text-[10px] text-[#665B69]">
                            ({formatStorageBytes(att.fileSizeBytes)})
                          </span>
                        </a>
                        <div className="flex shrink-0 items-center gap-1">
                          <a
                            href={att.url}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={`Abrir ${att.title}`}
                            className="p-1 text-[#3E0049] hover:opacity-75"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </a>
                          <button
                            type="button"
                            aria-label={`Remover ${att.title}`}
                            onClick={() => void handleDeleteModuleAttachment(mod.id, att.id)}
                            className="p-1 text-[#9E2A3B] hover:opacity-75"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="space-y-2 border-t border-[#EFEAE4] pt-3">
              {mod.lessons.length === 0 ? (
                <p className="text-xs text-[#665B69]">Nenhuma aula neste módulo.</p>
              ) : (
                mod.lessons.map((l, lessonIdx) => (
                  <div
                    key={l.id}
                    onDragOver={(e) => {
                      if (draggedLesson?.moduleId !== mod.id) return;
                      e.preventDefault();
                      setDropLessonId(l.id);
                    }}
                    onDrop={(e) => {
                      if (draggedLesson?.moduleId !== mod.id) return;
                      e.preventDefault();
                      moveLesson(mod.id, draggedLesson.index, lessonIdx);
                      endLessonDrag();
                    }}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 ${
                      dropLessonId === l.id && draggedLesson?.index !== lessonIdx
                        ? 'border-[#3E0049] bg-[#F4ECF6]'
                        : 'border-[#EFEAE4] bg-[#FAF8F5]'
                    }`}
                  >
                    {mod.lessons.length > 1 && (
                      <div className="flex shrink-0 items-center gap-1">
                        <span
                          draggable
                          title="Arraste para mudar a ordem"
                          onDragStart={(e) => {
                            e.dataTransfer.effectAllowed = 'move';
                            e.dataTransfer.setData('text/plain', l.id);
                            const row = e.currentTarget.parentElement?.parentElement;
                            if (row) e.dataTransfer.setDragImage(row, 16, 16);
                            setDraggedLesson({ moduleId: mod.id, index: lessonIdx });
                          }}
                          onDragEnd={endLessonDrag}
                          className="hidden cursor-grab p-1 text-[#9A8C9E] hover:text-[#3E0049] md:block"
                        >
                          <GripVertical className="h-4 w-4" />
                        </span>
                        <select
                          value={lessonIdx}
                          onChange={(e) => moveLesson(mod.id, lessonIdx, Number(e.target.value))}
                          aria-label={`Posição de ${l.title}`}
                          className="h-9 cursor-pointer rounded-lg border border-[#DFD2E3] bg-white px-1.5 text-sm font-bold text-[#3E0049]"
                        >
                          {mod.lessons.map((other, position) => (
                            <option key={other.id} value={position}>
                              {position + 1}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-[#1F1722]">{l.title}</p>
                      <p className="text-xs text-[#665B69]">
                        Tipo: {l.content_type} •{' '}
                        {l.status === 'published' ? 'Publicado' : 'Rascunho'}
                        {(mod.attachments ?? []).some((a) => a.lessonId === l.id)
                          ? ` • ${mod.attachments!.filter((a) => a.lessonId === l.id).length} documento(s)`
                          : ''}
                        {l.exclusive_user_id
                          ? ` • Exclusivo: ${l.exclusive_client_name || 'Cliente'}`
                          : ''}
                        {l.storage_filename?.startsWith('r2:')
                          ? ' • Cloudflare R2'
                          : l.media_url
                            ? ' • Mídia vinculada'
                            : ''}
                      </p>
                    </div>
                    <div className="flex w-full items-center justify-end gap-1 sm:w-auto">
                      {mod.lessons.length > 1 && (
                        <>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={lessonIdx === 0}
                            onClick={() => moveLesson(mod.id, lessonIdx, lessonIdx - 1)}
                            aria-label={`Mover ${l.title} para cima`}
                          >
                            <ArrowUp className="h-4 w-4" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={lessonIdx === mod.lessons.length - 1}
                            onClick={() => moveLesson(mod.id, lessonIdx, lessonIdx + 1)}
                            aria-label={`Mover ${l.title} para baixo`}
                          >
                            <ArrowDown className="h-4 w-4" />
                          </Button>
                        </>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Editar ${l.title}`}
                        onClick={() => openEditLesson(l)}
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Excluir ${l.title}`}
                        onClick={() =>
                          setDeleteTarget({ kind: 'lesson', id: l.id, title: l.title, lessonCount: 0 })
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[#9E2A3B]" />
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </Card>
        ))}
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        loading={deleting}
        title={deleteTarget?.kind === 'module' ? 'Excluir módulo?' : 'Excluir aula?'}
        message={
          deleteTarget
            ? `"${deleteTarget.title}" será excluíd${deleteTarget.kind === 'module' ? 'o' : 'a'} definitivamente${
                deleteTarget.lessonCount > 0 ? `, junto com ${deleteTarget.lessonCount} aula(s)` : ''
              }. O progresso e as respostas das alunas nesse conteúdo também serão apagados.`
            : ''
        }
        confirmLabel="Excluir definitivamente"
      />

      {/* Module Modal */}
      <BottomSheet open={modOpen} onClose={() => setModOpen(false)} title={editModId ? 'Editar Módulo' : 'Novo Módulo'}>
        <form onSubmit={handleSaveModule} className="space-y-4">
          <Input label="Título do módulo" value={modTitle} onChange={(e) => setModTitle(e.target.value)} required />
          <Textarea label="Descrição" rows={2} value={modDesc} onChange={(e) => setModDesc(e.target.value)} />
          <div className="grid grid-cols-2 gap-3">
            <Select label="Categoria" value={modCatId} onChange={(e) => setModCatId(e.target.value)}>
              <option value="">Sem categoria</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </Select>
            <Select label="Status" value={modStatus} onChange={(e) => setModStatus(e.target.value as 'draft' | 'published')}>
              <option value="draft">Rascunho</option>
              <option value="published">Publicado</option>
            </Select>
          </div>
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#F0DCAD] bg-[#FFFDF7] px-4 py-3">
            <span>
              <span className="block text-sm font-bold text-[#6B4B06]">Em breve</span>
              <span className="mt-0.5 block text-[11px] text-[#6B4B06]">
                A cliente vê o título com o aviso "Liberação em breve", mas não abre nada. Dá para deixar
                as aulas prontas e liberar depois.
              </span>
            </span>
            <input
              type="checkbox"
              checked={modComingSoon}
              onChange={(e) => {
                setModComingSoon(e.target.checked);
                // Without a linked product nobody would see the announcement
                if (e.target.checked && modProducts.length === 0) setModProducts(products.map((p) => p.id));
              }}
              className="h-5 w-5 shrink-0 accent-[#C98C0E]"
            />
          </label>

          <div className="space-y-2.5 rounded-xl border border-[#DFD2E3] bg-white p-3.5">
            <VideoLinkField
              label="Adicionar vídeo por link (opcional)"
              value={modVideoUrl}
              onChange={setModVideoUrl}
            />
            {modVideoUrl.trim() && (
              <Input
                label="Título do vídeo"
                placeholder="Videoaula"
                value={modVideoTitle}
                onChange={(e) => setModVideoTitle(e.target.value)}
              />
            )}
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-medium">Imagem de capa</label>
            <input
              type="file"
              accept="image/*"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  const res = await uploadFileSmart({
                    file,
                    scope: 'cover',
                    presignEndpoint: '/api/admin/uploads/presign',
                    fallbackEndpoint: '/api/admin/upload-cover',
                    fallbackFieldName: 'file',
                  });
                  if (res.url) setModCover(res.url);
                } catch (err) {
                  showToast(err instanceof Error ? err.message : 'Erro ao enviar capa.', 'error');
                }
              }}
              className="text-xs"
            />
          </div>

          <div className="space-y-2.5 rounded-xl border border-[#DFD2E3] bg-[#FAF6FB] p-3.5">
            <div>
              <p className="text-xs font-semibold text-[#3E0049]">
                Arquivos do Módulo (Imagem, PDF, Word, Planilha, ZIP — Cloudflare R2)
              </p>
              <p className="mt-0.5 text-[11px] text-[#665B69]">
                Anexe materiais gerais direto neste módulo; todas as alunas com acesso ao módulo poderão visualizar e baixar.
              </p>
            </div>
            <FilePickButton
              label="Enviar arquivos do computador"
              accept={DOCUMENT_ACCEPT}
              multiple
              disabled={uploadingModFile}
              onPick={(e) => void handleUploadModuleFiles(e.target.files, editModId)}
            />
            {uploadingModFile && (
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] font-semibold text-[#3E0049]">
                  <span>Enviando arquivo para o módulo...</span>
                  <span>{modUploadPercent}%</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-[#E8E1D9]">
                  <div
                    className="h-full rounded-full bg-[#3E0049] transition-all"
                    style={{ width: `${modUploadPercent}%` }}
                  />
                </div>
              </div>
            )}
            {(modAttachments.length > 0 || pendingModUploads.length > 0) && (
              <div className="space-y-1.5">
                {modAttachments.map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#E5DCE7] bg-white px-2.5 py-1.5 text-xs"
                  >
                    <a
                      href={att.url}
                      target="_blank"
                      rel="noreferrer"
                      className="truncate font-medium text-[#3E0049] hover:underline"
                    >
                      {att.title} ({formatStorageBytes(att.fileSizeBytes)})
                    </a>
                    {editModId && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteModuleAttachment(editModId, att.id)}
                        className="shrink-0 font-semibold text-[#9E2A3B] hover:underline"
                      >
                        Remover
                      </button>
                    )}
                  </div>
                ))}
                {pendingModUploads.map((p) => (
                  <div
                    key={p.tempId}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#BCE2CD] bg-[#EAF6EF] px-2.5 py-1.5 text-xs text-[#1C6445]"
                  >
                    <span className="truncate">
                      Pronto para salvar: {p.title} ({formatStorageBytes(p.fileSizeBytes)})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setPendingModUploads((prev) => prev.filter((x) => x.tempId !== p.tempId))
                      }
                      className="shrink-0 font-semibold text-[#942435] hover:underline"
                    >
                      Remover
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <p className="text-sm font-medium">Produtos com acesso</p>
            <p className="text-[11px] text-[#665B69]">
              Deixe todos desmarcados para manter o módulo oculto no catálogo (liberado apenas por brinde ou regra individual na ficha da cliente).
            </p>
            <div className="space-y-1.5 rounded-xl border border-[#E8E1D9] p-3">
              {products.map((p) => (
                <label key={p.id} className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={modProducts.includes(p.id)}
                    onChange={(e) =>
                      setModProducts((prev) =>
                        e.target.checked ? [...prev, p.id] : prev.filter((x) => x !== p.id),
                      )
                    }
                    className="h-4 w-4 accent-[#3E0049]"
                  />
                  <span>{p.name}</span>
                </label>
              ))}
            </div>
          </div>
          <Button type="submit" fullWidth size="lg">Salvar módulo</Button>
        </form>
      </BottomSheet>

      {/* Lesson Modal */}
      <BottomSheet open={lessonOpen} onClose={() => setLessonOpen(false)} title={editLessonId ? 'Editar Conteúdo' : 'Novo Conteúdo'}>
        <form onSubmit={handleSaveLesson} className="space-y-4">
          <Input label="Título" value={lTitle} onChange={(e) => setLTitle(e.target.value)} required />
          <div className="grid grid-cols-2 gap-3">
            <Select label="Tipo" value={lType} onChange={(e) => setLType(e.target.value as LessonRow['content_type'])}>
              <option value="video">Videoaula</option>
              <option value="audio">Áudio</option>
              <option value="text">Texto / Leitura</option>
              <option value="pdf">PDF</option>
              <option value="material">Material complementar</option>
              <option value="link">Link externo</option>
              <option value="exercise">Exercício / Atividade</option>
            </Select>
            <Select label="Status" value={lStatus} onChange={(e) => setLStatus(e.target.value as 'draft' | 'published')}>
              <option value="draft">Rascunho</option>
              <option value="published">Publicado</option>
            </Select>
          </div>
          <Input label="Resumo curto" value={lSummary} onChange={(e) => setLSummary(e.target.value)} />

          {lType !== 'link' && (
            <div className="space-y-2.5 rounded-xl border border-[#E8E1D9] bg-[#FAF8F5] p-3.5">
              {lType === 'video' && !lStorageFile && (
                <VideoLinkField label="Colar link do vídeo" value={lMediaUrl} onChange={setLMediaUrl} />
              )}
              <div className="space-y-1.5">
                {lType === 'video' && !lStorageFile && (
                  <p className="text-center text-xs font-semibold text-[#665B69]">ou</p>
                )}
                <FilePickButton
                  label={
                    lType === 'video'
                      ? 'Enviar vídeo do computador'
                      : lType === 'audio'
                        ? 'Enviar áudio do computador'
                        : 'Enviar arquivo do computador'
                  }
                  accept={
                    lType === 'video'
                      ? 'video/mp4,video/webm,video/quicktime'
                      : lType === 'audio'
                        ? 'audio/*'
                        : lType === 'pdf'
                          ? 'application/pdf,image/*'
                          : `${DOCUMENT_ACCEPT},audio/*`
                  }
                  disabled={uploadingMedia}
                  onPick={handleUploadLessonFile}
                />
                <p className="text-[11px] text-[#665B69]">
                  {lType === 'video'
                    ? 'MP4, WEBM ou MOV, até 1 GB. Prefira MP4 em 720p, que carrega mais rápido.'
                    : 'Imagens, PDF, Word, Excel, PowerPoint, CSV, ZIP ou áudio.'}
                </p>
              </div>
              {uploadingMedia && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] font-semibold text-[#3E0049]">
                    <span>Enviando para o Cloudflare R2...</span>
                    <span>{uploadPercent}%</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-[#E8E1D9]">
                    <div
                      className="h-full rounded-full bg-[#3E0049] transition-all"
                      style={{ width: `${uploadPercent}%` }}
                    />
                  </div>
                </div>
              )}
              {lStorageFile && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-[#BCE2CD] bg-[#EAF6EF] px-2.5 py-1.5 text-xs text-[#1C6445]">
                  <span className="truncate">
                    {lStorageFile.startsWith('r2:') ? 'Cloudflare R2: ' : 'Arquivo: '}
                    {lStorageFile.replace(/^r2:/, '')}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setLStorageFile(null);
                      setLMime(null);
                      setLFileSize(null);
                    }}
                    className="shrink-0 font-semibold text-[#942435] hover:underline"
                  >
                    Remover
                  </button>
                </div>
              )}
            </div>
          )}

          {lType === 'link' && (
            <Input
              label="URL externa"
              type="url"
              value={lExternalUrl}
              onChange={(e) => setLExternalUrl(e.target.value)}
            />
          )}

          <div className="space-y-2 rounded-xl border border-[#DFD2E3] bg-[#FAF6FB] p-3.5">
            <p className="text-sm font-semibold text-[#3E0049]">Documentos da aula (opcional)</p>
            <p className="text-[11px] text-[#665B69]">
              Aparecem dentro da aula, em "Materiais desta aula", para a aluna abrir ou baixar.
            </p>
            <FilePickButton
              label="Anexar documentos"
              accept={DOCUMENT_ACCEPT}
              multiple
              disabled={uploadingMedia}
              onPick={(e) => void handlePickLessonDocs(e.target.files)}
            />
            {lDocs.map((d) => (
              <div
                key={d.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-[#E5DCE7] bg-white px-2.5 py-1.5 text-xs"
              >
                <a href={d.url} target="_blank" rel="noreferrer" className="truncate font-medium text-[#3E0049] hover:underline">
                  {d.title}
                </a>
                <button
                  type="button"
                  onClick={async () => {
                    await handleDeleteModuleAttachment(lModuleId, d.id);
                    setLDocs((prev) => prev.filter((x) => x.id !== d.id));
                  }}
                  className="shrink-0 font-semibold text-[#9E2A3B] hover:underline"
                >
                  Remover
                </button>
              </div>
            ))}
            {lPendingDocs.map((d) => (
              <div
                key={d.tempId}
                className="flex items-center justify-between gap-2 rounded-lg border border-[#BCE2CD] bg-[#EAF6EF] px-2.5 py-1.5 text-xs text-[#1C6445]"
              >
                <span className="truncate">Pronto para salvar: {d.title}</span>
                <button
                  type="button"
                  onClick={() => setLPendingDocs((prev) => prev.filter((x) => x.tempId !== d.tempId))}
                  className="shrink-0 font-semibold text-[#942435] hover:underline"
                >
                  Remover
                </button>
              </div>
            ))}
          </div>

          <Textarea
            label="Texto / Roteiro / Instruções"
            rows={4}
            value={lBody}
            onChange={(e) => setLBody(e.target.value)}
          />
          <Button type="submit" fullWidth size="lg" loading={uploadingMedia}>
            Salvar conteúdo
          </Button>
        </form>
      </BottomSheet>
    </div>
  );
}
