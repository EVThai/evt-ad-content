// ผู้ลงโฆษณา (AD-105) — ชื่อองค์กรเท่านั้น, ชื่อซ้ำไม่ได้, ปิดใช้แทนการลบ
import assert from "node:assert/strict";
import { test } from "node:test";
import bcrypt from "bcryptjs";
import { eq, isNull } from "drizzle-orm";
import { createTestDb, s } from "./helpers/db.mts";

const db = await createTestDb();
const { app } = await import("../src/server/app");

const PASSWORD = "Passw0rd-12345";
const hash = await bcrypt.hash(PASSWORD, 10);
await db.insert(s.projectRefs).values({ projectCode: "CU", name: "จุฬา" });
const [, pa] = await db
  .insert(s.users)
  .values([
    { email: "sales@evthai.com", displayName: "Sales", passwordHash: hash, role: "sales" },
    { email: "pa@evthai.com", displayName: "PA", passwordHash: hash, role: "project_admin" },
  ])
  .returning();
await db.insert(s.userProjects).values({ userId: pa.id, projectCode: "CU" });

const cookieFor = async (email: string) =>
  (await app.request("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: PASSWORD }) }))
    .headers.get("set-cookie")
    ?.split(";")[0] ?? "";
const api = async (path: string, method: string, cookie: string, body?: unknown) => {
  const res = await app.request(path, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
const sales = await cookieFor("sales@evthai.com");

test("project_admin เห็นเฉพาะผู้ลงโฆษณาของโครงการตัวเอง · เพิ่ม/แก้ไม่ได้ (AD-124)", async () => {
  await db.insert(s.advertisers).values({ name: "จุฬา", projectCode: "CU" });
  const pa = await cookieFor("pa@evthai.com");
  assert.deepEqual((await api("/api/admin/advertisers", "GET", pa)).body.advertisers.map((a: any) => a.name), ["จุฬา"]);
  assert.equal((await api("/api/admin/advertisers", "POST", pa, { name: "x" })).status, 403);
  const [cu] = await db.select().from(s.advertisers).where(eq(s.advertisers.projectCode, "CU"));
  assert.equal((await api(`/api/admin/advertisers/${cu.id}`, "PATCH", sales, { name: "เปลี่ยน" })).body.error, "managed");
});

test("เพิ่ม → ตัดช่องว่าง · ชื่อซ้ำ (ไม่สนตัวพิมพ์) → 409 · ชื่อว่าง → 400", async () => {
  const r = await api("/api/admin/advertisers", "POST", sales, { name: "  Acme Co., Ltd.  " });
  assert.equal(r.status, 201);
  assert.equal(r.body.advertiser.name, "Acme Co., Ltd.");
  assert.equal((await api("/api/admin/advertisers", "POST", sales, { name: "acme co., ltd." })).status, 409);
  assert.equal((await api("/api/admin/advertisers", "POST", sales, { name: "   " })).status, 400);
});

test("แก้ชื่อ / ปิดใช้ · audit", async () => {
  const [a] = await db.select().from(s.advertisers).where(isNull(s.advertisers.projectCode));
  assert.equal((await api(`/api/admin/advertisers/${a.id}`, "PATCH", sales, { name: "Acme Thailand" })).status, 200);
  assert.equal((await api(`/api/admin/advertisers/${a.id}`, "PATCH", sales, { active: false })).status, 200);
  const [after] = await db.select().from(s.advertisers).where(eq(s.advertisers.id, a.id));
  assert.deepEqual([after.name, after.active], ["Acme Thailand", false]);
  const logs = await db.select().from(s.auditLogs).where(eq(s.auditLogs.entity, "advertiser"));
  assert.deepEqual(logs.map((l: any) => l.action), ["create", "update", "update"]);
  assert.equal((await api(`/api/admin/advertisers/00000000-0000-4000-8000-000000000000`, "PATCH", sales, { active: true })).status, 404);
});
