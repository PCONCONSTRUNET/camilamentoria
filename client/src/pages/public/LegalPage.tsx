import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Cookie, FileText, RotateCcw, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import { BrandLogo } from '../../components/brand/BrandLogo';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { useConfig } from '../../context/ConfigContext';
import { useToast } from '../../context/ToastContext';
import {
  COOKIE_CONSENT_UPDATED_EVENT,
  getCookieConsent,
  saveCookieConsent,
} from '../../lib/cookieConsent';
import seloGarantia from '../../assets/selo-garantia.webp';

type PolicyType = 'terms' | 'privacy' | 'refund' | 'cookies';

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
  {
    type: 'cookies',
    to: '/cookies',
    label: 'Cookies',
    shortLabel: 'Cookies',
    icon: Cookie,
  },
];

export function LegalPage({ type }: { type: PolicyType }) {
  const { config } = useConfig();
  const { showToast } = useToast();
  const [cookiePrefs, setCookiePrefs] = useState(() => getCookieConsent());
  const [analyticsEnabled, setAnalyticsEnabled] = useState(
    () => getCookieConsent()?.analytics ?? false,
  );

  useEffect(() => {
    const sync = () => {
      const current = getCookieConsent();
      setCookiePrefs(current);
      setAnalyticsEnabled(current?.analytics ?? false);
    };
    window.addEventListener(COOKIE_CONSENT_UPDATED_EVENT, sync);
    return () => window.removeEventListener(COOKIE_CONSENT_UPDATED_EVENT, sync);
  }, []);

  const title =
    type === 'terms'
      ? 'Termos de Uso'
      : type === 'privacy'
        ? 'Política de Privacidade (LGPD)'
        : type === 'refund'
          ? 'Política de Reembolso (7 dias)'
          : 'Preferências de Cookies';

  const body =
    type === 'terms'
      ? config?.termsOfUse ?? 'Carregando termos...'
      : type === 'privacy'
        ? config?.privacyPolicy ?? 'Carregando política de privacidade...'
        : config?.refundPolicy ?? 'Carregando política de reembolso...';

  function handleSave(analytics: boolean, message: string) {
    saveCookieConsent(analytics);
    setAnalyticsEnabled(analytics);
    showToast(message, 'success');
  }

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

        {/* Separate Tab per Policy + Cookies */}
        <nav
          aria-label="Abas de políticas"
          className="grid grid-cols-2 gap-1.5 rounded-2xl border border-[#E8E1D9] bg-white p-1.5 sm:grid-cols-4"
        >
          {POLICY_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = tab.type === type;
            return (
              <Link
                key={tab.type}
                to={tab.to}
                className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-2 text-center text-xs font-semibold transition sm:text-sm ${
                  active
                    ? 'bg-[#3E0049] text-white shadow-sm'
                    : 'text-[#564D58] hover:bg-[#FAF6FB] hover:text-[#3E0049]'
                }`}
              >
                <Icon className="hidden h-4 w-4 shrink-0 sm:block" />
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

        {type === 'cookies' ? (
          <Card padding="lg" className="animate-fade-slide space-y-5">
            <div className="space-y-1">
              <h2 className="font-display text-2xl font-semibold text-[#3E0049] sm:text-3xl">
                Preferências de Cookies
              </h2>
              <p className="text-sm leading-relaxed text-[#564D58]">
                Controle como os cookies e dados locais são utilizados nesta plataforma, em
                conformidade com a LGPD (Lei nº 13.709/2018).
              </p>
            </div>

            <div className="space-y-3">
              <div className="rounded-xl border border-[#DFD2E3] bg-[#FAF8FC] p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-[#3E0049]">
                      Cookies Estritamente Necessários
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-[#564D58]">
                      Mantêm sua sessão autenticada (cookie seguro <code className="font-mono">cim_session</code>{' '}
                      HttpOnly), proteção contra fraudes e preferências essenciais de navegação.
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full border border-[#BFE3CE] bg-[#EAF7F0] px-3 py-1 text-[11px] font-bold text-[#17553B]">
                    Sempre ativo
                  </span>
                </div>
              </div>

              <label className="flex cursor-pointer items-start justify-between gap-3 rounded-xl border border-[#E8E1D9] bg-white p-4 transition hover:border-[#CBB9CE]">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-[#1F1722]">
                    Métricas e Desempenho (Opcional)
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[#564D58]">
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
            </div>

            {/* Action buttons */}
            <div className="flex flex-col gap-2 border-t border-[#EFE8F2] pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-[#665B69]">
                Status salvo:{' '}
                <strong className="text-[#3E0049]">
                  {cookiePrefs
                    ? cookiePrefs.analytics
                      ? 'Essenciais + Métricas aceitas'
                      : 'Somente essenciais'
                    : 'Padrão (somente essenciais)'}
                </strong>
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleSave(false, 'Cookies opcionais recusados.')}
                >
                  Recusar opcionais
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    handleSave(analyticsEnabled, 'Preferências de cookies salvas.')
                  }
                >
                  Salvar escolha
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => handleSave(true, 'Todos os cookies aceitos.')}
                >
                  Aceitar todos
                </Button>
              </div>
            </div>

            {/* Technical transparency inventory */}
            <div className="space-y-2 border-t border-[#EFE8F2] pt-4">
              <p className="text-xs font-bold uppercase tracking-wider text-[#A86F05]">
                Registro Técnico de Cookies e Armazenamento
              </p>
              <div className="divide-y divide-[#EFE8F2] overflow-hidden rounded-xl border border-[#EFE8F2] text-xs">
                <div className="flex flex-col gap-0.5 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <span className="font-mono font-semibold text-[#3E0049]">cim_session</span>
                  <span className="text-[#564D58]">
                    Sessão autenticada (HttpOnly • Estritamente necessário)
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <span className="font-mono font-semibold text-[#3E0049]">
                    cim_cookie_consent_v1
                  </span>
                  <span className="text-[#564D58]">
                    Guarda sua escolha de privacidade (localStorage • Necessário)
                  </span>
                </div>
                <div className="flex flex-col gap-0.5 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <span className="font-mono font-semibold text-[#3E0049]">cim_pwa_dismissed</span>
                  <span className="text-[#564D58]">
                    Lembra dispensa do aviso de instalação do app (localStorage)
                  </span>
                </div>
              </div>
            </div>
          </Card>
        ) : (
          <Card padding="lg" className="animate-fade-slide">
            <h2 className="font-display text-2xl font-semibold text-[#3E0049] sm:text-3xl">
              {title}
            </h2>
            <div className="mt-4 whitespace-pre-line text-sm leading-relaxed text-[#483E4B]">
              {body}
            </div>
          </Card>
        )}

        {type === 'privacy' && (
          <Card className="flex flex-col gap-3 border-[#DFD2E3] bg-white sm:flex-row sm:items-center sm:justify-between">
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
            <Link to="/cookies" className="shrink-0">
              <Button size="sm" variant="outline">
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Gerenciar na aba Cookies
              </Button>
            </Link>
          </Card>
        )}
      </main>
    </div>
  );
}
