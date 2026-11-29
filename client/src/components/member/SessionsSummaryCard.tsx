import React from 'react';
import { Award, CheckCircle2, Clock, Sparkles } from 'lucide-react';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';

export interface SessionsSummaryData {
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

interface SessionsSummaryCardProps {
  summary: SessionsSummaryData;
  eyebrow?: string;
}

/**
 * Shared Pro Max sessions & certificate progress card used on Member Home and Mentorships tabs.
 */
export function SessionsSummaryCard({
  summary,
  eyebrow = 'Controle das suas Sessões',
}: SessionsSummaryCardProps) {
  if (summary.granted <= 0 && summary.completed <= 0 && summary.scheduled <= 0) {
    return null;
  }

  const planProgressPct =
    summary.granted > 0
      ? Math.min(100, Math.round((summary.completed / summary.granted) * 100))
      : 0;
  const certProgressPct =
    summary.certificateRequired > 0
      ? Math.min(100, Math.round((summary.completed / summary.certificateRequired) * 100))
      : 0;

  return (
    <Card className="border-[#E4D8C6] bg-gradient-to-b from-[#FFFDF9] to-white p-4 shadow-[0_10px_28px_rgba(41,0,49,0.05)] sm:p-5">
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2.5">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#A86F05]">
              {eyebrow}
            </p>
            <h2 className="mt-0.5 font-display text-xl font-semibold text-[#3E0049] sm:text-2xl">
              {summary.planName ?? 'Mentoria ELO'}
            </h2>
          </div>
          <Badge tone={summary.certificateEligible ? 'success' : 'gold'} className="shrink-0">
            <Award className="mr-1 inline h-3.5 w-3.5" />
            Certificado: {Math.min(summary.completed, summary.certificateRequired)}/
            {summary.certificateRequired}
          </Badge>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div className="rounded-2xl border border-[#DCECE4] bg-[#F5FBF8] px-2.5 py-3 text-center">
            <div className="mx-auto mb-1 flex h-6 w-6 items-center justify-center rounded-full bg-[#1C6445]/10 text-[#1C6445]">
              <CheckCircle2 className="h-3.5 w-3.5" />
            </div>
            <p className="text-[11px] font-medium text-[#435B4F]">Realizadas</p>
            <p className="mt-0.5 text-xl font-bold tabular-nums text-[#1C6445]">
              {summary.completed}
            </p>
          </div>
          <div className="rounded-2xl border border-[#EFE1BE] bg-[#FDF9EE] px-2.5 py-3 text-center">
            <div className="mx-auto mb-1 flex h-6 w-6 items-center justify-center rounded-full bg-[#A86F05]/10 text-[#A86F05]">
              <Clock className="h-3.5 w-3.5" />
            </div>
            <p className="text-[11px] font-medium text-[#6B5427]">Agendadas</p>
            <p className="mt-0.5 text-xl font-bold tabular-nums text-[#A86F05]">
              {summary.scheduled}
            </p>
          </div>
          <div className="rounded-2xl border border-[#E4D7EA] bg-[#FAF6FC] px-2.5 py-3 text-center">
            <div className="mx-auto mb-1 flex h-6 w-6 items-center justify-center rounded-full bg-[#3E0049]/10 text-[#3E0049]">
              <Sparkles className="h-3.5 w-3.5" />
            </div>
            <p className="text-[11px] font-medium text-[#5B4563]">Disponíveis</p>
            <p className="mt-0.5 text-xl font-bold tabular-nums text-[#3E0049]">
              {summary.remaining}
            </p>
          </div>
        </div>

        <div className="space-y-2.5 rounded-2xl border border-[#EFEAE4] bg-[#FAF8F5]/75 p-3">
          {summary.granted > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[#433946]">
                <span className="font-medium">Progresso das suas sessões do plano</span>
                <span className="font-bold tabular-nums text-[#1C6445]">
                  {Math.min(summary.completed, summary.granted)}/{summary.granted} sessões (
                  {planProgressPct}%)
                </span>
              </div>
              <div className="h-2.5 overflow-hidden rounded-full bg-[#E8E1D9]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#1C6445] to-[#2F8D64] transition-all"
                  style={{ width: `${planProgressPct}%` }}
                />
              </div>
            </div>
          )}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-[#433946]">
              <span className="font-medium">Meta para Certificado de Conclusão</span>
              <span className="font-bold tabular-nums text-[#3E0049]">
                {summary.certificateEligible
                  ? 'Concluído!'
                  : `${Math.min(summary.completed, summary.certificateRequired)}/${summary.certificateRequired} sessões`}
              </span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-[#E8E1D9]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#3E0049] to-[#7E22CE] transition-all"
                style={{ width: `${certProgressPct}%` }}
              />
            </div>
          </div>
        </div>
      </div>
    </Card>
  );
}
