import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  CreditCard,
  Database,
  Download,
  ExternalLink,
  LockKeyhole,
  Palette,
  Save,
  Unlink,
  Upload,
  Video,
} from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { GoogleMeetIcon } from '../../components/ui/BrandChannelIcon';
import { IntroVideoPlayer } from '../../components/ui/IntroVideoPlayer';
import { apiFetch, ApiError, formatDateTimeSp } from '../../lib/api';
import { useToast } from '../../context/ToastContext';
import { useConfig } from '../../context/ConfigContext';

type SettingsTab = 'geral' | 'video' | 'mentorias' | 'google' | 'seguranca' | 'backups';

const TABS: Array<{
  id: SettingsTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'geral', label: 'Identidade & Contato', icon: Palette },
  { id: 'video', label: 'Vídeo na Home', icon: Video },
  { id: 'mentorias', label: 'Mentorias & Pagamentos', icon: CreditCard },
  { id: 'google', label: 'Google Meet / Agenda', icon: Calendar },
  { id: 'seguranca', label: 'Segurança & Senha', icon: LockKeyhole },
  { id: 'backups', label: 'Backups', icon: Database },
];

export function AdminSettingsPage() {
  const { showToast } = useToast();
  const { refreshConfig } = useConfig();
  const [searchParams] = useSearchParams();

  const [tab, setTab] = useState<SettingsTab>(() => {
    if (searchParams.get('google') || searchParams.get('integracao') === 'google') return 'google';
    const qTab = searchParams.get('tab');
    if (
      qTab === 'geral' ||
      qTab === 'video' ||
      qTab === 'mentorias' ||
      qTab === 'google' ||
      qTab === 'seguranca' ||
      qTab === 'backups'
    ) {
      return qTab;
    }
    return 'geral';
  });

  const [platformName, setPlatformName] = useState('');
  const [platformTagline, setPlatformTagline] = useState('');
  const [logoVariant, setLogoVariant] = useState<'transparent' | 'solid'>('transparent');
  const [primaryColor, setPrimaryColor] = useState('#3E0049');
  const [accentColor, setAccentColor] = useState('#C98C0E');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [instagramUrl, setInstagramUrl] = useState('');
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [otherSocialUrl, setOtherSocialUrl] = useState('');
  const [attendanceHours, setAttendanceHours] = useState('');
  const [supportMessage, setSupportMessage] = useState('');
  const [joinLeadMinutes, setJoinLeadMinutes] = useState(15);
  const [reminderOffsetsText, setReminderOffsetsText] = useState('1440, 60, 15');
  const [activeGateway, setActiveGateway] = useState<'none' | 'mercadopago'>('mercadopago');
  const [termsOfUse, setTermsOfUse] = useState('');
  const [privacyPolicy, setPrivacyPolicy] = useState('');
  const [refundPolicy, setRefundPolicy] = useState('');
  const [introVideoTitle, setIntroVideoTitle] = useState('');
  const [introVideoDescription, setIntroVideoDescription] = useState('');
  const [introVideoUrl, setIntroVideoUrl] = useState('');
  const [uploadingVideo, setUploadingVideo] = useState(false);

  const [googleStatus, setGoogleStatus] = useState<{
    oauthAppConfigured: boolean;
    connected: boolean;
    googleEmail: string | null;
    lastError: string | null;
  } | null>(null);
  const [livekitReady, setLivekitReady] = useState(false);
  const [backups, setBackups] = useState<
    Array<{ filename: string; sizeBytes: number; createdAt: string }>
  >([]);
  const [saving, setSaving] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  async function handleChangeAdminPassword(e: React.FormEvent) {
    e.preventDefault();
    if (newPassword.length < 8) {
      showToast('A nova senha deve ter no mínimo 8 caracteres.', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      showToast('A confirmação da nova senha não confere.', 'error');
      return;
    }
    setSavingPassword(true);
    try {
      await apiFetch('/api/admin/settings/password', {
        method: 'PUT',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      showToast('Senha da administradora alterada com sucesso!', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao alterar senha.', 'error');
    } finally {
      setSavingPassword(false);
    }
  }

  async function loadAll() {
    const [sRes, bRes] = await Promise.all([
      apiFetch<{
        settings: Record<string, unknown>;
        integrations: {
          google: NonNullable<typeof googleStatus>;
          livekitReady: boolean;
        };
      }>('/api/admin/settings'),
      apiFetch<{ backups: typeof backups }>('/api/admin/system/backups'),
    ]);

    const s = sRes.settings;
    setPlatformName(String(s.platformName ?? ''));
    setPlatformTagline(String(s.platformTagline ?? ''));
    setLogoVariant((s.logoVariant as 'transparent' | 'solid') ?? 'transparent');
    setPrimaryColor(String(s.primaryColor ?? '#3E0049'));
    setAccentColor(String(s.accentColor ?? '#C98C0E'));
    setWhatsappNumber(String(s.whatsappNumber ?? ''));
    setContactEmail(String(s.contactEmail ?? ''));
    setInstagramUrl(String(s.instagramUrl ?? ''));
    setYoutubeUrl(String(s.youtubeUrl ?? ''));
    setOtherSocialUrl(String(s.otherSocialUrl ?? ''));
    setAttendanceHours(String(s.attendanceHours ?? ''));
    setSupportMessage(String(s.supportMessage ?? ''));
    setJoinLeadMinutes(Number(s.mentorshipJoinLeadMinutes ?? 15));
    setReminderOffsetsText(
      Array.isArray(s.reminderOffsets) ? s.reminderOffsets.join(', ') : '1440, 60, 15',
    );
    const gw = String(s.activePaymentGateway ?? 'mercadopago');
    setActiveGateway(gw === 'none' ? 'none' : 'mercadopago');
    setTermsOfUse(String(s.termsOfUse ?? ''));
    setPrivacyPolicy(String(s.privacyPolicy ?? ''));
    setRefundPolicy(String(s.refundPolicy ?? ''));
    setIntroVideoTitle(String(s.introVideoTitle ?? ''));
    setIntroVideoDescription(String(s.introVideoDescription ?? ''));
    setIntroVideoUrl(String(s.introVideoUrl ?? ''));
    setGoogleStatus(sRes.integrations.google);
    setLivekitReady(sRes.integrations.livekitReady);
    setBackups(bRes.backups);
  }

  useEffect(() => {
    void loadAll();
    const gParam = searchParams.get('google');
    if (gParam === 'connected') {
      setTab('google');
      showToast('Conta Google conectada com sucesso!', 'success');
    } else if (gParam === 'error') {
      setTab('google');
      showToast(`Erro OAuth Google: ${searchParams.get('reason') ?? 'falha'}`, 'error');
    }
  }, [searchParams]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const reminderOffsets = reminderOffsetsText
        .split(',')
        .map((n) => Number(n.trim()))
        .filter((n) => Number.isInteger(n) && n > 0);

      await apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          platformName,
          platformTagline,
          logoVariant,
          primaryColor,
          accentColor,
          whatsappNumber,
          contactEmail,
          instagramUrl,
          youtubeUrl,
          otherSocialUrl,
          attendanceHours,
          supportMessage,
          mentorshipJoinLeadMinutes: Number(joinLeadMinutes),
          reminderOffsets: reminderOffsets.length ? reminderOffsets : [1440, 60, 15],
          activePaymentGateway: activeGateway,
          termsOfUse,
          privacyPolicy,
          refundPolicy,
          introVideoTitle,
          introVideoDescription,
          introVideoUrl,
        }),
      });
      await refreshConfig();
      showToast('Configurações salvas com sucesso.', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao salvar.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleIntroVideoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingVideo(true);
    try {
      const fd = new FormData();
      fd.append('video', file);
      const res = await apiFetch<{ url: string }>('/api/admin/settings/intro-video', {
        method: 'POST',
        body: fd,
      });
      setIntroVideoUrl(res.url);
      await refreshConfig();
      showToast('Vídeo de apresentação enviado com sucesso!', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao enviar vídeo.', 'error');
    } finally {
      setUploadingVideo(false);
    }
  }

  async function connectGoogle() {
    try {
      const res = await apiFetch<{ url: string }>('/api/admin/integrations/google/auth-url');
      window.location.href = res.url;
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Configure GOOGLE_CLIENT_ID no .env.', 'error');
    }
  }

  async function disconnectGoogle() {
    await apiFetch('/api/admin/integrations/google/disconnect', { method: 'POST' });
    showToast('Conta Google desconectada.', 'info');
    await loadAll();
  }

  async function createBackupNow() {
    await apiFetch('/api/admin/system/backups', { method: 'POST' });
    showToast('Backup criado com sucesso!', 'success');
    await loadAll();
  }

  return (
    <div className="space-y-5 animate-fade-slide">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#3E0049]">
            Configurações
          </h1>
          <p className="text-sm text-[#665B69]">
            Organizadas por categoria para acesso rápido no celular e no computador.
          </p>
        </div>

        {(tab === 'geral' || tab === 'video' || tab === 'mentorias') && (
          <Button type="submit" form="admin-settings-form" loading={saving}>
            <Save className="h-4 w-4" />
            Salvar alterações
          </Button>
        )}
      </div>

      {/* Category Tabs */}
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:grid md:grid-cols-5 md:overflow-visible md:px-0">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`flex min-h-[46px] shrink-0 items-center justify-center gap-2 rounded-xl border-[1.5px] px-4 text-xs font-semibold transition md:text-sm ${
                active
                  ? 'border-[#3E0049] bg-[#3E0049] text-white shadow-sm'
                  : 'border-[#D4C4D8] bg-white text-[#564D58] hover:border-[#3E0049] hover:text-[#3E0049]'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="whitespace-nowrap">{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Settings Form (Tabs 1, 2 & 3) */}
      {(tab === 'geral' || tab === 'video' || tab === 'mentorias') && (
        <form id="admin-settings-form" onSubmit={handleSave} className="space-y-5">
          {tab === 'geral' && (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card className="space-y-4">
                <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
                  Identidade da Plataforma
                </h2>
                <Input
                  label="Nome da plataforma"
                  value={platformName}
                  onChange={(e) => setPlatformName(e.target.value)}
                  required
                />
                <Input
                  label="Subtítulo / Identidade"
                  value={platformTagline}
                  onChange={(e) => setPlatformTagline(e.target.value)}
                  required
                />
                <Select
                  label="Variante da logomarca"
                  value={logoVariant}
                  onChange={(e) => setLogoVariant(e.target.value as 'transparent' | 'solid')}
                >
                  <option value="transparent">Sem fundo (padrão editorial)</option>
                  <option value="solid">Com fundo (cartão branco)</option>
                </Select>
                <div className="grid grid-cols-2 gap-3">
                  <Input
                    label="Cor primária"
                    type="color"
                    value={primaryColor}
                    onChange={(e) => setPrimaryColor(e.target.value)}
                  />
                  <Input
                    label="Cor destaque"
                    type="color"
                    value={accentColor}
                    onChange={(e) => setAccentColor(e.target.value)}
                  />
                </div>
              </Card>

              <Card className="space-y-4">
                <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
                  Canais de Contato
                </h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input
                    label="WhatsApp (com DDI, ex: 5511999990000)"
                    value={whatsappNumber}
                    onChange={(e) => setWhatsappNumber(e.target.value)}
                  />
                  <Input
                    label="E-mail de suporte"
                    type="email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                  />
                  <Input
                    label="Instagram URL"
                    value={instagramUrl}
                    onChange={(e) => setInstagramUrl(e.target.value)}
                  />
                  <Input
                    label="YouTube URL"
                    value={youtubeUrl}
                    onChange={(e) => setYoutubeUrl(e.target.value)}
                  />
                </div>
                <Input
                  label="Horários de atendimento (área de membros)"
                  value={attendanceHours}
                  onChange={(e) => setAttendanceHours(e.target.value)}
                />
                <Textarea
                  label="Mensagem de acolhimento no suporte"
                  rows={2}
                  value={supportMessage}
                  onChange={(e) => setSupportMessage(e.target.value)}
                />
              </Card>
            </div>
          )}

          {tab === 'video' && (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card className="space-y-4">
                <div>
                  <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
                    Vídeo de Apresentação da Landing Page
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-[#594E5C]">
                    Este vídeo aparece em destaque logo na entrada da página inicial para apresentar
                    Camila Machado e explicar o método aos visitantes.
                  </p>
                </div>

                <Input
                  label="Título da seção na Landing Page"
                  placeholder="Conheça Camila Machado e a Mentoria"
                  value={introVideoTitle}
                  onChange={(e) => setIntroVideoTitle(e.target.value)}
                />
                <Textarea
                  label="Descrição breve abaixo do título"
                  rows={2}
                  placeholder="Assista à apresentação rápida para entender como funciona o acompanhamento individual."
                  value={introVideoDescription}
                  onChange={(e) => setIntroVideoDescription(e.target.value)}
                />
                <Input
                  label="Link do vídeo (YouTube, Vimeo ou MP4)"
                  placeholder="https://www.youtube.com/watch?v=... ou arquivo enviado abaixo"
                  value={introVideoUrl}
                  onChange={(e) => setIntroVideoUrl(e.target.value)}
                />

                <div className="space-y-2 rounded-2xl border border-[#DFCFE4] bg-[#FAF6FB] p-4">
                  <label className="block text-xs font-semibold uppercase tracking-wide text-[#3E0049]">
                    Ou envie um vídeo do computador / celular (MP4 / WebM)
                  </label>
                  <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-[#B69BC0] bg-white px-4 py-2 text-xs font-semibold text-[#3E0049] shadow-xs transition hover:bg-[#F4ECF6]">
                    <Upload className="h-4 w-4" />
                    {uploadingVideo ? 'Enviando vídeo...' : 'Selecionar arquivo de vídeo'}
                    <input
                      type="file"
                      accept="video/mp4,video/webm,video/quicktime"
                      className="hidden"
                      disabled={uploadingVideo}
                      onChange={handleIntroVideoUpload}
                    />
                  </label>
                  {introVideoUrl && (
                    <button
                      type="button"
                      onClick={() => setIntroVideoUrl('')}
                      className="ml-3 text-xs font-semibold text-[#942435] underline"
                    >
                      Remover vídeo
                    </button>
                  )}
                </div>
              </Card>

              <Card className="space-y-3">
                <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
                  Pré-visualização na Home
                </h2>
                <IntroVideoPlayer
                  url={introVideoUrl}
                  title={introVideoTitle || 'Apresentação Camila Machado Mentoria'}
                />
              </Card>
            </div>
          )}

          {tab === 'mentorias' && (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card className="space-y-4">
                <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
                  Regras das Mentorias
                </h2>
                <Input
                  label="Antecedência para liberar botão de entrar (minutos)"
                  type="number"
                  min={1}
                  max={120}
                  value={joinLeadMinutes}
                  onChange={(e) => setJoinLeadMinutes(Number(e.target.value))}
                />
                <Input
                  label="Lembretes automáticos (minutos antes, separados por vírgula)"
                  value={reminderOffsetsText}
                  onChange={(e) => setReminderOffsetsText(e.target.value)}
                  hint="Ex.: 1440 (24h), 60 (1h), 15 (15min)"
                />
                <div className="rounded-xl border border-[#E6DFD6] bg-[#FAF8F5] p-3 text-xs text-[#665B69]">
                  LiveKit Self-Hosted (Etapa 2):{' '}
                  <strong>
                    {livekitReady
                      ? 'Variáveis configuradas'
                      : 'Reservado na arquitetura (Google Meet ativo)'}
                  </strong>
                </div>
              </Card>

              <Card className="space-y-4">
                <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
                  Gateway de Pagamento (Mercado Pago)
                </h2>
                <Select
                  label="Modo de processamento"
                  value={activeGateway}
                  onChange={(e) => setActiveGateway(e.target.value as typeof activeGateway)}
                >
                  <option value="mercadopago">Mercado Pago (Pix e Cartão de Crédito)</option>
                  <option value="none">Somente registro manual / sandbox dev</option>
                </Select>
                <div className="rounded-xl border border-[#E6DFD6] bg-[#FAF8F5] p-3.5 text-xs leading-relaxed text-[#564D58]">
                  As páginas públicas de{' '}
                  <Link to="/termos" target="_blank" className="font-semibold text-[#3E0049] underline">
                    Termos de Uso
                  </Link>
                  ,{' '}
                  <Link to="/privacidade" target="_blank" className="font-semibold text-[#3E0049] underline">
                    Privacidade (LGPD)
                  </Link>{' '}
                  e{' '}
                  <Link to="/reembolso" target="_blank" className="font-semibold text-[#3E0049] underline">
                    Reembolso (7 dias)
                  </Link>{' '}
                  já estão ativas e publicadas na plataforma.
                </div>
              </Card>
            </div>
          )}

          <div className="flex justify-end">
            <Button type="submit" size="lg" loading={saving} className="w-full sm:w-auto">
              <Save className="h-4 w-4" />
              Salvar alterações
            </Button>
          </div>
        </form>
      )}

      {/* Tab 3: Google Calendar & Meet */}
      {tab === 'google' && (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#E8E1D9] bg-white shadow-xs">
                <GoogleMeetIcon size={26} />
              </div>
              <div>
                <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
                  Integração Google Calendar & Google Meet
                </h2>
                <p className="mt-0.5 text-xs text-[#665B69]">
                  OAuth 2.0 oficial para geração automática de links Google Meet em mentorias.
                </p>
              </div>
            </div>
            {googleStatus?.connected ? (
              <Badge tone="success">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Conectado ({googleStatus.googleEmail || 'Conta Google'})
              </Badge>
            ) : (
              <Badge tone="warning">
                <AlertTriangle className="h-3.5 w-3.5" />
                Não conectado
              </Badge>
            )}
          </div>

          {!googleStatus?.oauthAppConfigured && (
            <div className="rounded-xl border border-[#F0DCAD] bg-[#FBF4E3] p-3.5 text-xs leading-relaxed text-[#7A5106]">
              Credenciais OAuth do servidor (`GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`) ainda não
              foram informadas no arquivo `.env`. Enquanto isso, você pode inserir links manualmente ao
              agendar.
            </div>
          )}

          {googleStatus?.lastError && (
            <div className="rounded-xl border border-[#F2CAD0] bg-[#FDF0F2] p-3 text-xs text-[#942435]">
              {googleStatus.lastError}
            </div>
          )}

          <div className="flex flex-wrap gap-2.5">
            {googleStatus?.connected ? (
              <Button variant="outline" size="sm" onClick={disconnectGoogle}>
                <Unlink className="h-4 w-4" />
                Desconectar conta Google
              </Button>
            ) : (
              <Button
                size="sm"
                onClick={connectGoogle}
                disabled={!googleStatus?.oauthAppConfigured}
              >
                <ExternalLink className="h-4 w-4" />
                Conectar conta Google
              </Button>
            )}
          </div>
        </Card>
      )}

      {/* Tab 5: Admin Security & Password */}
      {tab === 'seguranca' && (
        <Card className="max-w-xl space-y-4">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
              Alterar Senha da Administradora
            </h2>
            <p className="mt-0.5 text-xs text-[#665B69]">
              Substitua a senha inicial da conta administrativa com segurança. Sessões antigas em
              outros dispositivos serão encerradas automaticamente.
            </p>
          </div>
          <form onSubmit={handleChangeAdminPassword} className="space-y-3.5">
            <Input
              label="Senha atual"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
            />
            <Input
              label="Nova senha (mínimo 8 caracteres)"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
            <Input
              label="Confirmar nova senha"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />
            <div className="flex justify-end pt-1">
              <Button type="submit" loading={savingPassword}>
                <LockKeyhole className="h-4 w-4" />
                Atualizar senha administrativa
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Tab 6: Backups */}
      {tab === 'backups' && (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
                Backups do Banco de Dados
              </h2>
              <p className="text-xs text-[#665B69]">
                Gere e baixe cópias íntegras dos dados da plataforma a qualquer momento.
              </p>
            </div>
            <Button size="sm" variant="primary" onClick={createBackupNow}>
              <Database className="h-4 w-4" />
              Gerar backup agora
            </Button>
          </div>
          {backups.length === 0 ? (
            <p className="text-sm text-[#665B69]">Nenhum backup salvo ainda.</p>
          ) : (
            <div className="space-y-2">
              {backups.map((b) => (
                <div
                  key={b.filename}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[#E6DFD6] bg-[#FAF8F5] px-3.5 py-2.5 text-xs"
                >
                  <span className="truncate font-medium text-[#1F1722]">
                    {b.filename} ({Math.round(b.sizeBytes / 1024)} KB) •{' '}
                    {formatDateTimeSp(b.createdAt).full}
                  </span>
                  <a
                    href={`/api/admin/system/backups/${encodeURIComponent(b.filename)}`}
                    className="inline-flex shrink-0 items-center gap-1 font-semibold text-[#3E0049] hover:underline"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Baixar
                  </a>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
