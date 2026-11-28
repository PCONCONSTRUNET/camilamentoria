import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, FileText, RotateCcw, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import { BrandLogo } from '../../components/brand/BrandLogo';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { useConfig } from '../../context/ConfigContext';
import {
  COOKIE_CONSENT_UPDATED_EVENT,
  getCookieConsent,
  openCookieSettings,
} from '../../lib/cookieConsent';
import seloGarantia from '../../assets/selo-garantia.png';

type PolicyType = 'terms' | 'privacy' | 'refund';

const POLICY_TABS: Array<{
  type: PolicyType;
  to: string;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    type: 'terms',
    to: '/termos',
    label: 'Termos de Uso',
    shortLabel: 'Termos',
    icon: FileText,
  },
  {
    type: 'privacy',
    to: '/privacidade',
    label: 'Privacidade (LGPD)',
    shortLabel: 'Privacidade',
    icon: ShieldCheck,
  },
  {
    type: 'refund',
    to: '/reembolso',
    label: 'Reembolso (7 dias)',
    shortLabel: 'Reembolso 7d',
    icon: RotateCcw,
  },
];

export function LegalPage({ type }: { type: PolicyType }) {
  const { config } = useConfig();
  const [cookiePrefs, setCookiePrefs] = useState(() => getCookieConsent());

  useEffect(() => {
    const sync = () => setCookiePrefs(getCookieConsent());
    window.addEventListener(COOKIE_CONSENT_UPDATED_EVENT, sync);
    return () => window.removeEventListener(COOKIE_CONSENT_UPDATED_EVENT, sync);
  }, []);

  const title =
    type === 'terms'
      ? 'Termos de Uso'
      : type === 'privacy'
        ? 'Política de Privacidade (LGPD)'
        : 'Política de Reembolso (7 dias)';

  const body =
    type === 'terms'
      ? config?.termsOfUse ?? 'Carregando termos...'
      : type === 'privacy'
        ? config?.privacyPolicy ?? 'Carregando política de privacidade...'
        : config?.refundPolicy ?? 'Carregando política de reembolso...';

  return (
    <div className="flex min-h-dvh flex-col bg-[#FAF8F5]">
      <header className="sticky top-0 z-30 border-b border-[#E8E1D9] bg-white/95 backdrop-blur-md pt-safe">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between px-4">
          <Link
            to="/"
            className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-medium text-[#3E0049]"
          >
            <ArrowLeft className="h-4 w-4" />
            Início
          </Link>
          <Link to="/">
            <BrandLogo variant="transparent" size="sm" />
          </Link>
          <div className="w-12" />
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 space-y-5 px-4 py-6 pb-12">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#A86F05]">
            Transparência & Políticas
          </p>
          <h1 className="mt-1 font-display text-3xl font-semibold text-[#3E0049]">
            Documentos e Políticas da Plataforma
          </h1>
        </div>

        {/* Separate Tab per Policy */}
        <nav
          aria-label="Abas de políticas"
          className="grid grid-cols-3 gap-2 rounded-2xl border border-[#E8E1D9] bg-white p-1.5"
        >
          {POLICY_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = tab.type === type;
            return (
              <Link
                key={tab.type}
                to={tab.to}
                className={`flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl px-2 text-center text-xs font-semibold transition sm:text-sm ${
                  active
                    ? 'bg-[#3E0049] text-white shadow-sm'
                    : 'text-[#564D58] hover:bg-[#FAF6FB] hover:text-[#3E0049]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0 hidden sm:block" />
                <span className="sm:hidden">{tab.shortLabel}</span>
                <span className="hidden sm:inline">{tab.label}</span>
              </Link>
            );
          })}
        </nav>

        {type === 'refund' && (
          <Card className="border-[#F0DCAD] bg-[#FFFDF8]">
            <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:text-left">
              <img
                src={seloGarantia}
                alt="Selo Garantia 7 Dias"
                className="h-24 w-24 shrink-0 object-contain"
              />
              <div className="space-y-1.5">
                <span className="inline-block rounded-full border border-[#F0DCAD] bg-[#FBF4E3] px-3 py-0.5 text-xs font-semibold text-[#9A6306]">
                  Garantia Exclusiva de 7 Dias
                </span>
                <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
                  Reembolso integral garantido em até 7 dias corridos
                </h2>
                <p className="text-xs leading-relaxed text-[#564D58]">
                  Você tem 7 dias corridos após a confirmação do pagamento para experimentar a
                  mentoria e solicitar reembolso total sem burocracia pelos canais oficiais.
                </p>
              </div>
            </div>
          </Card>
        )}

        <Card padding="lg" className="animate-fade-slide">
          <h2 className="font-display text-2xl font-semibold text-[#3E0049] sm:text-3xl">
            {title}
          </h2>
          <div className="mt-4 whitespace-pre-line text-sm leading-relaxed text-[#483E4B]">
            {body}
          </div>
        </Card>

        {type === 'privacy' && (
          <Card className="border-[#DFD2E3] bg-white flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <p className="text-xs font-bold uppercase tracking-wider text-[#3E0049]">
                Gerenciamento de Cookies (LGPD)
              </p>
              <p className="text-xs text-[#564D58]">
                Estado atual:{' '}
                <strong className="text-[#1F1722]">Cookies essenciais ativos</strong>
                {cookiePrefs
                  ? cookiePrefs.analytics
                    ? ' • Métricas opcionais aceitas'
                    : ' • Métricas opcionais recusadas'
                  : ' • Métricas opcionais desativadas por padrão'}
              </p>
            </div>
            <Button size="sm" variant="outline" onClick={openCookieSettings} className="shrink-0">
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Preferências de cookies
            </Button>
          </Card>
        )}
      </main>
    </div>
  );
}
