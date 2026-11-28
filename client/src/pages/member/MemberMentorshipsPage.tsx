import React, { useEffect, useState } from 'react';
import { Award, Calendar, Clock, MessageCircle, Sparkles, Video } from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { ChannelBrandIcon, GoogleMeetIcon, WhatsAppIcon } from '../../components/ui/BrandChannelIcon';
import { apiFetch, formatCountdown } from '../../lib/api';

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

interface SessionsSummary {
  planName: string | null;
  billingCycle: string | null;
  expiresAt: string | null;
  granted: number;
  completed: number;
  scheduled: number;
  remaining: number;
  certificateRequired: number;
  certificateEligible: boolean;
}

export function MemberMentorshipsPage() {
  const [individual, setIndividual] = useState<IndividualMentorship[]>([]);
  const [sessionsSummary, setSessionsSummary] = useState<SessionsSummary | null>(null);
  const [leadMinutes, setLeadMinutes] = useState(15);
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState(Date.now());

  useEffect(() => {
    apiFetch<{
      individual: IndividualMentorship[];
      joinLeadMinutes: number;
      sessionsSummary?: SessionsSummary;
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

  if (loading) {
    return <div className="h-44 animate-pulse rounded-2xl bg-white border border-[#E8E1D9]" />;
  }

  return (
    <div className="space-y-5 animate-fade-slide">
      <div>
        <h1 className="font-display text-3xl font-semibold text-[#3E0049]">Mentorias ao Vivo</h1>
        <p className="mt-1 text-sm text-[#433946]">
          Horários no fuso de Brasília (America/Sao_Paulo). O botão de entrada libera {leadMinutes}{' '}
          minutos antes do início.
        </p>
      </div>

      {sessionsSummary && (sessionsSummary.granted > 0 || sessionsSummary.completed > 0 || sessionsSummary.scheduled > 0) && (
        <Card className="border-[#E8DFC8] bg-[#FFFDF8] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#A86F05]">
                Seu Acompanhamento
              </p>
              <h2 className="font-display text-xl font-semibold text-[#3E0049]">
                {sessionsSummary.planName ?? 'Mentoria ELO'}
              </h2>
            </div>
            <Badge tone={sessionsSummary.certificateEligible ? 'success' : 'gold'}>
              <Award className="mr-1 inline h-3 w-3" />
              Certificado: {Math.min(sessionsSummary.completed, sessionsSummary.certificateRequired)}/{sessionsSummary.certificateRequired}
            </Badge>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl border border-[#EFEAE4] bg-white p-2.5 text-center">
              <p className="text-[11px] font-medium text-[#594E5C]">Realizadas</p>
              <p className="mt-0.5 text-lg font-bold text-[#1C6445]">{sessionsSummary.completed}</p>
            </div>
            <div className="rounded-xl border border-[#EFEAE4] bg-white p-2.5 text-center">
              <p className="text-[11px] font-medium text-[#594E5C]">Agendadas</p>
              <p className="mt-0.5 text-lg font-bold text-[#A86F05]">{sessionsSummary.scheduled}</p>
            </div>
            <div className="rounded-xl border border-[#EFEAE4] bg-white p-2.5 text-center">
              <p className="text-[11px] font-medium text-[#594E5C]">Disponíveis</p>
              <p className="mt-0.5 text-lg font-bold text-[#3E0049]">{sessionsSummary.remaining}</p>
            </div>
          </div>
          <div className="space-y-2 pt-0.5">
            {sessionsSummary.granted > 0 && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-[#433946]">
                  <span>Progresso das suas sessões do plano</span>
                  <span className="font-semibold text-[#1C6445]">
                    {Math.min(sessionsSummary.completed, sessionsSummary.granted)}/
                    {sessionsSummary.granted} sessões (
                    {Math.min(
                      100,
                      Math.round((sessionsSummary.completed / sessionsSummary.granted) * 100),
                    )}
                    %)
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-[#EFEAE4]">
                  <div
                    className="h-full rounded-full bg-[#1C6445] transition-all"
                    style={{
                      width: `${Math.min(100, Math.round((sessionsSummary.completed / sessionsSummary.granted) * 100))}%`,
                    }}
                  />
                </div>
              </div>
            )}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-[#433946]">
                <span>Meta para Certificado de Conclusão</span>
                <span className="font-semibold text-[#3E0049]">
                  {sessionsSummary.certificateEligible
                    ? 'Concluído!'
                    : `${Math.min(sessionsSummary.completed, sessionsSummary.certificateRequired)}/${sessionsSummary.certificateRequired} sessões`}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-[#EFEAE4]">
                <div
                  className="h-full rounded-full bg-[#3E0049] transition-all"
                  style={{
                    width: `${Math.min(100, Math.round((sessionsSummary.completed / sessionsSummary.certificateRequired) * 100))}%`,
                  }}
                />
              </div>
            </div>
          </div>
        </Card>
      )}

      <div className="space-y-4">
        {upcomingIndividual.length === 0 ? (
          <Card padding="lg" className="bg-white">
            <div className="flex flex-col items-center py-4 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F4ECF6] text-[#3E0049]">
                <Sparkles className="h-6 w-6" />
              </div>
              <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
                Aguardando agendamento
              </h2>
              <p className="mt-2 max-w-sm text-sm leading-relaxed text-[#433946]">
                Sua mentoria individual será agendada pela Camila. Assim que estiver disponível,
                você receberá uma notificação.
              </p>
            </div>
          </Card>
        ) : (
          upcomingIndividual.map((m) => (
            <Card key={m.id} className="space-y-3 border-[#E2C275] bg-[#FFFDF8]">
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
                <span className="text-xs font-semibold text-[#A86F05]">
                  {formatCountdown(m.startsAt, nowMs)}
                </span>
              </div>
              <h2 className="font-display text-2xl font-semibold text-[#3E0049]">{m.title}</h2>
              <div className="flex flex-wrap gap-4 text-sm text-[#433946]">
                <span className="flex items-center gap-1.5">
                  <Calendar className="h-4 w-4 text-[#C98C0E]" />
                  {m.dateBr} às {m.timeBr}
                </span>
                <span className="flex items-center gap-1.5">
                  <Clock className="h-4 w-4 text-[#C98C0E]" />
                  {m.durationMinutes} min
                </span>
              </div>
              <p className="rounded-xl border border-[#EFEAE4] bg-white px-3 py-2 text-xs font-medium text-[#433946]">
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
                  <Button fullWidth size="lg" variant="outline" disabled>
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
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#594E5C]">
              Histórico de mentorias
            </h3>
            {pastIndividual.map((m) => (
              <Card key={m.id} padding="sm" className="flex items-center justify-between gap-3">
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
