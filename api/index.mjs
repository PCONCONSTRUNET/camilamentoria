import path from 'node:path';
import { ensureDatabaseReady, getDb } from '../server/dist/db/connection.js';
import { createApp } from '../server/dist/app.js';

let appPromise = null;

function getExpressApp() {
  if (!appPromise) {
    appPromise = (async () => {
      await ensureDatabaseReady();
      return createApp(getDb, {
        clientDistDir: path.resolve(process.cwd(), 'client/dist'),
      });
    })();
  }
  return appPromise;
}

export default async function handler(req, res) {
  try {
    const app = await getExpressApp();
    return app(req, res);
  } catch (err) {
    appPromise = null;
    console.error('[VERCEL HANDLER ERROR]', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Erro interno do servidor.' });
    }
  }
}
