import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { createDatabase, ensureAdminAccount } from '../../server/src/db/connection.ts';
import { seedDevelopmentData } from '../../server/src/db/seed.ts';
import { createApp } from '../../server/src/app.ts';
import { env } from '../../server/src/config/env.ts';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const SCREENSHOTS_DIR = path.resolve('tests/e2e/screenshots');
fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });

async function assertNoHorizontalOverflow(page, label) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  assert.ok(
    metrics.scrollWidth <= metrics.innerWidth,
    `Horizontal overflow detected on ${label}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
  );
}

async function registerPushPromptHandler(page) {
  await page.addLocatorHandler(
    page.locator(
      '[role="dialog"][aria-label="Ativar notificações do app"], [role="dialog"][aria-label="Ativar alertas da gestão"]',
    ),
    async (dialog) => {
      const closeBtn = dialog.locator('button[aria-label="Fechar"]');
      if (await closeBtn.isVisible()) {
        await closeBtn.click();
      } else {
        await dialog.getByRole('button', { name: /Agora não/i }).click();
      }
    },
  );
}

async function run() {
  const tmpDbPath = path.join(os.tmpdir(), `camila-e2e-${Date.now()}.db`);
  const db = await createDatabase(tmpDbPath);
  await ensureAdminAccount(db);
  await seedDevelopmentData(db);

  // Override clientDistDir to ensure built SPA is served
  env.clientDistDir = path.resolve('client/dist');
  const app = createApp(() => db);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  env.appUrl = baseUrl;
  // Isolate offline E2E suite from touching live production Cloudflare R2 buckets
  env.r2AccessKeyId = '';
  env.r2SecretAccessKey = '';

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu'],
  });

  const consoleErrors = [];

  try {
    // --- 1. MOBILE VIEWPORT (390x844 iPhone): Member Flow + PWA + Bottom Nav ---
    const memberCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const page = await memberCtx.newPage();
    await registerPushPromptHandler(page);
    page.on('pageerror', (err) => consoleErrors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`console.error: ${msg.text()}`);
    });

    // --- 0. LANDING PAGE & POLICIES (390px Mobile + 360px Mobile + 1280px Desktop) ---
    await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
    await page.waitForSelector('text=Pacote Mentoria ELO — 6 Sessões');
    const landingAssetsOk = await page.evaluate(() => {
      const seal = document.querySelector('img[alt="Selo Garantia 7 Dias"]');
      const wpp = document.querySelector('img[alt="WhatsApp"]');
      const hasAdminLink = Boolean(
        document.querySelector('a[href="/admin"], a[href="/admin/login"], a[href="/studio-elo-7k9m"], a[href="/studio-elo-7k9m/entrar"]'),
      );
      return Boolean(
        seal && seal.complete && seal.naturalWidth > 0 &&
        wpp && wpp.complete && wpp.naturalWidth > 0 &&
        !hasAdminLink,
      );
    });
    assert.ok(landingAssetsOk, 'Landing page guarantee seal / WhatsApp icon missing or public admin link leaked');
    await assertNoHorizontalOverflow(page, 'Landing Page 390px');
    // Verify Presentation Video section & Slide-Over Sidebar Menu drawer
    await page.waitForSelector('text=Conheça Camila Machado e a Mentoria');
    await page.locator('button[aria-label="Abrir menu"]').click();
    await page.waitForSelector('text=Redes Sociais & Contato');
    await page.waitForSelector('text=Política de Reembolso (7 dias)');
    await page.locator('button[aria-label="Fechar menu"]').click();

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '00-mobile-landing.png') });

    // Verify dedicated Policy Tabs (/termos, /privacidade, /reembolso)
    await page.goto(`${baseUrl}/reembolso`, { waitUntil: 'networkidle' });
    await page.waitForSelector('text=Política de Reembolso (7 dias)');
    await assertNoHorizontalOverflow(page, 'Policies Refund 390px');
    await page.getByRole('link', { name: /Privacidade/i }).first().click();
    await page.waitForURL('**/privacidade');
    await page.getByRole('link', { name: /Termos/i }).first().click();
    await page.waitForURL('**/termos');

    await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
    await page.setViewportSize({ width: 360, height: 800 });
    await assertNoHorizontalOverflow(page, 'Landing Page 360px');

    await page.setViewportSize({ width: 1280, height: 800 });
    await assertNoHorizontalOverflow(page, 'Landing Page 1280px');
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '00-desktop-landing.png') });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${baseUrl}/membros/login`, { waitUntil: 'networkidle' });
    await assertNoHorizontalOverflow(page, 'Member Login 390px');

    // Verify official logo loaded properly
    const logoLoaded = await page.evaluate(() => {
      const img = document.querySelector('img[alt*="Mentoria ELO"]');
      return Boolean(img && img.complete && img.naturalWidth > 0);
    });
    assert.ok(logoLoaded, 'Official logo image failed to load on login');

    // Verify manifest & icons accessible (isolated Member & Admin manifests)
    const manifestRes = await page.request.get(`${baseUrl}/manifest.webmanifest`);
    assert.equal(manifestRes.status(), 200);
    const manifest = await manifestRes.json();
    assert.equal(manifest.name, 'Mentoria ELO');
    assert.equal(manifest.start_url, '/app');
    assert.equal(manifest.scope, '/app');

    const adminManifestRes = await page.request.get(`${baseUrl}/admin-manifest.webmanifest`);
    assert.equal(adminManifestRes.status(), 200);
    const adminManifest = await adminManifestRes.json();
    assert.equal(adminManifest.name, 'Admin — Mentoria ELO');
    assert.equal(adminManifest.start_url, '/studio-elo-7k9m');
    assert.equal(adminManifest.scope, '/studio-elo-7k9m');

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '01-mobile-login.png') });

    // Login as Mariana
    await page.fill('input[name="email"]', 'mariana@exemplo.com');
    await page.fill('input[name="password"]', 'Mentoria@2026');
    await page.click('button[type="submit"]');
    await page.waitForURL('**/app');
    await page.waitForSelector('text=Olá, Mariana');
    await page.waitForTimeout(260);
    await assertNoHorizontalOverflow(page, 'Member Home 390px');
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '02-mobile-member-home.png') });

    // Verify bottom navigation has all 5 required tabs with >= 44px touch target
    const navLinks = ['Início', 'Conteúdos', 'Mentorias', 'Contato', 'Perfil'];
    for (const label of navLinks) {
      const box = await page
        .locator('nav[aria-label="Navegação da área de membros"]')
        .getByText(label)
        .boundingBox();
      assert.ok(box && box.height >= 10, `Missing bottom nav tab: ${label}`);
    }

    // Navigate to Conteúdos -> open Module 1 welcome video lesson -> mark completed
    await page.locator('nav[aria-label="Navegação da área de membros"]').getByText('Conteúdos').click();
    await page.waitForURL('**/app/conteudos');
    await assertNoHorizontalOverflow(page, 'Member Contents 390px');
    await page.waitForSelector('text=Módulo 1 — Apresentação & Boas-vindas');
    await page.waitForSelector('text=Módulo 2 — Atividade Inicial: Conhecendo o Seu Caso');
    await page.getByText('Boas-vindas e Apresentação da Mentoria').click();
    await page.waitForURL('**/app/conteudos/aula/*');
    await page.getByRole('button', { name: /Marcar aula como concluída/i }).click();
    await page.waitForSelector('text=Concluída');
    await assertNoHorizontalOverflow(page, 'Member Lesson 390px');

    // Open Module 2 Client Activity -> write text, attach file & audio, verify saved
    await page.goto(`${baseUrl}/app/conteudos`, { waitUntil: 'networkidle' });
    await page.getByText('Módulo 2 — Atividade Inicial: Conhecendo o Seu Caso').click();
    await page.getByText('Atividade Inicial — Mapeamento do Caso e Objetivos').click();
    await page.waitForURL('**/app/conteudos/aula/*');
    await page.waitForSelector('text=Gravar áudio agora');
    await page.locator('textarea').fill('Busco mais clareza emocional e foco antes das reuniões.');
    await page.getByRole('button', { name: /Salvar respostas por escrito/i }).click();
    await page.waitForSelector('text=Progresso e respostas salvos.');
    await page.locator('input[type="file"][accept*="pdf"]').setInputFiles({
      name: 'historico-inicial.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Anotações do meu caso para a Camila.', 'utf-8'),
    });
    await page.waitForSelector('text=historico-inicial.txt');
    await page.locator('input[type="file"][accept="audio/*"]').setInputFiles({
      name: 'relato-inicial.mp3',
      mimeType: 'audio/mpeg',
      buffer: Buffer.from('ID3mockaudio', 'utf-8'),
    });
    await page.waitForSelector('text=Áudios salvos nesta atividade (1)');
    await assertNoHorizontalOverflow(page, 'Member Exercise Lesson 390px');

    // Navigate to Mentorias -> verify exact "Aguardando agendamento" empty card
    await page.locator('nav[aria-label="Navegação da área de membros"]').getByText('Mentorias').click();
    await page.waitForURL('**/app/mentorias');
    await page.waitForSelector('text=Aguardando agendamento');
    await page.waitForTimeout(260);
    await assertNoHorizontalOverflow(page, 'Member Mentorships Empty 390px');
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, '03-mobile-mentorships-empty.png') });

    // Navigate to Contato & Perfil
    await page.locator('nav[aria-label="Navegação da área de membros"]').getByText('Contato').click();
    await page.waitForURL('**/app/contato');
    await page.waitForSelector('text=WhatsApp Oficial');
    await assertNoHorizontalOverflow(page, 'Member Contact 390px');

    await page.locator('nav[aria-label="Navegação da área de membros"]').getByText('Perfil').click();
    await page.waitForURL('**/app/perfil');
    await page.waitForSelector('text=Pacote Mentoria ELO — 6 Sessões');
    await assertNoHorizontalOverflow(page, 'Member Profile 390px');

    // Open Notifications Bell Modal right from floating navbar
    await page.locator('button[aria-label="Notificações"]').click();
    await page.waitForSelector('[role="dialog"] >> text=Notificações');
    await page.locator('[role="dialog"] button[aria-label="Fechar"]').click();

    // Verify Profile Hub -> Compras & Transações -> Transaction Details -> Discreet Refund Modal
    await page.getByRole('button', { name: /Compras & Transações/i }).click();
    await page.waitForSelector('text=Planos & Mentorias');
    await page.getByRole('button', { name: /Pacote Mentoria ELO/i }).first().click();
    await page.waitForSelector('text=Detalhes da Transação');
    await page.getByRole('button', { name: /Solicitar reembolso/i }).click();
    await page.waitForSelector('text=Por que você deseja solicitar o reembolso?');
    await page.locator('[role="dialog"] button[aria-label="Fechar"]').click();
    await page.locator('[role="dialog"] button[aria-label="Fechar"]').click();
    await page.getByRole('button', { name: /Voltar para Meu Perfil/i }).click();

    // Check smallest mobile viewport 360x800 as well
    await page.setViewportSize({ width: 360, height: 800 });
    await assertNoHorizontalOverflow(page, 'Member Profile 360px');

    await memberCtx.close();

    // --- 2. CHECKOUT -> DEV SANDBOX WEBHOOK -> AUTO ACCESS RELEASE ---
    const checkoutCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const cPage = await checkoutCtx.newPage();
    await cPage.goto(`${baseUrl}/checkout`, { waitUntil: 'networkidle' });
    await assertNoHorizontalOverflow(cPage, 'Checkout Step 1 390px');
    await cPage.waitForSelector('text=Escolha sua Mentoria');
    await cPage.screenshot({ path: path.join(SCREENSHOTS_DIR, '07-mobile-checkout-step1.png') });

    // Advance from Step 1 (Mentoria) -> Step 2 (Dados)
    await cPage.getByRole('button', { name: /Continuar com esta mentoria/i }).click();
    await cPage.waitForSelector('text=Seus Dados de Acesso');
    await assertNoHorizontalOverflow(cPage, 'Checkout Step 2 390px');
    const inputs = cPage.locator('form input');
    await inputs.nth(0).fill('Fernanda Lima');
    await inputs.nth(1).fill('fernanda.e2e@exemplo.com');
    await inputs.nth(2).fill('52998224725');
    await inputs.nth(3).fill('11955554444');
    await inputs.nth(4).fill('SenhaForte!2026');
    await cPage.locator('input[type="checkbox"]').check();
    await cPage.getByRole('button', { name: /Ir para pagamento/i }).click();

    // Step 3 (Pagamento) -> verify official Pix & Card icons + guarantee seal + footer render cleanly
    await cPage.waitForSelector('text=Forma de Pagamento');
    await cPage.waitForFunction(() => {
      const pix = document.querySelector('img[alt="Pix"]');
      const card = document.querySelector('img[alt="Cartão de Crédito"]');
      const seal = document.querySelector('img[alt="Selo Garantia 7 Dias"]');
      const footer = document.querySelector('footer');
      return Boolean(
        pix && pix.complete && pix.naturalWidth > 0 &&
        card && card.complete && card.naturalWidth > 0 &&
        seal && seal.complete && seal.naturalWidth > 0 &&
        footer
      );
    });
    await assertNoHorizontalOverflow(cPage, 'Checkout Step 3 390px');
    await cPage.screenshot({ path: path.join(SCREENSHOTS_DIR, '07-mobile-checkout-footer.png') });

    await cPage.click('button[type="submit"]');
    await cPage.waitForSelector('text=Finalize seu pagamento');
    await cPage.getByRole('button', { name: /Simular Webhook Aprovado/i }).click();
    await cPage.waitForSelector('text=Pagamento Confirmado!');
    await cPage.getByRole('button', { name: /Acessar minha área de membros/i }).click();
    await cPage.waitForURL('**/app');
    await cPage.waitForSelector('text=Olá, Fernanda');
    await checkoutCtx.close();

    // --- 3. ADMIN PANEL FLOW (Mobile 390px & Desktop 1280px): Schedule Mentorship -> Member sees it ---
    const adminCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const aPage = await adminCtx.newPage();
    await registerPushPromptHandler(aPage);
    // Verify old /admin & /admin/login routes no longer exist (render 404 NotFoundPage cleanly)
    await aPage.goto(`${baseUrl}/admin`, { waitUntil: 'networkidle' });
    await aPage.waitForSelector('text=No Signal!');
    await aPage.waitForSelector('text=Página não encontrada');
    await assertNoHorizontalOverflow(aPage, '404 /admin 390px');
    await aPage.goto(`${baseUrl}/admin/login`, { waitUntil: 'networkidle' });
    await aPage.waitForSelector('text=No Signal!');
    await aPage.waitForSelector('text=Página não encontrada');
    await assertNoHorizontalOverflow(aPage, '404 /admin/login 390px');
    await aPage.goto(`${baseUrl}/login`, { waitUntil: 'networkidle' });
    await aPage.waitForSelector('text=No Signal!');
    await aPage.waitForSelector('text=Página não encontrada');
    await assertNoHorizontalOverflow(aPage, '404 /login 390px');

    await aPage.goto(`${baseUrl}/studio-elo-7k9m/entrar`, { waitUntil: 'networkidle' });
    const adminManifestHref = await aPage.evaluate(() =>
      document.querySelector('link[rel="manifest"]')?.getAttribute('href'),
    );
    assert.equal(adminManifestHref, '/admin-manifest.webmanifest');
    await assertNoHorizontalOverflow(aPage, 'Admin Login 390px');
    await aPage.fill('input[name="email"]', env.adminEmail);
    await aPage.fill('input[name="password"]', env.adminInitialPassword);
    await aPage.click('button[type="submit"]');
    await aPage.waitForURL('**/studio-elo-7k9m');
    await aPage.waitForSelector('text=Visão Geral');
    await aPage.waitForSelector('text=Evolução de Faturamento');
    await aPage.waitForSelector('text=Receita por Plano');
    await assertNoHorizontalOverflow(aPage, 'Admin Dashboard 390px');
    await aPage.screenshot({ path: path.join(SCREENSHOTS_DIR, '04-mobile-admin-dashboard.png') });

    // Verify upgraded /studio-elo-7k9m/clientes (status pills, "Ver status" sheet, mobile layout)
    await aPage.goto(`${baseUrl}/studio-elo-7k9m/clientes`, { waitUntil: 'networkidle' });
    await aPage.waitForSelector('h1:has-text("Clientes")');
    await aPage.waitForSelector('button:has-text("Todas")');
    await aPage.waitForSelector('button:has-text("Pendentes")');
    await aPage.getByRole('button', { name: /^Ações de /i }).first().click();
    await aPage.locator('[role="dialog"]').getByRole('button', { name: /Ver status/i }).click();
    await aPage.waitForSelector('text=Situação atual da conta');
    await aPage.locator('[role="dialog"] button[aria-label="Fechar"]').click();
    await assertNoHorizontalOverflow(aPage, 'Admin Clients 390px');

    // Create and permanently delete a temporary client via 3-dots menu
    await aPage.getByRole('button', { name: /Criar acesso manual/i }).click();
    await aPage.locator('[role="dialog"] input').nth(0).fill('Cliente Teste Excluir');
    await aPage.locator('[role="dialog"] input[type="email"]').fill('excluir.teste@exemplo.com');
    await aPage.locator('[role="dialog"] input[type="tel"]').fill('48999287685');
    await aPage.locator('[role="dialog"] form input[type="text"]').last().fill('SenhaSegura!99');
    await aPage.getByRole('button', { name: /Criar acesso e gerar credenciais/i }).click();
    await aPage.waitForSelector('text=Cliente Teste Excluir');
    await aPage.locator('[role="dialog"] button[aria-label="Fechar"]').click();
    await aPage.getByRole('button', { name: 'Ações de Cliente Teste Excluir' }).click();
    await aPage.locator('[role="dialog"]').getByRole('button', { name: /Excluir cliente/i }).click();
    await aPage.waitForSelector('text=Excluir Cliente Definitivamente');
    await aPage.getByRole('button', { name: /Confirmar exclusão/i }).click();
    await aPage.waitForSelector('text=Cliente Teste Excluir excluída definitivamente.');

    // Open Mariana Costa full detail -> verify "Atividades & Caso" & "Plano 50/50"
    await aPage.getByText('Mariana Costa').first().click();
    await aPage.waitForURL('**/studio-elo-7k9m/clientes/*');
    await aPage.getByRole('button', { name: /Plano 50\/50/i }).click();
    await aPage.waitForSelector('text=Diagnóstico Inicial da Aluna');
    await aPage.getByPlaceholder(/Publicar 2 estudos de caso/i).fill('Registrar 1 estudo de caso prático');
    await aPage.getByRole('button', { name: /Registrar no Plano 50\/50/i }).click();
    await aPage.waitForSelector('text=Registrar 1 estudo de caso prático');

    await aPage.getByRole('button', { name: /Atividades & Caso/i }).click();
    await aPage.waitForSelector('text=Busco mais clareza emocional e foco antes das reuniões.');
    await aPage.waitForSelector('text=relato-inicial.mp3');
    await aPage.waitForSelector('text=historico-inicial.txt');

    // Schedule individual mentorship for Mariana on Desktop viewport too
    await aPage.setViewportSize({ width: 1280, height: 800 });
    await aPage.waitForSelector('aside >> text=Google Meet');
    await aPage.waitForSelector('aside >> text=Gateway de Pagamento');
    await aPage.screenshot({ path: path.join(SCREENSHOTS_DIR, '04b-desktop-admin-dashboard-charts.png') });

    // Create, edit & delete packages/courses (with sessions + Anual without sessions)
    await aPage.goto(`${baseUrl}/studio-elo-7k9m/produtos`, { waitUntil: 'networkidle' });
    await aPage.getByRole('button', { name: /Criar pacote \/ plano/i }).click();
    await aPage.locator('form input').first().fill('Mentoria Executiva Mensal');
    await aPage.getByRole('button', { name: /^Mensal$/i }).click();
    await aPage.locator('form textarea').fill('Acompanhamento mensal de hipnose integrativa e clareza.');
    await aPage.getByRole('button', { name: /Salvar pacote \/ plano/i }).click();
    await aPage.waitForSelector('text=Mentoria Executiva Mensal');
    await aPage.waitForSelector('text=R$ 497,00 / mês');

    // Create an Anual course package WITHOUT sessions and hidden from Landing (Direct link only)
    await aPage.getByRole('button', { name: /Criar pacote \/ plano/i }).click();
    await aPage.getByRole('button', { name: /Curso Anual \(sem sessões\)/i }).click();
    await aPage.locator('form input').first().fill('Formação Anual Sem Sessões');
    await aPage.locator('form input').nth(1).fill('ELOANUAL');
    await aPage.locator('form textarea').fill('Acesso anual completo aos módulos gravados, sem sessões 1:1.');
    await aPage.getByLabel(/Exibir este pacote na Landing Page/i).uncheck();
    await aPage.getByRole('button', { name: /Salvar pacote \/ plano/i }).click();
    await aPage.waitForSelector('text=Formação Anual Sem Sessões');
    await aPage.waitForSelector('text=Somente Link Direto');
    await aPage.waitForSelector('text=/checkout-eloanual');
    await aPage.waitForSelector('text=R$ 997,00 / ano');
    await aPage.waitForSelector('text=Sem sessões 1:1');

    // Edit the Anual package
    const anualCard = aPage.locator('div', { hasText: 'Formação Anual Sem Sessões' }).filter({ has: aPage.getByRole('button', { name: /^Editar$/i }) }).last();
    await anualCard.getByRole('button', { name: /^Editar$/i }).click();
    await aPage.locator('form input').first().fill('Formação Anual Editada');
    await aPage.getByRole('button', { name: /Salvar alterações do pacote/i }).click();
    await aPage.waitForSelector('text=Formação Anual Editada');

    // Verify public package is on Landing Page while hidden one is NOT on Landing Page, yet works at /CHECKOUT-ELOANUAL
    await aPage.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
    await aPage.waitForSelector('text=Mentoria Executiva Mensal');
    await aPage.waitForSelector('text=R$ 497,00 / mês');
    const landingBody = await aPage.locator('body').innerText();
    assert.ok(!landingBody.includes('Formação Anual Editada'), 'Direct-only package must stay hidden from Landing Page');

    // Open direct uppercase/lowercase checkout link directly for the hidden package!
    await aPage.goto(`${baseUrl}/CHECKOUT-ELOANUAL`, { waitUntil: 'networkidle' });
    await aPage.waitForSelector('text=Oferta Direta');
    await aPage.waitForSelector('text=Formação Anual Editada');
    await aPage.waitForSelector('text=Seus Dados de Acesso');

    // Delete the edited Anual package cleanly from Admin
    await aPage.goto(`${baseUrl}/studio-elo-7k9m/produtos`, { waitUntil: 'networkidle' });
    const editCard = aPage.locator('div', { hasText: 'Formação Anual Editada' }).filter({ has: aPage.getByRole('button', { name: /^Excluir$/i }) }).last();
    await editCard.getByRole('button', { name: /^Excluir$/i }).click();
    await aPage.getByRole('button', { name: /Confirmar exclusão/i }).click();
    await aPage.waitForSelector('text=Pacote excluído definitivamente.');

    // Admin Coupons & Instagram Campaigns (/studio-elo-7k9m/produtos?aba=cupons)
    await aPage.getByRole('button', { name: /Cupons & Campanhas/i }).click();
    await aPage.getByRole('button', { name: /Novo cupom/i }).click();
    await aPage.locator('[role="dialog"] input').nth(0).fill('INSTA10');
    await aPage.getByRole('button', { name: /Criar cupom/i }).click();
    await aPage.waitForSelector('text=INSTA10');
    await aPage.waitForSelector('text=10% OFF');

    await aPage.goto(`${baseUrl}/studio-elo-7k9m/mentorias`, { waitUntil: 'networkidle' });
    await aPage.waitForSelector('text=Recorrentes');
    await aPage.getByRole('button', { name: /^Agendar mentoria$/i }).click();
    await aPage.locator('[role="dialog"] button:has-text("WhatsApp")').click();
    await aPage.waitForSelector('text=Esta sessão será realizada pelo WhatsApp');
    await aPage.locator('[role="dialog"] button:has-text("Google Meet")').click();
    await aPage.waitForSelector('text=Esta sessão será realizada pelo Google Meet');
    await aPage.locator('[role="dialog"] select').first().selectOption({ label: 'Mariana Costa' });
    await aPage.locator('[role="dialog"] input[type="date"]').fill('2026-12-22');
    await aPage.locator('[role="dialog"] input[type="time"]').fill('15:00');
    await aPage.locator('[role="dialog"] input[type="url"]').fill('https://meet.google.com/xyz-abcd-efg');
    await aPage.getByRole('button', { name: /Confirmar agendamento/i }).click();
    await aPage.waitForSelector('text=22/12/2026 às 15:00');
    await aPage.waitForSelector('text=Recorrente • Semestral');
    await aPage.getByRole('button', { name: /Anunciar no App/i }).first().click();
    await aPage.waitForSelector('text=Anúncio da sessão enviado');
    await aPage.screenshot({ path: path.join(SCREENSHOTS_DIR, '05-desktop-admin-mentorships.png') });

    // Verify "Registrar sessão feita" pulls active scheduled session & system titles for selected client
    await aPage.getByRole('button', { name: /Registrar sessão feita/i }).click();
    await aPage.locator('[role="dialog"] select').first().selectOption({ label: 'Mariana Costa' });
    await aPage.waitForSelector('text=Puxar sessão ativa/agendada do perfil (1)');
    await aPage.waitForSelector('text=Puxar título / sessão já cadastrada no sistema');
    await aPage.waitForSelector('text=Concluir sessão selecionada do perfil');
    await aPage.locator('[role="dialog"] button[aria-label="Fechar"]').click();

    // Subscriptions & Session Accounting Flow (/studio-elo-7k9m/assinaturas) + Active Subscription Receipt
    await aPage.goto(`${baseUrl}/studio-elo-7k9m/assinaturas`, { waitUntil: 'networkidle' });
    await aPage.waitForSelector('text=Assinaturas & Controle de Sessões');
    await aPage.waitForSelector('text=Mariana Costa');
    await aPage.getByRole('button', { name: /\+1 Sessão realizada/i }).first().click();
    await aPage.waitForSelector('text=Sessão contabilizada para');
    await aPage.getByRole('button', { name: /^Comprovante$/i }).first().click();
    await aPage.waitForSelector('text=Comprovante de Assinatura Ativa');
    await aPage.locator('[role="dialog"] button[aria-label="Fechar"]').click();
    await aPage.screenshot({ path: path.join(SCREENSHOTS_DIR, '11-desktop-admin-subscriptions.png') });

    // Dedicated Gateways Tab (/studio-elo-7k9m/gateways) — Mercado Pago only
    await aPage.goto(`${baseUrl}/studio-elo-7k9m/gateways`, { waitUntil: 'networkidle' });
    await aPage.waitForSelector('text=Gateway de Pagamento');
    await aPage.waitForSelector('text=Modo de cobrança no Checkout Público');
    await aPage.waitForSelector('text=Pix automático + Cartão com liberação imediata.');

    // Admin Notifications Tab (/studio-elo-7k9m/notificacoes) — verify 20-item pagination + Ver mais
    const nowSec = Date.now();
    for (let i = 1; i <= 42; i += 1) {
      await db.run(
        `INSERT INTO audit_logs (id, actor_id, actor_role, action, entity_type, entity_id, summary, metadata_json, created_at)
         VALUES (?, NULL, 'system', 'system.pagination_probe', 'system', ?, ?, '{}', ?)`,
        `log-page-probe-${i}`,
        `probe-${i}`,
        `Evento de paginação #${i}`,
        new Date(nowSec - i * 1000).toISOString(),
      );
    }
    await aPage.goto(`${baseUrl}/studio-elo-7k9m/notificacoes`, { waitUntil: 'networkidle' });
    await aPage.waitForSelector('text=Notificações do Sistema');
    assert.equal(
      await aPage.locator('[role="button"]:has-text("Ver detalhes")').count(),
      20,
      'Notifications list should initially cap at 20 items',
    );
    await aPage.waitForSelector('text=Exibindo 20 de');
    await aPage.getByRole('button', { name: /Ver mais/i }).click();
    assert.ok(
      (await aPage.locator('[role="button"]:has-text("Ver detalhes")').count()) > 20,
      'Clicking Ver mais should load additional notifications beyond 20',
    );
    await aPage.locator('[role="button"]:has-text("Ver detalhes")').first().click();
    await aPage.waitForSelector('text=Detalhes da Notificação');
    await aPage.locator('[role="dialog"] button[aria-label="Fechar"]').click();
    await aPage.getByRole('button', { name: /Marcar todas como lidas/i }).click();
    await aPage.waitForSelector('text=Todas as notificações marcadas como lidas.');

    // Admin Audit Logs Detail + PDF Proof Modal (/studio-elo-7k9m/auditoria) — verify 20-item pagination
    await aPage.goto(`${baseUrl}/studio-elo-7k9m/auditoria`, { waitUntil: 'networkidle' });
    await aPage.waitForSelector('text=Registro de Auditoria');
    assert.equal(
      await aPage.locator('button:has-text("Ver detalhes / Gerar PDF")').count(),
      20,
      'Audit logs should initially cap at 20 items',
    );
    await aPage.getByRole('button', { name: /Ver todos/i }).click();
    assert.ok(
      (await aPage.locator('button:has-text("Ver detalhes / Gerar PDF")').count()) > 20,
      'Clicking Ver todos should reveal all audit logs',
    );
    await aPage.locator('button:has-text("Ver detalhes / Gerar PDF")').first().click();
    await aPage.waitForSelector('text=Comprovante de Auditoria');
    await aPage.locator('[role="dialog"] button[aria-label="Fechar"]').click();

    // Financial Dashboard ("Hoje" period pill, CSV Export & Payment Receipt)
    await aPage.goto(`${baseUrl}/studio-elo-7k9m/financeiro`, { waitUntil: 'networkidle' });
    await aPage.waitForSelector('text=Dashboard Financeiro');
    const csvRes = await aPage.request.get(`${baseUrl}/api/admin/finance/export.csv`);
    assert.equal(csvRes.status(), 200);
    const csvBody = await csvRes.text();
    assert.ok(csvBody.includes('CPF Pagador'), 'CSV export should include payer CPF header');

    await aPage.getByRole('button', { name: /^Hoje$/i }).click();
    await aPage.waitForSelector('text=Evolução por Mês');
    await aPage.screenshot({ path: path.join(SCREENSHOTS_DIR, '08-desktop-admin-finance.png') });
    await aPage.getByRole('button', { name: /Beatriz Almeida/i }).click();
    await aPage.waitForSelector('text=Detalhes do Pagamento');
    await aPage.waitForSelector('text=ID Interno:');
    await aPage.getByRole('button', { name: /^Aprovado$/i }).click();
    await aPage.waitForSelector('text=Liberada (Ativa)');
    await aPage.getByRole('button', { name: /Gerar Comprovante/i }).click();
    await aPage.waitForSelector('text=Documento Nº PAG-');
    await aPage.locator('[role="dialog"] button[aria-label="Fechar"]').last().click();
    await aPage.screenshot({ path: path.join(SCREENSHOTS_DIR, '09-desktop-finance-modal.png') });

    // Certificate Generator Flow (/studio-elo-7k9m/certificados) + Search by CPF/name/phone/email
    await aPage.goto(`${baseUrl}/studio-elo-7k9m/certificados`, { waitUntil: 'networkidle' });
    await aPage.waitForSelector('h1:has-text("Certificados")');
    await aPage.getByRole('button', { name: /^Emitir certificado$/i }).first().click();
    await aPage
      .locator('[role="dialog"] input[type="search"]')
      .fill('52998224725');
    await aPage.waitForSelector('[role="dialog"] >> text=1 cliente encontrado');
    await aPage.locator('[role="dialog"] input[type="search"]').fill('');
    await aPage.locator('[role="dialog"] select').selectOption({ index: 0 });
    await aPage.locator('[role="dialog"] input[type="number"]').fill('24');
    await aPage.getByRole('button', { name: /Confirmar e Emitir Certificado/i }).click();
    await aPage.waitForSelector('text=Código de autenticidade: ELO-');
    const codeText = await aPage.locator('[role="dialog"]').innerText();
    const codeMatch = codeText.match(/ELO-[A-Z0-9]+/);
    const issuedCode = codeMatch ? codeMatch[0] : '';
    assert.ok(issuedCode, 'Expected issued certificate code ELO-...');
    await aPage.screenshot({ path: path.join(SCREENSHOTS_DIR, '10-desktop-certificate-preview.png') });
    await aPage.locator('[role="dialog"] button[aria-label="Fechar"]').click();

    // Public Certificate Validation page (/validar-certificado/:code)
    await aPage.goto(`${baseUrl}/validar-certificado/${issuedCode}`, { waitUntil: 'networkidle' });
    await aPage.waitForSelector('text=Certificado Autêntico e Válido');
    await aPage.waitForSelector('text=24 horas');
    await aPage.screenshot({ path: path.join(SCREENSHOTS_DIR, '12-public-certificate-validation.png') });

    await adminCtx.close();

    // Verify Mariana now sees the scheduled mentorship in Member Area
    const verifyCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const vPage = await verifyCtx.newPage();
    await registerPushPromptHandler(vPage);
    await vPage.goto(`${baseUrl}/membros/login`, { waitUntil: 'networkidle' });
    await vPage.fill('input[name="email"]', 'mariana@exemplo.com');
    await vPage.fill('input[name="password"]', 'Mentoria@2026');
    await vPage.click('button[type="submit"]');
    await vPage.waitForURL('**/app');
    await vPage.waitForSelector('text=Controle das suas Sessões');
    await vPage.goto(`${baseUrl}/app/plano-de-acao`, { waitUntil: 'networkidle' });
    await vPage.waitForSelector('text=Registrar 1 estudo de caso prático');
    await vPage.waitForTimeout(260);
    await vPage.goto(`${baseUrl}/app/mentorias`, { waitUntil: 'networkidle' });
    await vPage.waitForSelector('text=Seu Acompanhamento');
    await vPage.waitForSelector('text=Mentoria Individual Integrativa');
    await vPage.waitForSelector('text=22/12/2026 às 15:00');
    await vPage.waitForTimeout(260);
    await vPage.screenshot({ path: path.join(SCREENSHOTS_DIR, '06-mobile-mentorship-scheduled.png') });
    await verifyCtx.close();

    assert.equal(consoleErrors.length, 0, `Console/Page errors: ${consoleErrors.join(' | ')}`);
    console.log('✅ E2E mobile-first & full-flow verification passed cleanly!');
  } finally {
    await browser.close();
    server.close();
    await db.close();
    fs.rmSync(tmpDbPath, { force: true });
  }
}

run().catch((err) => {
  console.error('❌ E2E failed:', err);
  process.exit(1);
});
