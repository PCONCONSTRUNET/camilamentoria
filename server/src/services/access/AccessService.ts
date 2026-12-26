import type { DbExecutor } from '../../db/connection.js';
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

export async function getMemberActiveEnrollments(
  db: DbExecutor,
  userId: string,
): Promise<ActiveEnrollment[]> {
  const now = nowIso();
  const rows = await db.all<{
    id: string;
    product_id: string;
    product_name: string;
    individual_mentorships_granted: number;
    group_mentorships_access: number;
    granted_at: string;
    expires_at: string | null;
  }>(
    `SELECT e.id, e.product_id, p.name AS product_name,
            e.individual_mentorships_granted, e.group_mentorships_access,
            e.granted_at, e.expires_at
     FROM enrollments e
     JOIN products p ON p.id = e.product_id
     WHERE e.user_id = ?
       AND e.status = 'active'
       AND (e.expires_at IS NULL OR e.expires_at > ?)
     ORDER BY e.granted_at DESC`,
    userId,
    now,
  );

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

export interface MemberContentAccess {
  accessibleLessonIds: Set<string>;
  accessibleModuleIds: Set<string>;
  /** Announced modules: the member sees the title, but no lesson or file is accessible yet. */
  comingSoonModuleIds: Set<string>;
  giftModuleIds: Set<string>;
  giftLessonIds: Set<string>;
}

/**
 * Compute all lesson IDs accessible to a given member plus gift flags.
 * Combines active product enrollments + explicit module/lesson grants - explicit module/lesson restrictions.
 * Supports hidden/draft items when explicitly granted and isolates per-client exclusive gifts.
 */
export async function getMemberContentAccess(
  db: DbExecutor,
  userId: string,
): Promise<MemberContentAccess> {
  const enrollments = await getMemberActiveEnrollments(db, userId);
  const productIds = enrollments.map((e) => e.productId);

  const overrides = await db.all<{
    module_id: string | null;
    lesson_id: string | null;
    access_mode: 'grant' | 'restrict';
    is_gift: number;
  }>(
    'SELECT module_id, lesson_id, access_mode, is_gift FROM user_content_overrides WHERE user_id = ?',
    userId,
  );

  const grantedModules = new Set<string>();
  const restrictedModules = new Set<string>();
  const grantedLessons = new Set<string>();
  const restrictedLessons = new Set<string>();
  const giftModuleIds = new Set<string>();
  const giftLessonIds = new Set<string>();

  for (const ov of overrides) {
    if (ov.lesson_id) {
      if (ov.access_mode === 'grant') {
        grantedLessons.add(ov.lesson_id);
        if (ov.is_gift === 1) giftLessonIds.add(ov.lesson_id);
      } else {
        restrictedLessons.add(ov.lesson_id);
      }
    } else if (ov.module_id) {
      if (ov.access_mode === 'grant') {
        grantedModules.add(ov.module_id);
        if (ov.is_gift === 1) giftModuleIds.add(ov.module_id);
      } else {
        restrictedModules.add(ov.module_id);
      }
    }
  }

  for (const id of restrictedModules) giftModuleIds.delete(id);
  for (const id of restrictedLessons) giftLessonIds.delete(id);

  const productModules = new Set<string>();
  if (productIds.length > 0) {
    const placeholders = productIds.map(() => '?').join(',');
    const rows = await db.all<{ module_id: string }>(
      `SELECT DISTINCT module_id FROM product_modules WHERE product_id IN (${placeholders})`,
      ...productIds,
    );
    for (const r of rows) productModules.add(r.module_id);
  }

  const lessons = await db.all<{
    id: string;
    module_id: string;
    lesson_status: string;
    module_status: string;
    lesson_exclusive_user_id: string | null;
    module_exclusive_user_id: string | null;
    module_coming_soon: number;
  }>(
    `SELECT l.id, l.module_id, l.status AS lesson_status, m.status AS module_status,
            l.exclusive_user_id AS lesson_exclusive_user_id,
            m.exclusive_user_id AS module_exclusive_user_id,
            m.coming_soon AS module_coming_soon
     FROM lessons l
     JOIN modules m ON m.id = l.module_id`,
  );

  const accessibleLessonIds = new Set<string>();
  for (const lesson of lessons) {
    if (lesson.module_coming_soon === 1) continue;
    if (restrictedLessons.has(lesson.id)) continue;
    if (grantedLessons.has(lesson.id)) {
      accessibleLessonIds.add(lesson.id);
      continue;
    }
    if (restrictedModules.has(lesson.module_id)) continue;
    if (lesson.lesson_exclusive_user_id && lesson.lesson_exclusive_user_id !== userId) {
      continue;
    }
    if (lesson.module_exclusive_user_id && lesson.module_exclusive_user_id !== userId) {
      continue;
    }
    if (grantedModules.has(lesson.module_id)) {
      if (lesson.lesson_status === 'published' || lesson.module_status === 'draft') {
        accessibleLessonIds.add(lesson.id);
      }
      continue;
    }
    if (
      productModules.has(lesson.module_id) &&
      lesson.module_status === 'published' &&
      lesson.lesson_status === 'published'
    ) {
      accessibleLessonIds.add(lesson.id);
    }
  }

  const allModules = await db.all<{
    id: string;
    status: string;
    coming_soon: number;
    exclusive_user_id: string | null;
  }>('SELECT id, status, coming_soon, exclusive_user_id FROM modules');

  const accessibleModuleIds = new Set<string>();
  const comingSoonModuleIds = new Set<string>();
  for (const mod of allModules) {
    if (restrictedModules.has(mod.id)) continue;
    if (mod.exclusive_user_id && mod.exclusive_user_id !== userId) continue;
    if (mod.coming_soon === 1) {
      if (grantedModules.has(mod.id) || productModules.has(mod.id)) comingSoonModuleIds.add(mod.id);
      continue;
    }
    if (grantedModules.has(mod.id) || (productModules.has(mod.id) && mod.status === 'published')) {
      accessibleModuleIds.add(mod.id);
    }
  }
  for (const lesson of lessons) {
    if (accessibleLessonIds.has(lesson.id)) {
      accessibleModuleIds.add(lesson.module_id);
    }
  }

  return {
    accessibleLessonIds,
    accessibleModuleIds,
    comingSoonModuleIds,
    giftModuleIds,
    giftLessonIds,
  };
}

export async function canMemberAccessModule(
  db: DbExecutor,
  userId: string,
  moduleId: string,
): Promise<boolean> {
  const { accessibleModuleIds } = await getMemberContentAccess(db, userId);
  return accessibleModuleIds.has(moduleId);
}

export async function getAccessibleLessonIds(
  db: DbExecutor,
  userId: string,
): Promise<Set<string>> {
  const { accessibleLessonIds } = await getMemberContentAccess(db, userId);
  return accessibleLessonIds;
}

export async function canMemberAccessLesson(
  db: DbExecutor,
  userId: string,
  lessonId: string,
): Promise<boolean> {
  const ids = await getAccessibleLessonIds(db, userId);
  return ids.has(lessonId);
}

export async function canMemberAccessGroupMentorship(
  db: DbExecutor,
  userId: string,
  groupMentorshipId: string,
): Promise<boolean> {
  const gm = await db.get<{ id: string; status: string }>(
    'SELECT id, status FROM group_mentorships WHERE id = ?',
    groupMentorshipId,
  );

  if (!gm || (gm.status !== 'published' && gm.status !== 'completed')) {
    return false;
  }

  const directMember = await db.get(
    'SELECT 1 AS ok FROM group_mentorship_members WHERE group_mentorship_id = ? AND user_id = ?',
    groupMentorshipId,
    userId,
  );
  if (directMember) return true;

  const targetProducts = await db.all<{ product_id: string }>(
    'SELECT product_id FROM group_mentorship_products WHERE group_mentorship_id = ?',
    groupMentorshipId,
  );

  const enrollments = await getMemberActiveEnrollments(db, userId);
  if (targetProducts.length > 0) {
    const targetSet = new Set(targetProducts.map((p) => p.product_id));
    return enrollments.some((e) => targetSet.has(e.productId) && e.groupMentorshipsAccess);
  }

  const hasExplicitMembers = await db.get(
    'SELECT 1 AS ok FROM group_mentorship_members WHERE group_mentorship_id = ? LIMIT 1',
    groupMentorshipId,
  );
  if (hasExplicitMembers) return false;

  return enrollments.some((e) => e.groupMentorshipsAccess);
}

export async function getAuthorizedGroupMentorshipMemberIds(
  db: DbExecutor,
  groupMentorshipId: string,
): Promise<string[]> {
  const now = nowIso();
  const direct = await db.all<{ id: string }>(
    `SELECT DISTINCT u.id
     FROM group_mentorship_members gmm
     JOIN users u ON u.id = gmm.user_id
     WHERE gmm.group_mentorship_id = ? AND u.status = 'active'`,
    groupMentorshipId,
  );

  const targetProducts = await db.all<{ product_id: string }>(
    'SELECT product_id FROM group_mentorship_products WHERE group_mentorship_id = ?',
    groupMentorshipId,
  );

  let byProduct: Array<{ id: string }> = [];
  if (targetProducts.length > 0) {
    const placeholders = targetProducts.map(() => '?').join(',');
    byProduct = await db.all<{ id: string }>(
      `SELECT DISTINCT u.id
       FROM enrollments e
       JOIN users u ON u.id = e.user_id
       WHERE e.product_id IN (${placeholders})
         AND e.status = 'active'
         AND e.group_mentorships_access = 1
         AND (e.expires_at IS NULL OR e.expires_at > ?)
         AND u.status = 'active'`,
      ...targetProducts.map((p) => p.product_id),
      now,
    );
  } else if (direct.length === 0) {
    byProduct = await db.all<{ id: string }>(
      `SELECT DISTINCT u.id
       FROM enrollments e
       JOIN users u ON u.id = e.user_id
       WHERE e.status = 'active'
         AND e.group_mentorships_access = 1
         AND (e.expires_at IS NULL OR e.expires_at > ?)
         AND u.status = 'active'`,
      now,
    );
  }

  return Array.from(new Set([...direct.map((r) => r.id), ...byProduct.map((r) => r.id)]));
}
