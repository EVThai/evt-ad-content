// API โฆษณาสำหรับแอป StationAnnouncer (AD-125) — สเปก StationAnnouncer/docs/ads-api-spec.md
// key แอปเดียวใช้ได้ทุกโครงการ (AD-126) · ส่งเฉพาะที่แอปทำตามได้ (ทั้งโครงการ + ช่วงวันที่) · media_url คงที่ · โหลดสื่อได้เฉพาะในรายการ
import assert from "node:assert/strict";
import { test } from "node:test";
import bcrypt from "bcryptjs";
import { desc, eq } from "drizzle-orm";
import { createTestDb, s } from "./helpers/db.mts";

const db = await createTestDb();
const { app } = await import("../src/server/app");
const { stationAdIssues } = await import("../src/server/manifest");

const PASSWORD = "Passw0rd-12345";
await db.insert(s.projectRefs).values([{ projectCode: "CU", name: "จุฬา" }, { projectCode: "KU", name: "เกษตร" }]);
await db.insert(s.categories).values({ code: "food", nameTh: "อาหาร" });
await db.insert(s.users).values({ email: "admin@evthai.com", displayName: "Admin", passwordHash: await bcrypt.hash(PASSWORD, 10), role: "super_admin" });
const [device] = await db.insert(s.devices).values({ code: "ANN-1", type: "announcer", projectCode: "CU", keyHash: "x" }).returning();

const day = 86400e3;
const media = async (name: string, kind: "image" | "video", durationMs: number | null) =>
  (
    await db
      .insert(s.mediaAssets)
      .values({ r2Key: name, kind, mime: kind === "image" ? "image/png" : "video/mp4", originalName: name, bytes: 10, sha256: name.padEnd(64, "0").slice(0, 64), durationMs })
      .returning()
  )[0];
type Opt = Partial<typeof s.campaigns.$inferInsert> & { target?: Partial<typeof s.campaignTargets.$inferInsert>; channel?: "announcer_screen" | "smart_sign" };
const campaign = async (name: string, m: { id: string }, o: Opt = {}) => {
  const { target, channel = "announcer_screen", ...c } = o;
  const [row] = await db
    .insert(s.campaigns)
    .values({ name, kind: "system", status: "approved", startsAt: new Date(Date.now() - day), ...c })
    .returning();
  await db.insert(s.campaignTargets).values({ campaignId: row.id, projectCode: "CU", ...target });
  const [cr] = await db.insert(s.creatives).values({ campaignId: row.id, channel, mediaId: m.id }).returning();
  return { campaign: row, creative: cr };
};

const img = await media("img", "image", 7_000);
const vid = await media("vid", "video", 20_000);
const hidden = await media("hidden", "video", 20_000);
const sys = await campaign("ประกาศระบบ", img, { endsAt: new Date("2099-01-02T00:00:00+07:00") });
const ad = await campaign("โฆษณาอนาคต", vid, { kind: "network_ad", categoryCode: "food", startsAt: new Date("2099-01-01T00:00:00+07:00") });
await db.insert(s.campaignProjectApprovals).values({ campaignId: ad.campaign.id, projectCode: "CU", status: "approved" });
// ไม่ควรส่ง:
await campaign("โฆษณายังไม่อนุมัติโดยโครงการ", hidden, { kind: "network_ad", categoryCode: "food" });
await campaign("ตั้งช่วงเวลา", hidden, { dailyStart: "07:00", dailyEnd: "09:00" });
await campaign("บางวัน", hidden, { daysOfWeek: 62 });
await campaign("จำกัดรอบ", hidden, { maxPlaysPerHour: 4 });
await campaign("เจาะเครื่อง", hidden, { target: { deviceId: device.id } });
await campaign("จบแล้ว", hidden, { startsAt: new Date(Date.now() - 3 * day), endsAt: new Date(Date.now() - day) });
await campaign("ร่าง", hidden, { status: "draft" });
await campaign("จอป้ายเท่านั้น", hidden, { channel: "smart_sign" });

const adminCookie =
  (await app.request("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "admin@evthai.com", password: PASSWORD }) }))
    .headers.get("set-cookie")
    ?.split(";")[0] ?? "";
const issueKey = async (label: string) => {
  const res = await app.request("/api/admin/app-keys", { method: "POST", headers: { cookie: adminCookie, "content-type": "application/json" }, body: JSON.stringify({ label }) });
  assert.equal(res.status, 201);
  return (await res.json()) as { id: string; apiKey: string };
};
const get = (path: string, key?: string) => app.request(path, { headers: key ? { "x-api-key": key } : {} });

const first = await issueKey("แอป v1");
const KEY = first.apiKey;

test("ไม่มี key / key ผิด → 401 · key เดียวใช้ได้ทุกโครงการ · ไม่มีโครงการ → 404", async () => {
  assert.equal((await get("/api/station/projects/CU/ads")).status, 401);
  assert.equal((await get("/api/station/projects/CU/ads", "wrong-key-wrong-key-wrong-key")).status, 401);
  const ku = await get("/api/station/projects/KU/ads", KEY);
  assert.equal(ku.status, 200);
  assert.deepEqual(await ku.json(), { project_code: "KU", ads: [] });
  assert.equal((await get("/api/station/projects/NOPE/ads", KEY)).status, 404);
});

test("ส่งเฉพาะโฆษณาที่แอปทำตามได้ ตามรูปแบบสเปก · ประกาศระบบก่อนโฆษณา", async () => {
  const res = await get("/api/station/projects/CU/ads", KEY);
  assert.equal(res.status, 200);
  const body = (await res.json()) as { project_code: string; ads: Record<string, unknown>[] };
  assert.equal(body.project_code, "CU");
  assert.deepEqual(
    body.ads.map((a) => [a.ad_id, a.title, a.media_type, a.duration_seconds, a.start_date, a.end_date]),
    [
      [sys.creative.id, "ประกาศระบบ", "image", 7, new Date(Date.now() - day + 7 * 3600e3).toISOString().slice(0, 10), "2099-01-01"],
      [ad.creative.id, "โฆษณาอนาคต", "video", null, "2099-01-01", null],
    ],
  );
  assert.match(String(body.ads[0].media_url), new RegExp(`^http://localhost/api/station/projects/CU/media/${img.id}\\?v=img0{9}$`));
});

test("media_url คงที่ระหว่างคำขอ (ไม่ใช่ signed URL ใหม่ทุกครั้ง)", async () => {
  const urls = async () => ((await (await get("/api/station/projects/CU/ads", KEY)).json()) as { ads: { media_url: string }[] }).ads.map((a) => a.media_url);
  assert.deepEqual(await urls(), await urls());
});

test("ไฟล์สื่อ: ในรายการ → 302 · ไม่อยู่ในรายการ / ไม่มี key → 404 / 401", async () => {
  const ok = await get(`/api/station/projects/CU/media/${img.id}?v=x`, KEY);
  assert.equal(ok.status, 302);
  assert.match(ok.headers.get("location") ?? "", /img/);
  assert.equal((await get(`/api/station/projects/CU/media/${hidden.id}`, KEY)).status, 404);
  assert.equal((await get(`/api/station/projects/CU/media/${img.id}`)).status, 401);
});

test("หมุน key: ออกอันใหม่แล้วอันเดิมยังใช้ได้ · ยกเลิกแล้วใช้ไม่ได้ทันที · บันทึกเวลาใช้ล่าสุด", async () => {
  const second = await issueKey("แอป v2");
  assert.equal((await get("/api/station/projects/CU/ads", KEY)).status, 200);
  assert.equal((await get("/api/station/projects/CU/ads", second.apiKey)).status, 200);
  const revoke = await app.request(`/api/admin/app-keys/${first.id}/revoke`, { method: "POST", headers: { cookie: adminCookie } });
  assert.equal(revoke.status, 200);
  assert.equal((await get("/api/station/projects/CU/ads", KEY)).status, 401);
  assert.equal((await get("/api/station/projects/CU/ads", second.apiKey)).status, 200);
  const keys = ((await (await app.request("/api/admin/app-keys", { headers: { cookie: adminCookie } })).json()) as { keys: any[] }).keys;
  assert.ok(keys.every((k) => k.lastUsedAt));
  assert.deepEqual(keys.map((k) => [k.label, !!k.revokedAt]).sort(), [["แอป v1", true], ["แอป v2", false]]);
});

test("เตือนในหน้าแคมเปญ: เงื่อนไขที่จอในรถทำตามไม่ได้", () => {
  const base = { dailyStart: null, daysOfWeek: 127, maxPlaysPerHour: null };
  assert.deepEqual(stationAdIssues(base, [{ projectCode: "CU", scope: "project" }, { projectCode: "CU", scope: "stop" }]), []);
  assert.deepEqual(stationAdIssues({ dailyStart: "07:00", daysOfWeek: 62, maxPlaysPerHour: 2 }, []).length, 3);
  assert.match(stationAdIssues(base, [{ projectCode: "KU", scope: "route" }]).join(), /KU/);
});

test("บันทึกเครื่องที่ขอโฆษณา (AD-127): รหัสเครื่อง + เวอร์ชัน + โครงการล่าสุด · ตั้งชื่อได้ · ผู้ดูแลโครงการเห็นเฉพาะโครงการตัวเอง", async () => {
  const { apiKey } = await issueKey("แอปบันทึกเครื่อง");
  const dev = "6f1c2b9e-3a4d-4e5f-8a7b-9c0d1e2f3a4b";
  const ask = (code: string, headers: Record<string, string>) => app.request(`/api/station/projects/${code}/ads`, { headers: { "x-api-key": apiKey, ...headers } });
  assert.equal((await ask("CU", { "x-device-id": dev.toUpperCase(), "x-app-version": "1.2" })).status, 200);
  assert.equal((await ask("CU", { "x-device-id": "not-a-uuid" })).status, 200); // ไม่บันทึก แต่ยังได้โฆษณา
  assert.equal((await ask("CU", {})).status, 200); // แอปเวอร์ชันเก่า
  let rows = await db.select().from(s.appInstalls);
  assert.deepEqual(rows.map((r: any) => [r.installId, r.projectCode, r.appVersion, r.lastAdCount]), [[dev, "CU", "1.2", 2]]);

  // เปลี่ยนโครงการในแอป · ไม่ส่งเวอร์ชันก็คงค่าเดิม
  await ask("KU", { "x-device-id": dev });
  rows = await db.select().from(s.appInstalls);
  assert.deepEqual(rows.map((r: any) => [r.projectCode, r.appVersion, r.lastAdCount]), [["KU", "1.2", 0]]);

  const list = await (await app.request("/api/admin/app-installs", { headers: { cookie: adminCookie } })).json();
  assert.equal(list.installs[0].projectName, "เกษตร");
  assert.equal(list.installs[0].silent, false);
  const patch = (cookie: string, label: string) =>
    app.request(`/api/admin/app-installs/${rows[0].id}`, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ label }) });
  assert.equal((await patch(adminCookie, "  รถ 12 สาย 1 ")).status, 200);
  assert.equal((await db.select().from(s.appInstalls))[0].label, "รถ 12 สาย 1");

  // ผู้ดูแลโครงการ CU: เครื่องนี้อยู่ KU แล้ว → ไม่เห็น แก้ไม่ได้
  const [pa] = await db.insert(s.users).values({ email: "pa@evthai.com", displayName: "PA", passwordHash: await bcrypt.hash(PASSWORD, 10), role: "project_admin" }).returning();
  await db.insert(s.userProjects).values({ userId: pa.id, projectCode: "CU" });
  const paCookie =
    (await app.request("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "pa@evthai.com", password: PASSWORD }) }))
      .headers.get("set-cookie")
      ?.split(";")[0] ?? "";
  assert.deepEqual((await (await app.request("/api/admin/app-installs", { headers: { cookie: paCookie } })).json()).installs, []);
  assert.equal((await patch(paCookie, "x")).status, 404);
});

test("ตั้งค่าการเล่นต่อชิ้น (AD-128): วินาที · ช่วงวันที่ในช่วงแคมเปญ · ลำดับ · เปิด/ปิด — แก้ได้แม้อนุมัติแล้ว และส่งถึงแอป", async () => {
  const { apiKey } = await issueKey("แอปตั้งค่าการเล่น");
  const ads = async () => ((await (await get("/api/station/projects/CU/ads", apiKey)).json()) as { ads: any[] }).ads;
  const base = `/api/admin/campaigns/${sys.campaign.id}/creatives`;
  const call = (path: string, method: string, body?: unknown) =>
    app.request(base + path, { method, headers: { cookie: adminCookie, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const ymd = (d: Date) => new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10);
  const campStart = ymd(sys.campaign.startsAt);

  // วินาทีของภาพ (แคมเปญสถานะ approved แล้ว)
  assert.equal((await call(`/${sys.creative.id}`, "PATCH", { displayMs: 12_000 })).status, 200);
  assert.equal((await ads()).find((a) => a.ad_id === sys.creative.id).duration_seconds, 12);
  const adBase = `/api/admin/campaigns/${ad.campaign.id}/creatives/${ad.creative.id}`;
  const video = await app.request(adBase, { method: "PATCH", headers: { cookie: adminCookie, "content-type": "application/json" }, body: JSON.stringify({ displayMs: 5000 }) });
  assert.equal(video.status, 400); // วิดีโอเล่นจนจบ

  // ช่วงวันที่ต้องอยู่ในช่วงแคมเปญ · จบแล้ว = ไม่ส่ง · ล้าง = กลับมา
  assert.equal((await call(`/${sys.creative.id}`, "PATCH", { startDate: "2000-01-01" })).status, 400);
  assert.equal((await call(`/${sys.creative.id}`, "PATCH", { endDate: "2099-12-31" })).status, 400);
  assert.equal((await call(`/${sys.creative.id}`, "PATCH", { endDate: campStart })).status, 200);
  assert.equal((await ads()).some((a) => a.ad_id === sys.creative.id), false);
  assert.equal((await call(`/${sys.creative.id}`, "PATCH", { endDate: "2098-06-30" })).status, 200);
  assert.equal((await ads()).find((a) => a.ad_id === sys.creative.id).end_date, "2098-06-30");
  assert.equal((await call(`/${sys.creative.id}`, "PATCH", { endDate: null })).status, 200);
  assert.equal((await ads()).find((a) => a.ad_id === sys.creative.id).end_date, "2099-01-01");

  // ลำดับในแคมเปญ
  const img2 = await media("img2", "image", 5_000);
  const [second] = await db.insert(s.creatives).values({ campaignId: sys.campaign.id, channel: "announcer_screen", mediaId: img2.id, sortOrder: 1 }).returning();
  const order = async () => (await ads()).filter((a) => [sys.creative.id, second.id].includes(a.ad_id)).map((a) => a.ad_id);
  assert.deepEqual(await order(), [sys.creative.id, second.id]);
  assert.equal((await call("/order", "PUT", { ids: [sys.creative.id] })).status, 409); // ต้องส่งครบทุกชิ้น
  assert.equal((await call("/order", "PUT", { ids: [second.id, sys.creative.id] })).status, 200);
  assert.deepEqual(await order(), [second.id, sys.creative.id]);

  // ปิดใช้ = ไม่ส่ง
  assert.equal((await call(`/${second.id}`, "PATCH", { active: false })).status, 200);
  assert.deepEqual(await order(), [sys.creative.id]);

  // ดูตัวอย่างสื่อของชิ้นในหน้าแคมเปญ
  const preview = await call(`/${sys.creative.id}/media`, "GET");
  assert.equal(preview.status, 302);
  assert.match(preview.headers.get("location") ?? "", /img/);
});

test("อัปเดตแอป (AD-131): อัปโหลด APK → ยืนยัน → แอปเห็นเวอร์ชันล่าสุด/ดาวน์โหลด · versionCode ต้องสูงกว่าเดิม · ยกเลิกแล้วไม่ส่ง", async () => {
  const { storage } = await import("../src/server/r2");
  const uploaded = new Map<string, number>();
  storage.headObject = async (key: string) => (uploaded.has(key) ? { bytes: uploaded.get(key)!, contentType: null } : null);
  const { apiKey } = await issueKey("แอปอัปเดตตัวเอง");
  const admin = (path: string, body?: unknown) =>
    app.request(`/api/admin/app-releases${path}`, { method: "POST", headers: { cookie: adminCookie, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const latest = async () => ((await (await get("/api/station/app/latest", apiKey)).json()) as { latest: any }).latest;

  assert.equal(await latest(), null);
  assert.equal((await get("/api/station/app/latest")).status, 401);

  const up = await (await admin("/upload-url", { versionCode: 2, versionName: "1.1", notes: "แก้ลบโฆษณา", bytes: 1234 })).json();
  assert.match(up.uploadUrl, /\.apk/);
  assert.equal(await latest(), null); // ยังไม่ยืนยัน
  const [row] = await db.select().from(s.appReleases);
  assert.equal((await admin(`/${up.releaseId}/complete`, { sha256: "e".repeat(64) })).status, 409); // ยังไม่มีไฟล์
  uploaded.set(row.r2Key, 1234);
  assert.equal((await admin(`/${up.releaseId}/complete`, { sha256: "e".repeat(64) })).status, 200);

  const l = await latest();
  assert.deepEqual([l.version_code, l.version_name, l.notes, l.bytes, l.sha256], [2, "1.1", "แก้ลบโฆษณา", 1234, "e".repeat(64)]);
  assert.match(l.url, new RegExp(`/api/station/app/releases/${up.releaseId}/apk$`));
  const apk = await get(new URL(l.url).pathname, apiKey);
  assert.equal(apk.status, 302);

  // versionCode ต้องสูงกว่าทุกเวอร์ชันที่เคยอัปโหลด
  assert.equal((await admin("/upload-url", { versionCode: 2, versionName: "x", bytes: 1 })).status, 409);
  assert.equal((await admin("/upload-url", { versionCode: 1, versionName: "x", bytes: 1 })).status, 409);
  // อัปโหลดค้างไม่ถูกส่งให้แอป
  assert.equal((await admin("/upload-url", { versionCode: 3, versionName: "1.2", bytes: 1 })).status, 200);
  assert.equal((await latest()).version_code, 2);

  // ยกเลิก → ไม่ส่ง · ลิงก์เดิมดาวน์โหลดไม่ได้
  assert.equal((await admin(`/${up.releaseId}/revoke`)).status, 200);
  assert.equal(await latest(), null);
  assert.equal((await get(new URL(l.url).pathname, apiKey)).status, 404);
});

test("ลงทะเบียนเครื่องผ่าน API (AD-134): ได้ device key อัตโนมัติ · สถานะ/คำสั่งจากเว็บ · ประกาศฉุกเฉิน · ปิดใช้ · ลงทะเบียนใหม่", async () => {
  const { apiKey } = await issueKey("แอปลงทะเบียนเครื่อง");
  await db.insert(s.routeRefs).values([{ routeId: 7, projectCode: "CU", name: "สาย 7" }, { routeId: 8, projectCode: "KU", name: "สาย KU" }]);
  const dev = "0b1c2d3e-4f50-4617-8899-aabbccddeeff";
  const post = (path: string, body: unknown, key = apiKey) =>
    app.request(`/api/station${path}`, { method: "POST", headers: { "x-api-key": key, "content-type": "application/json" }, body: JSON.stringify(body) });
  const state = (deviceKey: string, headers: Record<string, string> = {}) =>
    app.request("/api/station/device/state", { headers: { "x-api-key": apiKey, "x-device-key": deviceKey, ...headers } });
  const admin = (path: string, method: string, body?: unknown) =>
    app.request(`/api/admin/app-installs${path}`, { method, headers: { cookie: adminCookie, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

  assert.equal((await post("/devices/register", { install_id: dev }, "wrong-key-wrong-key-wrong-key")).status, 401);
  assert.equal((await post("/devices/register", { install_id: "nope" })).status, 400);
  const reg = await post("/devices/register", { install_id: dev, app_version: "1.4", model: "Galaxy Tab A8" });
  assert.equal(reg.status, 201);
  const { device_id, device_key } = await reg.json();
  assert.ok(device_key.length >= 40);

  // ถามสถานะ: บันทึกโครงการ/เส้นทางที่เปิดอยู่ · ยังไม่มีคำสั่ง
  let st = await (await state(device_key, { "x-project-code": "CU", "x-route-id": "7" })).json();
  assert.deepEqual([st.device_id, st.assigned_project_code, st.assigned_route_id, st.ads_refresh_at, st.emergencies], [device_id, null, null, null, []]);
  let [row] = await db.select().from(s.appInstalls).where(eq(s.appInstalls.id, device_id));
  assert.deepEqual([row.projectCode, row.currentRouteId, row.model, row.appVersion], ["CU", 7, "Galaxy Tab A8", "1.4"]);
  assert.equal((await state("not-a-real-key-not-a-real-key")).status, 401);

  // ผู้ดูแลกำหนดโครงการ/เส้นทาง · เส้นทางต้องอยู่ในโครงการ · สั่งอัพเดตโฆษณา
  assert.equal((await admin(`/${device_id}`, "PATCH", { assignedProjectCode: "CU", assignedRouteId: 8 })).status, 400);
  assert.equal((await admin(`/${device_id}`, "PATCH", { assignedProjectCode: "CU", assignedRouteId: 7 })).status, 200);
  assert.equal((await admin(`/${device_id}/refresh-ads`, "POST")).status, 200);
  await db.insert(s.emergencyBroadcasts).values({ projectCode: "CU", message: "ถนนปิด เลี่ยงเส้นทาง", expiresAt: new Date(Date.now() + 3600e3) });
  st = await (await state(device_key, { "x-project-code": "KU" })).json(); // คนขับอยู่ KU แต่เว็บล็อก CU
  assert.deepEqual([st.assigned_project_code, st.assigned_route_id, !!st.ads_refresh_at], ["CU", 7, true]);
  assert.deepEqual(st.emergencies.map((e: any) => [e.message, e.repeat_every_min]), [["ถนนปิด เลี่ยงเส้นทาง", 5]]);
  const listed = (await (await admin("", "GET")).json()).installs.find((i: any) => i.id === device_id);
  assert.deepEqual([listed.registered, listed.assignedRouteId, listed.model], [true, 7, "Galaxy Tab A8"]);

  // เปลี่ยนโครงการ = ล้างเส้นทางเดิม
  assert.equal((await admin(`/${device_id}`, "PATCH", { assignedProjectCode: "KU" })).status, 200);
  assert.equal((await (await state(device_key)).json()).assigned_route_id, null);

  // ปิดใช้: สถานะ/โฆษณา/ลงทะเบียนใหม่ = 403
  assert.equal((await admin(`/${device_id}`, "PATCH", { disabled: true })).status, 200);
  assert.equal((await state(device_key)).status, 403);
  assert.equal((await app.request("/api/station/projects/CU/ads", { headers: { "x-api-key": apiKey, "x-device-id": dev } })).status, 403);
  assert.equal((await post("/devices/register", { install_id: dev })).status, 403);

  // เปิดใช้แล้วลงทะเบียนใหม่ (key หาย) = key ใหม่ · key เดิมใช้ไม่ได้
  assert.equal((await admin(`/${device_id}`, "PATCH", { disabled: false })).status, 200);
  const again = await (await post("/devices/register", { install_id: dev })).json();
  assert.equal(again.device_id, device_id);
  assert.equal((await state(device_key)).status, 401);
  assert.equal((await state(again.device_key)).status, 200);
  [row] = await db.select().from(s.appInstalls).where(eq(s.appInstalls.id, device_id));
  assert.equal(row.assignedProjectCode, "KU"); // การกำหนดจากเว็บยังอยู่
});

test("ประกาศฉุกเฉินเลือกเส้นทาง/เครื่องได้ (AD-136): ขึ้นเฉพาะเครื่องที่ตรง · ทั้งโครงการขึ้นทุกเครื่อง · จอป้ายได้เฉพาะทั้งโครงการ", async () => {
  const { apiKey } = await issueKey("แอปประกาศเฉพาะ");
  const { activeEmergencies } = await import("../src/server/manifest");
  await db.update(s.emergencyBroadcasts).set({ cancelledAt: new Date() });
  await db.insert(s.routeRefs).values([{ routeId: 31, projectCode: "CU", name: "สาย 31" }, { routeId: 32, projectCode: "CU", name: "สาย 32" }]);
  const reg = async (id: string) =>
    (await (await app.request("/api/station/devices/register", { method: "POST", headers: { "x-api-key": apiKey, "content-type": "application/json" }, body: JSON.stringify({ install_id: id }) })).json()) as { device_id: string; device_key: string };
  const a = await reg("11111111-2222-4333-8444-555555555555");
  const b = await reg("11111111-2222-4333-8444-666666666666");
  const seen = async (d: { device_key: string }, route: string) =>
    ((await (await app.request("/api/station/device/state", { headers: { "x-api-key": apiKey, "x-device-key": d.device_key, "x-project-code": "CU", "x-route-id": route } })).json()) as { emergencies: { message: string }[] }).emergencies.map((e) => e.message).sort();
  await seen(a, "31"); // ให้เครื่องรายงานโครงการ CU ก่อน (เลือกเครื่องได้เฉพาะเครื่องในโครงการ)
  await seen(b, "32");
  const send = (body: object) =>
    app.request("/api/admin/emergency", { method: "POST", headers: { cookie: adminCookie, "content-type": "application/json" }, body: JSON.stringify({ projectCode: "CU", durationMin: 15, ...body }) });

  assert.equal((await send({ message: "เส้นทางผิดโครงการ", routeIds: [8] })).status, 400);
  const r = await send({ message: "เฉพาะสาย 31", routeIds: [31] });
  assert.equal(r.status, 201);
  assert.equal((await r.json()).targeted, true);
  assert.equal((await send({ message: "เฉพาะเครื่อง B", appInstallIds: [b.device_id] })).status, 201);
  assert.equal((await send({ message: "ทั้งโครงการ" })).status, 201);

  assert.deepEqual(await seen(a, "31"), ["ทั้งโครงการ", "เฉพาะสาย 31"]);
  assert.deepEqual(await seen(b, "32"), ["ทั้งโครงการ", "เฉพาะเครื่อง B"]);
  assert.deepEqual(await seen(b, "31"), ["ทั้งโครงการ", "เฉพาะสาย 31", "เฉพาะเครื่อง B"]); // เปลี่ยนไปสาย 31 ก็ได้ของสาย 31
  assert.deepEqual((await activeEmergencies(db, "CU")).map((e) => e.message), ["ทั้งโครงการ"]); // จอป้าย (manifest)

  const list = (await (await app.request("/api/admin/emergency", { headers: { cookie: adminCookie } })).json()).emergencies;
  assert.deepEqual(list.slice(0, 3).map((e: any) => e.target), ["ทั้งโครงการ", `เครื่อง ${b.device_id.slice(0, 8)}`, "สาย 31"]);
});

test("ประกาศฉุกเฉินแนบรูป/วิดีโอ (AD-137): อัปโหลด → ส่ง → แอปได้ลิงก์ไฟล์ · ยกเลิกแล้วโหลดไม่ได้", async () => {
  const { storage } = await import("../src/server/r2");
  const sizes = new Map<string, number>();
  storage.headObject = async (key: string) => (sizes.has(key) ? { bytes: sizes.get(key)!, contentType: null } : null);
  const { apiKey } = await issueKey("แอปประกาศแนบไฟล์");
  await db.update(s.emergencyBroadcasts).set({ cancelledAt: new Date() });
  const reg = (await (await app.request("/api/station/devices/register", { method: "POST", headers: { "x-api-key": apiKey, "content-type": "application/json" }, body: JSON.stringify({ install_id: "22222222-3333-4444-8555-666666666666" }) })).json()) as { device_key: string };
  const admin = (path: string, body?: unknown) =>
    app.request(`/api/admin/emergency${path}`, { method: "POST", headers: { cookie: adminCookie, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

  assert.equal((await admin("/media-url", { mime: "application/pdf", bytes: 10 })).status, 400);
  const up = await (await admin("/media-url", { mime: "video/mp4", bytes: 5000 })).json();
  assert.match(up.key, /^media\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.mp4$/);
  const media = { key: up.key, mime: "video/mp4", bytes: 5000, sha256: "f".repeat(64) };
  assert.equal((await admin("", { projectCode: "CU", durationMin: 15, message: "มีไฟล์", media })).status, 409); // ยังไม่อัปโหลด
  sizes.set(up.key, 5000);
  const sent = await admin("", { projectCode: "CU", durationMin: 15, message: "ทางเลี่ยงตามแผนที่", media });
  assert.equal(sent.status, 201);
  const { id } = await sent.json();

  const st = await (await app.request("/api/station/device/state", { headers: { "x-api-key": apiKey, "x-device-key": reg.device_key, "x-project-code": "CU" } })).json();
  const e = st.emergencies.find((x: any) => x.id === id);
  assert.deepEqual([e.media.type, e.media.bytes, e.media.sha256], ["video", 5000, "f".repeat(64)]);
  assert.match(e.media.url, new RegExp(`/api/station/emergencies/${id}/media$`));
  assert.equal((await get(new URL(e.media.url).pathname, apiKey)).status, 302);

  assert.equal((await admin(`/${id}/cancel`)).status, 200);
  assert.equal((await get(new URL(e.media.url).pathname, apiKey)).status, 404);
});

test("ลบเครื่องแอปออกจากรายการ (AD-141): key ใช้ไม่ได้ทันที · แอปลงทะเบียนกลับมาเป็นเครื่องใหม่ได้", async () => {
  const { apiKey } = await issueKey("แอปลบเครื่อง");
  const register = async () =>
    (await (await app.request("/api/station/devices/register", { method: "POST", headers: { "x-api-key": apiKey, "content-type": "application/json" }, body: JSON.stringify({ install_id: "33333333-4444-4555-8666-777777777777" }) })).json()) as { device_id: string; device_key: string };
  const d = await register();
  const del = (id: string) => app.request(`/api/admin/app-installs/${id}`, { method: "DELETE", headers: { cookie: adminCookie } });
  assert.equal((await del(d.device_id)).status, 200);
  assert.equal((await del(d.device_id)).status, 404);
  assert.equal((await app.request("/api/station/device/state", { headers: { "x-api-key": apiKey, "x-device-key": d.device_key } })).status, 401);
  const again = await register();
  assert.notEqual(again.device_id, d.device_id);
  const logs = await db.select().from(s.auditLogs).where(eq(s.auditLogs.entityId, d.device_id));
  assert.ok(logs.some((l: any) => l.action === "delete"));
});

test("ประกาศทั่วไป + ฉุกเฉิน 3 ระดับ (AD-144): แอปได้ประเภทและสี · ประกาศทั่วไปไม่ไปแอปรุ่นเก่า/จอป้าย · ตั้งสีได้เฉพาะผู้ดูแลระบบ", async () => {
  const { apiKey } = await issueKey("แอปประกาศหลายแบบ");
  const { buildManifest } = await import("../src/server/manifest");
  const { ANNOUNCEMENT_DEFAULT_STYLES } = await import("@evt/ad-shared");
  await db.update(s.emergencyBroadcasts).set({ cancelledAt: new Date() });
  const reg = (await (
    await app.request("/api/station/devices/register", { method: "POST", headers: { "x-api-key": apiKey, "content-type": "application/json" }, body: JSON.stringify({ install_id: "21111111-2222-4333-8444-555555555555" }) })
  ).json()) as { device_key: string };
  type Item = { kind: string; message: string; bg_color: string; text_color: string };
  const state = async () =>
    (await (await app.request("/api/station/device/state", { headers: { "x-api-key": apiKey, "x-device-key": reg.device_key, "x-project-code": "CU" } })).json()) as {
      announcements: Item[];
      emergencies: Item[];
    };
  const send = (body: object) =>
    app.request("/api/admin/emergency", { method: "POST", headers: { cookie: adminCookie, "content-type": "application/json" }, body: JSON.stringify({ projectCode: "CU", durationMin: 15, ...body }) });

  assert.equal((await send({ kind: "urgent", message: "ประเภทผิด" })).status, 400);
  assert.equal((await send({ kind: "general", message: "ทั่วไป" })).status, 201);
  assert.equal((await send({ kind: "emergency_medium", message: "ปานกลาง" })).status, 201);
  assert.equal((await send({ message: "ไม่ระบุ = มาก (แบบเดิม)" })).status, 201);

  const st = await state();
  assert.deepEqual(
    st.announcements.map((a) => [a.kind, a.message, a.bg_color, a.text_color]),
    [
      ["general", "ทั่วไป", ANNOUNCEMENT_DEFAULT_STYLES.general.bgColor, ANNOUNCEMENT_DEFAULT_STYLES.general.textColor],
      ["emergency_medium", "ปานกลาง", ANNOUNCEMENT_DEFAULT_STYLES.emergency_medium.bgColor, ANNOUNCEMENT_DEFAULT_STYLES.emergency_medium.textColor],
      ["emergency_high", "ไม่ระบุ = มาก (แบบเดิม)", ANNOUNCEMENT_DEFAULT_STYLES.emergency_high.bgColor, ANNOUNCEMENT_DEFAULT_STYLES.emergency_high.textColor],
    ],
  );
  // แอปรุ่นเก่าอ่าน emergencies แล้วขึ้นเต็มจอทุกอัน — ไม่ได้ประกาศทั่วไป · จอป้ายก็เช่นกัน
  assert.deepEqual(st.emergencies.map((e) => e.message), ["ปานกลาง", "ไม่ระบุ = มาก (แบบเดิม)"]);
  const { manifest } = await buildManifest(db, device);
  assert.deepEqual(manifest.emergencies.map((e: { message: string }) => e.message), ["ปานกลาง", "ไม่ระบุ = มาก (แบบเดิม)"]);

  // ตั้งสี: ผิดรูปแบบ → 400 · บันทึกแล้วแอปได้สีใหม่ · project_admin ตั้งไม่ได้
  const put = (cookie: string, body: object) => app.request("/api/admin/emergency/styles", { method: "PUT", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) });
  assert.equal((await put(adminCookie, { general: { bgColor: "red", textColor: "#FFFFFF" } })).status, 400);
  const saved = await put(adminCookie, { general: { bgColor: "#123abc", textColor: "#fefefe" } });
  assert.equal(saved.status, 200);
  assert.deepEqual((await saved.json()).styles.general, { bgColor: "#123ABC", textColor: "#FEFEFE" });
  const g = (await state()).announcements.find((a) => a.kind === "general")!;
  assert.deepEqual([g.bg_color, g.text_color], ["#123ABC", "#FEFEFE"]);
  const [log] = await db.select().from(s.auditLogs).where(eq(s.auditLogs.entity, "emergency")).orderBy(desc(s.auditLogs.at)).limit(1);
  assert.match(log.detail ?? "", /สีประกาศ: ประกาศทั่วไป พื้น #123ABC/);

  await db.insert(s.users).values({ email: "pa-styles@evthai.com", displayName: "PA สี", passwordHash: await bcrypt.hash(PASSWORD, 10), role: "project_admin" });
  const paCookie =
    (await app.request("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "pa-styles@evthai.com", password: PASSWORD }) })).headers
      .get("set-cookie")
      ?.split(";")[0] ?? "";
  assert.equal((await put(paCookie, { general: { bgColor: "#000000", textColor: "#FFFFFF" } })).status, 403);
  assert.equal((await app.request("/api/admin/emergency/styles", { headers: { cookie: paCookie } })).status, 200);
});

test("คนขับเลือกโครงการ/เส้นทางในแอป (AD-148): ค่าที่กำหนดบนเว็บเปลี่ยนตาม · ตรวจโครงการ/เส้นทาง · บันทึก audit", async () => {
  const { apiKey } = await issueKey("แอปคนขับเลือกเอง");
  await db.insert(s.routeRefs).values([{ routeId: 41, projectCode: "CU", name: "สาย 41" }, { routeId: 51, projectCode: "KU", name: "สาย 51" }]);
  const reg = (await (
    await app.request("/api/station/devices/register", { method: "POST", headers: { "x-api-key": apiKey, "content-type": "application/json" }, body: JSON.stringify({ install_id: "31111111-2222-4333-8444-555555555555" }) })
  ).json()) as { device_id: string; device_key: string };
  const choose = (body: object, key = reg.device_key) =>
    app.request("/api/station/device/choice", { method: "POST", headers: { "x-api-key": apiKey, "x-device-key": key, "content-type": "application/json" }, body: JSON.stringify(body) });
  const row = async () => (await db.select().from(s.appInstalls).where(eq(s.appInstalls.id, reg.device_id)))[0];

  assert.equal((await choose({ project_code: "CU" }, "x".repeat(30))).status, 401);
  assert.equal((await choose({ project_code: "XX" })).status, 400);
  assert.equal((await choose({ project_code: "CU", route_id: 51 })).status, 400); // สาย 51 อยู่ KU

  assert.equal((await choose({ project_code: "CU", route_id: null })).status, 200);
  assert.deepEqual([(await row()).assignedProjectCode, (await row()).assignedRouteId], ["CU", null]);
  assert.equal((await choose({ project_code: "CU", route_id: 41 })).status, 200);
  const r = await row();
  assert.deepEqual([r.assignedProjectCode, r.assignedRouteId, r.projectCode, r.currentRouteId], ["CU", 41, "CU", 41]);
  // แอปเห็นค่าที่ตัวเองเลือกเป็นค่าที่กำหนด — ไม่สลับไปที่อื่น
  const st = (await (await app.request("/api/station/device/state", { headers: { "x-api-key": apiKey, "x-device-key": reg.device_key, "x-project-code": "CU", "x-route-id": "41" } })).json()) as {
    assigned_project_code: string;
    assigned_route_id: number;
  };
  assert.deepEqual([st.assigned_project_code, st.assigned_route_id], ["CU", 41]);
  const logs = await db.select().from(s.auditLogs).where(eq(s.auditLogs.entityId, reg.device_id));
  assert.ok(logs.some((l) => l.detail?.includes("คนขับเลือกในแอป") && l.detail.includes("เส้นทาง (ไม่กำหนด) → 41")));

  await db.update(s.appInstalls).set({ disabledAt: new Date() }).where(eq(s.appInstalls.id, reg.device_id));
  assert.equal((await choose({ project_code: "CU", route_id: 41 })).status, 403);
});
