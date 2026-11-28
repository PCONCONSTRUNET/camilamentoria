import type { DatabaseSync } from 'node:sqlite';
import { nowIso } from '../../utils/timezone.js';

export interface ActiveEnrollment {
  id: string;
  productId: string;
  productName: string;
  individualMentorshipsGranted: number;
  groupMentorshipsAccess: boolean;
  grantedAt: string;
  expiresAt: string | null;
}

export function getMemberActiveEnrollments(db: DatabaseSync, userId: string): ActiveEnrollment[] {
  const now = nowIso();
  const rows = db
    .prepare(
      `SELECT e.id, e.product_id, p.name AS product_name,
              e.individual_mentorships_granted, e.group_mentorships_access,
              e.granted_at, e.expires_at
       FROM enrollments e
       JOIN products p ON p.id = e.product_id
       WHERE e.user_id = ?
         AND e.status = 'active'
         AND (e.expires_at IS NULL OR e.expires_at > ?)
       ORDER BY e.granted_at DESC`,
    )
    .all(userId, now) as Array<{
    id: string;
    product_id: string;
    product_name: string;
    individual_mentorships_granted: number;
    group_mentorships_access: number;
    granted_at: string;
    expires_at: string | null;
  }>;

  return rows.map((r) => ({
    id: r.id,
    productId: r.product_id,
    productName: r.product_name,
    individualMentorshipsGranted: r.individual_mentorships_granted,
    groupMentorshipsAccess: r.group_mentorships_access === 1,
    grantedAt: r.granted_at,
    expiresAt: r.expires_at,
  }));
}

/**
 * Compute all published lesson IDs accessible to a given member.
 * Combines active product enrollments + explicit module/lesson grants - explicit module/lesson restrictions.
 */
export function getAccessibleLessonIds(db: DatabaseSync, userId: string): Set<string> {
  const enrollments = getMemberActiveEnrollments(db, userId);
  const productIds = enrollments.map((e) => e.productId);

  const overrides = db
    .prepare('SELECT module_id, lesson_id, access_mode FROM user_content_overrides WHERE user_id = ?')
    .all(userId) as Array<{
    module_id: string | null;
    lesson_id: string | null;
    access_mode: 'grant' | 'restrict';
  }>;

  const grantedModules = new Set<string>();
  const restrictedModules = new Set<string>();
  const grantedLessons = new Set<string>();
  const restrictedLessons = new Set<string>();

  for (const ov of overrides) {
    if (ov.lesson_id) {
      if (ov.access_mode === 'grant') grantedLessons.add(ov.lesson_id);
      else restrictedLessons.add(ov.lesson_id);
    } else if (ov.module_id) {
      if (ov.access_mode === 'grant') grantedModules.add(ov.module_id);
      else restrictedModules.add(ov.module_id);
    }
  }

  const productModules = new Set<string>();
  if (productIds.length > 0) {
    const placeholders = productIds.map(() => '?').join(',');
    const rows = db
      .prepare(`SELECT DISTINCT module_id FROM product_modules WHERE product_id IN (${placeholders})`)
      .all(...productIds) as Array<{ module_id: string }>;
    for (const r of rows) productModules.add(r.module_id);
  }

  const lessons = db
    .prepare(
      `SELECT l.id, l.module_id
       FROM lessons l
       JOIN modules m ON m.id = l.module_id
       WHERE l.status = 'published' AND m.status = 'published'`,
    )
    .all() as Array<{ id: string; module_id: string }>;

  const accessible = new Set<string>();
  for (const lesson of lessons) {
    if (restrictedLessons.has(lesson.id)) continue;
    if (grantedLessons.has(lesson.id)) {
      accessible.add(lesson.id);
      continue;
    }
    if (restrictedModules.has(lesson.module_id)) continue;
    if (productModules.has(lesson.module_id) || grantedModules.has(lesson.module_id)) {
      accessible.add(lesson.id);
    }
  }

  return accessible;
}

export function canMemberAccessLesson(db: DatabaseSync, userId: string, lessonId: string): boolean {
  return getAccessibleLessonIds(db, userId).has(lessonId);
}

export function canMemberAccessGroupMentorship(
  db: DatabaseSync,
  userId: string,
  groupMentorshipId: string,
): boolean {
  const gm = db
    .prepare('SELECT id, status FROM group_mentorships WHERE id = ?')
    .get(groupMentorshipId) as { id: string; status: string } | undefined;

  if (!gm || (gm.status !== 'published' && gm.status !== 'completed')) {
    return false;
  }

  const directMember = db
    .prepare(
      'SELECT 1 AS ok FROM group_mentorship_members WHERE group_mentorship_id = ? AND user_id = ?',
    )
    .get(groupMentorshipId, userId);
  if (directMember) return true;

  const targetProducts = db
    .prepare('SELECT product_id FROM group_mentorship_products WHERE group_mentorship_id = ?')
    .all(groupMentorshipId) as Array<{ product_id: string }>;

  const enrollments = getMemberActiveEnrollments(db, userId);
  if (targetProducts.length > 0) {
    const targetSet = new Set(targetProducts.map((p) => p.product_id));
    return enrollments.some((e) => targetSet.has(e.productId) && e.groupMentorshipsAccess);
  }

  // If no explicit member or product filter was set, allow members who have group mentorship access in any active product
  const hasExplicitMembers = db
    .prepare('SELECT 1 AS ok FROM group_mentorship_members WHERE group_mentorship_id = ? LIMIT 1')
    .get(groupMentorshipId);
  if (hasExplicitMembers) return false;

  return enrollments.some((e) => e.groupMentorshipsAccess);
}

export function getAuthorizedGroupMentorshipMemberIds(
  db: DatabaseSync,
  groupMentorshipId: string,
): string[] {
  const now = nowIso();
  const direct = db
    .prepare(
      `SELECT DISTINCT u.id
       FROM group_mentorship_members gmm
       JOIN users u ON u.id = gmm.user_id
       WHERE gmm.group_mentorship_id = ? AND u.status = 'active'`,
    )
    .all(groupMentorshipId) as Array<{ id: string }>;

  const targetProducts = db
    .prepare('SELECT product_id FROM group_mentorship_products WHERE group_mentorship_id = ?')
    .all(groupMentorshipId) as Array<{ product_id: string }>;

  let byProduct: Array<{ id: string }> = [];
  if (targetProducts.length > 0) {
    const placeholders = targetProducts.map(() => '?').join(',');
    byProduct = db
      .prepare(
        `SELECT DISTINCT u.id
         FROM enrollments e
         JOIN users u ON u.id = e.user_id
         WHERE e.product_id IN (${placeholders})
           AND e.status = 'active'
           AND e.group_mentorships_access = 1
           AND (e.expires_at IS NULL OR e.expires_at > ?)
           AND u.status = 'active'`,
      )
      .all(...targetProducts.map((p) => p.product_id), now) as Array<{ id: string }>;
  } else if (direct.length === 0) {
    byProduct = db
      .prepare(
        `SELECT DISTINCT u.id
         FROM enrollments e
         JOIN users u ON u.id = e.user_id
         WHERE e.status = 'active'
           AND e.group_mentorships_access = 1
           AND (e.expires_at IS NULL OR e.expires_at > ?)
           AND u.status = 'active'`,
      )
      .all(now) as Array<{ id: string }>;
  }

  return Array.from(new Set([...direct.map((r) => r.id), ...byProduct.map((r) => r.id)]));
}
