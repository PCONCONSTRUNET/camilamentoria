import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit2,
  ListFilter,
  Megaphone,
  MessageCircle,
  Plus,
  RefreshCw,
  Repeat,
  Search,
  Sparkles,
  UserCheck,
  Video,
} from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { BottomSheet } from '../../components/ui/BottomSheet';
import { PageSkeleton } from '../../components/ui/PageSkeleton';
import { LoadMoreFooter, useVisiblePagination } from '../../components/ui/LoadMoreFooter';
import { ChannelBrandIcon, GoogleMeetIcon, WhatsAppIcon } from '../../components/ui/BrandChannelIcon';
import { ClientSearchPicker } from '../../components/admin/ClientSearchPicker';
import {
  apiFetch,
  ApiError,
  BILLING_CYCLE_LABELS,
  formatDateTimeSp,
  formatPhoneBrMask,
  toSpInputDateAndTime,
  type BillingCycle,
} from '../../lib/api';
import { useLiveRefresh } from '../../lib/liveRefresh';
import { usePageLoading, usePageState } from '../../lib/pageCache';
import { useToast } from '../../context/ToastContext';

interface MentorshipRow {
  id: string;
  user_id: string;
  client_name: string;
  client_email: string;
  client_phone?: string;
  product_name?: string | null;
  billing_cycle?: BillingCycle | null;
  title: string;
  notes: string;
  starts_at: string;
  duration_minutes: number;
  status: 'scheduled' | 'completed' | 'canceled';
  meeting_channel?: 'meet' | 'whatsapp';
  conference_status: 'not_configured' | 'pending' | 'success' | 'failure' | 'manual';
  meet_url: string | null;
  manual_meet_url: string | null;
  integration_error: string | null;
  google_event_id: string | null;
}

interface ActiveEnrollmentInfo {
  user_id: string;
  product_id: string;
  product_name: string;
  individual_mentorships_granted: number;
  expires_at: string | null;
}

const CONF_LABEL: Record<
  MentorshipRow['conference_status'],
  { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' | 'plum' }
> = {
  success: { label: 'Meet gerado', tone: 'success' },
  pending: { label: 'Link em processamento', tone: 'warning' },
  not_configured: { label: 'Google não conectado', tone: 'neutral' },
  failure: { label: 'Falha na integração', tone: 'danger' },
  manual: { label: 'Link manual', tone: 'plum' },
};

const WEEKDAYS_PT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const RECURRING_CYCLES: BillingCycle[] = ['mensal', 'trimestral', 'semestral', 'anual', 'personalizado'];

function isRecurringCycle(cycle?: BillingCycle | null): boolean {
  return Boolean(cycle && RECURRING_CYCLES.includes(cycle));
}

function getRecurrenceBadge(cycle?: BillingCycle | null): {
  label: string;
  tone: 'plum' | 'gold' | 'neutral';
} {
  if (!cycle) return { label: 'Sem plano vinculado', tone: 'neutral' };
  if (cycle === 'avulsa') return { label: 'Avulsa / Única', tone: 'neutral' };
  return {
    label: `Recorrente • ${BILLING_CYCLE_LABELS[cycle] ?? cycle}`,
    tone: cycle === 'mensal' ? 'plum' : 'gold',
  };
}

function getTodaySpYmd(): string {
  return toSpInputDateAndTime(new Date().toISOString()).date;
}

function formatDayHeadingSp(ymd: string, todayYmd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 15, 0, 0));
  const weekday = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    weekday: 'long',
  }).format(dt);
  const brDate = `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
  const capitalized = weekday.charAt(0).toUpperCase() + weekday.slice(1);
  if (ymd === todayYmd) return `Hoje — ${capitalized}, ${brDate}`;
  return `${capitalized}, ${brDate}`;
}

export function AdminMentorshipsPage() {
  const { showToast } = useToast();
  const [list, setList] = usePageState<MentorshipRow[]>('admin/mentorships', 'list', []);
  const [activeEnrollments, setActiveEnrollments] = usePageState<ActiveEnrollmentInfo[]>('admin/mentorships', 'activeEnrollments', []);
  const [systemTitles, setSystemTitles] = usePageState<string[]>('admin/mentorships', 'systemTitles', []);
  const [clients, setClients] = usePageState<
    Array<{ id: string; full_name: string; email?: string; phone?: string; cpf?: string }>
  >('admin/mentorships', 'clients', []);
  const [loading, setLoading] = usePageLoading('admin/mentorships');

  // Calendar & Filters
  const todaySp = useMemo(() => getTodaySpYmd(), []);
  const [agendaView, setAgendaView] = useState<'calendar' | 'list'>('calendar');
  const [viewYear, setViewYear] = useState(() => Number(todaySp.slice(0, 4)));
  const [viewMonth, setViewMonth] = useState(() => Number(todaySp.slice(5, 7)) - 1); // 0-indexed
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'scheduled' | 'completed' | 'canceled'>('all');
  const [channelFilter, setChannelFilter] = useState<'all' | 'meet' | 'whatsapp'>('all');
  const [periodFilter, setPeriodFilter] = useState<'all' | 'today' | 'next7' | 'month'>('all');
  const [cycleFilter, setCycleFilter] = useState<string>('all');
  const [search, setSearch] = useState('');

  // Modal state
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [userId, setUserId] = useState('');
  const [title, setTitle] = useState('Mentoria Individual Integrativa');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('14:00');
  const [durationMinutes, setDurationMinutes] = useState(120);
  const [notes, setNotes] = useState('');
  const [manualMeetUrl, setManualMeetUrl] = useState('');
  const [status, setStatus] = useState<'scheduled' | 'completed' | 'canceled'>('scheduled');
  const [meetingChannel, setMeetingChannel] = useState<'meet' | 'whatsapp'>('meet');
  const [useGoogleMeet, setUseGoogleMeet] = useState(true);
  const [saving, setSaving] = useState(false);

  // Quick completed-session registration modal
  const [recordOpen, setRecordOpen] = useState(false);
  const [recordUserId, setRecordUserId] = useState('');
  const [selectedExistingMentorshipId, setSelectedExistingMentorshipId] = useState('');
  const [recordTitle, setRecordTitle] = useState('Sessão Mentoria ELO realizada');
  const [recordNotes, setRecordNotes] = useState('');
  const [recording, setRecording] = useState(false);

  function syncRecordSelectionForClient(
    targetUserId: string,
    sessionsSource: MentorshipRow[] = list,
    enrollmentsSource: ActiveEnrollmentInfo[] = activeEnrollments,
  ) {
    setRecordUserId(targetUserId);
    const scheduledForClient = sessionsSource.filter(
      (m) => m.user_id === targetUserId && m.status === 'scheduled',
    );
    if (scheduledForClient.length > 0) {
      const first = scheduledForClient[0];
      setSelectedExistingMentorshipId(first.id);
      setRecordTitle(first.title);
      setRecordNotes(first.notes ?? '');
      return;
    }

    setSelectedExistingMentorshipId('');
    setRecordNotes('');
    const doneCount = sessionsSource.filter(
      (m) => m.user_id === targetUserId && m.status === 'completed',
    ).length;
    const activePlan = enrollmentsSource.find((e) => e.user_id === targetUserId);
    if (activePlan) {
      const totalLabel =
        activePlan.individual_mentorships_granted > 0
          ? `/${activePlan.individual_mentorships_granted}`
          : '';
      setRecordTitle(`Sessão ${doneCount + 1}${totalLabel} — ${activePlan.product_name}`);
    } else {
      setRecordTitle('Sessão Mentoria ELO realizada');
    }
  }

  function openRecordModal() {
    const initialClientId = recordUserId || clients[0]?.id || '';
    syncRecordSelectionForClient(initialClientId, list, activeEnrollments);
    setRecordOpen(true);
  }

  async function loadAll() {
    if (list.length === 0) setLoading(true);
    try {
      const [mRes, cRes] = await Promise.all([
        apiFetch<{
          mentorships: MentorshipRow[];
          activeEnrollments?: ActiveEnrollmentInfo[];
          systemTitles?: string[];
        }>('/api/admin/mentorships'),
        apiFetch<{
          clients: Array<{ id: string; full_name: string; email?: string; phone?: string; cpf?: string }>;
        }>('/api/admin/clients'),
      ]);
      setList(mRes.mentorships);
      setActiveEnrollments(mRes.activeEnrollments ?? []);
      setSystemTitles(mRes.systemTitles ?? []);
      setClients(cRes.clients);
      if (!userId && cRes.clients[0]) setUserId(cRes.clients[0].id);
      if (!recordUserId && cRes.clients[0]) {
        syncRecordSelectionForClient(
          cRes.clients[0].id,
          mRes.mentorships,
          mRes.activeEnrollments ?? [],
        );
      }
    } finally {
      setLoading(false);
    }
  }

  useLiveRefresh(() => loadAll());

  useEffect(() => {
    void loadAll();
  }, []);

  function openNew(presetDate?: string) {
    setEditingId(null);
    setTitle('Mentoria Individual Integrativa');
    setDate(presetDate || selectedDate || todaySp);
    setTime('14:00');
    setDurationMinutes(120);
    setNotes('');
    setManualMeetUrl('');
    setStatus('scheduled');
    setMeetingChannel('meet');
    setUseGoogleMeet(true);
    setOpen(true);
  }

  function openEdit(m: MentorshipRow) {
    const sp = toSpInputDateAndTime(m.starts_at);
    setEditingId(m.id);
    setUserId(m.user_id);
    setTitle(m.title);
    setDate(sp.date);
    setTime(sp.time);
    setDurationMinutes(m.duration_minutes);
    setNotes(m.notes ?? '');
    setManualMeetUrl(m.manual_meet_url ?? '');
    setStatus(m.status);
    setMeetingChannel(m.meeting_channel === 'whatsapp' ? 'whatsapp' : 'meet');
    setOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingId) {
        await apiFetch(`/api/admin/mentorships/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify({
            title,
            date,
            time,
            durationMinutes: Number(durationMinutes),
            notes,
            status,
            meetingChannel,
            manualMeetUrl: manualMeetUrl || null,
          }),
        });
        showToast('Agendamento atualizado.', 'success');
      } else {
        await apiFetch('/api/admin/mentorships', {
          method: 'POST',
          body: JSON.stringify({
            userId,
            title,
            date,
            time,
            durationMinutes: Number(durationMinutes),
            notes,
            meetingChannel,
            manualMeetUrl: manualMeetUrl || null,
            useGoogleMeet: meetingChannel === 'meet' ? useGoogleMeet : false,
          }),
        });
        showToast('Mentoria individual agendada!', 'success');
      }
      setOpen(false);
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro no agendamento.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleRefreshConference(id: string) {
    try {
      await apiFetch(`/api/admin/mentorships/${id}/refresh-conference`, { method: 'POST' });
      showToast('Status da reunião atualizado junto ao Google.', 'info');
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao verificar Google Meet.', 'error');
    }
  }

  async function handleCompleteSession(id: string) {
    try {
      await apiFetch(`/api/admin/mentorships/${id}/complete`, { method: 'POST' });
      showToast('Sessão contabilizada como realizada para o admin e para a cliente!', 'success');
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao concluir sessão.', 'error');
    }
  }

  async function handleAnnounceSession(id: string) {
    try {
      await apiFetch(`/api/admin/mentorships/${id}/announce`, { method: 'POST' });
      showToast('Anúncio da sessão enviado para o app da cliente!', 'success');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao anunciar sessão.', 'error');
    }
  }

  async function handleRecordCompleted(e: React.FormEvent) {
    e.preventDefault();
    if (!recordUserId) return;
    setRecording(true);
    try {
      let completedTotal = 0;
      if (selectedExistingMentorshipId) {
        const res = await apiFetch<{ completedSessions?: number }>(
          `/api/admin/mentorships/${selectedExistingMentorshipId}/complete`,
          {
            method: 'POST',
            body: JSON.stringify({
              title: recordTitle,
              notes: recordNotes,
            }),
          },
        );
        completedTotal = res.completedSessions ?? 0;
      } else {
        const res = await apiFetch<{ completedSessions: number }>(
          '/api/admin/mentorships/record-completed',
          {
            method: 'POST',
            body: JSON.stringify({
              userId: recordUserId,
              title: recordTitle,
              notes: recordNotes,
              durationMinutes: 120,
            }),
          },
        );
        completedTotal = res.completedSessions;
      }
      setRecordOpen(false);
      setSelectedExistingMentorshipId('');
      setRecordNotes('');
      showToast(
        `Sessão realizada contabilizada! Total da cliente: ${completedTotal}/6 para certificado.`,
        'success'
      );
      await loadAll();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao registrar sessão.', 'error');
    } finally {
      setRecording(false);
    }
  }

  function buildWhatsappUrl(m: MentorshipRow, formattedFull: string, meetLink: string | null): string | null {
    const digits = String(m.client_phone || '').replace(/\D/g, '');
    if (!digits) return null;
    const target = digits.startsWith('55') ? digits : `55${digits}`;
    const firstName = m.client_name.split(' ')[0];
    const lines = [
      `Olá ${firstName}! Sua sessão da Mentoria ELO (${m.title}) está confirmada para ${formattedFull}.`,
      meetLink ? `Link da sala (Google Meet): ${meetLink}` : 'O link da sala já está disponível no seu portal.',
      'Nos vemos lá!',
    ];
    return `https://wa.me/${target}?text=${encodeURIComponent(lines.join(' '))}`;
  }

  // Group counts per day for calendar dots
  const sessionsByDay = useMemo(() => {
    const map = new Map<string, { scheduled: number; total: number }>();
    for (const m of list) {
      const ymd = toSpInputDateAndTime(m.starts_at).date;
      const cur = map.get(ymd) ?? { scheduled: 0, total: 0 };
      cur.total += 1;
      if (m.status === 'scheduled') cur.scheduled += 1;
      map.set(ymd, cur);
    }
    return map;
  }, [list]);

  // Calendar View list (filtered only by selected calendar day)
  const calendarList = useMemo(() => {
    if (!selectedDate) return list;
    return list.filter((m) => toSpInputDateAndTime(m.starts_at).date === selectedDate);
  }, [list, selectedDate]);

  // Dedicated Filtered Appointments View list
  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase();
    const nowMs = Date.now();
    const weekMs = nowMs + 7 * 86_400_000;
    const monthPrefix = todaySp.slice(0, 7);

    return list.filter((m) => {
      if (statusFilter !== 'all' && m.status !== statusFilter) return false;
      const ch = m.meeting_channel === 'whatsapp' ? 'whatsapp' : 'meet';
      if (channelFilter !== 'all' && ch !== channelFilter) return false;
      if (cycleFilter === 'recorrente' && !isRecurringCycle(m.billing_cycle)) return false;
      if (
        cycleFilter !== 'all' &&
        cycleFilter !== 'recorrente' &&
        (m.billing_cycle ?? 'sem_plano') !== cycleFilter
      ) {
        return false;
      }
      const mYmd = toSpInputDateAndTime(m.starts_at).date;
      if (periodFilter === 'today' && mYmd !== todaySp) return false;
      if (periodFilter === 'month' && !mYmd.startsWith(monthPrefix)) return false;
      if (periodFilter === 'next7') {
        const t = new Date(m.starts_at).getTime();
        if (t < nowMs - 3_600_000 || t > weekMs) return false;
      }
      if (q) {
        const hay = `${m.client_name} ${m.client_email} ${m.title} ${m.product_name ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [list, statusFilter, channelFilter, cycleFilter, periodFilter, search, todaySp]);

  function groupMentorshipsByDay(items: MentorshipRow[]) {
    const groups: Array<{ ymd: string; items: MentorshipRow[] }> = [];
    const index = new Map<string, MentorshipRow[]>();
    for (const m of items) {
      const ymd = toSpInputDateAndTime(m.starts_at).date;
      let arr = index.get(ymd);
      if (!arr) {
        arr = [];
        index.set(ymd, arr);
        groups.push({ ymd, items: arr });
      }
      arr.push(m);
    }
    return groups;
  }

  const calendarPage = useVisiblePagination(calendarList, `${agendaView}|${selectedDate}`);
  const filteredPage = useVisiblePagination(
    filteredList,
    `${agendaView}|${statusFilter}|${channelFilter}|${cycleFilter}|${periodFilter}|${search}`,
  );
  const calendarGroupedDays = useMemo(
    () => groupMentorshipsByDay(calendarPage.visibleItems),
    [calendarPage.visibleItems],
  );
  const filteredGroupedDays = useMemo(
    () => groupMentorshipsByDay(filteredPage.visibleItems),
    [filteredPage.visibleItems],
  );

  // KPI metrics
  const kpis = useMemo(() => {
    const scheduled = list.filter((m) => m.status === 'scheduled');
    const recurring = scheduled.filter((m) => isRecurringCycle(m.billing_cycle)).length;
    const completed = list.filter((m) => m.status === 'completed').length;
    const nowMs = Date.now();
    const weekMs = nowMs + 7 * 86_400_000;
    const next7Days = scheduled.filter((m) => {
      const t = new Date(m.starts_at).getTime();
      return t >= nowMs - 3_600_000 && t <= weekMs;
    }).length;
    return {
      scheduledCount: scheduled.length,
      recurringCount: recurring,
      next7DaysCount: next7Days,
      completedCount: completed,
    };
  }, [list]);

  // Monthly calendar cells
  const calendarDays = useMemo(() => {
    const firstWeekday = new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay();
    const totalDays = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();
    const cells: Array<{ day: number; ymd: string } | null> = [];
    for (let i = 0; i < firstWeekday; i += 1) cells.push(null);
    for (let d = 1; d <= totalDays; d += 1) {
      const ymd = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ day: d, ymd });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const monthLabel = useMemo(() => {
    const dt = new Date(Date.UTC(viewYear, viewMonth, 15));
    const label = new Intl.DateTimeFormat('pt-BR', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(dt);
    return label.charAt(0).toUpperCase() + label.slice(1);
  }, [viewYear, viewMonth]);

  function changeMonth(delta: -1 | 1) {
    const next = new Date(Date.UTC(viewYear, viewMonth + delta, 1));
    setViewYear(next.getUTCFullYear());
    setViewMonth(next.getUTCMonth());
  }

  function renderSessionGroups(groups: Array<{ ymd: string; items: MentorshipRow[] }>) {
    return (
      <div className="space-y-4">
        {groups.map((group) => (
          <div key={group.ymd} className="space-y-2.5">
            <div className="flex items-center justify-between px-1">
              <h3 className="font-display text-xl font-semibold text-[#3E0049]">
                {formatDayHeadingSp(group.ymd, todaySp)}
              </h3>
              <Badge tone="plum">
                {group.items.length} {group.items.length === 1 ? 'sessão' : 'sessões'}
              </Badge>
            </div>

            {group.items.map((m) => {
              const fmt = formatDateTimeSp(m.starts_at);
              const conf = CONF_LABEL[m.conference_status];
              const link = m.manual_meet_url || m.meet_url;
              const rec = getRecurrenceBadge(m.billing_cycle);
              return (
                <Card key={m.id} className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          tone={
                            m.status === 'scheduled'
                              ? 'gold'
                              : m.status === 'completed'
                                ? 'success'
                                : 'danger'
                          }
                        >
                          {m.status === 'scheduled'
                            ? 'Agendada'
                            : m.status === 'completed'
                              ? 'Realizada'
                              : 'Cancelada'}
                        </Badge>
                        <Badge tone={rec.tone}>{rec.label}</Badge>
                        <Badge tone={m.meeting_channel === 'whatsapp' ? 'success' : 'plum'}>
                          <ChannelBrandIcon
                            channel={m.meeting_channel === 'whatsapp' ? 'whatsapp' : 'meet'}
                            size={12}
                          />
                          {m.meeting_channel === 'whatsapp' ? 'Via WhatsApp' : 'Via Google Meet'}
                        </Badge>
                        <Badge tone={conf.tone}>{conf.label}</Badge>
                      </div>

                      <h4 className="text-base font-semibold text-[#1F1722]">{m.title}</h4>
                      <p className="text-sm text-[#433946]">
                        Cliente: <strong className="text-[#1F1722]">{m.client_name}</strong> •{' '}
                        {m.client_email}
                        {m.client_phone ? ` • ${formatPhoneBrMask(m.client_phone)}` : ''}
                      </p>
                      {m.product_name && (
                        <p className="text-xs font-medium text-[#594E5C]">
                          Plano: <span className="text-[#3E0049]">{m.product_name}</span>
                        </p>
                      )}
                    </div>

                    <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto">
                      {m.conference_status === 'pending' && m.google_event_id && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void handleRefreshConference(m.id)}
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          Verificar link
                        </Button>
                      )}
                      {m.status === 'scheduled' && (
                        <>
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={() => void handleCompleteSession(m.id)}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Concluir sessão
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void handleAnnounceSession(m.id)}
                          >
                            <Megaphone className="h-3.5 w-3.5" />
                            Anunciar no App
                          </Button>
                        </>
                      )}
                      {(() => {
                        const waUrl = buildWhatsappUrl(m, fmt.full, link);
                        return waUrl ? (
                          <a href={waUrl} target="_blank" rel="noreferrer">
                            <Button size="sm" variant="outline">
                              <WhatsAppIcon size={15} />
                              WhatsApp
                            </Button>
                          </a>
                        ) : null;
                      })()}
                      <Button size="sm" variant="secondary" onClick={() => openEdit(m)}>
                        <Edit2 className="h-3.5 w-3.5" />
                        Gerenciar
                      </Button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFEAE4] pt-2.5 text-xs">
                    <span className="flex items-center gap-1.5 font-semibold text-[#3E0049]">
                      <Calendar className="h-4 w-4 text-[#C98C0E]" />
                      {fmt.full} ({m.duration_minutes} min)
                    </span>
                    {link ? (
                      <a
                        href={link}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 font-semibold text-[#1C6445] hover:underline"
                      >
                        <ChannelBrandIcon
                          channel={m.meeting_channel === 'whatsapp' ? 'whatsapp' : 'meet'}
                          size={16}
                        />
                        Acessar sala
                      </a>
                    ) : (
                      <span className="text-[#594E5C]">
                        {m.integration_error || 'Sem link definido'}
                      </span>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-fade-slide">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#3E0049] sm:text-3xl">
            {agendaView === 'calendar' ? 'Agenda de Mentorias 1:1' : 'Agendamentos & Filtros'}
          </h1>
          <p className="text-xs text-[#433946] sm:text-sm">
            {agendaView === 'calendar'
              ? 'Calendário padrão da mentoria. Clique em um dia para filtrar ou abra a lista completa.'
              : 'Visualize somente os agendamentos com filtros por cliente, status, plano, canal e período.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            className="whitespace-nowrap text-xs sm:text-sm"
            onClick={() => setAgendaView((prev) => (prev === 'calendar' ? 'list' : 'calendar'))}
          >
            {agendaView === 'calendar' ? (
              <>
                <ListFilter className="h-4 w-4 shrink-0" />
                Ver Agendamentos ({list.length})
              </>
            ) : (
              <>
                <CalendarDays className="h-4 w-4 shrink-0" />
                Voltar ao Calendário
              </>
            )}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            className="whitespace-nowrap text-xs sm:text-sm"
            onClick={openRecordModal}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            Registrar sessão feita
          </Button>
          <Button
            size="sm"
            className="whitespace-nowrap text-xs sm:text-sm"
            onClick={() => openNew()}
          >
            <Plus className="h-4 w-4 shrink-0" />
            Agendar mentoria
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
        <Card padding="sm" className="border-t-[3px] border-t-[#C98C0E] p-3 sm:p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-[11px] font-semibold text-[#594E5C] sm:text-xs">Agendadas</p>
              <p className="mt-1 text-lg font-bold text-[#3E0049] sm:text-xl">{kpis.scheduledCount}</p>
            </div>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FEF6E6] text-[#945D06] sm:h-9 sm:w-9 sm:rounded-xl">
              <CalendarDays className="h-4 w-4" />
            </span>
          </div>
        </Card>

        <Card padding="sm" className="border-t-[3px] border-t-[#3E0049] p-3 sm:p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-[11px] font-semibold text-[#594E5C] sm:text-xs">Recorrentes</p>
              <p className="mt-1 text-lg font-bold text-[#3E0049] sm:text-xl">{kpis.recurringCount}</p>
              <p className="truncate text-[10px] text-[#594E5C] sm:text-[11px]">Mensal / Anual</p>
            </div>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F4ECF6] text-[#3E0049] sm:h-9 sm:w-9 sm:rounded-xl">
              <Repeat className="h-4 w-4" />
            </span>
          </div>
        </Card>

        <Card padding="sm" className="border-t-[3px] border-t-[#1C6445] p-3 sm:p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-[11px] font-semibold text-[#594E5C] sm:text-xs">Próx. 7 dias</p>
              <p className="mt-1 text-lg font-bold text-[#1C6445] sm:text-xl">{kpis.next7DaysCount}</p>
            </div>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#ECF7F1] text-[#1C6445] sm:h-9 sm:w-9 sm:rounded-xl">
              <Clock className="h-4 w-4" />
            </span>
          </div>
        </Card>

        <Card padding="sm" className="border-t-[3px] border-t-[#6B5A70]">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-[#594E5C]">Realizadas</p>
              <p className="mt-1 text-xl font-bold text-[#1F1722]">{kpis.completedCount}</p>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F3EFEA] text-[#3E0049]">
              <UserCheck className="h-4 w-4" />
            </span>
          </div>
        </Card>
      </div>

      {agendaView === 'calendar' ? (
        /* Default Standard Calendar View */
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Left: Visual Month Calendar */}
          <Card className="h-fit space-y-3 lg:col-span-5 xl:col-span-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-2xl font-semibold text-[#3E0049]">{monthLabel}</h2>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Mês anterior"
                  onClick={() => changeMonth(-1)}
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#D4C4D8] bg-white text-[#3E0049] hover:bg-[#FAF6FB]"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setViewYear(Number(todaySp.slice(0, 4)));
                    setViewMonth(Number(todaySp.slice(5, 7)) - 1);
                    setSelectedDate('');
                  }}
                  className="rounded-xl border border-[#D4C4D8] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#3E0049] hover:bg-[#FAF6FB]"
                >
                  Hoje
                </button>
                <button
                  type="button"
                  aria-label="Próximo mês"
                  onClick={() => changeMonth(1)}
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#D4C4D8] bg-white text-[#3E0049] hover:bg-[#FAF6FB]"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold uppercase tracking-wide text-[#594E5C]">
              {WEEKDAYS_PT.map((w) => (
                <div key={w} className="py-1">
                  {w}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {calendarDays.map((cell, idx) => {
                if (!cell) return <div key={`empty-${idx}`} className="h-11" />;
                const info = sessionsByDay.get(cell.ymd);
                const isSelected = selectedDate === cell.ymd;
                const isToday = cell.ymd === todaySp;
                return (
                  <button
                    key={cell.ymd}
                    type="button"
                    onClick={() => setSelectedDate(isSelected ? '' : cell.ymd)}
                    className={`relative flex h-11 flex-col items-center justify-center rounded-xl border text-xs font-semibold transition ${
                      isSelected
                        ? 'border-[#3E0049] bg-[#3E0049] text-white shadow-xs'
                        : info
                          ? 'border-[#E2C275] bg-[#FFFDF6] text-[#3E0049] hover:border-[#3E0049]'
                          : isToday
                            ? 'border-[#B69BC0] bg-[#FAF6FB] text-[#3E0049]'
                            : 'border-transparent bg-white text-[#1F1722] hover:bg-[#FAF6FB]'
                    }`}
                  >
                    <span>{cell.day}</span>
                    {info && (
                      <span
                        className={`mt-0.5 h-1.5 w-1.5 rounded-full ${
                          isSelected
                            ? 'bg-[#DDA222]'
                            : info.scheduled > 0
                              ? 'bg-[#C98C0E]'
                              : 'bg-[#1C6445]'
                        }`}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFEAE4] pt-3 text-[11px] text-[#594E5C]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#C98C0E]" /> Dia com sessão agendada
              </span>
              {selectedDate ? (
                <button
                  type="button"
                  onClick={() => setSelectedDate('')}
                  className="font-semibold text-[#3E0049] underline"
                >
                  Limpar dia selecionado
                </button>
              ) : (
                <span>Toque no dia para ver o dia</span>
              )}
            </div>
          </Card>

          {/* Right: Selected Day or Chronological Calendar Agenda */}
          <div className="space-y-4 lg:col-span-7 xl:col-span-8">
            {selectedDate && (
              <Card padding="sm" className="flex flex-wrap items-center justify-between gap-2 border-[#DFCFE4] bg-[#FAF6FB] text-xs">
                <span className="font-semibold text-[#3E0049]">
                  Dia selecionado: {formatDayHeadingSp(selectedDate, todaySp)}
                </span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => openNew(selectedDate)}
                    className="font-semibold text-[#A86F05] underline"
                  >
                    + Agendar neste dia
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedDate('')}
                    className="font-semibold text-[#3E0049] underline"
                  >
                    Ver todos os dias
                  </button>
                </div>
              </Card>
            )}

            {loading ? (
              <PageSkeleton variant="list" />
            ) : calendarGroupedDays.length === 0 ? (
              <Card className="space-y-3 py-8 text-center">
                <Sparkles className="mx-auto h-6 w-6 text-[#A86F05]" />
                <p className="text-sm font-medium text-[#433946]">
                  {selectedDate
                    ? 'Nenhuma mentoria marcada para esta data.'
                    : 'Nenhuma mentoria agendada no calendário.'}
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  <Button size="sm" variant="secondary" onClick={() => openNew(selectedDate || undefined)}>
                    <Plus className="h-4 w-4" />
                    Agendar primeira mentoria
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setAgendaView('list')}>
                    <ListFilter className="h-4 w-4" />
                    Abrir agenda de filtros
                  </Button>
                </div>
              </Card>
            ) : (
              <div className="space-y-4">
                {renderSessionGroups(calendarGroupedDays)}
                <LoadMoreFooter
                  visibleCount={calendarPage.visibleCount}
                  totalCount={calendarPage.totalCount}
                  onShowMore={calendarPage.showMore}
                  onShowAll={calendarPage.showAll}
                  itemLabel="sessões"
                />
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Dedicated Filtered Appointments View (No Calendar Grid) */
        <div className="space-y-4">
          <Card padding="sm" className="space-y-3">
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#665B69]" />
                <input
                  type="text"
                  placeholder="Buscar cliente, e-mail ou sessão..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border-[1.5px] border-[#C9BCCB] bg-white pl-9 pr-3 text-sm text-[#1F1722] outline-none focus:border-[#3E0049]"
                />
              </div>

              <Select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              >
                <option value="all">Todos os status</option>
                <option value="scheduled">Agendadas</option>
                <option value="completed">Realizadas</option>
                <option value="canceled">Canceladas</option>
              </Select>

              <Select
                value={channelFilter}
                onChange={(e) => setChannelFilter(e.target.value as typeof channelFilter)}
              >
                <option value="all">Todos os canais</option>
                <option value="meet">Google Meet</option>
                <option value="whatsapp">WhatsApp</option>
              </Select>

              <Select value={cycleFilter} onChange={(e) => setCycleFilter(e.target.value)}>
                <option value="all">Todas as recorrências</option>
                <option value="recorrente">Somente recorrentes</option>
                <option value="mensal">Mensal</option>
                <option value="trimestral">Trimestral</option>
                <option value="semestral">Semestral</option>
                <option value="anual">Anual</option>
                <option value="avulsa">Avulsa / Única</option>
              </Select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFEAE4] pt-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { key: 'all', label: 'Todo período' },
                    { key: 'today', label: 'Hoje' },
                    { key: 'next7', label: 'Próx. 7 dias' },
                    { key: 'month', label: 'Este mês' },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => setPeriodFilter(p.key)}
                    className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                      periodFilter === p.key
                        ? 'border-[#3E0049] bg-[#3E0049] text-white'
                        : 'border-[#DFD2E3] bg-white text-[#594E5C] hover:border-[#3E0049]'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              {(search ||
                statusFilter !== 'all' ||
                channelFilter !== 'all' ||
                cycleFilter !== 'all' ||
                periodFilter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setStatusFilter('all');
                    setChannelFilter('all');
                    setCycleFilter('all');
                    setPeriodFilter('all');
                  }}
                  className="text-xs font-semibold text-[#3E0049] underline"
                >
                  Limpar filtros
                </button>
              )}
            </div>
          </Card>

          {loading ? (
            <PageSkeleton variant="list" />
          ) : filteredGroupedDays.length === 0 ? (
            <Card className="space-y-3 py-8 text-center">
              <Sparkles className="mx-auto h-6 w-6 text-[#A86F05]" />
              <p className="text-sm font-medium text-[#433946]">
                Nenhum agendamento encontrado com esses filtros.
              </p>
              <Button size="sm" variant="secondary" onClick={() => openNew()}>
                <Plus className="h-4 w-4" />
                Agendar primeira mentoria
              </Button>
            </Card>
          ) : (
            <div className="space-y-4">
              {renderSessionGroups(filteredGroupedDays)}
              <LoadMoreFooter
                visibleCount={filteredPage.visibleCount}
                totalCount={filteredPage.totalCount}
                onShowMore={filteredPage.showMore}
                onShowAll={filteredPage.showAll}
                itemLabel="sessões"
              />
            </div>
          )}
        </div>
      )}

      <BottomSheet
        open={open}
        onClose={() => setOpen(false)}
        title={editingId ? 'Gerenciar Mentoria' : 'Agendar Mentoria Individual'}
        subtitle="Horário interpretado em America/Sao_Paulo"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {!editingId && (
            <>
              <ClientSearchPicker
                label="Cliente"
                clients={clients}
                value={userId}
                onChange={(nextId) => setUserId(nextId)}
              />
              {(() => {
                const clientPlans = activeEnrollments.filter((e) => e.user_id === userId);
                const doneCount = list.filter(
                  (m) => m.user_id === userId && m.status === 'completed',
                ).length;
                const scheduledCount = list.filter(
                  (m) => m.user_id === userId && m.status === 'scheduled',
                ).length;
                return (
                  <div className="rounded-xl border border-[#E8E1D9] bg-[#FAF8F5] px-3 py-2 text-xs text-[#564D58] space-y-1">
                    {clientPlans.length > 0 ? (
                      <p>
                        Plano ativo:{' '}
                        <strong className="text-[#3E0049]">{clientPlans[0].product_name}</strong> •{' '}
                        {doneCount} realizada(s) / {scheduledCount} agendada(s)
                      </p>
                    ) : (
                      <p>
                        Sem pacote ativo vinculado • {doneCount} realizada(s) / {scheduledCount}{' '}
                        agendada(s)
                      </p>
                    )}
                    {systemTitles.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <span className="text-[11px] font-semibold text-[#665B69]">
                          Puxar do sistema:
                        </span>
                        {systemTitles.slice(0, 4).map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => setTitle(t)}
                            className="rounded-full border border-[#D4C4D8] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#3E0049] hover:bg-[#FAF6FB]"
                          >
                            {t}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}
            </>
          )}
          <Input
            label="Título da mentoria"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input label="Data" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
            <Input label="Horário" type="time" value={time} onChange={(e) => setTime(e.target.value)} required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Duração (min — mín. 2h)"
              type="number"
              min={120}
              max={480}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Number(e.target.value))}
              hint="Mínimo obrigatório: 120 min (2 horas)"
              required
            />
            {editingId && (
              <Select label="Status" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
                <option value="scheduled">Agendada</option>
                <option value="completed">Realizada</option>
                <option value="canceled">Cancelada</option>
              </Select>
            )}
          </div>
          <div className="space-y-2">
            <label className="block text-sm font-medium text-[#1F1722]">
              Onde será realizada a sessão?
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setMeetingChannel('meet');
                  setUseGoogleMeet(true);
                }}
                className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-3 text-sm font-semibold transition ${
                  meetingChannel === 'meet'
                    ? 'border-[#3E0049] bg-[#3E0049] text-white'
                    : 'border-[#DDD3C8] bg-white text-[#433946] hover:bg-[#FAF6F1]'
                }`}
              >
                <GoogleMeetIcon size={18} />
                Google Meet
              </button>
              <button
                type="button"
                onClick={() => {
                  setMeetingChannel('whatsapp');
                  setUseGoogleMeet(false);
                }}
                className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border px-3 text-sm font-semibold transition ${
                  meetingChannel === 'whatsapp'
                    ? 'border-[#1C6445] bg-[#1C6445] text-white'
                    : 'border-[#DDD3C8] bg-white text-[#433946] hover:bg-[#F4FBF7]'
                }`}
              >
                <WhatsAppIcon size={18} />
                WhatsApp
              </button>
            </div>
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                meetingChannel === 'whatsapp'
                  ? 'border-[#CFEAD9] bg-[#F4FBF7] text-[#17553B]'
                  : 'border-[#DFD2E3] bg-[#FAF6FB] text-[#3E0049]'
              }`}
            >
              {meetingChannel === 'whatsapp'
                ? 'Esta sessão será realizada pelo WhatsApp. A cliente receberá a confirmação e verá no portal que o atendimento acontecerá via WhatsApp.'
                : 'Esta sessão será realizada pelo Google Meet (sala de vídeo).'}
            </div>
          </div>

          {!editingId && meetingChannel === 'meet' && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={useGoogleMeet}
                onChange={(e) => setUseGoogleMeet(e.target.checked)}
                className="h-4 w-4 accent-[#3E0049]"
              />
              <span>Criar evento no Google Calendar & Google Meet automaticamente</span>
            </label>
          )}
          <Input
            label={
              meetingChannel === 'whatsapp'
                ? 'Link direto do WhatsApp (opcional — vazio usa o oficial)'
                : 'Link manual do Google Meet (alternativo)'
            }
            type="url"
            placeholder={
              meetingChannel === 'whatsapp'
                ? 'https://wa.me/55...'
                : 'https://meet.google.com/...'
            }
            value={manualMeetUrl}
            onChange={(e) => setManualMeetUrl(e.target.value)}
          />
          <Textarea label="Observações" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          <Button type="submit" fullWidth size="lg" loading={saving}>
            <CheckCircle2 className="h-4 w-4" />
            {editingId ? 'Salvar alterações' : 'Confirmar agendamento'}
          </Button>
        </form>
      </BottomSheet>

      <BottomSheet
        open={recordOpen}
        onClose={() => setRecordOpen(false)}
        title="Contabilizar sessão realizada"
      >
        <form onSubmit={handleRecordCompleted} className="space-y-4">
          <p className="text-xs leading-relaxed text-[#433946]">
            Puxe uma sessão já agendada no perfil da cliente, selecione um modelo do sistema ou
            registre uma nova sessão realizada para atualizar a meta do certificado.
          </p>
          <ClientSearchPicker
            label="Cliente"
            clients={clients}
            value={recordUserId}
            onChange={(nextId) => syncRecordSelectionForClient(nextId)}
          />

          {(() => {
            const clientScheduled = list.filter(
              (m) => m.user_id === recordUserId && m.status === 'scheduled',
            );
            const clientPlans = activeEnrollments.filter((e) => e.user_id === recordUserId);
            const doneCount = list.filter(
              (m) => m.user_id === recordUserId && m.status === 'completed',
            ).length;
            const suggestedTitles = Array.from(
              new Set([
                ...clientPlans.map((p) => {
                  const totalLabel =
                    p.individual_mentorships_granted > 0
                      ? `/${p.individual_mentorships_granted}`
                      : '';
                  return `Sessão ${doneCount + 1}${totalLabel} — ${p.product_name}`;
                }),
                ...systemTitles,
              ]),
            );

            return (
              <div className="space-y-3">
                {/* Active plan summary for selected client */}
                <div className="rounded-xl border border-[#E8E1D9] bg-[#FAF8F5] px-3 py-2 text-xs text-[#564D58]">
                  {clientPlans.length > 0 ? (
                    <p>
                      Plano ativo:{' '}
                      <strong className="text-[#3E0049]">{clientPlans[0].product_name}</strong> •{' '}
                      {doneCount} realizada(s) • {clientScheduled.length} agendada(s)
                    </p>
                  ) : (
                    <p>
                      Sessões no perfil: {doneCount} realizada(s) • {clientScheduled.length}{' '}
                      agendada(s)
                    </p>
                  )}
                </div>

                {/* Pull active scheduled session from client's profile OR create new */}
                <div className="space-y-1.5">
                  <Select
                    label={
                      clientScheduled.length > 0
                        ? `Puxar sessão ativa/agendada do perfil (${clientScheduled.length})`
                        : 'Sessão do perfil da cliente'
                    }
                    value={selectedExistingMentorshipId}
                    onChange={(e) => {
                      const nextMentorshipId = e.target.value;
                      setSelectedExistingMentorshipId(nextMentorshipId);
                      const picked = clientScheduled.find((m) => m.id === nextMentorshipId);
                      if (picked) {
                        setRecordTitle(picked.title);
                        setRecordNotes(picked.notes ?? '');
                      } else if (clientPlans[0]) {
                        const totalLabel =
                          clientPlans[0].individual_mentorships_granted > 0
                            ? `/${clientPlans[0].individual_mentorships_granted}`
                            : '';
                        setRecordTitle(
                          `Sessão ${doneCount + 1}${totalLabel} — ${clientPlans[0].product_name}`,
                        );
                        setRecordNotes('');
                      } else {
                        setRecordTitle('Sessão Mentoria ELO realizada');
                        setRecordNotes('');
                      }
                    }}
                  >
                    {clientScheduled.map((m) => (
                      <option key={m.id} value={m.id}>
                        Agendada: {m.title} ({formatDateTimeSp(m.starts_at).full})
                      </option>
                    ))}
                    <option value="">
                      {clientScheduled.length > 0
                        ? '+ Não usar agendamento — registrar nova sessão avulsa'
                        : 'Nova sessão realizada (nenhuma agendada ativa no perfil)'}
                    </option>
                  </Select>
                </div>

                {/* Quick-pick from system session titles */}
                {suggestedTitles.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="block text-xs font-medium text-[#564D58]">
                      Puxar título / sessão já cadastrada no sistema
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {suggestedTitles.slice(0, 6).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setRecordTitle(t)}
                          className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                            recordTitle === t
                              ? 'border-[#3E0049] bg-[#3E0049] text-white'
                              : 'border-[#D4C4D8] bg-white text-[#3E0049] hover:bg-[#FAF6FB]'
                          }`}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          <Input
            label="Título / Tema da sessão"
            value={recordTitle}
            onChange={(e) => setRecordTitle(e.target.value)}
            required
          />
          <Textarea
            label="Anotações da sessão (opcional)"
            rows={2}
            value={recordNotes}
            onChange={(e) => setRecordNotes(e.target.value)}
          />
          <Button type="submit" fullWidth size="lg" loading={recording}>
            <CheckCircle2 className="h-4 w-4" />
            {selectedExistingMentorshipId
              ? 'Concluir sessão selecionada do perfil'
              : 'Contabilizar +1 sessão realizada'}
          </Button>
        </form>
      </BottomSheet>
    </div>
  );
}
