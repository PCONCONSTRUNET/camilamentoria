import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { SlidersHorizontal } from 'lucide-react';
import { Button } from '../ui/Button';
import { BottomSheet } from '../ui/BottomSheet';
import {
  getCookieConsent,
  OPEN_COOKIE_SETTINGS_EVENT,
  saveCookieConsent,
} from '../../lib/cookieConsent';

export function CookieConsentBanner() {
  const { pathname } = useLocation();
  const [bannerVisible, setBannerVisible] = useState(() => !getCookieConsent());
  const [modalOpen, setModalOpen] = useState(false);
  const [analyticsEnabled, setAnalyticsEnabled] = useState(
    () => getCookieConsent()?.analytics ?? false,
  );

  useEffect(() => {
    const handleOpen = () => {
      const current = getCookieConsent();
      setAnalyticsEnabled(current?.analytics ?? false);
      setModalOpen(true);
    };
    window.addEventListener(OPEN_COOKIE_SETTINGS_EVENT, handleOpen);
    return () => window.removeEventListener(OPEN_COOKIE_SETTINGS_EVENT, handleOpen);
  }, []);

  // Keep private authenticated areas unobstructed while allowing manual modal trigger
  const isPrivateArea = pathname.startsWith('/app') || pathname.startsWith('/admin');

  function handleAcceptAll() {
    saveCookieConsent(true);
    setAnalyticsEnabled(true);
    setBannerVisible(false);
    setModalOpen(false);
  }

  function handleRejectOptional() {
    saveCookieConsent(false);
    setAnalyticsEnabled(false);
    setBannerVisible(false);
    setModalOpen(false);
  }

  function handleSavePreferences() {
    saveCookieConsent(analyticsEnabled);
    setBannerVisible(false);
    setModalOpen(false);
  }

  return (
    <>
      {!isPrivateArea && bannerVisible && (
        <aside
          role="region"
          aria-label="Aviso de cookies e privacidade"
          className="fixed bottom-3 left-3 right-3 z-40 mx-auto max-w-3xl pb-safe sm:bottom-4 sm:left-6 sm:right-6"
        >
          <div className="rounded-2xl border border-[#DFD2E3] border-t-2 border-t-[#C98C0E] bg-white/95 p-3.5 shadow-[0_12px_36px_rgba(31,23,34,0.14)] backdrop-blur-md sm:flex sm:items-center sm:justify-between sm:gap-4 sm:px-5 sm:py-4">
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-xs font-bold uppercase tracking-[0.1em] text-[#3E0049]">
                Privacidade & Cookies (LGPD)
              </p>
              <p className="text-xs leading-relaxed text-[#564D58]">
                Usamos cookies estritamente necessários para segurança e autenticação de acesso. Você
                pode aceitar ou recusar cookies opcionais de métricas conforme nossa{' '}
                <Link to="/privacidade" className="font-semibold text-[#3E0049] underline">
                  Política de Privacidade
                </Link>
                .
              </p>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2 sm:mt-0 sm:shrink-0">
              <button
                type="button"
                onClick={() => setModalOpen(true)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[#D4C4D8] bg-white px-3 py-1.5 text-xs font-semibold text-[#433946] transition hover:border-[#3E0049] hover:text-[#3E0049]"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Personalizar
              </button>
              <button
                type="button"
                onClick={handleRejectOptional}
                className="inline-flex min-h-[36px] items-center rounded-full border border-[#D4C4D8] bg-[#FAF8F5] px-3.5 py-1.5 text-xs font-semibold text-[#3E0049] transition hover:border-[#3E0049]"
              >
                Recusar opcionais
              </button>
              <Button size="sm" variant="primary" onClick={handleAcceptAll} className="min-h-[36px] px-4 text-xs">
                Aceitar todos
              </Button>
            </div>
          </div>
        </aside>
      )}

      <BottomSheet
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Preferências de Cookies"
        subtitle="Controle como os cookies são utilizados nesta plataforma (LGPD — Lei nº 13.709/2018)."
      >
        <div className="space-y-3.5">
          <div className="rounded-xl border border-[#DFD2E3] bg-[#FAF8FC] p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-[#3E0049]">
                  Cookies Estritamente Necessários
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-[#564D58]">
                  Mantêm sua sessão autenticada (cookie seguro <code className="font-mono">cim_session</code>),
                  proteção contra fraudes e preferências essenciais de navegação.
                </p>
              </div>
              <span className="shrink-0 rounded-full border border-[#BFE3CE] bg-[#EAF7F0] px-2.5 py-1 text-[11px] font-bold text-[#17553B]">
                Sempre ativo
              </span>
            </div>
          </div>

          <label className="flex cursor-pointer items-start justify-between gap-3 rounded-xl border border-[#E8E1D9] bg-white p-3.5 transition hover:border-[#CBB9CE]">
            <div>
              <p className="text-sm font-semibold text-[#1F1722]">
                Métricas e Desempenho (Opcional)
              </p>
              <p className="mt-0.5 text-xs leading-relaxed text-[#564D58]">
                Permite contabilizar estatísticas agregadas de acesso caso ferramentas de medição
                estejam habilitadas. Desativado por padrão.
              </p>
            </div>
            <input
              type="checkbox"
              checked={analyticsEnabled}
              onChange={(e) => setAnalyticsEnabled(e.target.checked)}
              className="mt-1 h-4 w-4 shrink-0 accent-[#3E0049]"
            />
          </label>

          <p className="text-xs text-[#665B69]">
            Consulte todos os detalhes em nossa{' '}
            <Link
              to="/privacidade"
              onClick={() => setModalOpen(false)}
              className="font-semibold text-[#3E0049] underline"
            >
              Política de Privacidade (LGPD)
            </Link>
            .
          </p>

          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <Button size="sm" variant="outline" onClick={handleRejectOptional}>
              Recusar opcionais
            </Button>
            <Button size="sm" variant="secondary" onClick={handleSavePreferences}>
              Salvar escolha
            </Button>
            <Button size="sm" variant="primary" onClick={handleAcceptAll}>
              Aceitar todos
            </Button>
          </div>
        </div>
      </BottomSheet>
    </>
  );
}
