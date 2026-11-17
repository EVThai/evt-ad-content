// login / logout หลังบ้าน — อีเมล + รหัสผ่าน (bcrypt) → cookie evt_ad_session
// login ผิดเกิน LOGIN_MAX_FAILS ครั้งใน LOGIN_WINDOW_MS ต่ออีเมล → 429 (นับจาก audit_logs · เก็บ sha256 ของอีเมล ไม่เก็บอีเมลที่พิมพ์ผิด)
import bcrypt from "bcryptjs";
import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import { getDb, schema } from "@evt/ad-db";
import { audit, countRecent } from "../audit";
import {
  SESSION_COOKIE,
  SESSION_TTL_MS,
  createSession,
  destroySession,
  destroyUserSessions,
  loadSessionUser,
  requireAdmin,
  sessionCookieOptions,
  type AdminEnv,
} from "../auth";
import { sha256Hex } from "../crypto";
import { PASSWORD_MAX, hashPassword, passwordProblem } from "../password";

const LOGIN_MAX_FAILS = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().min(3).max(200),
  password: z.string().min(1).max(200),
});

// ใช้ตอนไม่พบอีเมล — ให้เวลาตอบใกล้เคียงกรณีรหัสผิด (ไม่บอกใบ้ว่ามีบัญชีนี้หรือไม่) · hash ของค่าสุ่มที่ทิ้งไปแล้ว
const DUMMY_HASH = "$2b$10$sYmDNp9Qh9rMavsbW03wc.k32y5NmaGlbF/t98LpLUjRey3VMQG6K";

export const authRoutes = new Hono<AdminEnv>()
  .post("/login", async (c) => {
    const parsed = loginSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
    const { email, password } = parsed.data;
    const emailKey = sha256Hex(email);
    const db = getDb();

    // นับ-ตรวจ-บันทึกการ login ผิดใน transaction เดียว ล็อกต่ออีเมล (advisory lock) — ยิงพร้อมกันหลายคำขอก็ลองได้ไม่เกิน LOGIN_MAX_FAILS
    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${emailKey}))`);
      const fails = await countRecent({ action: "login_failed", entity: "auth", entityId: emailKey, withinMs: LOGIN_WINDOW_MS }, tx);
      if (fails >= LOGIN_MAX_FAILS) return { kind: "locked" as const };
      const [user] = await tx
        .select({
          id: schema.users.id,
          passwordHash: schema.users.passwordHash,
          active: schema.users.active,
          mustChangePassword: schema.users.mustChangePassword,
        })
        .from(schema.users)
        .where(eq(schema.users.email, email))
        .limit(1);
      const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
      if (!user || !ok || !user.active) {
        const why = !user ? "ไม่พบอีเมล" : !ok ? "รหัสผ่านผิด" : "บัญชีถูกปิด";
        await audit({ userId: user?.id ?? null, action: "login_failed", entity: "auth", entityId: emailKey, detail: why }, tx);
        return { kind: "failed" as const };
      }
      return { kind: "ok" as const, user };
    });
    if (result.kind === "locked") return c.json({ error: "too_many_attempts", retryAfterSec: LOGIN_WINDOW_MS / 1000 }, 429);
    if (result.kind === "failed") return c.json({ error: "invalid_credentials" }, 401);
    const { user } = result;

    const token = await createSession(user.id);
    await db.update(schema.users).set({ lastLoginAt: new Date() }).where(eq(schema.users.id, user.id));
    await audit({ userId: user.id, action: "login", entity: "auth", entityId: emailKey });
    setCookie(c, SESSION_COOKIE, token, sessionCookieOptions(SESSION_TTL_MS / 1000));
    return c.json({ ok: true, mustChangePassword: user.mustChangePassword });
  })

  // เปลี่ยนรหัสของตัวเอง — ออกจากระบบเครื่องอื่นทั้งหมด (เก็บ session ปัจจุบันไว้)
  .post("/password", requireAdmin(undefined, { allowMustChangePassword: true }), async (c) => {
    const parsed = z
      .object({ current: z.string().min(1).max(PASSWORD_MAX), next: z.string().min(1).max(PASSWORD_MAX) })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
    const { current, next } = parsed.data;
    const me = c.get("user");
    const db = getDb();
    const [row] = await db.select({ hash: schema.users.passwordHash }).from(schema.users).where(eq(schema.users.id, me.id));
    if (!row || !(await bcrypt.compare(current, row.hash))) return c.json({ error: "current_password_incorrect" }, 400);
    if (next === current) return c.json({ error: "same_as_current", message: "รหัสผ่านใหม่ต้องไม่ซ้ำรหัสเดิม" }, 400);
    const problem = passwordProblem(next, me.email);
    if (problem) return c.json({ error: "weak_password", message: problem }, 400);

    await db
      .update(schema.users)
      .set({ passwordHash: await hashPassword(next), mustChangePassword: false })
      .where(eq(schema.users.id, me.id));
    await destroyUserSessions(me.id, getCookie(c, SESSION_COOKIE));
    await audit({ userId: me.id, action: "change_password", entity: "auth" });
    return c.json({ ok: true });
  })

  .post("/logout", async (c) => {
    const token = getCookie(c, SESSION_COOKIE);
    if (token) {
      const user = await loadSessionUser(token);
      await destroySession(token);
      if (user) await audit({ userId: user.id, action: "logout", entity: "auth" });
    }
    deleteCookie(c, SESSION_COOKIE, { path: "/" });
    return c.json({ ok: true });
  })

  .get("/me", requireAdmin(undefined, { allowMustChangePassword: true }), (c) => {
    const u = c.get("user");
    return c.json({
      id: u.id,
      displayName: u.displayName,
      role: u.role,
      projectCodes: u.projectCodes,
      mustChangePassword: u.mustChangePassword,
    });
  });
