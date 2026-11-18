// API โฆษณาสำหรับแอป StationAnnouncer (AD-125) — สเปก StationAnnouncer/docs/ads-api-spec.md
// key แอปเดียวใช้ได้ทุกโครงการ (AD-126) · ส่งเฉพาะที่แอปทำตามได้ (ทั้งโครงการ + ช่วงวันที่) · media_url คงที่ · โหลดสื่อได้เฉพาะในรายการ
import assert from "node:assert/strict";
import { test } from "node:test";
import bcrypt from "bcryptjs";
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
