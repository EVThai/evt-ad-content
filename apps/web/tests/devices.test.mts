// ลงทะเบียนอุปกรณ์ + device key (AD-111) — key แสดงครั้งเดียวและใช้กับ API อุปกรณ์ได้จริง, หมุน key, ปิดใช้, สิทธิ์ตามโครงการ
import assert from "node:assert/strict";
import { test } from "node:test";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { createTestDb, s } from "./helpers/db.mts";

const db = await createTestDb();
const { app } = await import("../src/server/app");

const PASSWORD = "Passw0rd-12345";
const hash = await bcrypt.hash(PASSWORD, 10);
await db.insert(s.projectRefs).values([{ projectCode: "CU", name: "จุฬา" }, { projectCode: "KU", name: "เกษตร" }]);
await db.insert(s.stopRefs).values([
  { stopId: 101, projectCode: "CU", nameTh: "ป้าย A", lon: 100.5, lat: 13.7 },
  { stopId: 901, projectCode: "KU", nameTh: "ป้าย KU", lon: 100.5, lat: 13.8 },
]);
const users = await db
  .insert(s.users)
  .values(["super_admin", "project_admin", "sales"].map((role) => ({ email: `${role}@evthai.com`, displayName: role, passwordHash: hash, role: role as any })))
  .returning();
await db.insert(s.userProjects).values({ userId: users[1].id, projectCode: "CU" });

const cookieFor = async (role: string) =>
  (await app.request("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: `${role}@evthai.com`, password: PASSWORD }) }))
    .headers.get("set-cookie")
    ?.split(";")[0] ?? "";
const api = async (path: string, method: string, cookie: string, body?: unknown) => {
  const res = await app.request(path, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
const manifest = (key: string) => app.request("/api/device/manifest", { headers: { "x-device-key": key } });
const C = { root: await cookieFor("super_admin"), pa: await cookieFor("project_admin"), sales: await cookieFor("sales") };
let key = "";
let deviceId = "";

test("ลงทะเบียนจอป้าย: ต้องมีป้ายในโครงการ · รหัสซ้ำไม่ได้ · ได้ key ที่ใช้ดึง manifest ได้", async () => {
  assert.equal((await api("/api/admin/devices", "POST", C.pa, { code: "sign-cu-01", type: "smart_sign", projectCode: "CU" })).body.error, "stop_required");
  assert.equal((await api("/api/admin/devices", "POST", C.pa, { code: "sign-cu-01", type: "smart_sign", projectCode: "CU", stopId: 901 })).body.error, "invalid_stop");
  const r = await api("/api/admin/devices", "POST", C.pa, { code: "sign-cu-01", type: "smart_sign", projectCode: "CU", stopId: 101 });
  assert.equal(r.status, 201);
  assert.equal(r.body.code, "SIGN-CU-01");
  key = r.body.deviceKey;
  deviceId = r.body.id;
  assert.ok(key.length >= 40);
  const [row] = await db.select().from(s.devices).where(eq(s.devices.id, deviceId));
  assert.notEqual(row.keyHash, key);
  assert.equal((await manifest(key)).status, 200);
  assert.equal((await api("/api/admin/devices", "POST", C.root, { code: "SIGN-CU-01", type: "announcer", projectCode: "CU" })).body.error, "code_taken");
});

test("ลงทะเบียนรหัสเดียวกันพร้อมกัน → 201 หนึ่งครั้ง ที่เหลือ 409 (ไม่ใช่ 500)", async () => {
  const body = { code: "RACE-1", type: "announcer", projectCode: "KU" };
  const codes = await Promise.all(Array.from({ length: 4 }, () => api("/api/admin/devices", "POST", C.root, body).then((r) => r.status)));
  assert.deepEqual(codes.sort(), [201, 409, 409, 409]);
});

test("รายการไม่มี key · project_admin เห็น/ลงทะเบียนเฉพาะโครงการตัวเอง · sales เข้าไม่ได้", async () => {
  await api("/api/admin/devices", "POST", C.root, { code: "ANN-KU-01", type: "announcer", projectCode: "KU", vehicleRef: "KU-07" });
  const list = (await api("/api/admin/devices", "GET", C.pa)).body.devices;
  assert.deepEqual(list.map((d: any) => d.code), ["SIGN-CU-01"]);
  assert.ok(!JSON.stringify(list).includes(key));
  assert.equal((await api("/api/admin/devices", "POST", C.pa, { code: "X-1", type: "announcer", projectCode: "KU" })).body.error, "invalid_project");
  const ku = (await api("/api/admin/devices", "GET", C.root)).body.devices.find((d: any) => d.code === "ANN-KU-01");
  assert.equal(ku.vehicleRef, "KU-07");
  assert.equal((await api(`/api/admin/devices/${ku.id}/rotate-key`, "POST", C.pa)).status, 404);
  assert.equal((await api("/api/admin/devices", "GET", C.sales)).status, 403);
});

test("หมุน key: key เดิมใช้ไม่ได้ทันที key ใหม่ใช้ได้ · audit", async () => {
  const r = await api(`/api/admin/devices/${deviceId}/rotate-key`, "POST", C.pa);
  assert.equal((await manifest(key)).status, 401);
  assert.equal((await manifest(r.body.deviceKey)).status, 200);
  key = r.body.deviceKey;
  const logs = await db.select().from(s.auditLogs).where(eq(s.auditLogs.entityId, deviceId));
  assert.deepEqual(logs.map((l: any) => l.action), ["create", "rotate_key"]);
  assert.ok(!JSON.stringify(logs).includes(key));
});

test("ดูตัวอย่าง manifest (AD-112): ตรงกับที่เครื่องได้ · ดูวันในอนาคตได้ · ไม่อัปเดต last_seen · โครงการอื่น 404", async () => {
  const [m] = await db.insert(s.mediaAssets).values({ r2Key: "k", kind: "video", mime: "video/mp4", originalName: "a", bytes: 1, sha256: "a".repeat(64) }).returning();
  const [c] = await db.insert(s.campaigns).values({ name: "ปีใหม่", kind: "system", status: "approved", startsAt: new Date("2026-12-31T17:00:00Z") }).returning();
  await db.insert(s.campaignTargets).values({ campaignId: c.id, projectCode: "CU" });
  await db.insert(s.creatives).values({ campaignId: c.id, channel: "smart_sign", mediaId: m.id });
  await db.update(s.devices).set({ lastSeenAt: null }).where(eq(s.devices.id, deviceId));
  const now = await api(`/api/admin/devices/${deviceId}/manifest`, "GET", C.pa);
  assert.equal(now.body.manifest.items.length, 0);
  const future = await api(`/api/admin/devices/${deviceId}/manifest?at=2027-01-01`, "GET", C.pa);
  assert.equal(future.body.manifest.items.length, 1);
  assert.equal(future.body.campaignNames[c.id], "ปีใหม่");
  const [row] = await db.select().from(s.devices).where(eq(s.devices.id, deviceId));
  assert.equal(row.lastSeenAt, null);
  assert.equal((await manifest(key)).headers.get("etag"), now.body.etag);
  const ku = (await api("/api/admin/devices", "GET", C.root)).body.devices.find((d: any) => d.code === "ANN-KU-01");
  assert.equal((await api(`/api/admin/devices/${ku.id}/manifest`, "GET", C.pa)).status, 404);
  assert.equal((await api(`/api/admin/devices/${deviceId}/manifest?at=tomorrow`, "GET", C.pa)).status, 400);
});

test("สถานะ (AD-402): ไม่เคยเชื่อมต่อ → ออนไลน์หลังถาม manifest → เงียบเมื่อเกิน 6 ชม. · manifest ล่าสุดหรือยัง", async () => {
  const status = async () => (await api("/api/admin/devices?freshness=1", "GET", C.pa)).body.devices.find((d: any) => d.id === deviceId);
  await db.update(s.devices).set({ lastSeenAt: null, lastManifestEtag: null }).where(eq(s.devices.id, deviceId));
  assert.deepEqual([(await status()).health, (await status()).manifestUpToDate], ["never", null]);
  await manifest(key);
  assert.deepEqual([(await status()).health, (await status()).manifestUpToDate], ["online", true]);
  // มีแคมเปญใหม่ที่ขึ้นเครื่องนี้ → เครื่องยังไม่ได้ของใหม่จนกว่าจะถามอีกครั้ง
  const [m] = await db.select().from(s.mediaAssets).limit(1);
  const [c] = await db.insert(s.campaigns).values({ name: "ใหม่", kind: "system", status: "approved", startsAt: new Date(Date.now() - 1000) }).returning();
  await db.insert(s.campaignTargets).values({ campaignId: c.id, projectCode: "CU" });
  await db.insert(s.creatives).values({ campaignId: c.id, channel: "smart_sign", mediaId: m.id });
  assert.equal((await status()).manifestUpToDate, false);
  await manifest(key);
  assert.equal((await status()).manifestUpToDate, true);
  await db.update(s.devices).set({ lastSeenAt: new Date(Date.now() - 2 * 3600e3) }).where(eq(s.devices.id, deviceId));
  assert.equal((await status()).health, "offline");
  await db.update(s.devices).set({ lastSeenAt: new Date(Date.now() - 7 * 3600e3) }).where(eq(s.devices.id, deviceId));
  assert.equal((await status()).health, "silent");
});

test("ปิดใช้ → API อุปกรณ์ตอบ 401 · เปิดกลับใช้ได้ · จอป้ายเอาป้ายออกไม่ได้", async () => {
  await api(`/api/admin/devices/${deviceId}`, "PATCH", C.pa, { active: false });
  assert.equal((await manifest(key)).status, 401);
  await api(`/api/admin/devices/${deviceId}`, "PATCH", C.pa, { active: true });
  assert.equal((await manifest(key)).status, 200);
  assert.equal((await api(`/api/admin/devices/${deviceId}`, "PATCH", C.pa, { stopId: null })).body.error, "stop_required");
});
