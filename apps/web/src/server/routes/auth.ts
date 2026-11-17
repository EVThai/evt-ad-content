// login / logout หลังบ้าน — อีเมล + รหัสผ่าน (bcrypt) → cookie evt_ad_session
// login ผิดเกิน LOGIN_MAX_FAILS ครั้งใน LOGIN_WINDOW_MS ต่ออีเมล → 429 (นับจาก audit_logs · เก็บ sha256 ของอีเมล ไม่เก็บอีเมลที่พิมพ์ผิด)
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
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
  loadSessionUser,
  requireAdmin,
  sessionCookieOptions,
  type AdminEnv,
} from "../auth";
import { sha256Hex } from "../crypto";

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
    const fails = await countRecent({ action: "login_failed", entity: "auth", entityId: emailKey, withinMs: LOGIN_WINDOW_MS });
    if (fails >= LOGIN_MAX_FAILS) return c.json({ error: "too_many_attempts", retryAfterSec: LOGIN_WINDOW_MS / 1000 }, 429);

    const db = getDb();
    const [user] = await db
      .select({ id: schema.users.id, passwordHash: schema.users.passwordHash, active: schema.users.active })
      .from(schema.users)
      .where(eq(schema.users.email, email))
      .limit(1);
    const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok || !user.active) {
      const why = !user ? "ไม่พบอีเมล" : !ok ? "รหัสผ่านผิด" : "บัญชีถูกปิด";
      await audit({ userId: user?.id ?? null, action: "login_failed", entity: "auth", entityId: emailKey, detail: why });
      return c.json({ error: "invalid_credentials" }, 401);
    }

    const token = await createSession(user.id);
    await db.update(schema.users).set({ lastLoginAt: new Date() }).where(eq(schema.users.id, user.id));
    await audit({ userId: user.id, action: "login", entity: "auth", entityId: emailKey });
    setCookie(c, SESSION_COOKIE, token, sessionCookieOptions(SESSION_TTL_MS / 1000));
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

  .get("/me", requireAdmin(), (c) => {
    const u = c.get("user");
    return c.json({ id: u.id, displayName: u.displayName, role: u.role, projectCodes: u.projectCodes });
  });
