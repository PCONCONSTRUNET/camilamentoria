import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Pool, types as pgTypes, type PoolClient } from 'pg';
import { env } from '../config/env.js';
import { initializeSchema, readSchemaVersion, writeSchemaVersion } from './schema.js';
import { ensureStandardOnboardingCurriculum } from './seed.js';
import { syncGatewayConfigsFromDb } from '../services/payments/PaymentService.js';
import { hashPassword, newId } from '../utils/crypto.js';
import { nowIso } from '../utils/timezone.js';

// Parse Postgres BIGINT (OID 20, e.g. COUNT(*), SUM(int)) as JS numbers cleanly
pgTypes.setTypeParser(20, (val: string) => Number(val));

export interface DbQueryResult {
  changes: number;
}

export interface DbExecutor {
  get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | undefined>;
  all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]>;
  run(sql: string, ...params: unknown[]): Promise<DbQueryResult>;
  exec(sql: string): Promise<void>;
}

export interface DbClient extends DbExecutor {
  readonly kind: 'postgres' | 'sqlite';
  transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/**
 * Converts SQLite-style `?` parameter placeholders outside quoted string literals
 * to PostgreSQL `$1, $2, ...` positional parameters.
 */
export function convertQuestionPlaceholders(sql: string): string {
  let out = '';
  let paramIndex = 1;
  let inSingle = false;
  let inDouble = false;

  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    if (ch === "'" && !inDouble) {
      if (inSingle && sql[i + 1] === "'") {
        out += "''";
        i += 1;
        continue;
      }
      inSingle = !inSingle;
      out += ch;
    } else if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      out += ch;
    } else if (ch === '?' && !inSingle && !inDouble) {
      out += `$${paramIndex}`;
      paramIndex += 1;
    } else {
      out += ch;
    }
  }
  return out;
}

function makePgExecutor(queryable: Pool | PoolClient): DbExecutor {
  return {
    async get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | undefined> {
      const res = await queryable.query(convertQuestionPlaceholders(sql), params);
      return (res.rows[0] as T | undefined) ?? undefined;
    },
    async all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]> {
      const res = await queryable.query(convertQuestionPlaceholders(sql), params);
      return res.rows as T[];
    },
    async run(sql: string, ...params: unknown[]): Promise<DbQueryResult> {
      const res = await queryable.query(convertQuestionPlaceholders(sql), params);
      return { changes: res.rowCount ?? 0 };
    },
    async exec(sql: string): Promise<void> {
      await queryable.query(sql);
    },
  };
}

export function createPostgresClient(connectionString: string): DbClient {
  const needsSsl = !connectionString.includes('sslmode=disable');
  // In serverless production, prefer Supabase Transaction Pooler (6543) over Session Pooler (5432)
  const effectiveUrl =
    env.isProd && connectionString.includes('pooler.supabase.com:5432/')
      ? connectionString.replace('pooler.supabase.com:5432/', 'pooler.supabase.com:6543/')
      : connectionString;
  const pool = new Pool({
    connectionString: effectiveUrl,
    ssl: needsSsl ? { rejectUnauthorized: false } : false,
    max: env.isProd ? 3 : 5,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 15_000,
    allowExitOnIdle: true,
  });

  const base = makePgExecutor(pool);
  return {
    kind: 'postgres',
    ...base,
    async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const tx = makePgExecutor(client);
        const result = await fn(tx);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // Ignore rollback failure
        }
        throw err;
      } finally {
        client.release();
      }
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
}

export function createSqliteClient(dbPath: string): DbClient {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const rawDb = new DatabaseSync(dbPath);

  const executor: DbExecutor = {
    async get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | undefined> {
      return rawDb.prepare(sql).get(...(params as never[])) as T | undefined;
    },
    async all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]> {
      return rawDb.prepare(sql).all(...(params as never[])) as T[];
    },
    async run(sql: string, ...params: unknown[]): Promise<DbQueryResult> {
      const res = rawDb.prepare(sql).run(...(params as never[]));
      return { changes: Number(res.changes ?? 0) };
    },
    async exec(sql: string): Promise<void> {
      rawDb.exec(sql);
    },
  };

  return {
    kind: 'sqlite',
    ...executor,
    async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
      rawDb.exec('BEGIN IMMEDIATE');
      try {
        const result = await fn(executor);
        rawDb.exec('COMMIT');
        return result;
      } catch (err) {
        try {
          rawDb.exec('ROLLBACK');
        } catch {
          // Ignore rollback failure
        }
        throw err;
      }
    },
    async close(): Promise<void> {
      rawDb.close();
    },
  };
}

let singletonDb: DbClient | null = null;
let readyPromise: Promise<DbClient> | null = null;

export async function createDatabase(target?: string): Promise<DbClient> {
  const effectiveTarget = target ?? (env.databaseUrl || env.databasePath);
  const isPostgres =
    effectiveTarget.startsWith('postgres://') || effectiveTarget.startsWith('postgresql://');

  const db = isPostgres
    ? createPostgresClient(effectiveTarget)
    : createSqliteClient(effectiveTarget);

  await initializeSchema(db);
  await syncGatewayConfigsFromDb(db);
  return db;
}

export function getDb(): DbClient {
  if (!singletonDb) {
    const effectiveTarget = env.databaseUrl || env.databasePath;
    const isPostgres =
      effectiveTarget.startsWith('postgres://') || effectiveTarget.startsWith('postgresql://');
    singletonDb = isPostgres
      ? createPostgresClient(effectiveTarget)
      : createSqliteClient(effectiveTarget);
  }
  return singletonDb;
}

export async function ensureDatabaseReady(): Promise<DbClient> {
  if (!readyPromise) {
    readyPromise = (async () => {
      const db = getDb();
      // Migrations take dozens of round trips. On serverless every cold start would repeat them while
      // a visitor waits, so run them only once per deployed release.
      const release = (process.env.VERCEL_GIT_COMMIT_SHA ?? '').trim();
      if (!release || (await readSchemaVersion(db)) !== release) {
        await initializeSchema(db);
        await ensureAdminAccount(db);
        await ensureStandardOnboardingCurriculum(db);
        if (release) await writeSchemaVersion(db, release);
      }
      await syncGatewayConfigsFromDb(db);
      return db;
    })().catch((err) => {
      readyPromise = null;
      throw err;
    });
  }
  return readyPromise;
}

export function setDbForTesting(db: DbClient): void {
  singletonDb = db;
  readyPromise = Promise.resolve(db);
}

/** Run callback inside a database transaction for atomic consistency. */
export async function withTransaction<T>(
  db: DbClient,
  fn: (tx: DbExecutor) => Promise<T>,
): Promise<T> {
  return db.transaction(fn);
}

/**
 * Ensure the sole private admin account exists (idempotent bootstrap).
 * Never exposes public admin signup.
 */
export async function ensureAdminAccount(db: DbClient): Promise<void> {
  const existingAdmin = await db.get<{ id: string }>(
    "SELECT id FROM users WHERE role = 'admin' LIMIT 1",
  );

  if (existingAdmin) return;

  const passwordHash = await hashPassword(env.adminInitialPassword);
  const now = nowIso();
  await db.run(
    `INSERT INTO users (id, role, full_name, email, phone, password_hash, status, lgpd_consent_at, created_at, updated_at)
     VALUES (?, 'admin', ?, ?, '', ?, 'active', ?, ?, ?)
     ON CONFLICT (email) DO NOTHING`,
    newId(),
    env.adminName,
    env.adminEmail,
    passwordHash,
    now,
    now,
    now,
  );
}
