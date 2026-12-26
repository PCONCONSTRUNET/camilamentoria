import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  Award,
  BookOpen,
  Calendar,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Gift,
  Megaphone,
  Play,
  Sparkles,
  Star,
  Lock,
} from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { ChannelBrandIcon } from '../../components/ui/BrandChannelIcon';
import { PageSkeleton } from '../../components/ui/PageSkeleton';
import {
  SessionsSummaryCard,
  type SessionsSummaryData,
} from '../../components/member/SessionsSummaryCard';
import {
  TestimonialPromptModal,
  type MemberTestimonialPrompt,
} from '../../components/member/TestimonialPromptModal';
import {
  MemberDiagnosticModal,
  type MemberDiagnosticData,
} from '../../components/member/MemberDiagnosticModal';
import { PwaInstallBanner } from '../../components/brand/PwaInstallBanner';
import { useConfig } from '../../context/ConfigContext';
import { apiFetch, formatCountdown, formatDateTimeSp } from '../../lib/api';
import { usePageLoading, usePageState } from '../../lib/pageCache';

interface HomeData {
  firstName: string;
  continueLesson: {
    lessonId: string;
    lessonTitle: string;
    moduleId: string;
    moduleTitle: string;
    contentType: string;
    lastPositionSeconds: number;
    isGift?: boolean;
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
    comingSoon?: boolean;
    isGift?: boolean;
    giftLessonsCount?: number;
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
  sessionsSummary?: SessionsSummaryData;
  testimonialPrompt?: MemberTestimonialPrompt;
}

export function MemberHomePage() {
  const { config } = useConfig();
  const [searchParams, setSearchParams] = useSearchParams();
  const [data, setData] = usePageState<HomeData | null>('member/home', 'data', null);
  const [loading, setLoading] = usePageLoading('member/home');
  const [nowMs, setNowMs] = useState(Date.now());
  const [evalModalOpen, setEvalModalOpen] = useState(false);
  const [diagnostic, setDiagnostic] = usePageState<MemberDiagnosticData | null>('member/home', 'diagnostic', null);
  const [diagnosticLoaded, setDiagnosticLoaded] = usePageState('member/home', 'diagnosticLoaded', false);
  const [diagnosticOpen, setDiagnosticOpen] = useState(false);
  const [openActionItemsCount, setOpenActionItemsCount] = usePageState('member/home', 'openActionItemsCount', 0);

  const cleanWhatsApp = (config?.contact.whatsappNumber ?? '').replace(/\D/g, '');
  const scheduleWaHref = cleanWhatsApp
    ? `https://wa.me/${cleanWhatsApp}?text=${encodeURIComponent(
        `Olá Camila! Acabei de acessar a área de membros (${data?.firstName ?? ''}) e gostaria de combinar o horário da minha primeira mentoria.`,
      )}`
    : '';

  async function loadHome() {
    const [res, diagRes, planRes] = await Promise.all([
      apiFetch<HomeData>('/api/member/home'),
      apiFetch<{ diagnostic: MemberDiagnosticData | null }>('/api/member/diagnostic').catch(() => ({
        diagnostic: null,
      })),
      apiFetch<{ items: Array<{ status: string }> }>('/api/member/action-plan').catch(() => ({
        items: [],
      })),
    ]);
    setData(res);
    setDiagnostic(diagRes.diagnostic);
    setDiagnosticLoaded(true);
    setOpenActionItemsCount(planRes.items.filter((i) => i.status !== 'completed').length);
  }

  useEffect(() => {
    void loadHome().finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!data?.testimonialPrompt?.eligible || data.testimonialPrompt.submitted) return;
    if (searchParams.get('avaliar') === '1') {
      setEvalModalOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('avaliar');
      setSearchParams(next, { replace: true });
    }
  }, [data?.testimonialPrompt, searchParams]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  if (loading) {
    return <PageSkeleton variant="detail" />;
  }

  const sessions = data?.sessionsSummary;
  const hasMentorshipEntitlement = Boolean(
    data?.nextMentorship ||
      (sessions &&
        (sessions.granted > 0 || sessions.scheduled > 0 || sessions.completed > 0)),
  );
  const showOnboardingCard = Boolean(
    sessions &&
      sessions.granted > 0 &&
      sessions.completed === 0 &&
      sessions.scheduled === 0 &&
      !data?.nextMentorship,
  );

  return (
    <div className="space-y-6 animate-fade-slide">
      {/* Luxury Plum Velvet Hero Greeting */}
      <section className="relative overflow-hidden rounded-3xl border border-[#5D136B]/30 bg-gradient-to-br from-[#3E0049] via-[#4C0659] to-[#2B0033] p-5 text-white shadow-[0_16px_40px_rgba(41,0,49,0.18)] sm:p-7">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-[#C98C0E]/20 blur-2xl"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-16 left-8 h-36 w-48 rounded-full bg-[#A855F7]/20 blur-2xl"
        />
        <div className="relative z-10 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#F0DCAD]/30 bg-white/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-[#F6D37E] backdrop-blur-xs">
              <Sparkles className="h-3 w-3" />
              Sua Jornada Integrativa
            </span>
            <h1 className="mt-2.5 font-display text-3xl font-semibold tracking-tight text-white md:text-4xl">
              Olá, {data?.firstName ?? 'bem-vinda'}
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-white/75 sm:text-sm">
              {hasMentorshipEntitlement
                ? 'Acompanhe suas sessões 1:1, retome seus módulos e prepare sua evolução.'
                : 'Explore seus módulos gravados, materiais de apoio e acompanhe sua evolução.'}
            </p>
          </div>
          {sessions?.planName && (
            <div className="inline-flex shrink-0 items-center gap-2 self-start rounded-2xl border border-white/15 bg-white/10 px-3.5 py-2 text-xs backdrop-blur-md sm:self-auto">
              <span className="h-2 w-2 rounded-full bg-[#4ADE80] shadow-[0_0_8px_#4ADE80]" />
              <span className="font-medium text-white/90">{sessions.planName}</span>
            </div>
          )}
        </div>
      </section>

      <PwaInstallBanner />

      {/* First-step Onboarding Card for newly enrolled members */}
      {showOnboardingCard && sessions && (
        <Card className="relative overflow-hidden border-[#E5C57B] bg-gradient-to-br from-[#FFFDF7] via-[#FCF7EA] to-[#F9F0D8] p-4 shadow-[0_8px_24px_rgba(168,111,5,0.08)] sm:p-5">
          <div className="space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Badge tone="gold">Primeiro Passo</Badge>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/80 px-2.5 py-1 text-[11px] font-semibold text-[#9A6306] ring-1 ring-[#E8D49E]">
                <Calendar className="h-3 w-3" />
                {sessions.granted} sessão(ões) disponível(is)
              </span>
            </div>
            <div>
              <h2 className="font-display text-xl font-semibold leading-snug text-[#3E0049] sm:text-2xl">
                Sua inscrição está ativa! Vamos combinar sua 1ª sessão?
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-[#433946] sm:text-sm">
                Enquanto explora os áudios e aulas gravadas abaixo, você já pode falar direto com a
                Camila no WhatsApp para definir o melhor dia e horário da sua primeira mentoria 1:1.
              </p>
            </div>
            <div className="flex flex-col gap-2 pt-0.5 sm:flex-row sm:flex-wrap">
              {scheduleWaHref && (
                <a href={scheduleWaHref} target="_blank" rel="noreferrer" className="w-full sm:w-auto">
                  <Button size="sm" fullWidth variant="primary">
                    <ChannelBrandIcon channel="whatsapp" size={16} />
                    Combinar horário no WhatsApp
                  </Button>
                </a>
              )}
              <Link to="/app/conteudos" className="w-full sm:w-auto">
                <Button size="sm" fullWidth variant="outline" className="bg-white/80">
                  <BookOpen className="h-4 w-4" />
                  Começar pelas aulas
                </Button>
              </Link>
            </div>
          </div>
        </Card>
      )}

      {/* Sessions Summary */}
      {sessions && <SessionsSummaryCard summary={sessions} eyebrow="Controle das suas Sessões" />}

      {/* Positioning Diagnostic & Action Plan 50/50 Cards */}
      <div className="grid gap-3 sm:grid-cols-2">
        {diagnosticLoaded && (
          <Card
            padding="sm"
            className={`flex flex-col justify-between gap-3 p-4 ${
              !diagnostic
                ? 'border-[#C98C0E] bg-gradient-to-br from-[#FFFDF7] to-[#FBF4E3]'
                : 'border-[#E5DCE7] bg-white'
            }`}
          >
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <Badge tone={diagnostic ? 'success' : 'gold'}>
                  {diagnostic
                    ? 'Diagnóstico Enviado'
                    : hasMentorshipEntitlement
                      ? 'Antes da 1ª Sessão'
                      : 'Seu Perfil'}
                </Badge>
                <ClipboardCheck className="h-4 w-4 text-[#A86F05]" />
              </div>
              <h2 className="text-sm font-bold text-[#3E0049]">
                {diagnostic
                  ? 'Seu Diagnóstico de Posicionamento'
                  : 'Preencha seu Diagnóstico Inicial'}
              </h2>
              <p className="text-xs leading-relaxed text-[#594E5C]">
                {diagnostic
                  ? 'Camila já recebeu seu perfil e metas. Você pode atualizar quando quiser.'
                  : hasMentorshipEntitlement
                    ? 'Conte sua área, desafio atual e metas para a Camila personalizar sua 1ª sessão 1:1.'
                    : 'Conte sua área, desafio atual e metas para personalizar sua jornada.'}
              </p>
            </div>
            <div>
              <Button
                size="sm"
                variant={diagnostic ? 'outline' : 'primary'}
                onClick={() => setDiagnosticOpen(true)}
              >
                {diagnostic ? 'Revisar / Atualizar' : 'Preencher Diagnóstico'}
              </Button>
            </div>
          </Card>
        )}

        <Link to="/app/plano-de-acao" className="block">
          <Card
            padding="sm"
            className="flex h-full flex-col justify-between gap-3 border-[#E5DCE7] bg-white p-4 transition hover:border-[#3E0049]"
          >
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <Badge tone="plum">50% meu • 50% seu</Badge>
                {openActionItemsCount > 0 && (
                  <Badge tone="warning">{openActionItemsCount} pendente(s)</Badge>
                )}
              </div>
              <h2 className="text-sm font-bold text-[#3E0049]">
                Plano de Ação &amp; Estudos de Caso
              </h2>
              <p className="text-xs leading-relaxed text-[#594E5C]">
                Acompanhe compromissos entre sessões, marque concluídos e envie estudos de caso.
              </p>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#3E0049]">
              Abrir Plano 50/50
              <ChevronRight className="h-3.5 w-3.5" />
            </span>
          </Card>
        </Link>
      </div>

      {/* Automatic Post-Certificate Satisfaction Survey & Testimonial Prompt */}
      {data?.testimonialPrompt?.eligible && !data.testimonialPrompt.submitted && (
        <Card className="border-[#E5C57B] bg-gradient-to-br from-[#FFFDF7] via-[#FCF6E8] to-[#F9EED4] p-4 shadow-[0_8px_24px_rgba(168,111,5,0.08)] sm:p-5">
          <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Badge tone="gold">
                  <Award className="mr-1 inline h-3 w-3" />
                  Ciclo Concluído
                </Badge>
              </div>
              <h2 className="font-display text-xl font-semibold text-[#3E0049]">
                Parabéns! Como foi sua experiência na Mentoria ELO?
              </h2>
              <p className="text-xs leading-relaxed text-[#433946] sm:text-sm">
                Deixe sua avaliação e um breve depoimento para a Camila — após aprovado, ele pode
                inspirar outras alunas na página oficial.
              </p>
            </div>
            <Button
              size="sm"
              variant="primary"
              className="shrink-0"
              onClick={() => setEvalModalOpen(true)}
            >
              <Star className="h-4 w-4 fill-[#F6D37E] text-[#F6D37E]" />
              Avaliar Mentoria
            </Button>
          </div>
        </Card>
      )}

      {/* Continue studying */}
      {data?.continueLesson && (
        <Card className="border-[#DFD2E3] bg-gradient-to-br from-white via-white to-[#FAF5FC] p-4 shadow-[0_8px_24px_rgba(41,0,49,0.05)] sm:p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-3.5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#3E0049] text-[#F6D37E] shadow-[0_8px_20px_rgba(62,0,73,0.22)]">
                <Play className="ml-0.5 h-5 w-5 fill-current" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone="plum">Continuar estudando</Badge>
                  {data.continueLesson.isGift && (
                    <Badge tone="gold">
                      <Gift className="h-3 w-3" />
                      Brinde
                    </Badge>
                  )}
                </div>
                <h2 className="mt-2 text-base font-semibold leading-snug text-[#1F1722]">
                  {data.continueLesson.lessonTitle}
                </h2>
                <p className="mt-0.5 truncate text-xs text-[#594E5C] sm:text-[13px]">
                  {data.continueLesson.moduleTitle}
                </p>
              </div>
            </div>
            <Link
              to={`/app/conteudos/aula/${data.continueLesson.lessonId}`}
              className="shrink-0 sm:w-auto"
            >
              <Button size="sm" fullWidth variant="primary" aria-label="Retomar aula">
                <Play className="h-4 w-4" />
                Continuar
              </Button>
            </Link>
          </div>
        </Card>
      )}

      {/* Next Mentorship (hidden for content-only plans without scheduled/completed/granted sessions) */}
      {hasMentorshipEntitlement && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
              Próxima Mentoria
            </h2>
            <Link
              to="/app/mentorias"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#3E0049] hover:underline"
            >
              Ver agenda →
            </Link>
          </div>

          {data?.nextMentorship ? (
            <Card className="border-[#E8CE8E] bg-gradient-to-br from-[#FFFDF8] to-[#FCF6E8] p-4 shadow-[0_8px_24px_rgba(168,111,5,0.07)] sm:p-5">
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
                <span className="rounded-full border border-[#F0DCAD] bg-white px-2.5 py-0.5 text-xs font-semibold text-[#A86F05]">
                  {formatCountdown(data.nextMentorship.startsAt, nowMs)}
                </span>
              </div>
              <h3 className="mt-3 text-base font-semibold text-[#1F1722]">
                {data.nextMentorship.title}
              </h3>
              <p className="mt-1 flex items-center gap-1.5 text-sm font-medium text-[#3E0049]">
                <Calendar className="h-4 w-4 text-[#C98C0E]" />
                {data.nextMentorship.dateBr} às {data.nextMentorship.timeBr} (
                {data.nextMentorship.durationMinutes} min)
              </p>
              <p className="mt-1 text-xs text-[#594E5C]">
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
                    <Button fullWidth variant="outline" className="bg-white/80">
                      Ver detalhes da sessão
                    </Button>
                  </Link>
                )}
              </div>
            </Card>
          ) : (
            <Card className="border-[#E7DCEB] bg-white p-4 sm:p-5">
              <div className="flex items-start gap-3.5">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#E5D7EA] bg-gradient-to-br from-[#F4ECF6] to-[#FBF4E3] text-[#3E0049]">
                  <Sparkles className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-[15px] font-semibold text-[#1F1722]">
                      Aguardando agendamento
                    </h3>
                    <Badge tone="neutral">Em breve</Badge>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-[#564D58] sm:text-[13px]">
                    Sua mentoria individual será agendada pela Camila. Assim que estiver disponível,
                    você receberá uma notificação.
                  </p>
                </div>
              </div>
            </Card>
          )}
        </section>
      )}

      {/* Available Modules (hidden when live-sessions-only member has 0 modules) */}
      {(!hasMentorshipEntitlement || (data?.modules && data.modules.length > 0)) && (
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
            Conteúdos Disponíveis
          </h2>
          <Link to="/app/conteudos" className="text-xs font-semibold text-[#3E0049] hover:underline">
            Ver todos →
          </Link>
        </div>

        {data?.modules && data.modules.length > 0 ? (
          <div className="grid gap-3.5 sm:grid-cols-2">
            {data.modules.map((mod, idx) => (
              <Link key={mod.id} to={`/app/conteudos?modulo=${mod.id}`} className="group block">
                <Card
                  padding="none"
                  className="flex h-full flex-col justify-between overflow-hidden border-[#E5DCE7] bg-white transition duration-200 hover:-translate-y-0.5 hover:border-[#B69BC0] hover:shadow-[0_12px_26px_rgba(41,0,49,0.08)]"
                >
                  {mod.coverImageUrl && (
                    <img
                      src={mod.coverImageUrl}
                      alt={mod.title}
                      className="h-32 w-full object-cover"
                    />
                  )}
                  <div className="flex flex-1 flex-col justify-between p-4">
                    <div>
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F4ECF6] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.12em] text-[#3E0049]">
                            <BookOpen className="h-3 w-3" />
                            Módulo {String(idx + 1).padStart(2, '0')}
                          </span>
                          {mod.comingSoon && (
                            <Badge tone="gold" className="text-[10px] px-2 py-0">
                              <Lock className="h-3 w-3" />
                              Em breve
                            </Badge>
                          )}
                          {mod.isGift ? (
                            <Badge tone="gold" className="text-[10px] px-2 py-0">
                              <Gift className="h-3 w-3" />
                              Brinde
                            </Badge>
                          ) : (mod.giftLessonsCount ?? 0) > 0 ? (
                            <Badge tone="gold" className="text-[10px] px-2 py-0">
                              <Gift className="h-3 w-3" />
                              {mod.giftLessonsCount} brinde
                            </Badge>
                          ) : null}
                        </div>
                        <ChevronRight className="h-4 w-4 text-[#8C7F91] transition group-hover:translate-x-0.5 group-hover:text-[#3E0049]" />
                      </div>
                      <h3 className="line-clamp-2 text-[15px] font-semibold leading-snug text-[#1F1722] group-hover:text-[#3E0049]">
                        {mod.title}
                      </h3>
                      {mod.description && (
                        <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[#594E5C]">
                          {mod.description}
                        </p>
                      )}
                    </div>
                    {mod.comingSoon ? (
                      <p className="mt-3.5 border-t border-[#F2ECE5] pt-2.5 text-xs font-semibold text-[#945D06]">
                        Liberação em breve
                      </p>
                    ) : (
                    <div className="mt-3.5 pt-2.5 border-t border-[#F2ECE5]">
                      <div className="flex items-center justify-between text-xs text-[#433946]">
                        <span>
                          {mod.completedLessons}/{mod.totalLessons} aulas
                        </span>
                        <span className="font-bold tabular-nums text-[#3E0049]">
                          {mod.progressPercent}%
                        </span>
                      </div>
                      <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#EFEAE4]">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#3E0049] to-[#7E22CE] transition-all"
                          style={{ width: `${mod.progressPercent}%` }}
                        />
                      </div>
                    </div>
                    )}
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
      )}

      {/* Announcements */}
      {data?.announcements && data.announcements.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
            Novidades e Avisos
          </h2>
          <div className="space-y-2.5">
            {data.announcements.map((ann) => (
              <Card
                key={ann.id}
                padding="sm"
                className="border-[#E5DCE7] border-l-[3px] border-l-[#C98C0E] bg-white p-4"
              >
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FBF4E3] text-[#A86F05]">
                    <Megaphone className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-[#1F1722]">{ann.title}</h3>
                      {ann.published_at && (
                        <span className="text-[11px] font-medium text-[#746978]">
                          {formatDateTimeSp(ann.published_at).date}
                        </span>
                      )}
                    </div>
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

      <TestimonialPromptModal
        open={evalModalOpen}
        onClose={() => setEvalModalOpen(false)}
        onSubmitted={loadHome}
      />

      <MemberDiagnosticModal
        open={diagnosticOpen}
        onClose={() => setDiagnosticOpen(false)}
        initialDiagnostic={diagnostic}
        onSaved={(saved) => setDiagnostic(saved)}
      />
    </div>
  );
}
