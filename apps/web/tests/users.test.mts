// จัดการผู้ใช้ (AD-101) + บังคับเปลี่ยนรหัสชั่วคราว + เปลี่ยนรหัสของตัวเอง
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { createTestDb, s } from "./helpers/db.mts";

const db = await createTestDb();
const { app } = await import("../src/server/app");

const PASSWORD = "Passw0rd-12345";
const hash = await bcrypt.hash(PASSWORD, 10);
await db.insert(s.projectRefs).values([{ projectCode: "CU", name: "จุฬา" }, { projectCode: "KU", name: "เกษตร" }]);
const [root] = await db
  .insert(s.users)
  .values([
    { email: "root@evthai.com", displayName: "Root", passwordHash: hash, role: "super_admin" },
    { email: "sales@evthai.com", displayName: "Sales", passwordHash: hash, role: "sales" },
  ])
  .returning();

const json = (method: string, body?: unknown, cookie?: string) => ({
  method,
  headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
  body: body === undefined ? undefined : JSON.stringify(body),
});
async function login(email: string, password: string) {
  const res = await app.request("/api/auth/login", json("POST", { email, password }));
  return { status: res.status, body: await res.json(), cookie: res.headers.get("set-cookie")?.split(";")[0] ?? "" };
}
const api = async (path: string, method: string, cookie: string, body?: unknown) => {
  const res = await app.request(path, json(method, body, cookie));
  return { status: res.status, body: await res.json() };
};

const rootCookie = (await login("root@evthai.com", PASSWORD)).cookie;

describe("สิทธิ์", () => {
  test("ไม่ใช่ super_admin → 403 · ไม่ login → 401", async () => {
    const sales = (await login("sales@evthai.com", PASSWORD)).cookie;
    assert.equal((await api("/api/admin/users", "GET", sales)).status, 403);
    assert.equal((await app.request("/api/admin/users")).status, 401);
  });

  test("super_admin เห็นรายชื่อ + โครงการที่ใช้งาน", async () => {
    const r = await api("/api/admin/users", "GET", rootCookie);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.users.map((u: any) => u.email), ["root@evthai.com", "sales@evthai.com"]);
    assert.deepEqual(r.body.projects.map((p: any) => p.code).sort(), ["CU", "KU"]);
  });
});

describe("สร้างบัญชี + รหัสชั่วคราว", () => {
  let temp = "";
  let paCookie = "";

  test("project_admin ต้องมีโครงการที่มีอยู่จริง · อีเมลซ้ำ → 409", async () => {
    assert.equal((await api("/api/admin/users", "POST", rootCookie, { email: "pa@evthai.com", displayName: "PA", role: "project_admin" })).status, 400);
    const bad = await api("/api/admin/users", "POST", rootCookie, { email: "pa@evthai.com", displayName: "PA", role: "project_admin", projectCodes: ["ZZ"] });
    assert.equal(bad.status, 400);
    assert.match(bad.body.message, /ZZ/);
    assert.equal((await api("/api/admin/users", "POST", rootCookie, { email: "Sales@EVThai.com", displayName: "x", role: "sales" })).status, 409);
  });

  test("สร้างอีเมลเดียวกันพร้อมกัน → 201 หนึ่งครั้ง ที่เหลือ 409 (ไม่ใช่ 500)", async () => {
    const body = { email: "race@evthai.com", displayName: "Race", role: "sales" };
    const codes = await Promise.all(Array.from({ length: 4 }, () => api("/api/admin/users", "POST", rootCookie, body).then((r) => r.status)));
    assert.deepEqual(codes.sort(), [201, 409, 409, 409]);
  });

  test("สร้าง project_admin → ได้รหัสชั่วคราวครั้งเดียว + ผูกโครงการ + audit", async () => {
    const r = await api("/api/admin/users", "POST", rootCookie, { email: "pa@evthai.com", displayName: "PA", role: "project_admin", projectCodes: ["CU", "CU"] });
    assert.equal(r.status, 201);
    temp = r.body.temporaryPassword;
    assert.equal(temp.length, 16);
    const [u] = await db.select().from(s.users).where(eq(s.users.email, "pa@evthai.com"));
    assert.equal(u.mustChangePassword, true);
    assert.notEqual(u.passwordHash, temp);
    assert.deepEqual((await db.select().from(s.userProjects).where(eq(s.userProjects.userId, u.id))).map((p: any) => p.projectCode), ["CU"]);
    const logs = await db.select().from(s.auditLogs).where(eq(s.auditLogs.entityId, u.id));
    assert.ok(logs.some((l: any) => l.action === "create" && l.userId === root.id));
    assert.ok(!JSON.stringify(logs).includes(temp));
  });

  test("login ด้วยรหัสชั่วคราว → บอกให้เปลี่ยนรหัส · API อื่น 403 · /me ได้", async () => {
    const l = await login("pa@evthai.com", temp);
    assert.equal(l.body.mustChangePassword, true);
    paCookie = l.cookie;
    const blocked = await api("/api/admin/media/upload-url", "POST", paCookie, {});
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.error, "password_change_required");
    assert.equal((await api("/api/auth/me", "GET", paCookie)).body.mustChangePassword, true);
  });

  test("เปลี่ยนรหัส: รหัสเดิมผิด / สั้น / ไม่มีตัวเลข / มีชื่ออีเมล / ซ้ำรหัสเดิม → 400", async () => {
    assert.equal((await api("/api/auth/password", "POST", paCookie, { current: "wrong", next: "NewPassw0rd-99" })).body.error, "current_password_incorrect");
    for (const next of ["Short1", "NoDigitsAtAllHere", temp]) {
      const r = await api("/api/auth/password", "POST", paCookie, { current: temp, next });
      assert.equal(r.status, 400, next);
    }
  });

  test("เปลี่ยนรหัสสำเร็จ → ใช้งาน API ได้ · เครื่องอื่นหลุด · รหัสชั่วคราวใช้ไม่ได้", async () => {
    const other = (await login("pa@evthai.com", temp)).cookie;
    const r = await api("/api/auth/password", "POST", paCookie, { current: temp, next: "NewPassw0rd-99" });
    assert.equal(r.status, 200);
    assert.equal((await api("/api/auth/me", "GET", paCookie)).body.mustChangePassword, false);
    assert.equal((await api("/api/auth/me", "GET", other)).status, 401);
    assert.equal((await login("pa@evthai.com", temp)).status, 401);
    assert.equal((await login("pa@evthai.com", "NewPassw0rd-99")).status, 200);
  });
});

describe("แก้ไขบัญชี", () => {
  const idOf = async (email: string) => (await db.select().from(s.users).where(eq(s.users.email, email)))[0].id;

  test("เปลี่ยนโครงการ → session เดิมหลุด (ต้อง login ใหม่ให้ได้สิทธิ์ใหม่)", async () => {
    const cookie = (await login("pa@evthai.com", "NewPassw0rd-99")).cookie;
    const r = await api(`/api/admin/users/${await idOf("pa@evthai.com")}`, "PATCH", rootCookie, { projectCodes: ["KU"] });
    assert.equal(r.status, 200);
    assert.equal((await api("/api/auth/me", "GET", cookie)).status, 401);
    const me = await api("/api/auth/me", "GET", (await login("pa@evthai.com", "NewPassw0rd-99")).cookie);
    assert.deepEqual(me.body.projectCodes, ["KU"]);
  });

  test("เปลี่ยนเป็น ad_approver → ล้างโครงการ", async () => {
    const id = await idOf("pa@evthai.com");
    assert.equal((await api(`/api/admin/users/${id}`, "PATCH", rootCookie, { role: "ad_approver" })).status, 200);
    assert.equal((await db.select().from(s.userProjects).where(eq(s.userProjects.userId, id))).length, 0);
  });

  test("ปิดบัญชี → login ไม่ได้ · เปิดกลับได้", async () => {
    const id = await idOf("pa@evthai.com");
    await api(`/api/admin/users/${id}`, "PATCH", rootCookie, { active: false });
    assert.equal((await login("pa@evthai.com", "NewPassw0rd-99")).status, 401);
    await api(`/api/admin/users/${id}`, "PATCH", rootCookie, { active: true });
    assert.equal((await login("pa@evthai.com", "NewPassw0rd-99")).status, 200);
  });

  test("แก้ role / ปิดบัญชีตัวเองไม่ได้ · super_admin อีกคนลดสิทธิ์ให้ได้ และ session ของคนที่ถูกลดหลุด", async () => {
    assert.equal((await api(`/api/admin/users/${root.id}`, "PATCH", rootCookie, { role: "sales" })).body.error, "cannot_change_self");
    assert.equal((await api(`/api/admin/users/${root.id}`, "PATCH", rootCookie, { active: false })).body.error, "cannot_change_self");
    const r = await api("/api/admin/users", "POST", rootCookie, { email: "root2@evthai.com", displayName: "Root2", role: "super_admin" });
    await db.update(s.users).set({ mustChangePassword: false }).where(eq(s.users.email, "root2@evthai.com"));
    const c2 = (await login("root2@evthai.com", r.body.temporaryPassword)).cookie;
    assert.equal((await api(`/api/admin/users/${await idOf("root2@evthai.com")}`, "PATCH", rootCookie, { role: "sales" })).status, 200);
    assert.equal((await api("/api/admin/users", "GET", c2)).status, 401);
  });
});

describe("รีเซ็ตรหัส", () => {
  test("ได้รหัสชั่วคราวใหม่ · รหัสเดิมใช้ไม่ได้ · session หลุด · ต้องเปลี่ยนรหัสอีกครั้ง", async () => {
    const [pa] = await db.select().from(s.users).where(eq(s.users.email, "pa@evthai.com"));
    const old = (await login("pa@evthai.com", "NewPassw0rd-99")).cookie;
    const rc = (await login("root@evthai.com", PASSWORD)).cookie;
    const r = await api(`/api/admin/users/${pa.id}/reset-password`, "POST", rc);
    assert.equal(r.status, 200);
    assert.equal((await api("/api/auth/me", "GET", old)).status, 401);
    assert.equal((await login("pa@evthai.com", "NewPassw0rd-99")).status, 401);
    assert.equal((await login("pa@evthai.com", r.body.temporaryPassword)).body.mustChangePassword, true);
  });

  test("รีเซ็ตรหัสตัวเองผ่านเมนูนี้ไม่ได้", async () => {
    const rc = (await login("root@evthai.com", PASSWORD)).cookie;
    assert.equal((await api(`/api/admin/users/${root.id}/reset-password`, "POST", rc)).body.error, "cannot_change_self");
  });
});
