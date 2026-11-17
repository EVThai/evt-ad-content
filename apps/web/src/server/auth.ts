// session หลังบ้าน (แบบ evt-office — ไม่ใช้ Supabase Auth)
// cookie evt_ad_session เก็บ token · DB เก็บ sha256(token) · ยังไม่มีหน้า login → ทุก route หลังบ้านตอบ 401 ไว้ก่อน (ปลอดภัยโดยค่าเริ่มต้น)
import { and, eq, gt } from "drizzle-orm";
import { getCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { getDb, schema } from "@evt/ad-db";
import type { UserRole } from "@evt/ad-shared";
import { sha256Hex } from "./crypto";

export const SESSION_COOKIE = "evt_ad_session";

export type SessionUser = {
  id: string;
  role: UserRole;
  /** project_admin: โครงการที่ดูแล · role อื่น: null = ทุกโครงการ */
  projectCodes: string[] | null;
};

export type AdminEnv = { Variables: { user: SessionUser } };

export function requireAdmin(roles?: UserRole[]) {
  return createMiddleware<AdminEnv>(async (c, next) => {
    const token = getCookie(c, SESSION_COOKIE);
    if (!token) return c.json({ error: "unauthorized" }, 401);
    const db = getDb();
    const [row] = await db
      .select({ id: schema.users.id, role: schema.users.role })
      .from(schema.sessions)
      .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
      .where(
        and(
          eq(schema.sessions.tokenHash, sha256Hex(token)),
          gt(schema.sessions.expiresAt, new Date()),
          eq(schema.users.active, true),
        ),
      )
      .limit(1);
    if (!row) return c.json({ error: "unauthorized" }, 401);
    if (roles && !roles.includes(row.role)) return c.json({ error: "forbidden" }, 403);

    let projectCodes: string[] | null = null;
    if (row.role === "project_admin") {
      const rows = await db
        .select({ code: schema.userProjects.projectCode })
        .from(schema.userProjects)
        .where(eq(schema.userProjects.userId, row.id));
      projectCodes = rows.map((r) => r.code);
    }
    c.set("user", { id: row.id, role: row.role, projectCodes });
    await next();
  });
}

/** ผู้ใช้คนนี้จัดการโครงการนี้ได้ไหม */
export const canAccessProject = (u: SessionUser, projectCode: string) =>
  u.projectCodes === null || u.projectCodes.includes(projectCode);
