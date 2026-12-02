// เปลี่ยนรหัสผ่านตัวเอง (POST /api/auth/password) + นโยบายรหัสผ่าน (password.ts)
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { createTestDb, s } from "./helpers/db.mts";

const db = await createTestDb();
const { app } = await import("../src/server/app");
const { passwordProblem, PASSWORD_MIN } = await import("../src/server/password");

const OLD = "Old-Passw0rd-123";
const hash = await bcrypt.hash(OLD, 10);
const [user] = await db.insert(s.users).values({ email: "somchai@evthai.com", displayName: "สมชาย", passwordHash: hash, role: "sales", mustChangePassword: true }).returning();
await db.insert(s.users).values({ evtUsername: "portal-user", displayName: "บัญชี portal", passwordHash: null, role: "sales" });

const login = async (email: string, password: string) => {
  const res = await app.request("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
  return { status: res.status, cookie: res.headers.get("set-cookie")?.split(";")[0] ?? "" };
};
const change = async (cookie: string, body: unknown) => {
  const res = await app.request("/api/auth/password", { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as { error?: string; message?: string } };
};

describe("นโยบายรหัสผ่าน", () => {
  test("สั้น / ยาวเกิน / ไม่มีตัวเลขหรือตัวอักษร / มีชื่ออีเมล / ผ่าน", () => {
    assert.match(passwordProblem("Ab1".padEnd(PASSWORD_MIN - 1, "x"), "a@b.c")!, /อย่างน้อย 12/);
    assert.equal(passwordProblem(`A1${"x".repeat(250)}`, "a@b.c"), "รหัสผ่านยาวเกินไป");
    assert.match(passwordProblem("onlyletterspassword", "a@b.c")!, /ตัวอักษรภาษาอังกฤษและตัวเลข/);
    assert.match(passwordProblem("123456789012345", "a@b.c")!, /ตัวอักษรภาษาอังกฤษและตัวเลข/);
    assert.match(passwordProblem("my-somchai-2026-pass", "somchai@evthai.com")!, /ชื่ออีเมล/);
    assert.equal(passwordProblem("my-ab-2026-password", "ab@evthai.com"), null, "ชื่ออีเมลสั้นกว่า 3 ตัวไม่ตรวจ");
    assert.equal(passwordProblem("Bangkok-Bus-2026", "somchai@evthai.com"), null);
  });
});

describe("เปลี่ยนรหัสผ่าน", () => {
  test("ไม่ login → 401", async () => {
    assert.equal((await change("", { current: OLD, next: "Bangkok-Bus-2026" })).status, 401);
  });

  test("รหัสเดิมผิด / ซ้ำรหัสเดิม / ไม่ผ่านนโยบาย / body ผิด → 400 ตามสาเหตุ", async () => {
    const { cookie } = await login("somchai@evthai.com", OLD);
    assert.equal((await change(cookie, { current: "wrong-password-1", next: "Bangkok-Bus-2026" })).body.error, "current_password_incorrect");
    assert.equal((await change(cookie, { current: OLD, next: OLD })).body.error, "same_as_current");
    assert.equal((await change(cookie, { current: OLD, next: "short1" })).body.error, "weak_password");
    assert.equal((await change(cookie, { next: "Bangkok-Bus-2026" })).body.error, "invalid_body");
  });

  test("สำเร็จ → ล้างสถานะรหัสชั่วคราว · เครื่องอื่นหลุด เครื่องนี้ยังอยู่ · login ด้วยรหัสใหม่ได้ · บันทึก audit", async () => {
    const here = await login("somchai@evthai.com", OLD);
    const other = await login("somchai@evthai.com", OLD);
    const r = await change(here.cookie, { current: OLD, next: "Bangkok-Bus-2026" });
    assert.equal(r.status, 200);
    const [row] = await db.select().from(s.users).where(eq(s.users.id, user.id));
    assert.equal(row.mustChangePassword, false);
    const me = (cookie: string) => app.request("/api/auth/me", { headers: { cookie } }).then((x) => x.status);
    assert.equal(await me(here.cookie), 200);
    assert.equal(await me(other.cookie), 401);
    assert.equal((await login("somchai@evthai.com", OLD)).status, 401);
    assert.equal((await login("somchai@evthai.com", "Bangkok-Bus-2026")).status, 200);
    const logs = await db.select().from(s.auditLogs).where(eq(s.auditLogs.action, "change_password"));
    assert.equal(logs.length, 1);
    assert.equal(logs[0].userId, user.id);
  });

  test("บัญชี evt-office (ไม่มีรหัสในระบบนี้) → ให้ไปเปลี่ยนที่ portal", async () => {
    const [u] = await db.select().from(s.users).where(eq(s.users.evtUsername, "portal-user"));
    const { createSession } = await import("../src/server/auth");
    const token = await (createSession as (id: string) => Promise<string>)(u.id);
    const r = await change(`evt_ad_session=${token}`, { current: "anything-123", next: "Bangkok-Bus-2026" });
    assert.equal(r.body.error, "managed_by_evt_office");
  });
});
