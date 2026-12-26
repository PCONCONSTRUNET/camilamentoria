import type { DbClient } from './connection.js';

const DEFAULT_TERMS = `TERMOS DE USO — MENTORIA ELO

1. Objeto e Aceite
A plataforma Mentoria ELO oferece programas de posicionamento profissional e metodologia autoral na prática, de 6 a 12 aulas, estudos de caso, métodos para desenvolvimento na mídia, materiais complementares e mentorias ao vivo. Ao acessar a área de membros ou contratar qualquer programa, o usuário concorda integralmente com estes termos.

2. Acesso Individual e Intransferível
O acesso à área de membros, aulas e links de mentoria é estritamente pessoal e intransferível, sendo vedado o compartilhamento de credenciais, reprodução, distribuição ou comercialização dos materiais protegidos.

3. Mentorias Individuais e Coletivas
As sessões ao vivo acontecem na data e horário agendados (fuso America/Sao_Paulo) via link de videoconferência oficial disponibilizado na plataforma.

4. Propriedade Intelectual
Todo o conteúdo da plataforma pertence à Mentoria ELO, protegido pela legislação aplicável.`;

const DEFAULT_PRIVACY = `POLÍTICA DE PRIVACIDADE (LGPD) — MENTORIA ELO

1. Tratamento de Dados Pessoais
Em conformidade com a Lei Geral de Proteção de Dados (Lei nº 13.709/2018), coletamos apenas os dados necessários para autenticação, gestão de mentorias, histórico financeiro e entrega dos conteúdos contratados (nome completo, e-mail, telefone e registros de progresso).

2. Segurança e Armazenamento
Senhas são protegidas por algoritmo criptográfico forte (scrypt) e credenciais de integração são criptografadas em repouso. Dados completos de cartão de crédito nunca são armazenados por esta plataforma.

3. Direitos do Titular
Você pode solicitar atualização de dados cadastrais diretamente no seu perfil ou requerer esclarecimentos e exclusão pelos canais oficiais de atendimento cadastrados na plataforma.

4. Uso de Cookies e Armazenamento Local
Utilizamos o cookie estritamente necessário "cim_session" (HttpOnly, SameSite=Lax) exclusivamente para manter a autenticação segura da área de membros e do painel administrativo, bem como armazenamento local para lembrar suas preferências de cookies e avisos da interface. Cookies opcionais de métricas ficam desativados por padrão e só são habilitados mediante consentimento expresso, podendo ser alterados ou revogados a qualquer momento pelo botão "Cookies" ou em "Preferências de cookies".`;

const DEFAULT_REFUND_POLICY = `POLÍTICA DE REEMBOLSO — GARANTIA DE 7 DIAS

1. Prazo Exclusivo de Garantia (7 Dias Corridos)
Conforme o Art. 49 do Código de Defesa do Consumidor, você conta com garantia incondicional de 7 (sete) dias corridos, contados a partir da data de confirmação do pagamento e liberação do acesso à plataforma Camila Integrativa Mentoria.

2. Como Solicitar o Reembolso
Dentro do prazo de 7 dias corridos, basta entrar em contato pelos canais oficiais de atendimento (WhatsApp ou e-mail cadastrados na área de contato) informando seu nome completo e o e-mail utilizado na inscrição.

3. Processamento e Estorno
Após o recebimento da solicitação dentro do período de 7 dias:
• O acesso aos conteúdos e mentorias vinculados ao pedido é encerrado;
• O reembolso integral (100% do valor pago) é processado pelo mesmo meio de pagamento utilizado na compra (Pix ou estorno no cartão de crédito, conforme prazos da operadora).

4. Após o Prazo de 7 Dias
Transcorridos os 7 dias corridos após a contratação, não há elegibilidade para reembolso de valores já faturados, permanecendo válido o acesso pelo período contratado.`;

export const TABLES_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK(role IN ('admin', 'member')),
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  cpf TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  avatar_url TEXT,
  password_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'pending', 'suspended', 'canceled')),
  admin_notes TEXT DEFAULT '',
  lgpd_consent_at TEXT,
  last_login_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_users_role_status ON users(role, status);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  user_agent TEXT,
  ip_address TEXT,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS platform_settings (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  platform_name TEXT NOT NULL DEFAULT 'Mentoria ELO',
  platform_tagline TEXT NOT NULL DEFAULT 'Posicionamento profissional na prática — humanismo, técnica e resultado',
  logo_variant TEXT NOT NULL DEFAULT 'transparent',
  primary_color TEXT NOT NULL DEFAULT '#3E0049',
  accent_color TEXT NOT NULL DEFAULT '#C98C0E',
  whatsapp_number TEXT NOT NULL DEFAULT '',
  contact_email TEXT NOT NULL DEFAULT '',
  instagram_url TEXT NOT NULL DEFAULT '',
  youtube_url TEXT NOT NULL DEFAULT '',
  other_social_url TEXT NOT NULL DEFAULT '',
  attendance_hours TEXT NOT NULL DEFAULT 'Segunda a Sexta, das 09h às 18h (Horário de Brasília)',
  support_message TEXT NOT NULL DEFAULT 'Estamos aqui para acompanhar sua evolução. Fale conosco pelo canal de sua preferência.',
  mentorship_join_lead_minutes INTEGER NOT NULL DEFAULT 15,
  reminder_offsets_json TEXT NOT NULL DEFAULT '[1440,60,15]',
  active_payment_gateway TEXT NOT NULL DEFAULT 'none',
  card_fee_passthrough_enabled INTEGER NOT NULL DEFAULT 1,
  card_max_installments INTEGER NOT NULL DEFAULT 6,
  card_interest_free_installments INTEGER NOT NULL DEFAULT 0,
  onboarding_seeded INTEGER NOT NULL DEFAULT 0,
  products_order_ready INTEGER NOT NULL DEFAULT 0,
  schema_version TEXT NOT NULL DEFAULT '',
  notifications_cleared_at TEXT NOT NULL DEFAULT '',
  card_fee_rates_json TEXT NOT NULL DEFAULT '{"1":4.98,"2":8.36,"3":10.05,"4":11.74,"5":13.43,"6":15.12}',
  terms_of_use TEXT NOT NULL,
  privacy_policy TEXT NOT NULL,
  refund_policy TEXT NOT NULL DEFAULT '',
  intro_video_title TEXT NOT NULL DEFAULT '',
  intro_video_description TEXT NOT NULL DEFAULT '',
  intro_video_url TEXT NOT NULL DEFAULT '',
  mentor_bio_title TEXT NOT NULL DEFAULT '',
  mentor_bio_text TEXT NOT NULL DEFAULT '',
  mentor_photo_url TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payment_gateway_configs (
  provider TEXT PRIMARY KEY CHECK(provider IN ('mercadopago', 'efi', 'stripe')),
  enabled INTEGER NOT NULL DEFAULT 0,
  sandbox INTEGER NOT NULL DEFAULT 0,
  credentials_enc TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_notification_reads (
  log_id TEXT PRIMARY KEY,
  read_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS google_oauth_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  google_email TEXT,
  access_token_enc TEXT NOT NULL,
  refresh_token_enc TEXT,
  scope TEXT,
  expires_at TEXT,
  last_error TEXT,
  connected_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  cover_image_url TEXT,
  price_cents INTEGER NOT NULL CHECK(price_cents >= 0),
  original_price_cents INTEGER,
  currency TEXT NOT NULL DEFAULT 'BRL',
  billing_cycle TEXT NOT NULL DEFAULT 'avulsa' CHECK(billing_cycle IN ('avulsa', 'mensal', 'trimestral', 'semestral', 'anual', 'personalizado')),
  mentorship_format TEXT NOT NULL DEFAULT 'hibrida' CHECK(mentorship_format IN ('individual', 'grupo', 'hibrida', 'conteudo')),
  individual_mentorships_count INTEGER NOT NULL DEFAULT 0,
  group_mentorships_access INTEGER NOT NULL DEFAULT 0,
  access_duration_days INTEGER,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive', 'archived')),
  featured INTEGER NOT NULL DEFAULT 0,
  show_on_landing INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS modules (
  id TEXT PRIMARY KEY,
  category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  cover_image_url TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'published')),
  coming_soon INTEGER NOT NULL DEFAULT 0,
  exclusive_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS product_modules (
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  module_id TEXT NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
  PRIMARY KEY (product_id, module_id)
);

CREATE TABLE IF NOT EXISTS lessons (
  id TEXT PRIMARY KEY,
  module_id TEXT NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  summary TEXT DEFAULT '',
  content_type TEXT NOT NULL CHECK(content_type IN ('video', 'text', 'pdf', 'audio', 'material', 'link', 'exercise')),
  body_text TEXT DEFAULT '',
  media_url TEXT DEFAULT '',
  storage_filename TEXT,
  mime_type TEXT,
  file_size_bytes INTEGER,
  external_url TEXT DEFAULT '',
  cover_image_url TEXT,
  duration_seconds INTEGER DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'published')),
  exclusive_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_lessons_module ON lessons(module_id, sort_order);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  amount_cents INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'BRL',
  gateway TEXT NOT NULL CHECK(gateway IN ('efi', 'mercadopago', 'stripe', 'manual')),
  payment_method TEXT NOT NULL CHECK(payment_method IN ('pix', 'credit_card', 'manual')),
  provider_payment_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'refused', 'refunded', 'canceled')),
  checkout_url TEXT,
  pix_copy_paste TEXT,
  pix_qr_code TEXT,
  card_brand TEXT,
  card_last4 TEXT,
  base_amount_cents INTEGER,
  installments INTEGER NOT NULL DEFAULT 1,
  card_fee_cents INTEGER NOT NULL DEFAULT 0,
  card_fee_rate_percent REAL NOT NULL DEFAULT 0,
  payment_link_id TEXT,
  custom_title TEXT DEFAULT '',
  paid_at TEXT,
  refunded_at TEXT,
  notes TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_provider ON payments(gateway, provider_payment_id);

CREATE TABLE IF NOT EXISTS payment_links (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
  product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
  active INTEGER NOT NULL DEFAULT 1,
  allow_pix INTEGER NOT NULL DEFAULT 1,
  allow_card INTEGER NOT NULL DEFAULT 1,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_payment_links_slug ON payment_links(slug);

CREATE TABLE IF NOT EXISTS enrollments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  payment_id TEXT REFERENCES payments(id) ON DELETE SET NULL,
  source TEXT NOT NULL CHECK(source IN ('checkout', 'manual')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'expired', 'revoked')),
  individual_mentorships_granted INTEGER NOT NULL DEFAULT 0,
  group_mentorships_access INTEGER NOT NULL DEFAULT 0,
  granted_at TEXT NOT NULL,
  expires_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_enrollments_user ON enrollments(user_id, status);

CREATE TABLE IF NOT EXISTS user_content_overrides (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  module_id TEXT REFERENCES modules(id) ON DELETE CASCADE,
  lesson_id TEXT REFERENCES lessons(id) ON DELETE CASCADE,
  access_mode TEXT NOT NULL CHECK(access_mode IN ('grant', 'restrict')),
  is_gift INTEGER NOT NULL DEFAULT 0,
  reason TEXT DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_overrides_user ON user_content_overrides(user_id);

CREATE TABLE IF NOT EXISTS lesson_progress (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  completed INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  last_position_seconds INTEGER NOT NULL DEFAULT 0,
  exercise_notes TEXT DEFAULT '',
  last_accessed_at TEXT NOT NULL,
  PRIMARY KEY (user_id, lesson_id)
);

CREATE TABLE IF NOT EXISTS lesson_exercise_attachments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('file', 'audio')),
  title TEXT NOT NULL,
  storage_filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size_bytes INTEGER NOT NULL DEFAULT 0,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_exercise_attachments_user_lesson
  ON lesson_exercise_attachments(user_id, lesson_id, created_at DESC);

CREATE TABLE IF NOT EXISTS mentorships (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  enrollment_id TEXT REFERENCES enrollments(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  notes TEXT DEFAULT '',
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled', 'completed', 'canceled')),
  meeting_channel TEXT NOT NULL DEFAULT 'meet' CHECK(meeting_channel IN ('meet', 'whatsapp')),
  conference_provider TEXT NOT NULL DEFAULT 'google_meet' CHECK(conference_provider IN ('google_meet', 'manual', 'livekit')),
  google_event_id TEXT,
  google_request_id TEXT,
  conference_status TEXT NOT NULL DEFAULT 'not_configured' CHECK(conference_status IN ('not_configured', 'pending', 'success', 'failure', 'manual')),
  meet_url TEXT,
  manual_meet_url TEXT,
  integration_error TEXT,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mentorships_user ON mentorships(user_id, starts_at);
CREATE INDEX IF NOT EXISTS idx_mentorships_time ON mentorships(starts_at, ends_at, status);

CREATE TABLE IF NOT EXISTS group_mentorships (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  cover_image_url TEXT,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'published', 'completed', 'canceled')),
  conference_provider TEXT NOT NULL DEFAULT 'google_meet' CHECK(conference_provider IN ('google_meet', 'manual', 'livekit')),
  google_event_id TEXT,
  google_request_id TEXT,
  conference_status TEXT NOT NULL DEFAULT 'not_configured' CHECK(conference_status IN ('not_configured', 'pending', 'success', 'failure', 'manual')),
  meet_url TEXT,
  manual_meet_url TEXT,
  integration_error TEXT,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS group_mentorship_products (
  group_mentorship_id TEXT NOT NULL REFERENCES group_mentorships(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  PRIMARY KEY (group_mentorship_id, product_id)
);

CREATE TABLE IF NOT EXISTS group_mentorship_members (
  group_mentorship_id TEXT NOT NULL REFERENCES group_mentorships(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (group_mentorship_id, user_id)
);

CREATE TABLE IF NOT EXISTS webhook_events (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  provider_payment_id TEXT,
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  processed_at TEXT NOT NULL,
  UNIQUE(provider, event_id)
);

CREATE TABLE IF NOT EXISTS announcements (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'published' CHECK(status IN ('draft', 'published')),
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  published_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  link_url TEXT,
  metadata_json TEXT,
  read_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mentorship_reminders_sent (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('individual', 'group')),
  mentorship_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  offset_minutes INTEGER NOT NULL,
  sent_at TEXT NOT NULL,
  UNIQUE(kind, mentorship_id, user_id, offset_minutes)
);

CREATE TABLE IF NOT EXISTS subscription_reminders_sent (
  id TEXT PRIMARY KEY,
  enrollment_id TEXT NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reminder_stage TEXT NOT NULL CHECK(reminder_stage IN ('3_days', 'due_today')),
  sent_at TEXT NOT NULL,
  UNIQUE(enrollment_id, reminder_stage)
);

CREATE TABLE IF NOT EXISTS coupons (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  campaign_source TEXT NOT NULL DEFAULT '',
  discount_type TEXT NOT NULL CHECK(discount_type IN ('percent', 'fixed', 'percent_and_fixed')),
  discount_value INTEGER NOT NULL CHECK(discount_value >= 0),
  discount_percent INTEGER NOT NULL DEFAULT 0,
  discount_fixed_cents INTEGER NOT NULL DEFAULT 0,
  single_use_per_user INTEGER NOT NULL DEFAULT 1,
  max_uses INTEGER,
  used_count INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_coupons_code ON coupons(code);

CREATE TABLE IF NOT EXISTS coupon_redemptions (
  id TEXT PRIMARY KEY,
  coupon_id TEXT NOT NULL REFERENCES coupons(id) ON DELETE CASCADE,
  payment_id TEXT NOT NULL UNIQUE REFERENCES payments(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  customer_email TEXT NOT NULL DEFAULT '',
  customer_cpf TEXT NOT NULL DEFAULT '',
  discount_cents INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK(status IN ('reserved', 'redeemed', 'released')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_coupon_redemptions_coupon ON coupon_redemptions(coupon_id, status);
CREATE INDEX IF NOT EXISTS idx_coupon_redemptions_user ON coupon_redemptions(coupon_id, user_id);
CREATE INDEX IF NOT EXISTS idx_coupon_redemptions_email ON coupon_redemptions(coupon_id, customer_email);
CREATE INDEX IF NOT EXISTS idx_coupon_redemptions_cpf ON coupon_redemptions(coupon_id, customer_cpf);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  actor_role TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  summary TEXT NOT NULL,
  metadata_json TEXT,
  ip_address TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS certificates (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  certificate_code TEXT NOT NULL UNIQUE,
  participant_name TEXT NOT NULL,
  program_name TEXT NOT NULL DEFAULT 'Mentoria ELO',
  workload_hours INTEGER NOT NULL DEFAULT 12,
  completion_date TEXT NOT NULL,
  sessions_completed INTEGER NOT NULL DEFAULT 6,
  notes TEXT DEFAULT '',
  issued_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  issued_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_certificates_user ON certificates(user_id, issued_at DESC);

CREATE TABLE IF NOT EXISTS mentor_certificates (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  institution TEXT NOT NULL DEFAULT '',
  issued_year TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  file_url TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
  featured INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mentor_certificates_order ON mentor_certificates(sort_order ASC, created_at DESC);

CREATE TABLE IF NOT EXISTS testimonials (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  author_name TEXT NOT NULL,
  author_role TEXT NOT NULL DEFAULT '',
  quote TEXT NOT NULL,
  rating INTEGER NOT NULL DEFAULT 5 CHECK(rating >= 1 AND rating <= 5),
  photos_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'approved' CHECK(status IN ('pending', 'approved', 'rejected')),
  featured INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_testimonials_order ON testimonials(sort_order ASC, created_at DESC);

CREATE TABLE IF NOT EXISTS refund_requests (
  id TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL UNIQUE REFERENCES payments(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
  admin_notes TEXT NOT NULL DEFAULT '',
  purchase_date_at TEXT NOT NULL,
  eligible_until TEXT NOT NULL,
  requested_at TEXT NOT NULL,
  reviewed_at TEXT,
  reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_refund_requests_status ON refund_requests(status, requested_at DESC);

CREATE TABLE IF NOT EXISTS member_diagnostics (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  profession TEXT NOT NULL DEFAULT '',
  experience_years TEXT NOT NULL DEFAULT '',
  current_stage TEXT NOT NULL DEFAULT '',
  main_challenge TEXT NOT NULL DEFAULT '',
  current_services TEXT NOT NULL DEFAULT '',
  goals_3_6_months TEXT NOT NULL DEFAULT '',
  media_presence TEXT NOT NULL DEFAULT '',
  first_session_expectation TEXT NOT NULL DEFAULT '',
  submitted_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS action_plan_items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mentorship_id TEXT REFERENCES mentorships(id) ON DELETE SET NULL,
  owner_side TEXT NOT NULL DEFAULT 'member' CHECK(owner_side IN ('member', 'mentor')),
  item_type TEXT NOT NULL DEFAULT 'task' CHECK(item_type IN ('task', 'case_study')),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  due_date TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'in_progress', 'submitted', 'completed')),
  submission_text TEXT NOT NULL DEFAULT '',
  submission_attachment_storage TEXT,
  submission_attachment_name TEXT,
  submission_attachment_mime TEXT,
  mentor_feedback TEXT NOT NULL DEFAULT '',
  completed_at TEXT,
  created_by_role TEXT NOT NULL DEFAULT 'admin',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_action_plan_user ON action_plan_items(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS module_attachments (
  id TEXT PRIMARY KEY,
  module_id TEXT NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
  lesson_id TEXT REFERENCES lessons(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  storage_filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size_bytes INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_module_attachments_mod ON module_attachments(module_id, created_at ASC);
`;

export const SQLITE_SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;
${TABLES_SCHEMA_SQL}
`;

export const POSTGRES_SCHEMA_SQL = TABLES_SCHEMA_SQL;

export async function initializeSchema(db: DbClient): Promise<void> {
  if (db.kind === 'sqlite') {
    await db.exec(SQLITE_SCHEMA_SQL);

    const userCols = (await db.all<{ name: string }>('PRAGMA table_info(users)')).map((c) => c.name);
    if (!userCols.includes('cpf')) {
      await db.exec("ALTER TABLE users ADD COLUMN cpf TEXT DEFAULT ''");
    }

    const productCols = (await db.all<{ name: string }>('PRAGMA table_info(products)')).map((c) => c.name);
    if (!productCols.includes('billing_cycle')) {
      await db.exec("ALTER TABLE products ADD COLUMN billing_cycle TEXT NOT NULL DEFAULT 'avulsa'");
    }
    if (!productCols.includes('mentorship_format')) {
      await db.exec("ALTER TABLE products ADD COLUMN mentorship_format TEXT NOT NULL DEFAULT 'hibrida'");
    }
    if (!productCols.includes('original_price_cents')) {
      await db.exec('ALTER TABLE products ADD COLUMN original_price_cents INTEGER');
    }
    if (!productCols.includes('show_on_landing')) {
      await db.exec('ALTER TABLE products ADD COLUMN show_on_landing INTEGER NOT NULL DEFAULT 1');
    }

    const mentorshipCols = (await db.all<{ name: string }>('PRAGMA table_info(mentorships)')).map((c) => c.name);
    if (!mentorshipCols.includes('meeting_channel')) {
      await db.exec("ALTER TABLE mentorships ADD COLUMN meeting_channel TEXT NOT NULL DEFAULT 'meet'");
    }

    const paymentCols = (await db.all<{ name: string }>('PRAGMA table_info(payments)')).map((c) => c.name);
    if (!paymentCols.includes('coupon_id')) {
      await db.exec('ALTER TABLE payments ADD COLUMN coupon_id TEXT');
    }
    if (!paymentCols.includes('coupon_code')) {
      await db.exec('ALTER TABLE payments ADD COLUMN coupon_code TEXT');
    }
    if (!paymentCols.includes('discount_cents')) {
      await db.exec('ALTER TABLE payments ADD COLUMN discount_cents INTEGER NOT NULL DEFAULT 0');
    }
    if (!paymentCols.includes('original_amount_cents')) {
      await db.exec('ALTER TABLE payments ADD COLUMN original_amount_cents INTEGER');
    }
    if (!paymentCols.includes('base_amount_cents')) {
      await db.exec('ALTER TABLE payments ADD COLUMN base_amount_cents INTEGER');
    }
    if (!paymentCols.includes('installments')) {
      await db.exec('ALTER TABLE payments ADD COLUMN installments INTEGER NOT NULL DEFAULT 1');
    }
    if (!paymentCols.includes('card_fee_cents')) {
      await db.exec('ALTER TABLE payments ADD COLUMN card_fee_cents INTEGER NOT NULL DEFAULT 0');
    }
    if (!paymentCols.includes('card_fee_rate_percent')) {
      await db.exec('ALTER TABLE payments ADD COLUMN card_fee_rate_percent REAL NOT NULL DEFAULT 0');
    }
    if (!paymentCols.includes('payment_link_id')) {
      await db.exec('ALTER TABLE payments ADD COLUMN payment_link_id TEXT');
    }
    if (!paymentCols.includes('custom_title')) {
      await db.exec("ALTER TABLE payments ADD COLUMN custom_title TEXT DEFAULT ''");
    }

    const testimonialCols = (await db.all<{ name: string }>('PRAGMA table_info(testimonials)')).map((c) => c.name);
    if (!testimonialCols.includes('user_id')) {
      await db.exec('ALTER TABLE testimonials ADD COLUMN user_id TEXT');
    }
    if (!testimonialCols.includes('status')) {
      await db.exec("ALTER TABLE testimonials ADD COLUMN status TEXT NOT NULL DEFAULT 'approved'");
    }
    if (!testimonialCols.includes('photos_json')) {
      await db.exec("ALTER TABLE testimonials ADD COLUMN photos_json TEXT NOT NULL DEFAULT '[]'");
    }

    const settingsCols = (await db.all<{ name: string }>('PRAGMA table_info(platform_settings)')).map(
      (c) => c.name,
    );
    if (!settingsCols.includes('refund_policy')) {
      await db.exec("ALTER TABLE platform_settings ADD COLUMN refund_policy TEXT NOT NULL DEFAULT ''");
    }
    if (!settingsCols.includes('intro_video_title')) {
      await db.exec("ALTER TABLE platform_settings ADD COLUMN intro_video_title TEXT NOT NULL DEFAULT ''");
    }
    if (!settingsCols.includes('intro_video_description')) {
      await db.exec(
        "ALTER TABLE platform_settings ADD COLUMN intro_video_description TEXT NOT NULL DEFAULT ''",
      );
    }
    if (!settingsCols.includes('intro_video_url')) {
      await db.exec("ALTER TABLE platform_settings ADD COLUMN intro_video_url TEXT NOT NULL DEFAULT ''");
    }
    if (!settingsCols.includes('mentor_bio_title')) {
      await db.exec("ALTER TABLE platform_settings ADD COLUMN mentor_bio_title TEXT NOT NULL DEFAULT ''");
    }
    if (!settingsCols.includes('mentor_bio_text')) {
      await db.exec("ALTER TABLE platform_settings ADD COLUMN mentor_bio_text TEXT NOT NULL DEFAULT ''");
    }
    if (!settingsCols.includes('mentor_photo_url')) {
      await db.exec("ALTER TABLE platform_settings ADD COLUMN mentor_photo_url TEXT NOT NULL DEFAULT ''");
    }
    if (!settingsCols.includes('card_fee_passthrough_enabled')) {
      await db.exec(
        'ALTER TABLE platform_settings ADD COLUMN card_fee_passthrough_enabled INTEGER NOT NULL DEFAULT 1',
      );
    }
    if (!settingsCols.includes('card_max_installments')) {
      await db.exec(
        'ALTER TABLE platform_settings ADD COLUMN card_max_installments INTEGER NOT NULL DEFAULT 6',
      );
    }
    if (!settingsCols.includes('card_interest_free_installments')) {
      await db.exec(
        'ALTER TABLE platform_settings ADD COLUMN card_interest_free_installments INTEGER NOT NULL DEFAULT 0',
      );
    }
    if (!settingsCols.includes('onboarding_seeded')) {
      await db.exec('ALTER TABLE platform_settings ADD COLUMN onboarding_seeded INTEGER NOT NULL DEFAULT 0');
    }
    if (!settingsCols.includes('products_order_ready')) {
      await db.exec('ALTER TABLE platform_settings ADD COLUMN products_order_ready INTEGER NOT NULL DEFAULT 0');
    }
    if (!settingsCols.includes('notifications_cleared_at')) {
      await db.exec("ALTER TABLE platform_settings ADD COLUMN notifications_cleared_at TEXT NOT NULL DEFAULT ''");
    }
    if (!settingsCols.includes('schema_version')) {
      await db.exec("ALTER TABLE platform_settings ADD COLUMN schema_version TEXT NOT NULL DEFAULT ''");
    }
    if (!settingsCols.includes('card_fee_rates_json')) {
      await db.exec(
        `ALTER TABLE platform_settings ADD COLUMN card_fee_rates_json TEXT NOT NULL DEFAULT '{"1":4.98,"2":8.36,"3":10.05,"4":11.74,"5":13.43,"6":15.12}'`,
      );
    }

    const moduleCols = (await db.all<{ name: string }>('PRAGMA table_info(modules)')).map((c) => c.name);
    if (!moduleCols.includes('coming_soon')) {
      await db.exec('ALTER TABLE modules ADD COLUMN coming_soon INTEGER NOT NULL DEFAULT 0');
    }
    if (!moduleCols.includes('exclusive_user_id')) {
      await db.exec('ALTER TABLE modules ADD COLUMN exclusive_user_id TEXT');
    }

    const attachmentCols = (
      await db.all<{ name: string }>('PRAGMA table_info(module_attachments)')
    ).map((c) => c.name);
    if (!attachmentCols.includes('lesson_id')) {
      await db.exec(
        'ALTER TABLE module_attachments ADD COLUMN lesson_id TEXT REFERENCES lessons(id) ON DELETE CASCADE',
      );
    }

    const lessonCols = (await db.all<{ name: string }>('PRAGMA table_info(lessons)')).map((c) => c.name);
    if (!lessonCols.includes('exclusive_user_id')) {
      await db.exec('ALTER TABLE lessons ADD COLUMN exclusive_user_id TEXT');
    }

    const overrideCols = (
      await db.all<{ name: string }>('PRAGMA table_info(user_content_overrides)')
    ).map((c) => c.name);
    if (!overrideCols.includes('is_gift')) {
      await db.exec('ALTER TABLE user_content_overrides ADD COLUMN is_gift INTEGER NOT NULL DEFAULT 0');
    }

    const couponMaster = await db.get<{ sql: string }>(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'coupons' LIMIT 1",
    );
    const couponCols = (await db.all<{ name: string }>('PRAGMA table_info(coupons)')).map((c) => c.name);
    if (
      (couponMaster?.sql && !couponMaster.sql.includes('percent_and_fixed')) ||
      !couponCols.includes('discount_percent') ||
      !couponCols.includes('discount_fixed_cents') ||
      !couponCols.includes('single_use_per_user')
    ) {
      await db.exec('PRAGMA foreign_keys = OFF');
      try {
        await db.exec(`
          CREATE TABLE coupons_v2 (
            id TEXT PRIMARY KEY,
            code TEXT NOT NULL UNIQUE,
            description TEXT NOT NULL DEFAULT '',
            campaign_source TEXT NOT NULL DEFAULT '',
            discount_type TEXT NOT NULL CHECK(discount_type IN ('percent', 'fixed', 'percent_and_fixed')),
            discount_value INTEGER NOT NULL CHECK(discount_value >= 0),
            discount_percent INTEGER NOT NULL DEFAULT 0,
            discount_fixed_cents INTEGER NOT NULL DEFAULT 0,
            single_use_per_user INTEGER NOT NULL DEFAULT 1,
            max_uses INTEGER,
            used_count INTEGER NOT NULL DEFAULT 0,
            expires_at TEXT,
            active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          );
          INSERT INTO coupons_v2 (
            id, code, description, campaign_source, discount_type, discount_value,
            discount_percent, discount_fixed_cents, single_use_per_user,
            max_uses, used_count, expires_at, active, created_at, updated_at
          )
          SELECT
            id, code, description, campaign_source, discount_type, discount_value,
            CASE WHEN discount_type = 'percent' THEN discount_value ELSE 0 END,
            CASE WHEN discount_type = 'fixed' THEN discount_value ELSE 0 END,
            1,
            max_uses, used_count, expires_at, active, created_at, updated_at
          FROM coupons;
          DROP TABLE coupons;
          ALTER TABLE coupons_v2 RENAME TO coupons;
          CREATE INDEX IF NOT EXISTS idx_coupons_code ON coupons(code);
        `);
      } finally {
        await db.exec('PRAGMA foreign_keys = ON');
      }
    }
  } else {
    await db.exec(POSTGRES_SCHEMA_SQL);
    await db.exec("ALTER TABLE users ADD COLUMN IF NOT EXISTS cpf TEXT DEFAULT ''");
    await db.exec("ALTER TABLE products ADD COLUMN IF NOT EXISTS billing_cycle TEXT NOT NULL DEFAULT 'avulsa'");
    await db.exec("ALTER TABLE products ADD COLUMN IF NOT EXISTS mentorship_format TEXT NOT NULL DEFAULT 'hibrida'");
    await db.exec('ALTER TABLE products ADD COLUMN IF NOT EXISTS original_price_cents INTEGER');
    await db.exec('ALTER TABLE products ADD COLUMN IF NOT EXISTS show_on_landing INTEGER NOT NULL DEFAULT 1');
    await db.exec("ALTER TABLE mentorships ADD COLUMN IF NOT EXISTS meeting_channel TEXT NOT NULL DEFAULT 'meet'");
    await db.exec('ALTER TABLE payments ADD COLUMN IF NOT EXISTS coupon_id TEXT');
    await db.exec('ALTER TABLE payments ADD COLUMN IF NOT EXISTS coupon_code TEXT');
    await db.exec('ALTER TABLE payments ADD COLUMN IF NOT EXISTS discount_cents INTEGER NOT NULL DEFAULT 0');
    await db.exec('ALTER TABLE payments ADD COLUMN IF NOT EXISTS original_amount_cents INTEGER');
    await db.exec('ALTER TABLE payments ADD COLUMN IF NOT EXISTS base_amount_cents INTEGER');
    await db.exec('ALTER TABLE payments ADD COLUMN IF NOT EXISTS installments INTEGER NOT NULL DEFAULT 1');
    await db.exec('ALTER TABLE payments ADD COLUMN IF NOT EXISTS card_fee_cents INTEGER NOT NULL DEFAULT 0');
    await db.exec('ALTER TABLE payments ADD COLUMN IF NOT EXISTS card_fee_rate_percent REAL NOT NULL DEFAULT 0');
    await db.exec('ALTER TABLE payments ADD COLUMN IF NOT EXISTS payment_link_id TEXT');
    await db.exec("ALTER TABLE payments ADD COLUMN IF NOT EXISTS custom_title TEXT DEFAULT ''");
    await db.exec('ALTER TABLE testimonials ADD COLUMN IF NOT EXISTS user_id TEXT');
    await db.exec("ALTER TABLE testimonials ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'approved'");
    await db.exec("ALTER TABLE testimonials ADD COLUMN IF NOT EXISTS photos_json TEXT NOT NULL DEFAULT '[]'");
    await db.exec("ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS refund_policy TEXT NOT NULL DEFAULT ''");
    await db.exec("ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS intro_video_title TEXT NOT NULL DEFAULT ''");
    await db.exec("ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS intro_video_description TEXT NOT NULL DEFAULT ''");
    await db.exec("ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS intro_video_url TEXT NOT NULL DEFAULT ''");
    await db.exec("ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS mentor_bio_title TEXT NOT NULL DEFAULT ''");
    await db.exec("ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS mentor_bio_text TEXT NOT NULL DEFAULT ''");
    await db.exec("ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS mentor_photo_url TEXT NOT NULL DEFAULT ''");
    await db.exec(
      'ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS card_fee_passthrough_enabled INTEGER NOT NULL DEFAULT 1',
    );
    await db.exec(
      'ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS card_max_installments INTEGER NOT NULL DEFAULT 6',
    );
    await db.exec(
      'ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS card_interest_free_installments INTEGER NOT NULL DEFAULT 0',
    );
    await db.exec(
      'ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS onboarding_seeded INTEGER NOT NULL DEFAULT 0',
    );
    await db.exec(
      'ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS products_order_ready INTEGER NOT NULL DEFAULT 0',
    );
    await db.exec(
      "ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS notifications_cleared_at TEXT NOT NULL DEFAULT ''",
    );
    await db.exec(
      "ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS schema_version TEXT NOT NULL DEFAULT ''",
    );
    await db.exec(
      `ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS card_fee_rates_json TEXT NOT NULL DEFAULT '{"1":4.98,"2":8.36,"3":10.05,"4":11.74,"5":13.43,"6":15.12}'`,
    );
    await db.exec('ALTER TABLE modules ADD COLUMN IF NOT EXISTS coming_soon INTEGER NOT NULL DEFAULT 0');
    await db.exec('ALTER TABLE modules ADD COLUMN IF NOT EXISTS exclusive_user_id TEXT');
    await db.exec('ALTER TABLE lessons ADD COLUMN IF NOT EXISTS exclusive_user_id TEXT');
    await db.exec(
      'ALTER TABLE module_attachments ADD COLUMN IF NOT EXISTS lesson_id TEXT REFERENCES lessons(id) ON DELETE CASCADE',
    );
    await db.exec(
      'ALTER TABLE user_content_overrides ADD COLUMN IF NOT EXISTS is_gift INTEGER NOT NULL DEFAULT 0',
    );
    await db.exec('ALTER TABLE coupons ADD COLUMN IF NOT EXISTS discount_percent INTEGER NOT NULL DEFAULT 0');
    await db.exec('ALTER TABLE coupons ADD COLUMN IF NOT EXISTS discount_fixed_cents INTEGER NOT NULL DEFAULT 0');
    await db.exec('ALTER TABLE coupons ADD COLUMN IF NOT EXISTS single_use_per_user INTEGER NOT NULL DEFAULT 1');
    await db.exec(`
      DO $$
      DECLARE
        type_def TEXT;
        val_def TEXT;
      BEGIN
        PERFORM pg_advisory_xact_lock(94827101);

        SELECT pg_get_constraintdef(c.oid) INTO type_def
        FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = 'public' AND t.relname = 'coupons' AND c.conname = 'coupons_discount_type_check'
        LIMIT 1;

        IF type_def IS NULL OR position('percent_and_fixed' in type_def) = 0 THEN
          ALTER TABLE coupons DROP CONSTRAINT IF EXISTS coupons_discount_type_check;
          BEGIN
            ALTER TABLE coupons ADD CONSTRAINT coupons_discount_type_check
              CHECK (discount_type IN ('percent', 'fixed', 'percent_and_fixed'));
          EXCEPTION WHEN duplicate_object THEN
            NULL;
          END;
        END IF;

        SELECT pg_get_constraintdef(c.oid) INTO val_def
        FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = 'public' AND t.relname = 'coupons' AND c.conname = 'coupons_discount_value_check'
        LIMIT 1;

        IF val_def IS NULL OR position('>=' in val_def) = 0 THEN
          ALTER TABLE coupons DROP CONSTRAINT IF EXISTS coupons_discount_value_check;
          BEGIN
            ALTER TABLE coupons ADD CONSTRAINT coupons_discount_value_check CHECK (discount_value >= 0);
          EXCEPTION WHEN duplicate_object THEN
            NULL;
          END;
        END IF;
      END $$;
    `);
    await db.exec(
      "UPDATE coupons SET discount_percent = discount_value WHERE discount_type = 'percent' AND discount_percent = 0",
    );
    await db.exec(
      "UPDATE coupons SET discount_fixed_cents = discount_value WHERE discount_type = 'fixed' AND discount_fixed_cents = 0",
    );

    // Supabase defense-in-depth: if running on Supabase (role `anon` exists and app user bypasses RLS),
    // automatically enable RLS without public policies so PostgREST Data API cannot expose any table.
    try {
      await db.exec(`
        DO $$
        DECLARE
          r RECORD;
          has_anon BOOLEAN := FALSE;
          can_bypass BOOLEAN := FALSE;
        BEGIN
          SELECT EXISTS(SELECT 1 FROM pg_roles WHERE rolname = 'anon') INTO has_anon;
          SELECT COALESCE(rolbypassrls, false) OR COALESCE(rolsuper, false)
            INTO can_bypass
            FROM pg_roles WHERE rolname = current_user;

          IF has_anon AND can_bypass THEN
            FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
              EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', r.tablename);
            END LOOP;
            EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;';
            EXECUTE 'REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;';
          END IF;
        END $$;
      `);
    } catch (err) {
      console.warn('[DB SECURITY] Aviso ao configurar RLS no Postgres:', err);
    }
  }

  // Backfill historical coupon-linked payments into coupon_redemptions safely
  const missingRedemptions = await db.all<{
    payment_id: string;
    coupon_id: string;
    user_id: string | null;
    email: string | null;
    cpf: string | null;
    discount_cents: number | null;
    status: string;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT p.id AS payment_id, p.coupon_id, p.user_id, u.email, u.cpf,
            p.discount_cents, p.status, p.created_at, p.updated_at
     FROM payments p
     LEFT JOIN users u ON u.id = p.user_id
     LEFT JOIN coupon_redemptions cr ON cr.payment_id = p.id
     WHERE p.coupon_id IS NOT NULL AND cr.id IS NULL`,
  );
  for (const r of missingRedemptions) {
    const mappedStatus =
      r.status === 'approved' || r.status === 'refunded'
        ? 'redeemed'
        : r.status === 'pending'
          ? 'reserved'
          : 'released';
    await db.run(
      `INSERT INTO coupon_redemptions (
         id, coupon_id, payment_id, user_id, customer_email, customer_cpf,
         discount_cents, status, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (payment_id) DO NOTHING`,
      `${r.coupon_id.slice(0, 8)}-${r.payment_id.slice(0, 16)}`,
      r.coupon_id,
      r.payment_id,
      r.user_id,
      (r.email ?? '').trim().toLowerCase(),
      (r.cpf ?? '').replace(/\D/g, ''),
      Number(r.discount_cents ?? 0),
      mappedStatus,
      r.created_at,
      r.updated_at,
    );
  }

  const existingCustomPlaceholder = await db.get<{ id: string }>(
    "SELECT id FROM products WHERE id = 'custom-link-avulso' LIMIT 1",
  );
  if (!existingCustomPlaceholder) {
    const ts = new Date().toISOString();
    await db.run(
      `INSERT INTO products (
        id, slug, name, description, price_cents, currency, billing_cycle, mentorship_format,
        individual_mentorships_count, group_mentorships_access, status, featured, show_on_landing,
        sort_order, created_at, updated_at
      ) VALUES (
        'custom-link-avulso', 'cobranca-avulsa-elo', 'Cobrança Avulsa / Link de Pagamento',
        'Item interno para links de pagamento avulsos sem vínculo obrigatório de pacote.',
        0, 'BRL', 'avulsa', 'individual', 0, 0, 'archived', 0, 0, 9999, ?, ?
      ) ON CONFLICT (id) DO NOTHING`,
      ts,
      ts,
    );
  }

  const existingSettings = await db.get<{
    id: number;
    platform_name?: string;
    platform_tagline?: string;
    whatsapp_number?: string;
    contact_email?: string;
    instagram_url?: string;
    privacy_policy?: string;
    refund_policy?: string;
  }>(
    'SELECT id, platform_name, platform_tagline, whatsapp_number, contact_email, instagram_url, privacy_policy, refund_policy FROM platform_settings WHERE id = 1',
  );

  const OFFICIAL_PLATFORM_NAME = 'Mentoria ELO';
  const OFFICIAL_PLATFORM_TAGLINE =
    'Posicionamento profissional na prática — humanismo, técnica e resultado';
  const OFFICIAL_WHATSAPP = '5548999287685';
  const OFFICIAL_EMAIL = 'mentoriaelo@proton.me';
  const OFFICIAL_INSTAGRAM = 'https://www.instagram.com/eu.camilahipnoseintegrativa/';

  if (!existingSettings) {
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO platform_settings (
        id, platform_name, platform_tagline, whatsapp_number, contact_email, instagram_url, terms_of_use, privacy_policy, refund_policy, updated_at
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO NOTHING`,
      OFFICIAL_PLATFORM_NAME,
      OFFICIAL_PLATFORM_TAGLINE,
      OFFICIAL_WHATSAPP,
      OFFICIAL_EMAIL,
      OFFICIAL_INSTAGRAM,
      DEFAULT_TERMS,
      DEFAULT_PRIVACY,
      DEFAULT_REFUND_POLICY,
      now,
    );
  } else {
    if (
      !existingSettings.platform_name ||
      existingSettings.platform_name === 'Camila Integrativa Mentoria' ||
      existingSettings.platform_name === 'Camila Machado Mentoria' ||
      existingSettings.platform_name === 'Camila Mentoria'
    ) {
      await db.run(
        'UPDATE platform_settings SET platform_name = ? WHERE id = 1',
        OFFICIAL_PLATFORM_NAME,
      );
    }
    if (
      !existingSettings.platform_tagline ||
      existingSettings.platform_tagline ===
        'Desenvolvimento pessoal e profissional com hipnose integrativa'
    ) {
      await db.run(
        'UPDATE platform_settings SET platform_tagline = ? WHERE id = 1',
        OFFICIAL_PLATFORM_TAGLINE,
      );
    }
    if (!existingSettings.whatsapp_number || existingSettings.whatsapp_number === '5511999990000') {
      await db.run(
        'UPDATE platform_settings SET whatsapp_number = ? WHERE id = 1',
        OFFICIAL_WHATSAPP,
      );
    }
    if (
      !existingSettings.contact_email ||
      existingSettings.contact_email === 'contato@camilaintegrativa.com.br'
    ) {
      await db.run(
        'UPDATE platform_settings SET contact_email = ? WHERE id = 1',
        OFFICIAL_EMAIL,
      );
    }
    if (
      !existingSettings.instagram_url ||
      existingSettings.instagram_url === 'https://instagram.com/camilaintegrativa'
    ) {
      await db.run(
        'UPDATE platform_settings SET instagram_url = ? WHERE id = 1',
        OFFICIAL_INSTAGRAM,
      );
    }
    if (!existingSettings.refund_policy) {
      await db.run(
        'UPDATE platform_settings SET refund_policy = ? WHERE id = 1',
        DEFAULT_REFUND_POLICY,
      );
    }
    if (
      existingSettings.privacy_policy &&
      existingSettings.privacy_policy.startsWith(
        'POLÍTICA DE PRIVACIDADE (LGPD) — CAMILA INTEGRATIVA MENTORIA',
      ) &&
      !existingSettings.privacy_policy.includes('4. Uso de Cookies')
    ) {
      await db.run(
        'UPDATE platform_settings SET privacy_policy = ? WHERE id = 1',
        DEFAULT_PRIVACY,
      );
    }
  }

  await initializeProductOrder(db);
}

/**
 * Runs once: turns the former implicit order (featured, then newest) into explicit positions the
 * admin can rearrange, with the "Mentoria ... Novo Ciclo" package first as requested by the owner.
 * Version 2 repeats the placement because version 1 also matched "Sessão Online - Novo ciclo".
 */
async function initializeProductOrder(db: DbClient): Promise<void> {
  const state = await db.get<{ products_order_ready: number }>(
    'SELECT products_order_ready FROM platform_settings WHERE id = 1',
  );
  if (!state || state.products_order_ready >= 2) return;

  const rows = await db.all<{ id: string; name: string }>(
    `SELECT id, name FROM products WHERE id != 'custom-link-avulso'
     ORDER BY ${state.products_order_ready === 0 ? 'featured DESC, ' : ''}sort_order ASC, created_at DESC`,
  );
  const isFirst = (p: { name: string }) => /mentoria.*novo ciclo/i.test(p.name);
  const ordered = [...rows.filter(isFirst), ...rows.filter((p) => !isFirst(p))];
  for (const [index, p] of ordered.entries()) {
    await db.run('UPDATE products SET sort_order = ? WHERE id = ?', index + 1, p.id);
  }
  await db.run('UPDATE platform_settings SET products_order_ready = 2 WHERE id = 1');
}

/** Release whose migrations already ran on this database (empty when unknown). */
export async function readSchemaVersion(db: DbClient): Promise<string> {
  try {
    const row = await db.get<{ schema_version: string }>(
      'SELECT schema_version FROM platform_settings WHERE id = 1',
    );
    return row?.schema_version ?? '';
  } catch {
    return ''; // First start: table or column does not exist yet
  }
}

export async function writeSchemaVersion(db: DbClient, version: string): Promise<void> {
  await db.run('UPDATE platform_settings SET schema_version = ? WHERE id = 1', version);
}
