import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createDatabase, ensureAdminAccount } from '../src/db/connection.js';
import { ensureStandardOnboardingCurriculum, seedDevelopmentData } from '../src/db/seed.js';
import { createApp } from '../src/app.js';
import { initializeSchema } from '../src/db/schema.js';
import { createDatabaseBackup } from '../src/db/backup.js';
import { GoogleCalendarMeetProvider } from '../src/services/conference/GoogleCalendarMeetProvider.js';
import {
  runReminderSweep,
  runSubscriptionExpirySweep,
} from '../src/services/notifications/NotificationService.js';
import { parseSaoPauloDateTime } from '../src/utils/timezone.js';
import {
  calculateCardInstallmentOption,
  calculateCardInstallmentTable,
  DEFAULT_CARD_FEE_CONFIG,
} from '../src/services/payments/CardFeeService.js';
import { env } from '../src/config/env.js';
import { buildPurchaseEmail } from '../src/services/email/purchaseEmail.js';
import { applyPaymentStatusTransition } from '../src/services/payments/PaymentService.js';
import { youtubeThumbnailUrl } from '../src/utils/videoThumbnail.js';

async function startTestServer() {
  const db = await createDatabase(':memory:');
  await ensureAdminAccount(db);
  await seedDevelopmentData(db);
  const app = createApp(() => db);
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  return { db, server, baseUrl };
}

async function loginAs(baseUrl: string, email: string, password: string, portal?: 'admin' | 'member') {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, portal }),
  });
  const setCookie = res.headers.get('set-cookie') ?? '';
  const cookie = setCookie.split(';')[0] ?? '';
  return { res, cookie, data: await res.json() };
}

test('RBAC, session revocation on suspension, and anti-IDOR isolation', async () => {
  const { db, server, baseUrl } = await startTestServer();
  try {
    // 1. Unauthenticated requests blocked
    const unauthMember = await fetch(`${baseUrl}/api/member/home`);
    assert.equal(unauthMember.status, 401);
    const unauthAdmin = await fetch(`${baseUrl}/api/admin/dashboard`);
    assert.equal(unauthAdmin.status, 401);

    // 2. Member login works and admin portal rejects member
    const memberDeniedAdminPortal = await loginAs(
      baseUrl,
      'mariana@exemplo.com',
      'Mentoria@2026',
      'admin',
    );
    assert.equal(memberDeniedAdminPortal.res.status, 403);

    const mariana = await loginAs(baseUrl, 'mariana@exemplo.com', 'Mentoria@2026', 'member');
    assert.equal(mariana.res.status, 200);

    // Member cannot access admin routes
    const memberHitsAdmin = await fetch(`${baseUrl}/api/admin/dashboard`, {
      headers: { Cookie: mariana.cookie },
    });
    assert.equal(memberHitsAdmin.status, 403);

    // Beatriz (no approved enrollment yet) cannot access Mariana's lessons
    const beatriz = await loginAs(baseUrl, 'beatriz@exemplo.com', 'Mentoria@2026', 'member');
    assert.equal(beatriz.res.status, 200);

    const marianaContentsRes = await fetch(`${baseUrl}/api/member/contents`, {
      headers: { Cookie: mariana.cookie },
    });
    const marianaContents = (await marianaContentsRes.json()) as {
      modules: Array<{ lessons: Array<{ id: string }> }>;
    };
    assert.ok(marianaContents.modules.length >= 1);
    const firstLessonId = marianaContents.modules[0].lessons[0].id;

    const beatrizIdorAttempt = await fetch(`${baseUrl}/api/member/lessons/${firstLessonId}`, {
      headers: { Cookie: beatriz.cookie },
    });
    assert.equal(beatrizIdorAttempt.status, 403);

    // 3. Admin login & suspending Mariana immediately revokes her active session
    const admin = await loginAs(baseUrl, env.adminEmail, env.adminInitialPassword, 'admin');
    assert.equal(admin.res.status, 200);

    const clientsRes = await fetch(`${baseUrl}/api/admin/clients?search=mariana`, {
      headers: { Cookie: admin.cookie },
    });
    const clientsData = (await clientsRes.json()) as { clients: Array<{ id: string }> };
    const marianaId = clientsData.clients[0].id;

    const suspendRes = await fetch(`${baseUrl}/api/admin/clients/${marianaId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ status: 'suspended' }),
    });
    assert.equal(suspendRes.status, 200);

    const marianaAfterSuspend = await fetch(`${baseUrl}/api/member/home`, {
      headers: { Cookie: mariana.cookie },
    });
    assert.equal(marianaAfterSuspend.status, 401);
  } finally {
    server.close();
    await db.close();
  }
});

test('Timezone America/Sao_Paulo, scheduling conflict detection, 2h min duration, and no fake Meet links', async () => {
  const { db, server, baseUrl } = await startTestServer();
  try {
    const parsed = parseSaoPauloDateTime('2026-12-10', '14:30', 120);
    assert.equal(parsed.startsAtSpIso, '2026-12-10T14:30:00-03:00');
    assert.equal(parsed.endsAtSpIso, '2026-12-10T16:30:00-03:00');

    const admin = await loginAs(baseUrl, env.adminEmail, env.adminInitialPassword, 'admin');
    const clientsRes = await fetch(`${baseUrl}/api/admin/clients`, {
      headers: { Cookie: admin.cookie },
    });
    const { clients } = (await clientsRes.json()) as { clients: Array<{ id: string }> };
    const clientA = clients[0].id;
    const clientB = clients[1].id;

    // Sessions shorter than 2h (120 min) must be rejected
    const tooShortRes = await fetch(`${baseUrl}/api/admin/mentorships`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        userId: clientA,
        title: 'Sessão curta inválida',
        date: '2026-12-15',
        time: '08:00',
        durationMinutes: 60,
        useGoogleMeet: false,
      }),
    });
    assert.equal(tooShortRes.status, 400);

    // Schedule mentorship 1 (minimum 120 min = 2h)
    const m1Res = await fetch(`${baseUrl}/api/admin/mentorships`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        userId: clientA,
        title: 'Sessão 1 — Clareza',
        date: '2026-12-15',
        time: '10:00',
        durationMinutes: 120,
        useGoogleMeet: true,
      }),
    });
    assert.equal(m1Res.status, 201);
    const { mentorship } = (await m1Res.json()) as {
      mentorship: { conference_status: string; meet_url: string | null };
    };
    // Must NEVER fabricate a fake Google Meet link when disconnected
    assert.equal(mentorship.conference_status, 'not_configured');
    assert.equal(mentorship.meet_url, null);

    // Overlapping schedule at 11:00 must fail with 409 Conflict (10:00-12:00 is occupied)
    const conflictRes = await fetch(`${baseUrl}/api/admin/mentorships`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        userId: clientB,
        title: 'Sessão Conflitante',
        date: '2026-12-15',
        time: '11:00',
        durationMinutes: 120,
        useGoogleMeet: false,
      }),
    });
    assert.equal(conflictRes.status, 409);

    // Group mentorship visibility isolation: only selected client sees it
    const gmRes = await fetch(`${baseUrl}/api/admin/group-mentorships`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        title: 'Encontro Coletivo Exclusivo',
        description: 'Prática guiada em grupo.',
        date: '2026-12-18',
        time: '19:00',
        durationMinutes: 120,
        status: 'published',
        memberIds: [clientA],
        useGoogleMeet: false,
      }),
    });
    assert.equal(gmRes.status, 201);

    // Reminder sweep sends notification once and deduplicates
    const targetClient = (await db.get<{ email: string }>(
      'SELECT email FROM users WHERE id = ?',
      clientA,
    ))!;
    const memberLogin = await loginAs(baseUrl, targetClient.email, 'Mentoria@2026', 'member');
    const memberHomeRes = await fetch(`${baseUrl}/api/member/mentorships`, {
      headers: { Cookie: memberLogin.cookie },
    });
    const memberMent = (await memberHomeRes.json()) as {
      individual: Array<{ id: string }>;
      group: Array<{ id: string }>;
    };
    assert.equal(memberMent.individual.length, 1);
    assert.equal(memberMent.group.length, 0);

    // Test reminder sweep 50 min before 2026-12-15 10:00 (-03:00 = 13:00Z)
    const simNow = new Date('2026-12-15T12:10:00.000Z');
    const sentFirst = await runReminderSweep(db, simNow);
    const sentSecond = await runReminderSweep(db, simNow);
    assert.equal(sentFirst, 1);
    assert.equal(sentSecond, 0);
  } finally {
    server.close();
    await db.close();
  }
});

test('Google Calendar Meet state machine (pending -> success + token refresh)', async () => {
  const db = await createDatabase(':memory:');
  await ensureAdminAccount(db);
  const admin = (await db.get<{ id: string }>(
    "SELECT id FROM users WHERE role = 'admin' LIMIT 1",
  ))!;

  env.googleClientId = 'test-client-id';
  env.googleClientSecret = 'test-client-secret';

  let callCount = 0;
  const mockFetch = (async (url: string | URL, init?: RequestInit) => {
    callCount += 1;
    const urlStr = String(url);
    if (urlStr.includes('oauth2.googleapis.com/token')) {
      const bodyStr = String(init?.body ?? '');
      if (bodyStr.includes('grant_type=authorization_code')) {
        return new Response(
          JSON.stringify({
            access_token: 'expired-or-initial-access',
            refresh_token: 'refresh-tok-123',
            expires_in: -10, // force refresh check on next call
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({ access_token: 'fresh-access-tok', expires_in: 3600 }),
        { status: 200 },
      );
    }
    if (urlStr.includes('userinfo')) {
      return new Response(JSON.stringify({ email: 'camila@gmail.com' }), { status: 200 });
    }
    if (urlStr.includes('/events') && init?.method === 'POST') {
      return new Response(
        JSON.stringify({
          id: 'gcal-evt-99',
          conferenceData: {
            createRequest: { status: { statusCode: 'pending' } },
          },
        }),
        { status: 200 },
      );
    }
    if (urlStr.includes('/events/gcal-evt-99') && init?.method === 'GET') {
      return new Response(
        JSON.stringify({
          id: 'gcal-evt-99',
          conferenceData: {
            createRequest: { status: { statusCode: 'success' } },
            entryPoints: [{ entryPointType: 'video', uri: 'https://meet.google.com/abc-defg-hij' }],
          },
        }),
        { status: 200 },
      );
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;

  const provider = new GoogleCalendarMeetProvider(db, mockFetch);
  await provider.exchangeCodeAndConnect(admin.id, 'auth-code-xyz');
  assert.equal((await provider.getConnectionStatus()).googleEmail, 'camila@gmail.com');

  const created = await provider.createConference({
    summary: 'Sessão Teste',
    startsAtIso: '2026-12-20T14:00:00.000Z',
    endsAtIso: '2026-12-20T16:00:00.000Z',
    requestId: 'req-1',
  });
  assert.equal(created.conferenceStatus, 'pending');
  assert.equal(created.meetUrl, null);
  assert.equal(created.externalEventId, 'gcal-evt-99');

  const resolved = await provider.refreshConference('gcal-evt-99');
  assert.equal(resolved.conferenceStatus, 'success');
  assert.equal(resolved.meetUrl, 'https://meet.google.com/abc-defg-hij');
  assert.ok(callCount >= 4);

  env.googleClientId = '';
  env.googleClientSecret = '';
  await db.close();
});

test('Checkout, Stripe webhook signature validation, idempotent fulfillment, and backup', async () => {
  const { db, server, baseUrl } = await startTestServer();
  const prevStripeWebhookSecret = env.stripeWebhookSecret;
  env.stripeWebhookSecret = 'whsec_test_secret_123';

  try {
    const prodsRes = await fetch(`${baseUrl}/api/public/products`);
    const { products } = (await prodsRes.json()) as { products: Array<{ id: string }> };
    const productId = products[0].id;

    // 1. New customer checkout registers member & creates pending payment
    const checkoutRes = await fetch(`${baseUrl}/api/checkout/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productId,
        paymentMethod: 'credit_card',
        gateway: 'stripe',
        customer: {
          fullName: 'Laura Mendes',
          email: 'laura@exemplo.com',
          cpf: '52998224725',
          phone: '11966665555',
          password: 'SenhaSegura!99',
          lgpdConsent: true,
        },
      }),
    });
    assert.equal(checkoutRes.status, 201);
    const checkoutCookie = (checkoutRes.headers.get('set-cookie') ?? '').split(';')[0];
    const checkoutBody = (await checkoutRes.json()) as {
      payment: { id: string; providerPaymentId: string };
    };

    // Member shouldn't have enrollment or member-area access while pending
    const statusBefore = await fetch(
      `${baseUrl}/api/checkout/status/${checkoutBody.payment.id}`,
      { headers: { Cookie: checkoutCookie } },
    );
    const beforeData = (await statusBefore.json()) as { accessUnlocked: boolean };
    assert.equal(beforeData.accessUnlocked, false);

    const memberBeforePayment = await fetch(`${baseUrl}/api/member/home`, {
      headers: { Cookie: checkoutCookie },
    });
    assert.equal(memberBeforePayment.status, 403);

    const loginBeforePayment = await loginAs(
      baseUrl,
      'laura@exemplo.com',
      'SenhaSegura!99',
      'member',
    );
    assert.equal(loginBeforePayment.res.status, 403);

    // 2. Forged webhook signature MUST be rejected with 401
    const payloadObj = {
      id: 'evt_stripe_1001',
      type: 'checkout.session.completed',
      data: { object: { id: checkoutBody.payment.providerPaymentId } },
    };
    const rawPayload = JSON.stringify(payloadObj);

    const forgedRes = await fetch(`${baseUrl}/api/webhooks/stripe`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Stripe-Signature': 't=1700000000,v1=invalid_hmac',
      },
      body: rawPayload,
    });
    assert.equal(forgedRes.status, 401);

    // 3. Valid signed webhook unlocks access
    const ts = '1700000000';
    const sig = crypto
      .createHmac('sha256', env.stripeWebhookSecret)
      .update(`${ts}.${rawPayload}`)
      .digest('hex');

    const validRes = await fetch(`${baseUrl}/api/webhooks/stripe`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Stripe-Signature': `t=${ts},v1=${sig}`,
      },
      body: rawPayload,
    });
    assert.equal(validRes.status, 200);
    const validData = (await validRes.json()) as {
      enrollmentCreated: boolean;
      deduplicated: boolean;
    };
    assert.equal(validData.enrollmentCreated, true);
    assert.equal(validData.deduplicated, false);

    // 4. Replayed duplicate webhook is idempotent
    const replayRes = await fetch(`${baseUrl}/api/webhooks/stripe`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Stripe-Signature': `t=${ts},v1=${sig}`,
      },
      body: rawPayload,
    });
    assert.equal(replayRes.status, 200);
    const replayData = (await replayRes.json()) as {
      enrollmentCreated: boolean;
      deduplicated: boolean;
    };
    assert.equal(replayData.deduplicated, true);
    assert.equal(replayData.enrollmentCreated, false);

    // Confirm Laura now has unlocked access & can enter /api/member/home
    const statusAfter = await fetch(
      `${baseUrl}/api/checkout/status/${checkoutBody.payment.id}`,
      { headers: { Cookie: checkoutCookie } },
    );
    const afterData = (await statusAfter.json()) as { accessUnlocked: boolean };
    assert.equal(afterData.accessUnlocked, true);

    const memberAfterPayment = await fetch(`${baseUrl}/api/member/home`, {
      headers: { Cookie: checkoutCookie },
    });
    assert.equal(memberAfterPayment.status, 200);

    // 5. SQLite atomic backup test
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'camila-bkp-'));
    const backupInfo = await createDatabaseBackup(db, tmpDir);
    assert.ok(fs.existsSync(backupInfo.fullPath));
    assert.ok(backupInfo.sizeBytes > 0);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } finally {
    env.stripeWebhookSecret = prevStripeWebhookSecret;
    server.close();
    await db.close();
  }
});

test('Mercado Pago Pix + Credit Card webhook HMAC signature validation and idempotent fulfillment', async () => {
  const { db, server, baseUrl } = await startTestServer();
  const prevMpToken = env.mercadoPagoAccessToken;
  const prevMpSecret = env.mercadoPagoWebhookSecret;
  const prevFetch = globalThis.fetch;

  env.mercadoPagoAccessToken = 'TEST-mp-token-123';
  env.mercadoPagoWebhookSecret = 'mp_webhook_secret_456';

  try {
    const prodsRes = await prevFetch(`${baseUrl}/api/public/products`);
    const { products } = (await prodsRes.json()) as { products: Array<{ id: string }> };
    const productId = products[0].id;

    // Mock Mercado Pago API calls only while keeping local test server calls intact
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
      if (urlStr.startsWith('https://api.mercadopago.com/v1/payments') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            id: 987654321,
            status: 'pending',
            point_of_interaction: {
              transaction_data: {
                qr_code: '000201010212MOCKPIXCODE',
                qr_code_base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
              },
            },
          }),
          { status: 201 },
        );
      }
      if (urlStr === 'https://api.mercadopago.com/v1/payments/987654321') {
        return new Response(
          JSON.stringify({
            id: 987654321,
            status: 'approved',
            external_reference: createdPaymentId,
          }),
          { status: 200 },
        );
      }
      return prevFetch(url, init);
    }) as typeof fetch;

    let createdPaymentId = '';
    const checkoutRes = await prevFetch(`${baseUrl}/api/checkout/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productId,
        paymentMethod: 'pix',
        gateway: 'mercadopago',
        customer: {
          fullName: 'Julia Ribeiro',
          email: 'julia.mp@exemplo.com',
          cpf: '52998224725',
          phone: '11977776666',
          password: 'SenhaSegura!99',
          lgpdConsent: true,
        },
      }),
    });
    assert.equal(checkoutRes.status, 201);
    const checkoutData = (await checkoutRes.json()) as {
      payment: { id: string; pixCopyPaste: string; pixQrCode: string; status: string };
      mode: string;
    };
    createdPaymentId = checkoutData.payment.id;
    assert.equal(checkoutData.mode, 'sandbox');
    assert.equal(checkoutData.payment.pixCopyPaste, '000201010212MOCKPIXCODE');
    assert.ok(checkoutData.payment.pixQrCode.length > 10);

    // Forged signature rejected
    const forgedMp = await prevFetch(`${baseUrl}/api/webhooks/mercadopago`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-signature': 'ts=1700000000,v1=deadbeef',
        'x-request-id': 'req-mp-1',
      },
      body: JSON.stringify({ id: 'evt-mp-1', type: 'payment', data: { id: '987654321' } }),
    });
    assert.equal(forgedMp.status, 401);

    // Valid Mercado Pago v1/v2 webhook (without data.status; triggers GET /v1/payments/987654321)
    const ts = '1700000000';
    const xReqId = 'req-mp-2';
    const manifest = `id:987654321;request-id:${xReqId};ts:${ts};`;
    const v1 = crypto.createHmac('sha256', env.mercadoPagoWebhookSecret).update(manifest).digest('hex');

    const validMp = await prevFetch(`${baseUrl}/api/webhooks/mercadopago?data.id=987654321`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-signature': `ts=${ts},v1=${v1}`,
        'x-request-id': xReqId,
      },
      body: JSON.stringify({ id: 'evt-mp-2', action: 'payment.updated', type: 'payment', data: { id: '987654321' } }),
    });
    assert.equal(validMp.status, 200);
    const validMpJson = (await validMp.json()) as {
      matchedPayment: boolean;
      enrollmentCreated: boolean;
    };
    assert.equal(validMpJson.matchedPayment, true);
    assert.equal(validMpJson.enrollmentCreated, true);
  } finally {
    globalThis.fetch = prevFetch;
    env.mercadoPagoAccessToken = prevMpToken;
    env.mercadoPagoWebhookSecret = prevMpSecret;
    server.close();
    await db.close();
  }
});

test('7-day legal refund flow (within 7 days succeeds & revokes on admin approval; >7 days blocked)', async () => {
  const { db, server, baseUrl } = await startTestServer();
  try {
    const mariana = await loginAs(baseUrl, 'mariana@exemplo.com', 'Mentoria@2026', 'member');
    assert.equal(mariana.res.status, 200);

    const profileRes = await fetch(`${baseUrl}/api/member/profile`, {
      headers: { Cookie: mariana.cookie },
    });
    assert.equal(profileRes.status, 200);
    const profile = (await profileRes.json()) as {
      payments: Array<{
        id: string;
        status: string;
        refundWindow: { within7Days: boolean };
      }>;
    };
    const recentPay = profile.payments.find((p) => p.status === 'approved');
    assert.ok(recentPay);
    assert.equal(recentPay.refundWindow.within7Days, true);

    // 1. Force payment date to 10 days ago -> must reject with clear 7-day deadline error
    const tenDaysAgo = new Date(Date.now() - 10 * 86_400_000).toISOString();
    await db.run(
      'UPDATE payments SET paid_at = ?, created_at = ? WHERE id = ?',
      tenDaysAgo,
      tenDaysAgo,
      recentPay.id,
    );

    const expiredReq = await fetch(`${baseUrl}/api/member/refund-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: mariana.cookie },
      body: JSON.stringify({
        paymentId: recentPay.id,
        reason: 'Gostaria de cancelar minha inscrição.',
      }),
    });
    assert.equal(expiredReq.status, 400);
    const expiredBody = (await expiredReq.json()) as { expired: boolean; error: string };
    assert.equal(expiredBody.expired, true);
    assert.match(expiredBody.error, /7 dias/i);

    // 2. Restore purchase to 2 days ago -> member can request refund -> admin approves & revokes access
    const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000).toISOString();
    await db.run(
      'UPDATE payments SET paid_at = ?, created_at = ? WHERE id = ?',
      twoDaysAgo,
      twoDaysAgo,
      recentPay.id,
    );

    const validReq = await fetch(`${baseUrl}/api/member/refund-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: mariana.cookie },
      body: JSON.stringify({
        paymentId: recentPay.id,
        reason: 'Tive um imprevisto pessoal e preciso solicitar o reembolso dentro dos 7 dias.',
      }),
    });
    assert.equal(validReq.status, 201);
    const { refundRequest } = (await validReq.json()) as {
      refundRequest: { id: string; status: string };
    };
    assert.equal(refundRequest.status, 'pending');

    // Admin sees request & approves it
    const admin = await loginAs(baseUrl, env.adminEmail, env.adminInitialPassword, 'admin');
    const adminListRes = await fetch(`${baseUrl}/api/admin/refunds`, {
      headers: { Cookie: admin.cookie },
    });
    assert.equal(adminListRes.status, 200);
    const adminList = (await adminListRes.json()) as {
      counts: { pending: number };
      refundRequests: Array<{ id: string }>;
    };
    assert.equal(adminList.counts.pending, 1);

    const approveRes = await fetch(
      `${baseUrl}/api/admin/refunds/${refundRequest.id}/approve`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
        body: JSON.stringify({ adminNotes: 'Reembolso aprovado dentro do prazo de 7 dias.' }),
      },
    );
    assert.equal(approveRes.status, 200);

    // Verify payment became refunded and enrollment was revoked
    const payAfter = await db.get<{ status: string }>(
      'SELECT status FROM payments WHERE id = ?',
      recentPay.id,
    );
    assert.equal(payAfter?.status, 'refunded');
  } finally {
    server.close();
    await db.close();
  }
});

test('Cloudflare R2 presigned upload + private signed lesson URL separation', async () => {
  const { createPresignedUpload, createPresignedDownloadUrl, isR2StorageRef } = await import(
    '../src/services/storage/R2StorageService.js'
  );

  const prevAcc = env.r2AccountId;
  const prevKey = env.r2AccessKeyId;
  const prevSec = env.r2SecretAccessKey;
  const prevPubUrl = env.r2PublicUrl;

  try {
    // 1. Without R2 credentials -> graceful local mode fallback
    env.r2AccessKeyId = '';
    env.r2SecretAccessKey = '';
    const localRes = await createPresignedUpload({
      scope: 'cover',
      filename: 'capa.webp',
      contentType: 'image/webp',
      fileSize: 1024,
    });
    assert.equal(localRes.mode, 'local');

    // 2. With R2 credentials -> public scopes get r2.dev URL, private scopes get r2: ref + signed URL
    env.r2AccountId = '035bd9883c0e81fccfb11fa57143752a';
    env.r2AccessKeyId = 'test-access-key-id';
    env.r2SecretAccessKey = 'test-secret-access-key';
    env.r2PublicUrl = 'https://pub-d8a1670e07b54525873bc529f12f30a9.r2.dev';

    const publicRes = await createPresignedUpload({
      scope: 'cover',
      filename: 'capa.webp',
      contentType: 'image/webp',
      fileSize: 2048,
    });
    assert.equal(publicRes.mode, 'r2');
    assert.ok(publicRes.uploadUrl.includes('camila-mentoria-public'));
    assert.ok(publicRes.publicUrl?.startsWith('https://pub-d8a1670e07b54525873bc529f12f30a9.r2.dev/covers/'));
    assert.equal(publicRes.storageFilename, null);

    const privateRes = await createPresignedUpload({
      scope: 'lesson-media',
      filename: 'aula-hipnose.mp4',
      contentType: 'video/mp4',
      fileSize: 1024 * 1024,
    });
    assert.equal(privateRes.mode, 'r2');
    assert.ok(privateRes.uploadUrl.includes('camila-mentoria-private'));
    assert.equal(privateRes.publicUrl, null);
    assert.ok(isR2StorageRef(privateRes.storageFilename));

    const signedGet = await createPresignedDownloadUrl(privateRes.storageFilename!);
    assert.ok(signedGet.includes('camila-mentoria-private'));
    assert.ok(signedGet.includes('X-Amz-Signature'));

    // 3. Invalid MIME rejected
    await assert.rejects(
      () =>
        createPresignedUpload({
          scope: 'cover',
          filename: 'malicious.exe',
          contentType: 'application/x-msdownload',
        }),
      /Tipo de arquivo não permitido/,
    );
  } finally {
    env.r2AccountId = prevAcc;
    env.r2AccessKeyId = prevKey;
    env.r2SecretAccessKey = prevSec;
    env.r2PublicUrl = prevPubUrl;
  }
});

test('Auto-cancels pending checkout orders & users after 15 min, and Mercado Pago webhook reactivates on payment', async () => {
  const { db, server, baseUrl } = await startTestServer();
  const prevMpToken = env.mercadoPagoAccessToken;
  const prevMpSecret = env.mercadoPagoWebhookSecret;
  env.mercadoPagoAccessToken = '';
  env.mercadoPagoWebhookSecret = 'mp_test_secret_expiry_123';

  try {
    const prodsRes = await fetch(`${baseUrl}/api/public/products`);
    const { products } = (await prodsRes.json()) as { products: Array<{ id: string }> };
    const productId = products[0].id;

    // 1. Checkout initiated creates pending user + pending payment
    const checkoutRes = await fetch(`${baseUrl}/api/checkout/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productId,
        paymentMethod: 'pix',
        gateway: 'mercadopago',
        customer: {
          fullName: 'Clara Expirada',
          email: 'clara.expira@exemplo.com',
          cpf: '52998224725',
          phone: '48999287685',
          password: 'SenhaSegura!99',
          lgpdConsent: true,
        },
      }),
    });
    assert.equal(checkoutRes.status, 201);
    const cookie = (checkoutRes.headers.get('set-cookie') ?? '').split(';')[0];
    const body = (await checkoutRes.json()) as {
      payment: { id: string; providerPaymentId: string };
    };

    // 2. Backdate created_at by 16 minutes -> polling status immediately auto-cancels order & user
    const sixteenMinsAgo = new Date(Date.now() - 16 * 60_000).toISOString();
    await db.run('UPDATE payments SET created_at = ? WHERE id = ?', sixteenMinsAgo, body.payment.id);

    const statusRes = await fetch(`${baseUrl}/api/checkout/status/${body.payment.id}`, {
      headers: { Cookie: cookie },
    });
    assert.equal(statusRes.status, 200);
    const statusData = (await statusRes.json()) as {
      payment: { status: string };
      accessUnlocked: boolean;
    };
    assert.equal(statusData.payment.status, 'canceled');
    assert.equal(statusData.accessUnlocked, false);

    const userRowAfterExpiry = await db.get<{ status: string }>(
      'SELECT status FROM users WHERE email = ?',
      'clara.expira@exemplo.com',
    );
    assert.equal(userRowAfterExpiry?.status, 'canceled');

    // 3. If Mercado Pago webhook later confirms payment, user reactivates & receives automatic access
    const reqId = 'req-exp-1';
    const ts = String(Math.floor(Date.now() / 1000));
    const manifest = `id:${body.payment.providerPaymentId};request-id:${reqId};ts:${ts};`;
    const v1 = crypto
      .createHmac('sha256', env.mercadoPagoWebhookSecret)
      .update(manifest)
      .digest('hex');

    const mpWebhook = await fetch(`${baseUrl}/api/webhooks/mercadopago`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-request-id': reqId,
        'x-signature': `ts=${ts},v1=${v1}`,
      },
      body: JSON.stringify({
        type: 'payment',
        data: { id: body.payment.providerPaymentId, status: 'approved' },
      }),
    });
    assert.equal(mpWebhook.status, 200);
    const mpJson = (await mpWebhook.json()) as { matchedPayment: boolean; enrollmentCreated: boolean };
    assert.equal(mpJson.matchedPayment, true);
    assert.equal(mpJson.enrollmentCreated, true);

    const userRowAfterWebhook = await db.get<{ status: string }>(
      'SELECT status FROM users WHERE email = ?',
      'clara.expira@exemplo.com',
    );
    assert.equal(userRowAfterWebhook?.status, 'active');
  } finally {
    env.mercadoPagoAccessToken = prevMpToken;
    env.mercadoPagoWebhookSecret = prevMpSecret;
    server.close();
    await db.close();
  }
});

test('Monthly subscription expiration & renewal extends validity and adds +2 sessions', async () => {
  const { db, server, baseUrl } = await startTestServer();
  const prevMpSecret = env.mercadoPagoWebhookSecret;
  env.mercadoPagoWebhookSecret = 'mp-renew-secret-123';

  try {
    const monthlyProduct = await db.get<{ id: string }>(
      "SELECT id FROM products WHERE billing_cycle = 'mensal' LIMIT 1",
    );
    assert.ok(monthlyProduct, 'Expected monthly seeded product');

    // Use Beatriz (seeded member with pending payment, no active enrollment yet)
    const beatrizLogin = await loginAs(baseUrl, 'beatriz@exemplo.com', 'Mentoria@2026', 'member');
    assert.equal(beatrizLogin.res.status, 200);
    const beatrizUser = await db.get<{ id: string }>(
      'SELECT id FROM users WHERE email = ?',
      'beatriz@exemplo.com',
    );
    assert.ok(beatrizUser);

    // Month 1 purchase & webhook approval
    const c1 = await fetch(`${baseUrl}/api/checkout/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: beatrizLogin.cookie },
      body: JSON.stringify({
        productId: monthlyProduct.id,
        paymentMethod: 'pix',
        gateway: 'mercadopago',
      }),
    });
    assert.equal(c1.status, 201);
    const p1 = ((await c1.json()) as { payment: { id: string; providerPaymentId: string } }).payment;

    const signMp = (provId: string, reqId: string) => {
      const ts = String(Math.floor(Date.now() / 1000));
      const v1 = crypto
        .createHmac('sha256', env.mercadoPagoWebhookSecret)
        .update(`id:${provId};request-id:${reqId};ts:${ts};`)
        .digest('hex');
      return { ts, v1 };
    };

    const sig1 = signMp(p1.providerPaymentId, 'renew-req-1');
    const w1 = await fetch(`${baseUrl}/api/webhooks/mercadopago`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-request-id': 'renew-req-1',
        'x-signature': `ts=${sig1.ts},v1=${sig1.v1}`,
      },
      body: JSON.stringify({
        type: 'payment',
        data: { id: p1.providerPaymentId, status: 'approved' },
      }),
    });
    assert.equal(w1.status, 200);

    // Simulate 2 completed mentorships & Month 1 expiration in the past
    const adminLogin = await loginAs(baseUrl, env.adminEmail, env.adminInitialPassword, 'admin');
    assert.equal(adminLogin.res.status, 200);
    const pastIso = new Date(Date.now() - 2 * 86_400_000).toISOString();
    await db.run('UPDATE enrollments SET expires_at = ? WHERE user_id = ?', pastIso, beatrizUser.id);
    for (let i = 1; i <= 2; i += 1) {
      await db.run(
        `INSERT INTO mentorships (id, user_id, title, starts_at, ends_at, duration_minutes, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 120, 'completed', ?, ?)`,
        `m-done-${i}`,
        beatrizUser.id,
        `Sessão concluída ${i}`,
        pastIso,
        pastIso,
        pastIso,
        pastIso,
      );
    }

    const expiredProfileRes = await fetch(`${baseUrl}/api/member/profile`, {
      headers: { Cookie: beatrizLogin.cookie },
    });
    const expiredProfile = (await expiredProfileRes.json()) as {
      enrollments: Array<{ status: string; is_expired: boolean }>;
      sessionsProgress: { granted: number; completed: number; remaining: number };
    };
    assert.equal(expiredProfile.enrollments[0]?.is_expired, true);
    assert.equal(expiredProfile.enrollments[0]?.status, 'expired');
    assert.equal(expiredProfile.sessionsProgress.remaining, 0);

    // Month 2 renewal checkout & webhook approval
    const c2 = await fetch(`${baseUrl}/api/checkout/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: beatrizLogin.cookie },
      body: JSON.stringify({
        productId: monthlyProduct.id,
        paymentMethod: 'credit_card',
        gateway: 'mercadopago',
      }),
    });
    assert.equal(c2.status, 201);
    const p2 = ((await c2.json()) as { payment: { id: string; providerPaymentId: string } }).payment;

    const sig2 = signMp(p2.providerPaymentId, 'renew-req-2');
    const w2 = await fetch(`${baseUrl}/api/webhooks/mercadopago`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-request-id': 'renew-req-2',
        'x-signature': `ts=${sig2.ts},v1=${sig2.v1}`,
      },
      body: JSON.stringify({
        type: 'payment',
        data: { id: p2.providerPaymentId, status: 'approved' },
      }),
    });
    assert.equal(w2.status, 200);

    const homeAfterRenewRes = await fetch(`${baseUrl}/api/member/home`, {
      headers: { Cookie: beatrizLogin.cookie },
    });
    const homeAfterRenew = (await homeAfterRenewRes.json()) as {
      sessionsSummary: {
        hasActiveAccess: boolean;
        granted: number;
        completed: number;
        remaining: number;
        expiresAt: string;
      };
    };
    assert.equal(homeAfterRenew.sessionsSummary.hasActiveAccess, true);
    assert.equal(homeAfterRenew.sessionsSummary.granted, 4);
    assert.equal(homeAfterRenew.sessionsSummary.completed, 2);
    assert.equal(homeAfterRenew.sessionsSummary.remaining, 2);
    assert.ok(new Date(homeAfterRenew.sessionsSummary.expiresAt).getTime() > Date.now() + 25 * 86_400_000);
  } finally {
    env.mercadoPagoWebhookSecret = prevMpSecret;
    server.close();
    await db.close();
  }
});

test('Monthly expiry sweep notifies 3 days before and on due date with /app/perfil?renovar=1 without duplicates', async () => {
  const { db, server } = await startTestServer();
  try {
    const monthlyProduct = await db.get<{ id: string }>(
      "SELECT id FROM products WHERE billing_cycle = 'mensal' LIMIT 1",
    );
    const beatriz = await db.get<{ id: string }>(
      "SELECT id FROM users WHERE email = 'beatriz@exemplo.com' LIMIT 1",
    );
    assert.ok(monthlyProduct && beatriz);

    const nowMs = Date.now();
    const inTwoDaysIso = new Date(nowMs + 48 * 3_600_000).toISOString();
    const enrollId = 'enroll-expiry-probe';
    await db.run(
      `INSERT INTO enrollments (
        id, user_id, product_id, source, status,
        individual_mentorships_granted, group_mentorships_access, granted_at, expires_at, created_at, updated_at
      ) VALUES (?, ?, ?, 'manual', 'active', 2, 0, ?, ?, ?, ?)`,
      enrollId,
      beatriz.id,
      monthlyProduct.id,
      new Date(nowMs - 28 * 86_400_000).toISOString(),
      inTwoDaysIso,
      new Date(nowMs - 28 * 86_400_000).toISOString(),
      new Date(nowMs - 28 * 86_400_000).toISOString(),
    );

    const sent3d = await runSubscriptionExpirySweep(db, new Date(nowMs));
    assert.equal(sent3d, 1);

    // Repeat sweep immediately -> deduplicated
    const sentRepeat = await runSubscriptionExpirySweep(db, new Date(nowMs));
    assert.equal(sentRepeat, 0);

    // Fast forward to expiration day -> sends due_today alert
    const sentDue = await runSubscriptionExpirySweep(db, new Date(nowMs + 49 * 3_600_000));
    assert.equal(sentDue, 1);

    const notifs = await db.all<{ link_url: string; type: string }>(
      "SELECT link_url, type FROM notifications WHERE user_id = ? AND type = 'subscription_expiring'",
      beatriz.id,
    );
    assert.equal(notifs.length, 2);
    assert.equal(notifs[0]?.link_url, '/app/perfil?renovar=1');
  } finally {
    server.close();
    await db.close();
  }
});

test('Discount coupons CRUD, validation, checkout discount, and approval usage count', async () => {
  const { db, server, baseUrl } = await startTestServer();
  const prevMpSecret = env.mercadoPagoWebhookSecret;
  env.mercadoPagoWebhookSecret = 'mp-coupon-secret-123';

  try {
    const admin = await loginAs(baseUrl, env.adminEmail, env.adminInitialPassword, 'admin');
    assert.equal(admin.res.status, 200);

    const createRes = await fetch(`${baseUrl}/api/admin/coupons`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        code: 'insta20',
        description: 'Campanha Stories Instagram 20% OFF',
        campaignSource: 'Instagram',
        discountType: 'percent',
        discountValue: 20,
        maxUses: 2,
      }),
    });
    assert.equal(createRes.status, 201);
    const createdCoupon = ((await createRes.json()) as { coupon: { code: string } }).coupon;
    assert.equal(createdCoupon.code, 'INSTA20');

    const product = await db.get<{ id: string; price_cents: number }>(
      "SELECT id, price_cents FROM products WHERE status = 'active' LIMIT 1",
    );
    assert.ok(product);

    const valRes = await fetch(`${baseUrl}/api/public/coupons/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'INSTA20', productId: product.id }),
    });
    assert.equal(valRes.status, 200);
    const valJson = (await valRes.json()) as {
      coupon: { discountCents: number; finalAmountCents: number };
    };
    const expectedDiscount = Math.round((product.price_cents * 20) / 100);
    assert.equal(valJson.coupon.discountCents, expectedDiscount);
    assert.equal(valJson.coupon.finalAmountCents, product.price_cents - expectedDiscount);

    const beatriz = await loginAs(baseUrl, 'beatriz@exemplo.com', 'Mentoria@2026', 'member');
    const initRes = await fetch(`${baseUrl}/api/checkout/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: beatriz.cookie },
      body: JSON.stringify({
        productId: product.id,
        paymentMethod: 'pix',
        gateway: 'mercadopago',
        couponCode: 'insta20',
      }),
    });
    assert.equal(initRes.status, 201);
    const payBody = (await initRes.json()) as {
      payment: { id: string; providerPaymentId: string; amountCents: number; couponCode: string };
    };
    assert.equal(payBody.payment.couponCode, 'INSTA20');
    assert.equal(payBody.payment.amountCents, product.price_cents - expectedDiscount);

    const ts = String(Math.floor(Date.now() / 1000));
    const reqId = 'coupon-wh-1';
    const v1 = crypto
      .createHmac('sha256', env.mercadoPagoWebhookSecret)
      .update(`id:${payBody.payment.providerPaymentId};request-id:${reqId};ts:${ts};`)
      .digest('hex');

    const wh = await fetch(`${baseUrl}/api/webhooks/mercadopago`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-request-id': reqId,
        'x-signature': `ts=${ts},v1=${v1}`,
      },
      body: JSON.stringify({
        type: 'payment',
        data: { id: payBody.payment.providerPaymentId, status: 'approved' },
      }),
    });
    assert.equal(wh.status, 200);

    const couponRow = await db.get<{ used_count: number }>(
      "SELECT used_count FROM coupons WHERE code = 'INSTA20'",
    );
    assert.equal(couponRow?.used_count, 1);
  } finally {
    env.mercadoPagoWebhookSecret = prevMpSecret;
    server.close();
    await db.close();
  }
});

test('Member profile feedback submission (name, 1-5 stars, up to 2 optional photos) stays pending until admin approves for Landing Page', async () => {
  const { db, server, baseUrl } = await startTestServer();
  try {
    const marianaLogin = await loginAs(baseUrl, 'mariana@exemplo.com', 'Mentoria@2026', 'member');
    assert.equal(marianaLogin.res.status, 200);

    const admin = await loginAs(baseUrl, env.adminEmail, env.adminInitialPassword, 'admin');
    const marianaRow = await db.get<{ id: string }>(
      "SELECT id FROM users WHERE email = 'mariana@exemplo.com'",
    );
    assert.ok(marianaRow);

    // Rejects more than 2 photos
    const tooManyPhotosRes = await fetch(`${baseUrl}/api/member/testimonial`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: marianaLogin.cookie },
      body: JSON.stringify({
        authorName: 'Mariana C.',
        rating: 5,
        quote: 'Experiência transformadora na mentoria!',
        photos: [
          '/uploads/public/a.jpg',
          '/uploads/public/b.jpg',
          '/uploads/public/c.jpg',
        ],
      }),
    });
    assert.equal(tooManyPhotosRes.status, 400);

    // Admin issues certificate (still keeps certificate flow working)
    const certRes = await fetch(`${baseUrl}/api/admin/certificates`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        userId: marianaRow.id,
        participantName: 'Mariana Costa',
        programName: 'Mentoria ELO',
        workloadHours: 12,
        completionDate: '2026-11-28',
      }),
    });
    assert.equal(certRes.status, 201);

    // Member submits feedback directly with custom name, 5 stars, and 2 optional photos -> pending
    const submitRes = await fetch(`${baseUrl}/api/member/testimonial`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: marianaLogin.cookie },
      body: JSON.stringify({
        authorName: 'Mariana C.',
        rating: 5,
        authorRole: 'Psicóloga',
        quote: 'As sessões individuais transformaram minha prática profissional.',
        photos: ['/uploads/public/feedback-1.jpg', '/uploads/public/feedback-2.jpg'],
      }),
    });
    assert.equal(submitRes.status, 201);
    const createdTesti = ((await submitRes.json()) as {
      testimonial: { id: string; author_name: string; status: string; photos: string[] };
    }).testimonial;
    assert.equal(createdTesti.status, 'pending');
    assert.equal(createdTesti.author_name, 'Mariana C.');
    assert.deepEqual(createdTesti.photos, [
      '/uploads/public/feedback-1.jpg',
      '/uploads/public/feedback-2.jpg',
    ]);

    const pubBefore = (await (await fetch(`${baseUrl}/api/public/testimonials`)).json()) as {
      testimonials: Array<{ id: string }>;
    };
    assert.equal(pubBefore.testimonials.some((t) => t.id === createdTesti.id), false);

    // Admin approves -> appears on Landing Page with photos
    const approveRes = await fetch(`${baseUrl}/api/admin/testimonials/${createdTesti.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        authorName: 'Mariana C.',
        authorRole: 'Psicóloga',
        quote: 'As sessões individuais transformaram minha prática profissional.',
        rating: 5,
        photos: ['/uploads/public/feedback-1.jpg', '/uploads/public/feedback-2.jpg'],
        status: 'approved',
        featured: true,
        sortOrder: 0,
      }),
    });
    assert.equal(approveRes.status, 200);

    const pubAfter = (await (await fetch(`${baseUrl}/api/public/testimonials`)).json()) as {
      testimonials: Array<{ id: string; author_name: string; photos: string[] }>;
    };
    const published = pubAfter.testimonials.find((t) => t.id === createdTesti.id);
    assert.ok(published);
    assert.equal(published.author_name, 'Mariana C.');
    assert.deepEqual(published.photos, [
      '/uploads/public/feedback-1.jpg',
      '/uploads/public/feedback-2.jpg',
    ]);
  } finally {
    server.close();
    await db.close();
  }
});

test('Credit card fee pass-through (1x-6x), gross-up accuracy, Mercado Pago card recalculation, and admin config', async () => {
  // 1. Pure math verification on R$ 1.000,00
  const table = calculateCardInstallmentTable(100_000, DEFAULT_CARD_FEE_CONFIG);
  assert.equal(table.length, 6);
  for (const row of table) {
    assert.ok(row.totalAmountCents > 100_000);
    assert.equal(row.feeCents, row.totalAmountCents - 100_000);
    assert.ok(Math.abs(row.estimatedNetCents - 100_000) <= 1);
  }
  assert.equal(table[0].feeRatePercent, 4.98);
  assert.equal(table[0].totalAmountCents, 105_241); // 100000 / (1 - 0.0498)
  assert.equal(table[5].feeRatePercent, 15.12);
  assert.equal(table[5].totalAmountCents, 117_813); // 100000 / (1 - 0.1512)

  const disabledOpt = calculateCardInstallmentOption(100_000, 6, {
    ...DEFAULT_CARD_FEE_CONFIG,
    passThroughEnabled: false,
  });
  assert.equal(disabledOpt.totalAmountCents, 100_000);
  assert.equal(disabledOpt.feeCents, 0);
  assert.equal(disabledOpt.estimatedNetCents, 84_880); // merchant absorbs 15.12%

  // Interest-free up to 3x: plain price on 1x-3x, normal pass-through from 4x on
  const freeTable = calculateCardInstallmentTable(100_000, {
    ...DEFAULT_CARD_FEE_CONFIG,
    interestFreeInstallments: 3,
  });
  assert.deepEqual(
    freeTable.map((r) => r.totalAmountCents),
    [100_000, 100_000, 100_000, table[3].totalAmountCents, table[4].totalAmountCents, table[5].totalAmountCents],
  );
  assert.equal(freeTable[2].estimatedNetCents, 89_950); // 100000 - 10.05%

  const { db, server, baseUrl } = await startTestServer();
  const prevMpToken = env.mercadoPagoAccessToken;
  const prevFetch = globalThis.fetch;
  env.mercadoPagoAccessToken = 'TEST-mp-card-fee-token';

  try {
    // 2. Public config exposes default cardFees (enabled, max 6x)
    const cfgRes = await prevFetch(`${baseUrl}/api/public/config`);
    assert.equal(cfgRes.status, 200);
    const cfg = (await cfgRes.json()) as {
      cardFees: {
        passThroughEnabled: boolean;
        maxInstallments: number;
        ratesByInstallment: Record<string, number>;
      };
    };
    assert.equal(cfg.cardFees.passThroughEnabled, true);
    assert.equal(cfg.cardFees.maxInstallments, 6);
    assert.equal(cfg.cardFees.ratesByInstallment['1'], 4.98);
    assert.equal(cfg.cardFees.ratesByInstallment['6'], 15.12);

    const prodsRes = await prevFetch(`${baseUrl}/api/public/products`);
    const { products } = (await prodsRes.json()) as {
      products: Array<{ id: string; price_cents: number }>;
    };
    const product = products[0];

    let capturedPrefPayload: Record<string, unknown> | null = null;
    let capturedCardPayload: Record<string, unknown> | null = null;
    let nextMpId = 5544332210;

    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
      if (urlStr === 'https://api.mercadopago.com/checkout/preferences' && init?.method === 'POST') {
        capturedPrefPayload = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>;
        return new Response(
          JSON.stringify({
            id: 'pref-card-fee-1',
            sandbox_init_point: 'https://sandbox.mercadopago.com.br/checkout/v1/redirect?pref_id=pref-card-fee-1',
          }),
          { status: 201 },
        );
      }
      if (urlStr === 'https://api.mercadopago.com/v1/payments' && init?.method === 'POST') {
        capturedCardPayload = JSON.parse(String(init.body ?? '{}')) as Record<string, unknown>;
        return new Response(
          JSON.stringify({
            id: (nextMpId += 1),
            status: 'approved',
            status_detail: 'accredited',
            payment_method_id: 'master',
            card: { last_four_digits: '4242' },
          }),
          { status: 201 },
        );
      }
      return prevFetch(url, init);
    }) as typeof fetch;

    const mariana = await loginAs(baseUrl, 'mariana@exemplo.com', 'Mentoria@2026', 'member');
    assert.equal(mariana.res.status, 200);

    // 3. Rejects installments above maxInstallments (7x > 6x)
    const tooManyRes = await prevFetch(`${baseUrl}/api/checkout/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: mariana.cookie },
      body: JSON.stringify({
        productId: product.id,
        paymentMethod: 'credit_card',
        installments: 7,
        gateway: 'mercadopago',
      }),
    });
    assert.equal(tooManyRes.status, 400);

    // 4. Initiate card checkout at 1x -> applies 4.98% gross-up and sets MP max installments=6
    const initCardRes = await prevFetch(`${baseUrl}/api/checkout/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: mariana.cookie },
      body: JSON.stringify({
        productId: product.id,
        paymentMethod: 'credit_card',
        installments: 1,
        gateway: 'mercadopago',
      }),
    });
    assert.equal(initCardRes.status, 201);
    const initCardData = (await initCardRes.json()) as {
      payment: {
        id: string;
        amountCents: number;
        baseAmountCents: number;
        installments: number;
        cardFeeCents: number;
        cardFeeRatePercent: number;
      };
    };
    const expected1x = calculateCardInstallmentOption(product.price_cents, 1, DEFAULT_CARD_FEE_CONFIG);
    assert.equal(initCardData.payment.baseAmountCents, product.price_cents);
    assert.equal(initCardData.payment.amountCents, expected1x.totalAmountCents);
    assert.equal(initCardData.payment.cardFeeCents, expected1x.feeCents);
    assert.equal(initCardData.payment.cardFeeRatePercent, 4.98);
    assert.equal(
      (capturedPrefPayload?.payment_methods as { installments?: number } | undefined)?.installments,
      6,
    );

    // 5. Customer switches to 6x in transparent card modal -> server recalculates from base_amount_cents (no compounding!)
    const payCardRes = await prevFetch(`${baseUrl}/api/checkout/mercadopago-card`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: mariana.cookie },
      body: JSON.stringify({
        paymentId: initCardData.payment.id,
        token: 'mp_card_tok_123456789',
        paymentMethodId: 'master',
        installments: 6,
      }),
    });
    assert.equal(payCardRes.status, 200);
    const payCardData = (await payCardRes.json()) as {
      status: string;
      accessUnlocked: boolean;
      amountCents: number;
      baseAmountCents: number;
      installments: number;
      cardFeeCents: number;
      cardFeeRatePercent: number;
    };
    const expected6x = calculateCardInstallmentOption(product.price_cents, 6, DEFAULT_CARD_FEE_CONFIG);
    assert.equal(payCardData.status, 'approved');
    assert.equal(payCardData.accessUnlocked, true);
    assert.equal(payCardData.baseAmountCents, product.price_cents);
    assert.equal(payCardData.amountCents, expected6x.totalAmountCents);
    assert.equal(payCardData.cardFeeCents, expected6x.feeCents);
    assert.equal(payCardData.installments, 6);
    assert.equal(capturedCardPayload?.installments, 6);
    assert.equal(
      capturedCardPayload?.transaction_amount,
      Number((expected6x.totalAmountCents / 100).toFixed(2)),
    );

    // 6. Admin updates card fees -> reflected immediately in /api/public/config
    const admin = await loginAs(baseUrl, env.adminEmail, env.adminInitialPassword, 'admin');
    const updateFeesRes = await prevFetch(`${baseUrl}/api/admin/gateways/card-fees`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        passThroughEnabled: true,
        maxInstallments: 4,
        ratesByInstallment: { '1': 4.98, '2': 8.0, '3': 10.0, '4': 12.0 },
      }),
    });
    assert.equal(updateFeesRes.status, 200);

    const cfgAfter = (await (await prevFetch(`${baseUrl}/api/public/config`)).json()) as {
      cardFees: { maxInstallments: number; ratesByInstallment: Record<string, number> };
    };
    assert.equal(cfgAfter.cardFees.maxInstallments, 4);
    assert.equal(cfgAfter.cardFees.ratesByInstallment['4'], 11.74);

    // 7. Interest-free up to 3x is saved by the admin and enforced by the server on the real charge
    const freeRes = await prevFetch(`${baseUrl}/api/admin/gateways/card-fees`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ passThroughEnabled: true, maxInstallments: 6, interestFreeInstallments: 3 }),
    });
    assert.equal(freeRes.status, 200);
    const cfgFree = (await (await prevFetch(`${baseUrl}/api/public/config`)).json()) as {
      cardFees: { interestFreeInstallments: number };
    };
    assert.equal(cfgFree.cardFees.interestFreeInstallments, 3);

    for (const [installments, expectedTotal] of [
      [3, product.price_cents],
      [4, calculateCardInstallmentOption(product.price_cents, 4).totalAmountCents],
    ]) {
      const init = await prevFetch(`${baseUrl}/api/checkout/initiate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: mariana.cookie },
        body: JSON.stringify({
          productId: product.id,
          paymentMethod: 'credit_card',
          installments: 1,
          gateway: 'mercadopago',
        }),
      });
      const { payment } = (await init.json()) as { payment: { id: string; amountCents: number } };
      assert.equal(payment.amountCents, product.price_cents);
      assert.equal((capturedPrefPayload as any).payment_methods.installments, 3);
      const paid = await prevFetch(`${baseUrl}/api/checkout/mercadopago-card`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: mariana.cookie },
        body: JSON.stringify({
          paymentId: payment.id,
          token: `mp_card_tok_free_${installments}`,
          paymentMethodId: 'master',
          installments,
        }),
      });
      assert.equal(paid.status, 200);
      assert.equal((capturedCardPayload as any).installments, installments);
      assert.equal((capturedCardPayload as any).transaction_amount, expectedTotal / 100);
    }
  } finally {
    globalThis.fetch = prevFetch;
    env.mercadoPagoAccessToken = prevMpToken;
    server.close();
    await db.close();
  }
});

test('Per-client gift modules/lessons (hidden catalog grants + exclusive gifts isolation)', async () => {
  const { db, server, baseUrl } = await startTestServer();
  try {
    const admin = await loginAs(baseUrl, env.adminEmail, env.adminInitialPassword, 'admin');
    assert.equal(admin.res.status, 200);

    // Mariana has active enrollment in seed data; Beatriz does not
    const mariana = await loginAs(baseUrl, 'mariana@exemplo.com', 'Mentoria@2026', 'member');
    const beatriz = await loginAs(baseUrl, 'beatriz@exemplo.com', 'Mentoria@2026', 'member');
    assert.equal(mariana.res.status, 200);
    assert.equal(beatriz.res.status, 200);

    const clientsRes = await fetch(`${baseUrl}/api/admin/clients`, {
      headers: { Cookie: admin.cookie },
    });
    const { clients } = (await clientsRes.json()) as {
      clients: Array<{ id: string; email: string }>;
    };
    const marianaId = clients.find((c) => c.email === 'mariana@exemplo.com')!.id;
    const beatrizId = clients.find((c) => c.email === 'beatriz@exemplo.com')!.id;

    // 1. Admin creates a hidden (draft) module with a hidden (draft) lesson in catalog
    const hiddenModRes = await fetch(`${baseUrl}/api/admin/modules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        title: 'Módulo Oculto VIP',
        description: 'Somente por liberação individual.',
        status: 'draft',
        productIds: [],
      }),
    });
    assert.equal(hiddenModRes.status, 201);
    const { id: hiddenModId } = (await hiddenModRes.json()) as { id: string };

    const hiddenLessonRes = await fetch(`${baseUrl}/api/admin/lessons`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        moduleId: hiddenModId,
        title: 'Vídeo Secreto de Brinde',
        contentType: 'video',
        mediaUrl: 'https://example.com/secret.mp4',
        status: 'draft',
      }),
    });
    assert.equal(hiddenLessonRes.status, 201);
    const { id: hiddenLessonId } = (await hiddenLessonRes.json()) as { id: string };

    // Neither Mariana nor Beatriz sees the draft lesson initially
    assert.equal(
      (await fetch(`${baseUrl}/api/member/lessons/${hiddenLessonId}`, { headers: { Cookie: beatriz.cookie } })).status,
      403,
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/member/lessons/${hiddenLessonId}`, { headers: { Cookie: mariana.cookie } })).status,
      403,
    );

    // 2. Grant ONLY the hidden lesson to Beatriz as a gift
    const grantHiddenLessonRes = await fetch(`${baseUrl}/api/admin/clients/${beatrizId}/overrides`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        lessonId: hiddenLessonId,
        accessMode: 'grant',
        isGift: true,
        reason: 'Presente exclusivo de boas-vindas',
      }),
    });
    assert.equal(grantHiddenLessonRes.status, 201);
    const { id: lessonOverrideId } = (await grantHiddenLessonRes.json()) as { id: string };

    // Beatriz sees it with isGift=true; Mariana still gets 403
    const beatrizLessonRes = await fetch(`${baseUrl}/api/member/lessons/${hiddenLessonId}`, {
      headers: { Cookie: beatriz.cookie },
    });
    assert.equal(beatrizLessonRes.status, 200);
    const beatrizLessonData = (await beatrizLessonRes.json()) as {
      lesson: { id: string; isGift: boolean };
    };
    assert.equal(beatrizLessonData.lesson.isGift, true);
    assert.equal(
      (await fetch(`${baseUrl}/api/member/lessons/${hiddenLessonId}`, { headers: { Cookie: mariana.cookie } })).status,
      403,
    );

    // 3. Create an exclusive gift video inside Mariana's EXISTING shared module directly for Beatriz
    const marianaContentsRes = await fetch(`${baseUrl}/api/member/contents`, {
      headers: { Cookie: mariana.cookie },
    });
    const marianaContents = (await marianaContentsRes.json()) as {
      modules: Array<{ id: string }>;
    };
    const sharedModuleId = marianaContents.modules[0].id;

    const exclusiveInSharedRes = await fetch(`${baseUrl}/api/admin/clients/${beatrizId}/gifts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        kind: 'lesson',
        targetModuleId: sharedModuleId,
        reason: 'Vídeo bônus pessoal',
        lesson: {
          title: 'Recado Exclusivo para Beatriz',
          contentType: 'video',
          mediaUrl: 'https://example.com/beatriz-only.mp4',
        },
      }),
    });
    assert.equal(exclusiveInSharedRes.status, 201);
    const { lessonId: exclusiveSharedLessonId } = (await exclusiveInSharedRes.json()) as {
      lessonId: string;
    };

    // Beatriz accesses it, but Mariana (even though enrolled in sharedModuleId!) must NOT see Beatriz's exclusive gift
    assert.equal(
      (await fetch(`${baseUrl}/api/member/lessons/${exclusiveSharedLessonId}`, { headers: { Cookie: beatriz.cookie } })).status,
      200,
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/member/lessons/${exclusiveSharedLessonId}`, { headers: { Cookie: mariana.cookie } })).status,
      403,
    );

    // 4. Create a brand-new exclusive gift module directly on Beatriz's profile (with first video)
    const newGiftModRes = await fetch(`${baseUrl}/api/admin/clients/${beatrizId}/gifts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        kind: 'module',
        reason: 'Módulo de presente',
        module: {
          title: 'Módulo Brinde da Beatriz',
          description: 'Conteúdo exclusivo',
        },
        lesson: {
          title: 'Aula 1 do Brinde',
          contentType: 'video',
          mediaUrl: 'https://example.com/gift-mod.mp4',
        },
      }),
    });
    assert.equal(newGiftModRes.status, 201);
    const { moduleId: giftModId, lessonId: giftModLessonId, overrideId: giftModOverrideId } =
      (await newGiftModRes.json()) as { moduleId: string; lessonId: string; overrideId: string };

    const beatrizContentsRes = await fetch(`${baseUrl}/api/member/contents`, {
      headers: { Cookie: beatriz.cookie },
    });
    const beatrizContents = (await beatrizContentsRes.json()) as {
      modules: Array<{ id: string; isGift: boolean; lessons: Array<{ id: string; isGift: boolean }> }>;
    };
    const beatrizGiftMod = beatrizContents.modules.find((m) => m.id === giftModId);
    assert.ok(beatrizGiftMod);
    assert.equal(beatrizGiftMod.isGift, true);
    assert.equal(beatrizGiftMod.lessons[0].id, giftModLessonId);
    assert.equal(beatrizGiftMod.lessons[0].isGift, true);

    // Beatriz's profile also lists her gifts directly
    const beatrizProfileRes = await fetch(`${baseUrl}/api/member/profile`, {
      headers: { Cookie: beatriz.cookie },
    });
    assert.equal(beatrizProfileRes.status, 200);
    const beatrizProfile = (await beatrizProfileRes.json()) as {
      gifts: Array<{ kind: string; id: string }>;
    };
    assert.ok(beatrizProfile.gifts.some((g) => g.kind === 'module' && g.id === giftModId));
    assert.ok(beatrizProfile.gifts.some((g) => g.kind === 'lesson' && g.id === hiddenLessonId));

    // Mariana cannot see Beatriz's gift module
    assert.equal(
      (await fetch(`${baseUrl}/api/member/lessons/${giftModLessonId}`, { headers: { Cookie: mariana.cookie } })).status,
      403,
    );

    // 5. Revoking overrides immediately removes access
    assert.equal(
      (
        await fetch(`${baseUrl}/api/admin/clients/${beatrizId}/overrides/${lessonOverrideId}`, {
          method: 'DELETE',
          headers: { Cookie: admin.cookie },
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/admin/clients/${beatrizId}/overrides/${giftModOverrideId}`, {
          method: 'DELETE',
          headers: { Cookie: admin.cookie },
        })
      ).status,
      200,
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/member/lessons/${hiddenLessonId}`, { headers: { Cookie: beatriz.cookie } })).status,
      403,
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/member/lessons/${giftModLessonId}`, { headers: { Cookie: beatriz.cookie } })).status,
      403,
    );

    // Keep marianaId referenced cleanly
    assert.ok(marianaId);
  } finally {
    server.close();
    await db.close();
  }
});

test('Mercado Pago 1-Click OAuth flow (auth-url, callback connect, auto-refresh, disconnect)', async () => {
  const { db, server, baseUrl } = await startTestServer();
  const prevFetch = globalThis.fetch;
  const prevClientId = env.mercadoPagoClientId;
  const prevClientSecret = env.mercadoPagoClientSecret;
  const prevRedirectUri = env.mercadoPagoRedirectUri;
  const prevAccessToken = env.mercadoPagoAccessToken;
  const prevPublicKey = env.mercadoPagoPublicKey;

  try {
    env.mercadoPagoClientId = 'mp-app-id-test';
    env.mercadoPagoClientSecret = 'mp-app-secret-test';
    env.mercadoPagoRedirectUri = `${baseUrl}/api/integrations/mercadopago/callback`;

    const admin = await loginAs(baseUrl, env.adminEmail, env.adminInitialPassword, 'admin');

    // 1. Admin gets Mercado Pago OAuth authorization URL
    const authUrlRes = await prevFetch(`${baseUrl}/api/admin/integrations/mercadopago/auth-url`, {
      headers: { Cookie: admin.cookie },
    });
    assert.equal(authUrlRes.status, 200);
    const { url } = (await authUrlRes.json()) as { url: string };
    assert.ok(url.startsWith('https://auth.mercadopago.com.br/authorization?'));
    const parsedAuth = new URL(url);
    assert.equal(parsedAuth.searchParams.get('client_id'), 'mp-app-id-test');
    const state = parsedAuth.searchParams.get('state');
    assert.ok(state);

    // Mock Mercado Pago token + userinfo endpoints
    let refreshCalled = false;
    globalThis.fetch = async (input, init) => {
      const targetUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (targetUrl === 'https://api.mercadopago.com/oauth/token') {
        const bodyStr = String(init?.body ?? '');
        if (bodyStr.includes('grant_type=authorization_code')) {
          return new Response(
            JSON.stringify({
              access_token: 'APP_USR-oauth-access-1',
              public_key: 'APP_USR-oauth-pubkey-1',
              refresh_token: 'TG-oauth-refresh-1',
              live_mode: true,
              user_id: '987654321',
              expires_in: 15552000,
              scope: 'offline_access payments write',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (bodyStr.includes('grant_type=refresh_token')) {
          refreshCalled = true;
          return new Response(
            JSON.stringify({
              access_token: 'APP_USR-oauth-access-2',
              public_key: 'APP_USR-oauth-pubkey-2',
              refresh_token: 'TG-oauth-refresh-2',
              live_mode: true,
              expires_in: 15552000,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
      }
      if (targetUrl === 'https://api.mercadopago.com/users/me') {
        return new Response(
          JSON.stringify({
            id: 987654321,
            email: 'camila.seller@mercadopago.com',
            nickname: 'CAMILA_MENTORIA',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return prevFetch(input, init);
    };

    // 2. Callback exchanges code and redirects back to /studio-elo-7k9m/gateways?mp=connected
    const callbackRes = await prevFetch(
      `${baseUrl}/api/integrations/mercadopago/callback?code=AUTH-CODE-123&state=${encodeURIComponent(state!)}`,
      { redirect: 'manual' },
    );
    assert.equal(callbackRes.status, 302);
    const location = callbackRes.headers.get('location') ?? '';
    assert.ok(location.includes('/studio-elo-7k9m/gateways?mp=connected'));
    assert.equal(env.mercadoPagoAccessToken, 'APP_USR-oauth-access-1');
    assert.equal(env.mercadoPagoPublicKey, 'APP_USR-oauth-pubkey-1');

    // 3. Admin gateways endpoint exposes connected OAuth metadata cleanly
    const gwRes = await prevFetch(`${baseUrl}/api/admin/gateways`, {
      headers: { Cookie: admin.cookie },
    });
    assert.equal(gwRes.status, 200);
    const gwData = (await gwRes.json()) as {
      activeGateway: string;
      gateways: Array<{
        name: string;
        configured: boolean;
        oauth?: {
          appConfigured: boolean;
          connectionMode: string;
          connectedAccount: { email: string | null; nickname: string | null } | null;
        };
      }>;
    };
    assert.equal(gwData.activeGateway, 'mercadopago');
    const mp = gwData.gateways.find((g) => g.name === 'mercadopago');
    assert.equal(mp?.configured, true);
    assert.equal(mp?.oauth?.appConfigured, true);
    assert.equal(mp?.oauth?.connectionMode, 'oauth');
    assert.equal(mp?.oauth?.connectedAccount?.email, 'camila.seller@mercadopago.com');

    // 4. Test auto-refresh rotates token & updates env
    const { ensureFreshMercadoPagoToken } = await import(
      '../src/services/payments/MercadoPagoOAuthService.js'
    );
    const refreshed = await ensureFreshMercadoPagoToken(db, { forceRefresh: true });
    assert.equal(refreshCalled, true);
    assert.equal(refreshed.refreshed, true);
    assert.equal(refreshed.accessToken, 'APP_USR-oauth-access-2');
    assert.equal(env.mercadoPagoAccessToken, 'APP_USR-oauth-access-2');

    // 5. Disconnect clears tokens and resets active gateway
    const discRes = await prevFetch(`${baseUrl}/api/admin/integrations/mercadopago/disconnect`, {
      method: 'POST',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(discRes.status, 200);
    assert.equal(env.mercadoPagoAccessToken, '');
    assert.equal(env.mercadoPagoPublicKey, '');
  } finally {
    globalThis.fetch = prevFetch;
    env.mercadoPagoClientId = prevClientId;
    env.mercadoPagoClientSecret = prevClientSecret;
    env.mercadoPagoRedirectUri = prevRedirectUri;
    env.mercadoPagoAccessToken = prevAccessToken;
    env.mercadoPagoPublicKey = prevPublicKey;
    server.close();
    await db.close();
  }
});

test('Simultaneous Admin and Member browser sessions stay isolated and scoped on logout', async () => {
  const { db, server, baseUrl } = await startTestServer();
  try {
    const adminRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: env.adminEmail,
        password: env.adminInitialPassword,
        portal: 'admin',
      }),
    });
    assert.equal(adminRes.status, 200);
    const adminCookies = adminRes.headers.getSetCookie().map((c) => c.split(';')[0]);
    const adminScoped = adminCookies.find((c) => c.startsWith('cim_admin_session='));
    assert.ok(adminScoped, 'Expected cim_admin_session cookie on admin login');

    const memberRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'mariana@exemplo.com',
        password: 'Mentoria@2026',
        portal: 'member',
      }),
    });
    assert.equal(memberRes.status, 200);
    const memberCookies = memberRes.headers.getSetCookie().map((c) => c.split(';')[0]);
    const memberScoped = memberCookies.find((c) => c.startsWith('cim_member_session='));
    assert.ok(memberScoped, 'Expected cim_member_session cookie on member login');

    const combinedCookie = `${adminScoped}; ${memberScoped}`;

    // /api/auth/me exposes both active sessions simultaneously
    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: combinedCookie },
    });
    assert.equal(meRes.status, 200);
    const meData = (await meRes.json()) as {
      adminUser: { role: string; email: string } | null;
      memberUser: { role: string; email: string } | null;
    };
    assert.equal(meData.adminUser?.role, 'admin');
    assert.equal(meData.memberUser?.role, 'member');
    assert.equal(meData.memberUser?.email, 'mariana@exemplo.com');

    // Both admin dashboard and member home succeed using the same browser cookie jar
    const adminDash = await fetch(`${baseUrl}/api/admin/dashboard`, {
      headers: { Cookie: combinedCookie },
    });
    assert.equal(adminDash.status, 200);

    const memberHome = await fetch(`${baseUrl}/api/member/home`, {
      headers: { Cookie: combinedCookie },
    });
    assert.equal(memberHome.status, 200);
    const homeData = (await memberHome.json()) as { firstName?: string };
    assert.equal(homeData.firstName, 'Mariana');

    // Scoped member logout revokes member session without logging out the admin
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: combinedCookie,
      },
      body: JSON.stringify({ scope: 'member' }),
    });
    assert.equal(logoutRes.status, 200);

    const adminStillAlive = await fetch(`${baseUrl}/api/admin/dashboard`, {
      headers: { Cookie: combinedCookie },
    });
    assert.equal(adminStillAlive.status, 200);

    const memberOnlyRevoked = await fetch(`${baseUrl}/api/member/home`, {
      headers: { Cookie: memberScoped },
    });
    assert.equal(memberOnlyRevoked.status, 401);

    const meAfterMemberLogout = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: combinedCookie },
    });
    assert.equal(meAfterMemberLogout.status, 200);
    const meAfterData = (await meAfterMemberLogout.json()) as {
      adminUser: { role: string } | null;
      memberUser: { role: string } | null;
    };
    assert.equal(meAfterData.adminUser?.role, 'admin');
    assert.equal(meAfterData.memberUser, null);
  } finally {
    server.close();
    await db.close();
  }
});

test('OneSignal push delivery targets member/admin external_id and public config exposes only safe IDs', async () => {
  const { db, server, baseUrl } = await startTestServer();
  const prevFetch = globalThis.fetch;
  const prevAppId = env.oneSignalAppId;
  const prevSafariId = env.oneSignalSafariWebId;
  const prevRestKey = env.oneSignalRestApiKey;

  try {
    env.oneSignalAppId = '2747a5f5-9052-4558-a8ec-3bd02316f2a8';
    env.oneSignalSafariWebId = 'web.onesignal.auto.15df0189-2d21-4404-bd16-e27bc91473d8';
    env.oneSignalRestApiKey = 'os_v2_app_test_secret_key';

    const cfgRes = await prevFetch(`${baseUrl}/api/public/config`);
    assert.equal(cfgRes.status, 200);
    const cfgData = (await cfgRes.json()) as Record<string, unknown>;
    assert.equal(cfgData.oneSignalAppId, env.oneSignalAppId);
    assert.equal(cfgData.oneSignalSafariWebId, env.oneSignalSafariWebId);
    assert.equal('oneSignalRestApiKey' in cfgData, false);

    const admin = await loginAs(baseUrl, env.adminEmail, env.adminInitialPassword, 'admin');
    const settingsRes = await prevFetch(`${baseUrl}/api/admin/settings`, {
      headers: { Cookie: admin.cookie },
    });
    assert.equal(settingsRes.status, 200);
    const settingsData = (await settingsRes.json()) as {
      integrations: { oneSignalConfigured?: boolean };
    };
    assert.equal(settingsData.integrations.oneSignalConfigured, true);

    const pushCalls: Array<{ url: string; auth: string; body: Record<string, unknown> }> = [];
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith('https://api.onesignal.com/')) {
        const headers = new Headers(init?.headers);
        pushCalls.push({
          url,
          auth: headers.get('Authorization') ?? '',
          body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>,
        });
        return new Response(JSON.stringify({ id: 'os-msg-1', recipients: 1 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return prevFetch(input as string | URL | Request, init);
    }) as typeof fetch;

    const { createNotification, notifyAdminsPush } = await import(
      '../src/services/notifications/NotificationService.js'
    );

    const marianaRow = await db.get<{ id: string }>(
      "SELECT id FROM users WHERE email = 'mariana@exemplo.com' LIMIT 1",
    );
    assert.ok(marianaRow?.id);

    await createNotification(db, {
      userId: marianaRow.id,
      type: 'mentorship_scheduled',
      title: 'Mentoria agendada',
      body: 'Sua sessão foi marcada para amanhã.',
      linkUrl: '/app/mentorias',
    });

    await notifyAdminsPush(db, {
      title: 'Novo pagamento aprovado!',
      body: 'Pagamento confirmado.',
      url: '/studio-elo-7k9m/financeiro',
    });

    await new Promise((r) => setTimeout(r, 40));

    assert.equal(pushCalls.length, 2);
    assert.equal(pushCalls[0].url, 'https://api.onesignal.com/notifications?c=push');
    assert.equal(pushCalls[0].auth, 'Basic os_v2_app_test_secret_key');
    assert.deepEqual((pushCalls[0].body.include_aliases as { external_id: string[] }).external_id, [
      marianaRow.id,
    ]);

    const adminRow = await db.get<{ id: string }>(
      "SELECT id FROM users WHERE role = 'admin' LIMIT 1",
    );
    assert.deepEqual((pushCalls[1].body.include_aliases as { external_id: string[] }).external_id, [
      adminRow!.id,
    ]);
  } finally {
    globalThis.fetch = prevFetch;
    env.oneSignalAppId = prevAppId;
    env.oneSignalSafariWebId = prevSafariId;
    env.oneSignalRestApiKey = prevRestKey;
    server.close();
    await db.close();
  }
});

test('Admin can create manual client access with multiple products and reset password cleanly', async () => {
  const { db, server, baseUrl } = await startTestServer();
  try {
    const admin = await loginAs(baseUrl, env.adminEmail, env.adminInitialPassword, 'admin');
    const prodsRes = await fetch(`${baseUrl}/api/admin/products`, {
      headers: { Cookie: admin.cookie },
    });
    assert.equal(prodsRes.status, 200);
    const { products } = (await prodsRes.json()) as { products: Array<{ id: string; name: string }> };
    assert.ok(products.length >= 1);

    const createRes = await fetch(`${baseUrl}/api/admin/clients`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: admin.cookie,
      },
      body: JSON.stringify({
        fullName: 'Aluna Manual Teste',
        email: 'manual.teste@exemplo.com',
        phone: '48999887766',
        password: 'Elo@1234A',
        status: 'active',
        initialProductIds: [products[0].id],
        accessDurationDays: 45,
        individualMentorshipsGranted: 3,
      }),
    });
    assert.equal(createRes.status, 201);
    const createData = (await createRes.json()) as {
      id: string;
      grantedProducts: Array<{ id: string; name: string }>;
      loginUrl: string;
    };
    assert.ok(createData.id);
    assert.equal(createData.grantedProducts.length, 1);
    assert.ok(createData.loginUrl.endsWith('/membros/login'));

    const memberLogin = await loginAs(baseUrl, 'manual.teste@exemplo.com', 'Elo@1234A', 'member');
    assert.equal(memberLogin.res.status, 200);

    const homeRes = await fetch(`${baseUrl}/api/member/home`, {
      headers: { Cookie: memberLogin.cookie },
    });
    assert.equal(homeRes.status, 200);

    // Admin resets password -> old session revoked & new password succeeds
    const resetRes = await fetch(`${baseUrl}/api/admin/clients/${createData.id}/password`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: admin.cookie,
      },
      body: JSON.stringify({
        password: 'Luz@9876B',
        activateIfPending: true,
      }),
    });
    assert.equal(resetRes.status, 200);

    const oldCookieCheck = await fetch(`${baseUrl}/api/member/home`, {
      headers: { Cookie: memberLogin.cookie },
    });
    assert.equal(oldCookieCheck.status, 401);

    const relogin = await loginAs(baseUrl, 'manual.teste@exemplo.com', 'Luz@9876B', 'member');
    assert.equal(relogin.res.status, 200);
  } finally {
    server.close();
    await db.close();
  }
});

test('Admin announcements center supports audience segmentation (product/client), linkUrl, and test-push', async () => {
  const { db, server, baseUrl } = await startTestServer();
  const prevFetch = globalThis.fetch;
  const prevAppId = env.oneSignalAppId;
  const prevRestKey = env.oneSignalRestApiKey;

  try {
    env.oneSignalAppId = '2747a5f5-9052-4558-a8ec-3bd02316f2a8';
    env.oneSignalRestApiKey = 'os_v2_app_test_secret_key';

    const admin = await loginAs(baseUrl, env.adminEmail, env.adminInitialPassword, 'admin');
    const mariana = await loginAs(baseUrl, 'mariana@exemplo.com', 'Mentoria@2026', 'member');

    const pushBodies: Array<Record<string, unknown>> = [];
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith('https://api.onesignal.com/')) {
        pushBodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
        return new Response(JSON.stringify({ id: 'os-seg-1', recipients: 1 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return prevFetch(input as string | URL | Request, init);
    }) as typeof fetch;

    const prodsRes = await prevFetch(`${baseUrl}/api/admin/products`, {
      headers: { Cookie: admin.cookie },
    });
    const { products } = (await prodsRes.json()) as { products: Array<{ id: string }> };

    const segRes = await prevFetch(`${baseUrl}/api/admin/announcements`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: admin.cookie,
      },
      body: JSON.stringify({
        title: 'Aviso Exclusivo Mentorias',
        body: 'Confira os novos horários abertos.',
        status: 'published',
        audience: 'product',
        productId: products[0].id,
        linkUrl: '/app/mentorias',
        saveToBoard: false,
      }),
    });
    assert.equal(segRes.status, 201);
    const segData = (await segRes.json()) as { recipientsCount: number; savedToBoard: boolean };
    assert.ok(segData.recipientsCount >= 1);
    assert.equal(segData.savedToBoard, false);

    // Member notification bell has the segmented alert pointing to /app/mentorias
    const notifsRes = await prevFetch(`${baseUrl}/api/member/notifications`, {
      headers: { Cookie: mariana.cookie },
    });
    assert.equal(notifsRes.status, 200);
    const notifsData = (await notifsRes.json()) as {
      notifications: Array<{ title: string; link_url: string }>;
    };
    const found = notifsData.notifications.find((n) => n.title === 'Aviso Exclusivo Mentorias');
    assert.ok(found);
    assert.equal(found.link_url, '/app/mentorias');

    // Admin test push targets admin user
    const testPushRes = await prevFetch(`${baseUrl}/api/admin/announcements/test-push`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: admin.cookie,
      },
      body: JSON.stringify({ title: 'Ping Admin' }),
    });
    assert.equal(testPushRes.status, 200);
    const testPushData = (await testPushRes.json()) as { ok: boolean; oneSignalConfigured: boolean };
    assert.equal(testPushData.ok, true);
    assert.equal(testPushData.oneSignalConfigured, true);

    await new Promise((r) => setTimeout(r, 30));
    assert.ok(pushBodies.length >= 2);
  } finally {
    globalThis.fetch = prevFetch;
    env.oneSignalAppId = prevAppId;
    env.oneSignalRestApiKey = prevRestKey;
    server.close();
    await db.close();
  }
});

test('Admin payment links support custom title/amount and checkout with Nome + CPF via Pix or Credit Card', async () => {
  const { db, server, baseUrl } = await startTestServer();
  try {
    const admin = await loginAs(baseUrl, env.adminEmail, env.adminInitialPassword, 'admin');

    // Placeholder internal product must not leak into admin catalog
    const prodsRes = await fetch(`${baseUrl}/api/admin/products`, {
      headers: { Cookie: admin.cookie },
    });
    const prodsData = (await prodsRes.json()) as { products: Array<{ id: string }> };
    assert.equal(prodsData.products.some((p) => p.id === 'custom-link-avulso'), false);

    // 1. Admin creates standalone payment link
    const createRes = await fetch(`${baseUrl}/api/admin/finance/payment-links`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: admin.cookie,
      },
      body: JSON.stringify({
        title: 'Sessão Avulsa Camila',
        description: 'Valor combinado no WhatsApp',
        amountCents: 35000,
        allowPix: true,
        allowCard: true,
      }),
    });
    assert.equal(createRes.status, 201);
    const createData = (await createRes.json()) as {
      paymentLink: { id: string; slug: string; title: string; amount_cents: number };
      url: string;
    };
    assert.equal(createData.paymentLink.title, 'Sessão Avulsa Camila');
    assert.equal(createData.paymentLink.amount_cents, 35000);
    assert.ok(createData.url.endsWith(`/pagar/${createData.paymentLink.slug}`));

    // 2. Public route exposes link details
    const pubRes = await fetch(
      `${baseUrl}/api/public/payment-links/${encodeURIComponent(createData.paymentLink.slug)}`,
    );
    assert.equal(pubRes.status, 200);
    const pubData = (await pubRes.json()) as {
      paymentLink: { title: string; amountCents: number; allowPix: boolean; allowCard: boolean };
    };
    assert.equal(pubData.paymentLink.title, 'Sessão Avulsa Camila');
    assert.equal(pubData.paymentLink.amountCents, 35000);

    // 3. Guest initiates Pix payment providing only Nome + CPF
    const pixInitRes = await fetch(
      `${baseUrl}/api/checkout/payment-links/${encodeURIComponent(createData.paymentLink.slug)}/initiate`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentMethod: 'pix',
          customer: {
            fullName: 'João Carlos Silva',
            cpf: '52998224725',
          },
        }),
      },
    );
    assert.equal(pixInitRes.status, 201);
    const pixCookie = pixInitRes.headers.getSetCookie().map((c) => c.split(';')[0])[0] ?? '';
    assert.ok(pixCookie.includes('cim_member_session='));
    const pixInit = (await pixInitRes.json()) as {
      payment: { id: string; amountCents: number; paymentMethod: string };
    };
    assert.equal(pixInit.payment.amountCents, 35000);
    assert.equal(pixInit.payment.paymentMethod, 'pix');

    // Status query works for guest payer and shows custom link title
    const statusRes = await fetch(`${baseUrl}/api/checkout/status/${pixInit.payment.id}`, {
      headers: { Cookie: pixCookie },
    });
    assert.equal(statusRes.status, 200);
    const statusData = (await statusRes.json()) as {
      payment: { product_name: string };
    };
    assert.equal(statusData.payment.product_name, 'Sessão Avulsa Camila');

    // 4. Approve payment -> standalone link must NOT create fake course enrollment
    const approveRes = await fetch(
      `${baseUrl}/api/admin/finance/payments/${pixInit.payment.id}/status`,
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: admin.cookie,
        },
        body: JSON.stringify({ status: 'approved' }),
      },
    );
    assert.equal(approveRes.status, 200);
    const approveData = (await approveRes.json()) as { enrollmentCreated: boolean };
    assert.equal(approveData.enrollmentCreated, false);

    // 5. Credit card 3x initiation applies installment fee on base R$ 350,00
    const cardInitRes = await fetch(
      `${baseUrl}/api/checkout/payment-links/${encodeURIComponent(createData.paymentLink.slug)}/initiate`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentMethod: 'credit_card',
          installments: 3,
          customer: {
            fullName: 'Maria Fernanda',
            cpf: '52998224725',
          },
        }),
      },
    );
    assert.equal(cardInitRes.status, 201);
    const cardInit = (await cardInitRes.json()) as {
      payment: { amountCents: number; baseAmountCents: number; installments: number };
    };
    assert.equal(cardInit.payment.baseAmountCents, 35000);
    assert.equal(cardInit.payment.installments, 3);
    assert.ok(cardInit.payment.amountCents > 35000);

    // 6. Admin links list reflects approved_count = 1 and approved_cents = 35000
    const linksRes = await fetch(`${baseUrl}/api/admin/finance/payment-links`, {
      headers: { Cookie: admin.cookie },
    });
    assert.equal(linksRes.status, 200);
    const linksData = (await linksRes.json()) as {
      paymentLinks: Array<{ id: string; approved_count: number; approved_cents: number }>;
    };
    const found = linksData.paymentLinks.find((l) => l.id === createData.paymentLink.id);
    assert.ok(found);
    assert.equal(found.approved_count, 1);
    assert.equal(found.approved_cents, 35000);
  } finally {
    server.close();
    await db.close();
  }
});

test('PWA serves isolated Admin manifest (/studio-elo-7k9m) and Member manifest (/app)', async () => {
  const repoRoot = path.resolve(process.cwd(), '..');
  const memberManifestPath = path.join(repoRoot, 'client', 'public', 'manifest.webmanifest');
  const adminManifestPath = path.join(repoRoot, 'client', 'public', 'admin-manifest.webmanifest');
  const clientHtmlPath = path.join(repoRoot, 'client', 'index.html');

  const memberManifest = JSON.parse(fs.readFileSync(memberManifestPath, 'utf8')) as {
    id: string;
    name: string;
    short_name: string;
    start_url: string;
    scope: string;
  };
  const adminManifest = JSON.parse(fs.readFileSync(adminManifestPath, 'utf8')) as {
    id: string;
    name: string;
    short_name: string;
    start_url: string;
    scope: string;
  };

  assert.equal(memberManifest.id, '/app');
  assert.equal(memberManifest.start_url, '/app');
  assert.equal(memberManifest.scope, '/app');
  assert.equal(memberManifest.short_name, 'Mentoria ELO');

  assert.equal(adminManifest.id, '/studio-elo-7k9m');
  assert.equal(adminManifest.start_url, '/studio-elo-7k9m');
  assert.equal(adminManifest.scope, '/studio-elo-7k9m');
  assert.equal(adminManifest.short_name, 'ELO Admin');

  const tmpDist = fs.mkdtempSync(path.join(os.tmpdir(), 'elo-pwa-dist-'));
  fs.copyFileSync(clientHtmlPath, path.join(tmpDist, 'index.html'));
  fs.copyFileSync(memberManifestPath, path.join(tmpDist, 'manifest.webmanifest'));
  fs.copyFileSync(adminManifestPath, path.join(tmpDist, 'admin-manifest.webmanifest'));

  const db = await createDatabase(':memory:');
  await ensureAdminAccount(db);
  const app = createApp(() => db, { clientDistDir: tmpDist });
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    for (const adminRoute of ['/studio-elo-7k9m', '/studio-elo-7k9m/entrar', '/studio-elo-7k9m/financeiro']) {
      const res = await fetch(`${baseUrl}${adminRoute}`);
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes('href="/admin-manifest.webmanifest"'), `Expected admin manifest on ${adminRoute}`);
      assert.ok(html.includes('content="ELO Admin"'), `Expected ELO Admin meta on ${adminRoute}`);
      assert.ok(html.includes('<title>Admin — Mentoria ELO</title>'), `Expected admin title on ${adminRoute}`);
      assert.equal(html.includes('href="/manifest.webmanifest"'), false);
    }

    for (const memberRoute of ['/app', '/app/entrar', '/membros/login']) {
      const res = await fetch(`${baseUrl}${memberRoute}`);
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes('href="/manifest.webmanifest"'), `Expected member manifest on ${memberRoute}`);
      assert.ok(html.includes('<title>Mentoria ELO</title>'), `Expected member title on ${memberRoute}`);
      assert.equal(html.includes('/admin-manifest.webmanifest'), false);
    }

    const adminManifestRes = await fetch(`${baseUrl}/admin-manifest.webmanifest`);
    assert.equal(adminManifestRes.status, 200);
    const fetchedAdminManifest = (await adminManifestRes.json()) as { start_url: string; scope: string };
    assert.equal(fetchedAdminManifest.start_url, '/studio-elo-7k9m');
    assert.equal(fetchedAdminManifest.scope, '/studio-elo-7k9m');
  } finally {
    server.close();
    await db.close();
    fs.rmSync(tmpDist, { recursive: true, force: true });
  }
});

test('Cron /api/cron/sweep requires CRON_SECRET and executes reminders + stale order cleanup', async () => {
  const prevSecret = process.env.CRON_SECRET;
  process.env.CRON_SECRET = 'cron-test-secret-xyz';
  const { db, server, baseUrl } = await startTestServer();

  try {
    const unauth = await fetch(`${baseUrl}/api/cron/sweep`);
    assert.equal(unauth.status, 401);

    const wrong = await fetch(`${baseUrl}/api/cron/sweep`, {
      headers: { Authorization: 'Bearer wrong-secret' },
    });
    assert.equal(wrong.status, 401);

    const valid = await fetch(`${baseUrl}/api/cron/sweep`, {
      headers: { Authorization: 'Bearer cron-test-secret-xyz' },
    });
    assert.equal(valid.status, 200);
    const body = (await valid.json()) as {
      ok: boolean;
      remindersSent: number;
      expiredOrdersCanceled: number;
      ranAt: string;
    };
    assert.equal(body.ok, true);
    assert.equal(typeof body.remindersSent, 'number');
    assert.equal(typeof body.expiredOrdersCanceled, 'number');
    assert.ok(body.ranAt);
  } finally {
    server.close();
    await db.close();
    if (prevSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = prevSecret;
  }
});

test('Finance CSV export includes payments, payment links and formatted payer CPF', async () => {
  const { db, server, baseUrl } = await startTestServer();
  try {
    const admin = await loginAs(baseUrl, env.adminEmail, env.adminInitialPassword, 'admin');

    const linkRes = await fetch(`${baseUrl}/api/admin/finance/payment-links`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        title: 'Sessão Avulsa Nota Fiscal',
        amountCents: 25000,
        allowPix: true,
        allowCard: true,
      }),
    });
    assert.equal(linkRes.status, 201);
    const { paymentLink } = (await linkRes.json()) as { paymentLink: { slug: string } };

    const guestInit = await fetch(
      `${baseUrl}/api/checkout/payment-links/${encodeURIComponent(paymentLink.slug)}/initiate`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentMethod: 'pix',
          customer: { fullName: 'Carla NFe Teste', cpf: '52998224725' },
        }),
      },
    );
    assert.equal(guestInit.status, 201);

    const csvRes = await fetch(`${baseUrl}/api/admin/finance/export.csv`, {
      headers: { Cookie: admin.cookie },
    });
    assert.equal(csvRes.status, 200);
    assert.ok((csvRes.headers.get('content-type') ?? '').includes('text/csv'));
    const csv = await csvRes.text();
    assert.ok(csv.includes('Nome Pagador;CPF Pagador'));
    assert.ok(csv.includes('Sessão Avulsa Nota Fiscal'));
    assert.ok(csv.includes('Carla NFe Teste'));
    assert.ok(csv.includes('529.982.247-25'));
  } finally {
    server.close();
    await db.close();
  }
});

test('Member Positioning Diagnostic and Action Plan 50/50 sync cleanly between /app and Admin', async () => {
  const { db, server, baseUrl } = await startTestServer();
  try {
    const admin = await loginAs(baseUrl, env.adminEmail, env.adminInitialPassword, 'admin');
    const member = await loginAs(baseUrl, 'mariana@exemplo.com', 'Mentoria@2026', 'member');
    const memberId = (member.data as { user: { id: string } }).user.id;

    // 1. Member submits positioning diagnostic before 1st 1:1 session
    const diagPut = await fetch(`${baseUrl}/api/member/diagnostic`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: member.cookie },
      body: JSON.stringify({
        profession: 'Hipnoterapeuta Integrativa',
        experienceYears: '3 anos',
        currentStage: 'Já atuo na área, mas falta clareza para prospectar',
        mainChallenge: 'Converter seguidores em clientes pagantes de mentoria.',
        currentServices: 'Atendimentos avulsos',
        goals36Months: 'Estruturar pacote de 6 sessões com agenda cheia.',
        mediaPresence: '@mariana.integrativa',
        firstSessionExpectation: 'Definir oferta e roteiro de stories',
      }),
    });
    assert.equal(diagPut.status, 200);

    // 2. Admin sees diagnostic in client details and creates a 50/50 case study item
    const clientDetailRes = await fetch(`${baseUrl}/api/admin/clients/${memberId}`, {
      headers: { Cookie: admin.cookie },
    });
    assert.equal(clientDetailRes.status, 200);
    const clientDetail = (await clientDetailRes.json()) as {
      diagnostic: { profession: string; goals_3_6_months: string } | null;
    };
    assert.equal(clientDetail.diagnostic?.profession, 'Hipnoterapeuta Integrativa');

    const createItemRes = await fetch(
      `${baseUrl}/api/admin/clients/${memberId}/action-plan`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
        body: JSON.stringify({
          ownerSide: 'member',
          itemType: 'case_study',
          title: 'Estudo de Caso: Primeiro Atendimento Aplicando o ELO',
          description: 'Descreva como estruturou a entrega e o retorno da cliente.',
        }),
      },
    );
    assert.equal(createItemRes.status, 201);
    const { item: createdItem } = (await createItemRes.json()) as { item: { id: string } };

    // 3. Member submits case study text & completes task
    const memberSubmit = await fetch(`${baseUrl}/api/member/action-plan/${createdItem.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: member.cookie },
      body: JSON.stringify({
        submissionText: 'Apliquei a escuta ativa e fechei pacote completo de 6 sessões.',
        status: 'completed',
      }),
    });
    assert.equal(memberSubmit.status, 200);
    const submittedData = (await memberSubmit.json()) as {
      item: { status: string; submission_text: string };
    };
    assert.equal(submittedData.item.status, 'completed');
    assert.ok(submittedData.item.submission_text.includes('fechei'));

    // 4. Admin records mentor feedback and verifies member sees it
    const feedbackRes = await fetch(
      `${baseUrl}/api/admin/clients/${memberId}/action-plan/${createdItem.id}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
        body: JSON.stringify({
          mentorFeedback: 'Excelente aplicação! Na próxima sessão vamos escalar esse estudo de caso.',
        }),
      },
    );
    assert.equal(feedbackRes.status, 200);

    const memberListRes = await fetch(`${baseUrl}/api/member/action-plan`, {
      headers: { Cookie: member.cookie },
    });
    assert.equal(memberListRes.status, 200);
    const memberList = (await memberListRes.json()) as {
      items: Array<{ id: string; mentor_feedback: string }>;
    };
    assert.equal(
      memberList.items.find((i) => i.id === createdItem.id)?.mentor_feedback,
      'Excelente aplicação! Na próxima sessão vamos escalar esse estudo de caso.',
    );
  } finally {
    server.close();
    await db.close();
  }
});

test('Security headers, SQL injection resilience, and route anti-IDOR isolation across new endpoints', async () => {
  const { db, server, baseUrl } = await startTestServer();
  try {
    const admin = await loginAs(baseUrl, env.adminEmail, env.adminInitialPassword, 'admin');
    const mariana = await loginAs(baseUrl, 'mariana@exemplo.com', 'Mentoria@2026', 'member');
    const beatriz = await loginAs(baseUrl, 'beatriz@exemplo.com', 'Mentoria@2026', 'member');
    const marianaId = (mariana.data as { user: { id: string } }).user.id;

    // 1. Security headers enforced
    const healthRes = await fetch(`${baseUrl}/api/public/health`);
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');

    // 2. Members cannot access Admin endpoints or Finance CSV
    const memberCsv = await fetch(`${baseUrl}/api/admin/finance/export.csv`, {
      headers: { Cookie: mariana.cookie },
    });
    assert.equal(memberCsv.status, 403);

    const unauthCsv = await fetch(`${baseUrl}/api/admin/finance/export.csv`);
    assert.equal(unauthCsv.status, 401);

    // 3. Member B cannot read or mutate Member A action plan items (anti-IDOR)
    const createRes = await fetch(`${baseUrl}/api/admin/clients/${marianaId}/action-plan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        ownerSide: 'member',
        itemType: 'task',
        title: 'Tarefa Privada Mariana',
      }),
    });
    assert.equal(createRes.status, 201);
    const { item } = (await createRes.json()) as { item: { id: string } };

    const beatrizMutate = await fetch(`${baseUrl}/api/member/action-plan/${item.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: beatriz.cookie },
      body: JSON.stringify({ status: 'completed', submissionText: 'Invasão IDOR' }),
    });
    assert.equal(beatrizMutate.status, 404);

    // 4. SQL injection attempt inside search query does not leak or break SQL
    const sqliRes = await fetch(
      `${baseUrl}/api/admin/finance/payments?search=${encodeURIComponent("' OR 1=1; DROP TABLE users;--")}`,
      { headers: { Cookie: admin.cookie } },
    );
    assert.equal(sqliRes.status, 200);
    const sqliBody = (await sqliRes.json()) as { payments: unknown[] };
    assert.equal(sqliBody.payments.length, 0);

    // 5. Storage usage endpoint tracks R2 free tier cleanly for admins
    const storageRes = await fetch(`${baseUrl}/api/admin/storage-usage`, {
      headers: { Cookie: admin.cookie },
    });
    assert.equal(storageRes.status, 200);
    const storageBody = (await storageRes.json()) as {
      freeTierLimitBytes: number;
      usedBytes: number;
      percentUsed: number;
    };
    assert.equal(storageBody.freeTierLimitBytes, 10 * 1024 * 1024 * 1024);
    assert.equal(typeof storageBody.usedBytes, 'number');
  } finally {
    server.close();
    await db.close();
  }
});

test('Modules support direct image/PDF/doc file uploads with protected anti-IDOR media delivery', async () => {
  const { db, server, baseUrl } = await startTestServer();
  try {
    const admin = await loginAs(baseUrl, env.adminEmail, env.adminInitialPassword, 'admin');
    const mariana = await loginAs(baseUrl, 'mariana@exemplo.com', 'Mentoria@2026', 'member');
    const beatriz = await loginAs(baseUrl, 'beatriz@exemplo.com', 'Mentoria@2026', 'member');
    const marianaId = (mariana.data as { user: { id: string } }).user.id;

    // 1. Validate Office/PDF/Image MIME types in presign
    const docxPresign = await fetch(`${baseUrl}/api/admin/uploads/presign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        scope: 'lesson-media',
        filename: 'apostila-modulo.docx',
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        fileSize: 2048,
      }),
    });
    assert.equal(docxPresign.status, 200);

    // 2. Create a catalog-hidden module (no productIds) and grant it ONLY to Mariana
    const modRes = await fetch(`${baseUrl}/api/admin/modules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        title: 'Módulo com Apostila PDF e Imagem',
        description: 'Materiais anexos ao módulo',
        status: 'published',
        productIds: [],
      }),
    });
    assert.equal(modRes.status, 201);
    const modData = (await modRes.json()) as { id: string };

    const grantRes = await fetch(`${baseUrl}/api/admin/clients/${marianaId}/overrides`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        accessMode: 'grant',
        moduleId: modData.id,
        reason: 'Liberação teste módulo',
      }),
    });
    assert.equal(grantRes.status, 201);
    const giftData = { moduleId: modData.id };

    // 3. Upload a real local file into protected storage and attach to the module
    const form = new FormData();
    form.append(
      'file',
      new Blob(['%PDF-1.4\n1 0 obj\n<<>>\nendobj\n'], { type: 'application/pdf' }),
      'mapa-posicionamento.pdf',
    );
    const upRes = await fetch(`${baseUrl}/api/admin/upload-lesson-media`, {
      method: 'POST',
      headers: { Cookie: admin.cookie },
      body: form,
    });
    assert.equal(upRes.status, 200);
    const upBody = (await upRes.json()) as {
      storageFilename: string;
      mimeType: string;
      fileSizeBytes: number;
    };

    const attachRes = await fetch(
      `${baseUrl}/api/admin/modules/${giftData.moduleId}/attachments`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
        body: JSON.stringify({
          title: 'mapa-posicionamento.pdf',
          storageFilename: upBody.storageFilename,
          mimeType: upBody.mimeType,
          fileSizeBytes: upBody.fileSizeBytes,
        }),
      },
    );
    assert.equal(attachRes.status, 201);
    const attachData = (await attachRes.json()) as {
      attachment: { id: string; url: string };
    };

    // 4. Mariana sees module attachment in /api/member/contents and can download it
    const mContentsRes = await fetch(`${baseUrl}/api/member/contents`, {
      headers: { Cookie: mariana.cookie },
    });
    assert.equal(mContentsRes.status, 200);
    const mContents = (await mContentsRes.json()) as {
      modules: Array<{ id: string; attachments?: Array<{ id: string; title: string; url: string }> }>;
    };
    const foundMod = mContents.modules.find((m) => m.id === giftData.moduleId);
    assert.ok(foundMod);
    assert.equal(foundMod.attachments?.length, 1);
    assert.equal(foundMod.attachments?.[0]?.title, 'mapa-posicionamento.pdf');

    const marianaFileRes = await fetch(`${baseUrl}${attachData.attachment.url}`, {
      headers: { Cookie: mariana.cookie },
    });
    assert.equal(marianaFileRes.status, 200);

    // 5. Beatriz cannot access Mariana's exclusive module file (anti-IDOR 403)
    const beatrizFileRes = await fetch(`${baseUrl}${attachData.attachment.url}`, {
      headers: { Cookie: beatriz.cookie },
    });
    assert.equal(beatrizFileRes.status, 403);
  } finally {
    server.close();
    await db.close();
  }
});

test('Combined percent+fixed coupons, expiry, payment-link coupon discount, concurrency lock, and single-use anti-fraud enforcement', async () => {
  const { db, server, baseUrl } = await startTestServer();
  const prevMpSecret = env.mercadoPagoWebhookSecret;
  env.mercadoPagoWebhookSecret = 'mp-coupon-security-secret';

  try {
    const admin = await loginAs(baseUrl, env.adminEmail, env.adminInitialPassword, 'admin');
    assert.equal(admin.res.status, 200);

    // 1. Create an expired coupon and verify checkout rejects it
    const expiredCreate = await fetch(`${baseUrl}/api/admin/coupons`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        code: 'EXPIROU2020',
        discountType: 'fixed',
        discountFixedCents: 5000,
        expiresAt: '2020-01-01T23:59:59.000Z',
      }),
    });
    assert.equal(expiredCreate.status, 201);

    const product = await db.get<{ id: string; price_cents: number }>(
      "SELECT id, price_cents FROM products WHERE status = 'active' LIMIT 1",
    );
    assert.ok(product);

    const expiredVal = await fetch(`${baseUrl}/api/public/coupons/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'EXPIROU2020', productId: product.id }),
    });
    assert.equal(expiredVal.status, 400);

    // 2. Create a combined % + fixed R$ coupon (10% + R$ 50,00 OFF), single-use globally & per user
    const futureIso = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const comboCreate = await fetch(`${baseUrl}/api/admin/coupons`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        code: 'COMBO1050',
        description: '10% + R$ 50 OFF exclusivo',
        campaignSource: 'Instagram',
        discountType: 'percent_and_fixed',
        discountPercent: 10,
        discountFixedCents: 5000,
        maxUses: 1,
        singleUsePerUser: true,
        expiresAt: futureIso,
      }),
    });
    assert.equal(comboCreate.status, 201);
    const comboCoupon = ((await comboCreate.json()) as {
      coupon: { discount_type: string; discount_percent: number; discount_fixed_cents: number; single_use_per_user: boolean };
    }).coupon;
    assert.equal(comboCoupon.discount_type, 'percent_and_fixed');
    assert.equal(comboCoupon.discount_percent, 10);
    assert.equal(comboCoupon.discount_fixed_cents, 5000);
    assert.equal(comboCoupon.single_use_per_user, true);

    // 3. Validate combined math against a custom Payment Link (R$ 1.000,00 -> -R$ 100 - R$ 50 = R$ 850,00)
    const linkCreate = await fetch(`${baseUrl}/api/admin/finance/payment-links`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        title: 'Sessão Avulsa Especial',
        amountCents: 100_000,
        allowPix: true,
        allowCard: true,
      }),
    });
    assert.equal(linkCreate.status, 201);
    const linkSlug = ((await linkCreate.json()) as { paymentLink: { slug: string } }).paymentLink.slug;

    const linkVal = await fetch(`${baseUrl}/api/public/coupons/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'COMBO1050', paymentLinkSlug: linkSlug }),
    });
    assert.equal(linkVal.status, 200);
    const linkValJson = (await linkVal.json()) as {
      coupon: { discountCents: number; finalAmountCents: number; discountType: string };
    };
    assert.equal(linkValJson.coupon.discountType, 'percent_and_fixed');
    assert.equal(linkValJson.coupon.discountCents, 15_000);
    assert.equal(linkValJson.coupon.finalAmountCents, 85_000);

    // 4. Concurrency lock test: two different users race for maxUses=1 coupon simultaneously -> only 1 wins!
    const beatriz = await loginAs(baseUrl, 'beatriz@exemplo.com', 'Mentoria@2026', 'member');
    const mariana = await loginAs(baseUrl, 'mariana@exemplo.com', 'Mentoria@2026', 'member');

    const [r1, r2] = await Promise.all([
      fetch(`${baseUrl}/api/checkout/payment-links/${linkSlug}/initiate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentMethod: 'pix',
          couponCode: 'COMBO1050',
          customer: {
            fullName: 'Beatriz Pagadora',
            cpf: '52998224725',
            email: 'beatriz@exemplo.com',
          },
        }),
      }),
      fetch(`${baseUrl}/api/checkout/payment-links/${linkSlug}/initiate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: mariana.cookie },
        body: JSON.stringify({
          paymentMethod: 'pix',
          couponCode: 'COMBO1050',
          customer: {
            fullName: 'Mariana Competidora',
            cpf: '11144477735',
            email: 'mariana@exemplo.com',
          },
        }),
      }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 400]);

    const winnerRes = r1.status === 201 ? r1 : r2;
    const winnerBody = (await winnerRes.json()) as {
      payment: { id: string; providerPaymentId: string; amountCents: number; discountCents: number; couponCode: string };
    };
    assert.equal(winnerBody.payment.couponCode, 'COMBO1050');
    assert.equal(winnerBody.payment.amountCents, 85_000);
    assert.equal(winnerBody.payment.discountCents, 15_000);

    // 5. Approve winner's payment via webhook -> coupon marked redeemed and used_count = 1
    const ts = String(Math.floor(Date.now() / 1000));
    const reqId = 'combo-wh-1';
    const v1 = crypto
      .createHmac('sha256', env.mercadoPagoWebhookSecret)
      .update(`id:${winnerBody.payment.providerPaymentId};request-id:${reqId};ts:${ts};`)
      .digest('hex');

    const wh = await fetch(`${baseUrl}/api/webhooks/mercadopago`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-request-id': reqId,
        'x-signature': `ts=${ts},v1=${v1}`,
      },
      body: JSON.stringify({
        type: 'payment',
        data: { id: winnerBody.payment.providerPaymentId, status: 'approved' },
      }),
    });
    assert.equal(wh.status, 200);

    // 6. Raise maxUses to 10, keep singleUsePerUser=true -> winner STILL cannot reuse same coupon even via alt email with same CPF!
    const patchMax = await fetch(`${baseUrl}/api/admin/coupons/${(await db.get<{ id: string }>("SELECT id FROM coupons WHERE code = 'COMBO1050'"))!.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ maxUses: 10 }),
    });
    assert.equal(patchMax.status, 200);

    const winnerEmail = r1.status === 201 ? 'beatriz@exemplo.com' : 'mariana@exemplo.com';
    const winnerCpf = r1.status === 201 ? '52998224725' : '11144477735';
    const reuseSameUser = await fetch(`${baseUrl}/api/checkout/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: r1.status === 201 ? beatriz.cookie : mariana.cookie },
      body: JSON.stringify({
        productId: product.id,
        paymentMethod: 'pix',
        couponCode: 'COMBO1050',
      }),
    });
    assert.equal(reuseSameUser.status, 400);

    const reuseViaAltEmailSameCpf = await fetch(`${baseUrl}/api/checkout/payment-links/${linkSlug}/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        paymentMethod: 'pix',
        couponCode: 'COMBO1050',
        customer: {
          fullName: 'Outra Conta Mesmo CPF',
          cpf: winnerCpf,
          email: `alt+${winnerEmail}`,
        },
      }),
    });
    assert.equal(reuseViaAltEmailSameCpf.status, 400);

    // Meanwhile another untouched customer CAN still use it once maxUses was raised to 10
    const thirdUserCookie = r1.status === 201 ? mariana.cookie : beatriz.cookie;
    const validOtherUser = await fetch(`${baseUrl}/api/checkout/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: thirdUserCookie },
      body: JSON.stringify({
        productId: product.id,
        paymentMethod: 'pix',
        couponCode: 'COMBO1050',
      }),
    });
    assert.equal(validOtherUser.status, 201);
  } finally {
    env.mercadoPagoWebhookSecret = prevMpSecret;
    server.close();
    await db.close();
  }
});

test('Payment link never opens a session for an existing account, but the payer can still follow the order', async () => {
  const { db, server, baseUrl } = await startTestServer();
  try {
    const admin = await loginAs(baseUrl, env.adminEmail, env.adminInitialPassword, 'admin');
    const linkRes = await fetch(`${baseUrl}/api/admin/finance/payment-links`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({ title: 'Link Seguro', amountCents: 10_000 }),
    });
    const { paymentLink } = (await linkRes.json()) as { paymentLink: { slug: string } };
    const initiate = async (customer: Record<string, string>, cookie = '') => {
      const res = await fetch(`${baseUrl}/api/checkout/payment-links/${paymentLink.slug}/initiate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ paymentMethod: 'pix', customer }),
      });
      assert.equal(res.status, 201);
      const { payment } = (await res.json()) as { payment: { id: string; checkoutToken: string } };
      return { cookie: (res.headers.get('set-cookie') ?? '').split(';')[0], payment };
    };

    await db.run("UPDATE users SET cpf = '11144477735' WHERE email = 'mariana@exemplo.com'");
    const byEmail = await initiate({
      fullName: 'Outra Pessoa',
      cpf: '52998224725',
      email: 'mariana@exemplo.com',
    });
    const byCpf = await initiate({ fullName: 'Outra Pessoa', cpf: '11144477735' });
    assert.equal(byEmail.cookie, '');
    assert.equal(byCpf.cookie, '');

    const status = (id: string, token: string) =>
      fetch(`${baseUrl}/api/checkout/status/${id}`, { headers: { 'x-checkout-token': token } });
    const card = (id: string, token: string) =>
      fetch(`${baseUrl}/api/checkout/mercadopago-card`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-checkout-token': token },
        body: JSON.stringify({ paymentId: id, token: 'card-token-1', paymentMethodId: 'visa' }),
      });
    assert.equal((await status(byEmail.payment.id, byEmail.payment.checkoutToken)).status, 200);
    assert.equal((await status(byEmail.payment.id, byCpf.payment.checkoutToken)).status, 401);
    assert.equal((await status(byEmail.payment.id, '')).status, 401);
    assert.equal((await card(byEmail.payment.id, byCpf.payment.checkoutToken)).status, 401);
    await db.run("UPDATE payments SET status = 'approved' WHERE id = ?", byEmail.payment.id);
    assert.equal((await card(byEmail.payment.id, byEmail.payment.checkoutToken)).status, 200);

    // Brand-new payer gets a session; a stranger's pre-created session dies when the real payer returns
    const newcomer = { fullName: 'Pessoa Nova', cpf: '39053344705', email: 'nova@exemplo.com' };
    const first = await initiate(newcomer);
    assert.ok(first.cookie.includes('cim_member_session='));
    const ownStatus = () =>
      fetch(`${baseUrl}/api/checkout/status/${first.payment.id}`, { headers: { Cookie: first.cookie } });
    await initiate(newcomer, first.cookie);
    assert.equal((await ownStatus()).status, 200);
    await initiate(newcomer);
    assert.equal((await ownStatus()).status, 401);
  } finally {
    server.close();
    await db.close();
  }
});

test('Mercado Pago outages, disputes and declined attempts never revoke paid access nor lose an approval', async () => {
  const { db, server, baseUrl } = await startTestServer();
  const prevToken = env.mercadoPagoAccessToken;
  const prevSecret = env.mercadoPagoWebhookSecret;
  const prevFetch = globalThis.fetch;
  env.mercadoPagoAccessToken = 'TEST-token';
  env.mercadoPagoWebhookSecret = 'mp-resilience-secret';
  let paymentId = '';
  let httpStatus = 200;
  let mpStatus = 'approved';

  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const urlStr = String(url);
    if (!urlStr.startsWith('https://api.mercadopago.com/')) return prevFetch(url, init);
    if (init?.method === 'POST') return Response.json({ id: 5001, status: 'pending' });
    if (httpStatus !== 200) return new Response('{}', { status: httpStatus });
    return Response.json({
      id: Number(urlStr.split('/').pop()),
      status: mpStatus,
      external_reference: paymentId,
    });
  }) as typeof fetch;

  let seq = 0;
  const notify = async (mpId = '5001', eventId = `evt-${(seq += 1)}`) => {
    const v1 = crypto
      .createHmac('sha256', env.mercadoPagoWebhookSecret)
      .update(`id:${mpId};request-id:r;ts:1;`)
      .digest('hex');
    const res = await prevFetch(`${baseUrl}/api/webhooks/mercadopago?data.id=${mpId}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-signature': `ts=1,v1=${v1}`,
        'x-request-id': 'r',
      },
      body: JSON.stringify({ id: eventId, type: 'payment', data: { id: mpId } }),
    });
    return res.status;
  };
  const state = async () => {
    const pay = await db.get<{ status: string }>('SELECT status FROM payments WHERE id = ?', paymentId);
    const enr = await db.all<{ status: string }>(
      'SELECT status FROM enrollments WHERE payment_id = ?',
      paymentId,
    );
    return [pay?.status, ...enr.map((e) => e.status)].join('/');
  };

  try {
    const product = await db.get<{ id: string }>("SELECT id FROM products WHERE status = 'active' LIMIT 1");
    const res = await prevFetch(`${baseUrl}/api/checkout/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productId: product!.id,
        paymentMethod: 'pix',
        gateway: 'mercadopago',
        customer: {
          fullName: 'Aluna Pagante',
          email: 'pagante@exemplo.com',
          cpf: '52998224725',
          phone: '11999999999',
          password: 'SenhaSegura!99',
          lgpdConsent: true,
        },
      }),
    });
    paymentId = ((await res.json()) as { payment: { id: string } }).payment.id;

    // Outage on the first notice: asks for a resend, and the resend unlocks access
    httpStatus = 500;
    assert.equal(await notify('5001', 'first'), 503);
    assert.equal(await state(), 'pending');
    httpStatus = 404;
    assert.equal(await notify('5001', 'first'), 503);
    assert.equal(await notify('777'), 200); // unknown payment (e.g. dashboard test) is acknowledged
    httpStatus = 200;
    assert.equal(await notify('5001', 'first'), 200);
    assert.equal(await state(), 'approved/active');

    // Outage, dispute under review and another declined attempt keep paid access
    httpStatus = 500;
    assert.equal(await notify(), 503);
    httpStatus = 200;
    mpStatus = 'in_mediation';
    await notify();
    mpStatus = 'rejected';
    await notify('5002');
    assert.equal(await state(), 'approved/active');

    // A real refund still revokes, and a late approval cannot undo it
    mpStatus = 'refunded';
    await notify();
    assert.equal(await state(), 'refunded/revoked');
    mpStatus = 'approved';
    await notify();
    assert.equal(await state(), 'refunded/revoked');
  } finally {
    globalThis.fetch = prevFetch;
    env.mercadoPagoAccessToken = prevToken;
    env.mercadoPagoWebhookSecret = prevSecret;
    server.close();
    await db.close();
  }
});

test('Promotional price: original price is shown publicly but only the promotional price is charged', async () => {
  const { db, server, baseUrl } = await startTestServer();
  try {
    const admin = await loginAs(baseUrl, env.adminEmail, env.adminInitialPassword, 'admin');
    const save = (body: Record<string, unknown>, id = '') =>
      fetch(`${baseUrl}/api/admin/products${id ? `/${id}` : ''}`, {
        method: id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
        body: JSON.stringify({ name: 'Pacote Promo', slug: 'promo', description: 'Teste', ...body }),
      });
    const publicPrices = async () => {
      const res = await fetch(`${baseUrl}/api/public/products/promo`);
      const { product } = (await res.json()) as {
        product: { price_cents: number; original_price_cents: number | null };
      };
      return [product.price_cents, product.original_price_cents];
    };

    assert.equal((await save({ priceCents: 160_000, originalPriceCents: 160_000 })).status, 400);
    const created = await save({ priceCents: 160_000, originalPriceCents: 200_000 });
    assert.equal(created.status, 201);
    const { id } = (await created.json()) as { id: string };
    assert.deepEqual(await publicPrices(), [160_000, 200_000]);

    const mariana = await loginAs(baseUrl, 'mariana@exemplo.com', 'Mentoria@2026', 'member');
    const checkout = await fetch(`${baseUrl}/api/checkout/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: mariana.cookie },
      body: JSON.stringify({ productId: id, paymentMethod: 'pix' }),
    });
    const { payment } = (await checkout.json()) as { payment: { amountCents: number } };
    assert.equal(payment.amountCents, 160_000);

    // Ending the promotion clears the struck-through price
    assert.equal((await save({ priceCents: 200_000, originalPriceCents: null }, id)).status, 200);
    assert.deepEqual(await publicPrices(), [200_000, null]);
  } finally {
    server.close();
    await db.close();
  }
});

test('Admin deletes modules for good: lessons go along and defaults are not recreated on restart', async () => {
  const { db, server, baseUrl } = await startTestServer();
  try {
    await ensureStandardOnboardingCurriculum(db); // server start
    const admin = await loginAs(baseUrl, env.adminEmail, env.adminInitialPassword, 'admin');
    const del = (id: string) =>
      fetch(`${baseUrl}/api/admin/modules/${id}`, { method: 'DELETE', headers: { Cookie: admin.cookie } });
    const modules = await db.all<{ id: string }>('SELECT id FROM modules');
    assert.ok(modules.length > 0);
    for (const m of modules) assert.equal((await del(m.id)).status, 200);
    assert.equal((await del(modules[0].id)).status, 404);

    await ensureStandardOnboardingCurriculum(db); // next server start
    assert.equal((await db.all('SELECT id FROM modules')).length, 0);
    assert.equal((await db.all('SELECT id FROM lessons')).length, 0);
  } finally {
    server.close();
    await db.close();
  }
});

test('Fresh database still receives the standard onboarding modules', async () => {
  const db = await createDatabase(':memory:');
  await ensureStandardOnboardingCurriculum(db);
  assert.equal((await db.all('SELECT id FROM modules')).length, 2);
  await db.close();
});

test('Clearing test payments keeps real gateway charges, client accounts and granted access', async () => {
  const { db, server, baseUrl } = await startTestServer();
  try {
    const admin = await loginAs(baseUrl, env.adminEmail, env.adminInitialPassword, 'admin');
    const headers = { 'Content-Type': 'application/json', Cookie: admin.cookie };
    const user = await db.get<{ id: string }>("SELECT id FROM users WHERE email = 'mariana@exemplo.com'");
    const product = await db.get<{ id: string }>('SELECT id FROM products LIMIT 1');
    await db.run('DELETE FROM payments');
    const old = '2026-01-01T00:00:00.000Z';
    const rows: Array<[string, string, string, string, string]> = [
      ['manual', 'manual', 'approved', 'manual-1', old],
      ['test', 'mercadopago', 'approved', 'pending-mercadopago-1', old],
      ['unpaid', 'mercadopago', 'canceled', '111', old],
      ['real', 'mercadopago', 'approved', '222', old],
      ['live', 'mercadopago', 'pending', '333', new Date().toISOString()],
    ];
    for (const [id, gateway, status, providerId, at] of rows) {
      await db.run(
        `INSERT INTO payments (id, user_id, product_id, amount_cents, currency, gateway, payment_method,
           provider_payment_id, status, notes, created_at, updated_at)
         VALUES (?, ?, ?, 1000, 'BRL', ?, 'pix', ?, ?, '', ?, ?)`,
        id, user!.id, product!.id, gateway, providerId, status, at, at,
      );
    }
    await db.run("UPDATE enrollments SET payment_id = 'manual' WHERE user_id = ?", user!.id);
    const counts = async () => [
      (await db.all('SELECT id FROM users')).length,
      (await db.all("SELECT id FROM enrollments WHERE status = 'active'")).length,
    ];
    const before = await counts();

    const mariana = await loginAs(baseUrl, 'mariana@exemplo.com', 'Mentoria@2026', 'member');
    const denied = await fetch(`${baseUrl}/api/admin/finance/clear-payments`, {
      method: 'POST',
      headers: { ...headers, Cookie: mariana.cookie },
      body: JSON.stringify({ paymentIds: ['manual'] }),
    });
    assert.equal(denied.status, 403);

    const preview = (await (
      await fetch(`${baseUrl}/api/admin/finance/clearable-payments`, { headers })
    ).json()) as { payments: Array<{ id: string }>; keptCount: number };
    assert.deepEqual(preview.payments.map((p) => p.id).sort(), ['manual', 'test', 'unpaid']);
    assert.equal(preview.keptCount, 2);

    // Even when asked explicitly, real charges survive
    const res = await fetch(`${baseUrl}/api/admin/finance/clear-payments`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ paymentIds: rows.map((r) => r[0]) }),
    });
    assert.equal(((await res.json()) as { deleted: number }).deleted, 3);
    const left = await db.all<{ id: string }>('SELECT id FROM payments ORDER BY id');
    assert.deepEqual(left.map((p) => p.id), ['live', 'real']);
    assert.deepEqual(await counts(), before);
  } finally {
    server.close();
    await db.close();
  }
});

test('Package order: one-time setup puts Novo Ciclo first, new packages go last and admin can reorder', async () => {
  const { db, server, baseUrl } = await startTestServer();
  try {
    // Both real packages carry "Novo ciclo"; a database already on version 1 must be corrected too
    await db.run("UPDATE products SET name = 'Sessão Online - Novo ciclo', sort_order = 1 WHERE featured = 1");
    await db.run("UPDATE products SET name = 'Mentoria Elo - Novo ciclo', sort_order = 2 WHERE featured = 0 AND id != 'custom-link-avulso'");
    for (const version of [0, 1]) {
      await db.run("UPDATE products SET sort_order = CASE WHEN name LIKE 'Mentoria%' THEN 2 ELSE 1 END WHERE id != 'custom-link-avulso'");
      await db.run('UPDATE platform_settings SET products_order_ready = ?', version);
      await initializeSchema(db);
      const first = await db.get<{ name: string }>('SELECT name FROM products ORDER BY sort_order LIMIT 1');
      assert.equal(first?.name, 'Mentoria Elo - Novo ciclo');
    }
    const names = async () => {
      const res = await fetch(`${baseUrl}/api/public/products`);
      return ((await res.json()) as { products: Array<{ id: string; name: string }> }).products;
    };
    assert.deepEqual((await names()).map((p) => p.name), ['Mentoria Elo - Novo ciclo', 'Sessão Online - Novo ciclo']);

    const admin = await loginAs(baseUrl, env.adminEmail, env.adminInitialPassword, 'admin');
    const headers = { 'Content-Type': 'application/json', Cookie: admin.cookie };
    await fetch(`${baseUrl}/api/admin/products`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Pacote Extra', description: 'Extra', priceCents: 1000, featured: true }),
    });
    const list = await names();
    assert.equal(list[2].name, 'Pacote Extra');
    const reorder = await fetch(`${baseUrl}/api/admin/products/reorder`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ orderedIds: [list[2].id, list[0].id, list[1].id] }),
    });
    assert.equal(reorder.status, 200);
    await initializeSchema(db); // later releases keep the admin's order
    assert.deepEqual((await names()).map((p) => p.name), ['Pacote Extra', 'Mentoria Elo - Novo ciclo', 'Sessão Online - Novo ciclo']);

    const cached = await fetch(`${baseUrl}/api/public/products?cached=1`);
    assert.match(cached.headers.get('cache-control') ?? '', /s-maxage=60/);
    assert.equal(cached.headers.get('set-cookie'), null);
  } finally {
    server.close();
    await db.close();
  }
});

test('Admin can delete a paid gateway payment, a subscription and clear notifications keeping the audit trail', async () => {
  const { db, server, baseUrl } = await startTestServer();
  try {
    const admin = await loginAs(baseUrl, env.adminEmail, env.adminInitialPassword, 'admin');
    const headers = { 'Content-Type': 'application/json', Cookie: admin.cookie };
    const call = (method: string, path: string) =>
      fetch(`${baseUrl}/api/admin${path}`, { method, headers, body: method === 'POST' ? '{}' : undefined });
    const enrollment = await db.get<{ id: string; user_id: string; product_id: string }>(
      "SELECT id, user_id, product_id FROM enrollments WHERE status = 'active' LIMIT 1",
    );
    for (const [id, status, providerId] of [['paid', 'approved', '222'], ['live', 'pending', '333']]) {
      await db.run(
        `INSERT INTO payments (id, user_id, product_id, amount_cents, currency, gateway, payment_method,
           provider_payment_id, status, notes, created_at, updated_at)
         VALUES (?, ?, ?, 1000, 'BRL', 'mercadopago', 'pix', ?, ?, '', ?, ?)`,
        id, enrollment!.user_id, enrollment!.product_id, providerId, status,
        new Date().toISOString(), new Date().toISOString(),
      );
    }
    assert.equal((await call('DELETE', '/finance/payments/live')).status, 409); // may still be paid
    const removed = await call('DELETE', '/finance/payments/paid');
    assert.equal(removed.status, 200);
    const { backup } = (await removed.json()) as { backup: { payment: { provider_payment_id: string } } };
    assert.equal(backup.payment.provider_payment_id, '222');
    assert.equal((await call('DELETE', '/finance/payments/paid')).status, 404);

    assert.equal((await call('DELETE', `/subscriptions/${enrollment!.id}`)).status, 200);
    assert.equal(await db.get('SELECT id FROM enrollments WHERE id = ?', enrollment!.id), undefined);
    assert.ok(await db.get('SELECT id FROM users WHERE id = ?', enrollment!.user_id));

    const auditBefore = (await db.all('SELECT id FROM audit_logs')).length;
    assert.ok(auditBefore > 0);
    assert.equal((await call('POST', '/notifications/clear')).status, 200);
    const list = (await (await call('GET', '/notifications')).json()) as {
      notifications: unknown[];
      unreadCount: number;
    };
    assert.deepEqual([list.notifications.length, list.unreadCount], [0, 0]);
    assert.equal((await db.all('SELECT id FROM audit_logs')).length, auditBefore);
  } finally {
    server.close();
    await db.close();
  }
});

test('Coming-soon module shows its title to members but keeps lessons and files locked until released', async () => {
  const { db, server, baseUrl } = await startTestServer();
  try {
    const admin = await loginAs(baseUrl, env.adminEmail, env.adminInitialPassword, 'admin');
    const headers = { 'Content-Type': 'application/json', Cookie: admin.cookie };
    const send = async (method: string, path: string, body: unknown) => {
      const res = await fetch(`${baseUrl}/api/admin${path}`, { method, headers, body: JSON.stringify(body) });
      assert.ok(res.ok, `${method} ${path} -> ${res.status}`);
      return (await res.json()) as { id: string; attachment?: { url: string } };
    };
    const productIds = (await db.all<{ id: string }>("SELECT id FROM products WHERE id != 'custom-link-avulso'")).map((p) => p.id);
    const base = { title: 'Módulo 3 — Avançado', productIds };
    const { id } = await send('POST', '/modules', { ...base, status: 'draft', comingSoon: true });
    const lesson = await send('POST', '/lessons', {
      moduleId: id, title: 'Aula por link', contentType: 'video', mediaUrl: 'https://youtu.be/dQw4w9WgXcQ', status: 'published',
    });
    const file = await send('POST', `/modules/${id}/attachments`, {
      title: 'Apostila', storageFilename: 'x.pdf', mimeType: 'application/pdf',
    });

    const mariana = await loginAs(baseUrl, 'mariana@exemplo.com', 'Mentoria@2026', 'member');
    const get = (path: string) => fetch(`${baseUrl}${path}`, { headers: { Cookie: mariana.cookie } });
    const seen = async () => {
      const data = (await (await get('/api/member/contents')).json()) as {
        modules: Array<{ id: string; comingSoon: boolean; lessons: unknown[]; attachments: unknown[] }>;
        summary: { totalLessons: number };
      };
      return { mod: data.modules.find((m) => m.id === id), total: data.summary.totalLessons };
    };

    const before = await seen();
    assert.equal(before.mod?.comingSoon, true);
    assert.deepEqual([before.mod?.lessons.length, before.mod?.attachments.length], [0, 0]);
    assert.equal((await get(`/api/member/lessons/${lesson.id}`)).status, 403);
    assert.equal((await get(file.attachment!.url)).status, 403);

    await send('PUT', `/modules/${id}`, { ...base, status: 'published', comingSoon: false });
    const after = await seen();
    assert.equal(after.mod?.comingSoon, false);
    assert.equal(after.mod?.lessons.length, 1);
    assert.equal(after.total, before.total + 1);
    const opened = (await (await get(`/api/member/lessons/${lesson.id}`)).json()) as { lesson: { mediaUrl: string } };
    assert.equal(opened.lesson.mediaUrl, 'https://youtu.be/dQw4w9WgXcQ');
  } finally {
    server.close();
    await db.close();
  }
});

test('Documents attached to a lesson show inside it, not in the module files, and respect access', async () => {
  const { db, server, baseUrl } = await startTestServer();
  try {
    const admin = await loginAs(baseUrl, env.adminEmail, env.adminInitialPassword, 'admin');
    const headers = { 'Content-Type': 'application/json', Cookie: admin.cookie };
    const lesson = await db.get<{ id: string; module_id: string }>(
      "SELECT l.id, l.module_id FROM lessons l JOIN modules m ON m.id = l.module_id WHERE l.status = 'published' ORDER BY m.sort_order LIMIT 1",
    );
    const attach = (lessonId: string) =>
      fetch(`${baseUrl}/api/admin/modules/${lesson!.module_id}/attachments`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ title: 'Guia.pdf', storageFilename: 'g.pdf', mimeType: 'application/pdf', lessonId }),
      });
    assert.equal((await attach('outra-aula')).status, 404);
    assert.equal((await attach(lesson!.id)).status, 201);

    const mariana = await loginAs(baseUrl, 'mariana@exemplo.com', 'Mentoria@2026', 'member');
    const beatriz = await loginAs(baseUrl, 'beatriz@exemplo.com', 'Mentoria@2026', 'member');
    const get = (path: string, cookie: string) => fetch(`${baseUrl}${path}`, { headers: { Cookie: cookie } });
    const opened = (await (await get(`/api/member/lessons/${lesson!.id}`, mariana.cookie)).json()) as {
      materials: Array<{ title: string; url: string }>;
    };
    assert.deepEqual(opened.materials.map((m) => m.title), ['Guia.pdf']);
    assert.notEqual((await get(opened.materials[0].url, mariana.cookie)).status, 403);
    assert.equal((await get(opened.materials[0].url, beatriz.cookie)).status, 403);
    const contents = (await (await get('/api/member/contents', mariana.cookie)).json()) as {
      modules: Array<{ attachments: unknown[] }>;
    };
    assert.ok(contents.modules.every((m) => m.attachments.length === 0));

    await fetch(`${baseUrl}/api/admin/lessons/${lesson!.id}`, { method: 'DELETE', headers });
    assert.equal((await db.all('SELECT id FROM module_attachments')).length, 0);
  } finally {
    server.close();
    await db.close();
  }
});

test('Card checkout: declined card can be retried and a payment under review is never charged twice', async () => {
  const { db, server, baseUrl } = await startTestServer();
  const prevToken = env.mercadoPagoAccessToken;
  const prevFetch = globalThis.fetch;
  env.mercadoPagoAccessToken = 'TEST-token';
  const charges: Array<{ id: number; status: string; external_reference: string; transaction_amount: number }> = [];
  let nextStatus = 'rejected';
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (!u.startsWith('https://api.mercadopago.com/')) return prevFetch(url, init);
    if (u.endsWith('/checkout/preferences')) return Response.json({ id: '1-pref', init_point: 'https://mp/x' });
    if (init?.method === 'POST') {
      const charge = { ...JSON.parse(String(init.body)), id: 9000 + charges.length, status: nextStatus, status_detail: 'cc_rejected_insufficient_amount' };
      charges.push(charge);
      return Response.json(charge, { status: 201 });
    }
    if (u.includes('/search')) {
      return Response.json({ results: charges.filter((c) => u.includes(c.external_reference)).slice(-1) });
    }
    const found = charges.find((c) => u.endsWith(`/${c.id}`));
    return found ? Response.json(found) : new Response('{}', { status: 404 });
  }) as typeof fetch;

  try {
    const mariana = await loginAs(baseUrl, 'mariana@exemplo.com', 'Mentoria@2026', 'member');
    const headers = { 'Content-Type': 'application/json', Cookie: mariana.cookie };
    const product = await db.get<{ id: string }>("SELECT id FROM products WHERE status = 'active' LIMIT 1");
    const post = async (path: string, body: unknown) => {
      const res = await prevFetch(`${baseUrl}/api/checkout${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
      return { code: res.status, body: (await res.json()) as any };
    };
    const start = () => post('/initiate', { productId: product!.id, paymentMethod: 'credit_card', gateway: 'mercadopago' });
    const pay = (paymentId: string, extra = {}) =>
      post('/mercadopago-card', { paymentId, token: `tok-${charges.length}-abcdef`, paymentMethodId: 'visa', installments: 1, ...extra });
    const status = async (id: string) =>
      (await (await prevFetch(`${baseUrl}/api/checkout/status/${id}`, { headers })).json()) as any;

    // Declined: the order stays open and another card is approved
    const first = (await start()).body.payment;
    const wrongTotal = await pay(first.id, { expectedAmountCents: first.amountCents + 1 });
    assert.equal(wrongTotal.code, 409);
    assert.equal(charges.length, 0);
    const declined = await pay(first.id, { expectedAmountCents: first.amountCents });
    assert.equal(declined.body.status, 'refused');
    assert.equal(declined.body.statusDetail, 'cc_rejected_insufficient_amount');
    assert.equal((await status(first.id)).payment.status, 'pending');
    nextStatus = 'approved';
    assert.equal((await pay(first.id)).body.accessUnlocked, true);
    assert.equal(charges.length, 2);

    // Under review: no second charge, no new order, no expiry
    nextStatus = 'in_process';
    const second = (await start()).body.payment;
    assert.equal((await pay(second.id)).body.status, 'pending');
    assert.equal((await pay(second.id)).code, 409);
    assert.equal((await start()).code, 409);
    assert.equal(charges.length, 3);
    await db.run('UPDATE payments SET created_at = ? WHERE id = ?', new Date(Date.now() - 3_600_000).toISOString(), second.id);
    const reviewing = await status(second.id);
    assert.deepEqual([reviewing.payment.status, reviewing.underReview], ['pending', true]);

    // Review refused: released for another card. Review approved: access is granted by itself
    await db.run('UPDATE payments SET created_at = ? WHERE id = ?', new Date().toISOString(), second.id);
    charges[2].status = 'rejected';
    const released = await status(second.id);
    assert.deepEqual([released.payment.status, released.underReview], ['pending', false]);
    assert.equal((await pay(second.id)).body.status, 'pending');
    charges[3].status = 'approved';
    assert.equal((await status(second.id)).accessUnlocked, true);
    assert.equal(charges.length, 4);
  } finally {
    globalThis.fetch = prevFetch;
    env.mercadoPagoAccessToken = prevToken;
    server.close();
    await db.close();
  }
});

test('Certificate progress tells clients with an active plan apart from the others', async () => {
  const { db, server, baseUrl } = await startTestServer();
  try {
    const admin = await loginAs(baseUrl, env.adminEmail, env.adminInitialPassword, 'admin');
    const active = async () => {
      const res = await fetch(`${baseUrl}/api/admin/certificates`, { headers: { Cookie: admin.cookie } });
      const { clients } = (await res.json()) as { clients: Array<{ email: string; hasActivePlan: boolean }> };
      return Object.fromEntries(clients.map((c) => [c.email, c.hasActivePlan]));
    };
    const before = await active();
    assert.equal(before['mariana@exemplo.com'], true);
    assert.equal(before['beatriz@exemplo.com'], false);
    await db.run("UPDATE enrollments SET expires_at = '2020-01-01T00:00:00.000Z'");
    assert.equal((await active())['mariana@exemplo.com'], false);
  } finally {
    server.close();
    await db.close();
  }
});

test('New-sales feed announces only approved gateway payments since the last check, to admins only', async () => {
  const { db, server, baseUrl } = await startTestServer();
  try {
    const admin = await loginAs(baseUrl, env.adminEmail, env.adminInitialPassword, 'admin');
    const mariana = await loginAs(baseUrl, 'mariana@exemplo.com', 'Mentoria@2026', 'member');
    const url = `${baseUrl}/api/admin/finance/new-sales?since=${encodeURIComponent(new Date().toISOString())}`;
    assert.equal((await fetch(url, { headers: { Cookie: mariana.cookie } })).status, 403);
    const user = await db.get<{ id: string }>("SELECT id FROM users WHERE email = 'mariana@exemplo.com'");
    const product = await db.get<{ id: string }>('SELECT id FROM products LIMIT 1');
    await db.run('DELETE FROM payments');
    const now = new Date().toISOString();
    for (const [id, gateway, status, paidAt] of [
      ['sale', 'mercadopago', 'approved', now],
      ['old', 'mercadopago', 'approved', '2026-01-01T00:00:00.000Z'],
      ['typed', 'manual', 'approved', now],
      ['waiting', 'mercadopago', 'pending', null],
    ]) {
      await db.run(
        `INSERT INTO payments (id, user_id, product_id, amount_cents, currency, gateway, payment_method,
           provider_payment_id, status, notes, paid_at, created_at, updated_at)
         VALUES (?, ?, ?, 1000, 'BRL', ?, 'pix', ?, ?, '', ?, ?, ?)`,
        id, user!.id, product!.id, gateway, `p-${id}`, status, paidAt, now, now,
      );
    }
    const feed = (await (await fetch(url, { headers: { Cookie: admin.cookie } })).json()) as {
      sales: Array<{ id: string; clientName: string }>;
    };
    assert.deepEqual(feed.sales.map((s) => [s.id, s.clientName]), [['sale', 'Mariana Costa']]);
  } finally {
    server.close();
    await db.close();
  }
});

test('Card issuer rejected by Mercado Pago falls back to the next one and keeps the reason for the admin', async () => {
  const { db, server, baseUrl } = await startTestServer();
  const prevToken = env.mercadoPagoAccessToken;
  const prevFetch = globalThis.fetch;
  env.mercadoPagoAccessToken = 'TEST-token';
  const tried: Array<number | undefined> = [];
  const keys = new Set<string>();
  let accepts: number | undefined | null = 25;
  let problem = 'The sent BIN is being attempted to use with an invalid issuer';
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (!u.startsWith('https://api.mercadopago.com/')) return prevFetch(url, init);
    if (u.endsWith('/checkout/preferences')) return Response.json({ id: '1-pref' });
    if (init?.method !== 'POST') return Response.json({ results: [] });
    const { issuer_id } = JSON.parse(String(init.body)) as { issuer_id?: number };
    tried.push(issuer_id);
    keys.add((init.headers as Record<string, string>)['X-Idempotency-Key']);
    if (accepts !== null && issuer_id === accepts) return Response.json({ id: 777, status: 'approved' }, { status: 201 });
    return Response.json({ message: 'bad', cause: [{ code: 10111, description: problem }] }, { status: 400 });
  }) as typeof fetch;
  try {
    const mariana = await loginAs(baseUrl, 'mariana@exemplo.com', 'Mentoria@2026', 'member');
    const product = await db.get<{ id: string }>("SELECT id FROM products WHERE status = 'active' LIMIT 1");
    const post = async (path: string, body: unknown) => {
      const res = await prevFetch(`${baseUrl}/api/checkout${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: mariana.cookie },
        body: JSON.stringify(body),
      });
      return { code: res.status, body: (await res.json()) as any };
    };
    const { payment } = (await post('/initiate', { productId: product!.id, paymentMethod: 'credit_card', gateway: 'mercadopago' })).body;
    const pay = () =>
      post('/mercadopago-card', { paymentId: payment.id, token: 'tok-abcdefgh', paymentMethodId: 'elo', issuerIds: ['99', '25'], installments: 1 });

    accepts = null;
    const failed = await pay();
    assert.equal(failed.code, 422);
    assert.doesNotMatch(failed.body.error, /BIN/);
    assert.match(failed.body.error, /outro cartão de crédito/);
    assert.deepEqual(tried, [99, 25, undefined]);
    assert.equal(keys.size, 3);
    const row = await db.get<{ notes: string; status: string }>('SELECT notes, status FROM payments WHERE id = ?', payment.id);
    assert.match(row!.notes, /elo.*10111: The sent BIN/);
    assert.equal(row!.status, 'pending');

    // Unrelated problems are not retried
    tried.length = 0;
    problem = 'Invalid security code';
    await pay();
    assert.equal(tried.length, 1);

    tried.length = 0;
    problem = 'invalid issuer';
    accepts = 25;
    assert.equal((await pay()).body.status, 'approved');
    assert.deepEqual(tried, [99, 25]);
  } finally {
    globalThis.fetch = prevFetch;
    env.mercadoPagoAccessToken = prevToken;
    server.close();
    await db.close();
  }
});

test('Debit card: single payment with bank confirmation, released when the confirmation expires', async () => {
  const { db, server, baseUrl } = await startTestServer();
  const prevToken = env.mercadoPagoAccessToken;
  const prevFetch = globalThis.fetch;
  env.mercadoPagoAccessToken = 'TEST-token';
  let sent: any = null;
  let mpStatus = 'pending';
  let nextId = 600;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (!u.startsWith('https://api.mercadopago.com/')) return prevFetch(url, init);
    if (u.endsWith('/checkout/preferences')) return Response.json({ id: '1-pref' });
    if (init?.method === 'POST') {
      sent = JSON.parse(String(init.body));
      return Response.json(
        {
          id: (nextId += 1),
          status: 'pending',
          status_detail: 'pending_challenge',
          three_ds_info: { external_resource_url: 'https://banco.example/acs', creq: 'abc' },
        },
        { status: 201 },
      );
    }
    if (u.endsWith('/v1/payment_methods')) {
      return Response.json([
        { id: 'visa', name: 'Visa', status: 'active', payment_type_id: 'credit_card' },
        { id: 'debelo', name: 'Elo Débito', status: 'active', payment_type_id: 'debit_card' },
        { id: 'debvisa', name: 'Visa Débito', status: 'testing', payment_type_id: 'debit_card' },
      ]);
    }
    if (u.includes('/search')) return Response.json({ results: [] });
    return Response.json({ id: nextId, status: mpStatus, external_reference: sent?.external_reference });
  }) as typeof fetch;
  try {
    const mariana = await loginAs(baseUrl, 'mariana@exemplo.com', 'Mentoria@2026', 'member');
    const product = await db.get<{ id: string }>("SELECT id FROM products WHERE status = 'active' LIMIT 1");
    const headers = { 'Content-Type': 'application/json', Cookie: mariana.cookie };
    const post = async (path: string, body: unknown) => {
      const res = await prevFetch(`${baseUrl}/api/checkout${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
      return { code: res.status, body: (await res.json()) as any };
    };
    const { payment } = (await post('/initiate', { productId: product!.id, paymentMethod: 'credit_card', gateway: 'mercadopago' })).body;
    const status = async () =>
      (await (await prevFetch(`${baseUrl}/api/checkout/status/${payment.id}`, { headers })).json()) as any;
    const pay = (installments: number) =>
      post('/mercadopago-card', { paymentId: payment.id, token: 'tok-abcdefgh', paymentMethodId: 'debelo', debit: true, installments });

    const debit = await prevFetch(`${baseUrl}/api/checkout/debit-methods`);
    assert.deepEqual(await debit.json(), { methods: [{ id: 'debelo', name: 'Elo Débito' }] });
    assert.equal((await pay(2)).code, 400);
    const started = await pay(1);
    assert.deepEqual(started.body.challenge, { url: 'https://banco.example/acs', creq: 'abc' });
    assert.equal(sent.three_d_secure_mode, 'optional');
    assert.equal(sent.payment_method_id, 'debelo');
    assert.equal((await status()).underReview, true);

    mpStatus = 'cancelled';
    const expired = await status();
    assert.deepEqual([expired.payment.status, expired.underReview], ['pending', false]);

    mpStatus = 'pending';
    assert.equal((await pay(1)).code, 200);
    mpStatus = 'approved';
    assert.equal((await status()).accessUnlocked, true);
  } finally {
    globalThis.fetch = prevFetch;
    env.mercadoPagoAccessToken = prevToken;
    server.close();
    await db.close();
  }
});

test('Video lessons expose a preview image in the member contents list', async () => {
  assert.equal(youtubeThumbnailUrl('https://vimeo.com/123456'), null);
  assert.equal(youtubeThumbnailUrl(''), null);
  for (const link of [
    'https://youtu.be/abcDEF12345?si=x',
    'https://www.youtube.com/watch?v=abcDEF12345',
    'youtube.com/shorts/abcDEF12345',
  ]) {
    assert.equal(youtubeThumbnailUrl(link), 'https://i.ytimg.com/vi/abcDEF12345/hqdefault.jpg');
  }

  const { db, server, baseUrl } = await startTestServer();
  try {
    const { cookie } = await loginAs(baseUrl, 'mariana@exemplo.com', 'Mentoria@2026', 'member');
    const welcomeThumbnail = async () => {
      const res = await fetch(`${baseUrl}/api/member/contents`, { headers: { Cookie: cookie } });
      const data = (await res.json()) as {
        modules: Array<{ lessons: Array<{ contentType: string; thumbnailUrl: string | null }> }>;
      };
      return data.modules.flatMap((m) => m.lessons).find((l) => l.contentType === 'video')!.thumbnailUrl;
    };

    // Without a video of its own, the welcome lesson previews the platform intro video
    await db.run("UPDATE lessons SET media_url = '', cover_image_url = NULL WHERE content_type = 'video'");
    await db.run("UPDATE platform_settings SET intro_video_url = 'https://youtu.be/introVid001' WHERE id = 1");
    assert.equal(await welcomeThumbnail(), 'https://i.ytimg.com/vi/introVid001/hqdefault.jpg');

    await db.run("UPDATE lessons SET media_url = 'https://youtu.be/ownVideo001' WHERE content_type = 'video'");
    assert.equal(await welcomeThumbnail(), 'https://i.ytimg.com/vi/ownVideo001/hqdefault.jpg');

    // A cover chosen in the admin wins
    await db.run("UPDATE lessons SET cover_image_url = '/capa.jpg' WHERE content_type = 'video'");
    assert.equal(await welcomeThumbnail(), '/capa.jpg');
  } finally {
    server.close();
  }
});

test('Reordering lessons in the admin changes the order members see', async () => {
  const { db, server, baseUrl } = await startTestServer();
  try {
    const admin = await loginAs(baseUrl, env.adminEmail, env.adminInitialPassword, 'admin');
    const member = await loginAs(baseUrl, 'mariana@exemplo.com', 'Mentoria@2026', 'member');
    const memberOrder = async () => {
      const res = await fetch(`${baseUrl}/api/member/contents`, { headers: { Cookie: member.cookie } });
      const data = (await res.json()) as { modules: Array<{ id: string; lessons: Array<{ id: string }> }> };
      return { moduleId: data.modules[0].id, ids: data.modules[0].lessons.map((l) => l.id) };
    };

    const { moduleId } = await memberOrder();
    for (const title of ['Vídeo 2', 'Vídeo 3']) {
      const created = await fetch(`${baseUrl}/api/admin/lessons`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
        body: JSON.stringify({ moduleId, title, contentType: 'video', status: 'published' }),
      });
      assert.equal(created.status, 201);
    }

    const [first, second, third] = (await memberOrder()).ids;
    const orderedIds = [third, first, second];
    const reorder = (cookie: string) =>
      fetch(`${baseUrl}/api/admin/lessons/reorder`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ orderedIds }),
      });

    assert.equal((await reorder(member.cookie)).status, 403);
    assert.equal((await reorder(admin.cookie)).status, 200);
    assert.deepEqual((await memberOrder()).ids, orderedIds);
  } finally {
    server.close();
  }
});

test('Approved purchase e-mails the buyer once through Resend, and mail failures keep the sale', async () => {
  const { db, server, baseUrl } = await startTestServer();
  const realFetch = globalThis.fetch;
  const previousKey = env.resendApiKey;
  const sent: Array<{ body: Record<string, any>; headers: Record<string, string> }> = [];
  let resendStatus = 200;
  env.resendApiKey = 're_test';
  globalThis.fetch = (async (url: any, init?: any) => {
    if (!String(url).startsWith('https://api.resend.com/')) return realFetch(url, init);
    sent.push({ body: JSON.parse(init.body), headers: init.headers });
    return new Response('{}', { status: resendStatus });
  }) as typeof fetch;

  try {
    const user = (await db.get<{ id: string }>("SELECT id FROM users WHERE email = 'beatriz@exemplo.com'"))!;
    const product = (await db.get<{ id: string; name: string }>(
      "SELECT id, name FROM products WHERE id != 'custom-link-avulso' LIMIT 1",
    ))!;
    const addPayment = async (id: string, linkId: string | null, productId = product.id) => {
      const now = new Date().toISOString();
      await db.run(
        `INSERT INTO payments (id, user_id, product_id, amount_cents, gateway, payment_method, status, installments, payment_link_id, created_at, updated_at)
         VALUES (?, ?, ?, 49790, 'mercadopago', 'credit_card', 'pending', 3, ?, ?, ?)`,
        id, user.id, productId, linkId, now, now,
      );
    };
    const approve = (paymentId: string) =>
      applyPaymentStatusTransition({ db, paymentId, targetStatus: 'approved' });

    await addPayment('mailpay1-x', null);
    await approve('mailpay1-x');
    await approve('mailpay1-x');
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0].body.to, ['beatriz@exemplo.com']);
    assert.equal(sent[0].headers['Idempotency-Key'], 'purchase-approved-mailpay1-x');
    for (const part of [product.name, 'R$ 497,90', 'Cartão em 3x', '/membros/login', 'https://wa.me/']) {
      assert.ok(sent[0].body.text.includes(part), part);
    }
    assert.ok(!sent[0].body.text.includes('/redefinir-senha'));
    assert.ok(sent[0].body.html.includes('/brand/email-topo.jpg'));

    // Bought through a payment link: the buyer never chose a password, so the e-mail lets them create one
    await addPayment('mailpay2-x', 'link-1');
    await approve('mailpay2-x');
    const token = /redefinir-senha\?token=([\w-]+)/.exec(sent[1].body.text)![1];
    const reset = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, password: 'NovaSenha@2026' }),
    });
    assert.equal(reset.status, 200);
    assert.equal((await loginAs(baseUrl, 'beatriz@exemplo.com', 'NovaSenha@2026', 'member')).res.status, 200);

    // Standalone charge: payment confirmation only
    await addPayment('mailpay3-x', 'link-1', 'custom-link-avulso');
    await approve('mailpay3-x');
    assert.ok(!sent[2].body.text.includes('/membros/login'));

    // Admin sample: same e-mail, marked as a test, without recording a sale
    const paymentsBefore = await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM payments');
    const admin = await loginAs(baseUrl, env.adminEmail, env.adminInitialPassword, 'admin');
    const member = await loginAs(baseUrl, 'mariana@exemplo.com', 'Mentoria@2026', 'member');
    const sendSample = (cookie: string, email: string) =>
      fetch(`${baseUrl}/api/admin/settings/test-purchase-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ email }),
      });
    assert.equal((await sendSample(member.cookie, 'teste@exemplo.com')).status, 403);
    assert.equal((await sendSample(admin.cookie, 'invalido')).status, 400);
    assert.equal(sent.length, 3);
    assert.equal((await sendSample(admin.cookie, 'teste@exemplo.com')).status, 200);
    const sample = sent.pop()!;
    assert.deepEqual(sample.body.to, ['teste@exemplo.com']);
    assert.ok(sample.body.subject.startsWith('[Teste]'));
    assert.deepEqual(await db.get('SELECT COUNT(*) AS n FROM payments'), paymentsBefore);

    // Resend down: retried once, sale still approved, failure visible in the audit log
    resendStatus = 500;
    await addPayment('mailpay4-x', null);
    assert.equal((await approve('mailpay4-x')).ok, true);
    assert.equal(sent.length, 5);
    assert.equal(
      (await db.get<{ status: string }>("SELECT status FROM payments WHERE id = 'mailpay4-x'"))!.status,
      'approved',
    );
    assert.ok(
      await db.get("SELECT id FROM audit_logs WHERE action = 'email.purchase_approved_failed' AND entity_id = 'mailpay4-x'"),
    );
  } finally {
    globalThis.fetch = realFetch;
    env.resendApiKey = previousKey;
    server.close();
  }

  const { html } = buildPurchaseEmail({
    customerName: '<b>Ana</b>', customerEmail: 'ana@exemplo.com', productName: 'A & B', amountCents: 100,
    paymentMethod: 'pix', installments: 1, paidAt: new Date().toISOString(), orderCode: 'X',
    accessUrl: null, accessExpiresAt: null, setPasswordUrl: null, whatsappUrl: null,
    headerImageUrl: 'https://exemplo.com/brand/email-topo.jpg',
  });
  assert.ok(!html.includes('<b>Ana') && html.includes('A &amp; B'));
});
