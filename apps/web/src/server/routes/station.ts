// API โฆษณาสำหรับแอป StationAnnouncer (AD-125) — สเปก: StationAnnouncer/docs/ads-api-spec.md
// ยืนยันตัวตนด้วย x-api-key ต่อโครงการ (ออกที่หน้าโครงการ, DB เก็บ sha256) · key ของโครงการอื่น = 404 เหมือนไม่มีโครงการ
// ห้ามตอบ 200 + ads: [] ตอนระบบมีปัญหา — แอปจะลบโฆษณาทั้งหมดในเครื่อง (error ทั่วไปตอบ 500 จาก app.onError)
import { and, eq, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { getDb, schema } from "@evt/ad-db";
import { sha256Hex } from "../crypto";
import { buildStationAds } from "../manifest";
import { storage } from "../r2";

type StationEnv = { Variables: { projectCode: string } };

const requireStationKey = createMiddleware<StationEnv>(async (c, next) => {
  const key = c.req.header("x-api-key");
  if (!key || key.length < 20) return c.json({ error: "unauthorized", message: "ไม่มีหรือผิด x-api-key" }, 401);
  const [row] = await getDb()
    .select({ code: schema.projectSettings.projectCode })
    .from(schema.projectSettings)
    .where(eq(schema.projectSettings.stationKeyHash, sha256Hex(key)))
    .limit(1);
  if (!row) return c.json({ error: "unauthorized", message: "ไม่มีหรือผิด x-api-key" }, 401);
  c.set("projectCode", row.code);
  await next();
});

const notFound = { error: "not_found", message: "ไม่พบโครงการนี้" } as const;

export const stationRoutes = new Hono<StationEnv>()
  .use(requireStationKey)

  .get("/projects/:code/ads", async (c) => {
    const code = c.req.param("code");
    if (code !== c.get("projectCode")) return c.json(notFound, 404);
    const ads = await buildStationAds(getDb(), code);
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

  // ไฟล์สื่อ — โฮสต์เดียวกับ API แอปจึงส่ง x-api-key มาด้วย · redirect ไป R2 presigned URL (URL ที่แอปจำคือ URL นี้ ไม่ใช่ของ R2)
  // โหลดได้เฉพาะสื่อที่อยู่ในรายการโฆษณาปัจจุบันของโครงการ
  .get("/projects/:code/media/:id", async (c) => {
    const code = c.req.param("code");
    const id = c.req.param("id").toLowerCase();
    if (code !== c.get("projectCode") || !/^[0-9a-f-]{36}$/.test(id)) return c.json({ error: "not_found" }, 404);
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
