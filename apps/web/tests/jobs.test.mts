// งานเบื้องหลัง: purge-media (AD-403) — ลบ object ใน R2 ของสื่อที่ลบเกินระยะ/อัปโหลดค้าง · ผ่าน /api/cron ต้องมี secret
import assert from "node:assert/strict";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { createTestDb, s } from "./helpers/db.mts";

const db = await createTestDb();
process.env.CRON_SECRET = "test-cron-secret-0123456789";
const { app } = await import("../src/server/app");
const { storage } = await import("../src/server/r2");
const deleted: string[] = [];
storage.deleteObject = async (key: string) => void deleted.push(key);

const DAY = 86400e3;
const ago = (days: number) => new Date(Date.now() - days * DAY);
const media = async (key: string, extra: object) =>
  (await db.insert(s.mediaAssets).values({ r2Key: key, kind: "video", mime: "video/mp4", originalName: key, bytes: 1, ...extra }).returning())[0];

const oldDeleted = await media("old-deleted", { sha256: "a".repeat(64), deletedAt: ago(8) });
await media("recent-deleted", { sha256: "a".repeat(64), deletedAt: ago(2) });
const abandoned = await media("abandoned", { sha256: null, createdAt: ago(2) });
await media("uploading-now", { sha256: null });
await media("live", { sha256: "a".repeat(64) });
// ถูกลบแต่ยังผูกกับแคมเปญที่ยังไม่จบ — ต้องข้าม
const inUse = await media("in-use", { sha256: "a".repeat(64), deletedAt: ago(30) });
const [c] = await db.insert(s.campaigns).values({ name: "x", kind: "system", status: "approved", startsAt: ago(1) }).returning();
await db.insert(s.creatives).values({ campaignId: c.id, channel: "smart_sign", mediaId: inUse.id });

const cron = (job: string, secret = process.env.CRON_SECRET) => app.request(`/api/cron/${job}`, { headers: { authorization: `Bearer ${secret}` } });

test("ไม่มี secret ที่ถูก → 401", async () => {
  assert.equal((await cron("purge-media", "wrong")).status, 401);
  assert.deepEqual(deleted, []);
});

test("ลบเฉพาะ: ลบเกิน 7 วัน + อัปโหลดค้างเกิน 1 วัน · ข้ามที่ยังใช้อยู่ · บันทึก purged_at", async () => {
  const r = await (await cron("purge-media")).json();
  assert.deepEqual(r.result, { purged: 2, skippedInUse: 1, more: false });
  assert.deepEqual(deleted.sort(), ["abandoned", "old-deleted"]);
  const [a] = await db.select().from(s.mediaAssets).where(eq(s.mediaAssets.id, abandoned.id));
  assert.ok(a.purgedAt && a.deletedAt, "อัปโหลดค้างถูกทำเครื่องหมายลบด้วย");
  const [o] = await db.select().from(s.mediaAssets).where(eq(s.mediaAssets.id, oldDeleted.id));
  assert.ok(o.purgedAt);
});

test("รันซ้ำ → ไม่ลบซ้ำ", async () => {
  const r = await (await cron("purge-media")).json();
  assert.equal(r.result.purged, 0);
  assert.equal(deleted.length, 2);
});
