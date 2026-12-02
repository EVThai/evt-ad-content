// route ที่ยังไม่มี test เรียกถึง: error handler กลาง, ปุ่มดึงข้อมูลโครงการ (ไม่ได้ตั้งค่า/ล้ม), สื่อในหน้าตัวอย่างจอในรถ,
// ไฟล์แนบประกาศ, ป้ายของโครงการ, FCM token ของอุปกรณ์แบบเก่า, รายการเวอร์ชันแอป
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import bcrypt from "bcryptjs";
import { createHash } from "crypto";
import { eq } from "drizzle-orm";
import { createTestDb, s } from "./helpers/db.mts";

const db = await createTestDb();
const { app } = await import("../src/server/app");
const { storage } = await import("../src/server/r2");
const { stationApi } = await import("../src/server/station-api");
storage.presignUpload = async (key: string) => `https://r2.test/put/${key}`;
storage.presignDownload = async (key: string) => `https://r2.test/get/${key}`;

const PASSWORD = "Passw0rd-12345";
const hash = await bcrypt.hash(PASSWORD, 10);
const sha = (v: string) => createHash("sha256").update(v).digest("hex");
// ดึงข้อมูลล่าสุดเมื่อ 1 ชม. ก่อน — ไม่ติดเงื่อนไขกันกดถี่ (1 นาที)
const hourAgo = new Date(Date.now() - 3600e3);
await db.insert(s.projectRefs).values([{ projectCode: "CU", name: "จุฬา", syncedAt: hourAgo }, { projectCode: "KU", name: "เกษตร", syncedAt: hourAgo }]);
await db.insert(s.stopRefs).values([
  { stopId: 11, projectCode: "CU", nameTh: "ข หอประชุม", lon: 100.53, lat: 13.73 },
  { stopId: 12, projectCode: "CU", nameTh: "ก คณะวิศวะ", lon: 100.53, lat: 13.74 },
  { stopId: 13, projectCode: "CU", nameTh: "ป้ายเลิกใช้", lon: 100.53, lat: 13.75, active: false },
]);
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
const req = (path: string, cookie: string, init: RequestInit = {}) =>
  app.request(path, { ...init, headers: { "content-type": "application/json", cookie, ...(init.headers ?? {}) } });

// แคมเปญที่ขึ้นจอในรถของ CU พร้อมสื่อ 1 ชิ้น
const [adv] = await db.insert(s.advertisers).values({ name: "จุฬา", projectCode: "CU" }).returning();
const [media] = await db
  .insert(s.mediaAssets)
  .values({ r2Key: "media/2026/12/aaaaaaaa-1111-4222-8333-444444444444.png", kind: "image", mime: "image/png", originalName: "a.png", bytes: 10, width: 1280, height: 720, durationMs: 10000, sha256: "a".repeat(64), advertiserId: adv.id })
  .returning();
const [other] = await db
  .insert(s.mediaAssets)
  .values({ r2Key: "media/2026/12/bbbbbbbb-1111-4222-8333-444444444444.png", kind: "image", mime: "image/png", originalName: "b.png", bytes: 10, width: 1280, height: 720, sha256: "b".repeat(64), advertiserId: adv.id })
  .returning();
const [camp] = await db.insert(s.campaigns).values({ name: "PR", kind: "project_pr", ownerProjectCode: "CU", advertiserId: adv.id, status: "approved", startsAt: new Date(Date.now() - 86400e3) }).returning();
await db.insert(s.campaignTargets).values({ campaignId: camp.id, projectCode: "CU" });
await db.insert(s.creatives).values({ campaignId: camp.id, channel: "announcer_screen", mediaId: media.id });

describe("error handler กลาง", () => {
  test("โค้ดใน route throw → 500 {error: internal_error} ไม่ส่งรายละเอียด", async () => {
    const prev = storage.presignDownload;
    storage.presignDownload = async () => {
      throw new Error("R2 credentials secret-xyz invalid");
    };
    const errors: unknown[] = [];
    const log = console.error;
    console.error = (e: unknown) => void errors.push(e);
    try {
      const res = await req(`/api/admin/projects/CU/preview-media/${media.id}`, C.root);
      assert.equal(res.status, 500);
      const text = await res.text();
      assert.deepEqual(JSON.parse(text), { error: "internal_error" });
      assert.ok(!text.includes("secret-xyz"));
      assert.equal(errors.length, 1, "log ไว้ฝั่งเซิร์ฟเวอร์");
    } finally {
      storage.presignDownload = prev;
      console.error = log;
    }
  });
});

describe("ตัวอย่างจอในรถ: สื่อ", () => {
  test("สื่อที่อยู่ในรายการโฆษณาของโครงการ → 302 ไปที่เก็บไฟล์", async () => {
    const res = await req(`/api/admin/projects/CU/preview-media/${media.id}`, C.root);
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), `https://r2.test/get/${media.r2Key}`);
  });

  test("สื่อที่ไม่อยู่ในรายการ / โครงการที่ไม่ได้ดูแล → 404", async () => {
    assert.equal((await req(`/api/admin/projects/CU/preview-media/${other.id}`, C.root)).status, 404);
    assert.equal((await req(`/api/admin/projects/CU/preview-media/${media.id}`, C.pa)).status, 404);
  });
});

describe("ป้ายของโครงการ", () => {
  test("เฉพาะป้ายที่ใช้อยู่ เรียงตามชื่อ · โครงการที่ไม่ได้ดูแล → 404", async () => {
    const r = await req("/api/admin/devices/stops?project=CU", C.root);
    assert.deepEqual(((await r.json()) as { stops: { name: string }[] }).stops.map((x) => x.name), ["ก คณะวิศวะ", "ข หอประชุม"]);
    assert.equal((await req("/api/admin/devices/stops?project=CU", C.pa)).status, 404);
  });
});

describe("ปุ่มดึงข้อมูลโครงการ", () => {
  test("ไม่ได้ตั้ง Station API → 503 not_configured", async () => {
    delete process.env.STATION_API_BASE_URL;
    delete process.env.STATION_API_KEY;
    const r = await req("/api/admin/projects/sync", C.root, { method: "POST" });
    assert.equal(r.status, 503);
    assert.equal(((await r.json()) as { error: string }).error, "not_configured");
  });

  test("Station API ล้ม → 502 sync_failed · ไม่บันทึก audit", async () => {
    Object.assign(process.env, { STATION_API_BASE_URL: "https://fleet.test/v1", STATION_API_KEY: "k" });
    const prev = stationApi.projects;
    stationApi.projects = async () => {
      throw new Error("timeout");
    };
    const log = console.error;
    console.error = () => {};
    try {
      const before = (await db.select().from(s.auditLogs).where(eq(s.auditLogs.entity, "project"))).length;
      const r = await req("/api/admin/projects/sync", C.root, { method: "POST" });
      assert.equal(r.status, 502);
      assert.equal(((await r.json()) as { error: string }).error, "sync_failed");
      assert.equal((await db.select().from(s.auditLogs).where(eq(s.auditLogs.entity, "project"))).length, before);
    } finally {
      stationApi.projects = prev;
      console.error = log;
    }
  });

  test("เพิ่งดึงไปไม่ถึง 1 นาที → 429 too_soon", async () => {
    await db.update(s.projectRefs).set({ syncedAt: new Date() }).where(eq(s.projectRefs.projectCode, "KU"));
    const r = await req("/api/admin/projects/sync", C.root, { method: "POST" });
    assert.equal(r.status, 429);
    assert.equal(((await r.json()) as { error: string }).error, "too_soon");
  });

  test("project_admin กดไม่ได้ → 403", async () => {
    assert.equal((await req("/api/admin/projects/sync", C.pa, { method: "POST" })).status, 403);
  });
});

describe("ไฟล์แนบประกาศ", () => {
  test("ขอ URL อัปโหลด: ชนิดไม่รองรับ / ใหญ่เกิน → 400 · รองรับ → key ใน media/ + URL", async () => {
    const post = (body: unknown) => req("/api/admin/emergency/media-url", C.root, { method: "POST", body: JSON.stringify(body) });
    assert.equal(((await (await post({ mime: "application/pdf", bytes: 10 })).json()) as { error: string }).error, "unsupported_type");
    assert.equal(((await (await post({ mime: "image/png", bytes: 999_000_000 })).json()) as { error: string }).error, "file_too_large");
    assert.equal((await post({ mime: "image/png" })).status, 400);
    const ok = (await (await post({ mime: "video/mp4", bytes: 1000 })).json()) as { key: string; uploadUrl: string; headers: Record<string, string> };
    assert.match(ok.key, /^media\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.mp4$/);
    assert.equal(ok.uploadUrl, `https://r2.test/put/${ok.key}`);
    assert.equal(ok.headers["Content-Type"], "video/mp4");
  });

  test("ดูไฟล์แนบ: มีไฟล์ → 302 · ไม่มีไฟล์ / id ผิด / โครงการอื่น → 404", async () => {
    const key = "media/2026/12/cccccccc-1111-4222-8333-444444444444.jpg";
    const [withMedia] = await db
      .insert(s.emergencyBroadcasts)
      .values({ projectCode: "CU", message: "มีรูป", expiresAt: new Date(Date.now() + 3600e3), mediaR2Key: key, mediaKind: "image", mediaMime: "image/jpeg", mediaBytes: 10, mediaSha256: "c".repeat(64) })
      .returning();
    const [noMedia] = await db.insert(s.emergencyBroadcasts).values({ projectCode: "CU", message: "ไม่มีรูป", expiresAt: new Date(Date.now() + 3600e3) }).returning();
    const res = await req(`/api/admin/emergency/${withMedia.id}/media`, C.root);
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), `https://r2.test/get/${key}`);
    assert.equal((await req(`/api/admin/emergency/${noMedia.id}/media`, C.root)).status, 404);
    assert.equal((await req("/api/admin/emergency/not-a-uuid/media", C.root)).status, 404);
    assert.equal((await req(`/api/admin/emergency/${withMedia.id}/media`, C.pa)).status, 404);
  });
});

describe("อุปกรณ์แบบเก่า: FCM token", () => {
  test("ไม่มี / ยาวเกิน → 400 · ถูกต้อง → บันทึก · key ผิด → 401", async () => {
    const key = "legacy-device-key-0000000000000";
    const [d] = await db.insert(s.devices).values({ code: "CU-SIGN-1", type: "smart_sign", projectCode: "CU", stopId: 11, keyHash: sha(key) }).returning();
    const put = (token: unknown, k = key) => app.request("/api/device/fcm-token", { method: "PUT", headers: { "x-device-key": k, "content-type": "application/json" }, body: JSON.stringify({ token }) });
    assert.equal((await put("")).status, 400);
    assert.equal((await put("x".repeat(5000))).status, 400);
    assert.equal((await put("tok", "wrong-key-wrong-key-wrong-key")).status, 401);
    assert.equal((await put("  fcm-token-1  ")).status, 200);
    const [row] = await db.select().from(s.devices).where(eq(s.devices.id, d.id));
    assert.equal(row.fcmToken, "fcm-token-1");
  });
});

describe("เวอร์ชันแอป", () => {
  test("รายการเรียงจาก versionCode มากไปน้อย · ready ตาม sha256 · เฉพาะผู้ดูแลระบบ", async () => {
    await db.insert(s.appReleases).values([
      { versionCode: 22, versionName: "1.0.0", r2Key: "media/2026/12/dddddddd-1111-4222-8333-444444444444.apk", bytes: 100, sha256: "d".repeat(64) },
      { versionCode: 23, versionName: "1.0.1", r2Key: "media/2026/12/eeeeeeee-1111-4222-8333-444444444444.apk", bytes: 100 },
    ]);
    const r = (await (await req("/api/admin/app-releases", C.root)).json()) as { releases: { versionCode: number; ready: boolean }[] };
    assert.deepEqual(r.releases.map((x) => [x.versionCode, x.ready]), [[23, false], [22, true]]);
    assert.equal((await req("/api/admin/app-releases", C.pa)).status, 403);
  });
});
