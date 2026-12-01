import React, { useEffect, useState } from 'react';
import { BellRing, Share, ShieldCheck } from 'lucide-react';
import { BottomSheet } from './BottomSheet';
import { Button } from './Button';
import { useConfig } from '../../context/ConfigContext';
import { useToast } from '../../context/ToastContext';
import type { AuthUser } from '../../context/AuthContext';
import {
  enableOneSignalPush,
  getOneSignalPushStatus,
  syncOneSignalUser,
} from '../../lib/onesignal';

interface PushOptInPromptProps {
  portal: 'admin' | 'member';
  user: AuthUser | null;
}

export function PushOptInPrompt({ portal, user }: PushOptInPromptProps) {
  const { config } = useConfig();
  const { showToast } = useToast();
  const [open, setOpen] = useState(false);
  const [iosNeedsInstall, setIosNeedsInstall] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    let timer: number | undefined;

    const appId = config?.oneSignalAppId;
    const safariWebId = config?.oneSignalSafariWebId;
    const dismissKey = `elo_push_dismissed_${portal}_${user.id}`;
    const freshKey = `elo_fresh_login_${portal}`;

    async function checkAndPrompt() {
      await syncOneSignalUser(user!.id, portal, appId, safariWebId);
      const status = await getOneSignalPushStatus(appId, safariWebId);
      if (cancelled) return;

      if (status.optedIn || status.permission === 'denied') {
        try {
          sessionStorage.removeItem(freshKey);
        } catch {
          // ignore
        }
        return;
      }

      if (!status.supported && !status.requiresIosHomeScreen) {
        return;
      }

      let isFreshLogin = false;
      let alreadyDismissed = false;
      try {
        isFreshLogin = sessionStorage.getItem(freshKey) === '1';
        alreadyDismissed = localStorage.getItem(dismissKey) === '1';
      } catch {
        // ignore storage errors
      }

      if (!isFreshLogin && alreadyDismissed) return;

      setIosNeedsInstall(status.requiresIosHomeScreen);
      timer = window.setTimeout(() => {
        if (!cancelled) setOpen(true);
      }, 850);
    }

    void checkAndPrompt();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [user?.id, portal, config?.oneSignalAppId, config?.oneSignalSafariWebId]);

  if (!user) return null;

  function dismissPrompt() {
    setOpen(false);
    try {
      sessionStorage.removeItem(`elo_fresh_login_${portal}`);
      localStorage.setItem(`elo_push_dismissed_${portal}_${user!.id}`, '1');
    } catch {
      // ignore
    }
  }

  async function handleEnable() {
    if (!user) return;
    setSubmitting(true);
    try {
      const res = await enableOneSignalPush(
        user.id,
        portal,
        config?.oneSignalAppId,
        config?.oneSignalSafariWebId,
      );
      if (res.ok) {
        showToast('Notificações ativadas neste dispositivo!', 'success');
        dismissPrompt();
      } else {
        showToast(res.message || 'Não foi possível ativar agora.', 'info');
        if (res.status.permission === 'denied') {
          dismissPrompt();
        }
      }
    } finally {
      setSubmitting(false);
    }
  }

  const isAdmin = portal === 'admin';

  return (
    <BottomSheet
      open={open}
      onClose={dismissPrompt}
      title={isAdmin ? 'Ativar alertas da gestão' : 'Ativar notificações do app'}
      subtitle="Mentoria ELO • Avisos em tempo real"
      maxWidthClass="md:max-w-md"
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3.5 rounded-2xl border border-[#DFD2E3] bg-[#FAF6FB] p-4">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#3E0049] text-white shadow-xs">
            <BellRing className="h-5 w-5" />
          </div>
          <div className="min-w-0 space-y-1">
            <p className="text-sm font-semibold text-[#1F1722]">
              {isAdmin
                ? 'Fique por dentro de cada venda e agendamento'
                : 'Não perca nenhuma mentoria ou novidade'}
            </p>
            <p className="text-xs leading-relaxed text-[#594E5C]">
              {isAdmin
                ? 'Receba notificações instantâneas quando houver pagamento confirmado, solicitação de reembolso ou novo depoimento.'
                : 'Receba lembretes antes das suas sessões, confirmação de horários, novos conteúdos e avisos da Camila.'}
            </p>
          </div>
        </div>

        {iosNeedsInstall ? (
          <div className="rounded-2xl border border-[#E8D5A8] bg-[#FBF4E3] p-3.5 text-xs leading-relaxed text-[#7A5106]">
            <p className="font-semibold">Como ativar no iPhone / iPad:</p>
            <p className="mt-1 flex flex-wrap items-center gap-1">
              No Safari, toque em <Share className="inline h-3.5 w-3.5 text-[#3E0049]" />{' '}
              <strong>Compartilhar</strong> e escolha{' '}
              <strong>Adicionar à Tela de Início</strong>. Depois abra o app pela Tela de Início para
              ativar as notificações.
            </p>
          </div>
        ) : (
          <p className="flex items-center gap-1.5 text-[11px] text-[#665B69]">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#1C6445]" />
            Você pode ativar ou desativar a qualquer momento em{' '}
            {isAdmin ? 'Configurações' : 'Perfil'}.
          </p>
        )}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={dismissPrompt} className="sm:w-auto" fullWidth>
            {iosNeedsInstall ? 'Entendi' : 'Agora não'}
          </Button>
          {!iosNeedsInstall && (
            <Button
              type="button"
              variant="primary"
              loading={submitting}
              onClick={() => void handleEnable()}
              className="sm:w-auto"
              fullWidth
            >
              <BellRing className="h-4 w-4" />
              Ativar notificações
            </Button>
          )}
        </div>
      </div>
    </BottomSheet>
  );
}
