import fs from 'node:fs';
import path from 'node:path';
import { backup, type DatabaseSync } from 'node:sqlite';
import { env } from '../config/env.js';

export async function createDatabaseBackup(
  db: DatabaseSync,
  backupsDir = env.backupsDir,
): Promise<{ filename: string; fullPath: string; sizeBytes: number; createdAt: string }> {
  fs.mkdirSync(backupsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `camila-mentoria-backup-${stamp}.db`;
  const fullPath = path.join(backupsDir, filename);
  await backup(db, fullPath);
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
    .filter((f) => f.endsWith('.db'))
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
