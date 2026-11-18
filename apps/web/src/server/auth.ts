// session หลังบ้าน (แบบ evt-office — ไม่ใช้ Supabase Auth)
// cookie evt_ad_session เก็บ token · DB เก็บ sha256(token) · ไม่มี session = 401 (ปลอดภัยโดยค่าเริ่มต้น)
import { and, eq, gt, lt, ne } from "drizzle-orm";
import { getCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { getDb, schema } from "@evt/ad-db";
import type { UserRole } from "@evt/ad-shared";
import { randomToken, sha256Hex } from "./crypto";
import { SESSION_COOKIE } from "./session-cookie";

export { SESSION_COOKIE };
/** อายุ session — ครบแล้วต้อง login ใหม่ (ไม่ต่ออายุอัตโนมัติ) */
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

export const sessionCookieOptions = (maxAgeSec: number) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "Lax" as const,
  path: "/",
  maxAge: maxAgeSec,
});

export type SessionUser = {
  id: string;
  displayName: string;
  email: string | null;
  role: UserRole;
  /** project_admin: โครงการที่ดูแล · role อื่น: null = ทุกโครงการ */
  projectCodes: string[] | null;
  /** ใช้รหัสชั่วคราวอยู่ — API หลังบ้านตอบ 403 จนกว่าจะเปลี่ยนรหัส */
  mustChangePassword: boolean;
};

export type AdminEnv = { Variables: { user: SessionUser } };

/** ผู้ใช้จาก token ใน cookie — ใช้ทั้ง API (Hono) และหน้า Next (server component) */
export async function loadSessionUser(token: string | undefined): Promise<SessionUser | null> {
  if (!token) return null;
  const db = getDb();
  const [row] = await db
    .select({
      id: schema.users.id,
      displayName: schema.users.displayName,
      email: schema.users.email,
      role: schema.users.role,
      mustChangePassword: schema.users.mustChangePassword,
    })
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
  if (!row) return null;

  let projectCodes: string[] | null = null;
  if (row.role === "project_admin") {
    const rows = await db
      .select({ code: schema.userProjects.projectCode })
      .from(schema.userProjects)
      .where(eq(schema.userProjects.userId, row.id));
    projectCodes = rows.map((r) => r.code);
  }
  return { ...row, projectCodes };
}

/** สร้าง session ใหม่ + ล้าง session ที่หมดอายุของผู้ใช้คนนี้ · คืน token สำหรับใส่ cookie */
export async function createSession(userId: string) {
  const token = randomToken();
  const now = new Date();
  const db = getDb();
  await db
    .delete(schema.sessions)
    .where(and(eq(schema.sessions.userId, userId), lt(schema.sessions.expiresAt, now)));
  await db.insert(schema.sessions).values({
    tokenHash: sha256Hex(token),
    userId,
    expiresAt: new Date(now.getTime() + SESSION_TTL_MS),
  });
  return token;
}

export async function destroySession(token: string) {
  await getDb().delete(schema.sessions).where(eq(schema.sessions.tokenHash, sha256Hex(token)));
}

/** ลบ session ทั้งหมดของผู้ใช้ (ยกเว้น token ที่ระบุ) — ใช้เมื่อเปลี่ยน/รีเซ็ตรหัส ปิดบัญชี หรือเปลี่ยน role */
export async function destroyUserSessions(userId: string, keepToken?: string) {
  await getDb()
    .delete(schema.sessions)
    .where(
      and(eq(schema.sessions.userId, userId), keepToken ? ne(schema.sessions.tokenHash, sha256Hex(keepToken)) : undefined),
    );
}

/**
 * ต้อง login + (ถ้าระบุ) มี role ตามที่กำหนด
 * ผู้ใช้ที่ต้องเปลี่ยนรหัสเรียกได้เฉพาะ route ที่ตั้ง allowMustChangePassword (me / เปลี่ยนรหัส)
 */
export function requireAdmin(roles?: UserRole[], opts: { allowMustChangePassword?: boolean } = {}) {
  return createMiddleware<AdminEnv>(async (c, next) => {
    const user = await loadSessionUser(getCookie(c, SESSION_COOKIE));
    if (!user) return c.json({ error: "unauthorized" }, 401);
    if (user.mustChangePassword && !opts.allowMustChangePassword) return c.json({ error: "password_change_required" }, 403);
    if (roles && !roles.includes(user.role)) return c.json({ error: "forbidden" }, 403);
    c.set("user", user);
    await next();
  });
}

/** ผู้ใช้คนนี้จัดการโครงการนี้ได้ไหม */
export const canAccessProject = (u: SessionUser, projectCode: string) =>
  u.projectCodes === null || u.projectCodes.includes(projectCode);
