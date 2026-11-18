// creative ต่อช่องทาง (AD-107) — ชนิดสื่อตามช่องทาง, สื่อต้องพร้อม, แก้ได้เฉพาะแคมเปญที่แก้ได้, ผลต่อ manifest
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
await db.insert(s.projectRefs).values({ projectCode: "CU", name: "จุฬา" });
const [root, pa] = await db
  .insert(s.users)
  .values([
    { email: "root@evthai.com", displayName: "Root", passwordHash: hash, role: "super_admin" },
    { email: "pa@evthai.com", displayName: "PA", passwordHash: hash, role: "project_admin" },
  ])
  .returning();
await db.insert(s.userProjects).values({ userId: pa.id, projectCode: "CU" });
const media = async (kind: string, mime: string, ready = true, uploadedBy = root.id) =>
  (await db.insert(s.mediaAssets).values({ r2Key: `${kind}-${Math.random()}`, kind, mime, originalName: kind, bytes: 1, sha256: ready ? "a".repeat(64) : null, uploadedBy }).returning())[0];
const video = await media("video", "video/mp4");
const audio = await media("audio", "audio/mpeg");
const pending = await media("video", "video/mp4", false);
const paVideo = await media("video", "video/mp4", true, pa.id);

const cookieFor = async (email: string) =>
  (await app.request("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: PASSWORD }) }))
    .headers.get("set-cookie")
    ?.split(";")[0] ?? "";
const api = async (path: string, method: string, cookie: string, body?: unknown) => {
  const res = await app.request(path, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
const C = { root: await cookieFor("root@evthai.com"), pa: await cookieFor("pa@evthai.com") };
const campId = (await api("/api/admin/campaigns", "POST", C.root, { name: "ประกาศ", kind: "system", startDate: "2026-01-01" })).body.id;
const prId = (await api("/api/admin/campaigns", "POST", C.pa, { name: "PR", kind: "project_pr", ownerProjectCode: "CU", startDate: "2026-01-01" })).body.id;
const base = `/api/admin/campaigns/${campId}/creatives`;
// สื่ออยู่ภายใต้ผู้ลงโฆษณา (AD-124): ประกาศระบบ → ผู้ลงโฆษณา EVT · PR → ผู้ลงโฆษณาของโครงการ (ระบบสร้างให้อัตโนมัติ)
const advOf = async (id: string) => (await db.select().from(s.campaigns).where(eq(s.campaigns.id, id)))[0].advertiserId;
const evtAdv = await advOf(campId);
const cuAdv = await advOf(prId);
for (const m of [video, audio, pending]) await db.update(s.mediaAssets).set({ advertiserId: evtAdv }).where(eq(s.mediaAssets.id, m.id));
await db.update(s.mediaAssets).set({ advertiserId: cuAdv }).where(eq(s.mediaAssets.id, paVideo.id));

test("ชนิดสื่อต้องตรงช่องทาง · ช่องทางเสียงล้วนเลิกใช้ (AD-122) · ต้องมีสื่อหรือข้อความ", async () => {
  assert.equal((await api(base, "POST", C.root, { channel: "smart_sign", mediaId: video.id })).status, 201);
  assert.equal((await api(base, "POST", C.root, { channel: "announcer_screen", mediaId: video.id })).status, 201);
  assert.equal((await api(base, "POST", C.root, { channel: "announcer_screen", text: "ประกาศวิ่ง" })).status, 201);
  assert.equal((await api(base, "POST", C.root, { channel: "announcer_audio", mediaId: audio.id })).status, 400);
  assert.match((await api(base, "POST", C.root, { channel: "smart_sign", mediaId: audio.id })).body.message, /audio/);
  assert.match((await api(base, "POST", C.root, { channel: "announcer_screen", mediaId: audio.id })).body.message, /audio/);
  assert.match((await api(base, "POST", C.root, { channel: "smart_sign", text: "  " })).body.message, /อย่างน้อย/);
});

test("ผู้ลงโฆษณาอัตโนมัติ: ระบบ = EVT · PR = ของโครงการ (AD-124)", async () => {
  const advs = await db.select().from(s.advertisers);
  assert.equal(advs.find((a: any) => a.id === evtAdv)?.isEvt, true);
  assert.equal(advs.find((a: any) => a.id === cuAdv)?.projectCode, "CU");
});

test("สื่อยังอัปโหลดไม่เสร็จใช้ไม่ได้ · ใช้ได้เฉพาะสื่อของผู้ลงโฆษณาของแคมเปญ", async () => {
  assert.equal((await api(base, "POST", C.root, { channel: "smart_sign", mediaId: pending.id })).body.error, "invalid_media");
  const prBase = `/api/admin/campaigns/${prId}/creatives`;
  assert.equal((await api(prBase, "POST", C.pa, { channel: "smart_sign", mediaId: video.id })).body.error, "invalid_media");
  assert.equal((await api(prBase, "POST", C.pa, { channel: "smart_sign", mediaId: paVideo.id })).status, 201);
  assert.equal((await api(base, "POST", C.pa, { channel: "smart_sign", text: "x" })).status, 404); // PA มองไม่เห็นแคมเปญระบบที่ไม่ได้ลง CU
});

test("ผลต่อ manifest: ปิดใช้แล้วไม่ขึ้น", async () => {
  await db.update(s.campaigns).set({ status: "approved" }).where(eq(s.campaigns.id, campId));
  await db.insert(s.campaignTargets).values({ campaignId: campId, projectCode: "CU" });
  const [sign] = await db.insert(s.devices).values({ code: "S1", type: "smart_sign", projectCode: "CU", keyHash: "h" }).returning();
  assert.equal((await buildManifest(db, sign)).manifest.items.length, 1);
  await db.update(s.campaigns).set({ status: "draft" }).where(eq(s.campaigns.id, campId));
  const list = (await api(base, "GET", C.root)).body.creatives;
  const signCreative = list.find((c: any) => c.channel === "smart_sign");
  assert.equal((await api(`${base}/${signCreative.id}`, "PATCH", C.root, { active: false })).status, 200);
  await db.update(s.campaigns).set({ status: "approved" }).where(eq(s.campaigns.id, campId));
  assert.equal((await buildManifest(db, sign)).manifest.items.length, 0);
});

test("แคมเปญที่อนุมัติแล้วแก้ creative ไม่ได้ · ลบชิ้นที่เคยเล่นไม่ได้", async () => {
  assert.equal((await api(base, "POST", C.root, { channel: "smart_sign", text: "x" })).body.error, "not_editable");
  await db.update(s.campaigns).set({ status: "draft" }).where(eq(s.campaigns.id, campId));
  const list = (await api(base, "GET", C.root)).body.creatives;
  const played = list.find((c: any) => c.channel === "announcer_screen" && c.media);
  const [dev] = await db.select().from(s.devices);
  await db.insert(s.playLogs).values({ deviceId: dev.id, clientLogId: "1", creativeId: played.id, startedAt: new Date(), playedMs: 1, completed: true });
  assert.equal((await api(`${base}/${played.id}`, "DELETE", C.root)).body.error, "has_play_logs");
  const text = list.find((c: any) => c.channel === "announcer_screen" && !c.media);
  assert.equal((await api(`${base}/${text.id}`, "DELETE", C.root)).status, 200);
});
