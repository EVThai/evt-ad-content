// login / logout หลังบ้าน — อีเมล + รหัสผ่าน (bcrypt) → cookie evt_ad_session
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import { getDb, schema } from "@evt/ad-db";
import {
  SESSION_COOKIE,
  SESSION_TTL_MS,
  createSession,
  destroySession,
  requireAdmin,
  sessionCookieOptions,
  type AdminEnv,
} from "../auth";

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

    const db = getDb();
    const [user] = await db
      .select({ id: schema.users.id, passwordHash: schema.users.passwordHash, active: schema.users.active })
      .from(schema.users)
      .where(eq(schema.users.email, email))
      .limit(1);
    const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok || !user.active) return c.json({ error: "invalid_credentials" }, 401);

    const token = await createSession(user.id);
    await db.update(schema.users).set({ lastLoginAt: new Date() }).where(eq(schema.users.id, user.id));
    setCookie(c, SESSION_COOKIE, token, sessionCookieOptions(SESSION_TTL_MS / 1000));
    return c.json({ ok: true });
  })

  .post("/logout", async (c) => {
    const token = getCookie(c, SESSION_COOKIE);
    if (token) await destroySession(token);
    deleteCookie(c, SESSION_COOKIE, { path: "/" });
    return c.json({ ok: true });
  })

  .get("/me", requireAdmin(), (c) => {
    const u = c.get("user");
    return c.json({ id: u.id, displayName: u.displayName, role: u.role, projectCodes: u.projectCodes });
  });
