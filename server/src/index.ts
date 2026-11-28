import { env } from './config/env.js';
import { ensureDatabaseReady, getDb } from './db/connection.js';
import { seedDevelopmentData } from './db/seed.js';
import { createApp } from './app.js';
import { runReminderSweep } from './services/notifications/NotificationService.js';

async function bootstrap() {
  const db = await ensureDatabaseReady();

  if (!env.isProd) {
    await seedDevelopmentData(db);
  }

  const app = createApp(getDb);

  const reminderTimer = setInterval(() => {
    void runReminderSweep(getDb()).catch((err) => {
      console.error('[REMINDER SWEEP ERROR]', err);
    });
  }, 60_000);
  reminderTimer.unref();

  app.listen(env.port, () => {
    console.log(
      `[Camila Integrativa API] rodando em http://localhost:${env.port} (${env.nodeEnv} | db=${db.kind}) | Fuso: ${env.timezone}`,
    );
  });
}

bootstrap().catch((err) => {
  console.error('Falha ao iniciar o servidor:', err);
  process.exit(1);
});
