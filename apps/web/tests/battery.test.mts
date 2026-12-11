// ประวัติแบตเตอรี่ (AD-170): บันทึกจาก device/state ทุก ~5 นาที · สรุปรายวัน (อัตราแบตลด / เสียบไฟแต่แบตลด / ต่ำกว่า 20% / ร้อน) · วิเคราะห์ + ข้อสังเกต · CSV · สิทธิ์ · purge
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import bcrypt from "bcryptjs";
import { eq, inArray } from "drizzle-orm";
import { createTestDb, s } from "./helpers/db.mts";

const db = await createTestDb();
const { app } = await import("../src/server/app");
const { rollupPlays, purge } = await import("../src/server/jobs");
const { parseBatteryExtras } = await import("../src/server/battery");

const PASSWORD = "Passw0rd-12345";
await db.insert(s.projectRefs).values([{ projectCode: "CU", name: "จุฬา" }, { projectCode: "KU", name: "เกษตร" }]);
await db.insert(s.routeRefs).values({ routeId: 7, projectCode: "CU", name: "สาย 7" });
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
    body: JSON.stringify({ install_id: "22222222-0000-4000-8000-000000000001", app_version: "1.0.5", model: "Galaxy A07" }),
  })
).json()) as { device_id: string; device_key: string };
await db.update(s.appInstalls).set({ label: "รถ 3", projectCode: "CU", assignedProjectCode: "CU" }).where(eq(s.appInstalls.id, reg.device_id));
const logs = async () => db.select().from(s.appBatteryLogs).where(eq(s.appBatteryLogs.appInstallId, reg.device_id));
const get = async (path: string, cookie = C.root) => (await app.request(`/api/admin/app-installs${path}`, { headers: { cookie } })).json() as Promise<any>;

describe("บันทึกจาก device/state", () => {
  test("header ประกอบ: อุณหภูมิ/แหล่งไฟ/dongle — ผิดรูป = null", () => {
    const h = (o: Record<string, string>) => (n: string) => o[n];
    assert.deepEqual(parseBatteryExtras(h({ "x-battery-temp": "36.47", "x-battery-plugged": "USB", "x-dongle": "true" })), { tempC: 36.5, plugged: "usb", dongle: true });
    assert.deepEqual(parseBatteryExtras(h({ "x-battery-temp": "999", "x-battery-plugged": "solar", "x-dongle": "x" })), { tempC: null, plugged: null, dongle: null });
    assert.deepEqual(parseBatteryExtras(h({})), { tempC: null, plugged: null, dongle: null });
  });

  test("บันทึกครั้งแรกทันที · ถามซ้ำใน 5 นาที = ไม่บันทึกเพิ่ม · ครบ 5 นาที = บันทึก · เปิดเส้นทาง = on_route", async () => {
    const ask = (h: Record<string, string>) =>
      app.request("/api/station/device/state", { headers: { "x-api-key": apiKey, "x-device-key": reg.device_key, "x-battery-pct": "80", "x-battery-charging": "false", ...h } });
    await ask({ "x-battery-temp": "38.2", "x-battery-plugged": "none", "x-dongle": "true", "x-route-id": "7" });
    let l = await logs();
    assert.equal(l.length, 1);
    assert.deepEqual([l[0].pct, l[0].charging, l[0].plugged, l[0].tempC, l[0].onRoute, l[0].dongle], [80, false, "none", 38.2, true, true]);
    assert.deepEqual([l[0].routeId, l[0].appVersion], [7, "1.0.5"], "เส้นทาง + เวอร์ชันแอปที่ลงทะเบียน (AD-174)");
    await ask({});
    assert.equal((await logs()).length, 1, "ยังไม่ถึง 5 นาที");
    await db.update(s.appInstalls).set({ batteryLoggedAt: new Date(Date.now() - 5 * 60e3) }).where(eq(s.appInstalls.id, reg.device_id));
    await ask({});
    l = await logs();
    assert.equal(l.length, 2);
    assert.equal(l[1].onRoute, false, "ไม่ได้ส่ง x-route-id");
    assert.equal(l[1].routeId, null);
    // ไม่ส่ง % แบต = ไม่บันทึก
    await db.update(s.appInstalls).set({ batteryLoggedAt: null }).where(eq(s.appInstalls.id, reg.device_id));
    await app.request("/api/station/device/state", { headers: { "x-api-key": apiKey, "x-device-key": reg.device_key } });
    assert.equal((await logs()).length, 2);
    await db.delete(s.appBatteryLogs);
  });
});

describe("สรุปรายวัน + วิเคราะห์", () => {
  // เส้นเวลาวันนี้ (เวลาไทย) เริ่ม 06:00 · ทุก 5 นาที
  const day = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  const t0 = Date.parse(`${day}T06:00:00+07:00`);
  const at = (min: number) => new Date(t0 + min * 60e3);
  const base = { appInstallId: reg.device_id };

  test("อัตราแบตลด (รวม/เปิดเส้นทาง/ต่อ dongle) · นาทีไม่เสียบไฟ/เสียบไฟ · เสียบไฟแต่แบตลด · ต่ำกว่า 20% · ร้อนสุด · ข้ามช่องว่างเกิน 15 นาที", async () => {
    const rows: (typeof s.appBatteryLogs.$inferInsert)[] = [];
    // 2 ชม. ไม่เสียบไฟ เปิดเส้นทาง: ชม.แรกไม่ต่อ dongle ลด 12 %/ชม. · ชม.ที่สองต่อ dongle ลด 24 %/ชม. (100 → 88 → 64)
    for (let i = 0; i <= 24; i++)
      rows.push({ ...base, at: at(i * 5), pct: i <= 12 ? 100 - i : 88 - 2 * (i - 12), charging: false, plugged: "none", tempC: 40, onRoute: true, dongle: i > 12 });
    // 1 ชม. เสียบ USB แต่แบตยังลด (64 → 52)
    for (let j = 1; j <= 12; j++) rows.push({ ...base, at: at(120 + j * 5), pct: 64 - j, charging: true, plugged: "usb", tempC: 47, onRoute: true, dongle: true });
    // ช่องว่าง 1 ชม. (แอปปิด) แล้วไม่เสียบไฟ 25 → 20 → 19 → 15 (ลงต่ำกว่า 20% หนึ่งครั้ง)
    [25, 20, 19, 15].forEach((pct, k) => rows.push({ ...base, at: at(240 + k * 5), pct, charging: false, plugged: "none", tempC: 39, onRoute: false, dongle: false }));
    await db.insert(s.appBatteryLogs).values(rows);
    await rollupPlays();
    const [d] = await db.select().from(s.appBatteryDaily).where(eq(s.appBatteryDaily.appInstallId, reg.device_id));
    assert.equal(d.day, day);
    assert.deepEqual([d.samples, d.minPct, d.maxPct], [41, 15, 100]);
    assert.equal(Math.round(d.drainPctPerHour! * 10) / 10, 20.4, "(12 + 24 + 10) % ÷ 2.25 ชม.");
    assert.equal(d.drainOnRoutePctPerHour, 18);
    assert.equal(d.drainDonglePctPerHour, 24);
    assert.deepEqual([d.unpluggedMinutes, d.chargingMinutes, d.chargingDrainMinutes, d.lowEvents, d.maxTempC], [135, 60, 60, 1, 47]);
    await rollupPlays();
    assert.equal((await db.select().from(s.appBatteryDaily)).length, 1, "รันซ้ำไม่เพิ่มแถว");
  });

  test("หน้าวิเคราะห์: ค่าต่อเครื่อง + ข้อสังเกต (เสียบไฟแต่ลด / dongle กินเพิ่ม / ต่ำกว่า 20% / ร้อน)", async () => {
    const r = await get("/battery?days=7");
    assert.equal(r.days, 7);
    assert.equal(r.rows.length, 1);
    const x = r.rows[0];
    assert.equal(x.name, "รถ 3");
    assert.deepEqual([x.drainPctPerHour, x.drainOnRoutePctPerHour, x.drainDonglePctPerHour, x.chargingDrainMinutes, x.lowEvents, x.maxTempC, x.minPct], [20.4, 18, 24, 60, 1, 47, 15]);
    const text = r.insights.map((i: { text: string }) => i.text).join("\n");
    assert.match(text, /เสียบไฟอยู่แต่แบตยังลด 1 เครื่อง \(รถ 3\)/);
    assert.match(text, /ต่อจอ .* 24\.0 %\/ชม\. เทียบกับ.* 18\.0 %\/ชม\./);
    assert.match(text, /ต่ำกว่า 20% รวม 1 ครั้ง/);
    assert.match(text, /ร้อนถึง 45°C/);
    assert.equal((await get("/battery?days=99")).days, 7, "ช่วงอื่น = 7 วัน");
  });

  test("ผู้ดูแลโครงการอื่นไม่เห็น · CSV รายวัน (หัวตารางภาษาไทย · การส่งออกถูกบันทึก)", async () => {
    assert.equal((await get("/battery?days=7", C.pa)).rows.length, 0);
    const res = await app.request("/api/admin/app-installs/battery.csv?days=7", { headers: { cookie: C.root } });
    assert.equal(res.headers.get("content-disposition"), 'attachment; filename="battery-7d.csv"');
    const lines = (await res.text()).replace(/^﻿/, "").trim().split("\r\n");
    assert.match(lines[0], /^วันที่,เครื่อง,จำนวนจุดบันทึก,แบตต่ำสุด \(%\)/);
    assert.equal(lines[1], `${day},รถ 3,41,15,100,${lines[1].split(",")[5]},20.4,18.0,24.0,135,60,60,1,47.0`);
    const [a] = await db.select().from(s.auditLogs).where(eq(s.auditLogs.action, "export"));
    assert.match(a.detail, /ประวัติแบตเตอรี่รายวัน 7 วัน · 1 แถว/);
  });

  test("กราฟแบตของเครื่อง: 24 ชม. = จุดดิบ · 7 วัน = เฉลี่ยทุก 15 นาที · เสียบไฟ · ช่วงอื่น = 24 ชม. · โครงการอื่น = 404", async () => {
    const iso = (min: number) => at(min).toISOString();
    const raw = await get(`/${reg.device_id}/battery-history?days=1`);
    assert.deepEqual([raw.days, raw.bucketMin, raw.gapMin], [1, 0, 15]);
    const p0 = raw.points.find((p: { at: string }) => p.at === iso(0));
    assert.deepEqual(p0, { at: iso(0), pct: 100, power: false, dongle: false, tempC: 40, onRoute: true });
    assert.deepEqual([raw.points.find((p: { at: string }) => p.at === iso(125))].map((p) => [p.power, p.dongle])[0], [true, true], "เสียบ USB + dongle");
    assert.equal(raw.points.find((p: { at: string }) => p.at === iso(65)).dongle, true, "ไม่เสียบสาย + dongle");
    const week = await get(`/${reg.device_id}/battery-history?days=7`);
    assert.deepEqual([week.days, week.bucketMin, week.gapMin], [7, 15, 30]);
    // 06:00–06:14 = 100, 99, 98 → 99
    assert.deepEqual(week.points.find((p: { at: string }) => p.at === iso(0)), { at: iso(0), pct: 99, power: false, dongle: false, tempC: 40, onRoute: true });
    assert.equal((await get(`/${reg.device_id}/battery-history?days=99`)).days, 1);
    const res = await app.request(`/api/admin/app-installs/${reg.device_id}/battery-history`, { headers: { cookie: C.pa } });
    assert.equal(res.status, 404);
  });

  test("อะไรทำให้แบตลด: แยกต่อจอ/เปิดเส้นทาง/อุณหภูมิ/รุ่น เฉพาะช่วงไม่เสียบสาย · กลุ่มที่ข้อมูลไม่ถึงครึ่งชั่วโมงไม่แสดง · โครงการอื่นไม่เห็น", async () => {
    const { batteryFactors } = await import("../src/server/battery");
    const f = await batteryFactors({ projectCodes: null } as any, 7, db as any);
    const v = (factor: string, bucket: string) => f.find((r) => r.factor === factor && r.bucket === bucket);
    // ไม่ต่อจอ: ชม.แรก ลด 12 + ช่วงท้าย 25 → 15 ใน 15 นาที = 22 ÷ 1.25 ชม.
    assert.deepEqual(v("screen", "off"), { factor: "screen", bucket: "off", label: null, drainPctPerHour: 17.6, hours: 1.3, devices: 1 });
    assert.equal(v("screen", "on")!.drainPctPerHour, 24);
    assert.equal(v("route", "on")!.drainPctPerHour, 18);
    assert.equal(v("route", "off"), undefined, "15 นาที น้อยเกินไป");
    assert.equal(v("temp", "warm")!.drainPctPerHour, 20.4);
    assert.equal(v("model", "Galaxy A07")!.drainPctPerHour, 20.4);
    assert.equal(f.some((r) => r.factor === "temp" && r.bucket === "hot"), false, "ช่วงร้อน 47°C เสียบไฟอยู่ ไม่นับ");
    assert.deepEqual(await batteryFactors({ projectCodes: ["KU"] } as any, 7, db as any), []);
    assert.equal(f.some((r) => r.factor === "line" || r.factor === "version"), false, "log เก่าไม่มีเส้นทาง/เวอร์ชัน");
  });

  test("แยกตามเส้นทาง (ชื่อจาก route_refs · เส้นทางที่ไม่รู้จักใช้เลข) และเวอร์ชันแอป (AD-174)", async () => {
    const { batteryFactors } = await import("../src/server/battery");
    // อีกวัน: ชม.ละ 2 ชุด ไม่เสียบสาย — สาย 7 แอป 1.0.4 ลด 12 %/ชม. · เส้นทาง 99 (ไม่มีใน route_refs) แอป 1.0.5 ลด 6 %/ชม.
    const d0 = t0 - 86400e3;
    const rows: (typeof s.appBatteryLogs.$inferInsert)[] = [];
    for (let i = 0; i <= 12; i++) rows.push({ ...base, at: new Date(d0 + i * 300e3), pct: 90 - i, charging: false, plugged: "none", onRoute: true, routeId: 7, appVersion: "1.0.4" });
    for (let i = 0; i <= 12; i++) rows.push({ ...base, at: new Date(d0 + 3 * 3600e3 + i * 300e3), pct: 90 - Math.round(i / 2), charging: false, plugged: "none", onRoute: true, routeId: 99, appVersion: "1.0.5" });
    const ids = (await db.insert(s.appBatteryLogs).values(rows).returning({ id: s.appBatteryLogs.id })).map((r) => r.id);
    const f = await batteryFactors({ projectCodes: null } as any, 7, db as any);
    const line = f.filter((r) => r.factor === "line").map((r) => [r.bucket, r.label, r.drainPctPerHour]);
    assert.deepEqual(line, [["7", "สาย 7", 12], ["99", "เส้นทาง 99", 6]]);
    const ver = f.filter((r) => r.factor === "version").map((r) => [r.bucket, r.drainPctPerHour]);
    assert.deepEqual(ver, [["1.0.4", 12], ["1.0.5", 6]]);
    await db.delete(s.appBatteryLogs).where(inArray(s.appBatteryLogs.id, ids));
  });

  test("เครื่องที่ควรตรวจ: เสียบไฟแต่แบตลด · แบตลดเร็วต้องมีอย่างน้อย 3 เครื่องให้เทียบ · ชาร์จช้าลงเทียบช่วงก่อนหน้า", async () => {
    const { batteryChecks } = await import("../src/server/battery");
    const [c] = await batteryChecks({ projectCodes: null } as any, 7, db as any);
    assert.equal(c.name, "รถ 3");
    assert.deepEqual(c.reasons, [{ kind: "charging_drain", minutes: 55 }], "คู่จุดเสียบ USB ทั้งสองฝั่ง 11 คู่ × 5 นาที · เครื่องเดียว = ไม่เทียบแบตลดเร็ว");
    // ชาร์จช้าลง: 8–14 วันก่อน ชาร์จ 30 %/ชม. · ช่วงนี้ 10 %/ชม.
    const old = (min: number) => new Date(t0 - 10 * 86400e3 + min * 60e3);
    const now = (min: number) => at(300 + min);
    const rows: (typeof s.appBatteryLogs.$inferInsert)[] = [];
    for (let i = 0; i <= 12; i++) rows.push({ ...base, at: old(i * 5), pct: 40 + Math.round(i * 2.5), charging: true, plugged: "ac" });
    for (let i = 0; i <= 12; i++) rows.push({ ...base, at: now(i * 5), pct: 40 + Math.round(i * 0.84), charging: true, plugged: "ac" });
    await db.insert(s.appBatteryLogs).values(rows);
    const [c2] = await batteryChecks({ projectCodes: null } as any, 7, db as any);
    const slow = c2.reasons.find((r) => r.kind === "slower_charge");
    assert.deepEqual(slow, { kind: "slower_charge", beforePctPerHour: 30, nowPctPerHour: 10 });
    await db.delete(s.appBatteryLogs).where(eq(s.appBatteryLogs.charging, true));
    await db.insert(s.appBatteryLogs).values(
      Array.from({ length: 12 }, (_, j) => ({ ...base, at: at(120 + (j + 1) * 5), pct: 64 - (j + 1), charging: true, plugged: "usb", tempC: 47, onRoute: true, dongle: true })),
    );
    assert.deepEqual(await batteryChecks({ projectCodes: ["KU"] } as any, 7, db as any), []);
  });

  test("purge ลบประวัติดิบเกิน 30 วัน · สรุปรายวันยังอยู่ · ลบเครื่อง = ประวัติแบตหายด้วย", async () => {
    await db.insert(s.appBatteryLogs).values({ ...base, at: new Date(Date.now() - 31 * 86400e3), pct: 50 });
    const r = await purge();
    assert.equal(r.batteryLogs, 1);
    assert.equal((await db.select().from(s.appBatteryDaily)).length, 1);
    await app.request(`/api/admin/app-installs/${reg.device_id}`, { method: "DELETE", headers: { cookie: C.root } });
    assert.equal((await db.select().from(s.appBatteryLogs)).length, 0);
    assert.equal((await db.select().from(s.appBatteryDaily)).length, 0);
  });
});
