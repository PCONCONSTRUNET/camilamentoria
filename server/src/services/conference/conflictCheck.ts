import type { DbExecutor } from '../../db/connection.js';

export interface ScheduleConflict {
  kind: 'individual' | 'group';
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
}

/**
 * Ensures Camila never gets double-booked across individual and group mentorships
 * using half-open interval overlap [starts_at, ends_at).
 */
export async function findScheduleConflict(
  db: DbExecutor,
  startsAtIso: string,
  endsAtIso: string,
  exclude?: { kind: 'individual' | 'group'; id: string },
): Promise<ScheduleConflict | null> {
  const ind = await db.get<{ id: string; title: string; starts_at: string; ends_at: string }>(
    `SELECT id, title, starts_at, ends_at
     FROM mentorships
     WHERE status = 'scheduled'
       AND starts_at < ?
       AND ends_at > ?
       AND (? != 'individual' OR id != ?)
     LIMIT 1`,
    endsAtIso,
    startsAtIso,
    exclude?.kind ?? '',
    exclude?.id ?? '',
  );

  if (ind) {
    return {
      kind: 'individual',
      id: ind.id,
      title: ind.title,
      startsAt: ind.starts_at,
      endsAt: ind.ends_at,
    };
  }

  const grp = await db.get<{ id: string; title: string; starts_at: string; ends_at: string }>(
    `SELECT id, title, starts_at, ends_at
     FROM group_mentorships
     WHERE status IN ('draft', 'published')
       AND starts_at < ?
       AND ends_at > ?
       AND (? != 'group' OR id != ?)
     LIMIT 1`,
    endsAtIso,
    startsAtIso,
    exclude?.kind ?? '',
    exclude?.id ?? '',
  );

  if (grp) {
    return {
      kind: 'group',
      id: grp.id,
      title: grp.title,
      startsAt: grp.starts_at,
      endsAt: grp.ends_at,
    };
  }

  return null;
}
