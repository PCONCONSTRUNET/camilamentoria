import type { DatabaseSync } from 'node:sqlite';
import { env } from '../config/env.js';
import { ensureAdminAccount } from './connection.js';
import { hashPassword, newId } from '../utils/crypto.js';
import { addDaysIso, nowIso } from '../utils/timezone.js';

/**
 * Seeds realistic sample data strictly in non-production environments.
 * In production, only the private admin account is ensured.
 */
export async function seedDevelopmentData(db: DatabaseSync): Promise<{ seeded: boolean }> {
  await ensureAdminAccount(db);

  if (env.isProd) {
    return { seeded: false };
  }

  const existingMember = db
    .prepare("SELECT id FROM users WHERE role = 'member' LIMIT 1")
    .get() as { id: string } | undefined;

  if (existingMember) {
    return { seeded: false };
  }

  const now = nowIso();
  const admin = db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get() as { id: string };

  // Update contact defaults for local dev preview
  db.prepare(
    `UPDATE platform_settings
     SET whatsapp_number = '5511999990000',
         contact_email = 'contato@camilaintegrativa.com.br',
         instagram_url = 'https://instagram.com/camilaintegrativa',
         attendance_hours = 'Segunda a Sexta, das 09h às 18h (Horário de Brasília)',
         updated_at = ?
     WHERE id = 1`,
  ).run(now);

  // Sample Categories
  const cat1 = newId();
  const cat2 = newId();
  db.prepare('INSERT INTO categories (id, name, slug, sort_order, created_at) VALUES (?, ?, ?, ?, ?)').run(
    cat1,
    'Fundamentos da Hipnose Integrativa',
    'fundamentos-hipnose-integrativa',
    1,
    now,
  );
  db.prepare('INSERT INTO categories (id, name, slug, sort_order, created_at) VALUES (?, ?, ?, ?, ?)').run(
    cat2,
    'Práticas Guiadas & Reprogramação',
    'praticas-guiadas',
    2,
    now,
  );

  // Sample Products
  const prodMentoriaId = newId();
  const prodImersaoId = newId();
  db.prepare(
    `INSERT INTO products (
      id, slug, name, description, price_cents, currency, billing_cycle, mentorship_format,
      individual_mentorships_count, group_mentorships_access, access_duration_days,
      status, featured, sort_order, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'BRL', 'semestral', 'individual', ?, ?, ?, 'active', ?, ?, ?, ?)`,
  ).run(
    prodMentoriaId,
    'mentoria-integrativa-essencia',
    'Pacote Mentoria ELO — 6 Sessões',
    'Pacote completo com 6 sessões individuais de hipnose integrativa para finalizar em até 6 meses, áudios terapêuticos e Certificado de Conclusão.',
    199700,
    6,
    0,
    180,
    1,
    1,
    now,
    now,
  );

  db.prepare(
    `INSERT INTO products (
      id, slug, name, description, price_cents, currency, billing_cycle, mentorship_format,
      individual_mentorships_count, group_mentorships_access, access_duration_days,
      status, featured, sort_order, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'BRL', 'mensal', 'individual', ?, ?, ?, 'active', ?, ?, ?, ?)`,
  ).run(
    prodImersaoId,
    'jornada-clareza-mental',
    'Mentoria ELO — Plano Mensal (2 Sessões)',
    'Acompanhamento mensal com 1 a 2 sessões individuais ao vivo e acesso completo aos conteúdos. Certificado liberado após concluir 6 sessões.',
    59700,
    2,
    0,
    30,
    0,
    2,
    now,
    now,
  );

  // Sample Modules
  const mod1 = newId();
  const mod2 = newId();
  db.prepare(
    `INSERT INTO modules (id, category_id, title, description, status, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'published', 1, ?, ?)`,
  ).run(
    mod1,
    cat1,
    'Módulo 1 — Boas-vindas & Bases da Hipnose Integrativa',
    'Alinhamento inicial da sua jornada, compreensão da mente consciente e subconsciente e preparo para os atendimentos.',
    now,
    now,
  );
  db.prepare(
    `INSERT INTO modules (id, category_id, title, description, status, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'published', 2, ?, ?)`,
  ).run(
    mod2,
    cat2,
    'Módulo 2 — Áudios Terapêuticos & Exercícios Práticos',
    'Induções guiadas de relaxamento profundo, protocolos de foco e caderno de exercícios integrativos.',
    now,
    now,
  );

  // Link products to modules
  db.prepare('INSERT INTO product_modules (product_id, module_id) VALUES (?, ?)').run(prodMentoriaId, mod1);
  db.prepare('INSERT INTO product_modules (product_id, module_id) VALUES (?, ?)').run(prodMentoriaId, mod2);
  db.prepare('INSERT INTO product_modules (product_id, module_id) VALUES (?, ?)').run(prodImersaoId, mod1);

  // Sample Lessons covering content types cleanly
  const l1 = newId();
  const l2 = newId();
  const l3 = newId();
  const l4 = newId();

  db.prepare(
    `INSERT INTO lessons (id, module_id, title, summary, content_type, body_text, duration_seconds, status, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'text', ?, 300, 'published', 1, ?, ?)`,
  ).run(
    l1,
    mod1,
    'Boas-vindas e Diretrizes da Mentoria',
    'Como aproveitar cada módulo, preparar seu ambiente e acompanhar sua evolução.',
    'Seja muito bem-vinda à Camila Integrativa Mentoria.\n\nNeste espaço reservado, cada aula, áudio guiado e encontro individual foi estruturado para sustentar sua transformação pessoal e profissional com segurança, clareza e método.\n\nRecomendações iniciais:\n1. Reserve um ambiente silencioso para os áudios e práticas.\n2. Utilize fones de ouvido nas sessões de relaxamento integrativo.\n3. Registre suas percepções nos exercícios ao final de cada etapa.',
    now,
    now,
  );

  db.prepare(
    `INSERT INTO lessons (id, module_id, title, summary, content_type, body_text, duration_seconds, status, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'exercise', ?, 600, 'published', 2, ?, ?)`,
  ).run(
    l2,
    mod1,
    'Exercício — Mapeamento de Objetivos e Estado Desejado',
    'Atividade reflexiva para definir metas claras antes da sua sessão individual.',
    'Responda com tranquilidade no campo de anotações abaixo:\n\n• Qual padrão emocional ou profissional você deseja ressignificar nos próximos 90 dias?\n• Como você saberá, na prática, que sua mente entrou em um novo estado de clareza e segurança?\n• Qual compromisso simples você assume com você mesma esta semana?',
    now,
    now,
  );

  db.prepare(
    `INSERT INTO lessons (id, module_id, title, summary, content_type, body_text, external_url, status, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'link', ?, ?, 'published', 3, ?, ?)`,
  ).run(
    l3,
    mod2,
    'Checklist de Preparação para Sessão ao Vivo',
    'Guia rápido de preparo de áudio, postura e ambiente para máxima receptividade.',
    'Acesse o roteiro de preparação antes de cada mentoria individual ou em grupo.',
    'https://support.google.com/meet',
    now,
    now,
  );

  db.prepare(
    `INSERT INTO lessons (id, module_id, title, summary, content_type, body_text, status, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'material', ?, 'published', 4, ?, ?)`,
  ).run(
    l4,
    mod2,
    'Guia de Respiração Coerente (Pré-Indução)',
    'Técnica prática de 4 minutos para desacelerar o sistema nervoso autônomo.',
    'Protocolo 4-4-6:\n• Inspire suavemente pelo nariz contando até 4.\n• Sustente o ar com conforto por 4 segundos.\n• Exale lentamente pela boca contando até 6.\n• Repita por 6 ciclos antes de iniciar sua escuta terapêutica.',
    now,
    now,
  );

  // Sample Clients
  const member1Id = newId();
  const member2Id = newId();
  const memberPass = await hashPassword('Mentoria@2026');

  db.prepare(
    `INSERT INTO users (id, role, full_name, email, phone, password_hash, status, lgpd_consent_at, created_at, updated_at)
     VALUES (?, 'member', ?, ?, ?, ?, 'active', ?, ?, ?)`,
  ).run(member1Id, 'Mariana Costa', 'mariana@exemplo.com', '11988881111', memberPass, now, now, now);

  db.prepare(
    `INSERT INTO users (id, role, full_name, email, phone, password_hash, status, lgpd_consent_at, created_at, updated_at)
     VALUES (?, 'member', ?, ?, ?, ?, 'active', ?, ?, ?)`,
  ).run(member2Id, 'Beatriz Almeida', 'beatriz@exemplo.com', '11977772222', memberPass, now, now, now);

  // Sample Payment & Enrollment for Mariana
  const pay1 = newId();
  db.prepare(
    `INSERT INTO payments (
      id, user_id, product_id, amount_cents, currency, gateway, payment_method,
      provider_payment_id, status, paid_at, notes, created_at, updated_at
    ) VALUES (?, ?, ?, 199700, 'BRL', 'manual', 'pix', ?, 'approved', ?, 'Pagamento inicial (dev seed)', ?, ?)`,
  ).run(pay1, member1Id, prodMentoriaId, `dev-pix-${pay1.slice(0, 8)}`, now, now, now);

  db.prepare(
    `INSERT INTO enrollments (
      id, user_id, product_id, payment_id, source, status,
      individual_mentorships_granted, group_mentorships_access, granted_at, expires_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'manual', 'active', 6, 0, ?, ?, ?, ?)`,
  ).run(newId(), member1Id, prodMentoriaId, pay1, now, addDaysIso(now, 180), now, now);

  // Pending Payment for Beatriz
  db.prepare(
    `INSERT INTO payments (
      id, user_id, product_id, amount_cents, currency, gateway, payment_method,
      provider_payment_id, status, notes, created_at, updated_at
    ) VALUES (?, ?, ?, 59700, 'BRL', 'manual', 'pix', ?, 'pending', 'Aguardando confirmação (dev seed)', ?, ?)`,
  ).run(newId(), member2Id, prodImersaoId, `dev-pending-${newId().slice(0, 8)}`, now, now);

  // Announcement & Welcome Notification
  db.prepare(
    `INSERT INTO announcements (id, title, body, status, created_by, published_at, created_at)
     VALUES (?, ?, ?, 'published', ?, ?, ?)`,
  ).run(
    newId(),
    'Ciclo de Mentorias Integrativas Aberto',
    'Bem-vinda ao nosso novo ambiente exclusivo. Confira os módulos iniciais e ative as notificações para receber os lembretes das suas sessões ao vivo.',
    admin.id,
    now,
    now,
  );

  db.prepare(
    `INSERT INTO notifications (id, user_id, type, title, body, link_url, created_at)
     VALUES (?, ?, 'access_granted', ?, ?, '/app/conteudos', ?)`,
  ).run(
    newId(),
    member1Id,
    'Acesso liberado: Mentoria Integrativa Essência',
    'Seus conteúdos exclusivos já estão disponíveis na área de membros.',
    now,
  );

  return { seeded: true };
}
