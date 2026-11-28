import type { DatabaseSync } from 'node:sqlite';
import { newId } from '../utils/crypto.js';
import { nowIso } from '../utils/timezone.js';

export interface AuditEntry {
  actorId?: string | null;
  actorRole?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  summary: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
}

export function recordAuditLog(db: DatabaseSync, entry: AuditEntry): void {
  db.prepare(
    `INSERT INTO audit_logs (
      id, actor_id, actor_role, action, entity_type, entity_id, summary, metadata_json, ip_address, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    newId(),
    entry.actorId ?? null,
    entry.actorRole ?? null,
    entry.action,
    entry.entityType,
    entry.entityId ?? null,
    entry.summary,
    entry.metadata ? JSON.stringify(entry.metadata) : null,
    entry.ipAddress ?? null,
    nowIso(),
  );
}
