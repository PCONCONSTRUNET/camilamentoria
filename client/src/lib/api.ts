export class ApiError extends Error {
  status: number;
  data?: unknown;

  constructor(message: string, status: number, data?: unknown) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const isFormData = typeof FormData !== 'undefined' && init.body instanceof FormData;
  const headers: Record<string, string> = isFormData
    ? {}
    : { 'Content-Type': 'application/json' };

  if (init.headers) {
    Object.assign(headers, init.headers);
  }

  const res = await fetch(path, {
    ...init,
    headers,
    credentials: 'include',
  });

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = { error: text };
    }
  }

  if (!res.ok) {
    throw new ApiError(
      typeof parsed.error === 'string' ? parsed.error : `Erro na requisição (${res.status})`,
      res.status,
      parsed,
    );
  }

  return parsed as T;
}

export type BillingCycle =
  | 'avulsa'
  | 'mensal'
  | 'trimestral'
  | 'semestral'
  | 'anual'
  | 'personalizado';

export type MentorshipFormat = 'individual' | 'grupo' | 'hibrida' | 'conteudo';

export interface PublicProduct {
  id: string;
  slug: string;
  name: string;
  description: string;
  cover_image_url: string | null;
  price_cents: number;
  original_price_cents?: number | null;
  billing_cycle?: BillingCycle;
  mentorship_format?: MentorshipFormat;
  individual_mentorships_count: number;
  group_mentorships_access: boolean;
  access_duration_days: number | null;
  featured: boolean;
  show_on_landing?: boolean;
}

export interface MentorCertificate {
  id: string;
  title: string;
  institution: string;
  issued_year: string;
  description: string;
  file_url: string;
  mime_type: string;
  featured?: boolean;
  sort_order: number;
}

export interface TestimonialItem {
  id: string;
  user_id?: string | null;
  author_name: string;
  author_role: string;
  quote: string;
  rating: number;
  photos?: string[];
  status?: 'pending' | 'approved' | 'rejected';
  featured?: boolean;
  sort_order: number;
}

export const BILLING_CYCLE_LABELS: Record<BillingCycle, string> = {
  avulsa: 'Avulsa / Única',
  mensal: 'Mensal',
  trimestral: 'Trimestral',
  semestral: 'Semestral',
  anual: 'Anual',
  personalizado: 'Personalizado',
};

export const BILLING_CYCLE_SUFFIX: Record<BillingCycle, string> = {
  avulsa: '',
  mensal: ' / mês',
  trimestral: ' / trimestre',
  semestral: ' / semestre',
  anual: ' / ano',
  personalizado: '',
};

export const BILLING_CYCLE_DAYS: Record<BillingCycle, number | null> = {
  avulsa: null,
  mensal: 30,
  trimestral: 90,
  semestral: 180,
  anual: 365,
  personalizado: 60,
};

export const MENTORSHIP_FORMAT_LABELS: Record<MentorshipFormat, string> = {
  individual: 'Mentoria Individual 1:1',
  grupo: 'Mentoria Individual 1:1',
  hibrida: 'Mentoria Individual + Cursos',
  conteudo: 'Curso / Conteúdos (Sem sessões)',
};

export function formatCurrencyBrl(cents: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format((cents ?? 0) / 100);
}

export function formatPriceWithCycle(cents: number, cycle?: string): string {
  const base = formatCurrencyBrl(cents);
  const suffix = BILLING_CYCLE_SUFFIX[(cycle as BillingCycle) ?? 'avulsa'] ?? '';
  return `${base}${suffix}`;
}

export function formatDateTimeSp(isoUtc: string): { date: string; time: string; full: string } {
  const d = new Date(isoUtc);
  const date = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
  const time = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
  return { date, time, full: `${date} às ${time}` };
}

export function toSpInputDateAndTime(isoUtc: string): { date: string; time: string } {
  const d = new Date(isoUtc);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const hour = map.hour === '24' ? '00' : map.hour;
  return {
    date: `${map.year}-${map.month}-${map.day}`,
    time: `${hour}:${map.minute}`,
  };
}

export function formatCountdown(targetIso: string, nowMs = Date.now()): string {
  const diff = new Date(targetIso).getTime() - nowMs;
  if (diff <= 0) return 'Disponível / Em andamento';
  const totalMinutes = Math.floor(diff / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const mins = totalMinutes % 60;
  const secs = Math.floor((diff % 60_000) / 1000);

  if (days > 0) return `Em ${days}d ${hours}h ${mins}min`;
  if (hours > 0) return `Em ${hours}h ${String(mins).padStart(2, '0')}min`;
  return `Em ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

/** Auto-formats Brazilian CPF while typing: 000.000.000-00 */
export function formatCpfMask(value: string): string {
  const d = value.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

/** Validates a Brazilian CPF using mod-11 check digits. */
export function isValidCpf(value: string): boolean {
  const digits = value.replace(/\D/g, '');
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i += 1) sum += Number(digits[i]) * (10 - i);
  let check1 = (sum * 10) % 11;
  if (check1 === 10) check1 = 0;
  if (check1 !== Number(digits[9])) return false;
  sum = 0;
  for (let i = 0; i < 10; i += 1) sum += Number(digits[i]) * (11 - i);
  let check2 = (sum * 10) % 11;
  if (check2 === 10) check2 = 0;
  return check2 === Number(digits[10]);
}

/** Auto-formats Brazilian phone/WhatsApp: (11) 99999-9999 or +55 (11) 99999-9999 */
export function formatPhoneBrMask(value: string): string {
  const d = value.replace(/\D/g, '').slice(0, 13);
  if (!d) return '';
  if (d.length > 11 && d.startsWith('55')) {
    const local = d.slice(2);
    const ddd = local.slice(0, 2);
    const rest = local.slice(2);
    if (rest.length <= 4) return `+55 (${ddd}) ${rest}`;
    if (rest.length <= 8) return `+55 (${ddd}) ${rest.slice(0, 4)}-${rest.slice(4)}`;
    return `+55 (${ddd}) ${rest.slice(0, 5)}-${rest.slice(5, 9)}`;
  }
  if (d.length <= 2) return `(${d}`;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7, 11)}`;
}

/** Formats integer cents into a BRL editable input string: 199700 -> "1.997,00" */
export function formatCentsAsInputBrl(cents: number): string {
  const safe = Math.max(0, Math.round(cents || 0));
  return (safe / 100).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/** Auto-formats typed digits as BRL decimal currency: "199700" -> "1.997,00" */
export function formatCurrencyMask(value: string): string {
  const digits = value.replace(/\D/g, '');
  if (!digits) return '0,00';
  return formatCentsAsInputBrl(Number(digits));
}

/** Parses formatted BRL input ("1.997,00" or "497,00") to integer cents. */
export function parseBrlToCents(value: string): number {
  const digits = value.replace(/\D/g, '');
  return digits ? Number(digits) : 0;
}

const AUDIT_ACTION_LABELS_PT: Record<string, string> = {
  'admin.login': 'Login administrativo',
  'member.login': 'Login de aluna',
  'auth.login': 'Acesso realizado',
  'auth.logout': 'Sessão encerrada',
  'auth.password_reset': 'Senha redefinida',
  'client.created': 'Cliente cadastrada',
  'client.updated': 'Cadastro atualizado',
  'client.suspended': 'Acesso suspenso',
  'client.override_added': 'Regra de conteúdo aplicada',
  'client.override_removed': 'Regra de conteúdo removida',
  'product.created': 'Pacote criado',
  'product.updated': 'Pacote atualizado',
  'product.archived': 'Pacote arquivado',
  'product.deleted': 'Pacote excluído',
  'module.created': 'Módulo criado',
  'module.updated': 'Módulo atualizado',
  'module.deleted': 'Módulo excluído',
  'lesson.created': 'Aula criada',
  'lesson.updated': 'Aula atualizada',
  'lesson.deleted': 'Aula excluída',
  'checkout.initiated': 'Pedido iniciado no checkout',
  'payment.created': 'Pagamento registrado',
  'payment.approved': 'Pagamento aprovado',
  'payment.pending': 'Pagamento pendente',
  'payment.refused': 'Pagamento recusado',
  'payment.refunded': 'Pagamento reembolsado',
  'payment.canceled': 'Pagamento cancelado',
  'payment.status_updated': 'Status de pagamento alterado',
  'payment.notes_updated': 'Observação financeira salva',
  'enrollment.created': 'Assinatura / Acesso liberado',
  'enrollment.updated': 'Assinatura atualizada',
  'enrollment.revoked': 'Assinatura revogada',
  'mentorship.scheduled': 'Sessão 1:1 agendada',
  'mentorship.updated': 'Sessão 1:1 atualizada',
  'mentorship.completed': 'Sessão 1:1 realizada',
  'mentorship.announced': 'Anúncio de sessão enviado',
  'certificate.issued': 'Certificado emitido',
  'certificate.deleted': 'Certificado removido',
  'mentor_certificate.created': 'Certificado da mentora adicionado',
  'mentor_certificate.updated': 'Certificado da mentora atualizado',
  'mentor_certificate.deleted': 'Certificado da mentora removido',
  'testimonial.created': 'Depoimento adicionado',
  'testimonial.updated': 'Depoimento atualizado',
  'testimonial.deleted': 'Depoimento removido',
  'announcement.created': 'Aviso publicado',
  'gateway.updated': 'Chaves de gateway salvas',
  'gateway.active_changed': 'Gateway principal alterado',
  'settings.updated': 'Configurações atualizadas',
  'integration.google.connected': 'Google Meet conectado',
  'integration.google.disconnected': 'Google Meet desconectado',
  'system.backup_created': 'Backup gerado',
};

export function formatAuditActionPtBr(action: string): string {
  const key = action.trim().toLowerCase();
  if (AUDIT_ACTION_LABELS_PT[key]) return AUDIT_ACTION_LABELS_PT[key];
  return action
    .replace(/\./g, ' • ')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatActorRolePtBr(role?: string | null): string {
  if (role === 'admin') return 'Administradora';
  if (role === 'member') return 'Cliente / Aluna';
  if (role === 'system') return 'Sistema automático';
  return role || 'Sistema automático';
}
