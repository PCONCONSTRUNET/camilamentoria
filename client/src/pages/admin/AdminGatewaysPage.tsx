import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Eye,
  EyeOff,
  HelpCircle,
  Link2,
  Lock,
  Save,
  Settings2,
  Sparkles,
  Unplug,
} from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { MercadoPagoIcon } from '../../components/ui/BrandChannelIcon';
import { Input, Select } from '../../components/ui/Input';
import { BottomSheet } from '../../components/ui/BottomSheet';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { PageSkeleton } from '../../components/ui/PageSkeleton';
import { apiFetch, ApiError, formatCurrencyBrl } from '../../lib/api';
import { usePageLoading, usePageState } from '../../lib/pageCache';
import {
  calculateCardInstallmentTable,
  DEFAULT_CARD_FEE_CONFIG,
  DEFAULT_CARD_FEE_RATES,
  formatPercentBr,
  type CardFeeConfig,
} from '../../lib/cardFees';
import { useConfig } from '../../context/ConfigContext';
import { useToast } from '../../context/ToastContext';

interface GatewayFieldStatus {
  configured: boolean;
  masked: string;
}

interface MercadoPagoOAuthInfo {
  appConfigured: boolean;
  redirectUri: string;
  connectionMode: 'oauth' | 'manual' | 'none';
  connectedAccount: {
    userId: string | null;
    email: string | null;
    nickname: string | null;
    connectedAt: string | null;
    expiresAt: string | null;
  } | null;
}

interface GatewayItem {
  name: 'mercadopago' | 'efi' | 'stripe';
  label: string;
  configured: boolean;
  enabled: boolean;
  sandbox: boolean;
  mode: string;
  fields: Record<string, GatewayFieldStatus>;
  oauth?: MercadoPagoOAuthInfo;
}

export function AdminGatewaysPage() {
  const { showToast } = useToast();
  const { refreshConfig } = useConfig();
  const [searchParams, setSearchParams] = useSearchParams();
  const [loading, setLoading] = usePageLoading('admin/gateways');
  const [activeGateway, setActiveGateway] = usePageState<'none' | 'mercadopago' | 'efi' | 'stripe'>('admin/gateways', 'activeGateway', 'mercadopago',
  );
  const [productionWebhookUrl, setProductionWebhookUrl] = usePageState('admin/gateways', 'productionWebhookUrl', 'https://www.camilamentoriaelo.site/api/webhooks/mercadopago',
  );
  const [mpGateway, setMpGateway] = usePageState<GatewayItem | null>('admin/gateways', 'mpGateway', null);

  // Card fee pass-through settings (official Mercado Pago rates locked)
  const [cardFeeEnabled, setCardFeeEnabled] = usePageState('admin/gateways', 'cardFeeEnabled', true);
  const [cardMaxInstallments, setCardMaxInstallments] = usePageState('admin/gateways', 'cardMaxInstallments', 6);
  const [interestFreeInstallments, setInterestFreeInstallments] = usePageState('admin/gateways', 'interestFreeInstallments', 0);
  const [savingCardFees, setSavingCardFees] = useState(false);

  // Modal state for Mercado Pago config
  const [configOpen, setConfigOpen] = useState(false);
  const [mpToken, setMpToken] = useState('');
  const [mpPublicKey, setMpPublicKey] = useState('');
  const [mpWebhookSecret, setMpWebhookSecret] = useState('');
  const [mpEnabled, setMpEnabled] = usePageState('admin/gateways', 'mpEnabled', true);
  const [mpSandbox, setMpSandbox] = usePageState('admin/gateways', 'mpSandbox', false);
  const [makeActive, setMakeActive] = useState(true);
  const [showSecrets, setShowSecrets] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [testingMp, setTestingMp] = useState(false);
  const [connectingOAuth, setConnectingOAuth] = useState(false);
  const [disconnectingOAuth, setDisconnectingOAuth] = useState(false);
  const [confirmDisconnectOpen, setConfirmDisconnectOpen] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [copiedRedirect, setCopiedRedirect] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  async function loadAll() {
    if (!mpGateway) setLoading(true);
    setLoadError(null);
    try {
      const res = await apiFetch<{
        activeGateway: 'none' | 'mercadopago' | 'efi' | 'stripe';
        productionWebhookUrl?: string;
        cardFees?: CardFeeConfig;
        gateways: GatewayItem[];
      }>('/api/admin/gateways');

      setActiveGateway(res.activeGateway);
      if (res.productionWebhookUrl) {
        setProductionWebhookUrl(res.productionWebhookUrl);
      }
      if (res.cardFees) {
        setCardFeeEnabled(res.cardFees.passThroughEnabled);
        setCardMaxInstallments(res.cardFees.maxInstallments);
        setInterestFreeInstallments(res.cardFees.interestFreeInstallments ?? 0);
      }

      const mp = res.gateways.find((g) => g.name === 'mercadopago') ?? null;
      setMpGateway(mp);
      if (mp) {
        setMpEnabled(mp.enabled);
        setMpSandbox(mp.sandbox);
      }
    } catch (err) {
      setLoadError(
        err instanceof ApiError
          ? err.message
          : 'Erro temporário ao carregar os gateways de pagamento.',
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  useEffect(() => {
    const mpParam = searchParams.get('mp');
    if (!mpParam) return;
    if (mpParam === 'connected') {
      showToast('Conta Mercado Pago conectada automaticamente!', 'success');
      window.dispatchEvent(new Event('cim:admin-integrations-updated'));
      void refreshConfig();
      void loadAll();
    } else if (mpParam === 'error') {
      const reason = searchParams.get('reason') ?? 'Não foi possível concluir a autorização.';
      showToast(`Erro ao conectar Mercado Pago: ${reason}`, 'error');
    }
    setSearchParams({}, { replace: true });
  }, [searchParams]);

  async function setMainGateway(next: 'none' | 'mercadopago') {
    try {
      await apiFetch('/api/admin/gateways/active', {
        method: 'POST',
        body: JSON.stringify({ activeGateway: next }),
      });
      setActiveGateway(next);
      showToast(
        next === 'mercadopago'
          ? 'Mercado Pago definido como gateway principal do checkout!'
          : 'Checkout alterado para registro manual.',
        'success',
      );
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao alterar modo de checkout.', 'error');
    }
  }

  async function saveMercadoPago(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/admin/gateways/mercadopago', {
        method: 'PUT',
        body: JSON.stringify({
          enabled: mpEnabled,
          sandbox: mpSandbox,
          makeActive,
          credentials: {
            accessToken: mpToken,
            publicKey: mpPublicKey,
            webhookSecret: mpWebhookSecret,
          },
        }),
      });
      setMpToken('');
      setMpPublicKey('');
      setMpWebhookSecret('');
      setConfigOpen(false);
      showToast('Credenciais do Mercado Pago salvas com segurança!', 'success');
      await loadAll();
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : 'Erro ao salvar credenciais do Mercado Pago.',
        'error',
      );
    } finally {
      setSaving(false);
    }
  }

  async function testMercadoPago() {
    setTestingMp(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        accountEmail?: string;
        nickname?: string;
        siteId?: string;
      }>('/api/admin/gateways/mercadopago/test', { method: 'POST' });
      showToast(
        `Conexão Mercado Pago OK! Conta: ${res.accountEmail || res.nickname || 'Verificada'} (${res.siteId ?? 'MLB'})`,
        'success',
      );
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : 'Falha ao conectar com Mercado Pago.',
        'error',
      );
    } finally {
      setTestingMp(false);
    }
  }

  async function connectMercadoPagoOAuth() {
    setConnectingOAuth(true);
    try {
      const res = await apiFetch<{ url: string }>('/api/admin/integrations/mercadopago/auth-url');
      window.location.href = res.url;
    } catch (err) {
      showToast(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível iniciar a conexão automática com o Mercado Pago.',
        'error',
      );
      setConnectingOAuth(false);
    }
  }

  function disconnectMercadoPagoOAuth() {
    setConfirmDisconnectOpen(true);
  }

  async function confirmDisconnectMercadoPago() {
    setDisconnectingOAuth(true);
    try {
      await apiFetch('/api/admin/integrations/mercadopago/disconnect', { method: 'POST' });
      setConfirmDisconnectOpen(false);
      showToast('Mercado Pago desconectado do sistema.', 'info');
      window.dispatchEvent(new Event('cim:admin-integrations-updated'));
      await refreshConfig();
      await loadAll();
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : 'Erro ao desconectar Mercado Pago.',
        'error',
      );
    } finally {
      setDisconnectingOAuth(false);
    }
  }

  function copyWebhookUrl() {
    navigator.clipboard.writeText(productionWebhookUrl);
    setCopiedWebhook(true);
    showToast('URL do Webhook copiada!', 'success');
    setTimeout(() => setCopiedWebhook(false), 2500);
  }

  function copyRedirectUri(uri: string) {
    navigator.clipboard.writeText(uri);
    setCopiedRedirect(true);
    showToast('URL de Retorno OAuth copiada!', 'success');
    setTimeout(() => setCopiedRedirect(false), 2500);
  }

  function buildDraftCardFeeConfig(): CardFeeConfig {
    const ratesByInstallment: Record<string, number> = {};
    for (let i = 1; i <= cardMaxInstallments; i += 1) {
      const key = String(i);
      ratesByInstallment[key] = DEFAULT_CARD_FEE_RATES[key] ?? DEFAULT_CARD_FEE_RATES['6'];
    }
    return {
      passThroughEnabled: cardFeeEnabled,
      maxInstallments: cardMaxInstallments,
      interestFreeInstallments,
      ratesByInstallment,
    };
  }

  async function saveCardFees(e: React.FormEvent) {
    e.preventDefault();
    setSavingCardFees(true);
    try {
      await apiFetch('/api/admin/gateways/card-fees', {
        method: 'PUT',
        body: JSON.stringify({
          passThroughEnabled: cardFeeEnabled,
          maxInstallments: cardMaxInstallments,
          interestFreeInstallments,
        }),
      });
      await refreshConfig();
      showToast('Configuração de parcelamento no cartão salva!', 'success');
      await loadAll();
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : 'Erro ao salvar configuração do cartão.',
        'error',
      );
    } finally {
      setSavingCardFees(false);
    }
  }

  if (loading) {
    return <PageSkeleton variant="detail" />;
  }

  if (loadError && !mpGateway) {
    return (
      <Card className="space-y-3 border-[#F2CAD0] bg-[#FDF0F2]">
        <p className="text-sm font-bold text-[#942435]">Não foi possível carregar o Gateway de Pagamento</p>
        <p className="text-xs text-[#7D1E2D]">{loadError}</p>
        <div>
          <Button type="button" size="sm" onClick={() => void loadAll()}>
            Tentar novamente
          </Button>
        </div>
      </Card>
    );
  }

  const mpConfigured = Boolean(mpGateway?.configured);

  return (
    <div className="space-y-6 animate-fade-slide">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#3E0049]">
            Gateway de Pagamento
          </h1>
          <p className="mt-1 text-sm text-[#433946]">
            Recebimentos automáticos via <strong>Pix</strong> e <strong>Cartão de Crédito</strong> com
            Mercado Pago e liberação imediata na área de membros.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={activeGateway === 'mercadopago' ? 'success' : 'neutral'}>
            {activeGateway === 'mercadopago'
              ? 'Checkout: Mercado Pago Ativo'
              : 'Checkout: Registro Manual'}
          </Badge>
        </div>
      </div>

      {/* Mode Switch */}
      <Card className="border-[#DFD2E3] bg-gradient-to-br from-white via-[#FCF9FD] to-[#FAF4E8]">
        <p className="text-xs font-semibold uppercase tracking-wide text-[#594E5C]">
          Modo de cobrança no Checkout Público
        </p>
        <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => void setMainGateway('mercadopago')}
            className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3.5 text-left transition ${
              activeGateway === 'mercadopago'
                ? 'border-[#009EE3] bg-[#009EE3]/10 shadow-xs'
                : 'border-[#E6DFD6] bg-white hover:border-[#009EE3]/60'
            }`}
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#C7E5F5] bg-white shadow-xs">
                <MercadoPagoIcon size={28} />
              </div>
              <div>
                <p className="text-sm font-bold text-[#1F1722]">Mercado Pago (Recomendado)</p>
                <p className="text-xs text-[#665B69]">Pix instantâneo & Cartão de Crédito</p>
              </div>
            </div>
            {activeGateway === 'mercadopago' && (
              <CheckCircle2 className="h-5 w-5 shrink-0 text-[#007BB5]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => void setMainGateway('none')}
            className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3.5 text-left transition ${
              activeGateway === 'none'
                ? 'border-[#3E0049] bg-[#FAF6FB] shadow-xs'
                : 'border-[#E6DFD6] bg-white hover:border-[#B69BC0]'
            }`}
          >
            <div>
              <p className="text-sm font-bold text-[#1F1722]">Somente Registro Manual</p>
              <p className="text-xs text-[#665B69]">Liberação direta no painel sem gateway online</p>
            </div>
            {activeGateway === 'none' && (
              <CheckCircle2 className="h-5 w-5 shrink-0 text-[#3E0049]" />
            )}
          </button>
        </div>
      </Card>

      {/* Main Mercado Pago Elevated Card */}
      <Card className="overflow-hidden border-[#C7E5F5] p-0">
        <div className="flex flex-col gap-3 border-b border-[#E5F2FA] bg-gradient-to-r from-[#F0F9FF] via-[#F9FDFF] to-white px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#C7E5F5] bg-white shadow-xs sm:h-11 sm:w-11">
              <MercadoPagoIcon size={28} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h2 className="font-display text-xl font-semibold text-[#1F1722] sm:text-2xl">
                  Mercado Pago
                </h2>
                <Badge tone={mpConfigured ? 'success' : 'warning'}>
                  {mpConfigured ? 'Conectado' : 'Pendente'}
                </Badge>
                <Badge tone={mpSandbox ? 'warning' : 'plum'}>
                  {mpSandbox ? 'Sandbox' : 'Produção'}
                </Badge>
              </div>
              <p className="mt-0.5 text-[11px] text-[#594E5C] sm:text-xs">
                Pix automático + Cartão com liberação imediata.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              loading={testingMp}
              onClick={testMercadoPago}
              className="flex-1 sm:flex-initial"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#009EE3]" />
              Testar conexão
            </Button>
            {(mpGateway?.oauth?.connectionMode === 'oauth' || mpConfigured) && (
              <Button
                type="button"
                variant="danger"
                size="sm"
                loading={disconnectingOAuth}
                onClick={disconnectMercadoPagoOAuth}
                className="flex-1 sm:flex-initial"
              >
                <Unplug className="h-3.5 w-3.5" />
                Desconectar
              </Button>
            )}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setConfigOpen(true)}
              className="flex-1 sm:flex-initial"
            >
              <Settings2 className="h-3.5 w-3.5" />
              Avançado
            </Button>
          </div>
        </div>

        <div className="p-3.5 sm:p-4">
          {/* 1-Click Mobile OAuth Connect Card (always visible, same pattern as Google Meet) */}
          {mpGateway?.oauth?.connectionMode === 'oauth' ? (
            <div className="rounded-2xl border border-[#B8DEC9] bg-gradient-to-r from-[#F1F9F4] to-white p-3.5">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 text-[#1C6445]" />
                    <p className="text-xs font-bold text-[#154A33] sm:text-sm">
                      Conta conectada automaticamente
                    </p>
                    <Badge tone="success">OAuth</Badge>
                  </div>
                  <p className="text-[11px] text-[#2B5943] sm:text-xs">
                    Conta:{' '}
                    <strong>
                      {mpGateway.oauth.connectedAccount?.email ||
                        mpGateway.oauth.connectedAccount?.nickname ||
                        mpGateway.oauth.connectedAccount?.userId ||
                        'Autorizada'}
                    </strong>
                    {' '}• Pix, Cartão e Webhook ativos.
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  loading={connectingOAuth}
                  onClick={connectMercadoPagoOAuth}
                  className="shrink-0"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Trocar conta
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5 rounded-2xl border border-[#A8DCF5] bg-gradient-to-r from-[#EFF9FF] via-[#F7FCFF] to-white p-3.5 sm:p-4">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-0.5">
                  <p className="flex items-center gap-1.5 text-xs font-bold text-[#0F3F5C] sm:text-sm">
                    <Link2 className="h-3.5 w-3.5 text-[#009EE3]" />
                    Conectar pelo celular em 1 clique
                  </p>
                  <p className="text-[11px] leading-snug text-[#355A70] sm:text-xs">
                    Abre o Mercado Pago para autorizar sua conta e já ativa Pix, Cartão e Webhook.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="mercadopago"
                  size="md"
                  disabled={!mpGateway?.oauth?.appConfigured}
                  loading={connectingOAuth}
                  onClick={connectMercadoPagoOAuth}
                  className="w-full shrink-0 whitespace-nowrap sm:w-auto"
                >
                  <ExternalLink className="h-4 w-4" />
                  Conectar com Mercado Pago
                </Button>
              </div>

              {!mpGateway?.oauth?.appConfigured && (
                <div className="rounded-xl border border-[#F0DCAD] bg-[#FFFDF7] px-3 py-2 text-[11px] leading-relaxed text-[#7A5106]">
                  Informe <code>MERCADOPAGO_CLIENT_ID</code> e <code>MERCADOPAGO_CLIENT_SECRET</code>{' '}
                  na Vercel uma única vez para liberar este botão.
                </div>
              )}
            </div>
          )}
        </div>
      </Card>

      {/* Card Installments & Fee Pass-Through Configuration */}
      <Card className="overflow-hidden border-[#DFD2E3] p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFEAE4] bg-gradient-to-r from-[#FAF6FB] via-[#FCF9FD] to-white px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#3E0049] text-white shadow-sm">
              <CreditCard className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
                  Parcelamento & Repasse de Taxas (Cartão)
                </h2>
                <Badge tone={cardFeeEnabled ? 'success' : 'neutral'}>
                  {cardFeeEnabled
                    ? `Repasse ativo • até ${cardMaxInstallments}x${interestFreeInstallments > 0 ? ` • ${interestFreeInstallments}x sem juros` : ''}`
                    : `Sem repasse • até ${cardMaxInstallments}x`}
                </Badge>
              </div>
              <p className="mt-0.5 text-xs text-[#594E5C]">
                Calcula automaticamente o valor das parcelas e o total com juros/taxas no checkout.
                No <strong>Pix</strong> não há acréscimo.
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={saveCardFees} className="space-y-4 p-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-[#DFD2E3] bg-[#FAF6FB] px-4 py-3 text-xs font-semibold text-[#3E0049]">
              <div>
                <p className="text-sm font-bold text-[#3E0049]">Repassar taxas do cartão ao cliente</p>
                <p className="mt-0.5 text-[11px] font-normal text-[#594E5C]">
                  Aplica gross-up: <code>Total = Plano ÷ (1 - taxa)</code> para você receber o valor
                  cheio do plano.
                </p>
              </div>
              <input
                type="checkbox"
                checked={cardFeeEnabled}
                onChange={(e) => setCardFeeEnabled(e.target.checked)}
                className="h-5 w-5 shrink-0 accent-[#3E0049]"
              />
            </label>

            <div className="rounded-2xl border border-[#EFEAE4] bg-[#FAF8F5] px-4 py-3">
              <Select
                label="Máximo de parcelas no cartão"
                value={String(cardMaxInstallments)}
                onChange={(e) => {
                  const max = Number(e.target.value);
                  setCardMaxInstallments(max);
                  setInterestFreeInstallments((prev) => Math.min(prev, max));
                }}
              >
                {[1, 2, 3, 4, 5, 6, 8, 10, 12].map((n) => (
                  <option key={n} value={n}>
                    Até {n}x {n === 6 ? '(Recomendado)' : ''}
                  </option>
                ))}
              </Select>
            </div>

            {cardFeeEnabled && (
              <div className="rounded-2xl border border-[#CBE7D8] bg-[#F4FBF7] px-4 py-3 sm:col-span-2">
                <Select
                  label="Sem juros para a cliente"
                  value={String(interestFreeInstallments)}
                  onChange={(e) => setInterestFreeInstallments(Number(e.target.value))}
                >
                  <option value="0">Não oferecer (cliente paga a taxa em todas)</option>
                  {Array.from({ length: cardMaxInstallments }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {n === 1 ? 'Somente em 1x' : `De 1x até ${n}x sem juros`}
                    </option>
                  ))}
                </Select>
                <p className="mt-1.5 text-[11px] text-[#3B5A4A]">
                  Nessas parcelas a cliente paga o preço normal do plano e a taxa é descontada do valor
                  que você recebe. Acima disso, a taxa continua sendo repassada.
                </p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E6DFD6] bg-[#FAF8F5] px-3.5 py-2.5 text-xs text-[#433946]">
            <span className="flex items-center gap-1.5 font-semibold text-[#3E0049]">
              <Lock className="h-3.5 w-3.5 text-[#3E0049]" />
              Taxas oficiais do Mercado Pago (Recebimento na hora)
            </span>
            <span className="text-[11px] text-[#665B69]">
              Percentuais originais travados para evitar divergência no repasse
            </span>
          </div>

          {/* Locked official MP rates table + live simulation on R$ 1.000,00 */}
          <div className="overflow-x-auto rounded-2xl border border-[#E6DFD6]">
            <table className="w-full min-w-[520px] text-left text-xs">
              <thead className="border-b border-[#E6DFD6] bg-[#FAF8F5] text-[11px] uppercase tracking-wide text-[#594E5C]">
                <tr>
                  <th className="px-3.5 py-2.5">Parcelas</th>
                  <th className="px-3.5 py-2.5">Taxa MP (%)</th>
                  <th className="px-3.5 py-2.5">Simulação (Plano R$ 1.000,00)</th>
                  <th className="px-3.5 py-2.5 text-right">Total ao cliente</th>
                  <th className="px-3.5 py-2.5 text-right">Líquido p/ você</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFEAE4] bg-white">
                {calculateCardInstallmentTable(100_000, buildDraftCardFeeConfig()).map((sim) => {
                  const key = String(sim.installments);
                  const officialRate = DEFAULT_CARD_FEE_RATES[key] ?? DEFAULT_CARD_FEE_RATES['6'];
                  return (
                    <tr key={sim.installments}>
                      <td className="px-3.5 py-2.5 font-bold text-[#3E0049]">
                        {sim.installments}x {sim.installments === 1 ? '(à vista)' : ''}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <span className="inline-flex items-center gap-1 rounded-lg border border-[#E6DFD6] bg-[#FAF8F5] px-2.5 py-1 text-xs font-semibold text-[#3E0049]">
                          <Lock className="h-3 w-3 text-[#8B828E]" />
                          {formatPercentBr(officialRate)}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 text-[#433946]">
                        <strong>
                          {sim.installments}x de {formatCurrencyBrl(sim.installmentAmountCents)}
                        </strong>
                        {sim.passThroughApplied && (
                          <span className="ml-1.5 text-[11px] text-[#945D06]">
                            (+{formatCurrencyBrl(sim.feeCents)} • {formatPercentBr(sim.feeRatePercent)})
                          </span>
                        )}
                        {!sim.passThroughApplied && (
                          <span className="ml-1.5 text-[11px] font-semibold text-[#1C6445]">
                            sem juros
                          </span>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-bold text-[#3E0049]">
                        {formatCurrencyBrl(sim.totalAmountCents)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-semibold text-[#1C6445]">
                        {formatCurrencyBrl(sim.estimatedNetCents)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex items-start gap-2 rounded-xl border border-[#F0DCAD] bg-[#FFFDF7] p-3 text-xs leading-relaxed text-[#6B4B06]">
            <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#C98C0E]" />
            <div>
              <strong>Alinhamento com o painel do Mercado Pago:</strong> mesmo
              com parcelas sem juros aqui, mantenha a opção{' '}
              <strong>"Parcelamento sem acréscimos até {cardMaxInstallments}x"</strong> ativada em{' '}
              <em>Mercado Pago → Seu negócio → Custos</em> para que o Mercado Pago não adicione uma
              segunda camada de juros sobre a fatura da aluna.
            </div>
          </div>

          <div className="flex justify-end">
            <Button type="submit" loading={savingCardFees}>
              <Save className="h-4 w-4" />
              Salvar taxas e parcelamento
            </Button>
          </div>
        </form>
      </Card>

      {/* Elevated Configuration Modal */}
      <BottomSheet
        open={configOpen}
        onClose={() => setConfigOpen(false)}
        title="Configurar Mercado Pago & Webhook"
        subtitle="Passo a passo para ativar Pix e Cartão de Crédito"
      >
        <form onSubmit={saveMercadoPago} className="space-y-4">
          {mpGateway?.oauth?.redirectUri && (
            <div className="rounded-2xl border border-[#DFD2E3] bg-[#FAF6FB] p-4 space-y-2">
              <p className="text-xs font-bold text-[#3E0049]">
                URL de Retorno OAuth (Redirect URI — Mercado Pago Developers)
              </p>
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1 select-all truncate rounded-xl border border-[#D4C4D8] bg-white px-3 py-2 font-mono text-xs text-[#1F1722]">
                  {mpGateway.oauth.redirectUri}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => copyRedirectUri(mpGateway.oauth!.redirectUri)}
                >
                  {copiedRedirect ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedRedirect ? 'Copiada' : 'Copiar'}
                </Button>
              </div>
            </div>
          )}

          {/* Step 1: Access Token */}
          <div className="rounded-2xl border border-[#EFEAE4] bg-[#FAF8F5] p-4 space-y-3">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#3E0049] text-xs font-bold text-white">
                1
              </span>
              <p className="text-sm font-bold text-[#1F1722]">Credenciais da Aplicação</p>
            </div>

            <div className="relative">
              <Input
                label="Access Token (Produção ou Sandbox)"
                type={showSecrets.mp_token ? 'text' : 'password'}
                placeholder={
                  mpGateway?.fields.accessToken?.configured
                    ? `Configurado (${mpGateway.fields.accessToken.masked}) — digite para trocar`
                    : 'APP_USR-... ou TEST-...'
                }
                value={mpToken}
                onChange={(e) => setMpToken(e.target.value)}
                className="pr-10"
              />
              <button
                type="button"
                aria-label="Alternar visibilidade do Access Token"
                onClick={() => setShowSecrets((p) => ({ ...p, mp_token: !p.mp_token }))}
                className="absolute right-3 bottom-3 text-[#665B69] hover:text-[#3E0049]"
              >
                {showSecrets.mp_token ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>

            <Input
              label="Public Key (opcional — libera formulário de cartão no modal)"
              placeholder={
                mpGateway?.fields.publicKey?.configured
                  ? `Configurada (${mpGateway.fields.publicKey.masked}) — digite para trocar`
                  : 'APP_USR-... ou TEST-...'
              }
              value={mpPublicKey}
              onChange={(e) => setMpPublicKey(e.target.value)}
            />
          </div>

          {/* Step 2: Webhook URL & Secret */}
          <div className="rounded-2xl border border-[#DFD2E3] bg-[#FAF6FB] p-4 space-y-3">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#009EE3] text-xs font-bold text-white">
                2
              </span>
              <p className="text-sm font-bold text-[#1F1722]">Configurar Webhook no Mercado Pago</p>
            </div>

            <p className="text-xs leading-relaxed text-[#433946]">
              No painel <strong>Mercado Pago Developers → Webhooks → Configurar notificações</strong>,
              selecione o evento <strong>Pagamentos (payment)</strong> e cole esta URL exata (da nossa
              API, não do Supabase):
            </p>

            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1 select-all truncate rounded-xl border border-[#D4C4D8] bg-white px-3 py-2 font-mono text-xs text-[#1F1722]">
                {productionWebhookUrl}
              </div>
              <Button type="button" size="sm" variant="secondary" onClick={copyWebhookUrl}>
                {copiedWebhook ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedWebhook ? 'Copiado' : 'Copiar'}
              </Button>
            </div>

            <div className="relative">
              <Input
                label="Assinatura Secreta do Webhook (HMAC)"
                type={showSecrets.mp_wh ? 'text' : 'password'}
                placeholder={
                  mpGateway?.fields.webhookSecret?.configured
                    ? `Configurado (${mpGateway.fields.webhookSecret.masked}) — digite para trocar`
                    : 'Cole a chave secreta gerada após salvar a URL no Mercado Pago'
                }
                value={mpWebhookSecret}
                onChange={(e) => setMpWebhookSecret(e.target.value)}
                className="pr-10"
              />
              <button
                type="button"
                aria-label="Alternar visibilidade do Webhook Secret"
                onClick={() => setShowSecrets((p) => ({ ...p, mp_wh: !p.mp_wh }))}
                className="absolute right-3 bottom-3 text-[#665B69] hover:text-[#3E0049]"
              >
                {showSecrets.mp_wh ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {/* Step 3: Toggles */}
          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[#E6DFD6] bg-white p-3 text-xs font-medium text-[#1F1722]">
              <input
                type="checkbox"
                checked={mpEnabled}
                onChange={(e) => setMpEnabled(e.target.checked)}
                className="h-4 w-4 accent-[#3E0049]"
              />
              Gateway ativado
            </label>
            <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[#E6DFD6] bg-white p-3 text-xs font-medium text-[#1F1722]">
              <input
                type="checkbox"
                checked={mpSandbox}
                onChange={(e) => setMpSandbox(e.target.checked)}
                className="h-4 w-4 accent-[#3E0049]"
              />
              Modo Sandbox (Testes)
            </label>
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[#DFD2E3] bg-[#FAF6FB] p-3 text-xs font-semibold text-[#3E0049]">
            <input
              type="checkbox"
              checked={makeActive}
              onChange={(e) => setMakeActive(e.target.checked)}
              className="h-4 w-4 accent-[#3E0049]"
            />
            Definir Mercado Pago como gateway principal ao salvar
          </label>

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button type="button" variant="outline" loading={testingMp} onClick={testMercadoPago}>
              Testar conexão
            </Button>
            <Button type="submit" loading={saving}>
              Salvar credenciais
            </Button>
          </div>
        </form>
      </BottomSheet>

      <ConfirmDialog
        open={confirmDisconnectOpen}
        onClose={() => setConfirmDisconnectOpen(false)}
        onConfirm={confirmDisconnectMercadoPago}
        loading={disconnectingOAuth}
        title="Desconectar Mercado Pago"
        message="Deseja realmente desconectar o Mercado Pago do sistema? O checkout online será pausado até você conectar novamente."
        confirmLabel="Desconectar"
      />
    </div>
  );
}
