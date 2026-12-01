import React, { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { Button } from '../ui/Button';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface PwaInstallBannerProps {
  variant?: 'member' | 'admin';
}

export function PwaInstallBanner({ variant = 'member' }: PwaInstallBannerProps) {
  const storageKey = variant === 'admin' ? 'cim_admin_pwa_dismissed' : 'cim_pwa_dismissed';
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isIosHint, setIsIosHint] = useState(false);
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(storageKey) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as { standalone?: boolean }).standalone === true;

    if (isStandalone || dismissed) return;

    const ua = window.navigator.userAgent.toLowerCase();
    const isIos = /iphone|ipad|ipod/.test(ua) && !/crios|fxios/.test(ua);
    if (isIos) {
      setIsIosHint(true);
    }

    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, [dismissed]);

  if (dismissed || (!deferredPrompt && !isIosHint)) return null;

  function dismiss() {
    setDismissed(true);
    try {
      localStorage.setItem(storageKey, '1');
    } catch {
      // ignore
    }
  }

  async function triggerInstall() {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const res = await deferredPrompt.userChoice;
    if (res.outcome === 'accepted') {
      dismiss();
    }
    setDeferredPrompt(null);
  }

  const title =
    variant === 'admin'
      ? 'Instale o app ELO Admin no seu celular'
      : 'Instale o app Mentoria ELO no seu celular';
  const description =
    variant === 'admin'
      ? 'Acesse o painel administrativo, clientes, agenda e financeiro diretamente da tela inicial.'
      : 'Acesse suas aulas e notificações de mentoria diretamente da tela inicial.';

  return (
    <div className="animate-fade-slide rounded-2xl border-[1.5px] border-[#B69BC0] bg-[#FAF6FB] p-4 ring-1 ring-[#3E0049]/[0.08] shadow-[0_6px_18px_rgba(41,0,49,0.08)]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-[#3E0049]">{title}</p>
          {deferredPrompt ? (
            <p className="mt-1 text-[13px] leading-relaxed text-[#433946]">{description}</p>
          ) : (
            <p className="mt-1 flex flex-wrap items-center gap-1 text-[13px] leading-relaxed text-[#433946]">
              No Safari, toque em <Share className="inline h-3.5 w-3.5 text-[#3E0049]" /> e depois em{' '}
              <strong className="text-[#1F1722]">Adicionar à Tela de Início</strong>.
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dispensar aviso de instalação"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#665B69] hover:bg-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      {deferredPrompt && (
        <div className="mt-3">
          <Button size="sm" variant="primary" onClick={triggerInstall}>
            <Download className="h-4 w-4" />
            Instalar aplicativo
          </Button>
        </div>
      )}
    </div>
  );
}
