// พื้นที่แสดงของแคมเปญ (AD-108) — ขอบเขตต้องอยู่ในโครงการ, PR ลงได้เฉพาะโครงการเจ้าของ, ผลต่อ manifest
import assert from "node:assert/strict";
import { test } from "node:test";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { createTestDb, s } from "./helpers/db.mts";

const db = await createTestDb();
const { app } = await import("../src/server/app");
const { buildManifest } = await import("../src/server/manifest");

const PASSWORD = "Passw0rd-12345";
const hash = await bcrypt.hash(PASSWORD, 10);
await db.insert(s.projectRefs).values([{ projectCode: "CU", name: "จุฬา" }, { projectCode: "KU", name: "เกษตร" }]);
await db.insert(s.routeRefs).values([{ routeId: 1, projectCode: "CU", name: "สาย 1" }, { routeId: 9, projectCode: "KU", name: "สาย KU" }]);
await db.insert(s.stopRefs).values([
  { stopId: 101, projectCode: "CU", nameTh: "ป้าย A", lon: 100.5, lat: 13.7 },
  { stopId: 102, projectCode: "CU", nameTh: "ป้าย B", lon: 100.5, lat: 13.7 },
]);
await db.insert(s.routeStopRefs).values({ routeId: 1, stopId: 101, sequence: 1 });
const [signA] = await db.insert(s.devices).values({ code: "SIGN-A", type: "smart_sign", projectCode: "CU", stopId: 101, keyHash: "a" }).returning();
const [signB] = await db.insert(s.devices).values({ code: "SIGN-B", type: "smart_sign", projectCode: "CU", stopId: 102, keyHash: "b" }).returning();
const [, pa] = await db
  .insert(s.users)
  .values([
    { email: "root@evthai.com", displayName: "Root", passwordHash: hash, role: "super_admin" },
    { email: "pa@evthai.com", displayName: "PA", passwordHash: hash, role: "project_admin" },
  ])
  .returning();
await db.insert(s.userProjects).values({ userId: pa.id, projectCode: "CU" });
const [m] = await db.insert(s.mediaAssets).values({ r2Key: "k", kind: "video", mime: "video/mp4", originalName: "a", bytes: 1, sha256: "a".repeat(64), uploadedBy: pa.id }).returning();

const cookieFor = async (email: string) =>
  (await app.request("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: PASSWORD }) }))
    .headers.get("set-cookie")
    ?.split(";")[0] ?? "";
const api = async (path: string, method: string, cookie: string, body?: unknown) => {
  const res = await app.request(path, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
const C = { root: await cookieFor("root@evthai.com"), pa: await cookieFor("pa@evthai.com") };
const sys = (await api("/api/admin/campaigns", "POST", C.root, { name: "ระบบ", kind: "system", startDate: "2026-01-01" })).body.id;
const pr = (await api("/api/admin/campaigns", "POST", C.pa, { name: "PR", kind: "project_pr", ownerProjectCode: "CU", startDate: "2026-01-01" })).body.id;
const T = (id: string) => `/api/admin/campaigns/${id}/targets`;

test("ตัวเลือก: PR เห็นเฉพาะโครงการเจ้าของ · ระบบเห็นทุกโครงการ · โหลดสาย/ป้าย/อุปกรณ์ของโครงการ", async () => {
  assert.deepEqual((await api(`/api/admin/campaigns/${pr}/target-options`, "GET", C.pa)).body.projects.map((p: any) => p.code), ["CU"]);
  assert.deepEqual((await api(`/api/admin/campaigns/${sys}/target-options`, "GET", C.root)).body.projects.map((p: any) => p.code).sort(), ["CU", "KU"]);
  const o = (await api(`/api/admin/campaigns/${sys}/target-options?project=CU`, "GET", C.root)).body;
  assert.deepEqual([o.routes.length, o.stops.length, o.devices.length], [1, 2, 2]);
});

test("ขอบเขตต้องอยู่ในโครงการ · เลือกได้อย่างเดียวต่อแถว · ซ้ำไม่ได้", async () => {
  assert.equal((await api(T(sys), "POST", C.root, { projectCode: "CU", routeId: 9 })).body.error, "invalid_scope");
  assert.equal((await api(T(sys), "POST", C.root, { projectCode: "CU", routeId: 1, stopId: 101 })).status, 400);
  assert.equal((await api(T(sys), "POST", C.root, { projectCode: "CU", stopId: 101 })).status, 201);
  assert.equal((await api(T(sys), "POST", C.root, { projectCode: "CU", stopId: 101 })).body.error, "duplicate");
  assert.equal((await api(T(pr), "POST", C.pa, { projectCode: "KU" })).body.error, "invalid_project");
});

test("ผลต่อ manifest: target ป้าย 101 → จอที่ป้าย A เห็น ป้าย B ไม่เห็น", async () => {
  await db.insert(s.creatives).values({ campaignId: sys, channel: "smart_sign", mediaId: m.id });
  await db.update(s.campaigns).set({ status: "approved" }).where(eq(s.campaigns.id, sys));
  assert.equal((await buildManifest(db, signA)).manifest.items.length, 1);
  assert.equal((await buildManifest(db, signB)).manifest.items.length, 0);
});

test("แคมเปญที่อนุมัติแล้วแก้พื้นที่ไม่ได้ · ลบแถวได้เมื่อเป็นร่าง", async () => {
  const [t] = (await api(T(sys), "GET", C.root)).body.targets;
  assert.equal(t.label, "ป้าย: ป้าย A");
  assert.equal((await api(`${T(sys)}/${t.id}`, "DELETE", C.root)).body.error, "not_editable");
  await db.update(s.campaigns).set({ status: "draft" }).where(eq(s.campaigns.id, sys));
  assert.equal((await api(`${T(sys)}/${t.id}`, "DELETE", C.root)).status, 200);
  assert.equal((await api(T(sys), "GET", C.root)).body.targets.length, 0);
});
