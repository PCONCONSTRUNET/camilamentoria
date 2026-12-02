import React, { useEffect, useState } from 'react';
import { CheckCircle2, ClipboardCheck, Sparkles } from 'lucide-react';
import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/Button';
import { Input, Textarea } from '../ui/Input';
import { apiFetch, ApiError } from '../../lib/api';
import { useToast } from '../../context/ToastContext';

export interface MemberDiagnosticData {
  id: string;
  user_id: string;
  profession: string;
  experience_years: string;
  current_stage: string;
  main_challenge: string;
  current_services: string;
  goals_3_6_months: string;
  media_presence: string;
  first_session_expectation: string;
  submitted_at: string;
  updated_at: string;
}

const STAGE_PRESETS = [
  'Em transição ou começando a me posicionar',
  'Já atuo na área, mas falta clareza para prospectar',
  'Quero fortalecer autoridade, mídia e resultados',
  'Buscando estruturar serviços e escalar agenda',
];

interface MemberDiagnosticModalProps {
  open: boolean;
  onClose: () => void;
  initialDiagnostic: MemberDiagnosticData | null;
  onSaved: (diagnostic: MemberDiagnosticData) => void;
}

export function MemberDiagnosticModal({
  open,
  onClose,
  initialDiagnostic,
  onSaved,
}: MemberDiagnosticModalProps) {
  const { showToast } = useToast();
  const [profession, setProfession] = useState('');
  const [experienceYears, setExperienceYears] = useState('');
  const [currentStage, setCurrentStage] = useState('');
  const [mainChallenge, setMainChallenge] = useState('');
  const [currentServices, setCurrentServices] = useState('');
  const [goals36Months, setGoals36Months] = useState('');
  const [mediaPresence, setMediaPresence] = useState('');
  const [firstSessionExpectation, setFirstSessionExpectation] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setProfession(initialDiagnostic?.profession ?? '');
    setExperienceYears(initialDiagnostic?.experience_years ?? '');
    setCurrentStage(initialDiagnostic?.current_stage ?? '');
    setMainChallenge(initialDiagnostic?.main_challenge ?? '');
    setCurrentServices(initialDiagnostic?.current_services ?? '');
    setGoals36Months(initialDiagnostic?.goals_3_6_months ?? '');
    setMediaPresence(initialDiagnostic?.media_presence ?? '');
    setFirstSessionExpectation(initialDiagnostic?.first_session_expectation ?? '');
  }, [open, initialDiagnostic]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch<{ diagnostic: MemberDiagnosticData }>('/api/member/diagnostic', {
        method: 'PUT',
        body: JSON.stringify({
          profession,
          experienceYears,
          currentStage,
          mainChallenge,
          currentServices,
          goals36Months,
          mediaPresence,
          firstSessionExpectation,
        }),
      });
      showToast('Diagnóstico salvo! Camila usará essas respostas na sua 1ª sessão 1:1.', 'success');
      onSaved(res.diagnostic);
      onClose();
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : 'Verifique os campos obrigatórios.',
        'error',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Diagnóstico Inicial de Posicionamento"
      subtitle="Cada entrega na Mentoria ELO é personalizada. Preencha antes da 1ª sessão 1:1 para ganharmos tempo na prática."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="rounded-xl border border-[#F0DCAD] bg-[#FBF4E3]/70 p-3 text-xs leading-relaxed text-[#7A5106]">
          <p className="flex items-center gap-1.5 font-semibold text-[#3E0049]">
            <Sparkles className="h-3.5 w-3.5 text-[#A86F05]" />
            Por que preencher agora?
          </p>
          <p className="mt-1">
            Com esse mapeamento, a Camila chega na sua sessão já conhecendo sua área, momento de mídia e meta de resultado.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Profissão / Área de atuação *"
            placeholder="Ex.: Terapeuta, Psicóloga, Coach, Consultora..."
            value={profession}
            onChange={(e) => setProfession(e.target.value)}
            required
          />
          <Input
            label="Tempo de atuação"
            placeholder="Ex.: 2 anos, iniciando agora..."
            value={experienceYears}
            onChange={(e) => setExperienceYears(e.target.value)}
          />
        </div>

        <div className="space-y-2">
          <Input
            label="Qual seu momento profissional atual? *"
            placeholder="Escolha abaixo ou descreva com suas palavras"
            value={currentStage}
            onChange={(e) => setCurrentStage(e.target.value)}
            required
          />
          <div className="flex flex-wrap gap-1.5">
            {STAGE_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setCurrentStage(preset)}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                  currentStage === preset
                    ? 'border-[#3E0049] bg-[#3E0049] text-white'
                    : 'border-[#DFD2E3] bg-[#FAF8F5] text-[#433946] hover:border-[#3E0049]'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        <Textarea
          label="Qual é o seu principal desafio hoje? *"
          placeholder="Ex.: Tenho domínio técnico, mas travo na hora de me posicionar e prospectar novos clientes..."
          rows={3}
          value={mainChallenge}
          onChange={(e) => setMainChallenge(e.target.value)}
          required
        />

        <Textarea
          label="Metas para os próximos 3 a 6 meses *"
          placeholder="O que você quer ter construído e comprovando na prática ao final do acompanhamento?"
          rows={3}
          value={goals36Months}
          onChange={(e) => setGoals36Months(e.target.value)}
          required
        />

        <Textarea
          label="O que você já entrega hoje (serviços, atendimentos ou projetos)"
          placeholder="Descreva brevemente o que você oferece hoje ou pretende estruturar."
          rows={2}
          value={currentServices}
          onChange={(e) => setCurrentServices(e.target.value)}
        />

        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Presença atual em mídia / Instagram"
            placeholder="Ex.: @seuusuario ou ainda não produzo"
            value={mediaPresence}
            onChange={(e) => setMediaPresence(e.target.value)}
          />
          <Input
            label="O que não pode faltar na 1ª sessão?"
            placeholder="Ex.: Ajustar minha bio e oferta principal"
            value={firstSessionExpectation}
            onChange={(e) => setFirstSessionExpectation(e.target.value)}
          />
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Depois
          </Button>
          <Button type="submit" loading={saving}>
            {initialDiagnostic ? (
              <>
                <CheckCircle2 className="h-4 w-4" />
                Atualizar Diagnóstico
              </>
            ) : (
              <>
                <ClipboardCheck className="h-4 w-4" />
                Enviar para a Camila
              </>
            )}
          </Button>
        </div>
      </form>
    </BottomSheet>
  );
}
