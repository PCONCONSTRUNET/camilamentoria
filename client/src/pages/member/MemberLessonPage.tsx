import React, { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Gift,
  Mic,
  Paperclip,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Save,
  Square,
  Trash2,
  Upload,
  Video,
} from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Input, Textarea } from '../../components/ui/Input';
import { PageSkeleton } from '../../components/ui/PageSkeleton';
import { apiFetch, ApiError, formatDateTimeSp } from '../../lib/api';
import { uploadFileSmart } from '../../lib/r2Upload';
import { parseVideoLink } from '../../lib/videoLink';
import { useToast } from '../../context/ToastContext';

interface LessonDetail {
  id: string;
  moduleId: string;
  moduleTitle: string;
  title: string;
  summary: string;
  contentType: 'video' | 'text' | 'pdf' | 'audio' | 'material' | 'link' | 'exercise';
  bodyText: string;
  mediaUrl: string | null;
  externalUrl: string | null;
  mimeType: string | null;
  durationSeconds: number;
  isGift?: boolean;
}

interface LessonProgress {
  completed: boolean;
  completedAt: string | null;
  lastPositionSeconds: number;
  exerciseNotes: string;
}

interface ExerciseAttachment {
  id: string;
  kind: 'file' | 'audio';
  title: string;
  mimeType: string;
  fileSizeBytes: number;
  durationSeconds: number;
  createdAt: string;
  url: string;
}

interface LessonMaterial {
  id: string;
  title: string;
  url: string;
}

function formatSecs(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c)) return c;
  }
  return '';
}

function extFromAudioMime(mime: string): string {
  const clean = mime.split(';')[0]?.trim().toLowerCase() ?? '';
  if (clean.includes('mp4') || clean.includes('m4a')) return 'm4a';
  if (clean.includes('ogg')) return 'ogg';
  if (clean.includes('mpeg') || clean.includes('mp3')) return 'mp3';
  if (clean.includes('wav')) return 'wav';
  return 'webm';
}

export function MemberLessonPage() {
  const { lessonId } = useParams();
  const { showToast } = useToast();

  const [lesson, setLesson] = useState<LessonDetail | null>(null);
  const [progress, setProgress] = useState<LessonProgress>({
    completed: false,
    completedAt: null,
    lastPositionSeconds: 0,
    exerciseNotes: '',
  });
  const [attachments, setAttachments] = useState<ExerciseAttachment[]>([]);
  const [materials, setMaterials] = useState<LessonMaterial[]>([]);
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // Audio player state (lesson audio)
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);

  // Exercise attachments & voice recording state
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [deletingAttId, setDeletingAttId] = useState<string | null>(null);
  const [audioTitle, setAudioTitle] = useState('');
  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordStreamRef = useRef<MediaStream | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordSecondsRef = useRef(0);
  const discardRecordingRef = useRef(false);

  useEffect(() => {
    if (!lessonId) return;
    setLoading(true);
    setError('');
    apiFetch<{
      lesson: LessonDetail;
      progress: LessonProgress;
      attachments?: ExerciseAttachment[];
      materials?: LessonMaterial[];
    }>(`/api/member/lessons/${lessonId}`)
      .then((res) => {
        setLesson(res.lesson);
        setProgress(res.progress);
        setNotes(res.progress.exerciseNotes ?? '');
        setAttachments(res.attachments ?? []);
        setMaterials(res.materials ?? []);
        setCurrentTime(res.progress.lastPositionSeconds ?? 0);
      })
      .catch((err) => {
        setError(err instanceof ApiError ? err.message : 'Conteúdo indisponível.');
      })
      .finally(() => setLoading(false));
  }, [lessonId]);

  useEffect(() => {
    return () => {
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      if (recordStreamRef.current) {
        recordStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  async function saveProgress(patch: Partial<LessonProgress>, showFeedback = false) {
    if (!lesson) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ progress: LessonProgress }>(
        `/api/member/lessons/${lesson.id}/progress`,
        {
          method: 'PUT',
          body: JSON.stringify(patch),
        },
      );
      setProgress(res.progress);
      if (showFeedback) showToast('Progresso e respostas salvos.', 'success');
    } catch (err) {
      if (showFeedback) {
        showToast(err instanceof ApiError ? err.message : 'Erro ao salvar.', 'error');
      }
    } finally {
      setSaving(false);
    }
  }

  async function uploadAndSaveExerciseAttachment(
    file: File,
    kind: 'file' | 'audio',
    title: string,
    durationSeconds = 0,
  ) {
    if (!lesson) return;
    setUploadingAttachment(true);
    try {
      const uploaded = await uploadFileSmart({
        file,
        scope: 'exercise-attachment',
        presignEndpoint: '/api/member/uploads/presign',
        fallbackEndpoint: '/api/member/upload-exercise-attachment',
        fallbackFieldName: 'file',
      });

      if (!uploaded.storageFilename) {
        throw new Error('Não foi possível armazenar o arquivo.');
      }

      const res = await apiFetch<{ attachment: ExerciseAttachment }>(
        `/api/member/lessons/${lesson.id}/attachments`,
        {
          method: 'POST',
          body: JSON.stringify({
            kind,
            title: title.trim() || file.name,
            storageFilename: uploaded.storageFilename,
            mimeType: uploaded.mimeType,
            fileSizeBytes: uploaded.fileSizeBytes,
            durationSeconds,
          }),
        },
      );

      setAttachments((prev) => [res.attachment, ...prev]);
      showToast(
        kind === 'audio' ? 'Áudio gravado e salvo na atividade!' : 'Arquivo anexado com sucesso!',
        'success',
      );
    } catch (err) {
      showToast(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Erro ao enviar anexo.',
        'error',
      );
    } finally {
      setUploadingAttachment(false);
    }
  }

  async function handleFileSelect(
    e: React.ChangeEvent<HTMLInputElement>,
    kind: 'file' | 'audio',
  ) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const defaultTitle =
      kind === 'audio' && audioTitle.trim() ? audioTitle.trim() : file.name;
    await uploadAndSaveExerciseAttachment(file, kind, defaultTitle, 0);
    if (kind === 'audio') setAudioTitle('');
  }

  async function startRecording() {
    if (recording || uploadingAttachment) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      showToast(
        'Seu navegador não suporta gravação direta. Use "Enviar arquivo de áudio".',
        'error',
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chosenMime = pickSupportedAudioMime();
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);

      discardRecordingRef.current = false;
      recordChunksRef.current = [];
      recordSecondsRef.current = 0;
      setRecordingSeconds(0);
      recordStreamRef.current = stream;
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        if (recordTimerRef.current) {
          window.clearInterval(recordTimerRef.current);
          recordTimerRef.current = null;
        }
        stream.getTracks().forEach((t) => t.stop());
        recordStreamRef.current = null;
        recorderRef.current = null;
        setRecording(false);

        if (discardRecordingRef.current) {
          recordChunksRef.current = [];
          return;
        }

        const rawMime = recorder.mimeType || chosenMime || 'audio/webm';
        const cleanMime = rawMime.split(';')[0]?.trim() || 'audio/webm';
        const blob = new Blob(recordChunksRef.current, { type: cleanMime });
        recordChunksRef.current = [];

        if (blob.size === 0) {
          showToast('Nenhum áudio capturado. Tente novamente.', 'error');
          return;
        }

        const audioIndex = attachments.filter((a) => a.kind === 'audio').length + 1;
        const finalTitle = audioTitle.trim() || `Relato em áudio ${audioIndex}`;
        const ext = extFromAudioMime(cleanMime);
        const file = new File([blob], `relato-${Date.now()}.${ext}`, { type: cleanMime });
        setAudioTitle('');
        void uploadAndSaveExerciseAttachment(file, 'audio', finalTitle, recordSecondsRef.current);
      };

      recorder.start(500);
      setRecording(true);
      recordTimerRef.current = window.setInterval(() => {
        recordSecondsRef.current += 1;
        setRecordingSeconds(recordSecondsRef.current);
      }, 1000);
    } catch {
      showToast('Permissão de microfone negada ou microfone indisponível.', 'error');
    }
  }

  function stopRecording(saveAudio: boolean) {
    discardRecordingRef.current = !saveAudio;
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    } else {
      if (recordTimerRef.current) {
        window.clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      if (recordStreamRef.current) {
        recordStreamRef.current.getTracks().forEach((t) => t.stop());
        recordStreamRef.current = null;
      }
      setRecording(false);
    }
  }

  async function handleDeleteAttachment(attachmentId: string) {
    if (!lesson) return;
    setDeletingAttId(attachmentId);
    try {
      await apiFetch(`/api/member/lessons/${lesson.id}/attachments/${attachmentId}`, {
        method: 'DELETE',
      });
      setAttachments((prev) => prev.filter((a) => a.id !== attachmentId));
      showToast('Anexo removido.', 'info');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao remover anexo.', 'error');
    } finally {
      setDeletingAttId(null);
    }
  }

  function handleMediaPositionPersist(sec: number) {
    void saveProgress({ lastPositionSeconds: Math.floor(sec) }, false);
  }

  function toggleAudioPlay() {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play();
      setPlaying(true);
    } else {
      el.pause();
      setPlaying(false);
      handleMediaPositionPersist(el.currentTime);
    }
  }

  function seekAudio(delta: number) {
    const el = audioRef.current;
    if (!el) return;
    el.currentTime = Math.max(0, Math.min(el.duration || 0, el.currentTime + delta));
    setCurrentTime(el.currentTime);
  }

  function cycleSpeed() {
    const next = playbackRate === 1 ? 1.25 : playbackRate === 1.25 ? 1.5 : 1;
    setPlaybackRate(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  }

  if (loading) {
    return <PageSkeleton variant="detail" />;
  }

  if (error || !lesson) {
    return (
      <Card>
        <p className="text-sm text-[#942435]">{error || 'Conteúdo não encontrado.'}</p>
        <Link to="/app/conteudos" className="mt-4 inline-block">
          <Button variant="secondary" size="sm">
            Voltar aos conteúdos
          </Button>
        </Link>
      </Card>
    );
  }

  const video = lesson.mediaUrl ? parseVideoLink(lesson.mediaUrl) : null;
  const embedUrl = video?.kind === 'iframe' ? video.src : null;
  const savedAudios = attachments.filter((a) => a.kind === 'audio');
  const savedFiles = attachments.filter((a) => a.kind === 'file');

  return (
    <div className="space-y-4 animate-fade-slide">
      <div className="flex items-center justify-between gap-2">
        <Link
          to={`/app/conteudos?modulo=${lesson.moduleId}`}
          className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-[#3E0049]"
        >
          <ArrowLeft className="h-4 w-4" />
          Voltar
        </Link>
        <div className="flex flex-wrap items-center gap-1.5">
          {lesson.isGift && (
            <Badge tone="gold">
              <Gift className="h-3 w-3" />
              Brinde exclusivo
            </Badge>
          )}
          {progress.completed && <Badge tone="success">Concluída</Badge>}
        </div>
      </div>

      <div>
        <p className="text-xs font-medium text-[#665B69]">{lesson.moduleTitle}</p>
        <h1 className="mt-1 font-display text-3xl font-semibold leading-tight text-[#3E0049]">
          {lesson.title}
        </h1>
        {lesson.summary && (
          <p className="mt-1.5 text-sm leading-relaxed text-[#564D58]">{lesson.summary}</p>
        )}
      </div>

      {/* Video */}
      {lesson.contentType === 'video' && lesson.mediaUrl && (
        <Card padding="none" className="overflow-hidden bg-black">
          {embedUrl ? (
            <div className="aspect-video w-full">
              <iframe
                src={embedUrl}
                title={lesson.title}
                className="h-full w-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
          ) : (
            <video
              ref={videoRef}
              controls
              playsInline
              className="aspect-video w-full"
              src={lesson.mediaUrl}
              onLoadedMetadata={() => {
                if (videoRef.current && progress.lastPositionSeconds > 0) {
                  videoRef.current.currentTime = progress.lastPositionSeconds;
                }
              }}
              onPause={(e) => handleMediaPositionPersist(e.currentTarget.currentTime)}
              onEnded={() => void saveProgress({ completed: true }, true)}
            />
          )}
        </Card>
      )}

      {/* Presentation Video Placeholder when not uploaded yet */}
      {lesson.contentType === 'video' && !lesson.mediaUrl && (
        <Card className="border-dashed border-[#D9C7DE] bg-[#FAF6FB] text-center py-8 space-y-2">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-[#3E0049] shadow-2xs">
            <Video className="h-6 w-6" />
          </div>
          <p className="text-sm font-semibold text-[#3E0049]">
            Vídeo de apresentação em preparação
          </p>
          <p className="mx-auto max-w-md text-xs text-[#665B69]">
            Assim que a Camila enviar o vídeo oficial de boas-vindas no painel administrativo, ele
            aparecerá automaticamente aqui.
          </p>
        </Card>
      )}

      {/* Files the mentor attached to this lesson */}
      {materials.length > 0 && (
        <Card className="space-y-2.5">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-[#3E0049]">
            <Paperclip className="h-4 w-4" />
            Materiais desta aula
          </p>
          {materials.map((m) => (
            <a
              key={m.id}
              href={m.url}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-between gap-3 rounded-xl border border-[#E5DCE7] bg-[#FAF8F5] px-3 py-2.5 transition hover:border-[#3E0049]"
            >
              <span className="flex min-w-0 items-center gap-2.5 text-sm font-medium text-[#1F1722]">
                <FileText className="h-4 w-4 shrink-0 text-[#3E0049]" />
                <span className="truncate">{m.title}</span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#3E0049]">
                <Download className="h-3.5 w-3.5" />
                Abrir
              </span>
            </a>
          ))}
        </Card>
      )}

      {/* Custom Mobile-First Hypnosis Audio Player */}
      {lesson.contentType === 'audio' && lesson.mediaUrl && (
        <Card className="space-y-4 border-[#E3D0E8] bg-[#FAF6FB]">
          <audio
            ref={audioRef}
            src={lesson.mediaUrl}
            preload="metadata"
            onLoadedMetadata={(e) => {
              const dur = e.currentTarget.duration || 0;
              setDuration(dur);
              if (progress.lastPositionSeconds > 0 && progress.lastPositionSeconds < dur) {
                e.currentTarget.currentTime = progress.lastPositionSeconds;
                setCurrentTime(progress.lastPositionSeconds);
              }
            }}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onEnded={() => {
              setPlaying(false);
              void saveProgress({ completed: true, lastPositionSeconds: 0 }, true);
            }}
          />

          <div className="flex items-center justify-between text-xs font-medium text-[#3E0049]">
            <span>Áudio Terapêutico</span>
            <button
              type="button"
              onClick={cycleSpeed}
              className="rounded-lg border border-[#E3D0E8] bg-white px-2.5 py-1 font-semibold"
            >
              {playbackRate}x
            </button>
          </div>

          <input
            type="range"
            min={0}
            max={duration || 100}
            value={currentTime}
            aria-label="Progresso do áudio"
            onChange={(e) => {
              const t = Number(e.target.value);
              setCurrentTime(t);
              if (audioRef.current) audioRef.current.currentTime = t;
            }}
            className="w-full accent-[#3E0049]"
          />

          <div className="flex justify-between text-xs text-[#665B69]">
            <span>{formatSecs(currentTime)}</span>
            <span>{formatSecs(duration)}</span>
          </div>

          <div className="flex items-center justify-center gap-4">
            <button
              type="button"
              onClick={() => seekAudio(-15)}
              aria-label="Voltar 15 segundos"
              className="flex h-12 w-12 items-center justify-center rounded-full border border-[#DDD3C8] bg-white text-[#3E0049]"
            >
              <RotateCcw className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={toggleAudioPlay}
              aria-label={playing ? 'Pausar áudio' : 'Reproduzir áudio'}
              className="flex h-14 w-14 items-center justify-center rounded-full bg-[#3E0049] text-white shadow-md"
            >
              {playing ? <Pause className="h-6 w-6" /> : <Play className="ml-0.5 h-6 w-6" />}
            </button>
            <button
              type="button"
              onClick={() => seekAudio(15)}
              aria-label="Avançar 15 segundos"
              className="flex h-12 w-12 items-center justify-center rounded-full border border-[#DDD3C8] bg-white text-[#3E0049]"
            >
              <RotateCw className="h-5 w-5" />
            </button>
          </div>
        </Card>
      )}

      {/* Complementary image / PDF / file attached to lesson */}
      {lesson.contentType !== 'video' && lesson.contentType !== 'audio' && lesson.mediaUrl && (
        <Card className="space-y-3">
          <p className="text-sm font-semibold text-[#1F1722]">Arquivo complementar</p>
          {(lesson.mimeType?.startsWith('image/') ||
            /\.(png|jpe?g|webp|gif)(\?|$)/i.test(lesson.mediaUrl)) && (
            <img
              src={lesson.mediaUrl}
              alt={lesson.title}
              className="max-h-96 w-full rounded-xl border border-[#E5DCE7] bg-[#FAF8F5] object-contain"
            />
          )}
          <div className="flex flex-wrap gap-2.5">
            <a href={lesson.mediaUrl} target="_blank" rel="noreferrer">
              <Button variant="primary" size="sm">
                <Download className="h-4 w-4" />
                Abrir / Baixar arquivo
              </Button>
            </a>
          </div>
        </Card>
      )}

      {/* External Link */}
      {lesson.externalUrl && (
        <Card className="space-y-3">
          <p className="text-sm font-semibold text-[#1F1722]">Recurso externo</p>
          <a href={lesson.externalUrl} target="_blank" rel="noreferrer">
            <Button variant="gold" fullWidth>
              Acessar link externo
              <ExternalLink className="h-4 w-4" />
            </Button>
          </a>
        </Card>
      )}

      {/* Text / Body */}
      {lesson.bodyText && (
        <Card padding="lg">
          <div className="whitespace-pre-line text-sm leading-relaxed text-[#2C2230]">
            {lesson.bodyText}
          </div>
        </Card>
      )}

      {/* Interactive Exercise: Written Notes + Audio Recording + File Attachments */}
      {lesson.contentType === 'exercise' && (
        <div className="space-y-4">
          {/* 1. Written responses */}
          <Card className="space-y-3">
            <Textarea
              label="Suas respostas e anotações pessoais"
              rows={5}
              placeholder="Escreva aqui sua história, contexto, desafios e objetivos..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
            <Button
              variant="secondary"
              loading={saving}
              onClick={() => void saveProgress({ exerciseNotes: notes }, true)}
            >
              <Save className="h-4 w-4" />
              Salvar respostas por escrito
            </Button>
          </Card>

          {/* 2. Voice / Audio Recorder & Saved Audios */}
          <Card className="space-y-4 border-[#E3D0E8] bg-[#FAF6FB]">
            <div>
              <p className="text-sm font-bold text-[#3E0049]">
                Gravar áudio contando o seu caso
              </p>
              <p className="mt-0.5 text-xs text-[#665B69]">
                Prefere falar em vez de digitar? Grave quantos áudios quiser. Eles ficam salvos
                aqui na atividade para a Camila ouvir antes de iniciar sua mentoria.
              </p>
            </div>

            <Input
              label="Título do áudio (opcional)"
              placeholder="Ex.: Minha rotina atual e o que desejo destravar"
              value={audioTitle}
              onChange={(e) => setAudioTitle(e.target.value)}
              disabled={recording || uploadingAttachment}
            />

            {!recording ? (
              <div className="flex flex-wrap items-center gap-2.5">
                <Button
                  type="button"
                  variant="primary"
                  loading={uploadingAttachment}
                  onClick={() => void startRecording()}
                >
                  <Mic className="h-4 w-4" />
                  Gravar áudio agora
                </Button>

                <label className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#D4C4D8] bg-white px-4 py-2 text-xs font-semibold text-[#3E0049] transition hover:bg-[#FAF6FB]">
                  <Upload className="h-4 w-4" />
                  Enviar áudio pronto
                  <input
                    type="file"
                    accept="audio/*"
                    className="hidden"
                    disabled={uploadingAttachment}
                    onChange={(e) => void handleFileSelect(e, 'audio')}
                  />
                </label>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#EBC3CA] bg-[#FDF0F2] p-3.5">
                <div className="flex items-center gap-2.5">
                  <span className="h-3 w-3 animate-pulse rounded-full bg-[#B4233A]" />
                  <div>
                    <p className="text-sm font-bold text-[#942435]">Gravando áudio...</p>
                    <p className="text-xs font-mono text-[#665B69]">
                      Duração: {formatSecs(recordingSeconds)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    onClick={() => stopRecording(true)}
                  >
                    <Square className="h-3.5 w-3.5" />
                    Finalizar e salvar
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => stopRecording(false)}
                  >
                    Cancelar
                  </Button>
                </div>
              </div>
            )}

            {savedAudios.length > 0 && (
              <div className="space-y-2.5 border-t border-[#E6D9EC] pt-3">
                <p className="text-xs font-bold uppercase tracking-wider text-[#3E0049]">
                  Áudios salvos nesta atividade ({savedAudios.length})
                </p>
                {savedAudios.map((att) => (
                  <div
                    key={att.id}
                    className="space-y-2 rounded-xl border border-[#DFD2E3] bg-white p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[#1F1722]">{att.title}</p>
                        <p className="text-[11px] text-[#665B69]">
                          {att.durationSeconds > 0 ? `${formatSecs(att.durationSeconds)} • ` : ''}
                          {formatBytes(att.fileSizeBytes)} • {formatDateTimeSp(att.createdAt).full}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteAttachment(att.id)}
                        disabled={deletingAttId === att.id}
                        aria-label={`Remover áudio ${att.title}`}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#9E2A3B] hover:bg-[#FDF0F2]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <audio controls preload="metadata" src={att.url} className="w-full" />
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* 3. File Attachments */}
          <Card className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-bold text-[#3E0049]">Anexar arquivos de apoio</p>
                <p className="text-xs text-[#665B69]">
                  Envie PDFs, imagens, anotações ou documentos que ajudem a Camila a entender seu
                  momento.
                </p>
              </div>
              <label className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#3E0049] bg-[#FAF6FB] px-4 py-2 text-xs font-semibold text-[#3E0049] transition hover:bg-[#F1E6F5]">
                <Paperclip className="h-4 w-4" />
                {uploadingAttachment ? 'Enviando...' : 'Anexar arquivo'}
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.doc,.docx,.xls,.xlsx,.zip"
                  className="hidden"
                  disabled={uploadingAttachment}
                  onChange={(e) => void handleFileSelect(e, 'file')}
                />
              </label>
            </div>

            {savedFiles.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[#E4DBE7] py-4 text-center text-xs text-[#665B69]">
                Nenhum arquivo anexado ainda.
              </p>
            ) : (
              <div className="space-y-2">
                {savedFiles.map((att) => (
                  <div
                    key={att.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#EFEAE4] bg-[#FAF8F5] px-3 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <FileText className="h-4 w-4 shrink-0 text-[#3E0049]" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[#1F1722]">{att.title}</p>
                        <p className="text-[11px] text-[#665B69]">
                          {formatBytes(att.fileSizeBytes)} • {formatDateTimeSp(att.createdAt).date}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <a href={att.url} target="_blank" rel="noreferrer">
                        <Button type="button" size="sm" variant="outline" className="text-xs">
                          <Download className="h-3.5 w-3.5" />
                          Abrir
                        </Button>
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleDeleteAttachment(att.id)}
                        disabled={deletingAttId === att.id}
                        aria-label={`Remover arquivo ${att.title}`}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9E2A3B] hover:bg-[#FDF0F2]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Mark Completed */}
      <div className="pt-2">
        <Button
          fullWidth
          size="lg"
          variant={progress.completed ? 'outline' : 'primary'}
          loading={saving}
          onClick={() => void saveProgress({ completed: !progress.completed }, true)}
        >
          <CheckCircle2 className="h-5 w-5" />
          {progress.completed ? 'Desmarcar conclusão' : 'Marcar aula como concluída'}
        </Button>
      </div>
    </div>
  );
}
