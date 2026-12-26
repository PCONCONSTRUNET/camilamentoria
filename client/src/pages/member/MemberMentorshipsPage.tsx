import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Calendar, Clock, Sparkles } from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { PageSkeleton } from '../../components/ui/PageSkeleton';
import { ChannelBrandIcon, GoogleMeetIcon, WhatsAppIcon } from '../../components/ui/BrandChannelIcon';
import {
  SessionsSummaryCard,
  type SessionsSummaryData,
} from '../../components/member/SessionsSummaryCard';
import { useConfig } from '../../context/ConfigContext';
import { apiFetch, formatCountdown } from '../../lib/api';
import { usePageLoading, usePageState } from '../../lib/pageCache';

interface IndividualMentorship {
  id: string;
  title: string;
  notes: string;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  dateBr: string;
  timeBr: string;
  status: 'scheduled' | 'completed' | 'canceled';
  meetingChannel?: 'meet' | 'whatsapp';
  conferenceStatus: string;
  hasLink: boolean;
  canJoinNow: boolean;
  meetUrl: string | null;
}

export function MemberMentorshipsPage() {
  const { config } = useConfig();
  const [individual, setIndividual] = usePageState<IndividualMentorship[]>('member/mentorships', 'individual', []);
  const [sessionsSummary, setSessionsSummary] = usePageState<SessionsSummaryData | null>('member/mentorships', 'sessionsSummary', null);
  const [leadMinutes, setLeadMinutes] = usePageState('member/mentorships', 'leadMinutes', 15);
  const [loading, setLoading] = usePageLoading('member/mentorships');
  const [nowMs, setNowMs] = useState(Date.now());

  const cleanWhatsApp = (config?.contact.whatsappNumber ?? '').replace(/\D/g, '');
  const scheduleWaHref = cleanWhatsApp
    ? `https://wa.me/${cleanWhatsApp}?text=${encodeURIComponent(
        'Olá Camila! Gostaria de combinar o horário da minha mentoria individual 1:1.',
      )}`
    : '';

  useEffect(() => {
    apiFetch<{
      individual: IndividualMentorship[];
      joinLeadMinutes: number;
      sessionsSummary?: SessionsSummaryData;
    }>('/api/member/mentorships')
      .then((res) => {
        setIndividual(res.individual);
        setLeadMinutes(res.joinLeadMinutes);
        setSessionsSummary(res.sessionsSummary ?? null);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const upcomingIndividual = individual.filter((m) => m.status === 'scheduled');
  const pastIndividual = individual.filter((m) => m.status !== 'scheduled');
  const isContentOnlyPlan = Boolean(
    sessionsSummary &&
      sessionsSummary.granted <= 0 &&
      sessionsSummary.scheduled <= 0 &&
      sessionsSummary.completed <= 0 &&
      upcomingIndividual.length === 0 &&
      pastIndividual.length === 0,
  );

  if (loading) {
    return <PageSkeleton variant="detail" />;
  }

  return (
    <div className="space-y-6 animate-fade-slide">
      {/* Editorial Plum Header Banner */}
      <section className="relative overflow-hidden rounded-3xl border border-[#5D136B]/25 bg-gradient-to-br from-[#3E0049] via-[#4C0659] to-[#2B0033] p-5 text-white shadow-[0_14px_34px_rgba(41,0,49,0.16)] sm:p-6">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-[#C98C0E]/20 blur-2xl"
        />
        <div className="relative z-10 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#F0DCAD]/30 bg-white/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-[#F6D37E]">
              <Calendar className="h-3 w-3" />
              Agenda Individual 1:1
            </span>
            <span className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white/85">
              Libera {leadMinutes} min antes
            </span>
          </div>
          <h1 className="font-display text-3xl font-semibold text-white">Mentorias ao Vivo</h1>
          <p className="text-xs leading-relaxed text-white/75 sm:text-sm">
            Horários no fuso de Brasília (America/Sao_Paulo). O botão de entrada libera {leadMinutes}{' '}
            minutos antes do início.
          </p>
        </div>
      </section>

      {sessionsSummary && (
        <SessionsSummaryCard summary={sessionsSummary} eyebrow="Seu Acompanhamento" />
      )}

      <Link to="/app/plano-de-acao" className="block">
        <Card
          padding="sm"
          className="flex items-center justify-between gap-3 border-[#E5DCE7] bg-gradient-to-r from-white to-[#FAF6FB] p-4 transition hover:border-[#3E0049]"
        >
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#A86F05]">
              Metodologia 50% meu • 50% seu
            </p>
            <p className="text-sm font-bold text-[#3E0049]">
              Plano de Ação &amp; Estudos de Caso entre sessões
            </p>
          </div>
          <Button size="sm" variant="secondary" className="shrink-0">
            Abrir Plano 50/50
          </Button>
        </Card>
      </Link>

      <div className="space-y-4">
        {upcomingIndividual.length === 0 ? (
          <Card padding="lg" className="border-[#E7DCEB] bg-gradient-to-b from-white to-[#FAF6FC]/50 p-5 sm:p-6">
            <div className="flex flex-col items-center py-2 text-center">
              <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl border border-[#E5D7EA] bg-gradient-to-br from-[#F4ECF6] to-[#FBF4E3] text-[#3E0049] shadow-xs">
                <Sparkles className="h-6 w-6" />
              </div>
              {isContentOnlyPlan ? (
                <>
                  <Badge tone="plum" className="mb-2">Acesso a Conteúdos</Badge>
                  <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
                    Sem sessões individuais incluídas
                  </h2>
                  <p className="mt-2 max-w-sm text-sm leading-relaxed text-[#433946]">
                    Seu pacote atual é focado em cursos e conteúdos gravados. Caso contrate sessões
                    ao vivo ou a Camila agende um encontro para você, os detalhes aparecerão aqui.
                  </p>
                  <Link to="/app/conteudos" className="mt-4 w-full sm:w-auto">
                    <Button size="sm" fullWidth variant="primary">
                      Ir para meus conteúdos
                    </Button>
                  </Link>
                </>
              ) : (
                <>
                  <Badge tone="neutral" className="mb-2">Em breve</Badge>
                  <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
                    Aguardando agendamento
                  </h2>
                  <p className="mt-2 max-w-sm text-sm leading-relaxed text-[#433946]">
                    Sua mentoria individual será agendada pela Camila. Assim que estiver disponível,
                    você receberá uma notificação.
                  </p>
                  {scheduleWaHref && (
                    <a href={scheduleWaHref} target="_blank" rel="noreferrer" className="mt-4 w-full sm:w-auto">
                      <Button size="sm" fullWidth variant="primary">
                        <WhatsAppIcon size={16} />
                        Combinar horário no WhatsApp
                      </Button>
                    </a>
                  )}
                </>
              )}
            </div>
          </Card>
        ) : (
          upcomingIndividual.map((m) => (
            <Card
              key={m.id}
              className="space-y-3.5 border-[#E8CE8E] bg-gradient-to-br from-[#FFFDF8] to-[#FCF6E8] p-4 shadow-[0_10px_26px_rgba(168,111,5,0.08)] sm:p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone="gold">Individual 1:1</Badge>
                  <Badge tone={m.meetingChannel === 'whatsapp' ? 'success' : 'plum'}>
                    <ChannelBrandIcon
                      channel={m.meetingChannel === 'whatsapp' ? 'whatsapp' : 'meet'}
                      size={13}
                    />
                    {m.meetingChannel === 'whatsapp' ? 'Pelo WhatsApp' : 'Pelo Google Meet'}
                  </Badge>
                </div>
                <span className="rounded-full border border-[#F0DCAD] bg-white px-2.5 py-0.5 text-xs font-semibold text-[#A86F05]">
                  {formatCountdown(m.startsAt, nowMs)}
                </span>
              </div>
              <h2 className="font-display text-2xl font-semibold text-[#3E0049]">{m.title}</h2>
              <div className="flex flex-wrap gap-4 text-sm font-medium text-[#3E0049]">
                <span className="flex items-center gap-1.5">
                  <Calendar className="h-4 w-4 text-[#C98C0E]" />
                  {m.dateBr} às {m.timeBr}
                </span>
                <span className="flex items-center gap-1.5">
                  <Clock className="h-4 w-4 text-[#C98C0E]" />
                  {m.durationMinutes} min
                </span>
              </div>
              <p className="rounded-2xl border border-[#EFEAE4] bg-white/90 px-3.5 py-2.5 text-xs font-medium text-[#433946]">
                {m.meetingChannel === 'whatsapp'
                  ? 'Canal confirmado: esta sessão será realizada pelo WhatsApp com a Camila.'
                  : 'Canal confirmado: esta sessão será realizada por vídeo no Google Meet.'}
              </p>
              {m.notes && <p className="text-xs leading-relaxed text-[#433946]">{m.notes}</p>}

              <div className="pt-1">
                {m.canJoinNow && m.meetUrl ? (
                  <a href={m.meetUrl} target="_blank" rel="noreferrer">
                    <Button fullWidth size="lg" variant="primary">
                      {m.meetingChannel === 'whatsapp' ? (
                        <>
                          <WhatsAppIcon size={17} />
                          Abrir WhatsApp da sessão
                        </>
                      ) : (
                        <>
                          <GoogleMeetIcon size={17} />
                          Participar da mentoria
                        </>
                      )}
                    </Button>
                  </a>
                ) : (
                  <Button fullWidth size="lg" variant="outline" disabled className="bg-white/70">
                    {m.meetingChannel === 'whatsapp' ? (
                      <>
                        <WhatsAppIcon size={17} />
                        Sessão via WhatsApp
                      </>
                    ) : (
                      <>
                        <GoogleMeetIcon size={17} />
                        Participar da mentoria
                      </>
                    )}
                  </Button>
                )}
                {!m.hasLink && (
                  <p className="mt-2 text-center text-xs text-[#594E5C]">
                    {m.meetingChannel === 'whatsapp'
                      ? 'Camila entrará em contato pelo WhatsApp no horário marcado.'
                      : 'O link de acesso será disponibilizado em breve.'}
                  </p>
                )}
              </div>
            </Card>
          ))
        )}

        {pastIndividual.length > 0 && (
          <div className="space-y-2.5 pt-2">
            <h3 className="text-xs font-bold uppercase tracking-[0.14em] text-[#594E5C]">
              Histórico de mentorias
            </h3>
            {pastIndividual.map((m) => (
              <Card
                key={m.id}
                padding="sm"
                className="flex items-center justify-between gap-3 border-[#E5DCE7] bg-white px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[#1F1722]">{m.title}</p>
                  <p className="text-xs text-[#594E5C]">
                    {m.dateBr} às {m.timeBr}
                  </p>
                </div>
                <Badge tone={m.status === 'completed' ? 'success' : 'danger'}>
                  {m.status === 'completed' ? 'Realizada' : 'Cancelada'}
                </Badge>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
