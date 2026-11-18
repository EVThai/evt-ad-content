// login / logout / requireAdmin / audit / จำกัด login ผิด
import assert from "node:assert/strict";
import { test } from "node:test";
import bcrypt from "bcryptjs";
import { createTestDb, s } from "./helpers/db.mts";

const db = await createTestDb();
const { app } = await import("../src/server/app");

const PASSWORD = "Passw0rd-12345";
const hash = await bcrypt.hash(PASSWORD, 10);
await db.insert(s.projectRefs).values({ projectCode: "CU", name: "จุฬา" });
const users = await db
  .insert(s.users)
  .values([
    { email: "admin@evthai.com", displayName: "Admin", passwordHash: hash, role: "super_admin" },
    { email: "pa@evthai.com", displayName: "PA", passwordHash: hash, role: "project_admin" },
    { email: "off@evthai.com", displayName: "Off", passwordHash: hash, role: "sales", active: false },
    { email: "lock@evthai.com", displayName: "Lock", passwordHash: hash, role: "sales" },
  ])
  .returning();
await db.insert(s.userProjects).values({ userId: users[1].id, projectCode: "CU" });

const login = (email: string, password: string) =>
  app.request("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
const cookieOf = (res: Response) => res.headers.get("set-cookie")?.split(";")[0] ?? "";
const me = (cookie?: string) => app.request("/api/auth/me", { headers: cookie ? { cookie } : {} });

test("โหมดบัญชีระบบเอง: login ด้วยชื่อผู้ใช้ (บัญชี dev admin) ได้ · ไม่สนตัวพิมพ์", async () => {
  await db.insert(s.users).values({ evtUsername: "admin", displayName: "Admin (dev)", passwordHash: await bcrypt.hash("P@ssw0rd", 10), role: "super_admin" });
  const res = await app.request("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "Admin", password: "P@ssw0rd" }) });
  assert.equal(res.status, 200);
  assert.equal((await me(cookieOf(res))).status, 200);
  const bad = await app.request("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "admin", password: "wrong" }) });
  assert.equal(bad.status, 401);
});

test("ไม่มี cookie → /me 401", async () => {
  assert.equal((await me()).status, 401);
});

test("login ไม่ผ่าน: รหัสผิด / ไม่มีอีเมล / บัญชีปิด → 401 · body ผิดรูป → 400", async () => {
  assert.equal((await login("admin@evthai.com", "wrong")).status, 401);
  assert.equal((await login("nobody@evthai.com", PASSWORD)).status, 401);
  assert.equal((await login("off@evthai.com", PASSWORD)).status, 401);
  assert.equal((await app.request("/api/auth/login", { method: "POST", body: "x" })).status, 400);
});

test("login ผ่าน (อีเมลไม่สนตัวพิมพ์/ช่องว่าง) → cookie ปลอดภัย + DB เก็บ sha256", async () => {
  const res = await login(" Admin@EVThai.com ", PASSWORD);
  assert.equal(res.status, 200);
  const set = res.headers.get("set-cookie") ?? "";
  assert.match(set, /HttpOnly/i);
  assert.match(set, /SameSite=Lax/i);
  assert.match(set, /Path=\//);
  const cookie = cookieOf(res);
  const body = await (await me(cookie)).json();
  assert.equal(body.role, "super_admin");
  assert.equal(body.projectCodes, null);
  const rows = await db.select().from(s.sessions);
  assert.ok(rows.every((r: any) => r.tokenHash.length === 64 && !cookie.includes(r.tokenHash)));
});

test("project_admin ได้ projectCodes ของตัวเอง", async () => {
  const body = await (await me(cookieOf(await login("pa@evthai.com", PASSWORD)))).json();
  assert.deepEqual(body.projectCodes, ["CU"]);
});

test("logout แล้ว cookie เดิมใช้ไม่ได้", async () => {
  const cookie = cookieOf(await login("admin@evthai.com", PASSWORD));
  await app.request("/api/auth/logout", { method: "POST", headers: { cookie } });
  assert.equal((await me(cookie)).status, 401);
});

test("audit บันทึก login / login_failed / logout โดยไม่เก็บอีเมลที่พิมพ์", async () => {
  const logs = await db.select().from(s.auditLogs);
  const actions = new Set(logs.map((l: any) => l.action));
  for (const a of ["login", "login_failed", "logout"]) assert.ok(actions.has(a), a);
  assert.ok(!JSON.stringify(logs).includes("nobody@evthai.com"));
});

test("ยิง login ผิดพร้อมกัน 20 ครั้ง → ลองรหัสได้ไม่เกิน 5 ครั้ง (ที่เหลือ 429)", async () => {
  await db.insert(s.users).values({ email: "burst@evthai.com", displayName: "Burst", passwordHash: hash, role: "sales" });
  const codes = await Promise.all(Array.from({ length: 20 }, () => login("burst@evthai.com", "wrong").then((r) => r.status)));
  assert.equal(codes.filter((c) => c === 401).length, 5);
  assert.equal(codes.filter((c) => c === 429).length, 15);
});

test("safeNextPath กัน open redirect รวม tab/CR/LF", async () => {
  const { safeNextPath } = await import("../src/server/page-auth");
  for (const bad of ["//evil.com", "/\\evil.com", "/\t/evil.com", "/\n/evil.com", "/\r/evil.com", "https://evil.com", "evil.com", ""])
    assert.equal(safeNextPath(bad), "/", JSON.stringify(bad));
  assert.equal(safeNextPath("/campaigns/x?tab=1"), "/campaigns/x?tab=1");
  assert.equal(safeNextPath("/a/../users"), "/users");
});

test("ผิด 5 ครั้ง → ครั้งต่อไป 429 แม้รหัสถูก · อีเมลอื่นไม่โดน", async () => {
  for (let i = 0; i < 5; i++) assert.equal((await login("lock@evthai.com", "wrong")).status, 401);
  assert.equal((await login("lock@evthai.com", PASSWORD)).status, 429);
  assert.equal((await login("admin@evthai.com", PASSWORD)).status, 200);
});
