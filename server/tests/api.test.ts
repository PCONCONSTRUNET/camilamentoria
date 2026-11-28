import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createDatabase, ensureAdminAccount } from '../src/db/connection.js';
import { seedDevelopmentData } from '../src/db/seed.js';
import { createApp } from '../src/app.js';
import { createDatabaseBackup } from '../src/db/backup.js';
import { GoogleCalendarMeetProvider } from '../src/services/conference/GoogleCalendarMeetProvider.js';
import { runReminderSweep } from '../src/services/notifications/NotificationService.js';
import { parseSaoPauloDateTime } from '../src/utils/timezone.js';
import { env } from '../src/config/env.js';

async function startTestServer() {
  const db = createDatabase(':memory:');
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
    db.close();
  }
});

test('Timezone America/Sao_Paulo, scheduling conflict detection, and no fake Meet links', async () => {
  const { db, server, baseUrl } = await startTestServer();
  try {
    const parsed = parseSaoPauloDateTime('2026-12-10', '14:30', 60);
    assert.equal(parsed.startsAtSpIso, '2026-12-10T14:30:00-03:00');
    assert.equal(parsed.endsAtSpIso, '2026-12-10T15:30:00-03:00');

    const admin = await loginAs(baseUrl, env.adminEmail, env.adminInitialPassword, 'admin');
    const clientsRes = await fetch(`${baseUrl}/api/admin/clients`, {
      headers: { Cookie: admin.cookie },
    });
    const { clients } = (await clientsRes.json()) as { clients: Array<{ id: string }> };
    const clientA = clients[0].id;
    const clientB = clients[1].id;

    // Schedule mentorship 1
    const m1Res = await fetch(`${baseUrl}/api/admin/mentorships`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        userId: clientA,
        title: 'Sessão 1 — Clareza',
        date: '2026-12-15',
        time: '10:00',
        durationMinutes: 60,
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

    // Overlapping schedule at 10:30 must fail with 409 Conflict
    const conflictRes = await fetch(`${baseUrl}/api/admin/mentorships`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: admin.cookie },
      body: JSON.stringify({
        userId: clientB,
        title: 'Sessão Conflitante',
        date: '2026-12-15',
        time: '10:30',
        durationMinutes: 45,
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
        durationMinutes: 90,
        status: 'published',
        memberIds: [clientA],
        useGoogleMeet: false,
      }),
    });
    assert.equal(gmRes.status, 201);

    // Reminder sweep sends notification once and deduplicates
    const targetClient = db.prepare('SELECT email FROM users WHERE id = ?').get(clientA) as {
      email: string;
    };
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
    const sentFirst = runReminderSweep(db, simNow);
    const sentSecond = runReminderSweep(db, simNow);
    assert.equal(sentFirst, 1);
    assert.equal(sentSecond, 0);
  } finally {
    server.close();
    db.close();
  }
});

test('Google Calendar Meet state machine (pending -> success + token refresh)', async () => {
  const db = createDatabase(':memory:');
  await ensureAdminAccount(db);
  const admin = db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get() as { id: string };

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
  assert.equal(provider.getConnectionStatus().googleEmail, 'camila@gmail.com');

  const created = await provider.createConference({
    summary: 'Sessão Teste',
    startsAtIso: '2026-12-20T14:00:00.000Z',
    endsAtIso: '2026-12-20T15:00:00.000Z',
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
  db.close();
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
    db.close();
  }
});
