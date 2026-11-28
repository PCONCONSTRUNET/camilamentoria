import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Award,
  BellRing,
  Camera,
  CheckCircle2,
  CreditCard,
  Download,
  Eye,
  LogOut,
  Package,
  Shield,
} from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { PaymentMethodIcon } from '../../components/ui/PaymentMethodIcon';
import { CertificatePreviewModal } from '../../components/certificates/CertificatePreviewModal';
import {
  downloadCertificatePdf,
  type CertificateRenderInput,
} from '../../lib/certificateGenerator';
import {
  apiFetch,
  ApiError,
  formatCurrencyBrl,
  formatDateTimeSp,
  formatPhoneBrMask,
  urlBase64ToUint8Array,
} from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useConfig } from '../../context/ConfigContext';
import { useToast } from '../../context/ToastContext';

interface ProfileData {
  user: {
    id: string;
    fullName: string;
    email: string;
    phone: string;
    avatarUrl: string | null;
    status: string;
  };
  enrollments: Array<{
    id: string;
    product_name: string;
    status: string;
    expires_at: string | null;
    granted_at: string;
  }>;
  payments: Array<{
    id: string;
    product_name: string;
    amount_cents: number;
    gateway: string;
    payment_method: string;
    status: string;
    created_at: string;
  }>;
  sessionsProgress?: {
    completed: number;
    scheduled: number;
    requiredForCertificate: number;
    eligible: boolean;
  };
  certificates?: Array<{
    id: string;
    certificate_code: string;
    participant_name: string;
    program_name: string;
    workload_hours: number;
    completion_date: string;
    issued_at: string;
  }>;
}

const PAY_STATUS_LABEL: Record<string, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }> = {
  approved: { label: 'Aprovado', tone: 'success' },
  pending: { label: 'Pendente', tone: 'warning' },
  refused: { label: 'Recusado', tone: 'danger' },
  refunded: { label: 'Reembolsado', tone: 'neutral' },
  canceled: { label: 'Cancelado', tone: 'neutral' },
};

export function MemberProfilePage() {
  const { refreshUser, logout } = useAuth();
  const { config } = useConfig();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [changingPass, setChangingPass] = useState(false);
  const [previewCert, setPreviewCert] = useState<CertificateRenderInput | null>(null);

  const [pushSupported] = useState(
    () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window,
  );
  const [pushActive, setPushActive] = useState(false);

  useEffect(() => {
    apiFetch<ProfileData>('/api/member/profile').then((res) => {
      setProfile(res);
      setFullName(res.user.fullName);
      setPhone(formatPhoneBrMask(res.user.phone ?? ''));
    });
  }, []);

  useEffect(() => {
    if (!pushSupported) return;
    navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then((sub) => setPushActive(Boolean(sub)))
      .catch(() => {});
  }, [pushSupported]);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await apiFetch('/api/member/profile', {
        method: 'PUT',
        body: JSON.stringify({ fullName, phone }),
      });
      await refreshUser();
      showToast('Dados atualizados com sucesso.', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao atualizar perfil.', 'error');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleAvatarChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('avatar', file);
    try {
      const res = await apiFetch<{ avatarUrl: string }>('/api/member/profile/avatar', {
        method: 'POST',
        body: fd,
      });
      setProfile((prev) =>
        prev ? { ...prev, user: { ...prev.user, avatarUrl: res.avatarUrl } } : prev,
      );
      await refreshUser();
      showToast('Foto de perfil atualizada.', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao enviar foto.', 'error');
    }
  }

  async function handlePasswordChange(e: React.FormEvent) {
    e.preventDefault();
    setChangingPass(true);
    try {
      await apiFetch('/api/member/profile/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      showToast('Senha alterada com sucesso.', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao alterar senha.', 'error');
    } finally {
      setChangingPass(false);
    }
  }

  async function enablePushNotifications() {
    if (!pushSupported || !config?.vapidPublicKey) {
      showToast('Notificações push não suportadas neste navegador.', 'info');
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        showToast('Permissão de notificação negada no dispositivo.', 'error');
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const appServerKey = urlBase64ToUint8Array(config.vapidPublicKey);
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appServerKey.buffer as ArrayBuffer,
      });
      await apiFetch('/api/member/push/subscribe', {
        method: 'POST',
        body: JSON.stringify(sub.toJSON()),
      });
      setPushActive(true);
      showToast('Notificações push ativadas no dispositivo!', 'success');
    } catch {
      showToast('Não foi possível ativar notificações push neste dispositivo.', 'error');
    }
  }

  async function handleLogout() {
    await logout();
    navigate('/login');
  }

  if (!profile) {
    return <div className="h-44 animate-pulse rounded-2xl bg-white border border-[#E8E1D9]" />;
  }

  return (
    <div className="space-y-5 animate-fade-slide">
      <h1 className="font-display text-3xl font-semibold text-[#3E0049]">Meu Perfil</h1>

      {/* Avatar + Basic Identity */}
      <Card className="flex items-center gap-4">
        <div className="relative">
          {profile.user.avatarUrl ? (
            <img
              src={profile.user.avatarUrl}
              alt={profile.user.fullName}
              className="h-16 w-16 rounded-full object-cover border border-[#E8E1D9]"
            />
          ) : (
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[#F4ECF6] font-display text-2xl font-bold text-[#3E0049]">
              {profile.user.fullName.charAt(0).toUpperCase()}
            </div>
          )}
          <label
            aria-label="Alterar foto de perfil"
            className="absolute -bottom-1 -right-1 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-white bg-[#3E0049] text-white shadow"
          >
            <Camera className="h-3.5 w-3.5" />
            <input type="file" accept="image/*" className="hidden" onChange={handleAvatarChange} />
          </label>
        </div>
        <div className="min-w-0">
          <p className="truncate text-base font-semibold text-[#1F1722]">{profile.user.fullName}</p>
          <p className="truncate text-xs text-[#665B69]">{profile.user.email}</p>
          <Badge tone="success" className="mt-1">
            Conta ativa
          </Badge>
        </div>
      </Card>

      {/* Editable Personal Info */}
      <Card>
        <h2 className="font-display text-2xl font-semibold text-[#3E0049]">Dados Pessoais</h2>
        <form onSubmit={handleSaveProfile} className="mt-3 space-y-3.5">
          <Input
            label="Nome completo"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            required
          />
          <Input label="E-mail" value={profile.user.email} disabled />
          <Input
            label="Telefone / WhatsApp"
            type="tel"
            placeholder="(11) 99999-9999"
            maxLength={19}
            value={phone}
            onChange={(e) => setPhone(formatPhoneBrMask(e.target.value))}
          />
          <Button type="submit" loading={savingProfile}>
            Salvar alterações
          </Button>
        </form>
      </Card>

      {/* Certificates & 6-Sessions Milestone */}
      <Card className="space-y-3.5 border-[#E2C275] bg-[#FFFDF8]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Award className="h-5 w-5 text-[#A86F05]" />
            <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
              Certificado de Conclusão
            </h2>
          </div>
          {profile.sessionsProgress && (
            <Badge tone={profile.sessionsProgress.eligible ? 'success' : 'gold'}>
              {profile.sessionsProgress.completed} / {profile.sessionsProgress.requiredForCertificate}{' '}
              sessões realizadas
            </Badge>
          )}
        </div>

        {profile.sessionsProgress && (
          <div className="space-y-1.5">
            <div className="h-2 w-full overflow-hidden rounded-full bg-[#EFEAE4]">
              <div
                className={`h-full rounded-full transition-all ${
                  profile.sessionsProgress.eligible ? 'bg-[#1C6445]' : 'bg-[#C98C0E]'
                }`}
                style={{
                  width: `${Math.min(
                    100,
                    Math.round(
                      (profile.sessionsProgress.completed /
                        profile.sessionsProgress.requiredForCertificate) *
                        100,
                    ),
                  )}%`,
                }}
              />
            </div>
            <p className="text-xs leading-relaxed text-[#433946]">
              {profile.sessionsProgress.eligible
                ? 'Você completou as 6 sessões individuais da Mentoria ELO!'
                : `Ao concluir ${profile.sessionsProgress.requiredForCertificate} sessões individuais realizadas, seu certificado oficial ficará disponível para emissão pela Camila.`}
            </p>
          </div>
        )}

        {profile.certificates && profile.certificates.length > 0 ? (
          <div className="space-y-2.5 pt-1">
            {profile.certificates.map((cert) => {
              const renderInput: CertificateRenderInput = {
                participantName: cert.participant_name,
                workloadHours: cert.workload_hours,
                completionDate: cert.completion_date,
                certificateCode: cert.certificate_code,
              };
              const dateBr = cert.completion_date.split('-').reverse().join('/');
              return (
                <div
                  key={cert.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-[#D4C4D8] bg-white p-3.5 sm:flex-row sm:items-center"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="gold">{cert.certificate_code}</Badge>
                      <span className="text-xs font-medium text-[#594E5C]">
                        {cert.workload_hours}h • Concluído em {dateBr}
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-semibold text-[#3E0049]">
                      {cert.program_name} — {cert.participant_name}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => void downloadCertificatePdf(renderInput)}
                    >
                      <Download className="h-3.5 w-3.5" />
                      Baixar PDF
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setPreviewCert(renderInput)}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Visualizar
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-[#594E5C]">
            Nenhum certificado emitido ainda para sua conta.
          </p>
        )}
      </Card>

      {/* Acquired Products */}
      <Card className="space-y-3">
        <div className="flex items-center gap-2">
          <Package className="h-5 w-5 text-[#3E0049]" />
          <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
            Produtos Adquiridos
          </h2>
        </div>
        {profile.enrollments.length === 0 ? (
          <p className="text-sm text-[#665B69]">Nenhum produto ativo no momento.</p>
        ) : (
          <div className="space-y-2.5">
            {profile.enrollments.map((en) => (
              <div
                key={en.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#EFEAE4] bg-[#FAF8F5] p-3.5"
              >
                <div>
                  <p className="text-sm font-semibold text-[#1F1722]">{en.product_name}</p>
                  <p className="text-xs text-[#665B69]">
                    Prazo de acesso:{' '}
                    {en.expires_at
                      ? `até ${formatDateTimeSp(en.expires_at).date}`
                      : 'Acesso contínuo'}
                  </p>
                </div>
                <Badge tone={en.status === 'active' ? 'success' : 'neutral'}>
                  {en.status === 'active' ? 'Ativo' : en.status}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Payment History */}
      <Card className="space-y-3">
        <div className="flex items-center gap-2">
          <CreditCard className="h-5 w-5 text-[#3E0049]" />
          <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
            Histórico de Pagamentos
          </h2>
        </div>
        {profile.payments.length === 0 ? (
          <p className="text-sm text-[#665B69]">Sem registros financeiros.</p>
        ) : (
          <div className="space-y-2.5">
            {profile.payments.map((pay) => {
              const st = PAY_STATUS_LABEL[pay.status] ?? { label: pay.status, tone: 'neutral' as const };
              return (
                <div
                  key={pay.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[#EFEAE4] p-3.5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#EFEAE4] bg-[#FAF8F5]">
                      <PaymentMethodIcon method={pay.payment_method} size={22} />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#1F1722]">
                        {pay.product_name}
                      </p>
                      <p className="text-xs text-[#665B69]">
                        {formatDateTimeSp(pay.created_at).date} •{' '}
                        {pay.payment_method === 'pix'
                          ? 'Pix'
                          : pay.payment_method === 'credit_card'
                            ? 'Cartão'
                            : 'Manual'}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-bold text-[#3E0049]">
                      {formatCurrencyBrl(pay.amount_cents)}
                    </p>
                    <Badge tone={st.tone}>{st.label}</Badge>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Security & Push */}
      <Card className="space-y-4">
        <div className="flex items-center gap-2">
          <Shield className="h-5 w-5 text-[#3E0049]" />
          <h2 className="font-display text-2xl font-semibold text-[#3E0049]">Segurança e Alertas</h2>
        </div>

        {pushSupported && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-[#EFEAE4] bg-[#FAF8F5] p-3.5">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#1F1722]">Notificações no dispositivo</p>
              <p className="text-xs text-[#665B69]">
                Receba lembretes de mentorias e novos conteúdos via PWA.
              </p>
            </div>
            {pushActive ? (
              <Badge tone="success">
                <CheckCircle2 className="h-3 w-3" />
                Ativo
              </Badge>
            ) : (
              <Button size="sm" variant="secondary" onClick={enablePushNotifications}>
                <BellRing className="h-4 w-4" />
                Ativar
              </Button>
            )}
          </div>
        )}

        <form onSubmit={handlePasswordChange} className="space-y-3 border-t border-[#EFEAE4] pt-4">
          <p className="text-sm font-semibold text-[#1F1722]">Alterar senha</p>
          <Input
            label="Senha atual"
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
          />
          <Input
            label="Nova senha (mínimo 8 caracteres)"
            type="password"
            minLength={8}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
          />
          <Button type="submit" variant="outline" loading={changingPass}>
            Atualizar senha
          </Button>
        </form>

        <div className="flex flex-wrap gap-4 border-t border-[#EFEAE4] pt-3 text-xs text-[#665B69]">
          <Link to="/termos" className="hover:text-[#3E0049] underline">
            Termos de Uso
          </Link>
          <Link to="/privacidade" className="hover:text-[#3E0049] underline">
            Política de Privacidade (LGPD)
          </Link>
          <Link to="/reembolso" className="hover:text-[#3E0049] underline">
            Política de Reembolso (7 dias)
          </Link>
        </div>
      </Card>

      <Button variant="danger" fullWidth onClick={handleLogout}>
        <LogOut className="h-4 w-4" />
        Sair da conta
      </Button>

      <CertificatePreviewModal
        open={Boolean(previewCert)}
        onClose={() => setPreviewCert(null)}
        certificate={previewCert}
      />
    </div>
  );
}
