// API โฆษณาสำหรับแอป StationAnnouncer (AD-125) — สเปก: StationAnnouncer/docs/ads-api-spec.md
// ยืนยันตัวตนด้วย x-api-key = key แอป (AD-126) ใช้ได้ทุกโครงการ ฝังในแอปตอน build · ออก/ยกเลิกที่หน้าอุปกรณ์ (DB เก็บ sha256)
// ห้ามตอบ 200 + ads: [] ตอนระบบมีปัญหา — แอปจะลบโฆษณาทั้งหมดในเครื่อง (error ทั่วไปตอบ 500 จาก app.onError)
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { getDb, schema } from "@evt/ad-db";
import { sha256Hex } from "../crypto";
import { buildStationAds } from "../manifest";
import { latestAppRelease } from "./admin-app-releases";
import { storage } from "../r2";

const unauthorized = { error: "unauthorized", message: "ไม่มีหรือผิด x-api-key" } as const;
const notFound = { error: "not_found", message: "ไม่พบโครงการนี้" } as const;

const requireAppKey = createMiddleware(async (c, next) => {
  const key = c.req.header("x-api-key");
  if (!key || key.length < 20) return c.json(unauthorized, 401);
  const db = getDb();
  const [row] = await db
    .select({ id: schema.appApiKeys.id })
    .from(schema.appApiKeys)
    .where(and(eq(schema.appApiKeys.keyHash, sha256Hex(key)), isNull(schema.appApiKeys.revokedAt)))
    .limit(1);
  if (!row) return c.json(unauthorized, 401);
  // ใช้ดูในหน้าอุปกรณ์ว่า key ไหนยังมีรถใช้อยู่ ก่อนกดยกเลิก
  await db.update(schema.appApiKeys).set({ lastUsedAt: new Date() }).where(eq(schema.appApiKeys.id, row.id));
  await next();
});

/** รหัสเครื่องที่แอปสุ่มตอนติดตั้ง (UUID) — รูปแบบอื่น/ไม่ส่ง (แอปเวอร์ชันเก่า) = ไม่บันทึก */
const INSTALL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * บันทึกเครื่องที่มาขอโฆษณา (AD-127) · ล้มเหลวได้โดยไม่กระทบคำตอบ — ตอบ error แอปจะไม่ได้โฆษณาใหม่เพราะการบันทึก
 */
async function recordInstall(installId: string | undefined, appVersion: string | undefined, projectCode: string, adCount: number) {
  if (!installId || !INSTALL_ID.test(installId)) return;
  const version = appVersion?.trim().slice(0, 50) || null;
  try {
    await getDb()
      .insert(schema.appInstalls)
      .values({ installId: installId.toLowerCase(), projectCode, appVersion: version, lastAdCount: adCount })
      .onConflictDoUpdate({
        target: schema.appInstalls.installId,
        set: { projectCode, appVersion: sql`coalesce(${version}, ${schema.appInstalls.appVersion})`, lastAdCount: adCount, lastSeenAt: new Date() },
      });
  } catch (e) {
    console.error("record app install failed", e);
  }
}

/** โครงการที่มีอยู่ (ไม่สนว่ายัง active ใน fleet ไหม — โครงการที่หายไปก็แค่ไม่มีโฆษณาใหม่) */
async function projectExists(code: string) {
  const [p] = await getDb().select({ code: schema.projectRefs.projectCode }).from(schema.projectRefs).where(eq(schema.projectRefs.projectCode, code)).limit(1);
  return !!p;
}

export const stationRoutes = new Hono()
  .use(requireAppKey)

  .get("/projects/:code/ads", async (c) => {
    const code = c.req.param("code");
    if (!(await projectExists(code))) return c.json(notFound, 404);
    const ads = await buildStationAds(getDb(), code);
    await recordInstall(c.req.header("x-device-id"), c.req.header("x-app-version"), code, ads.length);
    // URL คงที่ตราบใดไฟล์ไม่เปลี่ยน (สื่อใหม่ = id ใหม่, v = sha256) — แอปใช้ URL ตัดสินว่าต้องโหลดใหม่ไหม
    const base = `${new URL(c.req.url).origin}/api/station/projects/${encodeURIComponent(code)}/media`;
    c.header("Cache-Control", "private, no-cache");
    return c.json({
      project_code: code,
      ads: ads.map((a) => ({
        ad_id: a.adId,
        title: a.title,
        media_type: a.mediaType,
        media_url: `${base}/${a.mediaId}?v=${a.sha256.slice(0, 12)}`,
        duration_seconds: a.durationSeconds,
        start_date: a.startDate,
        end_date: a.endDate,
      })),
    });
  })

  // อัปเดตแอป (AD-131) — เวอร์ชันล่าสุดที่ให้ติดตั้ง · latest null = ยังไม่มี · แอปติดตั้งเมื่อ version_code สูงกว่าของตัวเอง
  .get("/app/latest", async (c) => {
    const r = await latestAppRelease();
    c.header("Cache-Control", "private, no-cache");
    if (!r) return c.json({ latest: null });
    return c.json({
      latest: {
        version_code: r.versionCode,
        version_name: r.versionName,
        notes: r.notes,
        bytes: r.bytes,
        sha256: r.sha256,
        // โฮสต์เดียวกับ API (แอปส่ง key) → redirect ไป R2
        url: `${new URL(c.req.url).origin}/api/station/app/releases/${r.id}/apk`,
      },
    });
  })

  .get("/app/releases/:id/apk", async (c) => {
    const id = c.req.param("id");
    if (!/^[0-9a-f-]{36}$/i.test(id)) return c.json({ error: "not_found" }, 404);
    const [r] = await getDb()
      .select({ key: schema.appReleases.r2Key })
      .from(schema.appReleases)
      .where(and(eq(schema.appReleases.id, id), isNull(schema.appReleases.revokedAt), isNotNull(schema.appReleases.sha256)))
      .limit(1);
    if (!r) return c.json({ error: "not_found" }, 404);
    return c.redirect(await storage.presignDownload(r.key), 302);
  })

  // ไฟล์สื่อ — โฮสต์เดียวกับ API แอปจึงส่ง x-api-key มาด้วย · redirect ไป R2 presigned URL (URL ที่แอปจำคือ URL นี้ ไม่ใช่ของ R2)
  // โหลดได้เฉพาะสื่อที่อยู่ในรายการโฆษณาปัจจุบันของโครงการ
  .get("/projects/:code/media/:id", async (c) => {
    const code = c.req.param("code");
    const id = c.req.param("id").toLowerCase();
    if (!/^[0-9a-f-]{36}$/.test(id)) return c.json({ error: "not_found" }, 404);
    const db = getDb();
    if (!(await buildStationAds(db, code)).some((a) => a.mediaId === id)) return c.json({ error: "not_found" }, 404);
    const [m] = await db
      .select({ key: schema.mediaAssets.r2Key })
      .from(schema.mediaAssets)
      .where(and(eq(schema.mediaAssets.id, id), isNull(schema.mediaAssets.deletedAt)))
      .limit(1);
    if (!m) return c.json({ error: "not_found" }, 404);
    return c.redirect(await storage.presignDownload(m.key), 302);
  });
