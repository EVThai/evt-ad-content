// ประวัติการเล่นโฆษณาของแอป StationAnnouncer (AD-163): ส่งเป็นชุด → กันซ้ำ → ไม่รับโฆษณานอกโครงการ/log เก่า → rollup → รายงานรวมกับอุปกรณ์
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { createTestDb, s } from "./helpers/db.mts";

const db = await createTestDb();
const { app } = await import("../src/server/app");
const { rollupPlays, purge } = await import("../src/server/jobs");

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

// แคมเปญ CU + แคมเปญ KU
const [cuCamp] = await db.insert(s.campaigns).values({ name: "กาแฟ CU", kind: "network_ad", status: "approved", startsAt: new Date(Date.now() - 40 * 86400e3) }).returning();
const [kuCamp] = await db.insert(s.campaigns).values({ name: "ร้าน KU", kind: "network_ad", status: "approved", startsAt: new Date(Date.now() - 40 * 86400e3) }).returning();
await db.insert(s.campaignTargets).values([{ campaignId: cuCamp.id, projectCode: "CU" }, { campaignId: kuCamp.id, projectCode: "KU" }]);
const [cuAd] = await db.insert(s.creatives).values({ campaignId: cuCamp.id, channel: "smart_sign", text: "x" }).returning();
const [kuAd] = await db.insert(s.creatives).values({ campaignId: kuCamp.id, channel: "smart_sign", text: "y" }).returning();

const apiKey = ((await (await app.request("/api/admin/app-keys", { method: "POST", headers: { cookie: C.root, "content-type": "application/json" }, body: JSON.stringify({ label: "test" }) })).json()) as { apiKey: string }).apiKey;
const station = (path: string, body: unknown, deviceKey?: string) =>
  app.request(`/api/station${path}`, {
    method: "POST",
    headers: { "x-api-key": apiKey, "content-type": "application/json", ...(deviceKey ? { "x-device-key": deviceKey } : {}) },
    body: JSON.stringify(body),
  });
const INSTALL = "11111111-2222-4333-8444-555555555555";
const reg = (await (await station("/devices/register", { install_id: INSTALL, model: "Galaxy A07" })).json()) as { device_id: string; device_key: string };
const KEY = reg.device_key;
await station("/device/choice", { project_code: "CU", route_id: 7, plate_number: "1กข 1234" }, KEY);
await db.update(s.appInstalls).set({ label: "รถ 12" }).where(eq(s.appInstalls.id, reg.device_id));

const yesterday = new Date(Date.now() - 86400e3);
const log = (id: string, o: Partial<{ ad_id: string; project_code: string; started_at: string; played_ms: number; completed: boolean; route_id: number | null }> = {}) => ({
  client_log_id: id,
  ad_id: cuAd.id,
  project_code: "CU",
  route_id: 7,
  started_at: yesterday.toISOString(),
  played_ms: 10000,
  completed: true,
  ...o,
});
const send = async (logs: unknown[], key = KEY) => {
  const r = await station("/device/play-logs", { logs }, key);
  return { status: r.status, body: (await r.json()) as { accepted: number; rejected: string[] } };
};
const report = async (cookie: string, qs: string) => {
  const res = await app.request(`/api/admin/reports/plays?${qs}`, { headers: { cookie } });
  return { status: res.status, body: (await res.json()) as { rows: any[] } };
};
const bkk = (d: Date) => new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10);
const range = `from=${bkk(new Date(Date.now() - 40 * 86400e3))}&to=${bkk(new Date())}`;

describe("รับ log จากแอป", () => {
  test("รับเป็นชุด · บันทึก install_id/โครงการ/เส้นทาง · ส่งซ้ำไม่นับซ้ำ", async () => {
    const r = await send([log("a"), log("b", { completed: false, played_ms: 3000 }), log("c", { route_id: null })]);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { accepted: 3, rejected: [] });
    const again = await send([log("a"), log("b")]);
    assert.deepEqual(again.body, { accepted: 2, rejected: [] }, "ส่งซ้ำได้ ตอบรับเหมือนเดิม");
    const rows = await db.select().from(s.appPlayLogs);
    assert.equal(rows.length, 3);
    assert.ok(rows.every((x) => x.installId === INSTALL && x.projectCode === "CU"));
    assert.deepEqual(rows.map((x) => x.routeId).sort(), [7, 7, null].sort());
  });

  test("โฆษณาที่ไม่ได้ target โครงการนั้น / ไม่มีอยู่ / log เก่าเกิน 5 วัน / ล้ำอนาคต → rejected (ส่วนที่เหลือยังรับ)", async () => {
    const r = await send([
      log("ku-in-cu", { ad_id: kuAd.id }),
      log("missing", { ad_id: "00000000-0000-4000-8000-000000000000" }),
      log("old", { started_at: new Date(Date.now() - 5 * 86400e3 - 60e3).toISOString() }),
      log("future", { started_at: new Date(Date.now() + 3600e3).toISOString() }),
      log("ok-ku", { ad_id: kuAd.id, project_code: "KU", route_id: null }),
    ]);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { accepted: 1, rejected: ["ku-in-cu", "missing", "old", "future"] });
  });

  test("body ผิด → 400 · ไม่มี device key → 401 · เครื่องถูกปิดใช้ → 403", async () => {
    assert.equal((await send([])).status, 400);
    assert.equal((await send([log("x", { played_ms: -1 })])).status, 400);
    assert.equal((await send([{ ...log("x"), ad_id: "not-a-uuid" }])).status, 400);
    assert.equal((await station("/device/play-logs", { logs: [log("x")] })).status, 401);
    await db.update(s.appInstalls).set({ disabledAt: new Date() }).where(eq(s.appInstalls.id, reg.device_id));
    assert.equal((await send([log("x")])).status, 403);
    await db.update(s.appInstalls).set({ disabledAt: null }).where(eq(s.appInstalls.id, reg.device_id));
  });
});

describe("สรุปยอด + รายงาน", () => {
  test("rollup → app_play_daily แยกตามโครงการ · log ที่ส่งช้าหลายวันก็ถูกนับ", async () => {
    // เล่นเมื่อ 4 วันก่อน แต่เพิ่งส่งมาวันนี้ (แอปออฟไลน์)
    await send([log("late", { started_at: new Date(Date.now() - 4 * 86400e3).toISOString() })]);
    await rollupPlays();
    const daily = await db.select().from(s.appPlayDaily);
    const cu = daily.filter((d) => d.projectCode === "CU");
    assert.deepEqual(
      cu.map((d) => [d.day, d.plays, d.completedPlays, d.totalMs]).sort(),
      [
        [bkk(yesterday), 3, 2, 23000],
        [bkk(new Date(Date.now() - 4 * 86400e3)), 1, 1, 10000],
      ].sort(),
    );
    assert.equal(daily.filter((d) => d.projectCode === "KU").length, 1);
    await rollupPlays();
    assert.equal((await db.select().from(s.appPlayDaily)).length, daily.length, "รันซ้ำไม่เพิ่มแถว");
  });

  test("รายงานแยกตามอุปกรณ์: ชื่อเครื่อง · ทะเบียน แยกแถวตามโครงการ · แคมเปญรวมยอด", async () => {
    const dev = (await report(C.root, `${range}&groupBy=device`)).body.rows;
    assert.deepEqual(
      dev.map((x) => [x.label, x.sub, x.plays, x.devices]),
      [
        ["รถ 12 · 1กข 1234", "จุฬา", 4, 1],
        ["รถ 12 · 1กข 1234", "เกษตร", 1, 1],
      ],
    );
    assert.notEqual(dev[0].key, dev[1].key);
    const camp = (await report(C.root, `${range}&groupBy=campaign`)).body.rows;
    assert.deepEqual(camp.map((x) => [x.label, x.plays, x.completedPlays, x.totalSeconds]), [["กาแฟ CU", 4, 3, 33], ["ร้าน KU", 1, 1, 10]]);
  });

  test("ผู้ดูแลโครงการ KU เห็นเฉพาะยอดในโครงการ KU", async () => {
    const r = await report(C.pa, `${range}&groupBy=campaign`);
    assert.deepEqual(r.body.rows.map((x) => [x.label, x.plays]), [["ร้าน KU", 1]]);
  });

  test("รายงานตามผู้ลงโฆษณา (AD-165): ผู้ลงโฆษณา → โฆษณา → แยกโครงการ · อุปกรณ์นับไม่ซ้ำ · ไม่มีผู้ลงโฆษณาอยู่ท้าย · CSV เป็นนาที", async () => {
    const [adv] = await db.insert(s.advertisers).values({ name: "ร้านกาแฟ" }).returning();
    await db.update(s.campaigns).set({ advertiserId: adv.id }).where(eq(s.campaigns.id, cuCamp.id));
    // แคมเปญกาแฟขยายไป KU แล้วรถคันเดิมเปิดโครงการ KU เล่นโฆษณาชิ้นเดียวกัน 2 ครั้ง (วันนี้)
    await db.insert(s.campaignTargets).values({ campaignId: cuCamp.id, projectCode: "KU" });
    const now = new Date(Date.now() - 60e3).toISOString();
    assert.equal((await send([log("cu-ad-in-ku-1", { project_code: "KU", route_id: null, started_at: now }), log("cu-ad-in-ku-2", { project_code: "KU", route_id: null, started_at: now, completed: false, played_ms: 2000 })])).body.accepted, 2);
    await rollupPlays();

    const rows = (await report(C.root, `${range}&groupBy=ad`)).body.rows;
    assert.deepEqual(
      rows.map((r) => [r.level, r.advertiserName, r.adLabel, r.projectName, r.plays, r.completedPlays, r.totalSeconds, r.devices]),
      [
        ["advertiser", "ร้านกาแฟ", null, null, 6, 4, 45, 1],
        ["ad", "ร้านกาแฟ", "x", null, 6, 4, 45, 1], // เครื่องเดียวทั้งสองโครงการ → 1 ไม่ใช่ 2
        ["project", "ร้านกาแฟ", "x", "จุฬา", 4, 3, 33, 1],
        ["project", "ร้านกาแฟ", "x", "เกษตร", 2, 1, 12, 1],
        ["advertiser", "ไม่ระบุผู้ลงโฆษณา", null, null, 1, 1, 10, 1],
        ["ad", "ไม่ระบุผู้ลงโฆษณา", "y", null, 1, 1, 10, 1],
        ["project", "ไม่ระบุผู้ลงโฆษณา", "y", "เกษตร", 1, 1, 10, 1],
      ],
    );
    assert.equal(rows[1].campaignName, "กาแฟ CU");
    assert.equal(new Set(rows.map((r) => r.key)).size, rows.length, "key ไม่ซ้ำ");

    // ผู้ดูแล KU เห็นเฉพาะยอดในโครงการ KU ของทุกผู้ลงโฆษณา
    const pa = (await report(C.pa, `${range}&groupBy=ad`)).body.rows;
    assert.deepEqual(pa.filter((r) => r.level === "project").map((r) => [r.advertiserName, r.projectName, r.plays]), [["ร้านกาแฟ", "เกษตร", 2], ["ไม่ระบุผู้ลงโฆษณา", "เกษตร", 1]]);

    const csv = await (await app.request(`/api/admin/reports/plays?${range}&groupBy=ad&format=csv`, { headers: { cookie: C.root } })).text();
    const lines = csv.replace(/^﻿/, "").trim().split("\r\n");
    assert.equal(lines[0], "ผู้ลงโฆษณา,แคมเปญ,โฆษณา,โครงการ,จำนวนครั้งที่เล่น,เล่นจบ,เวลาเล่นรวม (นาที),จำนวนอุปกรณ์");
    assert.deepEqual(lines.slice(1, 4), ["ร้านกาแฟ,กาแฟ CU,x,ทุกโครงการ,6,4,0.8,1", "ร้านกาแฟ,กาแฟ CU,x,จุฬา,4,3,0.6,1", "ร้านกาแฟ,กาแฟ CU,x,เกษตร,2,1,0.2,1"]);
  });

  test("ลบเครื่องออกจากรายการ → ยอดยังอยู่ (ชื่อ: เครื่องที่ลบแล้ว)", async () => {
    assert.equal((await app.request(`/api/admin/app-installs/${reg.device_id}`, { method: "DELETE", headers: { cookie: C.root } })).status, 200);
    const dev = (await report(C.root, `${range}&groupBy=device&projectCode=CU`)).body.rows;
    assert.deepEqual(dev.map((x) => [x.label, x.plays]), [["เครื่องที่ลบแล้ว 11111111", 4]]);
  });

  test("purge ลบ log ดิบเก่ากว่า 7 วัน (Supabase Free) · สรุปรายวันยังอยู่ · ระยะรับสั้นกว่าระยะเก็บ ≥ 2 วัน", async () => {
    const { PLAY_LOG_MAX_AGE_DAYS, PLAY_LOG_RETENTION_DAYS } = await import("../src/server/play-retention");
    assert.equal(PLAY_LOG_RETENTION_DAYS, 7);
    assert.ok(PLAY_LOG_RETENTION_DAYS - PLAY_LOG_MAX_AGE_DAYS >= 2, "rollup สรุปใหม่ PLAY_LOG_MAX_AGE_DAYS + 1 วัน ต้องมี log ดิบครบ");
    const old = { installId: INSTALL, creativeId: cuAd.id, projectCode: "CU", playedMs: 1, completed: true };
    await db.insert(s.appPlayLogs).values([
      { ...old, clientLogId: "8-days", startedAt: new Date(Date.now() - 8 * 86400e3) },
      { ...old, clientLogId: "6-days", startedAt: new Date(Date.now() - 6 * 86400e3) },
    ]);
    const dailyBefore = (await db.select().from(s.appPlayDaily)).length;
    const r = await purge();
    assert.equal(r.appPlayLogs, 1);
    const left = (await db.select({ id: s.appPlayLogs.clientLogId }).from(s.appPlayLogs)).map((x) => x.id);
    assert.ok(left.includes("6-days") && !left.includes("8-days"));
    assert.equal((await db.select().from(s.appPlayDaily)).length, dailyBefore);
  });
});
