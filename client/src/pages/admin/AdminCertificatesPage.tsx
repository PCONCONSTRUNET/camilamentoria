import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Input, Textarea } from '../../components/ui/Input';
import { BottomSheet } from '../../components/ui/BottomSheet';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { PageSkeleton } from '../../components/ui/PageSkeleton';
import { LoadMoreFooter, useVisiblePagination } from '../../components/ui/LoadMoreFooter';
import { CertificatePreviewModal } from '../../components/certificates/CertificatePreviewModal';
import {
  ClientSearchPicker,
  formatCpfBrMask,
  matchesClientSearch,
} from '../../components/admin/ClientSearchPicker';
import {
  downloadCertificatePdf,
  renderCertificateDataUrl,
  type CertificateRenderInput,
} from '../../lib/certificateGenerator';
import { uploadFileSmart } from '../../lib/r2Upload';
import {
  apiFetch,
  ApiError,
  BILLING_CYCLE_LABELS,
  formatDateTimeSp,
  formatPhoneBrMask,
  type BillingCycle,
  type MentorCertificate,
} from '../../lib/api';
import { useLiveRefresh } from '../../lib/liveRefresh';
import { usePageLoading, usePageState } from '../../lib/pageCache';
import { useToast } from '../../context/ToastContext';

interface CertificateRow {
  id: string;
  user_id: string;
  certificate_code: string;
  participant_name: string;
  program_name: string;
  workload_hours: number;
  completion_date: string;
  sessions_completed: number;
  notes: string;
  issued_at: string;
  client_name: string;
  client_email: string;
  client_phone?: string;
  client_cpf?: string;
}

interface ClientProgressRow {
  id: string;
  full_name: string;
  email: string;
  phone?: string;
  cpf?: string;
  completed_sessions: number;
  scheduled_sessions: number;
  certificates_count: number;
  plan_name: string | null;
  billing_cycle: BillingCycle | null;
  hasActivePlan: boolean;
  eligibleForCertificate: boolean;
}

function getTodayYmd(): string {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  return `${map.year}-${map.month}-${map.day}`;
}

export function AdminCertificatesPage() {
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState<'students' | 'mentor'>('students');
  const [certificates, setCertificates] = usePageState<CertificateRow[]>('admin/certificates', 'certificates', []);
  const [clients, setClients] = usePageState<ClientProgressRow[]>('admin/certificates', 'clients', []);
  const [requiredSessions, setRequiredSessions] = usePageState('admin/certificates', 'requiredSessions', 6);
  const [loading, setLoading] = usePageLoading('admin/certificates');
  const [pageSearch, setPageSearch] = useState('');

  // Mentor Showcase Certificates state
  const [mentorCerts, setMentorCerts] = usePageState<MentorCertificate[]>('admin/certificates', 'mentorCerts', []);
  const [openMentorModal, setOpenMentorModal] = useState(false);
  const [editingMentorCert, setEditingMentorCert] = useState<MentorCertificate | null>(null);
  const [mcTitle, setMcTitle] = useState('');
  const [mcInstitution, setMcInstitution] = useState('');
  const [mcYear, setMcYear] = useState('');
  const [mcDescription, setMcDescription] = useState('');
  const [mcFileUrl, setMcFileUrl] = useState('');
  const [mcMimeType, setMcMimeType] = useState('image/jpeg');
  const [mcFeatured, setMcFeatured] = useState(true);
  const [mcSortOrder, setMcSortOrder] = useState(0);
  const [mcUploading, setMcUploading] = useState(false);
  const [mcSaving, setMcSaving] = useState(false);
  const [confirmDeleteMentorCert, setConfirmDeleteMentorCert] = useState<MentorCertificate | null>(
    null,
  );

  // Modal Emitir Certificado
  const [openIssue, setOpenIssue] = useState(false);
  const [userId, setUserId] = useState('');
  const [participantName, setParticipantName] = useState('');
  const [workloadHours, setWorkloadHours] = useState(12);
  const [completionDate, setCompletionDate] = useState(() => getTodayYmd());
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [livePreviewUrl, setLivePreviewUrl] = useState('');

  // Preview Modal for already-issued certificate
  const [previewCert, setPreviewCert] = useState<CertificateRenderInput | null>(null);

  async function loadAll() {
    if (certificates.length === 0 && mentorCerts.length === 0 && clients.length === 0) setLoading(true);
    try {
      const [res, mentorRes] = await Promise.all([
        apiFetch<{
          requiredSessions: number;
          certificates: CertificateRow[];
          clients: ClientProgressRow[];
        }>('/api/admin/certificates'),
        apiFetch<{ certificates: MentorCertificate[] }>('/api/admin/mentor-certificates'),
      ]);
      setRequiredSessions(res.requiredSessions);
      setCertificates(res.certificates);
      setClients(res.clients);
      setMentorCerts(mentorRes.certificates);
      if (!userId && res.clients[0]) {
        setUserId(res.clients[0].id);
        setParticipantName(res.clients[0].full_name);
      }
    } finally {
      setLoading(false);
    }
  }

  function openNewMentorCert() {
    setEditingMentorCert(null);
    setMcTitle('');
    setMcInstitution('');
    setMcYear('');
    setMcDescription('');
    setMcFileUrl('');
    setMcMimeType('image/jpeg');
    setMcFeatured(true);
    setMcSortOrder(mentorCerts.length);
    setOpenMentorModal(true);
  }

  function openEditMentorCert(cert: MentorCertificate) {
    setEditingMentorCert(cert);
    setMcTitle(cert.title);
    setMcInstitution(cert.institution);
    setMcYear(cert.issued_year);
    setMcDescription(cert.description);
    setMcFileUrl(cert.file_url);
    setMcMimeType(cert.mime_type || 'image/jpeg');
    setMcFeatured(cert.featured !== false);
    setMcSortOrder(cert.sort_order ?? 0);
    setOpenMentorModal(true);
  }

  async function handleUploadMentorFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setMcUploading(true);
    try {
      const res = await uploadFileSmart({
        file,
        scope: 'mentor-cert',
        presignEndpoint: '/api/admin/uploads/presign',
        fallbackEndpoint: '/api/admin/mentor-certificates/upload',
        fallbackFieldName: 'file',
      });
      if (res.url) setMcFileUrl(res.url);
      setMcMimeType(res.mimeType);
      showToast('Arquivo enviado!', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : (err instanceof Error ? err.message : 'Erro ao enviar arquivo.'), 'error');
    } finally {
      setMcUploading(false);
      e.target.value = '';
    }
  }

  async function handleSaveMentorCert(e: React.FormEvent) {
    e.preventDefault();
    if (!mcFileUrl) {
      showToast('Envie a imagem ou PDF do certificado primeiro.', 'error');
      return;
    }
    setMcSaving(true);
    try {
      const payload = {
        title: mcTitle,
        institution: mcInstitution,
        issuedYear: mcYear,
        description: mcDescription,
        fileUrl: mcFileUrl,
        mimeType: mcMimeType,
        featured: mcFeatured,
        sortOrder: Number(mcSortOrder) || 0,
      };
      if (editingMentorCert) {
        await apiFetch(`/api/admin/mentor-certificates/${editingMentorCert.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        showToast('Certificado da mentora atualizado!', 'success');
      } else {
        await apiFetch('/api/admin/mentor-certificates', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast('Certificado da mentora publicado!', 'success');
      }
      setOpenMentorModal(false);
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao salvar certificado.', 'error');
    } finally {
      setMcSaving(false);
    }
  }

  function handleDeleteMentorCert(cert: MentorCertificate) {
    setConfirmDeleteMentorCert(cert);
  }

  async function confirmDeleteMentorCertAction() {
    if (!confirmDeleteMentorCert) return;
    const cert = confirmDeleteMentorCert;
    setConfirmDeleteMentorCert(null);
    try {
      await apiFetch(`/api/admin/mentor-certificates/${cert.id}`, { method: 'DELETE' });
      showToast('Certificado removido da vitrine.', 'info');
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao remover certificado.', 'error');
    }
  }

  useLiveRefresh(() => loadAll());

  useEffect(() => {
    void loadAll();
  }, []);

  // Refresh live preview inside Issue Modal as user edits name / hours / date
  useEffect(() => {
    if (!openIssue) return;
    let active = true;
    const timer = setTimeout(() => {
      void renderCertificateDataUrl({
        participantName: participantName || 'Nome do Participante',
        workloadHours: Number(workloadHours) || 12,
        completionDate: completionDate || getTodayYmd(),
      })
        .then((url) => {
          if (active) setLivePreviewUrl(url);
        })
        .catch(() => {});
    }, 120);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [openIssue, participantName, workloadHours, completionDate]);

  function openForClient(client?: ClientProgressRow) {
    const target = client ?? clients[0];
    if (target) {
      setUserId(target.id);
      setParticipantName(target.full_name);
    } else {
      setParticipantName('');
    }
    setWorkloadHours(12);
    setCompletionDate(getTodayYmd());
    setNotes('');
    setOpenIssue(true);
  }

  async function handleIssue(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await apiFetch<{ certificate: CertificateRow }>('/api/admin/certificates', {
        method: 'POST',
        body: JSON.stringify({
          userId,
          participantName,
          programName: 'Mentoria ELO',
          workloadHours: Number(workloadHours),
          completionDate,
          notes,
        }),
      });
      setOpenIssue(false);
      showToast('Certificado emitido e liberado no perfil do cliente!', 'success');
      await loadAll();
      setPreviewCert({
        participantName: res.certificate.participant_name,
        workloadHours: res.certificate.workload_hours,
        completionDate: res.certificate.completion_date,
        certificateCode: res.certificate.certificate_code,
      });
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao emitir certificado.', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRevoke(cert: CertificateRow) {
    try {
      await apiFetch(`/api/admin/certificates/${cert.id}`, { method: 'DELETE' });
      showToast(`Certificado ${cert.certificate_code} removido.`, 'info');
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao remover certificado.', 'error');
    }
  }

  // Progress is for clients with an active plan, plus those who finished and still await a certificate.
  // Issuing manually (picker below) stays available for every client.
  const progressClients = useMemo(
    () =>
      clients.filter(
        (c) => c.hasActivePlan || (c.eligibleForCertificate && Number(c.certificates_count ?? 0) === 0),
      ),
    [clients],
  );
  const eligibleCount = progressClients.filter((c) => c.eligibleForCertificate).length;

  const filteredClients = useMemo(
    () =>
      progressClients.filter((c) =>
        matchesClientSearch(
          { ...c, extra: c.plan_name ?? '' },
          pageSearch,
        ),
      ),
    [progressClients, pageSearch],
  );

  const filteredCertificates = useMemo(
    () =>
      certificates.filter((cert) =>
        matchesClientSearch(
          {
            full_name: `${cert.participant_name} ${cert.client_name}`,
            email: cert.client_email,
            phone: cert.client_phone,
            cpf: cert.client_cpf,
            extra: `${cert.certificate_code} ${cert.program_name}`,
          },
          pageSearch,
        ),
      ),
    [certificates, pageSearch],
  );

  const mentorCertsPage = useVisiblePagination(mentorCerts, activeTab);
  const clientProgressPage = useVisiblePagination(filteredClients, `${activeTab}|${pageSearch}`);
  const issuedCertsPage = useVisiblePagination(filteredCertificates, `${activeTab}|${pageSearch}`);

  return (
    <div className="space-y-5 animate-fade-slide">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#3E0049]">
            Certificados
          </h1>
          <p className="text-sm text-[#433946]">
            {activeTab === 'students'
              ? 'Emita certificados personalizados no modelo oficial ao concluir 6 sessões (ou sob demanda).'
              : 'Gerencie os certificados de formação da mentora exibidos na Landing Page.'}
          </p>
        </div>
        {activeTab === 'students' ? (
          <Button onClick={() => openForClient()} disabled={clients.length === 0}>
            <Plus className="h-4 w-4" />
            Emitir certificado
          </Button>
        ) : (
          <Button onClick={openNewMentorCert}>
            <Plus className="h-4 w-4" />
            Novo certificado da mentora
          </Button>
        )}
      </div>

      {/* Mode Switcher Tabs */}
      <div className="grid grid-cols-2 gap-2 sm:max-w-lg">
        <button
          type="button"
          onClick={() => setActiveTab('students')}
          className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl border-[1.5px] px-3 text-xs font-semibold transition sm:text-sm ${
            activeTab === 'students'
              ? 'border-[#3E0049] bg-[#3E0049] text-white shadow-sm'
              : 'border-[#D4C4D8] bg-white text-[#564D58] hover:border-[#3E0049] hover:text-[#3E0049]'
          }`}
        >
          <Award className="h-4 w-4 shrink-0" />
          <span>Certificados das Alunas</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('mentor')}
          className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl border-[1.5px] px-3 text-xs font-semibold transition sm:text-sm ${
            activeTab === 'mentor'
              ? 'border-[#3E0049] bg-[#3E0049] text-white shadow-sm'
              : 'border-[#D4C4D8] bg-white text-[#564D58] hover:border-[#3E0049] hover:text-[#3E0049]'
          }`}
        >
          <Sparkles className="h-4 w-4 shrink-0" />
          <span>Certificados da Mentora ({mentorCerts.length})</span>
        </button>
      </div>

      {activeTab === 'mentor' ? (
        <div className="space-y-4">
          {loading ? (
            <PageSkeleton variant="list" />
          ) : mentorCerts.length === 0 ? (
            <Card className="py-10 text-center">
              <Award className="mx-auto h-8 w-8 text-[#C98C0E]" />
              <p className="mt-2 text-sm text-[#433946]">
                Nenhum certificado da mentora cadastrado ainda. Clique em{' '}
                <strong>Novo certificado da mentora</strong> para publicar na Landing Page.
              </p>
            </Card>
          ) : (
            <>
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {mentorCertsPage.visibleItems.map((cert) => {
                const isPdf =
                  cert.mime_type === 'application/pdf' ||
                  cert.file_url.toLowerCase().endsWith('.pdf');
                return (
                  <Card key={cert.id} padding="none" className="flex flex-col justify-between overflow-hidden">
                    <div>
                      <div className="relative flex aspect-[16/10] w-full items-center justify-center overflow-hidden border-b border-[#EFEAE4] bg-[#FAF6FB]">
                        {isPdf ? (
                          <div className="flex flex-col items-center gap-1.5 text-[#3E0049]">
                            <FileText className="h-9 w-9 text-[#C98C0E]" />
                            <span className="text-xs font-semibold">Certificado em PDF</span>
                          </div>
                        ) : (
                          <img
                            src={cert.file_url}
                            alt={cert.title}
                            className="h-full w-full object-cover"
                          />
                        )}
                        <span className="absolute right-2 top-2">
                          {cert.featured !== false ? (
                            <Badge tone="success">Visível na Home</Badge>
                          ) : (
                            <Badge tone="neutral">Oculto</Badge>
                          )}
                        </span>
                      </div>
                      <div className="space-y-1.5 p-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {cert.issued_year && <Badge tone="gold">{cert.issued_year}</Badge>}
                          {cert.institution && (
                            <span className="text-xs font-semibold text-[#A86F05]">
                              {cert.institution}
                            </span>
                          )}
                        </div>
                        <h3 className="font-display text-xl font-semibold text-[#3E0049]">
                          {cert.title}
                        </h3>
                        {cert.description && (
                          <p className="line-clamp-2 text-xs text-[#564D58]">{cert.description}</p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 border-t border-[#EFEAE4] px-4 py-3">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => openEditMentorCert(cert)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Editar
                      </Button>
                      <a
                        href={cert.file_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex"
                      >
                        <Button size="sm" variant="outline">
                          <Eye className="h-3.5 w-3.5" />
                          Abrir
                        </Button>
                      </a>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="ml-auto text-[#942435]"
                        onClick={() => void handleDeleteMentorCert(cert)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </Card>
                );
              })}
              </div>
              <LoadMoreFooter
                visibleCount={mentorCertsPage.visibleCount}
                totalCount={mentorCertsPage.totalCount}
                onShowMore={mentorCertsPage.showMore}
                onShowAll={mentorCertsPage.showAll}
                itemLabel="certificados"
              />
            </>
          )}
        </div>
      ) : (
      <>

      {/* Compact 3-col KPI Strip on Mobile */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <Card padding="sm" className="border-t-[3px] border-t-[#3E0049] p-2.5 sm:p-4">
          <p className="truncate text-[10px] font-semibold text-[#594E5C] sm:text-xs">Emitidos</p>
          <p className="mt-0.5 text-lg font-bold text-[#3E0049] sm:mt-1 sm:text-2xl">
            {certificates.length}
          </p>
        </Card>
        <Card padding="sm" className="border-t-[3px] border-t-[#1C6445] p-2.5 sm:p-4">
          <p className="truncate text-[10px] font-semibold text-[#594E5C] sm:text-xs">
            Prontas (6+)
          </p>
          <p className="mt-0.5 text-lg font-bold text-[#1C6445] sm:mt-1 sm:text-2xl">
            {eligibleCount}
          </p>
        </Card>
        <Card padding="sm" className="border-t-[3px] border-t-[#C98C0E] p-2.5 sm:p-4">
          <p className="truncate text-[10px] font-semibold text-[#594E5C] sm:text-xs">Meta</p>
          <p className="mt-0.5 text-lg font-bold text-[#945D06] sm:mt-1 sm:text-2xl">
            {requiredSessions} ses.
          </p>
        </Card>
      </div>

      {/* Search Filter across Clients & Issued Certificates */}
      <Card padding="sm">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#746978]" />
          <input
            type="search"
            placeholder="Pesquisar aluna ou certificado por nome, CPF, telefone, e-mail ou código..."
            value={pageSearch}
            onChange={(e) => setPageSearch(e.target.value)}
            className="min-h-[46px] w-full rounded-xl border-[1.5px] border-[#CBB9CE] bg-white pl-10 pr-3.5 text-sm text-[#1F1722] focus:border-[#3E0049] focus:outline-none"
          />
        </div>
      </Card>

      {/* Clients Session Progress */}
      <Card className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
              Progresso das Clientes ({requiredSessions} sessões)
            </h2>
            <p className="text-xs text-[#594E5C]">
              Sessões marcadas como Realizadas na Agenda contabilizam automaticamente para o certificado.
            </p>
          </div>
        </div>

        {loading ? (
          <PageSkeleton variant="list" />
        ) : filteredClients.length === 0 ? (
          <p className="text-sm text-[#594E5C]">Nenhuma cliente corresponde à busca.</p>
        ) : (
          <div className="space-y-2.5">
            {clientProgressPage.visibleItems.map((c) => {
              const pct = Math.min(100, Math.round((c.completed_sessions / requiredSessions) * 100));
              return (
                <div
                  key={c.id}
                  className="flex flex-col justify-between gap-3 rounded-2xl border border-[#DFD2E3] bg-[#FAF8F5] p-3.5 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[#1F1722]">{c.full_name}</span>
                      {c.eligibleForCertificate ? (
                        <Badge tone="success">
                          <CheckCircle2 className="h-3 w-3" />
                          Elegível ({c.completed_sessions}/{requiredSessions} sessões)
                        </Badge>
                      ) : (
                        <Badge tone="neutral">
                          {c.completed_sessions}/{requiredSessions} sessões concluídas
                        </Badge>
                      )}
                      {c.billing_cycle && (
                        <Badge tone="plum">
                          {BILLING_CYCLE_LABELS[c.billing_cycle] ?? c.billing_cycle}
                        </Badge>
                      )}
                      {c.certificates_count > 0 && (
                        <Badge tone="gold">{c.certificates_count} emitido(s)</Badge>
                      )}
                    </div>
                    <p className="text-[11px] text-[#594E5C]">
                      {c.email}
                      {c.cpf ? ` • CPF ${formatCpfBrMask(c.cpf)}` : ''}
                      {c.phone ? ` • ${formatPhoneBrMask(c.phone)}` : ''}
                    </p>
                    <div className="h-2 w-full max-w-sm overflow-hidden rounded-full bg-[#E8E1D9]">
                      <div
                        className={`h-full rounded-full transition-all ${
                          c.eligibleForCertificate ? 'bg-[#1C6445]' : 'bg-[#C98C0E]'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant={c.eligibleForCertificate ? 'primary' : 'secondary'}
                    onClick={() => openForClient(c)}
                  >
                    <Award className="h-4 w-4" />
                    Emitir certificado
                  </Button>
                </div>
              );
            })}
            <LoadMoreFooter
              visibleCount={clientProgressPage.visibleCount}
              totalCount={clientProgressPage.totalCount}
              onShowMore={clientProgressPage.showMore}
              onShowAll={clientProgressPage.showAll}
              itemLabel="clientes"
            />
          </div>
        )}
      </Card>

      {/* Issued Certificates History */}
      <div className="space-y-3">
        <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
          Certificados Emitidos
        </h2>
        {filteredCertificates.length === 0 ? (
          <Card className="py-8 text-center">
            <Sparkles className="mx-auto h-6 w-6 text-[#C98C0E]" />
            <p className="mt-2 text-sm text-[#433946]">
              Nenhum certificado encontrado. Clique em <strong>Emitir certificado</strong> acima para
              gerar no modelo oficial.
            </p>
          </Card>
        ) : (
          <>
            <div className="grid gap-3 md:grid-cols-2">
              {issuedCertsPage.visibleItems.map((cert) => {
              const renderInput: CertificateRenderInput = {
                participantName: cert.participant_name,
                workloadHours: cert.workload_hours,
                completionDate: cert.completion_date,
                certificateCode: cert.certificate_code,
              };
              const dateBr = cert.completion_date.split('-').reverse().join('/');
              return (
                <Card key={cert.id} className="flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge tone="gold">{cert.certificate_code}</Badge>
                      <span className="text-xs text-[#594E5C]">
                        Emitido em {formatDateTimeSp(cert.issued_at).date}
                      </span>
                    </div>
                    <h3 className="font-display text-2xl font-semibold text-[#3E0049]">
                      {cert.participant_name}
                    </h3>
                    <p className="text-xs text-[#433946]">
                      {cert.program_name} • <strong>{cert.workload_hours} horas</strong> • Concluído
                      em <strong>{dateBr}</strong>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 border-t border-[#EFEAE4] pt-3">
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
                    <Button
                      size="sm"
                      variant="ghost"
                      className="ml-auto text-[#942435]"
                      onClick={() => void handleRevoke(cert)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </Card>
              );
            })}
            </div>
            <LoadMoreFooter
              visibleCount={issuedCertsPage.visibleCount}
              totalCount={issuedCertsPage.totalCount}
              onShowMore={issuedCertsPage.showMore}
              onShowAll={issuedCertsPage.showAll}
              itemLabel="certificados"
            />
          </>
        )}
      </div>

      {/* Modal: Issue New Certificate with Live Preview */}
      <BottomSheet
        open={openIssue}
        onClose={() => setOpenIssue(false)}
        title="Emitir Certificado — Mentoria ELO"
        subtitle="Preencha os dados para gerar e disponibilizar no perfil do aluno."
        maxWidthClass="md:max-w-2xl"
      >
        <form onSubmit={handleIssue} className="space-y-4">
          <ClientSearchPicker
            label="Cliente / Participante"
            clients={clients}
            value={userId}
            onChange={(nextId, found) => {
              setUserId(nextId);
              if (found) setParticipantName(found.full_name);
            }}
            formatOption={(c) => {
              const cpfPart = c.cpf ? ` • CPF ${formatCpfBrMask(c.cpf)}` : '';
              return `${c.full_name} (${c.completed_sessions}/${requiredSessions} sessões)${cpfPart}`;
            }}
          />

          <Input
            label="Nome completo impresso no certificado"
            value={participantName}
            onChange={(e) => setParticipantName(e.target.value)}
            required
          />

          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Carga horária (horas)"
              type="number"
              min={1}
              max={2000}
              value={workloadHours}
              onChange={(e) => setWorkloadHours(Number(e.target.value))}
              required
            />
            <Input
              label="Data de conclusão"
              type="date"
              value={completionDate}
              onChange={(e) => setCompletionDate(e.target.value)}
              required
            />
          </div>

          <Textarea
            label="Observações internas (opcional)"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />

          {/* Live Certificate Preview */}
          <div className="space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#594E5C]">
              Prévia ao vivo do certificado
            </p>
            <div className="overflow-hidden rounded-2xl border-[1.5px] border-[#C9B3D1] bg-[#FAF8F5]">
              {livePreviewUrl ? (
                <img src={livePreviewUrl} alt="Prévia do certificado" className="w-full object-contain" />
              ) : (
                <div className="flex aspect-video items-center justify-center text-xs text-[#594E5C]">
                  Carregando prévia...
                </div>
              )}
            </div>
          </div>

          <Button type="submit" fullWidth size="lg" loading={submitting}>
            <Award className="h-4 w-4" />
            Confirmar e Emitir Certificado
          </Button>
        </form>
      </BottomSheet>

      <CertificatePreviewModal
        open={Boolean(previewCert)}
        onClose={() => setPreviewCert(null)}
        certificate={previewCert}
      />
      </>
      )}

      {/* Modal: Create / Edit Mentor Showcase Certificate */}
      <BottomSheet
        open={openMentorModal}
        onClose={() => setOpenMentorModal(false)}
        title={editingMentorCert ? 'Editar Certificado da Mentora' : 'Novo Certificado da Mentora'}
        subtitle="Será exibido na vitrine de Formação & Autoridade da Landing Page."
        maxWidthClass="md:max-w-xl"
      >
        <form onSubmit={handleSaveMentorCert} className="space-y-4">
          <div className="space-y-2">
            <label className="block text-xs font-semibold uppercase tracking-wide text-[#594E5C]">
              Arquivo do certificado (Imagem ou PDF)
            </label>
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border-[1.5px] border-dashed border-[#B69BC0] bg-[#FAF6FB] px-4 py-3 text-xs font-semibold text-[#3E0049] transition hover:border-[#3E0049]">
              <Upload className="h-4 w-4" />
              {mcUploading
                ? 'Enviando arquivo...'
                : mcFileUrl
                  ? 'Trocar imagem ou PDF'
                  : 'Selecionar PNG, JPG, WEBP ou PDF'}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml,application/pdf"
                className="hidden"
                onChange={handleUploadMentorFile}
                disabled={mcUploading}
              />
            </label>
            {mcFileUrl && (
              <div className="overflow-hidden rounded-xl border border-[#D4C4D8] bg-white p-2">
                {mcMimeType === 'application/pdf' || mcFileUrl.toLowerCase().endsWith('.pdf') ? (
                  <div className="flex items-center justify-between gap-2 px-2 py-1 text-xs font-semibold text-[#3E0049]">
                    <span className="flex items-center gap-2">
                      <FileText className="h-4 w-4 text-[#C98C0E]" />
                      PDF carregado com sucesso
                    </span>
                    <a href={mcFileUrl} target="_blank" rel="noreferrer" className="underline">
                      Visualizar
                    </a>
                  </div>
                ) : (
                  <img
                    src={mcFileUrl}
                    alt="Prévia do certificado"
                    className="max-h-44 w-full rounded-lg object-contain"
                  />
                )}
              </div>
            )}
          </div>

          <Input
            label="Título da certificação"
            placeholder="Ex: Formação Internacional em Hipnose Integrativa"
            value={mcTitle}
            onChange={(e) => setMcTitle(e.target.value)}
            required
          />

          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Instituição / Escola"
              placeholder="Ex: Instituto..."
              value={mcInstitution}
              onChange={(e) => setMcInstitution(e.target.value)}
            />
            <Input
              label="Ano"
              placeholder="Ex: 2024"
              value={mcYear}
              onChange={(e) => setMcYear(e.target.value)}
            />
          </div>

          <Textarea
            label="Descrição breve (opcional)"
            rows={2}
            placeholder="Resumo da certificação ou especialidade..."
            value={mcDescription}
            onChange={(e) => setMcDescription(e.target.value)}
          />

          <div className="flex items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-xs font-semibold text-[#3E0049]">
              <input
                type="checkbox"
                checked={mcFeatured}
                onChange={(e) => setMcFeatured(e.target.checked)}
                className="h-4 w-4 accent-[#3E0049]"
              />
              Exibir na Landing Page
            </label>
            <div className="w-28">
              <Input
                label="Ordem"
                type="number"
                min={0}
                value={mcSortOrder}
                onChange={(e) => setMcSortOrder(Number(e.target.value))}
              />
            </div>
          </div>

          <Button type="submit" fullWidth size="lg" loading={mcSaving || mcUploading}>
            <Award className="h-4 w-4" />
            {editingMentorCert ? 'Salvar alterações' : 'Publicar certificado'}
          </Button>
        </form>
      </BottomSheet>

      <ConfirmDialog
        open={Boolean(confirmDeleteMentorCert)}
        onClose={() => setConfirmDeleteMentorCert(null)}
        onConfirm={confirmDeleteMentorCertAction}
        title="Remover certificado"
        message={
          confirmDeleteMentorCert
            ? `Remover o certificado "${confirmDeleteMentorCert.title}" da vitrine?`
            : ''
        }
        confirmLabel="Remover"
      />
    </div>
  );
}
