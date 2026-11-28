import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  Megaphone,
  Play,
  Sparkles,
} from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { ChannelBrandIcon } from '../../components/ui/BrandChannelIcon';
import { PwaInstallBanner } from '../../components/brand/PwaInstallBanner';
import { useConfig } from '../../context/ConfigContext';
import { apiFetch, formatCountdown } from '../../lib/api';

interface HomeData {
  firstName: string;
  continueLesson: {
    lessonId: string;
    lessonTitle: string;
    moduleId: string;
    moduleTitle: string;
    contentType: string;
    lastPositionSeconds: number;
  } | null;
  nextMentorship: {
    kind: 'individual' | 'group';
    id: string;
    title: string;
    startsAt: string;
    dateBr: string;
    timeBr: string;
    durationMinutes: number;
    meetingChannel?: 'meet' | 'whatsapp';
    hasLink: boolean;
    canJoinNow: boolean;
    meetUrl: string | null;
  } | null;
  modules: Array<{
    id: string;
    title: string;
    description: string;
    coverImageUrl: string | null;
    totalLessons: number;
    completedLessons: number;
    progressPercent: number;
  }>;
  announcements: Array<{
    id: string;
    title: string;
    body: string;
    published_at: string;
  }>;
  sessionsSummary?: {
    planName: string | null;
    billingCycle: string | null;
    expiresAt: string | null;
    granted: number;
    completed: number;
    scheduled: number;
    remaining: number;
    certificateRequired: number;
    certificateEligible: boolean;
  };
}

export function MemberHomePage() {
  const { config } = useConfig();
  const [data, setData] = useState<HomeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState(Date.now());

  const cleanWhatsApp = (config?.contact.whatsappNumber ?? '').replace(/\D/g, '');
  const scheduleWaHref = cleanWhatsApp
    ? `https://wa.me/${cleanWhatsApp}?text=${encodeURIComponent(
        `Olá Camila! Acabei de acessar a área de membros (${data?.firstName ?? ''}) e gostaria de combinar o horário da minha primeira mentoria.`,
      )}`
    : '';

  useEffect(() => {
    apiFetch<HomeData>('/api/member/home')
      .then(setData)
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-20 animate-pulse rounded-2xl bg-white border border-[#E8E1D9]" />
        <div className="h-36 animate-pulse rounded-2xl bg-white border border-[#E8E1D9]" />
        <div className="h-44 animate-pulse rounded-2xl bg-white border border-[#E8E1D9]" />
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-fade-slide">
      {/* Greeting */}
      <section className="pt-1">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#A86F05]">
          Sua Jornada Integrativa
        </p>
        <h1 className="mt-1 font-display text-3xl font-semibold text-[#3E0049] md:text-4xl">
          Olá, {data?.firstName ?? 'bem-vinda'}
        </h1>
      </section>

      <PwaInstallBanner />

      {/* First-step Onboarding Card for newly enrolled members */}
      {data?.sessionsSummary &&
        data.sessionsSummary.granted > 0 &&
        data.sessionsSummary.completed === 0 &&
        data.sessionsSummary.scheduled === 0 &&
        !data.nextMentorship && (
          <Card className="border-[#C98C0E]/60 bg-gradient-to-br from-[#FFFDF7] to-[#FAF4E4] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Badge tone="gold">Primeiro Passo</Badge>
              <span className="text-xs font-semibold text-[#9A6306]">
                {data.sessionsSummary.granted} sessão(ões) disponível(is)
              </span>
            </div>
            <div>
              <h2 className="font-display text-xl font-semibold text-[#3E0049]">
                Sua inscrição está ativa! Vamos combinar sua 1ª sessão?
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#433946] sm:text-sm">
                Enquanto explora os áudios e aulas gravadas abaixo, você já pode falar direto com
                a Camila no WhatsApp para definir o melhor dia e horário da sua primeira mentoria
                1:1.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {scheduleWaHref && (
                <a href={scheduleWaHref} target="_blank" rel="noreferrer">
                  <Button size="sm" variant="primary">
                    <ChannelBrandIcon channel="whatsapp" size={16} />
                    Combinar horário no WhatsApp
                  </Button>
                </a>
              )}
              <Link to="/app/conteudos">
                <Button size="sm" variant="outline">
                  <BookOpen className="h-4 w-4" />
                  Começar pelas aulas
                </Button>
              </Link>
            </div>
          </Card>
        )}

      {/* Sessions Summary */}
      {data?.sessionsSummary && (data.sessionsSummary.granted > 0 || data.sessionsSummary.completed > 0 || data.sessionsSummary.scheduled > 0) && (
        <Card className="border-[#E8DFC8] bg-[#FFFDF8] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#A86F05]">
                Controle das suas Sessões
              </p>
              <h2 className="font-display text-xl font-semibold text-[#3E0049]">
                {data.sessionsSummary.planName ?? 'Mentoria ELO'}
              </h2>
            </div>
            <Badge tone={data.sessionsSummary.certificateEligible ? 'success' : 'gold'}>
              <Award className="mr-1 inline h-3 w-3" />
              Certificado: {Math.min(data.sessionsSummary.completed, data.sessionsSummary.certificateRequired)}/{data.sessionsSummary.certificateRequired}
            </Badge>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl border border-[#EFEAE4] bg-white p-2.5 text-center">
              <p className="text-[11px] font-medium text-[#594E5C]">Realizadas</p>
              <p className="mt-0.5 text-lg font-bold text-[#1C6445]">{data.sessionsSummary.completed}</p>
            </div>
            <div className="rounded-xl border border-[#EFEAE4] bg-white p-2.5 text-center">
              <p className="text-[11px] font-medium text-[#594E5C]">Agendadas</p>
              <p className="mt-0.5 text-lg font-bold text-[#A86F05]">{data.sessionsSummary.scheduled}</p>
            </div>
            <div className="rounded-xl border border-[#EFEAE4] bg-white p-2.5 text-center">
              <p className="text-[11px] font-medium text-[#594E5C]">Disponíveis</p>
              <p className="mt-0.5 text-lg font-bold text-[#3E0049]">{data.sessionsSummary.remaining}</p>
            </div>
          </div>
          <div className="space-y-2">
            {data.sessionsSummary.granted > 0 && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-[#433946]">
                  <span>Progresso das suas sessões do plano</span>
                  <span className="font-semibold text-[#1C6445]">
                    {Math.min(data.sessionsSummary.completed, data.sessionsSummary.granted)}/
                    {data.sessionsSummary.granted} sessões (
                    {Math.min(
                      100,
                      Math.round((data.sessionsSummary.completed / data.sessionsSummary.granted) * 100),
                    )}
                    %)
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-[#EFEAE4]">
                  <div
                    className="h-full rounded-full bg-[#1C6445] transition-all"
                    style={{
                      width: `${Math.min(100, Math.round((data.sessionsSummary.completed / data.sessionsSummary.granted) * 100))}%`,
                    }}
                  />
                </div>
              </div>
            )}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-[#433946]">
                <span>Meta para Certificado de Conclusão</span>
                <span className="font-semibold text-[#3E0049]">
                  {data.sessionsSummary.certificateEligible
                    ? 'Concluído!'
                    : `${Math.min(data.sessionsSummary.completed, data.sessionsSummary.certificateRequired)}/${data.sessionsSummary.certificateRequired} sessões`}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-[#EFEAE4]">
                <div
                  className="h-full rounded-full bg-[#3E0049] transition-all"
                  style={{
                    width: `${Math.min(100, Math.round((data.sessionsSummary.completed / data.sessionsSummary.certificateRequired) * 100))}%`,
                  }}
                />
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* Continue studying */}
      {data?.continueLesson && (
        <Card className="bg-white">
          <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <Badge tone="plum">Continuar estudando</Badge>
              <h2 className="mt-2.5 text-base font-semibold leading-snug text-[#1F1722]">
                {data.continueLesson.lessonTitle}
              </h2>
              <p className="mt-1 text-[13px] leading-relaxed text-[#433946]">
                {data.continueLesson.moduleTitle}
              </p>
            </div>
            <Link
              to={`/app/conteudos/aula/${data.continueLesson.lessonId}`}
              className="shrink-0"
            >
              <Button size="sm" fullWidth variant="primary" aria-label="Retomar aula">
                <Play className="h-4 w-4" />
                Continuar
              </Button>
            </Link>
          </div>
        </Card>
      )}

      {/* Next Mentorship */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
            Próxima Mentoria
          </h2>
          <Link to="/app/mentorias" className="text-xs font-semibold text-[#3E0049] hover:underline">
            Ver agenda →
          </Link>
        </div>

        {data?.nextMentorship ? (
          <Card className="border-[#F0DCAD] bg-[#FFFDF8]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge tone="gold">Individual 1:1</Badge>
                <Badge tone={data.nextMentorship.meetingChannel === 'whatsapp' ? 'success' : 'plum'}>
                  <ChannelBrandIcon
                    channel={data.nextMentorship.meetingChannel === 'whatsapp' ? 'whatsapp' : 'meet'}
                    size={13}
                  />
                  {data.nextMentorship.meetingChannel === 'whatsapp'
                    ? 'Pelo WhatsApp'
                    : 'Pelo Google Meet'}
                </Badge>
              </div>
              <span className="text-xs font-semibold text-[#A86F05]">
                {formatCountdown(data.nextMentorship.startsAt, nowMs)}
              </span>
            </div>
            <h3 className="mt-2.5 text-base font-semibold text-[#1F1722]">
              {data.nextMentorship.title}
            </h3>
            <p className="mt-1 flex items-center gap-1.5 text-sm text-[#564D58]">
              <Calendar className="h-4 w-4 text-[#C98C0E]" />
              {data.nextMentorship.dateBr} às {data.nextMentorship.timeBr} (
              {data.nextMentorship.durationMinutes} min)
            </p>
            <p className="mt-1 text-xs font-medium text-[#594E5C]">
              {data.nextMentorship.meetingChannel === 'whatsapp'
                ? 'Esta sessão será realizada pelo WhatsApp com a Camila.'
                : 'Esta sessão será realizada por vídeo no Google Meet.'}
            </p>
            <div className="mt-4">
              {data.nextMentorship.canJoinNow && data.nextMentorship.meetUrl ? (
                <a href={data.nextMentorship.meetUrl} target="_blank" rel="noreferrer">
                  <Button fullWidth variant="primary">
                    {data.nextMentorship.meetingChannel === 'whatsapp'
                      ? 'Abrir WhatsApp da sessão'
                      : 'Participar da mentoria'}
                  </Button>
                </a>
              ) : (
                <Link to="/app/mentorias">
                  <Button fullWidth variant="outline">
                    Ver detalhes da sessão
                  </Button>
                </Link>
              )}
            </div>
          </Card>
        ) : (
          <Card className="bg-white">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F4ECF6] text-[#3E0049]">
                <Sparkles className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-[15px] font-semibold text-[#1F1722]">Aguardando agendamento</h3>
                <p className="mt-1 text-[13px] leading-relaxed text-[#433946]">
                  Sua mentoria individual será agendada pela Camila. Assim que estiver disponível,
                  você receberá uma notificação.
                </p>
              </div>
            </div>
          </Card>
        )}
      </section>

      {/* Available Modules */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
            Conteúdos Disponíveis
          </h2>
          <Link to="/app/conteudos" className="text-xs font-semibold text-[#3E0049] hover:underline">
            Ver todos →
          </Link>
        </div>

        {data?.modules && data.modules.length > 0 ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {data.modules.map((mod) => (
              <Link key={mod.id} to={`/app/conteudos?modulo=${mod.id}`} className="block">
                <Card padding="none" className="overflow-hidden transition hover:border-[#C7B7CA]">
                  {mod.coverImageUrl && (
                    <img
                      src={mod.coverImageUrl}
                      alt={mod.title}
                      className="h-32 w-full object-cover"
                    />
                  )}
                  <div className="p-4">
                    <h3 className="line-clamp-2 text-[15px] font-semibold leading-snug text-[#1F1722]">
                      {mod.title}
                    </h3>
                    <div className="mt-3 flex items-center justify-between text-[13px] text-[#433946]">
                      <span>
                        {mod.completedLessons}/{mod.totalLessons} aulas
                      </span>
                      <span className="font-semibold text-[#3E0049]">{mod.progressPercent}%</span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#EFEAE4]">
                      <div
                        className="h-full rounded-full bg-[#3E0049] transition-all"
                        style={{ width: `${mod.progressPercent}%` }}
                      />
                    </div>
                  </div>
                </Card>
              </Link>
            ))}
          </div>
        ) : (
          <Card>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <BookOpen className="h-5 w-5 text-[#3E0049]" />
                <p className="text-sm text-[#665B69]">
                  Nenhum módulo liberado no momento.
                </p>
              </div>
              <Link to="/checkout">
                <Button size="sm" variant="secondary">
                  Ver programas
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
            </div>
          </Card>
        )}
      </section>

      {/* Announcements */}
      {data?.announcements && data.announcements.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
            Novidades e Avisos
          </h2>
          <div className="space-y-2.5">
            {data.announcements.map((ann) => (
              <Card key={ann.id} padding="sm" className="bg-white">
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FBF4E3] text-[#A86F05]">
                    <Megaphone className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-[#1F1722]">{ann.title}</h3>
                    <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-[#564D58]">
                      {ann.body}
                    </p>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
