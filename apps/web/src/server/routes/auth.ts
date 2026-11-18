// login / logout หลังบ้าน → cookie evt_ad_session
// - ตั้ง EVT_OFFICE_API_URL: ชื่อผู้ใช้ + รหัสผ่าน (+ OTP) ของ EVT Staff Portal → ตรวจสิทธิ์เมนู "EVT Ad Content" (AD-117)
// - ไม่ตั้ง: อีเมล + รหัสผ่านของระบบเอง (bcrypt) — dev/test
// login ผิดเกิน LOGIN_MAX_FAILS ครั้งใน LOGIN_WINDOW_MS ต่อบัญชี → 429 (นับจาก audit_logs · เก็บ sha256 ไม่เก็บชื่อที่พิมพ์ผิด)
import bcrypt from "bcryptjs";
import { eq, or, sql } from "drizzle-orm";
import type { Context } from "hono";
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
import { evtOffice, evtOfficeEnabled } from "../evt-office";
import { PASSWORD_MAX, hashPassword, passwordProblem } from "../password";

const LOGIN_MAX_FAILS = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

// บัญชีของระบบเอง: ชื่อผู้ใช้ (ช่อง evt_username เช่นบัญชี dev admin / user) หรืออีเมล · รับ email ด้วยเพื่อให้ client เดิมใช้ได้
const localLoginSchema = z
  .object({
    username: z.string().trim().toLowerCase().min(1).max(200).optional(),
    email: z.string().trim().toLowerCase().min(1).max(200).optional(),
    password: z.string().min(1).max(200),
  })
  .transform((v) => ({ login: v.username ?? v.email ?? "", password: v.password }))
  .refine((v) => v.login.length > 0);

const evtLoginSchema = z.object({
  username: z.string().trim().toLowerCase().min(1).max(100),
  password: z.string().min(1).max(200),
  otp: z.string().trim().regex(/^\d{6}$/).optional(),
});

// ใช้ตอนไม่พบอีเมล — ให้เวลาตอบใกล้เคียงกรณีรหัสผิด (ไม่บอกใบ้ว่ามีบัญชีนี้หรือไม่) · hash ของค่าสุ่มที่ทิ้งไปแล้ว
const DUMMY_HASH = "$2b$10$sYmDNp9Qh9rMavsbW03wc.k32y5NmaGlbF/t98LpLUjRey3VMQG6K";

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];
type Verdict =
  | { ok: true; userId: string; mustChangePassword: boolean }
  | { ok: false; userId?: string | null; why: string; status?: 401 | 403 | 429 | 502; error?: string; message?: string; otpRequired?: boolean };

/**
 * นับ-ตรวจ-บันทึกการ login ผิดใน transaction เดียว ล็อกต่อบัญชี (advisory lock) — ยิงพร้อมกันหลายคำขอก็ลองได้ไม่เกิน LOGIN_MAX_FAILS
 * ผิดแบบ "ไม่ใช่รหัสผิด" (เช่น ไม่มีสิทธิ์ใช้ระบบ, OTP ยังไม่กรอก, evt-office ล่ม) ไม่นับเป็นครั้งที่ผิด
 */
async function throttledLogin(c: Context<AdminEnv>, key: string, verify: (tx: Tx) => Promise<Verdict>) {
  const db = getDb();
  const v = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${key}))`);
    const fails = await countRecent({ action: "login_failed", entity: "auth", entityId: key, withinMs: LOGIN_WINDOW_MS }, tx);
    if (fails >= LOGIN_MAX_FAILS) return { ok: false as const, why: "locked", status: 429 as const, error: "too_many_attempts" };
    const r = await verify(tx);
    if (!r.ok && (r.status ?? 401) === 401 && !r.otpRequired)
      await audit({ userId: r.userId ?? null, action: "login_failed", entity: "auth", entityId: key, detail: r.why }, tx);
    return r;
  });
  if (!v.ok) {
    if (v.status === 429) return c.json({ error: "too_many_attempts", retryAfterSec: LOGIN_WINDOW_MS / 1000 }, 429);
    return c.json({ error: v.error ?? "invalid_credentials", message: v.message, otpRequired: v.otpRequired || undefined }, v.status ?? 401);
  }
  const token = await createSession(v.userId);
  await db.update(schema.users).set({ lastLoginAt: new Date() }).where(eq(schema.users.id, v.userId));
  await audit({ userId: v.userId, action: "login", entity: "auth", entityId: key });
  setCookie(c, SESSION_COOKIE, token, sessionCookieOptions(SESSION_TTL_MS / 1000));
  return c.json({ ok: true, mustChangePassword: v.mustChangePassword });
}

/** บัญชี evt-office: ยืนยันที่ evt-office → ต้องมีสิทธิ์เมนู EVT Ad Content → จับคู่ผู้ใช้ในระบบนี้ด้วย username */
async function evtVerify(tx: Tx, username: string, password: string, otp?: string): Promise<Verdict> {
  const login = await evtOffice.login(username, password, otp);
  if (!login.ok) {
    if (login.status === 502) return { ok: false, why: "evt-office ไม่ตอบ", status: 502, error: "upstream_unavailable", message: login.message };
    if (login.status === 429) return { ok: false, why: "evt-office จำกัดการลอง", status: 429 };
    return { ok: false, why: login.otpRequired ? "OTP" : "evt-office ปฏิเสธ", message: login.message, otpRequired: login.otpRequired };
  }
  // ใช้ token แค่ถามสิทธิ์ แล้วคืนทันที — ระบบนี้ออก session ของตัวเอง
  let me: Awaited<ReturnType<typeof evtOffice.me>>;
  try {
    me = await evtOffice.me(login.token);
  } finally {
    await evtOffice.logout(login.token);
  }
  const evtUsername = me.username.toLowerCase();
  if (!me.role)
    return {
      ok: false,
      why: "ไม่มีสิทธิ์เมนู EVT Ad Content",
      status: 403,
      error: "no_access",
      message: "บัญชีนี้ยังไม่ได้รับบทบาทใน EVT Ad Content — ขอสิทธิ์เมนูย่อยของ \"EVT Ad Content\" (ฝ่ายขาย / ผู้อนุมัติแคมเปญ / ผู้ดูแลโครงการ / ผู้ดูแลระบบ) จากผู้ดูแล EVT Staff Portal",
    };

  // บทบาทมาจาก evt-office ทุกครั้งที่ login (AD-119) — ไม่ต้องลงทะเบียนผู้ใช้ในระบบนี้ก่อน · โครงการของผู้ดูแลโครงการกำหนดที่หน้าโครงการ
  let [user] = await tx.select().from(schema.users).where(eq(schema.users.evtUsername, evtUsername)).limit(1);
  if (!user) {
    [user] = await tx.insert(schema.users).values({ evtUsername, displayName: me.displayName, role: me.role }).returning();
    await audit({ userId: user.id, action: "create", entity: "user", entityId: user.id, detail: `บัญชีจาก evt-office · role ${me.role}` }, tx);
  } else if (user.role !== me.role || user.displayName !== me.displayName) {
    if (user.role !== me.role)
      await audit({ userId: user.id, action: "update", entity: "user", entityId: user.id, detail: `role ${user.role} → ${me.role} (ตามสิทธิ์ใน evt-office)` }, tx);
    await tx.update(schema.users).set({ role: me.role, displayName: me.displayName }).where(eq(schema.users.id, user.id));
  }
  if (!user.active) return { ok: false, userId: user.id, why: "บัญชีถูกปิดในระบบนี้", status: 403, error: "account_disabled", message: "บัญชีนี้ถูกปิดใช้ในระบบ EVT Ad Content" };
  return { ok: true, userId: user.id, mustChangePassword: false };
}

/** บัญชีของระบบเอง (dev/test) */
async function localVerify(tx: Tx, login: string, password: string): Promise<Verdict> {
  const [user] = await tx
    .select({ id: schema.users.id, passwordHash: schema.users.passwordHash, active: schema.users.active, mustChangePassword: schema.users.mustChangePassword })
    .from(schema.users)
    .where(or(eq(schema.users.evtUsername, login), eq(schema.users.email, login)))
    .limit(1);
  const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !user.passwordHash || !ok || !user.active)
    return { ok: false, userId: user?.id ?? null, why: !user ? "ไม่พบบัญชี" : !ok || !user.passwordHash ? "รหัสผ่านผิด" : "บัญชีถูกปิด" };
  return { ok: true, userId: user.id, mustChangePassword: user.mustChangePassword };
}

export const authRoutes = new Hono<AdminEnv>()
  // บอกหน้า login ว่าใช้บัญชีแบบไหน
  .get("/mode", (c) => c.json({ mode: evtOfficeEnabled() ? "evt-office" : "local" }))

  .post("/login", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (evtOfficeEnabled()) {
      const parsed = evtLoginSchema.safeParse(body);
      if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
      const { username, password, otp } = parsed.data;
      return throttledLogin(c, sha256Hex(`evt:${username}`), (tx) => evtVerify(tx, username, password, otp));
    }
    const parsed = localLoginSchema.safeParse(body);
    if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
    const { login, password } = parsed.data;
    return throttledLogin(c, sha256Hex(login), (tx) => localVerify(tx, login, password));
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
    // บัญชี evt-office ไม่มีรหัสในระบบนี้ — เปลี่ยนที่ EVT Staff Portal
    if (!row?.hash) return c.json({ error: "managed_by_evt_office", message: "เปลี่ยนรหัสผ่านที่ EVT Staff Portal" }, 400);
    if (!(await bcrypt.compare(current, row.hash))) return c.json({ error: "current_password_incorrect" }, 400);
    if (next === current) return c.json({ error: "same_as_current", message: "รหัสผ่านใหม่ต้องไม่ซ้ำรหัสเดิม" }, 400);
    const problem = passwordProblem(next, me.email ?? "");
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
