// ประกาศฉุกเฉิน (AD-207) — ขึ้น manifest ทันที, ปลุกอุปกรณ์ด้วย FCM (stub), ข้อความไม่ไปกับ push, ยกเลิก/หมดอายุ, สิทธิ์ตามโครงการ
import assert from "node:assert/strict";
import { test } from "node:test";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { createTestDb, s } from "./helpers/db.mts";

const db = await createTestDb();
const { app } = await import("../src/server/app");
const { buildManifest } = await import("../src/server/manifest");
const { push } = await import("../src/server/fcm");
const pushes: { tokens: string[]; data: Record<string, string> }[] = [];
push.sendSync = async (tokens, data) => {
  pushes.push({ tokens, data });
  return { configured: true, sent: tokens.length - 1, failed: 1, invalidTokens: tokens.filter((t) => t === "dead-token") };
};

const PASSWORD = "Passw0rd-12345";
const hash = await bcrypt.hash(PASSWORD, 10);
await db.insert(s.projectRefs).values([{ projectCode: "CU", name: "จุฬา" }, { projectCode: "KU", name: "เกษตร" }]);
const users = await db
  .insert(s.users)
  .values(["project_admin", "sales"].map((role) => ({ email: `${role}@evthai.com`, displayName: role, passwordHash: hash, role: role as any })))
  .returning();
await db.insert(s.userProjects).values({ userId: users[0].id, projectCode: "CU" });
const [ann] = await db.insert(s.devices).values({ code: "ANN-1", type: "announcer", projectCode: "CU", keyHash: "a", fcmToken: "good-token" }).returning();
await db.insert(s.devices).values({ code: "ANN-2", type: "announcer", projectCode: "CU", keyHash: "b", fcmToken: "dead-token" });
await db.insert(s.devices).values({ code: "ANN-3", type: "announcer", projectCode: "CU", keyHash: "c", fcmToken: "off-token", active: false });
const [ku] = await db.insert(s.devices).values({ code: "KU-1", type: "smart_sign", projectCode: "KU", keyHash: "d", fcmToken: "ku-token" }).returning();

const cookieFor = async (role: string) =>
  (await app.request("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: `${role}@evthai.com`, password: PASSWORD }) }))
    .headers.get("set-cookie")
    ?.split(";")[0] ?? "";
const api = async (path: string, method: string, cookie: string, body?: unknown) => {
  const res = await app.request(path, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
const C = { pa: await cookieFor("project_admin"), sales: await cookieFor("sales") };
const MSG = "ถนนพญาไทปิด รถเปลี่ยนเส้นทาง";
let id = "";

test("สิทธิ์: sales ส่งไม่ได้ · project_admin ส่งโครงการอื่นไม่ได้ · ระยะเวลาต้องเป็นค่าที่กำหนด", async () => {
  assert.equal((await api("/api/admin/emergency", "POST", C.sales, { projectCode: "CU", message: MSG, durationMin: 60 })).status, 403);
  assert.equal((await api("/api/admin/emergency", "POST", C.pa, { projectCode: "KU", message: MSG, durationMin: 60 })).body.error, "invalid_project");
  assert.equal((await api("/api/admin/emergency", "POST", C.pa, { projectCode: "CU", message: MSG, durationMin: 7 })).status, 400);
});

test("ส่งแล้ว: ขึ้น manifest ของเครื่องในโครงการ · ETag เปลี่ยน · โครงการอื่นไม่เห็น", async () => {
  const before = (await buildManifest(db, ann)).etag;
  const r = await api("/api/admin/emergency", "POST", C.pa, { projectCode: "CU", message: MSG, durationMin: 60 });
  assert.equal(r.status, 201);
  id = r.body.id;
  const m = await buildManifest(db, ann);
  assert.equal(m.manifest.emergencies.length, 1);
  assert.equal(m.manifest.emergencies[0].message, MSG);
  assert.equal(m.manifest.emergencies[0].repeatEveryMin, 5);
  assert.notEqual(m.etag, before);
  assert.equal((await buildManifest(db, ku)).manifest.emergencies.length, 0);
});

test("push: ปลุกเฉพาะเครื่องที่ใช้งานในโครงการ · ไม่มีข้อความใน push · ล้าง token ที่เสีย", async () => {
  const last = pushes.at(-1)!;
  assert.deepEqual(last.tokens.sort(), ["dead-token", "good-token"]);
  assert.deepEqual(last.data, { type: "sync", reason: "emergency", id });
  assert.ok(!JSON.stringify(last).includes("พญาไท"));
  const [dead] = await db.select().from(s.devices).where(eq(s.devices.code, "ANN-2"));
  assert.equal(dead.fcmToken, null);
});

test("ยกเลิก → หายจาก manifest + ปลุกอีกครั้ง · ยกเลิกซ้ำ → 404", async () => {
  const n = pushes.length;
  assert.equal((await api(`/api/admin/emergency/${id}/cancel`, "POST", C.pa)).status, 200);
  assert.equal((await buildManifest(db, ann)).manifest.emergencies.length, 0);
  assert.equal(pushes.length, n + 1);
  assert.equal(pushes.at(-1)!.data.reason, "emergency_cancel");
  assert.equal((await api(`/api/admin/emergency/${id}/cancel`, "POST", C.pa)).status, 404);
});

test("หมดอายุ → ไม่อยู่ใน manifest · ดูย้อนหลังได้ในรายการ · audit", async () => {
  const r = await api("/api/admin/emergency", "POST", C.pa, { projectCode: "CU", message: "ทดสอบ", durationMin: 15 });
  assert.equal((await buildManifest(db, ann, new Date(Date.now() + 16 * 60e3))).manifest.emergencies.length, 0);
  const list = (await api("/api/admin/emergency", "GET", C.pa)).body.emergencies;
  assert.deepEqual(list.map((e: any) => [e.message, e.active, e.cancelled]), [["ทดสอบ", true, false], [MSG, false, true]]);
  const logs = await db.select().from(s.auditLogs).where(eq(s.auditLogs.entity, "emergency"));
  assert.deepEqual(logs.map((l: any) => l.action), ["create", "delete", "create"]);
  void r;
});
