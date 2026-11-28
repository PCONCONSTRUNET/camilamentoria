import React, { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, ShieldCheck, Wallet } from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { apiFetch, ApiError } from '../../lib/api';
import { useToast } from '../../context/ToastContext';

interface GatewayItem {
  name: 'mercadopago' | 'efi' | 'stripe';
  label: string;
  configured: boolean;
  mode: string;
  supportedMethods: string[];
  missingEnvVars: string[];
  enabled: boolean;
  sandbox: boolean;
  fields: Record<string, { configured: boolean; masked: string }>;
}

const GATEWAY_FIELD_META: Record<
  GatewayItem['name'],
  {
    description: string;
    inputs: Array<{ key: string; label: string; placeholder: string }>;
  }
> = {
  mercadopago: {
    description: 'Receba via Pix instantâneo e Cartão de Crédito com retorno automático por webhook.',
    inputs: [
      {
        key: 'accessToken',
        label: 'Access Token (MERCADOPAGO_ACCESS_TOKEN)',
        placeholder: 'APP_USR-... ou TEST-...',
      },
      {
        key: 'webhookSecret',
        label: 'Webhook Secret (MERCADOPAGO_WEBHOOK_SECRET)',
        placeholder: 'Chave de assinatura do webhook',
      },
    ],
  },
  efi: {
    description: 'Receba via Pix direto e Cartão com baixa automática e ambiente Sandbox/Produção.',
    inputs: [
      { key: 'clientId', label: 'Client ID (EFI_CLIENT_ID)', placeholder: 'Client_Id_...' },
      {
        key: 'clientSecret',
        label: 'Client Secret (EFI_CLIENT_SECRET)',
        placeholder: 'Client_Secret_...',
      },
      { key: 'pixKey', label: 'Chave Pix (EFI_PIX_KEY)', placeholder: 'CPF, CNPJ, E-mail ou Aleatória' },
      {
        key: 'webhookHmacSecret',
        label: 'Webhook HMAC Secret (EFI_WEBHOOK_HMAC_SECRET)',
        placeholder: 'Opcional para validar webhooks',
      },
    ],
  },
  stripe: {
    description: 'Processamento global de Cartão de Crédito com Checkout hospedado e webhooks.',
    inputs: [
      { key: 'secretKey', label: 'Secret Key (STRIPE_SECRET_KEY)', placeholder: 'sk_live_... ou sk_test_...' },
      {
        key: 'webhookSecret',
        label: 'Webhook Secret (STRIPE_WEBHOOK_SECRET)',
        placeholder: 'whsec_...',
      },
    ],
  },
};

export function AdminGatewaysPage() {
  const { showToast } = useToast();
  const [activeGateway, setActiveGateway] = useState<'none' | 'mercadopago' | 'efi' | 'stripe'>('none');
  const [gateways, setGateways] = useState<GatewayItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingProvider, setSavingProvider] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<
    Record<
      string,
      { enabled: boolean; sandbox: boolean; makeActive: boolean; credentials: Record<string, string> }
    >
  >({});

  async function loadAll() {
    setLoading(true);
    try {
      const res = await apiFetch<{
        activeGateway: 'none' | 'mercadopago' | 'efi' | 'stripe';
        gateways: GatewayItem[];
      }>('/api/admin/gateways');
      setActiveGateway(res.activeGateway);
      setGateways(res.gateways);
      const nextDrafts: typeof drafts = {};
      for (const gw of res.gateways) {
        nextDrafts[gw.name] = {
          enabled: gw.enabled,
          sandbox: gw.sandbox,
          makeActive: res.activeGateway === gw.name,
          credentials: {},
        };
      }
      setDrafts(nextDrafts);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function handleSelectActive(next: 'none' | 'mercadopago' | 'efi' | 'stripe') {
    setSavingProvider('active');
    try {
      await apiFetch('/api/admin/gateways/active', {
        method: 'POST',
        body: JSON.stringify({ activeGateway: next }),
      });
      showToast(
        next === 'none'
          ? 'Checkout automático desativado (modo manual).'
          : `Gateway principal definido para ${next.toUpperCase()}.`,
        'success',
      );
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao atualizar gateway ativo.', 'error');
    } finally {
      setSavingProvider(null);
    }
  }

  async function handleSaveGateway(gw: GatewayItem) {
    const draft = drafts[gw.name];
    if (!draft) return;
    setSavingProvider(gw.name);
    try {
      await apiFetch(`/api/admin/gateways/${gw.name}`, {
        method: 'PUT',
        body: JSON.stringify({
          enabled: draft.enabled,
          sandbox: draft.sandbox,
          makeActive: draft.makeActive,
          credentials: draft.credentials,
        }),
      });
      showToast(`Configurações do gateway ${gw.label} salvas com criptografia.`, 'success');
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao salvar credenciais.', 'error');
    } finally {
      setSavingProvider(null);
    }
  }

  return (
    <div className="space-y-5 animate-fade-slide">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#3E0049]">
            Gateways de Pagamento
          </h1>
          <p className="text-sm text-[#433946]">
            Ative, desative e preencha com segurança as chaves de API dos provedores usados no Checkout
            (Pix e Cartão).
          </p>
        </div>
        <Badge tone="plum">
          <ShieldCheck className="mr-1 inline h-3.5 w-3.5" />
          Chaves criptografadas em repouso (AES-256)
        </Badge>
      </div>

      {/* Primary Checkout Selector */}
      <Card className="space-y-3 border-[#DFD2E3] bg-[#FAF6FB]">
        <div className="flex items-center gap-2">
          <Wallet className="h-5 w-5 text-[#3E0049]" />
          <div>
            <h2 className="text-base font-semibold text-[#3E0049]">
              Gateway Principal no Checkout
            </h2>
            <p className="text-xs text-[#594E5C]">
              Escolha qual gateway processará automaticamente os novos pedidos via links diretos e Landing
              Page.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(
            [
              { key: 'mercadopago', label: 'Mercado Pago' },
              { key: 'efi', label: 'Efí Bank' },
              { key: 'stripe', label: 'Stripe' },
              { key: 'none', label: 'Desativado / Manual' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.key}
              type="button"
              disabled={savingProvider === 'active'}
              onClick={() => void handleSelectActive(opt.key)}
              className={`flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition ${
                activeGateway === opt.key
                  ? 'border-[#3E0049] bg-[#3E0049] text-white'
                  : 'border-[#DDD3C8] bg-white text-[#433946] hover:bg-[#FAF8F5]'
              }`}
            >
              {activeGateway === opt.key && <CheckCircle2 className="h-3.5 w-3.5" />}
              {opt.label}
            </button>
          ))}
        </div>
      </Card>

      {loading ? (
        <div className="h-56 animate-pulse rounded-2xl border border-[#E8E1D9] bg-white" />
      ) : (
        <div className="space-y-4">
          {gateways.map((gw) => {
            const meta = GATEWAY_FIELD_META[gw.name];
            const draft = drafts[gw.name] ?? {
              enabled: gw.enabled,
              sandbox: gw.sandbox,
              makeActive: activeGateway === gw.name,
              credentials: {},
            };
            const isPrimary = activeGateway === gw.name;

            return (
              <Card key={gw.name} className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EFEAE4] pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-2xl font-semibold text-[#3E0049]">{gw.label}</h3>
                      {isPrimary && <Badge tone="plum">Principal no Checkout</Badge>}
                      <Badge tone={gw.configured ? 'success' : 'warning'}>
                        {gw.configured ? `Configurado (${gw.mode})` : 'Chaves pendentes'}
                      </Badge>
                      <Badge tone={draft.enabled ? 'success' : 'neutral'}>
                        {draft.enabled ? 'Ativado' : 'Desativado'}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-[#594E5C]">{meta.description}</p>
                  </div>

                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#DDD3C8] bg-[#FAF8F5] px-3 py-2 text-xs font-semibold text-[#3E0049]">
                    <input
                      type="checkbox"
                      checked={draft.enabled}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [gw.name]: { ...draft, enabled: e.target.checked },
                        }))
                      }
                      className="h-4 w-4 accent-[#3E0049]"
                    />
                    Gateway ativado
                  </label>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  {meta.inputs.map((field) => {
                    const current = gw.fields[field.key];
                    return (
                      <Input
                        key={field.key}
                        label={field.label}
                        type="password"
                        autoComplete="new-password"
                        placeholder={
                          current?.configured
                            ? `Salva (${current.masked}) — digite para alterar`
                            : field.placeholder
                        }
                        value={draft.credentials[field.key] ?? ''}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [gw.name]: {
                              ...draft,
                              credentials: {
                                ...draft.credentials,
                                [field.key]: e.target.value,
                              },
                            },
                          }))
                        }
                      />
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EFEAE4] pt-3">
                  <div className="flex flex-wrap items-center gap-4 text-xs">
                    <label className="flex items-center gap-2 font-medium text-[#433946]">
                      <input
                        type="checkbox"
                        checked={draft.sandbox}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [gw.name]: { ...draft, sandbox: e.target.checked },
                          }))
                        }
                        className="h-4 w-4 accent-[#3E0049]"
                      />
                      Modo Sandbox / Testes
                    </label>
                    <label className="flex items-center gap-2 font-medium text-[#3E0049]">
                      <input
                        type="checkbox"
                        checked={draft.makeActive}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [gw.name]: { ...draft, makeActive: e.target.checked },
                          }))
                        }
                        className="h-4 w-4 accent-[#3E0049]"
                      />
                      Definir como gateway principal ao salvar
                    </label>
                  </div>

                  <Button
                    size="sm"
                    loading={savingProvider === gw.name}
                    onClick={() => void handleSaveGateway(gw)}
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    Salvar chaves de {gw.name === 'mercadopago' ? 'Mercado Pago' : gw.name === 'efi' ? 'Efí Bank' : 'Stripe'}
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
