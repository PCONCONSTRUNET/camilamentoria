import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  HelpCircle,
  KeyRound,
  Settings2,
  ShieldCheck,
  Sparkles,
  Webhook,
} from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { BottomSheet } from '../../components/ui/BottomSheet';
import { apiFetch, ApiError } from '../../lib/api';
import { useToast } from '../../context/ToastContext';

interface GatewayFieldStatus {
  configured: boolean;
  masked: string;
}

interface GatewayItem {
  name: 'mercadopago' | 'efi' | 'stripe';
  label: string;
  configured: boolean;
  enabled: boolean;
  sandbox: boolean;
  mode: string;
  fields: Record<string, GatewayFieldStatus>;
}

export function AdminGatewaysPage() {
  const { showToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [activeGateway, setActiveGateway] = useState<'none' | 'mercadopago' | 'efi' | 'stripe'>(
    'mercadopago',
  );
  const [productionWebhookUrl, setProductionWebhookUrl] = useState(
    'https://camilamentoria.vercel.app/api/webhooks/mercadopago',
  );
  const [mpGateway, setMpGateway] = useState<GatewayItem | null>(null);

  // Modal state for Mercado Pago config
  const [configOpen, setConfigOpen] = useState(false);
  const [mpToken, setMpToken] = useState('');
  const [mpPublicKey, setMpPublicKey] = useState('');
  const [mpWebhookSecret, setMpWebhookSecret] = useState('');
  const [mpEnabled, setMpEnabled] = useState(true);
  const [mpSandbox, setMpSandbox] = useState(true);
  const [makeActive, setMakeActive] = useState(true);
  const [showSecrets, setShowSecrets] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [testingMp, setTestingMp] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  async function loadAll() {
    if (!mpGateway) setLoading(true);
    try {
      const res = await apiFetch<{
        activeGateway: 'none' | 'mercadopago' | 'efi' | 'stripe';
        productionWebhookUrl?: string;
        gateways: GatewayItem[];
      }>('/api/admin/gateways');

      setActiveGateway(res.activeGateway);
      if (res.productionWebhookUrl) {
        setProductionWebhookUrl(res.productionWebhookUrl);
      }

      const mp = res.gateways.find((g) => g.name === 'mercadopago') ?? null;
      setMpGateway(mp);
      if (mp) {
        setMpEnabled(mp.enabled);
        setMpSandbox(mp.sandbox);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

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

  function copyWebhookUrl() {
    navigator.clipboard.writeText(productionWebhookUrl);
    setCopiedWebhook(true);
    showToast('URL do Webhook copiada!', 'success');
    setTimeout(() => setCopiedWebhook(false), 2500);
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-32 animate-pulse rounded-2xl border border-[#E8E1D9] bg-white" />
        <div className="h-56 animate-pulse rounded-2xl border border-[#E8E1D9] bg-white" />
      </div>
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
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#009EE3] text-xs font-extrabold text-white">
                MP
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
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5F2FA] bg-gradient-to-r from-[#F0F9FF] via-[#F9FDFF] to-white px-5 py-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#009EE3] text-sm font-extrabold text-white shadow-sm">
              MP
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-2xl font-semibold text-[#1F1722]">Mercado Pago</h2>
                <Badge tone={mpConfigured ? 'success' : 'warning'}>
                  {mpConfigured ? 'Credenciais configuradas' : 'Pendente de chaves'}
                </Badge>
                <Badge tone={mpSandbox ? 'warning' : 'plum'}>
                  {mpSandbox ? 'Ambiente Sandbox' : 'Ambiente Produção'}
                </Badge>
              </div>
              <p className="mt-0.5 text-xs text-[#594E5C]">
                QR Code Pix dinâmico + Checkout de Cartão com baixa automática por Webhook HMAC.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              loading={testingMp}
              onClick={testMercadoPago}
            >
              <Sparkles className="h-4 w-4 text-[#009EE3]" />
              Testar conexão
            </Button>
            <Button type="button" size="sm" onClick={() => setConfigOpen(true)}>
              <Settings2 className="h-4 w-4" />
              Configurar Credenciais & Webhook
            </Button>
          </div>
        </div>

        <div className="space-y-4 p-5">
          {/* Quick Status Grid */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-[#EFEAE4] bg-[#FAF8F5] p-3.5">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#594E5C]">
                <KeyRound className="h-3.5 w-3.5 text-[#3E0049]" />
                Access Token (MERCADOPAGO_ACCESS_TOKEN)
              </p>
              <p className="mt-1 font-mono text-xs font-semibold text-[#1F1722]">
                {mpGateway?.fields.accessToken?.configured
                  ? mpGateway.fields.accessToken.masked
                  : 'Não informado ainda'}
              </p>
            </div>
            <div className="rounded-2xl border border-[#EFEAE4] bg-[#FAF8F5] p-3.5">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#594E5C]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#1C6445]" />
                Assinatura Secreta do Webhook
              </p>
              <p className="mt-1 font-mono text-xs font-semibold text-[#1F1722]">
                {mpGateway?.fields.webhookSecret?.configured
                  ? mpGateway.fields.webhookSecret.masked
                  : 'Não informada ainda'}
              </p>
            </div>
          </div>

          {/* Copyable Webhook URL Box right on the card */}
          <div className="rounded-2xl border border-[#DFD2E3] bg-[#FAF6FB] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#3E0049]">
                <Webhook className="h-4 w-4 text-[#009EE3]" />
                URL do Webhook para colar no painel do Mercado Pago
              </p>
              <Button type="button" size="sm" variant="secondary" onClick={copyWebhookUrl}>
                {copiedWebhook ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedWebhook ? 'Copiada!' : 'Copiar URL'}
              </Button>
            </div>
            <div className="mt-2 select-all break-all rounded-xl border border-[#D4C4D8] bg-white px-3.5 py-2.5 font-mono text-xs font-semibold text-[#1F1722]">
              {productionWebhookUrl}
            </div>

            <div className="mt-3 flex items-start gap-2 rounded-xl border border-[#F0DCAD] bg-[#FFFDF7] p-3 text-xs leading-relaxed text-[#6B4B06]">
              <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#C98C0E]" />
              <div>
                <strong>Atenção — NÃO é a URL do Supabase:</strong> o Webhook do Mercado Pago
                sempre aponta para o servidor da nossa plataforma (<code>/api/webhooks/mercadopago</code>
                ). Nosso backend recebe o aviso do Mercado Pago, valida a assinatura de segurança e
                grava a liberação do cliente no Supabase automaticamente.
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* Elevated Configuration Modal */}
      <BottomSheet
        open={configOpen}
        onClose={() => setConfigOpen(false)}
        title="Configurar Mercado Pago & Webhook"
        subtitle="Passo a passo para ativar Pix e Cartão de Crédito"
      >
        <form onSubmit={saveMercadoPago} className="space-y-4">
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
    </div>
  );
}
