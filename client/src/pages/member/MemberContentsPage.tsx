import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  Gift,
  Headphones,
  Image as ImageIcon,
  Paperclip,
  PenLine,
  Play,
  PlayCircle,
  Lock,
} from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageSkeleton } from '../../components/ui/PageSkeleton';
import { apiFetch } from '../../lib/api';
import { usePageLoading, usePageState } from '../../lib/pageCache';

interface LessonItem {
  id: string;
  title: string;
  summary: string;
  contentType: 'video' | 'text' | 'pdf' | 'audio' | 'material' | 'link' | 'exercise';
  durationSeconds: number;
  thumbnailUrl?: string | null;
  isGift?: boolean;
  completed: boolean;
  lastPositionSeconds: number;
}

interface ModuleAttachmentItem {
  id: string;
  title: string;
  mimeType: string;
  fileSizeBytes: number;
  url: string;
}

interface ModuleItem {
  id: string;
  title: string;
  description: string;
  coverImageUrl: string | null;
  categoryName: string | null;
  comingSoon?: boolean;
  isGift?: boolean;
  giftLessonsCount?: number;
  totalLessons: number;
  completedLessons: number;
  progressPercent: number;
  attachments?: ModuleAttachmentItem[];
  lessons: LessonItem[];
}

const TYPE_META: Record<LessonItem['contentType'], { label: string; icon: React.ComponentType<{ className?: string }> }> = {
  video: { label: 'Videoaula', icon: PlayCircle },
  audio: { label: 'Áudio', icon: Headphones },
  text: { label: 'Leitura', icon: FileText },
  pdf: { label: 'PDF', icon: FileText },
  material: { label: 'Material', icon: Paperclip },
  link: { label: 'Link externo', icon: ExternalLink },
  exercise: { label: 'Exercício', icon: PenLine },
};

/** Video preview with a play button, so a video lesson is recognizable at a glance. */
function VideoThumbnail({ lesson }: { lesson: LessonItem }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="relative flex aspect-video w-28 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#3E0049] sm:w-40">
      {lesson.thumbnailUrl && !failed && (
        <img
          src={lesson.thumbnailUrl}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
      <span className="relative flex h-9 w-9 items-center justify-center rounded-full bg-white/95 text-[#3E0049] shadow-md">
        <Play className="ml-0.5 h-4 w-4 fill-current" />
      </span>
      {lesson.completed && (
        <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-[#ECF7F1] text-[#1C6445]">
          <CheckCircle2 className="h-3.5 w-3.5" />
        </span>
      )}
    </span>
  );
}

/** Announced module: shows what is coming, with nothing to open yet. */
function ComingSoonModuleCard({ module: mod }: { module: ModuleItem }) {
  return (
    <Card padding="none" className="overflow-hidden border-dashed bg-[#FBF9FC]">
      {mod.coverImageUrl && (
        <img src={mod.coverImageUrl} alt={mod.title} className="h-36 w-full object-cover opacity-60" />
      )}
      <div className="p-4">
        <Badge tone="gold">
          <Lock className="h-3 w-3" />
          Em breve
        </Badge>
        <h2 className="mt-2.5 font-display text-2xl font-semibold leading-snug text-[#3E0049]">
          {mod.title}
        </h2>
        {mod.description && (
          <p className="mt-1.5 text-[13px] leading-relaxed text-[#433946] sm:text-sm">{mod.description}</p>
        )}
        <p className="mt-3 text-xs font-semibold text-[#945D06]">Liberação em breve</p>
      </div>
    </Card>
  );
}

export function MemberContentsPage() {
  const [searchParams] = useSearchParams();
  const initialModule = searchParams.get('modulo');
  const [modules, setModules] = usePageState<ModuleItem[]>('member/contents', 'modules', []);
  const [summary, setSummary] = usePageState('member/contents', 'summary', { totalLessons: 0, completedLessons: 0, overallProgressPercent: 0 });
  const [expandedId, setExpandedId] = useState<string | null>(
    initialModule ?? modules.find((m) => !m.comingSoon)?.id ?? null,
  );
  const [loading, setLoading] = usePageLoading('member/contents');

  useEffect(() => {
    apiFetch<{ modules: ModuleItem[]; summary: typeof summary }>('/api/member/contents')
      .then((res) => {
        setModules(res.modules);
        setSummary(res.summary);
        const firstOpen = res.modules.find((m) => !m.comingSoon);
        if (!initialModule && firstOpen) {
          setExpandedId((cur) => cur ?? firstOpen.id);
        }
      })
      .finally(() => setLoading(false));
  }, [initialModule]);

  if (loading) {
    return <PageSkeleton variant="cards" />;
  }

  return (
    <div className="space-y-5 animate-fade-slide">
      <div>
        <h1 className="font-display text-3xl font-semibold text-[#3E0049]">Conteúdos</h1>
        <p className="mt-1 text-sm text-[#665B69]">
          Acompanhe seus módulos, videoaulas, áudios integrativos e exercícios.
        </p>
      </div>

      {modules.length > 0 && (
        <Card className="bg-white">
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium text-[#564D58]">Progresso geral</span>
            <span className="font-bold text-[#3E0049]">
              {summary.completedLessons} de {summary.totalLessons} ({summary.overallProgressPercent}%)
            </span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#EFEAE4]">
            <div
              className="h-full rounded-full bg-[#3E0049] transition-all"
              style={{ width: `${summary.overallProgressPercent}%` }}
            />
          </div>
        </Card>
      )}

      {modules.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="h-6 w-6" />}
          title="Nenhum conteúdo liberado ainda"
          description="Assim que sua matrícula for confirmada ou liberada pela Camila, seus módulos aparecerão aqui."
        />
      ) : (
        <div className="space-y-4">
          {modules.map((mod) => {
            if (mod.comingSoon) return <ComingSoonModuleCard key={mod.id} module={mod} />;
            const isExpanded = expandedId === mod.id;
            return (
              <Card key={mod.id} padding="none" className="overflow-hidden">
                <button
                  type="button"
                  onClick={() => setExpandedId(isExpanded ? null : mod.id)}
                  className="w-full text-left"
                >
                  {mod.coverImageUrl && (
                    <img
                      src={mod.coverImageUrl}
                      alt={mod.title}
                      className="h-36 w-full object-cover"
                    />
                  )}
                  <div className="p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {mod.isGift ? (
                          <Badge tone="gold">
                            <Gift className="h-3 w-3" />
                            Brinde
                          </Badge>
                        ) : (mod.giftLessonsCount ?? 0) > 0 ? (
                          <Badge tone="gold">
                            <Gift className="h-3 w-3" />
                            {mod.giftLessonsCount} brinde(s)
                          </Badge>
                        ) : null}
                        {mod.categoryName && <Badge tone="plum">{mod.categoryName}</Badge>}
                      </div>
                      <span className="text-xs font-semibold text-[#3E0049]">
                        {mod.completedLessons}/{mod.totalLessons} concluídas
                      </span>
                    </div>
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="mt-2.5 font-display text-2xl font-semibold leading-snug text-[#3E0049]">
                        {mod.title}
                      </h2>
                      <ChevronDown
                        className={`mt-3 h-5 w-5 shrink-0 text-[#3E0049] transition-transform ${
                          isExpanded ? 'rotate-180' : ''
                        }`}
                      />
                    </div>
                    {mod.description && (
                      <p className="mt-1.5 text-[13px] leading-relaxed text-[#433946] sm:text-sm">
                        {mod.description}
                      </p>
                    )}
                    <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#EFEAE4]">
                      <div
                        className="h-full rounded-full bg-[#C98C0E]"
                        style={{ width: `${mod.progressPercent}%` }}
                      />
                    </div>
                  </div>
                </button>

                {isExpanded && (
                  <div className="space-y-3 border-t-[1.5px] border-[#DFD2E3] bg-[#FAF6FB]/75 p-3">
                    {(mod.attachments ?? []).length > 0 && (
                      <div className="space-y-2 rounded-xl border border-[#DFD2E3] bg-white p-3">
                        <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#3E0049]">
                          <Paperclip className="h-3.5 w-3.5" />
                          Materiais &amp; Arquivos do Módulo ({mod.attachments!.length})
                        </p>
                        <div className="space-y-2">
                          {mod.attachments!.map((att) => {
                            const isImg = att.mimeType.startsWith('image/');
                            return (
                              <a
                                key={att.id}
                                href={att.url}
                                target="_blank"
                                rel="noreferrer"
                                className="flex items-center justify-between gap-3 rounded-xl border border-[#E5DCE7] bg-[#FAF8F5] px-3 py-2.5 transition hover:border-[#3E0049]"
                              >
                                <div className="flex min-w-0 items-center gap-2.5">
                                  {isImg ? (
                                    <img
                                      src={att.url}
                                      alt={att.title}
                                      className="h-10 w-10 shrink-0 rounded-lg border border-[#E5DCE7] object-cover"
                                    />
                                  ) : (
                                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#F4ECF6] text-[#3E0049]">
                                      {att.mimeType.includes('image') ? (
                                        <ImageIcon className="h-4 w-4" />
                                      ) : (
                                        <FileText className="h-4 w-4" />
                                      )}
                                    </span>
                                  )}
                                  <span className="truncate text-xs font-semibold text-[#1F1722] sm:text-sm">
                                    {att.title}
                                  </span>
                                </div>
                                <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#3E0049]">
                                  <Download className="h-3.5 w-3.5" />
                                  Abrir
                                </span>
                              </a>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="space-y-2">
                      {mod.lessons.map((lesson) => {
                      const meta = TYPE_META[lesson.contentType];
                      const Icon = meta.icon;
                      return (
                        <Link
                          key={lesson.id}
                          to={`/app/conteudos/aula/${lesson.id}`}
                          className="flex min-h-[62px] items-center justify-between gap-3 rounded-xl border border-[#D4C4D8] bg-white px-3.5 py-3 shadow-xs transition hover:border-[#3E0049]/40 hover:bg-[#FAF6FB]"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            {lesson.contentType === 'video' ? (
                              <VideoThumbnail lesson={lesson} />
                            ) : (
                              <span
                                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                                  lesson.completed
                                    ? 'border border-[#C6E6D4] bg-[#ECF7F1] text-[#1C6445]'
                                    : 'border border-[#DFD2E3] bg-[#FAF6FB] text-[#3E0049]'
                                }`}
                              >
                                {lesson.completed ? (
                                  <CheckCircle2 className="h-4 w-4" />
                                ) : (
                                  <Icon className="h-4 w-4" />
                                )}
                              </span>
                            )}
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="line-clamp-3 text-[14px] font-semibold leading-snug text-[#1F1722]">
                                  {lesson.title}
                                </p>
                                {lesson.isGift && (
                                  <Badge tone="gold" className="text-[10px] px-2 py-0">
                                    <Gift className="h-2.5 w-2.5" />
                                    Brinde
                                  </Badge>
                                )}
                              </div>
                              <p className="mt-0.5 text-xs font-medium text-[#594E5C]">
                                {meta.label}
                                {lesson.lastPositionSeconds > 0 && !lesson.completed
                                  ? ' • Em andamento'
                                  : ''}
                              </p>
                            </div>
                          </div>
                          <ChevronRight className="h-4 w-4 shrink-0 text-[#665B69]" />
                        </Link>
                      );
                    })}
                    </div>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
