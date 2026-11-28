import { Router } from 'express';
import type { DbClient } from '../../db/connection.js';
import { requireAdmin } from '../../middleware/auth.js';
import { createAdminOverviewRouter } from './overview.js';
import { createAdminClientsRouter } from './clients.js';
import { createAdminCatalogRouter } from './catalog.js';
import { createAdminMentorshipsRouter } from './mentorships.js';
import { createAdminFinanceRouter } from './finance.js';
import { createAdminSettingsRouter } from './settings.js';
import { createAdminCertificatesRouter } from './certificates.js';
import { createAdminRefundsRouter } from './refunds.js';

export function createAdminRouter(getDb: () => DbClient): Router {
  const router = Router();
  router.use(requireAdmin);

  router.use(createAdminOverviewRouter(getDb));
  router.use(createAdminClientsRouter(getDb));
  router.use(createAdminCatalogRouter(getDb));
  router.use(createAdminMentorshipsRouter(getDb));
  router.use(createAdminFinanceRouter(getDb));
  router.use(createAdminRefundsRouter(getDb));
  router.use(createAdminSettingsRouter(getDb));
  router.use(createAdminCertificatesRouter(getDb));

  return router;
}
