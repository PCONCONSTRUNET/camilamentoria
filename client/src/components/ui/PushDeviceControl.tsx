import React, { useEffect, useState } from 'react';
import { BellOff, BellRing, CheckCircle2, Share, ShieldAlert } from 'lucide-react';
import { Badge } from './Badge';
import { Button } from './Button';
import { useConfig } from '../../context/ConfigContext';
import { useToast } from '../../context/ToastContext';
import {
  disableOneSignalPush,
  enableOneSignalPush,
  getOneSignalPushStatus,
  subscribePushStatusChange,
  type PushDeviceStatus,
} from '../../lib/onesignal';

interface PushDeviceControlProps {
  userId?: string;
  role: 'admin' | 'member';
  description?: string;
}

export function PushDeviceControl({ userId, role, description }: PushDeviceControlProps) {
  const { config } = useConfig();
  const { showToast } = useToast();
  const [status, setStatus] = useState<PushDeviceStatus>({
    supported: true,
    sdkReady: false,
    optedIn: false,
    permission: 'default',
    requiresIosHomeScreen: false,
  });
  const [busy, setBusy] = useState(false);

  const appId = config?.oneSignalAppId;
  const safariWebId = config?.oneSignalSafariWebId;

  useEffect(() => {
    let active = true;
    async function refresh() {
      const next = await getOneSignalPushStatus(appId, safariWebId);
      if (active) setStatus(next);
    }
    void refresh();
    const unsub = subscribePushStatusChange(() => {
      void refresh();
    });
    return () => {
      active = false;
      unsub();
    };
  }, [appId, safariWebId]);

  async function handleEnable() {
    if (!userId) return;
    setBusy(true);
    try {
      const res = await enableOneSignalPush(userId, role, appId, safariWebId);
      setStatus(res.status);
      if (res.ok) {
        showToast('Notificações push ativadas neste dispositivo!', 'success');
      } else {
        showToast(res.message || 'Não foi possível ativar as notificações.', 'info');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleDisable() {
    setBusy(true);
    try {
      const next = await disableOneSignalPush(appId, safariWebId);
      setStatus(next);
      showToast('Notificações push desativadas neste dispositivo.', 'info');
    } finally {
      setBusy(false);
    }
  }

  const defaultDesc =
    role === 'admin'
      ? 'Receba alertas instantâneos de pagamentos, reembolsos e agendamentos neste dispositivo.'
      : 'Receba lembretes de mentorias e novos conteúdos via PWA.';

  return (
    <div className="space-y-2.5 rounded-2xl border border-[#EFEAE4] bg-[#FAF8F5] p-3.5 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold text-[#1F1722]">Notificações Push no dispositivo</p>
            {status.optedIn ? (
              <Badge tone="success">
                <CheckCircle2 className="h-3 w-3" />
                Ativo
              </Badge>
            ) : status.permission === 'denied' ? (
              <Badge tone="danger">
                <ShieldAlert className="h-3 w-3" />
                Bloqueado
              </Badge>
            ) : (
              <Badge tone="neutral">Desativado</Badge>
            )}
          </div>
          <p className="mt-0.5 text-xs leading-relaxed text-[#665B69]">
            {description || defaultDesc}
          </p>
        </div>

        {!status.requiresIosHomeScreen && status.supported && (
          <div className="shrink-0">
            {status.optedIn ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                loading={busy}
                onClick={() => void handleDisable()}
              >
                <BellOff className="h-4 w-4" />
                Desativar
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                loading={busy}
                disabled={status.permission === 'denied'}
                onClick={() => void handleEnable()}
              >
                <BellRing className="h-4 w-4" />
                Ativar
              </Button>
            )}
          </div>
        )}
      </div>

      {status.requiresIosHomeScreen && (
        <p className="flex flex-wrap items-center gap-1 rounded-xl border border-[#E8D5A8] bg-[#FBF4E3] px-3 py-2 text-xs text-[#7A5106]">
          No iPhone, toque em <Share className="inline h-3.5 w-3.5 text-[#3E0049]" />{' '}
          <strong>Compartilhar → Adicionar à Tela de Início</strong> e abra o app por lá para ativar.
        </p>
      )}

      {!status.requiresIosHomeScreen && !status.supported && (
        <p className="text-xs text-[#665B69]">
          Este navegador não oferece suporte a notificações push.
        </p>
      )}

      {status.permission === 'denied' && (
        <p className="rounded-xl border border-[#F2CAD0] bg-[#FDF0F2] px-3 py-2 text-xs text-[#942435]">
          As notificações foram bloqueadas neste navegador. Libere a permissão nas configurações do
          site (ícone ao lado do endereço) para ativar novamente.
        </p>
      )}
    </div>
  );
}
