import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { SlidersHorizontal } from 'lucide-react';
import { Button } from '../ui/Button';
import {
  COOKIE_CONSENT_UPDATED_EVENT,
  getCookieConsent,
  saveCookieConsent,
} from '../../lib/cookieConsent';

export function CookieConsentBanner() {
  const { pathname } = useLocation();
  const [bannerVisible, setBannerVisible] = useState(() => !getCookieConsent());

  useEffect(() => {
    const sync = () => {
      if (getCookieConsent()) {
        setBannerVisible(false);
      }
    };
    window.addEventListener(COOKIE_CONSENT_UPDATED_EVENT, sync);
    return () => window.removeEventListener(COOKIE_CONSENT_UPDATED_EVENT, sync);
  }, []);

  // Keep private authenticated areas and the dedicated /cookies tab unobstructed
  const isHiddenRoute =
    pathname.startsWith('/app') || pathname.startsWith('/studio-elo-7k9m') || pathname === '/cookies';

  if (isHiddenRoute || !bannerVisible) {
    return null;
  }

  function handleAcceptAll() {
    saveCookieConsent(true);
    setBannerVisible(false);
  }

  function handleRejectOptional() {
    saveCookieConsent(false);
    setBannerVisible(false);
  }

  return (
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
          <Link
            to="/cookies"
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[#D4C4D8] bg-white px-3 py-1.5 text-xs font-semibold text-[#433946] transition hover:border-[#3E0049] hover:text-[#3E0049]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Personalizar
          </Link>
          <button
            type="button"
            onClick={handleRejectOptional}
            className="inline-flex min-h-[36px] items-center rounded-full border border-[#D4C4D8] bg-[#FAF8F5] px-3.5 py-1.5 text-xs font-semibold text-[#3E0049] transition hover:border-[#3E0049]"
          >
            Recusar opcionais
          </button>
          <Button
            size="sm"
            variant="primary"
            onClick={handleAcceptAll}
            className="min-h-[36px] px-4 text-xs"
          >
            Aceitar todos
          </Button>
        </div>
      </div>
    </aside>
  );
}
