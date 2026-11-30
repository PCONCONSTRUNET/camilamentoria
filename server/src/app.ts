import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import type { DbClient } from './db/connection.js';
import { env } from './config/env.js';
import { attachAuthMiddleware } from './middleware/auth.js';
import { createAuthRouter } from './routes/auth.js';
import { createPublicRouter } from './routes/public.js';
import { createCheckoutRouter } from './routes/checkout.js';
import { createWebhooksRouter } from './routes/webhooks.js';
import { createMediaRouter } from './routes/media.js';
import { createMemberRouter } from './routes/member.js';
import { createAdminRouter } from './routes/admin/index.js';
import { createGoogleCallbackRouter } from './routes/googleCallback.js';
import { createMercadoPagoCallbackRouter } from './routes/mercadoPagoCallback.js';

export function createApp(getDb: () => DbClient) {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  app.use(
    cors({
      origin: env.isProd ? env.appUrl : [env.appUrl, 'http://localhost:5173', 'http://127.0.0.1:5173'],
      credentials: true,
    }),
  );

  app.use(
    express.json({
      limit: '2mb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: Buffer }).rawBody = buf;
      },
    }),
  );
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());

  // Public static assets & client bundle do not need DB session lookup
  const publicUploads = path.join(env.uploadsDir, 'public');
  fs.mkdirSync(publicUploads, { recursive: true });
  app.use('/uploads/public', express.static(publicUploads));

  const clientIndex = path.join(env.clientDistDir, 'index.html');
  if (fs.existsSync(clientIndex)) {
    app.use(express.static(env.clientDistDir));
  }

  app.use(attachAuthMiddleware(getDb));

  // API routes
  app.use('/api/public', createPublicRouter(getDb));
  app.use('/api/auth', createAuthRouter(getDb));
  app.use('/api/checkout', createCheckoutRouter(getDb));
  app.use('/api/webhooks', createWebhooksRouter(getDb));
  app.use('/api/media', createMediaRouter(getDb));
  app.use('/api/member', createMemberRouter(getDb));
  app.use('/api/admin', createAdminRouter(getDb));
  app.use('/api/integrations/google', createGoogleCallbackRouter(getDb));
  app.use('/api/integrations/mercadopago', createMercadoPagoCallbackRouter(getDb));

  // Serve built client SPA fallback when available (production / preview)
  if (fs.existsSync(clientIndex)) {
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) {
        next();
        return;
      }
      res.sendFile(clientIndex);
    });
  }

  // Centralized error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : 'Erro interno do servidor.';
    const status = (err as { status?: number })?.status ?? 500;
    if (env.nodeEnv !== 'test') {
      console.error('[API ERROR]', err);
    }
    res.status(status).json({ error: message });
  });

  return app;
}
