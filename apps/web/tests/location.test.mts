// พิกัดดิบจากแอป (AD-175): รับเป็นชุด · กันซ้ำ · ไม่รับเก่าเกิน 7 วัน/ล้ำอนาคต/0,0 · ตำแหน่งล่าสุด · ดูย้อนหลัง · CSV (บันทึกการใช้งาน) · สิทธิ์ · purge · ลบเครื่อง
// · AD-179 (แอปส่งทุก 1 วินาที): thin เก่ากว่า 24 ชม. เหลือ 1 จุด/30 วินาที/เครื่อง · JSON แผนที่ลดจุด (CSV ทุกจุด)
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { createTestDb, s } from "./helpers/db.mts";

const db = await createTestDb();
const { app } = await import("../src/server/app");
const { purge, rollupPlays } = await import("../src/server/jobs");
const { thinLocations, LOCATION_THIN_SECONDS } = await import("../src/server/location");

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
const register = async (installId: string) => {
  const d = (await (
    await app.request("/api/station/devices/register", {
      method: "POST",
      headers: { "x-api-key": apiKey, "content-type": "application/json" },
      body: JSON.stringify({ install_id: installId, app_version: "1.0.6", model: "Galaxy A07" }),
    })
  ).json()) as { device_id: string; device_key: string };
  await db.update(s.appInstalls).set({ projectCode: "CU", assignedProjectCode: "CU" }).where(eq(s.appInstalls.id, d.device_id));
  return d;
};
const reg = await register("33333333-0000-4000-8000-000000000001");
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

describe("แอปส่งทุก 1 วินาที (AD-179)", () => {
  const STEP = LOCATION_THIN_SECONDS * 1000;
  /** ขอบ bucket 30 วินาทีที่ใกล้ (ก่อน) เวลาที่กำหนด */
  const bucketStart = (msAgo: number) => Math.floor((Date.now() - msAgo) / STEP) * STEP;
  const rows = (installId: string, startMs: number, seconds: number[]) =>
    seconds.map((sec) => ({ appInstallId: installId, at: new Date(startMs + sec * 1000), lat: 13.7 + sec / 1e5, lng: 100.5 }));
  const secondsOf = async (installId: string, startMs: number) =>
    (await db.select({ at: s.appLocationLogs.at }).from(s.appLocationLogs).where(eq(s.appLocationLogs.appInstallId, installId)))
      .map((r) => (r.at.getTime() - startMs) / 1000)
      .sort((a, b) => a - b);

  test("thin ทุกชั่วโมง: เก่ากว่า 24 ชม. เหลือจุดแรก (ตามเวลา ไม่ใช่ลำดับที่เพิ่ม) ของแต่ละ 30 วินาที · แยกต่อเครื่อง · ไม่แตะ < 24 ชม. และ > 48 ชม.", async () => {
    const a = await register("33333333-0000-4000-8000-000000000002");
    const b = await register("33333333-0000-4000-8000-000000000003");
    const old = bucketStart(30 * 3600e3); // ~30 ชม.ก่อน
    const fresh = bucketStart(3600e3); // ~1 ชม.ก่อน (ยังละเอียด)
    const older = bucketStart(3 * 86400e3); // 3 วันก่อน — นอกช่วงรายชั่วโมง ให้ purge รายวันเก็บ
    // เพิ่มจุดท้ายก่อน (id น้อยกว่า) — จุดที่เหลือต้องเป็นจุดแรกตามเวลา
    await db.insert(s.appLocationLogs).values(rows(a.device_id, old, [29, 5, 31, 59]));
    await db.insert(s.appLocationLogs).values(rows(a.device_id, old, [0, 1, 2, 30, 60]));
    await db.insert(s.appLocationLogs).values(rows(b.device_id, old, [10, 11, 12, 40]));
    await db.insert(s.appLocationLogs).values(rows(a.device_id, fresh, [0, 1, 2, 3, 4]));
    await db.insert(s.appLocationLogs).values(rows(a.device_id, older, [0, 1, 2]));

    const r = await rollupPlays();
    assert.equal(r.locationThinned, 6 + 2);
    assert.deepEqual(await secondsOf(a.device_id, old), [
      ...[0, 1, 2, 3, 4].map((x) => x + (fresh - old) / 1000),
      0, 30, 60,
      ...[0, 1, 2].map((x) => x + (older - old) / 1000),
    ].sort((x, y) => x - y));
    assert.deepEqual(await secondsOf(b.device_id, old), [10, 40]);
    // รันซ้ำ = ไม่มีอะไรให้ลบ
    assert.equal(await thinLocations(), 0);

    // purge รายวัน thin ทั้งช่วงที่เหลือ (ช่วง 3 วันก่อน)
    const p = await purge();
    assert.equal(p.locationThinned, 2);
    assert.deepEqual((await secondsOf(a.device_id, older)).filter((x) => x < 60), [0]);
    assert.equal((await secondsOf(a.device_id, fresh)).filter((x) => x >= 0).length, 5);
  });

  test("JSON แผนที่: 1 วัน = 1 จุด/5 วินาที · 7 วัน = 1 จุด/30 วินาที · เรียงตามเวลา · CSV ยังได้ทุกจุด", async () => {
    const c = await register("33333333-0000-4000-8000-000000000004");
    const start = bucketStart(2 * 3600e3);
    await db.insert(s.appLocationLogs).values(rows(c.device_id, start, Array.from({ length: 60 }, (_, i) => 59 - i)));
    const get = async (days: number) =>
      (await (await app.request(`/api/admin/app-installs/${c.device_id}/locations?days=${days}`, { headers: { cookie: C.root } })).json()) as {
        days: number;
        points: { at: string; lat: number }[];
      };
    const secs = (p: { at: string }[]) => p.map((x) => (Date.parse(x.at) - start) / 1000);
    const d1 = await get(1);
    assert.equal(d1.days, 1);
    assert.deepEqual(secs(d1.points), [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]);
    assert.equal(d1.points[1].lat, 13.7 + 5 / 1e5);
    assert.deepEqual(secs((await get(7)).points), [0, 30]);
    const csv = await (await app.request(`/api/admin/app-installs/${c.device_id}/locations.csv?days=1`, { headers: { cookie: C.root } })).text();
    assert.equal(csv.trim().split("\r\n").length, 61);
  });
});
