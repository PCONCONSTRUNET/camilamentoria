import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { env } from '../config/env.js';
import { initializeSchema } from './schema.js';
import { syncGatewayConfigsFromDb } from '../services/payments/PaymentService.js';
import { hashPassword, newId } from '../utils/crypto.js';
import { nowIso } from '../utils/timezone.js';

let singletonDb: DatabaseSync | null = null;

export function createDatabase(dbPath: string): DatabaseSync {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  initializeSchema(db);
  syncGatewayConfigsFromDb(db);
  return db;
}

export function getDb(): DatabaseSync {
  if (!singletonDb) {
    singletonDb = createDatabase(env.databasePath);
  }
  return singletonDb;
}

export function setDbForTesting(db: DatabaseSync): void {
  singletonDb = db;
}

/** Run callback inside an immediate SQLite transaction for atomic consistency. */
export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback error if already aborted
    }
    throw err;
  }
}

/**
 * Ensure the sole private admin account exists (idempotent bootstrap).
 * Never exposes public admin signup.
 */
export async function ensureAdminAccount(db: DatabaseSync): Promise<void> {
  const existingAdmin = db
    .prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1")
    .get() as { id: string } | undefined;

  if (existingAdmin) return;

  const passwordHash = await hashPassword(env.adminInitialPassword);
  const now = nowIso();
  db.prepare(
    `INSERT INTO users (id, role, full_name, email, phone, password_hash, status, lgpd_consent_at, created_at, updated_at)
     VALUES (?, 'admin', ?, ?, '', ?, 'active', ?, ?, ?)`,
  ).run(newId(), env.adminName, env.adminEmail, passwordHash, now, now, now);
}
