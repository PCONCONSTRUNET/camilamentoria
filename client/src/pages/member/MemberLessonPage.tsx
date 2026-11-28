import React, { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  ExternalLink,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Save,
} from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Textarea } from '../../components/ui/Input';
import { apiFetch, ApiError } from '../../lib/api';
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
}

interface LessonProgress {
  completed: boolean;
  completedAt: string | null;
  lastPositionSeconds: number;
  exerciseNotes: string;
}

function getVideoEmbedUrl(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.hostname.includes('youtube.com') && u.searchParams.get('v')) {
      return `https://www.youtube.com/embed/${u.searchParams.get('v')}`;
    }
    if (u.hostname === 'youtu.be') {
      return `https://www.youtube.com/embed/${u.pathname.slice(1)}`;
    }
    if (u.hostname.includes('vimeo.com')) {
      const id = u.pathname.split('/').filter(Boolean).pop();
      return id ? `https://player.vimeo.com/video/${id}` : null;
    }
  } catch {
    return null;
  }
  return null;
}

function formatSecs(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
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
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // Audio player state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);

  useEffect(() => {
    if (!lessonId) return;
    setLoading(true);
    setError('');
    apiFetch<{ lesson: LessonDetail; progress: LessonProgress }>(`/api/member/lessons/${lessonId}`)
      .then((res) => {
        setLesson(res.lesson);
        setProgress(res.progress);
        setNotes(res.progress.exerciseNotes ?? '');
        setCurrentTime(res.progress.lastPositionSeconds ?? 0);
      })
      .catch((err) => {
        setError(err instanceof ApiError ? err.message : 'Conteúdo indisponível.');
      })
      .finally(() => setLoading(false));
  }, [lessonId]);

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
      if (showFeedback) showToast('Progresso salvo.', 'success');
    } catch (err) {
      if (showFeedback) {
        showToast(err instanceof ApiError ? err.message : 'Erro ao salvar.', 'error');
      }
    } finally {
      setSaving(false);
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
    return <div className="h-52 animate-pulse rounded-2xl bg-white border border-[#E8E1D9]" />;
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

  const embedUrl = lesson.mediaUrl ? getVideoEmbedUrl(lesson.mediaUrl) : null;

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
        {progress.completed && <Badge tone="success">Concluída</Badge>}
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

      {/* Custom Mobile-First Hypnosis Audio Player */}
      {lesson.contentType === 'audio' && lesson.mediaUrl && (
        <Card className="border-[#E3D0E8] bg-[#FAF6FB] space-y-4">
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

      {/* PDF / Material download or preview */}
      {(lesson.contentType === 'pdf' || lesson.contentType === 'material') && lesson.mediaUrl && (
        <Card className="space-y-3">
          <p className="text-sm font-semibold text-[#1F1722]">Arquivo complementar</p>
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

      {/* Exercise Notes */}
      {lesson.contentType === 'exercise' && (
        <Card className="space-y-3">
          <Textarea
            label="Suas anotações e reflexões pessoais"
            rows={5}
            placeholder="Escreva aqui seus insights e respostas da atividade..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
          <Button
            variant="secondary"
            loading={saving}
            onClick={() => void saveProgress({ exerciseNotes: notes }, true)}
          >
            <Save className="h-4 w-4" />
            Salvar anotações
          </Button>
        </Card>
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
