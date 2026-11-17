// API อุปกรณ์ (/api/device/*) — โหลดสื่อได้เฉพาะใน manifest (AD-113) · play log กรอง creative (AD-114)
import assert from "node:assert/strict";
import { createHash } from "crypto";
import { eq } from "drizzle-orm";
import { describe, test } from "node:test";
import { createTestDb, s } from "./helpers/db.mts";

const db = await createTestDb();
const { app } = await import("../src/server/app");
const sha = (v: string) => createHash("sha256").update(v).digest("hex");

await db.insert(s.projectRefs).values([{ projectCode: "CU", name: "จุฬา" }, { projectCode: "X", name: "อื่น" }]);
const media = async (key: string) =>
  (await db.insert(s.mediaAssets).values({ r2Key: key, kind: "video", mime: "video/mp4", originalName: key, bytes: 10, sha256: "a".repeat(64) }).returning())[0];
const mOwn = await media("own.mp4");
const mOther = await media("other.mp4");
const mDraft = await media("draft.mp4");
const past = new Date(Date.now() - 86400e3);
const campaign = async (project: string, status: string, mediaId: string) => {
  const [c] = await db.insert(s.campaigns).values({ name: project + status, kind: "system", status, startsAt: past }).returning();
  await db.insert(s.campaignTargets).values({ campaignId: c.id, projectCode: project });
  return (await db.insert(s.creatives).values({ campaignId: c.id, channel: "smart_sign", mediaId }).returning())[0];
};
const crOwn = await campaign("CU", "approved", mOwn.id);
const crOther = await campaign("X", "approved", mOther.id);
await campaign("CU", "draft", mDraft.id);
const KEY = "device-key-for-test-000000001";
await db.insert(s.devices).values({ code: "S1", type: "smart_sign", projectCode: "CU", keyHash: sha(KEY) });

const get = (path: string) => app.request(path, { headers: { "x-device-key": KEY } });

describe("GET /device/media/:id", () => {
  test("ไม่มี key → 401", async () => {
    assert.equal((await app.request(`/api/device/media/${mOwn.id}`)).status, 401);
  });

  test("สื่อใน manifest → 302 ไป R2 (id ตัวพิมพ์ใหญ่ก็ได้)", async () => {
    for (const id of [mOwn.id, mOwn.id.toUpperCase()]) {
      const res = await get(`/api/device/media/${id}`);
      assert.equal(res.status, 302);
      assert.match(res.headers.get("location") ?? "", /own\.mp4/);
    }
  });

  test("สื่อของโครงการอื่น / แคมเปญ draft / id ผิดรูป → 404", async () => {
    for (const id of [mOther.id, mDraft.id, "not-a-uuid"]) assert.equal((await get(`/api/device/media/${id}`)).status, 404, id);
  });
});

describe("POST /device/play-logs", () => {
  const log = (id: string, creativeId: string) => ({ clientLogId: id, creativeId, startedAt: new Date().toISOString(), playedMs: 1000, completed: true });
  const post = async (logs: unknown[]) => {
    const res = await app.request("/api/device/play-logs", {
      method: "POST",
      headers: { "x-device-key": KEY, "content-type": "application/json" },
      body: JSON.stringify({ logs }),
    });
    return { status: res.status, body: await res.json() };
  };
  const count = async () => (await db.select().from(s.playLogs).where(eq(s.playLogs.creativeId, crOwn.id))).length;

  test("ชุดปน: รับเฉพาะ creative ของโครงการตัวเอง ที่เหลือคืนใน rejected", async () => {
    const r = await post([log("a", crOwn.id), log("b", "00000000-0000-4000-8000-000000000000"), log("c", crOther.id), log("d", crOwn.id.toUpperCase())]);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { accepted: 2, rejected: ["b", "c"] });
    assert.equal(await count(), 2);
  });

  test("ส่งซ้ำ → ไม่เพิ่มแถว", async () => {
    assert.equal((await post([log("a", crOwn.id)])).body.accepted, 1);
    assert.equal(await count(), 2);
  });

  test("ทั้งชุดใช้ไม่ได้ → accepted 0 ไม่ error", async () => {
    assert.deepEqual((await post([log("z", crOther.id)])).body, { accepted: 0, rejected: ["z"] });
  });

  test("body ผิดรูป → 400", async () => {
    assert.equal((await post([])).status, 400);
  });
});
