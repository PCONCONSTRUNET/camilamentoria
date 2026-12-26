import React, { useEffect, useLayoutEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Calendar,
  Camera,
  CheckCircle2,
  CreditCard,
  Database,
  Download,
  ExternalLink,
  LockKeyhole,
  MessageSquareQuote,
  Palette,
  Pencil,
  Plus,
  Save,
  Star,
  Trash2,
  Unlink,
  Upload,
  UserCheck,
  Video,
  X,
} from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { BottomSheet } from '../../components/ui/BottomSheet';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { PurchaseEmailTestCard } from '../../components/admin/PurchaseEmailTestCard';
import { PushDeviceControl } from '../../components/ui/PushDeviceControl';
import { GoogleMeetIcon } from '../../components/ui/BrandChannelIcon';
import { IntroVideoPlayer } from '../../components/ui/IntroVideoPlayer';
import { apiFetch, ApiError, formatDateTimeSp, type TestimonialItem } from '../../lib/api';
import { readPageValue, writePageValue } from '../../lib/pageCache';
import { uploadFileSmart } from '../../lib/r2Upload';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useConfig } from '../../context/ConfigContext';

type SettingsTab = 'geral' | 'sobre' | 'video' | 'mentorias' | 'google' | 'seguranca' | 'backups';

const TABS: Array<{
  id: SettingsTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'geral', label: 'Identidade & Contato', icon: Palette },
  { id: 'sobre', label: 'Sobre & Depoimentos', icon: UserCheck },
  { id: 'video', label: 'Vídeo na Home', icon: Video },
  { id: 'mentorias', label: 'Mentorias & Pagamentos', icon: CreditCard },
  { id: 'google', label: 'Google Meet / Agenda', icon: Calendar },
  { id: 'seguranca', label: 'Segurança & Push', icon: LockKeyhole },
  { id: 'backups', label: 'Backups', icon: Database },
];

export function AdminSettingsPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const { refreshConfig } = useConfig();
  const [searchParams] = useSearchParams();

  const [tab, setTab] = useState<SettingsTab>(() => {
    if (searchParams.get('google') || searchParams.get('integracao') === 'google') return 'google';
    if (searchParams.get('secao') === 'depoimentos') return 'sobre';
    const qTab = searchParams.get('tab');
    if (
      qTab === 'geral' ||
      qTab === 'sobre' ||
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

  const [mentorBioTitle, setMentorBioTitle] = useState('');
  const [mentorBioText, setMentorBioText] = useState('');
  const [mentorPhotoUrl, setMentorPhotoUrl] = useState('');
  const [uploadingMentorPhoto, setUploadingMentorPhoto] = useState(false);

  const [testimonials, setTestimonials] = useState<TestimonialItem[]>([]);
  const [openTestiModal, setOpenTestiModal] = useState(false);
  const [editingTesti, setEditingTesti] = useState<TestimonialItem | null>(null);
  const [tAuthorName, setTAuthorName] = useState('');
  const [tAuthorRole, setTAuthorRole] = useState('');
  const [tQuote, setTQuote] = useState('');
  const [tRating, setTRating] = useState(5);
  const [tPhotos, setTPhotos] = useState<string[]>([]);
  const [uploadingTestiPhoto, setUploadingTestiPhoto] = useState(false);
  const [tFeatured, setTFeatured] = useState(true);
  const [tSortOrder, setTSortOrder] = useState(0);
  const [savingTesti, setSavingTesti] = useState(false);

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
  const [disconnectingGoogle, setDisconnectingGoogle] = useState(false);
  const [confirmGoogleOpen, setConfirmGoogleOpen] = useState(false);
  const [confirmTestiDelete, setConfirmTestiDelete] = useState<TestimonialItem | null>(null);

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

  async function fetchAll() {
    return Promise.all([
      apiFetch<{
        settings: Record<string, unknown>;
        integrations: {
          google: NonNullable<typeof googleStatus>;
          livekitReady: boolean;
        };
      }>('/api/admin/settings'),
      apiFetch<{ backups: typeof backups }>('/api/admin/system/backups'),
      apiFetch<{ testimonials: TestimonialItem[] }>('/api/admin/testimonials'),
    ]);
  }
  type LoadedSettings = Awaited<ReturnType<typeof fetchAll>>;

  async function loadAll() {
    const loaded = await fetchAll();
    writePageValue('admin/settings', 'loaded', loaded);
    applyLoaded(loaded);
  }

  function applyLoaded([sRes, bRes, tRes]: LoadedSettings) {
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
    setMentorBioTitle(String(s.mentorBioTitle ?? ''));
    setMentorBioText(String(s.mentorBioText ?? ''));
    setMentorPhotoUrl(String(s.mentorPhotoUrl ?? ''));
    setGoogleStatus(sRes.integrations.google);
    setLivekitReady(sRes.integrations.livekitReady);
    setBackups(bRes.backups);
    setTestimonials(tRes.testimonials);
  }

  useLayoutEffect(() => {
    const cached = readPageValue<LoadedSettings>('admin/settings', 'loaded');
    if (cached) applyLoaded(cached);
  }, []);

  useEffect(() => {
    void loadAll();
    const gParam = searchParams.get('google');
    if (gParam === 'connected') {
      setTab('google');
      showToast('Conta Google conectada com sucesso!', 'success');
      window.dispatchEvent(new Event('cim:admin-integrations-updated'));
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
          mentorBioTitle,
          mentorBioText,
          mentorPhotoUrl,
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
      const res = await uploadFileSmart({
        file,
        scope: 'intro-video',
        presignEndpoint: '/api/admin/uploads/presign',
        fallbackEndpoint: '/api/admin/settings/intro-video',
        fallbackFieldName: 'video',
        confirmEndpoint: '/api/admin/settings/intro-video',
        confirmPayloadKey: 'url',
      });
      if (res.url) setIntroVideoUrl(res.url);
      await refreshConfig();
      showToast('Vídeo de apresentação enviado com sucesso!', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : (err instanceof Error ? err.message : 'Erro ao enviar vídeo.'), 'error');
    } finally {
      setUploadingVideo(false);
    }
  }

  async function handleMentorPhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingMentorPhoto(true);
    try {
      const res = await uploadFileSmart({
        file,
        scope: 'mentor-photo',
        presignEndpoint: '/api/admin/uploads/presign',
        fallbackEndpoint: '/api/admin/settings/mentor-photo',
        fallbackFieldName: 'photo',
        confirmEndpoint: '/api/admin/settings/mentor-photo',
        confirmPayloadKey: 'url',
      });
      if (res.url) setMentorPhotoUrl(res.url);
      await refreshConfig();
      showToast('Foto da mentora atualizada!', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : (err instanceof Error ? err.message : 'Erro ao enviar foto.'), 'error');
    } finally {
      setUploadingMentorPhoto(false);
      e.target.value = '';
    }
  }

  function openNewTestimonial() {
    setEditingTesti(null);
    setTAuthorName('');
    setTAuthorRole('');
    setTQuote('');
    setTRating(5);
    setTPhotos([]);
    setTFeatured(true);
    setTSortOrder(testimonials.length);
    setOpenTestiModal(true);
  }

  function openEditTestimonial(t: TestimonialItem) {
    setEditingTesti(t);
    setTAuthorName(t.author_name);
    setTAuthorRole(t.author_role);
    setTQuote(t.quote);
    setTRating(t.rating);
    setTPhotos(t.photos ?? []);
    setTFeatured(t.featured !== false);
    setTSortOrder(t.sort_order ?? 0);
    setOpenTestiModal(true);
  }

  async function handleAdminTestiPhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || tPhotos.length >= 2) return;
    setUploadingTestiPhoto(true);
    try {
      const res = await uploadFileSmart({
        file,
        scope: 'testimonial-photo',
        presignEndpoint: '/api/admin/uploads/presign',
        fallbackEndpoint: '/api/admin/upload-cover',
        fallbackFieldName: 'file',
      });
      if (res.url) {
        setTPhotos((prev) => [...prev, res.url!].slice(0, 2));
        showToast('Foto adicionada ao depoimento.', 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao enviar foto.', 'error');
    } finally {
      setUploadingTestiPhoto(false);
    }
  }

  async function handleSaveTestimonial(e: React.FormEvent) {
    e.preventDefault();
    setSavingTesti(true);
    try {
      const payload = {
        authorName: tAuthorName,
        authorRole: tAuthorRole,
        quote: tQuote,
        rating: Number(tRating),
        photos: tPhotos,
        featured: tFeatured,
        sortOrder: Number(tSortOrder) || 0,
      };
      if (editingTesti) {
        await apiFetch(`/api/admin/testimonials/${editingTesti.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        showToast('Depoimento atualizado!', 'success');
      } else {
        await apiFetch('/api/admin/testimonials', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast('Depoimento adicionado à Landing Page!', 'success');
      }
      setOpenTestiModal(false);
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao salvar depoimento.', 'error');
    } finally {
      setSavingTesti(false);
    }
  }

  function handleDeleteTestimonial(t: TestimonialItem) {
    setConfirmTestiDelete(t);
  }

  async function confirmDeleteTestimonialAction() {
    if (!confirmTestiDelete) return;
    const t = confirmTestiDelete;
    setConfirmTestiDelete(null);
    try {
      await apiFetch(`/api/admin/testimonials/${t.id}`, { method: 'DELETE' });
      showToast('Depoimento removido.', 'info');
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao remover depoimento.', 'error');
    }
  }

  async function handleTestimonialModeration(
    t: TestimonialItem,
    nextStatus: 'approved' | 'rejected',
  ) {
    try {
      await apiFetch(`/api/admin/testimonials/${t.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          authorName: t.author_name,
          authorRole: t.author_role,
          quote: t.quote,
          rating: t.rating,
          photos: t.photos ?? [],
          status: nextStatus,
          featured: nextStatus === 'approved',
          sortOrder: t.sort_order ?? 0,
        }),
      });
      showToast(
        nextStatus === 'approved'
          ? 'Depoimento aprovado e publicado na Home!'
          : 'Depoimento marcado como oculto/recusado.',
        nextStatus === 'approved' ? 'success' : 'info',
      );
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao moderar depoimento.', 'error');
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

  function disconnectGoogle() {
    setConfirmGoogleOpen(true);
  }

  async function confirmDisconnectGoogle() {
    setDisconnectingGoogle(true);
    try {
      await apiFetch('/api/admin/integrations/google/disconnect', { method: 'POST' });
      setConfirmGoogleOpen(false);
      showToast('Conta Google desconectada do sistema.', 'info');
      window.dispatchEvent(new Event('cim:admin-integrations-updated'));
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao desconectar conta Google.', 'error');
    } finally {
      setDisconnectingGoogle(false);
    }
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

        {(tab === 'geral' || tab === 'sobre' || tab === 'video' || tab === 'mentorias') && (
          <Button type="submit" form="admin-settings-form" loading={saving}>
            <Save className="h-4 w-4" />
            Salvar alterações
          </Button>
        )}
      </div>

      {/* Category Tabs */}
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:overflow-visible md:px-0">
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

      {/* Settings Form (Tabs 1, 2, 3 & 4) */}
      {(tab === 'geral' || tab === 'sobre' || tab === 'video' || tab === 'mentorias') && (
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

              <PurchaseEmailTestCard />
            </div>
          )}

          {tab === 'sobre' && (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card className="space-y-4">
                <div>
                  <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
                    Sobre a Mentora (Landing Page)
                  </h2>
                  <p className="mt-0.5 text-xs text-[#594E5C]">
                    Exibido na Home entre o Método e os Programas quando preenchido.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-4">
                  {mentorPhotoUrl ? (
                    <img
                      src={mentorPhotoUrl}
                      alt="Foto da mentora"
                      className="h-20 w-20 rounded-2xl border border-[#D4C4D8] object-cover"
                    />
                  ) : (
                    <div className="flex h-20 w-20 items-center justify-center rounded-2xl border border-dashed border-[#CBB9CE] bg-[#FAF6FB] text-[#746978]">
                      <UserCheck className="h-7 w-7" />
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl border border-[#B69BC0] bg-white px-3.5 py-2 text-xs font-semibold text-[#3E0049] shadow-xs transition hover:bg-[#F4ECF6]">
                      <Upload className="h-4 w-4" />
                      {uploadingMentorPhoto ? 'Enviando foto...' : 'Enviar foto da mentora'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/svg+xml"
                        className="hidden"
                        disabled={uploadingMentorPhoto}
                        onChange={handleMentorPhotoUpload}
                      />
                    </label>
                    {mentorPhotoUrl && (
                      <button
                        type="button"
                        onClick={() => setMentorPhotoUrl('')}
                        className="block text-xs font-semibold text-[#942435] underline"
                      >
                        Remover foto
                      </button>
                    )}
                  </div>
                </div>

                <Input
                  label="Título do bloco"
                  placeholder="Ex: Camila Machado — Mentora Integrativa"
                  value={mentorBioTitle}
                  onChange={(e) => setMentorBioTitle(e.target.value)}
                />
                <Textarea
                  label="Biografia / História da Mentora"
                  rows={5}
                  placeholder="Conte sua trajetória, abordagem e como você acompanha cada cliente..."
                  value={mentorBioText}
                  onChange={(e) => setMentorBioText(e.target.value)}
                />
              </Card>

              <Card className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
                      Depoimentos de Alunas
                    </h2>
                    <p className="mt-0.5 text-xs text-[#594E5C]">
                      Prova social exibida na Landing Page.
                    </p>
                  </div>
                  <Button type="button" size="sm" onClick={openNewTestimonial}>
                    <Plus className="h-4 w-4" />
                    Adicionar
                  </Button>
                </div>

                {testimonials.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[#D4C4D8] bg-[#FAF8F5] p-6 text-center">
                    <MessageSquareQuote className="mx-auto h-7 w-7 text-[#C98C0E]" />
                    <p className="mt-2 text-xs text-[#594E5C]">
                      Nenhum depoimento cadastrado ainda. Clique em <strong>Adicionar</strong> para
                      publicar na Home.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {testimonials.map((t) => (
                      <div
                        key={t.id}
                        className="rounded-2xl border border-[#DFD2E3] bg-[#FAF8F5] p-3.5 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-[#3E0049]">
                              {t.author_name}
                            </span>
                            {t.author_role && (
                              <span className="text-xs text-[#665B69]">• {t.author_role}</span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            {t.status === 'pending' ? (
                              <Badge tone="warning">Aguardando aprovação</Badge>
                            ) : t.status === 'rejected' ? (
                              <Badge tone="danger">Recusado</Badge>
                            ) : (
                              <Badge tone={t.featured !== false ? 'success' : 'neutral'}>
                                {t.featured !== false ? 'Na Home' : 'Oculto'}
                              </Badge>
                            )}
                            <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-[#A86F05]">
                              <Star className="h-3 w-3 fill-[#C98C0E] text-[#C98C0E]" />
                              {t.rating}
                            </span>
                          </div>
                        </div>
                        <p className="text-xs leading-relaxed text-[#433946]">“{t.quote}”</p>
                        {t.photos && t.photos.length > 0 && (
                          <div className="grid grid-cols-2 gap-2 pt-1">
                            {t.photos.map((photoUrl, idx) => (
                              <img
                                key={`${photoUrl}-${idx}`}
                                src={photoUrl}
                                alt={`Foto de ${t.author_name}`}
                                className="h-24 w-full rounded-xl border border-[#DFD2E3] object-cover"
                              />
                            ))}
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {t.status === 'pending' && (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                variant="primary"
                                onClick={() => void handleTestimonialModeration(t, 'approved')}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Aprovar e publicar
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="text-[#942435]"
                                onClick={() => void handleTestimonialModeration(t, 'rejected')}
                              >
                                Recusar
                              </Button>
                            </>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => openEditTestimonial(t)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Editar
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="ml-auto text-[#942435]"
                            onClick={() => void handleDeleteTestimonial(t)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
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
              <Button
                variant="danger"
                size="sm"
                loading={disconnectingGoogle}
                onClick={disconnectGoogle}
              >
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

      {/* Tab 5: Admin Security, Push & Password */}
      {tab === 'seguranca' && (
        <div className="max-w-xl space-y-4">
          <Card className="space-y-3">
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
                Notificações Push (OneSignal)
              </h2>
              <p className="mt-0.5 text-xs text-[#665B69]">
                Ative ou desative alertas neste aparelho para acompanhar vendas, pedidos de reembolso e depoimentos em tempo real.
              </p>
            </div>
            <PushDeviceControl userId={user?.id} role="admin" />
          </Card>

          <Card className="space-y-4">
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
        </div>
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

      {/* Testimonial Add/Edit Modal */}
      <BottomSheet
        open={openTestiModal}
        onClose={() => setOpenTestiModal(false)}
        title={editingTesti ? 'Editar Depoimento' : 'Novo Depoimento de Aluna'}
        subtitle="Será exibido na Landing Page como prova social."
      >
        <form onSubmit={handleSaveTestimonial} className="space-y-4">
          <Input
            label="Nome da aluna"
            placeholder="Ex: Ana Paula S."
            value={tAuthorName}
            onChange={(e) => setTAuthorName(e.target.value)}
            required
          />
          <Input
            label="Programa ou perfil (opcional)"
            placeholder="Ex: Mentoria ELO — 6 Sessões"
            value={tAuthorRole}
            onChange={(e) => setTAuthorRole(e.target.value)}
          />
          <Textarea
            label="Depoimento"
            rows={4}
            placeholder="Escreva o relato da aluna..."
            value={tQuote}
            onChange={(e) => setTQuote(e.target.value)}
            required
          />
          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Avaliação (estrelas)"
              value={String(tRating)}
              onChange={(e) => setTRating(Number(e.target.value))}
            >
              <option value="5">5 estrelas</option>
              <option value="4">4 estrelas</option>
              <option value="3">3 estrelas</option>
              <option value="2">2 estrelas</option>
              <option value="1">1 estrela</option>
            </Select>
            <Input
              label="Ordem"
              type="number"
              min={0}
              value={tSortOrder}
              onChange={(e) => setTSortOrder(Number(e.target.value))}
            />
          </div>
          <div className="space-y-2 rounded-2xl border border-[#E8E1D9] bg-[#FAF8F5] p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#3E0049]">
                Fotos opcionais ({tPhotos.length}/2)
              </p>
              {tPhotos.length < 2 && (
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#DFD2E3] bg-white px-2.5 py-1 text-xs font-semibold text-[#3E0049]">
                  <Camera className="h-3.5 w-3.5" />
                  {uploadingTestiPhoto ? 'Enviando...' : 'Adicionar foto'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={uploadingTestiPhoto}
                    onChange={(e) => void handleAdminTestiPhotoUpload(e)}
                  />
                </label>
              )}
            </div>
            {tPhotos.length > 0 && (
              <div className="grid grid-cols-2 gap-2">
                {tPhotos.map((url, idx) => (
                  <div key={`${url}-${idx}`} className="relative overflow-hidden rounded-xl border border-[#DFD2E3]">
                    <img src={url} alt={`Foto ${idx + 1}`} className="h-24 w-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setTPhotos((prev) => prev.filter((_, i) => i !== idx))}
                      className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/65 text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#3E0049]">
            <input
              type="checkbox"
              checked={tFeatured}
              onChange={(e) => setTFeatured(e.target.checked)}
              className="h-4 w-4 accent-[#3E0049]"
            />
            Exibir na Landing Page
          </label>
          <Button type="submit" fullWidth size="lg" loading={savingTesti}>
            {editingTesti ? 'Salvar depoimento' : 'Publicar depoimento'}
          </Button>
        </form>
      </BottomSheet>

      <ConfirmDialog
        open={confirmGoogleOpen}
        onClose={() => setConfirmGoogleOpen(false)}
        onConfirm={confirmDisconnectGoogle}
        loading={disconnectingGoogle}
        title="Desconectar Google Meet"
        message="Deseja realmente desconectar o Google Meet/Agenda? Novos agendamentos não gerarão links automáticos até você conectar novamente."
        confirmLabel="Desconectar"
      />

      <ConfirmDialog
        open={Boolean(confirmTestiDelete)}
        onClose={() => setConfirmTestiDelete(null)}
        onConfirm={confirmDeleteTestimonialAction}
        title="Remover depoimento"
        message={
          confirmTestiDelete
            ? `Remover o depoimento de "${confirmTestiDelete.author_name}" da plataforma?`
            : ''
        }
        confirmLabel="Remover"
      />
    </div>
  );
}
