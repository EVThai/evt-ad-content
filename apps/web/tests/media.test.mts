// คลังสื่อ (AD-103) — ขอ URL, ตรวจขนาดใน R2 ก่อนเปิดใช้, สิทธิ์ project_admin, ลบสื่อที่ใช้อยู่ไม่ได้
// สื่ออยู่ภายใต้ผู้ลงโฆษณา (AD-124): project_admin เห็น/อัปโหลดได้เฉพาะผู้ลงโฆษณาของโครงการตัวเอง
// R2 แทนด้วย stub ใน storage (ไม่ต่อ R2 จริง)
import assert from "node:assert/strict";
import { test } from "node:test";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { createTestDb, s } from "./helpers/db.mts";

const db = await createTestDb();
const { app } = await import("../src/server/app");
const { storage } = await import("../src/server/r2");
const objects = new Map<string, number>(); // r2Key → ขนาดที่ "อัปโหลด" แล้ว
storage.headObject = async (key: string) => (objects.has(key) ? { bytes: objects.get(key)!, contentType: null } : null);

const PASSWORD = "Passw0rd-12345";
const hash = await bcrypt.hash(PASSWORD, 10);
await db.insert(s.projectRefs).values({ projectCode: "CU", name: "จุฬา" });
const [, pa] = await db
  .insert(s.users)
  .values([
    { email: "sales@evthai.com", displayName: "Sales", passwordHash: hash, role: "sales" },
    { email: "pa@evthai.com", displayName: "PA", passwordHash: hash, role: "project_admin" },
  ])
  .returning();
await db.insert(s.userProjects).values({ userId: pa.id, projectCode: "CU" });
const [acme] = await db.insert(s.advertisers).values({ name: "Acme" }).returning();
const [cuAdv] = await db.insert(s.advertisers).values({ name: "จุฬา", projectCode: "CU" }).returning();

const cookieFor = async (email: string) =>
  (await app.request("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: PASSWORD }) }))
    .headers.get("set-cookie")
    ?.split(";")[0] ?? "";
const api = async (path: string, method: string, cookie: string, body?: unknown) => {
  const res = await app.request(path, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, headers: res.headers, body: res.status === 302 ? null : await res.json() };
};
const sales = await cookieFor("sales@evthai.com");
const paC = await cookieFor("pa@evthai.com");
const SHA = "a".repeat(64);
const video = { advertiserId: acme.id, kind: "video", mime: "video/mp4", bytes: 1000, originalName: "ad.mp4", durationMs: 30000, width: 1920, height: 1080 };
const keyOf = async (id: string) => (await db.select().from(s.mediaAssets).where(eq(s.mediaAssets.id, id)))[0].r2Key;

test("ขอ URL: ชนิดไม่รองรับ / ใหญ่เกิน → 400 · ถูกต้อง → presigned PUT", async () => {
  assert.equal((await api("/api/admin/media/upload-url", "POST", sales, { ...video, mime: "video/avi" })).body.error, "unsupported_type");
  // ไฟล์เสียงล้วนเลิกใช้ (AD-122)
  assert.equal((await api("/api/admin/media/upload-url", "POST", sales, { advertiserId: acme.id, kind: "audio", mime: "audio/mpeg", bytes: 10, originalName: "a.mp3", durationMs: 1000 })).status, 400);
  // ต้องระบุผู้ลงโฆษณา (AD-124)
  const { advertiserId: _a, ...noAdv } = video;
  assert.equal((await api("/api/admin/media/upload-url", "POST", sales, noAdv)).status, 400);
  assert.equal((await api("/api/admin/media/upload-url", "POST", sales, { ...video, bytes: 300 * 1024 * 1024 })).body.error, "file_too_large");
  const spec = await api("/api/admin/media/upload-url", "POST", sales, { ...video, durationMs: 45_000, width: 1600, height: 1200 });
  assert.equal(spec.body.error, "spec_mismatch");
  assert.equal(spec.body.problems.length, 2);
  const r = await api("/api/admin/media/upload-url", "POST", sales, video);
  assert.equal(r.status, 200);
  assert.match(r.body.uploadUrl, /X-Amz-Signature=/);
  assert.equal(r.body.headers["Content-Type"], "video/mp4");
});

test("complete: ยังไม่มีไฟล์ / ขนาดไม่ตรง → 409 · ตรง → พร้อมใช้ · ซ้ำ → 404", async () => {
  const { mediaId } = (await api("/api/admin/media/upload-url", "POST", sales, video)).body;
  assert.equal((await api(`/api/admin/media/${mediaId}/complete`, "POST", sales, { sha256: SHA })).body.error, "not_uploaded");
  objects.set(await keyOf(mediaId), 999);
  assert.equal((await api(`/api/admin/media/${mediaId}/complete`, "POST", sales, { sha256: SHA })).body.error, "size_mismatch");
  objects.set(await keyOf(mediaId), 1000);
  assert.equal((await api(`/api/admin/media/${mediaId}/complete`, "POST", sales, { sha256: SHA })).status, 200);
  assert.equal((await api(`/api/admin/media/${mediaId}/complete`, "POST", sales, { sha256: SHA })).status, 404);
  const item = (await api("/api/admin/media", "GET", sales)).body.media.find((m: any) => m.id === mediaId);
  assert.deepEqual([item.ready, item.durationMs, item.width], [true, 30000, 1920]);
});

test("complete ได้เฉพาะคนที่อัปโหลด", async () => {
  const { mediaId } = (await api("/api/admin/media/upload-url", "POST", sales, video)).body;
  objects.set(await keyOf(mediaId), 1000);
  assert.equal((await api(`/api/admin/media/${mediaId}/complete`, "POST", paC, { sha256: SHA })).status, 404);
});

test("project_admin เห็น/อัปโหลด/ลบเฉพาะสื่อของผู้ลงโฆษณาโครงการตัวเอง · sales เห็นทั้งหมด · กรองตามผู้ลงโฆษณาได้", async () => {
  assert.equal((await api("/api/admin/media/upload-url", "POST", paC, { ...video, originalName: "x.mp4" })).body.error, "invalid_advertiser");
  const { mediaId } = (await api("/api/admin/media/upload-url", "POST", paC, { ...video, advertiserId: cuAdv.id, originalName: "pa.mp4" })).body;
  const paList = (await api("/api/admin/media", "GET", paC)).body.media;
  assert.deepEqual(paList.map((m: any) => m.originalName), ["pa.mp4"]);
  assert.ok((await api("/api/admin/media", "GET", sales)).body.media.length >= 4);
  assert.deepEqual((await api(`/api/admin/media?advertiserId=${cuAdv.id}`, "GET", sales)).body.media.map((m: any) => m.originalName), ["pa.mp4"]);
  const salesItem = (await api("/api/admin/media", "GET", sales)).body.media.find((m: any) => m.originalName === "ad.mp4");
  assert.equal((await api(`/api/admin/media/${salesItem.id}`, "DELETE", paC)).status, 404);
  assert.equal((await api(`/api/admin/media/${mediaId}`, "DELETE", paC)).status, 200);
  assert.equal((await api("/api/admin/media", "GET", paC)).body.media.length, 0);
});

test("ลบสื่อที่ใช้อยู่ในแคมเปญไม่ได้ · ลบแล้วอุปกรณ์/manifest ไม่เห็น", async () => {
  const ready = (await api("/api/admin/media", "GET", sales)).body.media.find((m: any) => m.ready);
  const [c] = await db.insert(s.campaigns).values({ name: "x", kind: "system", status: "approved", startsAt: new Date(Date.now() - 1000) }).returning();
  const [cr] = await db.insert(s.creatives).values({ campaignId: c.id, channel: "smart_sign", mediaId: ready.id }).returning();
  assert.equal((await api(`/api/admin/media/${ready.id}`, "DELETE", sales)).body.error, "in_use");
  // แคมเปญถูกปฏิเสธยังแก้แล้วส่งใหม่ได้ → สื่อยังถือว่าใช้อยู่
  await db.update(s.campaigns).set({ status: "rejected" }).where(eq(s.campaigns.id, c.id));
  assert.equal((await api(`/api/admin/media/${ready.id}`, "DELETE", sales)).body.error, "in_use");
  await db.update(s.campaigns).set({ status: "ended" }).where(eq(s.campaigns.id, c.id));
  assert.equal((await api(`/api/admin/media/${ready.id}`, "DELETE", sales)).status, 200);
  assert.equal((await api(`/api/admin/media/${ready.id}/preview`, "GET", sales)).status, 404);
  void cr;
});

test("preview → 302 ไป presigned URL", async () => {
  const { mediaId } = (await api("/api/admin/media/upload-url", "POST", sales, video)).body;
  objects.set(await keyOf(mediaId), 1000);
  await api(`/api/admin/media/${mediaId}/complete`, "POST", sales, { sha256: SHA });
  const r = await api(`/api/admin/media/${mediaId}/preview`, "GET", sales);
  assert.equal(r.status, 302);
  assert.match(r.headers.get("location") ?? "", /X-Amz-Signature=/);
});

test("ภาพ (AD-123): อัปโหลดพร้อมเวลาแสดง · แก้เวลาแสดงได้ · วิดีโอแก้ไม่ได้ · ส่งใน manifest", async () => {
  const image = { kind: "image", mime: "image/png", bytes: 500, originalName: "banner.png", width: 1920, height: 1080 };
  assert.equal((await api("/api/admin/media/upload-url", "POST", sales, { ...image, advertiserId: acme.id })).body.error, "spec_mismatch", "ไม่ระบุเวลาแสดง");
  const { mediaId } = (await api("/api/admin/media/upload-url", "POST", sales, { ...image, advertiserId: acme.id, durationMs: 8000 })).body;
  objects.set(await keyOf(mediaId), 500);
  assert.equal((await api(`/api/admin/media/${mediaId}/complete`, "POST", sales, { sha256: SHA })).status, 200);
  assert.equal((await api(`/api/admin/media/${mediaId}`, "PATCH", sales, { displayMs: 60_000 })).status, 400);
  assert.equal((await api(`/api/admin/media/${mediaId}`, "PATCH", sales, { displayMs: 15_000 })).status, 200);
  const item = (await api("/api/admin/media", "GET", sales)).body.media.find((m: any) => m.id === mediaId);
  assert.equal(item.durationMs, 15_000);
  const vid = (await api("/api/admin/media", "GET", sales)).body.media.find((m: any) => m.kind === "video" && m.ready);
  assert.equal((await api(`/api/admin/media/${vid.id}`, "PATCH", sales, { displayMs: 5000 })).body.error, "not_image");
  // manifest: จอได้เวลาแสดงภาพใน media.durationMs
  const { buildManifest } = await import("../src/server/manifest");
  const [c] = await db.insert(s.campaigns).values({ name: "ภาพ", kind: "system", status: "approved", startsAt: new Date(Date.now() - 1000) }).returning();
  await db.insert(s.campaignTargets).values({ campaignId: c.id, projectCode: "CU" });
  await db.insert(s.creatives).values({ campaignId: c.id, channel: "announcer_screen", mediaId });
  const [dev] = await db.insert(s.devices).values({ code: "ANN-IMG", type: "announcer", projectCode: "CU", keyHash: "img" }).returning();
  const items = (await buildManifest(db, dev)).manifest.items;
  assert.deepEqual(items.map((i) => [i.media?.kind, i.media?.durationMs]), [["image", 15_000]]);
});
