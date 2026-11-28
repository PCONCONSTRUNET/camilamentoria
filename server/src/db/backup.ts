import fs from 'node:fs';
import path from 'node:path';
import type { DbClient } from './connection.js';
import { env } from '../config/env.js';

const BACKUP_TABLES = [
  'users',
  'platform_settings',
  'products',
  'categories',
  'modules',
  'product_modules',
  'lessons',
  'payments',
  'enrollments',
  'user_content_overrides',
  'lesson_progress',
  'mentorships',
  'group_mentorships',
  'group_mentorship_products',
  'group_mentorship_members',
  'certificates',
  'announcements',
  'notifications',
  'audit_logs',
];

export async function createDatabaseBackup(
  db: DbClient,
  backupsDir = env.backupsDir,
): Promise<{ filename: string; fullPath: string; sizeBytes: number; createdAt: string }> {
  fs.mkdirSync(backupsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `camila-mentoria-backup-${stamp}.json`;
  const fullPath = path.join(backupsDir, filename);

  const snapshot: Record<string, unknown[]> = {};
  for (const table of BACKUP_TABLES) {
    snapshot[table] = await db.all(`SELECT * FROM ${table}`);
  }

  fs.writeFileSync(
    fullPath,
    JSON.stringify({ exportedAt: new Date().toISOString(), driver: db.kind, tables: snapshot }, null, 2),
    'utf8',
  );
  const stats = fs.statSync(fullPath);
  return {
    filename,
    fullPath,
    sizeBytes: stats.size,
    createdAt: new Date().toISOString(),
  };
}

export function listDatabaseBackups(backupsDir = env.backupsDir): Array<{
  filename: string;
  sizeBytes: number;
  createdAt: string;
}> {
  if (!fs.existsSync(backupsDir)) return [];
  return fs
    .readdirSync(backupsDir)
    .filter((f) => f.endsWith('.json') || f.endsWith('.db'))
    .map((filename) => {
      const stat = fs.statSync(path.join(backupsDir, filename));
      return {
        filename,
        sizeBytes: stat.size,
        createdAt: stat.mtime.toISOString(),
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
