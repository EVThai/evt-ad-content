// อ่านรายชื่อผู้ใช้หลังบ้าน — ใช้ทั้ง API (/api/admin/users) และหน้า /users
import { asc, eq } from "drizzle-orm";
import { getDb, schema, type Db } from "@evt/ad-db";
import type { UserRole } from "@evt/ad-shared";

export type UserListItem = {
  id: string;
  email: string | null;
  evtUsername: string | null;
  displayName: string;
  role: UserRole;
  active: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  projectCodes: string[];
};

export async function listUsers(db: Db = getDb()): Promise<UserListItem[]> {
  const [users, links] = await Promise.all([
    db
      .select({
        id: schema.users.id,
        email: schema.users.email,
        evtUsername: schema.users.evtUsername,
        displayName: schema.users.displayName,
        role: schema.users.role,
        active: schema.users.active,
        mustChangePassword: schema.users.mustChangePassword,
        lastLoginAt: schema.users.lastLoginAt,
      })
      .from(schema.users)
      .orderBy(asc(schema.users.email)),
    db.select().from(schema.userProjects),
  ]);
  return users.map((u) => ({
    ...u,
    lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
    projectCodes: links.filter((l) => l.userId === u.id).map((l) => l.projectCode).sort(),
  }));
}

/** โครงการที่ผูกกับ project_admin ได้ (sync จาก evt-fleet-mangement) */
export async function listActiveProjects(db: Db = getDb()) {
  return db
    .select({ code: schema.projectRefs.projectCode, name: schema.projectRefs.name })
    .from(schema.projectRefs)
    .where(eq(schema.projectRefs.active, true))
    .orderBy(asc(schema.projectRefs.name));
}
