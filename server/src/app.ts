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
import { createCronRouter } from './routes/cron.js';

export function isAdminSpaPath(pathname: string): boolean {
  return pathname === '/studio-elo-7k9m' || pathname.startsWith('/studio-elo-7k9m/');
}

export function buildAdminHtmlVariant(html: string): string {
  return html
    .replace(
      /<link\s+rel=["']manifest["']\s+href=["']\/manifest\.webmanifest["']\s*\/?>/i,
      '<link rel="manifest" href="/admin-manifest.webmanifest" />',
    )
    .replace(
      /<meta\s+name=["']application-name["']\s+content=["'][^"']*["']\s*\/?>/i,
      '<meta name="application-name" content="ELO Admin" />',
    )
    .replace(
      /<meta\s+name=["']apple-mobile-web-app-title["']\s+content=["'][^"']*["']\s*\/?>/i,
      '<meta name="apple-mobile-web-app-title" content="ELO Admin" />',
    )
    .replace(/<title>[^<]*<\/title>/i, '<title>Admin — Mentoria ELO</title>');
}

export function createApp(getDb: () => DbClient, options?: { clientDistDir?: string }) {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      frameguard: { action: 'sameorigin' },
      hsts: env.isProd ? { maxAge: 31536000, includeSubDomains: true } : false,
    }),
  );

  const allowedProdOrigins = new Set<string>([env.appUrl, 'https://camilamentoriaelo.vercel.app']);
  try {
    const parsedAppUrl = new URL(env.appUrl);
    const altHost = parsedAppUrl.hostname.startsWith('www.')
      ? parsedAppUrl.hostname.slice(4)
      : `www.${parsedAppUrl.hostname}`;
    allowedProdOrigins.add(`${parsedAppUrl.protocol}//${altHost}`);
  } catch {
    // ignore malformed APP_URL
  }

  app.use(
    cors({
      origin: env.isProd
        ? Array.from(allowedProdOrigins)
        : [env.appUrl, 'http://localhost:5173', 'http://127.0.0.1:5173'],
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

  const distDir = options?.clientDistDir ?? env.clientDistDir;
  const clientIndex = path.join(distDir, 'index.html');
  const hasClientDist = fs.existsSync(clientIndex);
  if (hasClientDist) {
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (
            filePath.endsWith('.webmanifest') ||
            filePath.endsWith('sw.js') ||
            filePath.endsWith('OneSignalSDKWorker.js')
          ) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      }),
    );
  }

  app.use(attachAuthMiddleware(getDb));

  // API routes
  app.use('/api/public', createPublicRouter(getDb));
  app.use('/api/auth', createAuthRouter(getDb));
  app.use('/api/checkout', createCheckoutRouter(getDb));
  app.use('/api/webhooks', createWebhooksRouter(getDb));
  app.use('/api/cron', createCronRouter(getDb));
  app.use('/api/media', createMediaRouter(getDb));
  app.use('/api/member', createMemberRouter(getDb));
  app.use('/api/admin', createAdminRouter(getDb));
  app.use('/api/integrations/google', createGoogleCallbackRouter(getDb));
  app.use('/api/integrations/mercadopago', createMercadoPagoCallbackRouter(getDb));

  // Serve built client SPA fallback when available (production / preview)
  if (hasClientDist) {
    const rawHtml = fs.readFileSync(clientIndex, 'utf8');
    const adminHtml = buildAdminHtmlVariant(rawHtml);

    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) {
        next();
        return;
      }
      res.setHeader('Cache-Control', 'no-cache');
      if (isAdminSpaPath(req.path)) {
        res.type('html').send(adminHtml);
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
