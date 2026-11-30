import React, { useEffect, useMemo, useState } from 'react';
import { Gift, Layers, Plus, ShieldCheck } from 'lucide-react';
import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/Button';
import { Input, Select, Textarea } from '../ui/Input';
import { apiFetch, ApiError } from '../../lib/api';
import { uploadFileSmart } from '../../lib/r2Upload';
import { useToast } from '../../context/ToastContext';

export type LessonContentType =
  | 'video'
  | 'text'
  | 'pdf'
  | 'audio'
  | 'material'
  | 'link'
  | 'exercise';

export interface CatalogLessonOption {
  id: string;
  module_id: string;
  title: string;
  content_type: LessonContentType;
  status: 'draft' | 'published';
  exclusive_user_id?: string | null;
  exclusive_client_name?: string | null;
}

export interface CatalogModuleOption {
  id: string;
  title: string;
  status: 'draft' | 'published';
  productIds: string[];
  exclusive_user_id?: string | null;
  exclusive_client_name?: string | null;
  lessons: CatalogLessonOption[];
}

export type GiftModalMode = 'new' | 'existing';

interface Props {
  open: boolean;
  initialMode: GiftModalMode;
  clientId: string;
  clientName: string;
  modules: CatalogModuleOption[];
  categories: Array<{ id: string; name: string }>;
  onClose: () => void;
  onSuccess: () => Promise<void> | void;
}

const CONTENT_TYPE_LABELS: Record<LessonContentType, string> = {
  video: 'Videoaula',
  audio: 'Áudio',
  text: 'Texto / Leitura',
  pdf: 'PDF',
  material: 'Material complementar',
  link: 'Link externo',
  exercise: 'Exercício / Atividade',
};

function describeModuleVisibility(mod: CatalogModuleOption): string {
  const tags: string[] = [];
  if (mod.status === 'draft') tags.push('Oculto / Rascunho');
  else if (mod.productIds.length === 0 && !mod.exclusive_user_id) tags.push('Oculto / Sem produto');
  if (mod.exclusive_user_id) {
    tags.push(
      mod.exclusive_client_name ? `Exclusivo: ${mod.exclusive_client_name}` : 'Exclusivo',
    );
  }
  tags.push(`${mod.lessons.length} aula(s)`);
  return tags.join(' • ');
}

export function ClientGiftModal({
  open,
  initialMode,
  clientId,
  clientName,
  modules,
  categories,
  onClose,
  onSuccess,
}: Props) {
  const { showToast } = useToast();
  const [mode, setMode] = useState<GiftModalMode>(initialMode);
  const [saving, setSaving] = useState(false);

  // Mode 1: Existing content override (module or specific lesson)
  const [targetType, setTargetType] = useState<'module' | 'lesson'>('module');
  const [existingModuleId, setExistingModuleId] = useState('');
  const [lessonFilterModuleId, setLessonFilterModuleId] = useState('');
  const [existingLessonId, setExistingLessonId] = useState('');
  const [accessAction, setAccessAction] = useState<'gift' | 'grant' | 'restrict'>('gift');
  const [existingReason, setExistingReason] = useState('');
  const [notifyExisting, setNotifyExisting] = useState(true);

  // Mode 2: Brand-new exclusive gift (new video/content or new module)
  const [giftKind, setGiftKind] = useState<'lesson' | 'module'>('lesson');
  const [targetModuleId, setTargetModuleId] = useState('');
  const [modTitle, setModTitle] = useState('');
  const [modDesc, setModDesc] = useState('');
  const [modCatId, setModCatId] = useState('');
  const [modCover, setModCover] = useState('');
  const [includeFirstLesson, setIncludeFirstLesson] = useState(true);

  const [lTitle, setLTitle] = useState('');
  const [lSummary, setLSummary] = useState('');
  const [lType, setLType] = useState<LessonContentType>('video');
  const [lBody, setLBody] = useState('');
  const [lMediaUrl, setLMediaUrl] = useState('');
  const [lStorageFile, setLStorageFile] = useState<string | null>(null);
  const [lMime, setLMime] = useState<string | null>(null);
  const [lFileSize, setLFileSize] = useState<number | null>(null);
  const [lExternalUrl, setLExternalUrl] = useState('');
  const [newReason, setNewReason] = useState('');
  const [notifyNew, setNotifyNew] = useState(true);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [uploadPercent, setUploadPercent] = useState(0);

  const allLessonOptions = useMemo(() => {
    const out: Array<CatalogLessonOption & { moduleTitle: string }> = [];
    for (const mod of modules) {
      if (lessonFilterModuleId && mod.id !== lessonFilterModuleId) continue;
      for (const l of mod.lessons) {
        out.push({ ...l, moduleTitle: mod.title });
      }
    }
    return out;
  }, [modules, lessonFilterModuleId]);

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    if (!existingModuleId && modules[0]) setExistingModuleId(modules[0].id);
  }, [open, initialMode, modules, existingModuleId]);

  useEffect(() => {
    if (!open) return;
    if (allLessonOptions.length > 0 && !allLessonOptions.some((l) => l.id === existingLessonId)) {
      setExistingLessonId(allLessonOptions[0].id);
    } else if (allLessonOptions.length === 0) {
      setExistingLessonId('');
    }
  }, [open, allLessonOptions, existingLessonId]);

  function resetNewForm() {
    setModTitle('');
    setModDesc('');
    setModCatId('');
    setModCover('');
    setIncludeFirstLesson(true);
    setTargetModuleId('');
    setLTitle('');
    setLSummary('');
    setLType('video');
    setLBody('');
    setLMediaUrl('');
    setLStorageFile(null);
    setLMime(null);
    setLFileSize(null);
    setLExternalUrl('');
    setNewReason('');
    setUploadPercent(0);
  }

  async function handleUploadLessonFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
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
      showToast('Arquivo enviado com segurança!', 'success');
    } catch (err) {
      showToast(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Erro no upload do arquivo.',
        'error',
      );
    } finally {
      setUploadingMedia(false);
    }
  }

  async function handleSubmitExisting(e: React.FormEvent) {
    e.preventDefault();
    if (targetType === 'module' && !existingModuleId) {
      showToast('Selecione um módulo para continuar.', 'error');
      return;
    }
    if (targetType === 'lesson' && !existingLessonId) {
      showToast('Selecione uma aula ou vídeo para continuar.', 'error');
      return;
    }

    setSaving(true);
    try {
      await apiFetch(`/api/admin/clients/${clientId}/overrides`, {
        method: 'POST',
        body: JSON.stringify({
          moduleId: targetType === 'module' ? existingModuleId : undefined,
          lessonId: targetType === 'lesson' ? existingLessonId : undefined,
          accessMode: accessAction === 'restrict' ? 'restrict' : 'grant',
          isGift: accessAction === 'gift',
          notifyClient: accessAction === 'gift' ? notifyExisting : false,
          reason: existingReason,
        }),
      });
      showToast(
        accessAction === 'gift'
          ? 'Brinde liberado na área de membros da cliente!'
          : accessAction === 'grant'
            ? 'Conteúdo liberado para a cliente.'
            : 'Restrição aplicada para a cliente.',
        'success',
      );
      setExistingReason('');
      onClose();
      await onSuccess();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao aplicar regra.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmitNewGift(e: React.FormEvent) {
    e.preventDefault();
    if (giftKind === 'module' && !modTitle.trim()) {
      showToast('Informe o título do novo módulo.', 'error');
      return;
    }
    if ((giftKind === 'lesson' || includeFirstLesson) && !lTitle.trim()) {
      showToast('Informe o título do vídeo ou conteúdo.', 'error');
      return;
    }

    setSaving(true);
    try {
      const lessonPayload =
        giftKind === 'lesson' || includeFirstLesson
          ? {
              title: lTitle.trim(),
              summary: lSummary,
              contentType: lType,
              bodyText: lBody,
              mediaUrl: lMediaUrl,
              storageFilename: lStorageFile,
              mimeType: lMime,
              fileSizeBytes: lFileSize,
              externalUrl: lExternalUrl,
              durationSeconds: 0,
            }
          : undefined;

      await apiFetch(`/api/admin/clients/${clientId}/gifts`, {
        method: 'POST',
        body: JSON.stringify({
          kind: giftKind,
          reason: newReason,
          notifyClient: notifyNew,
          targetModuleId: giftKind === 'lesson' ? targetModuleId || null : undefined,
          module:
            giftKind === 'module'
              ? {
                  title: modTitle.trim(),
                  description: modDesc,
                  categoryId: modCatId || null,
                  coverImageUrl: modCover || null,
                }
              : undefined,
          lesson: lessonPayload,
        }),
      });

      showToast('Brinde exclusivo adicionado na área de membros da cliente!', 'success');
      resetNewForm();
      onClose();
      await onSuccess();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao adicionar brinde.', 'error');
    } finally {
      setSaving(false);
    }
  }

  const showLessonForm = giftKind === 'lesson' || includeFirstLesson;

  return (
    <BottomSheet
      open={open}
      onClose={() => !saving && !uploadingMedia && onClose()}
      title="Brindes & Conteúdo Individual"
      subtitle={`Cliente: ${clientName}`}
    >
      <div className="space-y-4">
        {/* Top Mode Switcher */}
        <div className="grid grid-cols-2 gap-2 rounded-2xl border border-[#E6DCE9] bg-[#FAF6FB] p-1">
          <button
            type="button"
            onClick={() => setMode('new')}
            className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition ${
              mode === 'new'
                ? 'bg-[#3E0049] text-white shadow-xs'
                : 'text-[#433946] hover:bg-white/70'
            }`}
          >
            <Plus className="h-3.5 w-3.5" />
            Adicionar novo brinde
          </button>
          <button
            type="button"
            onClick={() => setMode('existing')}
            className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition ${
              mode === 'existing'
                ? 'bg-[#3E0049] text-white shadow-xs'
                : 'text-[#433946] hover:bg-white/70'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Liberar existente / oculto
          </button>
        </div>

        {mode === 'existing' ? (
          <form onSubmit={handleSubmitExisting} className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-[#1F1722]">O que você quer liberar?</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setTargetType('module')}
                  className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition ${
                    targetType === 'module'
                      ? 'border-[#3E0049] bg-[#F4ECF6] text-[#3E0049]'
                      : 'border-[#DDD3C8] bg-white text-[#564D58]'
                  }`}
                >
                  <Layers className="h-3.5 w-3.5" />
                  Módulo inteiro
                </button>
                <button
                  type="button"
                  onClick={() => setTargetType('lesson')}
                  className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition ${
                    targetType === 'lesson'
                      ? 'border-[#3E0049] bg-[#F4ECF6] text-[#3E0049]'
                      : 'border-[#DDD3C8] bg-white text-[#564D58]'
                  }`}
                >
                  <Gift className="h-3.5 w-3.5" />
                  Vídeo / aula avulsa
                </button>
              </div>
            </div>

            {targetType === 'module' ? (
              <Select
                label="Módulo (inclui módulos ocultos / sem produto)"
                value={existingModuleId}
                onChange={(e) => setExistingModuleId(e.target.value)}
              >
                {modules.length === 0 && <option value="">Nenhum módulo cadastrado</option>}
                {modules.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title} ({describeModuleVisibility(m)})
                  </option>
                ))}
              </Select>
            ) : (
              <div className="space-y-3">
                <Select
                  label="Filtrar por módulo (opcional)"
                  value={lessonFilterModuleId}
                  onChange={(e) => setLessonFilterModuleId(e.target.value)}
                >
                  <option value="">Todos os módulos</option>
                  {modules.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title}
                    </option>
                  ))}
                </Select>
                <Select
                  label="Aula / Vídeo específico (inclui conteúdos ocultos)"
                  value={existingLessonId}
                  onChange={(e) => setExistingLessonId(e.target.value)}
                >
                  {allLessonOptions.length === 0 && <option value="">Nenhuma aula disponível</option>}
                  {allLessonOptions.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.moduleTitle} → {l.title} ({CONTENT_TYPE_LABELS[l.content_type]}
                      {l.status === 'draft' ? ' • Oculto/Rascunho' : ''})
                    </option>
                  ))}
                </Select>
              </div>
            )}

            <Select
              label="Tipo de regra"
              value={accessAction}
              onChange={(e) => setAccessAction(e.target.value as 'gift' | 'grant' | 'restrict')}
            >
              <option value="gift">Liberar como Brinde (exibe selo dourado para a cliente)</option>
              <option value="grant">Liberar manualmente (sem selo de brinde)</option>
              <option value="restrict">Restringir acesso para esta cliente</option>
            </Select>

            <Input
              label="Observação / mensagem do brinde (opcional)"
              placeholder="Ex.: Presente especial pela sua dedicação"
              value={existingReason}
              onChange={(e) => setExistingReason(e.target.value)}
            />

            {accessAction === 'gift' && (
              <label className="flex items-center gap-2 text-xs text-[#433946]">
                <input
                  type="checkbox"
                  checked={notifyExisting}
                  onChange={(e) => setNotifyExisting(e.target.checked)}
                  className="h-4 w-4 accent-[#3E0049]"
                />
                <span>Enviar notificação na área de membros avisando do brinde</span>
              </label>
            )}

            <Button type="submit" fullWidth size="lg" loading={saving}>
              Aplicar para {clientName.split(' ')[0]}
            </Button>
          </form>
        ) : (
          <form onSubmit={handleSubmitNewGift} className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-[#1F1722]">
                O que você quer adicionar direto para esta cliente?
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setGiftKind('lesson')}
                  className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition ${
                    giftKind === 'lesson'
                      ? 'border-[#C98C0E] bg-[#FBF4E3] text-[#7A5106]'
                      : 'border-[#DDD3C8] bg-white text-[#564D58]'
                  }`}
                >
                  <Gift className="h-3.5 w-3.5" />
                  Novo Vídeo / Conteúdo
                </button>
                <button
                  type="button"
                  onClick={() => setGiftKind('module')}
                  className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition ${
                    giftKind === 'module'
                      ? 'border-[#C98C0E] bg-[#FBF4E3] text-[#7A5106]'
                      : 'border-[#DDD3C8] bg-white text-[#564D58]'
                  }`}
                >
                  <Layers className="h-3.5 w-3.5" />
                  Novo Módulo de Brinde
                </button>
              </div>
              <p className="text-[11px] text-[#665B69]">
                Este conteúdo fica visível somente na área de membros de <strong>{clientName}</strong>, com selo de Brinde.
              </p>
            </div>

            {giftKind === 'module' ? (
              <div className="space-y-3 rounded-2xl border border-[#F0DCAD] bg-[#FFFDF8] p-3.5">
                <Input
                  label="Título do módulo de brinde"
                  placeholder="Ex.: Meditação Guiada Exclusiva"
                  value={modTitle}
                  onChange={(e) => setModTitle(e.target.value)}
                  required
                />
                <Textarea
                  label="Descrição (opcional)"
                  rows={2}
                  value={modDesc}
                  onChange={(e) => setModDesc(e.target.value)}
                />
                <div className="grid gap-3 sm:grid-cols-2">
                  <Select label="Categoria (opcional)" value={modCatId} onChange={(e) => setModCatId(e.target.value)}>
                    <option value="">Sem categoria</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </Select>
                  <div className="space-y-1.5">
                    <label className="block text-sm font-medium text-[#1F1722]">Capa (opcional)</label>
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
                </div>
                <label className="flex items-center gap-2 text-xs font-medium text-[#3E0049]">
                  <input
                    type="checkbox"
                    checked={includeFirstLesson}
                    onChange={(e) => setIncludeFirstLesson(e.target.checked)}
                    className="h-4 w-4 accent-[#3E0049]"
                  />
                  <span>Já adicionar o primeiro vídeo / conteúdo dentro deste módulo</span>
                </label>
              </div>
            ) : (
              <Select
                label="Onde exibir este vídeo / conteúdo?"
                value={targetModuleId}
                onChange={(e) => setTargetModuleId(e.target.value)}
              >
                <option value="">Módulo exclusivo automático ("Brindes Exclusivos")</option>
                {modules.map((m) => (
                  <option key={m.id} value={m.id}>
                    Dentro de: {m.title} (somente esta cliente verá o brinde)
                  </option>
                ))}
              </Select>
            )}

            {showLessonForm && (
              <div className="space-y-3 rounded-2xl border border-[#E8E1D9] bg-[#FAF8F5] p-3.5">
                <Input
                  label="Título do vídeo ou conteúdo"
                  placeholder="Ex.: Vídeo bônus — Técnica de Ancoragem"
                  value={lTitle}
                  onChange={(e) => setLTitle(e.target.value)}
                  required
                />
                <div className="grid grid-cols-2 gap-3">
                  <Select
                    label="Tipo"
                    value={lType}
                    onChange={(e) => setLType(e.target.value as LessonContentType)}
                  >
                    <option value="video">Videoaula</option>
                    <option value="audio">Áudio</option>
                    <option value="text">Texto / Leitura</option>
                    <option value="pdf">PDF</option>
                    <option value="material">Material complementar</option>
                    <option value="link">Link externo</option>
                    <option value="exercise">Exercício / Atividade</option>
                  </Select>
                  <Input
                    label="Resumo curto (opcional)"
                    value={lSummary}
                    onChange={(e) => setLSummary(e.target.value)}
                  />
                </div>

                {(lType === 'video' || lType === 'audio' || lType === 'pdf' || lType === 'material') && (
                  <div className="space-y-2.5 rounded-xl border border-[#E8E1D9] bg-white p-3">
                    <label className="block text-xs font-semibold text-[#3E0049]">
                      {lType === 'video'
                        ? 'Enviar vídeo direto (MP4, WebM, MOV)'
                        : 'Enviar arquivo protegido'}
                    </label>
                    <input
                      type="file"
                      accept={
                        lType === 'video'
                          ? 'video/mp4,video/webm,video/quicktime'
                          : lType === 'audio'
                            ? 'audio/*'
                            : lType === 'pdf'
                              ? 'application/pdf'
                              : undefined
                      }
                      onChange={handleUploadLessonFile}
                      className="text-xs"
                    />
                    {uploadingMedia && (
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] font-semibold text-[#3E0049]">
                          <span>Enviando arquivo...</span>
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
                        <span className="truncate">{lStorageFile.replace(/^r2:/, '')}</span>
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
                    <Input
                      label="Ou cole URL de vídeo externo (YouTube, Vimeo ou MP4)"
                      value={lMediaUrl}
                      onChange={(e) => setLMediaUrl(e.target.value)}
                    />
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

                <Textarea
                  label="Texto / Mensagem / Instruções (opcional)"
                  rows={3}
                  value={lBody}
                  onChange={(e) => setLBody(e.target.value)}
                />
              </div>
            )}

            <Input
              label="Motivo ou dedicatória do brinde (opcional)"
              placeholder="Ex.: Presente especial da Camila para você"
              value={newReason}
              onChange={(e) => setNewReason(e.target.value)}
            />

            <label className="flex items-center gap-2 text-xs text-[#433946]">
              <input
                type="checkbox"
                checked={notifyNew}
                onChange={(e) => setNotifyNew(e.target.checked)}
                className="h-4 w-4 accent-[#3E0049]"
              />
              <span>Enviar notificação para a cliente na área de membros</span>
            </label>

            <Button type="submit" fullWidth size="lg" loading={saving || uploadingMedia}>
              <Gift className="h-4 w-4" />
              Adicionar brinde para {clientName.split(' ')[0]}
            </Button>
          </form>
        )}
      </div>
    </BottomSheet>
  );
}
