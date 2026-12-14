// พิกัดดิบจากแอป (AD-175): รับเป็นชุด · กันซ้ำ · ไม่รับเก่าเกิน 7 วัน/ล้ำอนาคต/0,0 · ตำแหน่งล่าสุด · ดูย้อนหลัง · CSV (บันทึกการใช้งาน) · สิทธิ์ · purge · ลบเครื่อง
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { createTestDb, s } from "./helpers/db.mts";

const db = await createTestDb();
const { app } = await import("../src/server/app");
const { purge } = await import("../src/server/jobs");

const PASSWORD = "Passw0rd-12345";
await db.insert(s.projectRefs).values([{ projectCode: "CU", name: "จุฬา" }, { projectCode: "KU", name: "เกษตร" }]);
const hash = await bcrypt.hash(PASSWORD, 10);
const users = await db
  .insert(s.users)
  .values(["super_admin", "project_admin"].map((role) => ({ email: `${role}@evthai.com`, displayName: role, passwordHash: hash, role: role as any })))
  .returning();
await db.insert(s.userProjects).values({ userId: users[1].id, projectCode: "KU" });
const cookieFor = async (role: string) =>
  (await app.request("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: `${role}@evthai.com`, password: PASSWORD }) }))
    .headers.get("set-cookie")
    ?.split(";")[0] ?? "";
const C = { root: await cookieFor("super_admin"), pa: await cookieFor("project_admin") };
const apiKey = ((await (await app.request("/api/admin/app-keys", { method: "POST", headers: { cookie: C.root, "content-type": "application/json" }, body: JSON.stringify({ label: "t" }) })).json()) as { apiKey: string }).apiKey;
const reg = (await (
  await app.request("/api/station/devices/register", {
    method: "POST",
    headers: { "x-api-key": apiKey, "content-type": "application/json" },
    body: JSON.stringify({ install_id: "33333333-0000-4000-8000-000000000001", app_version: "1.0.6", model: "Galaxy A07" }),
  })
).json()) as { device_id: string; device_key: string };
await db.update(s.appInstalls).set({ label: "รถ 5", projectCode: "CU", assignedProjectCode: "CU" }).where(eq(s.appInstalls.id, reg.device_id));

const send = (points: unknown[], key = reg.device_key) =>
  app.request("/api/station/device/locations", { method: "POST", headers: { "x-api-key": apiKey, "x-device-key": key, "content-type": "application/json" }, body: JSON.stringify({ points }) });
const iso = (minAgo: number) => new Date(Date.now() - minAgo * 60e3).toISOString();
const pt = (minAgo: number, lat = 13.7367, lng = 100.5232, extra: Record<string, unknown> = {}) => ({ at: iso(minAgo), lat, lng, accuracy_m: 8, speed_kmh: 32.5, bearing: 90, route_id: 7, ...extra });
const install = async () => (await db.select().from(s.appInstalls).where(eq(s.appInstalls.id, reg.device_id)))[0];
const logs = async () => db.select().from(s.appLocationLogs).where(eq(s.appLocationLogs.appInstallId, reg.device_id));

describe("แอปส่งพิกัด", () => {
  test("รับเป็นชุด · ตำแหน่งล่าสุดเป็นจุดที่ใหม่สุด (ไม่ใช่ตัวท้ายของชุด) · ส่งซ้ำไม่เพิ่มแถว", async () => {
    const r = await send([pt(2, 13.7, 100.5), pt(1, 13.71, 100.51), pt(1.5, 13.705, 100.505)]);
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { accepted: 3, rejected: 0 });
    const i = await install();
    assert.deepEqual([i.locationLat, i.locationLng, i.locationAccuracyM], [13.71, 100.51, 8]);
    assert.ok(i.locationAt && Math.abs(i.locationAt.getTime() - Date.parse(iso(1))) < 5e3);
    const l = await logs();
    assert.equal(l.length, 3);
    assert.deepEqual([l[0].speedKmh, l[0].bearing, l[0].routeId], [32.5, 90, 7]);
    // ส่งชุดเดิมซ้ำ (เน็ตหลุดตอนรอคำตอบ) — ไม่เพิ่ม
    const at = l.map((x) => ({ at: x.at.toISOString(), lat: x.lat, lng: x.lng }));
    await send(at);
    assert.equal((await logs()).length, 3);
  });

  test("จุดที่เก่ากว่าตำแหน่งล่าสุด (ส่งค้างทีหลัง) ไม่ย้อนตำแหน่งล่าสุด", async () => {
    await send([pt(30, 14, 101)]);
    assert.deepEqual([(await install()).locationLat, (await install()).locationLng], [13.71, 100.51]);
  });

  test("ไม่รับ: เก่าเกิน 7 วัน · ล้ำอนาคตเกิน 10 นาที · 0,0 (ยังไม่มีสัญญาณ) — ที่เหลือในชุดยังรับ", async () => {
    const r = await send([pt(8 * 1440), pt(-20), pt(3, 0, 0), pt(0.5, 13.72, 100.52, { accuracy_m: null, speed_kmh: null, bearing: null, route_id: null })]);
    assert.deepEqual(await r.json(), { accepted: 1, rejected: 3 });
    assert.equal((await install()).locationAccuracyM, null);
  });

  test("ค่าผิดรูป = 400 · ไม่มี device key = 401 · key ผิด = 401 · เครื่องปิดใช้ = 403", async () => {
    assert.equal((await send([{ at: iso(1), lat: 91, lng: 100 }])).status, 400);
    assert.equal((await send([])).status, 400);
    assert.equal((await send([pt(1)], "")).status, 401);
    assert.equal((await send([pt(1)], "x".repeat(40))).status, 401);
    await db.update(s.appInstalls).set({ disabledAt: new Date() }).where(eq(s.appInstalls.id, reg.device_id));
    assert.equal((await send([pt(1)])).status, 403);
    await db.update(s.appInstalls).set({ disabledAt: null }).where(eq(s.appInstalls.id, reg.device_id));
  });
});

describe("หลังบ้าน", () => {
  test("รายการเครื่องมีตำแหน่งล่าสุด · ดูพิกัดย้อนหลังเรียงตามเวลา · ช่วงอื่น = 24 ชม.", async () => {
    const list = (await (await app.request("/api/admin/app-installs", { headers: { cookie: C.root } })).json()) as { installs: any[] };
    const me = list.installs.find((x) => x.id === reg.device_id);
    assert.deepEqual([me.locationLat, me.locationLng], [13.72, 100.52]);
    const r = (await (await app.request(`/api/admin/app-installs/${reg.device_id}/locations?days=99`, { headers: { cookie: C.root } })).json()) as any;
    assert.equal(r.days, 1);
    assert.equal(r.points.length, 5);
    const times = r.points.map((p: { at: string }) => Date.parse(p.at));
    assert.deepEqual(times, [...times].sort((a: number, b: number) => a - b));
  });

  test("CSV เวลาไทย + หัวภาษาไทย · การส่งออกถูกบันทึก · ผู้ดูแลโครงการอื่นไม่เห็น", async () => {
    const res = await app.request(`/api/admin/app-installs/${reg.device_id}/locations.csv?days=7`, { headers: { cookie: C.root } });
    assert.equal(res.headers.get("content-disposition"), 'attachment; filename="locations-33333333-7d.csv"');
    const lines = (await res.text()).replace(/^﻿/, "").trim().split("\r\n");
    assert.equal(lines[0], "เวลา (ไทย),ละติจูด,ลองจิจูด,ความแม่นยำ (ม.),ความเร็ว (กม./ชม.),ทิศ (องศา),เส้นทาง");
    assert.equal(lines.length, 6);
    assert.match(lines[1], /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2},14\.000000,101\.000000,8,32\.5,90,7$/);
    const [a] = await db.select().from(s.auditLogs).where(eq(s.auditLogs.action, "export"));
    assert.match(a.detail, /ส่งออกพิกัด 7 วัน · 5 จุด/);
    for (const path of ["locations", "locations.csv"])
      assert.equal((await app.request(`/api/admin/app-installs/${reg.device_id}/${path}`, { headers: { cookie: C.pa } })).status, 404);
  });

  test("purge ลบพิกัดเกิน 7 วัน · ลบเครื่อง = พิกัดหายด้วย", async () => {
    await db.insert(s.appLocationLogs).values({ appInstallId: reg.device_id, at: new Date(Date.now() - 8 * 86400e3), lat: 13, lng: 100 });
    const r = await purge();
    assert.equal(r.locationLogs, 1);
    assert.equal((await logs()).length, 5);
    await app.request(`/api/admin/app-installs/${reg.device_id}`, { method: "DELETE", headers: { cookie: C.root } });
    assert.equal((await db.select().from(s.appLocationLogs)).length, 0);
  });
});
