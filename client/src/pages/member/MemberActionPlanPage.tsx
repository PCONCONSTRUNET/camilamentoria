import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardList,
  Download,
  FileText,
  MessageSquareHeart,
  Send,
  Sparkles,
  Upload,
  UserCheck,
} from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Textarea } from '../../components/ui/Input';
import { PageSkeleton } from '../../components/ui/PageSkeleton';
import { apiFetch, ApiError, formatDateTimeSp } from '../../lib/api';
import { usePageLoading, usePageState } from '../../lib/pageCache';
import { uploadFileSmart } from '../../lib/r2Upload';
import { useToast } from '../../context/ToastContext';

export interface ActionPlanItem {
  id: string;
  user_id: string;
  mentorship_id: string | null;
  mentorship_title?: string | null;
  mentorship_starts_at?: string | null;
  owner_side: 'member' | 'mentor';
  item_type: 'task' | 'case_study';
  title: string;
  description: string;
  due_date: string | null;
  status: 'pending' | 'in_progress' | 'submitted' | 'completed';
  submission_text: string;
  submission_attachment_url: string | null;
  submission_attachment_name: string | null;
  mentor_feedback: string;
  completed_at: string | null;
  created_at: string;
}

const STATUS_META: Record<
  ActionPlanItem['status'],
  { label: string; tone: 'neutral' | 'warning' | 'plum' | 'success' }
> = {
  pending: { label: 'Pendente', tone: 'warning' },
  in_progress: { label: 'Em andamento', tone: 'plum' },
  submitted: { label: 'Enviado para Camila', tone: 'plum' },
  completed: { label: 'Concluído', tone: 'success' },
};

export function MemberActionPlanPage() {
  const { showToast } = useToast();
  const [items, setItems] = usePageState<ActionPlanItem[]>('member/action-plan', 'items', []);
  const [loading, setLoading] = usePageLoading('member/action-plan');
  const [filter, setFilter] = useState<'all' | 'member' | 'mentor' | 'case_study'>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [draftTexts, setDraftTexts] = useState<Record<string, string>>(() =>
    Object.fromEntries(items.map((it) => [it.id, it.submission_text ?? ''])),
  );
  const [savingId, setSavingId] = useState<string | null>(null);
  const [uploadingId, setUploadingId] = useState<string | null>(null);

  async function loadItems() {
    const res = await apiFetch<{ items: ActionPlanItem[] }>('/api/member/action-plan');
    setItems(res.items);
    // Keep answers being typed while the background refresh was running
    const shown = new Map(items.map((it) => [it.id, it.submission_text ?? '']));
    setDraftTexts((drafts) =>
      Object.fromEntries(
        res.items.map((it) => {
          const draft = drafts[it.id];
          const edited = draft !== undefined && draft !== shown.get(it.id);
          return [it.id, edited ? draft : (it.submission_text ?? '')];
        }),
      ),
    );
  }

  useEffect(() => {
    void loadItems().finally(() => setLoading(false));
  }, []);

  async function toggleCompleted(item: ActionPlanItem) {
    setSavingId(item.id);
    try {
      const nextStatus = item.status === 'completed' ? 'pending' : 'completed';
      const res = await apiFetch<{ item: ActionPlanItem }>(`/api/member/action-plan/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setItems((prev) => prev.map((it) => (it.id === item.id ? res.item : it)));
      showToast(
        nextStatus === 'completed' ? 'Compromisso marcado como concluído!' : 'Item reaberto.',
        'success',
      );
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao atualizar.', 'error');
    } finally {
      setSavingId(null);
    }
  }

  async function submitReflection(item: ActionPlanItem) {
    setSavingId(item.id);
    try {
      const text = (draftTexts[item.id] ?? '').trim();
      const res = await apiFetch<{ item: ActionPlanItem }>(`/api/member/action-plan/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          submissionText: text,
          status: item.status === 'completed' ? 'completed' : 'submitted',
        }),
      });
      setItems((prev) => prev.map((it) => (it.id === item.id ? res.item : it)));
      showToast('Entrega salva e enviada para a Camila!', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao enviar entrega.', 'error');
    } finally {
      setSavingId(null);
    }
  }

  async function handleAttachmentUpload(item: ActionPlanItem, file: File | undefined) {
    if (!file) return;
    setUploadingId(item.id);
    try {
      const uploaded = await uploadFileSmart({
        file,
        scope: 'exercise-attachment',
        presignEndpoint: '/api/member/uploads/presign',
        fallbackEndpoint: '/api/member/upload-exercise-attachment',
        fallbackFieldName: 'file',
      });
      if (!uploaded.storageFilename) {
        throw new Error('Não foi possível salvar o anexo.');
      }
      const res = await apiFetch<{ item: ActionPlanItem }>(`/api/member/action-plan/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          submissionAttachmentStorage: uploaded.storageFilename,
          submissionAttachmentName: file.name,
          submissionAttachmentMime: uploaded.mimeType,
          status: item.status === 'completed' ? 'completed' : 'submitted',
        }),
      });
      setItems((prev) => prev.map((it) => (it.id === item.id ? res.item : it)));
      showToast('Arquivo anexado e enviado para a Camila!', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro no upload do arquivo.', 'error');
    } finally {
      setUploadingId(null);
    }
  }

  if (loading) {
    return <PageSkeleton variant="detail" />;
  }

  const filtered = items.filter((item) => {
    if (filter === 'member') return item.owner_side === 'member';
    if (filter === 'mentor') return item.owner_side === 'mentor';
    if (filter === 'case_study') return item.item_type === 'case_study';
    return true;
  });

  const totalCount = items.length;
  const completedCount = items.filter((i) => i.status === 'completed').length;
  const progressPct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  return (
    <div className="space-y-5 animate-fade-slide">
      <div className="flex items-center justify-between gap-2">
        <Link
          to="/app"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#3E0049] hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Voltar para Início
        </Link>
        <Link
          to="/app/mentorias"
          className="inline-flex items-center gap-1 text-xs font-semibold text-[#A86F05] hover:underline"
        >
          <Calendar className="h-3.5 w-3.5" />
          Ver Sessões 1:1
        </Link>
      </div>

      <section className="relative overflow-hidden rounded-3xl border border-[#5D136B]/25 bg-gradient-to-br from-[#3E0049] via-[#4C0659] to-[#2B0033] p-5 text-white shadow-[0_14px_34px_rgba(41,0,49,0.16)] sm:p-6">
        <div className="space-y-2.5">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#F0DCAD]/30 bg-white/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-[#F6D37E]">
            <Sparkles className="h-3 w-3" />
            Metodologia 50% meu • 50% seu
          </span>
          <h1 className="font-display text-3xl font-semibold text-white">
            Plano de Ação &amp; Estudos de Caso
          </h1>
          <p className="text-xs leading-relaxed text-white/80 sm:text-sm">
            Compromissos práticos combinados entre uma mentoria e outra para comprovar resultado real.
          </p>

          <div className="pt-1.5">
            <div className="flex items-center justify-between text-xs font-semibold text-white/90">
              <span>Progresso geral</span>
              <span>
                {completedCount}/{totalCount} concluído(s) ({progressPct}%)
              </span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full bg-[#F6D37E] transition-all"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        </div>
      </section>

      <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {[
          { key: 'all' as const, label: `Todos (${items.length})` },
          {
            key: 'member' as const,
            label: `50% Sua Parte (${items.filter((i) => i.owner_side === 'member').length})`,
          },
          {
            key: 'mentor' as const,
            label: `50% Entrega Camila (${items.filter((i) => i.owner_side === 'mentor').length})`,
          },
          {
            key: 'case_study' as const,
            label: `Estudos de Caso (${items.filter((i) => i.item_type === 'case_study').length})`,
          },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setFilter(tab.key)}
            className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
              filter === tab.key
                ? 'border-[#3E0049] bg-[#3E0049] text-white'
                : 'border-[#DFD2E3] bg-white text-[#433946] hover:border-[#3E0049]/50'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <Card padding="lg" className="text-center space-y-2">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F4ECF6] text-[#3E0049]">
            <ClipboardList className="h-6 w-6" />
          </div>
          <h2 className="font-display text-xl font-semibold text-[#3E0049]">
            Nenhum compromisso listado ainda
          </h2>
          <p className="mx-auto max-w-md text-xs leading-relaxed text-[#594E5C] sm:text-sm">
            Após cada sessão 1:1 com a Camila, seus combinados práticos e estudos de caso aparecerão
            aqui para acompanhamento passo a passo.
          </p>
        </Card>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => {
            const st = STATUS_META[item.status] ?? STATUS_META.pending;
            const isOpen = expandedId === item.id || item.item_type === 'case_study';
            const isDone = item.status === 'completed';

            return (
              <Card
                key={item.id}
                padding="sm"
                className={`space-y-3 transition sm:p-5 ${
                  isDone ? 'border-[#CFE3D8] bg-[#FAFDFB]' : 'border-[#E5DCE7] bg-white'
                }`}
              >
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    disabled={savingId === item.id}
                    onClick={() => void toggleCompleted(item)}
                    aria-label={isDone ? 'Reabrir compromisso' : 'Marcar como concluído'}
                    className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border-2 transition ${
                      isDone
                        ? 'border-[#1C6445] bg-[#1C6445] text-white'
                        : 'border-[#CBB9CE] bg-white text-transparent hover:border-[#3E0049]'
                    }`}
                  >
                    <Check className="h-4 w-4" />
                  </button>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={item.owner_side === 'member' ? 'plum' : 'gold'}>
                        {item.owner_side === 'member' ? '50% Sua Parte' : '50% Entrega Camila'}
                      </Badge>
                      {item.item_type === 'case_study' && (
                        <Badge tone="neutral">
                          <FileText className="mr-1 inline h-3 w-3" />
                          Estudo de Caso
                        </Badge>
                      )}
                      <Badge tone={st.tone}>{st.label}</Badge>
                    </div>

                    <h3
                      className={`text-[15px] font-semibold leading-snug ${
                        isDone ? 'text-[#4B6356] line-through' : 'text-[#1F1722]'
                      }`}
                    >
                      {item.title}
                    </h3>

                    {item.description && (
                      <p className="whitespace-pre-line text-xs leading-relaxed text-[#594E5C] sm:text-[13px]">
                        {item.description}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#665B69]">
                      {item.due_date && (
                        <span>Prazo combinado: {formatDateTimeSp(`${item.due_date}T12:00:00`).date}</span>
                      )}
                      {item.mentorship_title && (
                        <span className="inline-flex items-center gap-1 text-[#3E0049]">
                          <UserCheck className="h-3 w-3" />
                          {item.mentorship_title}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {item.mentor_feedback && (
                  <div className="rounded-xl border border-[#F0DCAD] bg-[#FBF4E3]/70 p-3">
                    <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#9A6306]">
                      <MessageSquareHeart className="h-3.5 w-3.5" />
                      Devolutiva da Camila
                    </p>
                    <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-[#3E0049] sm:text-[13px]">
                      {item.mentor_feedback}
                    </p>
                  </div>
                )}

                {item.owner_side === 'member' && (
                  <div className="border-t border-[#EFEAE4] pt-2.5">
                    {!isOpen ? (
                      <button
                        type="button"
                        onClick={() => setExpandedId(item.id)}
                        className="text-xs font-semibold text-[#3E0049] hover:underline"
                      >
                        {item.submission_text || item.submission_attachment_url
                          ? 'Ver / editar estudo de caso enviado →'
                          : '+ Registrar entrega ou estudo de caso'}
                      </button>
                    ) : (
                      <div className="space-y-2.5">
                        <Textarea
                          label={
                            item.item_type === 'case_study'
                              ? 'Seu estudo de caso / aplicação prática'
                              : 'Registro ou observação da execução'
                          }
                          placeholder="Conte como aplicou na prática, resultados observados ou dúvidas..."
                          rows={3}
                          value={draftTexts[item.id] ?? ''}
                          onChange={(e) =>
                            setDraftTexts((prev) => ({ ...prev, [item.id]: e.target.value }))
                          }
                        />

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#D4C4D8] bg-[#FAF8F5] px-3 py-2 text-xs font-semibold text-[#3E0049] hover:border-[#3E0049]">
                              <Upload className="h-3.5 w-3.5" />
                              {uploadingId === item.id ? 'Enviando...' : 'Anexar arquivo'}
                              <input
                                type="file"
                                className="hidden"
                                disabled={uploadingId === item.id}
                                onChange={(e) => void handleAttachmentUpload(item, e.target.files?.[0])}
                              />
                            </label>
                            {item.submission_attachment_url && (
                              <a
                                href={item.submission_attachment_url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-xs font-semibold text-[#1C6445] hover:underline"
                              >
                                <Download className="h-3.5 w-3.5" />
                                {item.submission_attachment_name || 'Baixar anexo enviado'}
                              </a>
                            )}
                          </div>

                          <Button
                            size="sm"
                            loading={savingId === item.id}
                            onClick={() => void submitReflection(item)}
                          >
                            <Send className="h-3.5 w-3.5" />
                            Enviar para Camila
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
