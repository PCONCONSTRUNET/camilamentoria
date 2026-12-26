import type { DbClient } from './connection.js';
import { env } from '../config/env.js';
import { ensureAdminAccount } from './connection.js';
import { hashPassword, newId } from '../utils/crypto.js';
import { addDaysIso, nowIso } from '../utils/timezone.js';

/**
 * Ensures the 2 standard onboarding modules exist cleanly:
 * 1) Apresentação & Boas-vindas (vídeo da mentora)
 * 2) Atividade Inicial: Conhecendo o Seu Caso (exercício com texto, arquivos e gravação de áudio)
 * Also upgrades untouched legacy dev-seed placeholder modules/lessons without touching custom admin content.
 */
export async function ensureStandardOnboardingCurriculum(db: DbClient): Promise<void> {
  const now = nowIso();
  const existingModules = await db.all<{ id: string; title: string }>(
    'SELECT id, title FROM modules ORDER BY sort_order ASC, created_at ASC',
  );

  // Create the standard modules only once: if the admin later deletes them all, they stay deleted
  const seedState = await db.get<{ onboarding_seeded: number }>(
    'SELECT onboarding_seeded FROM platform_settings WHERE id = 1',
  );
  if (seedState?.onboarding_seeded !== 1) {
    await db.run('UPDATE platform_settings SET onboarding_seeded = 1 WHERE id = 1');
  } else if (existingModules.length === 0) {
    return;
  }

  // Case 1: Fresh database with no modules -> create standard 2-module curriculum
  if (existingModules.length === 0) {
    const mod1 = newId();
    const mod2 = newId();
    const settings = await db.get<{ intro_video_url?: string | null }>(
      'SELECT intro_video_url FROM platform_settings WHERE id = 1',
    );
    const introUrl = settings?.intro_video_url?.trim() || '';

    await db.run(
      `INSERT INTO modules (id, title, description, status, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, 'published', 1, ?, ?)`,
      mod1,
      'Módulo 1 — Apresentação & Boas-vindas',
      'Vídeo oficial da Camila explicando como funciona a mentoria, a metodologia integrativa e dando as boas-vindas.',
      now,
      now,
    );
    await db.run(
      `INSERT INTO modules (id, title, description, status, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, 'published', 2, ?, ?)`,
      mod2,
      'Módulo 2 — Atividade Inicial: Conhecendo o Seu Caso',
      'Preencha esta atividade inicial com calma para que a Camila conheça melhor a sua história e saiba como e por onde iniciar sua mentoria.',
      now,
      now,
    );

    await db.run(
      `INSERT INTO lessons (id, module_id, title, summary, content_type, body_text, media_url, duration_seconds, status, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'video', ?, ?, 300, 'published', 1, ?, ?)`,
      newId(),
      mod1,
      'Boas-vindas e Apresentação da Mentoria',
      'Assista ao vídeo de boas-vindas da Camila explicando a jornada, o método integrativo e os primeiros passos.',
      'Seja muito bem-vinda à Camila Integrativa Mentoria.\n\nAssista ao vídeo de apresentação acima para entender como funcionam as nossas sessões e como aproveitar ao máximo este ambiente exclusivo.\n\nEm seguida, avance para o Módulo 2 e preencha sua Atividade Inicial por texto, anexos ou áudio para prepararmos o início do seu acompanhamento.',
      introUrl,
      now,
      now,
    );

    await db.run(
      `INSERT INTO lessons (id, module_id, title, summary, content_type, body_text, duration_seconds, status, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'exercise', ?, 900, 'published', 1, ?, ?)`,
      newId(),
      mod2,
      'Atividade Inicial — Mapeamento do Caso e Objetivos',
      'Escreva suas respostas, anexe documentos de apoio e grave áudios livres para a Camila conhecer melhor o seu caso antes de iniciar.',
      'Responda do seu jeito — você pode digitar abaixo, anexar arquivos e gravar quantos áudios quiser:\n\n• Qual é o principal desafio ou objetivo que trouxe você até a mentoria neste momento?\n• Há quanto tempo você percebe essa questão e como ela impacta sua vida pessoal ou profissional?\n• O que você já tentou até hoje e por onde sente que precisa começar primeiro?',
      now,
      now,
    );

    const products = await db.all<{ id: string }>("SELECT id FROM products WHERE id != 'custom-link-avulso'");
    for (const p of products) {
      await db.run(
        'INSERT INTO product_modules (product_id, module_id) VALUES (?, ?) ON CONFLICT DO NOTHING',
        p.id,
        mod1,
      );
      await db.run(
        'INSERT INTO product_modules (product_id, module_id) VALUES (?, ?) ON CONFLICT DO NOTHING',
        p.id,
        mod2,
      );
    }
    return;
  }

  // Case 2: Upgrade untouched legacy placeholder modules if still exact defaults
  const legacyMod1 = existingModules.find(
    (m) => m.title === 'Módulo 1 — Boas-vindas & Bases da Hipnose Integrativa',
  );
  const legacyMod2 = existingModules.find(
    (m) => m.title === 'Módulo 2 — Áudios Terapêuticos & Exercícios Práticos',
  );

  if (legacyMod1 && legacyMod2 && existingModules.length === 2) {
    const legacyLessons = await db.all<{
      id: string;
      module_id: string;
      title: string;
      storage_filename: string | null;
      media_url: string | null;
    }>('SELECT id, module_id, title, storage_filename, media_url FROM lessons');

    const welcomeLesson = legacyLessons.find(
      (l) => l.title === 'Boas-vindas e Diretrizes da Mentoria',
    );
    const exerciseLesson = legacyLessons.find(
      (l) => l.title === 'Exercício — Mapeamento de Objetivos e Estado Desejado',
    );
    const linkPlaceholder = legacyLessons.find(
      (l) => l.title === 'Checklist de Preparação para Sessão ao Vivo',
    );
    const guidePlaceholder = legacyLessons.find(
      (l) => l.title === 'Guia de Respiração Coerente (Pré-Indução)',
    );

    if (welcomeLesson && exerciseLesson && legacyLessons.length <= 4) {
      const settings = await db.get<{ intro_video_url?: string | null }>(
        'SELECT intro_video_url FROM platform_settings WHERE id = 1',
      );
      const fallbackVideo = welcomeLesson.media_url || settings?.intro_video_url?.trim() || '';

      await db.run(
        `UPDATE modules
         SET title = ?, description = ?, sort_order = 1, updated_at = ?
         WHERE id = ?`,
        'Módulo 1 — Apresentação & Boas-vindas',
        'Vídeo oficial da Camila explicando como funciona a mentoria, a metodologia integrativa e dando as boas-vindas.',
        now,
        legacyMod1.id,
      );

      await db.run(
        `UPDATE modules
         SET title = ?, description = ?, sort_order = 2, updated_at = ?
         WHERE id = ?`,
        'Módulo 2 — Atividade Inicial: Conhecendo o Seu Caso',
        'Preencha esta atividade inicial com calma para que a Camila conheça melhor a sua história e saiba como e por onde iniciar sua mentoria.',
        now,
        legacyMod2.id,
      );

      await db.run(
        `UPDATE lessons
         SET module_id = ?, title = ?, summary = ?, content_type = 'video',
             body_text = ?, media_url = ?, sort_order = 1, updated_at = ?
         WHERE id = ?`,
        legacyMod1.id,
        'Boas-vindas e Apresentação da Mentoria',
        'Assista ao vídeo de boas-vindas da Camila explicando a jornada, o método integrativo e os primeiros passos.',
        'Seja muito bem-vinda à Camila Integrativa Mentoria.\n\nAssista ao vídeo de apresentação acima para entender como funcionam as nossas sessões e como aproveitar ao máximo este ambiente exclusivo.\n\nEm seguida, avance para o Módulo 2 e preencha sua Atividade Inicial por texto, anexos ou áudio para prepararmos o início do seu acompanhamento.',
        fallbackVideo,
        now,
        welcomeLesson.id,
      );

      await db.run(
        `UPDATE lessons
         SET module_id = ?, title = ?, summary = ?, content_type = 'exercise',
             body_text = ?, sort_order = 1, updated_at = ?
         WHERE id = ?`,
        legacyMod2.id,
        'Atividade Inicial — Mapeamento do Caso e Objetivos',
        'Escreva suas respostas, anexe documentos de apoio e grave áudios livres para a Camila conhecer melhor o seu caso antes de iniciar.',
        'Responda do seu jeito — você pode digitar abaixo, anexar arquivos e gravar quantos áudios quiser:\n\n• Qual é o principal desafio ou objetivo que trouxe você até a mentoria neste momento?\n• Há quanto tempo você percebe essa questão e como ela impacta sua vida pessoal ou profissional?\n• O que você já tentou até hoje e por onde sente que precisa começar primeiro?',
        now,
        exerciseLesson.id,
      );

      for (const extra of [linkPlaceholder, guidePlaceholder]) {
        if (extra && !extra.storage_filename) {
          await db.run('DELETE FROM lessons WHERE id = ?', extra.id);
        }
      }

      const products = await db.all<{ id: string }>("SELECT id FROM products WHERE id != 'custom-link-avulso'");
      for (const p of products) {
        await db.run(
          'INSERT INTO product_modules (product_id, module_id) VALUES (?, ?) ON CONFLICT DO NOTHING',
          p.id,
          legacyMod1.id,
        );
        await db.run(
          'INSERT INTO product_modules (product_id, module_id) VALUES (?, ?) ON CONFLICT DO NOTHING',
          p.id,
          legacyMod2.id,
        );
      }
    }
  }
}

/**
 * Seeds realistic sample data strictly in non-production environments.
 * In production, only the private admin account is ensured.
 */
export async function seedDevelopmentData(db: DbClient): Promise<{ seeded: boolean }> {
  await ensureAdminAccount(db);

  if (env.isProd) {
    await ensureStandardOnboardingCurriculum(db);
    return { seeded: false };
  }

  const [existingMember, existingCategory, existingProduct] = await Promise.all([
    db.get<{ id: string }>("SELECT id FROM users WHERE role = 'member' LIMIT 1"),
    db.get<{ id: string }>('SELECT id FROM categories LIMIT 1'),
    db.get<{ id: string }>("SELECT id FROM products WHERE id != 'custom-link-avulso' LIMIT 1"),
  ]);

  if (existingMember || existingCategory || existingProduct) {
    return { seeded: false };
  }

  const now = nowIso();
  const admin = await db.get<{ id: string }>("SELECT id FROM users WHERE role = 'admin' LIMIT 1");
  if (!admin) return { seeded: false };

  await db.run(
    `UPDATE platform_settings
     SET whatsapp_number = '5548999287685',
         contact_email = 'mentoriaelo@proton.me',
         instagram_url = 'https://www.instagram.com/eu.camilahipnoseintegrativa/',
         attendance_hours = 'Segunda a Sexta, das 09h às 18h (Horário de Brasília)',
         updated_at = ?
     WHERE id = 1`,
    now,
  );

  const cat1 = newId();
  const cat2 = newId();
  await db.run(
    'INSERT INTO categories (id, name, slug, sort_order, created_at) VALUES (?, ?, ?, ?, ?)',
    cat1,
    'Fundamentos da Hipnose Integrativa',
    'fundamentos-hipnose-integrativa',
    1,
    now,
  );
  await db.run(
    'INSERT INTO categories (id, name, slug, sort_order, created_at) VALUES (?, ?, ?, ?, ?)',
    cat2,
    'Práticas Guiadas & Reprogramação',
    'praticas-guiadas',
    2,
    now,
  );

  const prodMentoriaId = newId();
  const prodImersaoId = newId();
  await db.run(
    `INSERT INTO products (
      id, slug, name, description, price_cents, currency, billing_cycle, mentorship_format,
      individual_mentorships_count, group_mentorships_access, access_duration_days,
      status, featured, sort_order, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'BRL', 'semestral', 'individual', ?, ?, ?, 'active', ?, ?, ?, ?)`,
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

  await db.run(
    `INSERT INTO products (
      id, slug, name, description, price_cents, currency, billing_cycle, mentorship_format,
      individual_mentorships_count, group_mentorships_access, access_duration_days,
      status, featured, sort_order, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'BRL', 'mensal', 'individual', ?, ?, ?, 'active', ?, ?, ?, ?)`,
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

  const mod1 = newId();
  const mod2 = newId();
  await db.run(
    `INSERT INTO modules (id, category_id, title, description, status, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'published', 1, ?, ?)`,
    mod1,
    cat1,
    'Módulo 1 — Apresentação & Boas-vindas',
    'Vídeo oficial da Camila explicando como funciona a mentoria, a metodologia integrativa e dando as boas-vindas.',
    now,
    now,
  );
  await db.run(
    `INSERT INTO modules (id, category_id, title, description, status, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'published', 2, ?, ?)`,
    mod2,
    cat2,
    'Módulo 2 — Atividade Inicial: Conhecendo o Seu Caso',
    'Preencha esta atividade inicial com calma para que a Camila conheça melhor a sua história e saiba como e por onde iniciar sua mentoria.',
    now,
    now,
  );

  await db.run(
    'INSERT INTO product_modules (product_id, module_id) VALUES (?, ?)',
    prodMentoriaId,
    mod1,
  );
  await db.run(
    'INSERT INTO product_modules (product_id, module_id) VALUES (?, ?)',
    prodMentoriaId,
    mod2,
  );
  await db.run(
    'INSERT INTO product_modules (product_id, module_id) VALUES (?, ?)',
    prodImersaoId,
    mod1,
  );
  await db.run(
    'INSERT INTO product_modules (product_id, module_id) VALUES (?, ?)',
    prodImersaoId,
    mod2,
  );

  const l1 = newId();
  const l2 = newId();

  await db.run(
    `INSERT INTO lessons (id, module_id, title, summary, content_type, body_text, duration_seconds, status, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'video', ?, 300, 'published', 1, ?, ?)`,
    l1,
    mod1,
    'Boas-vindas e Apresentação da Mentoria',
    'Assista ao vídeo de boas-vindas da Camila explicando a jornada, o método integrativo e os primeiros passos.',
    'Seja muito bem-vinda à Camila Integrativa Mentoria.\n\nAssista ao vídeo de apresentação acima para entender como funcionam as nossas sessões e como aproveitar ao máximo este ambiente exclusivo.\n\nEm seguida, avance para o Módulo 2 e preencha sua Atividade Inicial por texto, anexos ou áudio para prepararmos o início do seu acompanhamento.',
    now,
    now,
  );

  await db.run(
    `INSERT INTO lessons (id, module_id, title, summary, content_type, body_text, duration_seconds, status, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'exercise', ?, 900, 'published', 1, ?, ?)`,
    l2,
    mod2,
    'Atividade Inicial — Mapeamento do Caso e Objetivos',
    'Escreva suas respostas, anexe documentos de apoio e grave áudios livres para a Camila conhecer melhor o seu caso antes de iniciar.',
    'Responda do seu jeito — você pode digitar abaixo, anexar arquivos e gravar quantos áudios quiser:\n\n• Qual é o principal desafio ou objetivo que trouxe você até a mentoria neste momento?\n• Há quanto tempo você percebe essa questão e como ela impacta sua vida pessoal ou profissional?\n• O que você já tentou até hoje e por onde sente que precisa começar primeiro?',
    now,
    now,
  );

  const member1Id = newId();
  const member2Id = newId();
  const memberPass = await hashPassword('Mentoria@2026');

  await db.run(
    `INSERT INTO users (id, role, full_name, email, phone, password_hash, status, lgpd_consent_at, created_at, updated_at)
     VALUES (?, 'member', ?, ?, ?, ?, 'active', ?, ?, ?)`,
    member1Id,
    'Mariana Costa',
    'mariana@exemplo.com',
    '11988881111',
    memberPass,
    now,
    now,
    now,
  );

  await db.run(
    `INSERT INTO users (id, role, full_name, email, phone, password_hash, status, lgpd_consent_at, created_at, updated_at)
     VALUES (?, 'member', ?, ?, ?, ?, 'active', ?, ?, ?)`,
    member2Id,
    'Beatriz Almeida',
    'beatriz@exemplo.com',
    '11977772222',
    memberPass,
    now,
    now,
    now,
  );

  const pay1 = newId();
  await db.run(
    `INSERT INTO payments (
      id, user_id, product_id, amount_cents, currency, gateway, payment_method,
      provider_payment_id, status, paid_at, notes, created_at, updated_at
    ) VALUES (?, ?, ?, 199700, 'BRL', 'manual', 'pix', ?, 'approved', ?, 'Pagamento inicial (dev seed)', ?, ?)`,
    pay1,
    member1Id,
    prodMentoriaId,
    `dev-pix-${pay1.slice(0, 8)}`,
    now,
    now,
    now,
  );

  await db.run(
    `INSERT INTO enrollments (
      id, user_id, product_id, payment_id, source, status,
      individual_mentorships_granted, group_mentorships_access, granted_at, expires_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'manual', 'active', 6, 0, ?, ?, ?, ?)`,
    newId(),
    member1Id,
    prodMentoriaId,
    pay1,
    now,
    addDaysIso(now, 180),
    now,
    now,
  );

  await db.run(
    `INSERT INTO payments (
      id, user_id, product_id, amount_cents, currency, gateway, payment_method,
      provider_payment_id, status, notes, created_at, updated_at
    ) VALUES (?, ?, ?, 59700, 'BRL', 'manual', 'pix', ?, 'pending', 'Aguardando confirmação (dev seed)', ?, ?)`,
    newId(),
    member2Id,
    prodImersaoId,
    `dev-pending-${newId().slice(0, 8)}`,
    now,
    now,
  );

  await db.run(
    `INSERT INTO announcements (id, title, body, status, created_by, published_at, created_at)
     VALUES (?, ?, ?, 'published', ?, ?, ?)`,
    newId(),
    'Ciclo de Mentorias Integrativas Aberto',
    'Bem-vinda ao nosso novo ambiente exclusivo. Confira os módulos iniciais e ative as notificações para receber os lembretes das suas sessões ao vivo.',
    admin.id,
    now,
    now,
  );

  await db.run(
    `INSERT INTO notifications (id, user_id, type, title, body, link_url, created_at)
     VALUES (?, ?, 'access_granted', ?, ?, '/app/conteudos', ?)`,
    newId(),
    member1Id,
    'Acesso liberado: Mentoria Integrativa Essência',
    'Seus conteúdos exclusivos já estão disponíveis na área de membros.',
    now,
  );

  return { seeded: true };
}
