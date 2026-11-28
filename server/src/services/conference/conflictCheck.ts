import type { DatabaseSync } from 'node:sqlite';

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
export function findScheduleConflict(
  db: DatabaseSync,
  startsAtIso: string,
  endsAtIso: string,
  exclude?: { kind: 'individual' | 'group'; id: string },
): ScheduleConflict | null {
  const ind = db
    .prepare(
      `SELECT id, title, starts_at, ends_at
       FROM mentorships
       WHERE status = 'scheduled'
         AND starts_at < ?
         AND ends_at > ?
         AND (? != 'individual' OR id != ?)
       LIMIT 1`,
    )
    .get(
      endsAtIso,
      startsAtIso,
      exclude?.kind ?? '',
      exclude?.id ?? '',
    ) as { id: string; title: string; starts_at: string; ends_at: string } | undefined;

  if (ind) {
    return {
      kind: 'individual',
      id: ind.id,
      title: ind.title,
      startsAt: ind.starts_at,
      endsAt: ind.ends_at,
    };
  }

  const grp = db
    .prepare(
      `SELECT id, title, starts_at, ends_at
       FROM group_mentorships
       WHERE status IN ('draft', 'published')
         AND starts_at < ?
         AND ends_at > ?
         AND (? != 'group' OR id != ?)
       LIMIT 1`,
    )
    .get(
      endsAtIso,
      startsAtIso,
      exclude?.kind ?? '',
      exclude?.id ?? '',
    ) as { id: string; title: string; starts_at: string; ends_at: string } | undefined;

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
