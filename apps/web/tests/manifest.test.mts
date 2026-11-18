// กฎ buildManifest — คอนเทนต์ไหนขึ้นที่อุปกรณ์ไหน · แก้ server/manifest.ts แล้วต้องผ่านไฟล์นี้
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { createTestDb, s } from "./helpers/db.mts";

const db = await createTestDb();
const { buildManifest } = await import("../src/server/manifest");

const DAY = 86400e3;
const past = new Date(Date.now() - DAY);
let mediaId: string;
let sign: any;
let ann: any;

// แคมเปญ approved + target ใน CU + creative หนึ่งชิ้น
async function mk(name: string, kind: string, extra: object = {}, target: object = {}, channel = "smart_sign", creative: object = {}) {
  const [c] = await db.insert(s.campaigns).values({ name, kind, status: "approved", startsAt: past, ...extra }).returning();
  await db.insert(s.campaignTargets).values({ campaignId: c.id, projectCode: "CU", ...target });
  await db.insert(s.creatives).values({ campaignId: c.id, channel, mediaId, ...creative });
  return c;
}

beforeEach(async () => {
  for (const t of [s.playLogs, s.creatives, s.campaignProjectApprovals, s.campaignTargets, s.campaigns, s.devices, s.mediaAssets]) await db.delete(t);
  const [m] = await db
    .insert(s.mediaAssets)
    .values({ r2Key: "k", kind: "video", mime: "video/mp4", originalName: "a.mp4", bytes: 10, sha256: "a".repeat(64) })
    .returning();
  mediaId = m.id;
  [sign] = await db.insert(s.devices).values({ code: "S1", type: "smart_sign", projectCode: "CU", stopId: 101, keyHash: "h1" }).returning();
  [ann] = await db.insert(s.devices).values({ code: "A1", type: "announcer", projectCode: "CU", keyHash: "h2" }).returning();
});

// ข้อมูลอ้างอิงคงที่ทั้งไฟล์
await db.insert(s.projectRefs).values([{ projectCode: "CU", name: "จุฬา" }, { projectCode: "X", name: "อื่น" }]);
await db.insert(s.routeRefs).values([{ routeId: 1, projectCode: "CU", name: "สาย 1" }, { routeId: 2, projectCode: "CU", name: "สาย 2" }]);
await db.insert(s.stopRefs).values([
  { stopId: 101, projectCode: "CU", nameTh: "ป้าย A", lon: 100.5, lat: 13.7 },
  { stopId: 102, projectCode: "CU", nameTh: "ป้าย B", lon: 100.5, lat: 13.7 },
]);
await db.insert(s.routeStopRefs).values({ routeId: 1, stopId: 101, sequence: 1 });
await db.insert(s.categories).values([{ code: "alcohol", nameTh: "เหล้า" }, { code: "food", nameTh: "อาหาร" }]);
await db.insert(s.projectCategoryBlocks).values({ projectCode: "CU", categoryCode: "alcohol" });
await db.insert(s.projectSettings).values({ projectCode: "CU", requireAdApproval: true });

const run = async (device: any) => {
  const r = await buildManifest(db, device);
  const all = new Map((await db.select().from(s.campaigns)).map((c: any) => [c.id, c.name]));
  return { ...r, names: r.manifest.items.map((i) => all.get(i.campaignId) as string) };
};

describe("ประเภทแคมเปญ", () => {
  test("project_pr ขึ้นเฉพาะโครงการเจ้าของ", async () => {
    await mk("PR จุฬา", "project_pr", { ownerProjectCode: "CU" });
    await mk("PR ผิดโครงการ", "project_pr", { ownerProjectCode: "X" });
    assert.deepEqual((await run(sign)).names, ["PR จุฬา"]);
  });

  test("system ขึ้นทุกที่ ด้วย priority 1", async () => {
    await mk("ระบบ", "system");
    const r = await run(sign);
    assert.deepEqual(r.names, ["ระบบ"]);
    assert.equal(r.manifest.items[0].priority, 1);
  });

  test("network_ad ตกถ้าหมวดถูกโครงการบล็อก", async () => {
    const c = await mk("เหล้า", "network_ad", { categoryCode: "alcohol" });
    await db.insert(s.campaignProjectApprovals).values({ campaignId: c.id, projectCode: "CU", status: "approved" });
    assert.deepEqual((await run(sign)).names, []);
  });

  test("network_ad ต้องอนุมัติก่อน เมื่อโครงการตั้ง require_ad_approval", async () => {
    const ok = await mk("อาหาร อนุมัติ", "network_ad", { categoryCode: "food" });
    await db.insert(s.campaignProjectApprovals).values({ campaignId: ok.id, projectCode: "CU", status: "approved" });
    await mk("อาหาร ยังไม่อนุมัติ", "network_ad", { categoryCode: "food" });
    const rej = await mk("อาหาร ถูกปฏิเสธ", "network_ad", { categoryCode: "food" });
    await db.insert(s.campaignProjectApprovals).values({ campaignId: rej.id, projectCode: "CU", status: "rejected" });
    assert.deepEqual((await run(sign)).names, ["อาหาร อนุมัติ"]);
  });
});

describe("สถานะและช่วงเวลา", () => {
  test("ไม่ใช่ approved ไม่ขึ้น", async () => {
    for (const status of ["draft", "review", "paused", "ended", "rejected"]) await mk(status, "system", { status });
    assert.deepEqual((await run(sign)).names, []);
  });

  test("ยังไม่เริ่ม / จบแล้ว ไม่ขึ้น", async () => {
    await mk("อนาคต", "system", { startsAt: new Date(Date.now() + DAY) });
    await mk("จบแล้ว", "system", { endsAt: new Date(Date.now() - 1000) });
    await mk("กำลังฉาย", "system", { endsAt: new Date(Date.now() + DAY) });
    assert.deepEqual((await run(sign)).names, ["กำลังฉาย"]);
  });
});

describe("target", () => {
  test("จอป้าย: target ป้าย/สาย ต้องตรงกับป้ายที่ติดตั้ง", async () => {
    await mk("ป้ายนี้", "system", {}, { stopId: 101 });
    await mk("ป้ายอื่น", "system", {}, { stopId: 102 });
    await mk("สายที่ผ่าน", "system", {}, { routeId: 1 });
    await mk("สายที่ไม่ผ่าน", "system", {}, { routeId: 2 });
    assert.deepEqual((await run(sign)).names.sort(), ["ป้ายนี้", "สายที่ผ่าน"].sort());
  });

  test("target อุปกรณ์ ขึ้นเฉพาะเครื่องนั้น", async () => {
    await mk("เครื่อง S1", "system", {}, { deviceId: sign.id });
    const [other] = await db.insert(s.devices).values({ code: "S2", type: "smart_sign", projectCode: "CU", keyHash: "h3" }).returning();
    assert.deepEqual((await run(sign)).names, ["เครื่อง S1"]);
    assert.deepEqual((await run(other)).names, []);
  });

  test("target โครงการอื่น ไม่ขึ้น", async () => {
    const [c] = await db.insert(s.campaigns).values({ name: "X เท่านั้น", kind: "system", status: "approved", startsAt: past }).returning();
    await db.insert(s.campaignTargets).values({ campaignId: c.id, projectCode: "X" });
    await db.insert(s.creatives).values({ campaignId: c.id, channel: "smart_sign", mediaId });
    assert.deepEqual((await run(sign)).names, []);
  });

  test("จอในรถ: target ป้าย = geofence รัศมีเริ่มต้น 300 m · ทั้งโครงการ = ไม่มี geofence", async () => {
    await mk("ใกล้ป้าย", "system", {}, { stopId: 102 }, "announcer_screen");
    await mk("ใกล้ป้าย 500", "system", { geofenceRadiusM: 500 }, { stopId: 101 }, "announcer_screen");
    await mk("ทั้งโครงการ", "system", {}, {}, "announcer_screen");
    const r = await run(ann);
    const by = new Map(r.manifest.items.map((i, n) => [r.names[n], i.geofence]));
    assert.deepEqual(by.get("ใกล้ป้าย"), { stopIds: [102], radiusM: 300 });
    assert.deepEqual(by.get("ใกล้ป้าย 500"), { stopIds: [101], radiusM: 500 });
    assert.equal(by.get("ทั้งโครงการ"), null);
  });
});

describe("creative และสื่อ", () => {
  test("ช่องทางต้องตรงกับประเภทอุปกรณ์ · creative เสียงล้วนแบบเก่า (เลิกใช้) ไม่ส่งให้จอในรถ", async () => {
    await mk("จอป้าย", "system");
    await mk("เสียงเก่า", "system", {}, {}, "announcer_audio");
    await mk("จอในรถ", "system", {}, {}, "announcer_screen");
    assert.deepEqual((await run(sign)).names, ["จอป้าย"]);
    assert.deepEqual((await run(ann)).names, ["จอในรถ"]);
  });

  test("สื่อยังไม่มี sha256 หรือถูกลบ ไม่ขึ้น · creative ปิดใช้ ไม่ขึ้น", async () => {
    const [noSha] = await db.insert(s.mediaAssets).values({ r2Key: "k2", kind: "video", mime: "video/mp4", originalName: "b", bytes: 1 }).returning();
    const [gone] = await db
      .insert(s.mediaAssets)
      .values({ r2Key: "k3", kind: "video", mime: "video/mp4", originalName: "c", bytes: 1, sha256: "b".repeat(64), deletedAt: new Date() })
      .returning();
    await mk("ยังอัปโหลดไม่เสร็จ", "system", {}, {}, "smart_sign", { mediaId: noSha.id });
    await mk("ถูกลบ", "system", {}, {}, "smart_sign", { mediaId: gone.id });
    await mk("ปิดใช้", "system", {}, {}, "smart_sign", { active: false });
    await mk("พร้อม", "system");
    assert.deepEqual((await run(sign)).names, ["พร้อม"]);
  });

  test("ข้อความวิ่งไม่มีสื่อ ขึ้นได้ · ไม่มีทั้งสื่อและข้อความ ไม่ขึ้น", async () => {
    await mk("ข้อความ", "system", {}, {}, "smart_sign", { mediaId: null, text: "ประกาศ" });
    await mk("ว่าง", "system", {}, {}, "smart_sign", { mediaId: null });
    const r = await run(sign);
    assert.deepEqual(r.names, ["ข้อความ"]);
    assert.equal(r.manifest.items[0].media, null);
  });
});

describe("ลำดับและ ETag", () => {
  test("เรียงตาม priority: system → project_pr → network_ad", async () => {
    const ad = await mk("โฆษณา", "network_ad", { categoryCode: "food" });
    await db.insert(s.campaignProjectApprovals).values({ campaignId: ad.id, projectCode: "CU", status: "approved" });
    await mk("PR", "project_pr", { ownerProjectCode: "CU" });
    await mk("ระบบ", "system");
    const r = await run(sign);
    assert.deepEqual(r.names, ["ระบบ", "PR", "โฆษณา"]);
    assert.deepEqual(r.manifest.items.map((i) => i.priority), [1, 3, 4]);
  });

  test("ETag คงที่เมื่อเนื้อหาไม่เปลี่ยน และเปลี่ยนเมื่อเนื้อหาเปลี่ยน", async () => {
    await mk("ระบบ", "system");
    const a = await buildManifest(db, sign, new Date());
    const b = await buildManifest(db, sign, new Date(Date.now() + 5000));
    assert.equal(a.etag, b.etag);
    await mk("ใหม่", "system");
    assert.notEqual((await buildManifest(db, sign)).etag, a.etag);
  });

  test("ไม่มีแคมเปญ → manifest ว่าง", async () => {
    const r = await run(sign);
    assert.deepEqual(r.manifest.items, []);
    assert.equal(r.manifest.device.id, sign.id);
  });
});

describe("ตั้งค่าการเล่นต่อชิ้น (AD-128)", () => {
  test("ช่วงวันที่ของชิ้นตัดช่วงแคมเปญ · ชิ้นที่ยังไม่เริ่ม/จบแล้วไม่ขึ้น · ภาพใช้วินาทีของชิ้น · เรียงตามลำดับที่ตั้ง", async () => {
    const [img] = await db
      .insert(s.mediaAssets)
      .values({ r2Key: "i", kind: "image", mime: "image/png", originalName: "i.png", bytes: 10, sha256: "b".repeat(64), durationMs: 10_000 })
      .returning();
    const c = await mk("แคมเปญ", "system", { endsAt: new Date(Date.now() + 30 * DAY) }, {}, "smart_sign", { mediaId: img.id, displayMs: 4_000, sortOrder: 2 });
    const later = new Date(Date.now() + 5 * DAY);
    await db.insert(s.creatives).values([
      { campaignId: c.id, channel: "smart_sign", mediaId, sortOrder: 1, endsAt: later },
      { campaignId: c.id, channel: "smart_sign", mediaId, sortOrder: 0, startsAt: later }, // ยังไม่เริ่ม
      { campaignId: c.id, channel: "smart_sign", mediaId, sortOrder: 0, endsAt: past }, // จบแล้ว
    ]);
    const { manifest } = await buildManifest(db, sign);
    assert.deepEqual(
      manifest.items.map((i) => [i.media?.kind, i.media?.durationMs, i.window.endsAt]),
      [
        ["video", null, later.toISOString()],
        ["image", 4_000, c.endsAt!.toISOString()],
      ],
    );
  });
});
