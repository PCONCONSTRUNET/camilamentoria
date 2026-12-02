import React, { useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileText,
  MessageSquareHeart,
  Plus,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Input, Select, Textarea } from '../ui/Input';
import { apiFetch, ApiError, formatDateTimeSp } from '../../lib/api';
import { useToast } from '../../context/ToastContext';
import type { MemberDiagnosticData } from '../member/MemberDiagnosticModal';
import type { ActionPlanItem } from '../../pages/member/MemberActionPlanPage';

interface AdminClientActionPlanPanelProps {
  clientId: string;
  diagnostic: MemberDiagnosticData | null;
  actionPlan: ActionPlanItem[];
  mentorships: Array<{ id: string; title: string; starts_at: string }>;
  onRefresh: () => Promise<void>;
}

export function AdminClientActionPlanPanel({
  clientId,
  diagnostic,
  actionPlan,
  mentorships,
  onRefresh,
}: AdminClientActionPlanPanelProps) {
  const { showToast } = useToast();
  const [ownerSide, setOwnerSide] = useState<'member' | 'mentor'>('member');
  const [itemType, setItemType] = useState<'task' | 'case_study'>('task');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [mentorshipId, setMentorshipId] = useState('');
  const [creating, setCreating] = useState(false);
  const [feedbackDrafts, setFeedbackDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      await apiFetch(`/api/admin/clients/${clientId}/action-plan`, {
        method: 'POST',
        body: JSON.stringify({
          ownerSide,
          itemType,
          title: title.trim(),
          description: description.trim(),
          dueDate: dueDate || null,
          mentorshipId: mentorshipId || null,
        }),
      });
      setTitle('');
      setDescription('');
      setDueDate('');
      setMentorshipId('');
      showToast('Compromisso adicionado ao Plano 50/50 da aluna!', 'success');
      await onRefresh();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao criar item.', 'error');
    } finally {
      setCreating(false);
    }
  }

  async function handleSaveFeedback(item: ActionPlanItem) {
    setBusyId(item.id);
    try {
      const mentorFeedback =
        feedbackDrafts[item.id] !== undefined ? feedbackDrafts[item.id] : item.mentor_feedback;
      await apiFetch(`/api/admin/clients/${clientId}/action-plan/${item.id}`, {
        method: 'PUT',
        body: JSON.stringify({ mentorFeedback }),
      });
      showToast('Devolutiva salva e notificada para a aluna!', 'success');
      await onRefresh();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao salvar feedback.', 'error');
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleComplete(item: ActionPlanItem) {
    setBusyId(item.id);
    try {
      await apiFetch(`/api/admin/clients/${clientId}/action-plan/${item.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          status: item.status === 'completed' ? 'pending' : 'completed',
        }),
      });
      await onRefresh();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao atualizar status.', 'error');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(itemId: string) {
    setBusyId(itemId);
    try {
      await apiFetch(`/api/admin/clients/${clientId}/action-plan/${itemId}`, {
        method: 'DELETE',
      });
      showToast('Item removido do Plano 50/50.', 'info');
      await onRefresh();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao remover item.', 'error');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* Positioning Diagnostic Summary */}
      <Card padding="sm" className="space-y-3 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFEAE4] pb-3">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="h-4 w-4 text-[#3E0049]" />
            <h2 className="text-base font-bold text-[#3E0049] sm:text-lg">
              Diagnóstico Inicial da Aluna
            </h2>
          </div>
          {diagnostic ? (
            <Badge tone="success">
              Enviado em {formatDateTimeSp(diagnostic.updated_at || diagnostic.submitted_at).date}
            </Badge>
          ) : (
            <Badge tone="warning">Aguardando preenchimento</Badge>
          )}
        </div>

        {!diagnostic ? (
          <p className="text-xs leading-relaxed text-[#665B69]">
            A aluna ainda não preencheu o formulário de diagnóstico inicial no /app antes da 1ª sessão 1:1.
          </p>
        ) : (
          <div className="grid gap-3 text-xs sm:grid-cols-2">
            <div className="rounded-xl bg-[#FAF8F5] p-3">
              <p className="font-semibold text-[#665B69]">Profissão / Área</p>
              <p className="mt-0.5 font-medium text-[#1F1722]">
                {diagnostic.profession}
                {diagnostic.experience_years ? ` • ${diagnostic.experience_years}` : ''}
              </p>
            </div>
            <div className="rounded-xl bg-[#FAF8F5] p-3">
              <p className="font-semibold text-[#665B69]">Momento Atual</p>
              <p className="mt-0.5 font-medium text-[#1F1722]">{diagnostic.current_stage}</p>
            </div>
            <div className="rounded-xl bg-[#FAF8F5] p-3 sm:col-span-2">
              <p className="font-semibold text-[#665B69]">Principal Desafio</p>
              <p className="mt-0.5 whitespace-pre-line text-[#1F1722]">{diagnostic.main_challenge}</p>
            </div>
            <div className="rounded-xl bg-[#FAF8F5] p-3 sm:col-span-2">
              <p className="font-semibold text-[#665B69]">Metas 3 a 6 meses</p>
              <p className="mt-0.5 whitespace-pre-line text-[#1F1722]">
                {diagnostic.goals_3_6_months}
              </p>
            </div>
            {diagnostic.current_services && (
              <div className="rounded-xl bg-[#FAF8F5] p-3">
                <p className="font-semibold text-[#665B69]">O que entrega hoje</p>
                <p className="mt-0.5 whitespace-pre-line text-[#1F1722]">
                  {diagnostic.current_services}
                </p>
              </div>
            )}
            {(diagnostic.media_presence || diagnostic.first_session_expectation) && (
              <div className="rounded-xl bg-[#FAF8F5] p-3">
                <p className="font-semibold text-[#665B69]">Mídia &amp; Expectativa 1ª Sessão</p>
                <p className="mt-0.5 text-[#1F1722]">
                  {[diagnostic.media_presence, diagnostic.first_session_expectation]
                    .filter(Boolean)
                    .join(' • ')}
                </p>
              </div>
            )}
          </div>
        )}
      </Card>

      {/* New 50/50 Commitment Form */}
      <Card padding="sm" className="space-y-3 sm:p-5">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[#A86F05]" />
          <h2 className="text-base font-bold text-[#3E0049] sm:text-lg">
            Novo Compromisso / Estudo de Caso (50/50)
          </h2>
        </div>

        <form onSubmit={handleCreate} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-4">
            <Select
              label="Responsável"
              value={ownerSide}
              onChange={(e) => setOwnerSide(e.target.value as 'member' | 'mentor')}
            >
              <option value="member">50% Aluna</option>
              <option value="mentor">50% Mentora (Camila)</option>
            </Select>
            <Select
              label="Tipo"
              value={itemType}
              onChange={(e) => setItemType(e.target.value as 'task' | 'case_study')}
            >
              <option value="task">Tarefa Prática</option>
              <option value="case_study">Estudo de Caso</option>
            </Select>
            <Input
              label="Prazo combinado"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
            <Select
              label="Vincular sessão"
              value={mentorshipId}
              onChange={(e) => setMentorshipId(e.target.value)}
            >
              <option value="">Geral</option>
              {mentorships.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title}
                </option>
              ))}
            </Select>
          </div>

          <Input
            label="Título do combinado *"
            placeholder="Ex.: Publicar 2 estudos de caso no Instagram + ajustar oferta"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
          <Textarea
            label="Orientações detalhadas"
            placeholder="Passo a passo acordado durante a sessão..."
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />

          <div className="flex justify-end">
            <Button type="submit" size="sm" loading={creating}>
              <Plus className="h-4 w-4" />
              Registrar no Plano 50/50
            </Button>
          </div>
        </form>
      </Card>

      {/* Action Plan Items List */}
      <div className="space-y-3">
        {actionPlan.length === 0 ? (
          <Card padding="sm">
            <p className="text-xs text-[#665B69]">
              Nenhum compromisso ou estudo de caso registrado para esta aluna ainda.
            </p>
          </Card>
        ) : (
          actionPlan.map((item) => {
            const feedbackValue =
              feedbackDrafts[item.id] !== undefined
                ? feedbackDrafts[item.id]
                : item.mentor_feedback ?? '';
            return (
              <Card key={item.id} padding="sm" className="space-y-3 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={item.owner_side === 'member' ? 'plum' : 'gold'}>
                        {item.owner_side === 'member' ? '50% Aluna' : '50% Mentora'}
                      </Badge>
                      {item.item_type === 'case_study' && (
                        <Badge tone="neutral">
                          <FileText className="mr-1 inline h-3 w-3" />
                          Estudo de Caso
                        </Badge>
                      )}
                      <Badge tone={item.status === 'completed' ? 'success' : 'warning'}>
                        {item.status === 'completed'
                          ? 'Concluído'
                          : item.status === 'submitted'
                            ? 'Enviado pela aluna'
                            : 'Pendente'}
                      </Badge>
                    </div>
                    <h3 className="text-sm font-bold text-[#1F1722] sm:text-base">{item.title}</h3>
                    {item.description && (
                      <p className="whitespace-pre-line text-xs text-[#594E5C]">{item.description}</p>
                    )}
                    {item.due_date && (
                      <p className="text-[11px] text-[#665B69]">
                        Prazo: {formatDateTimeSp(`${item.due_date}T12:00:00`).date}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant={item.status === 'completed' ? 'secondary' : 'outline'}
                      disabled={busyId === item.id}
                      onClick={() => void handleToggleComplete(item)}
                      className="text-xs"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {item.status === 'completed' ? 'Concluído' : 'Concluir'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busyId === item.id}
                      onClick={() => void handleDelete(item.id)}
                    >
                      <Trash2 className="h-4 w-4 text-[#9E2A3B]" />
                    </Button>
                  </div>
                </div>

                {(item.submission_text || item.submission_attachment_url) && (
                  <div className="space-y-2 rounded-xl border border-[#E5DCE7] bg-[#FAF8F5] p-3">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#3E0049]">
                      Entrega / Estudo de Caso da Aluna
                    </p>
                    {item.submission_text && (
                      <p className="whitespace-pre-line text-xs text-[#1F1722]">
                        {item.submission_text}
                      </p>
                    )}
                    {item.submission_attachment_url && (
                      <a
                        href={item.submission_attachment_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1C6445] hover:underline"
                      >
                        <Download className="h-3.5 w-3.5" />
                        {item.submission_attachment_name || 'Baixar arquivo enviado'}
                      </a>
                    )}
                  </div>
                )}

                <div className="space-y-2 border-t border-[#EFEAE4] pt-2.5">
                  <label className="flex items-center gap-1.5 text-[11px] font-semibold text-[#9A6306]">
                    <MessageSquareHeart className="h-3.5 w-3.5" />
                    Devolutiva / Orientação da Camila
                  </label>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                    <div className="flex-1">
                      <Textarea
                        rows={2}
                        placeholder="Registre seu feedback ou próximo ajuste..."
                        value={feedbackValue}
                        onChange={(e) =>
                          setFeedbackDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                        }
                      />
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={busyId === item.id}
                      onClick={() => void handleSaveFeedback(item)}
                      className="shrink-0"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Salvar devolutiva
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })
        )}
      </div>
    </div>
  );
}
