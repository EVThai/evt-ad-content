// API สำหรับอุปกรณ์ (แอปเสียงตามสาย / จอป้าย) — ยืนยันตัวตนด้วย x-device-key
import { and, eq, inArray, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { getDb, schema } from "@evt/ad-db";
import { playLogBatchSchema, type PlayLogBatchResponse } from "@evt/ad-shared";
import { requireDevice, type DeviceEnv } from "../device-auth";
import { buildManifest } from "../manifest";
import { storage } from "../r2";

export const deviceRoutes = new Hono<DeviceEnv>()
  .use(requireDevice)

  // manifest — ส่ง If-None-Match มาด้วย → 304 ถ้าไม่มีอะไรเปลี่ยน
  .get("/manifest", async (c) => {
    const db = getDb();
    const device = c.get("device");
    const { manifest, etag } = await buildManifest(db, device);
    await db
      .update(schema.devices)
      .set({ lastSeenAt: new Date(), lastManifestEtag: etag, appVersion: c.req.header("x-app-version") ?? device.appVersion })
      .where(eq(schema.devices.id, device.id));
    c.header("ETag", etag);
    c.header("Cache-Control", "private, no-cache");
    if (c.req.header("if-none-match") === etag) return c.body(null, 304);
    return c.json(manifest);
  })

  // ดาวน์โหลดสื่อ — redirect ไป R2 presigned URL (อุปกรณ์ต้องตรวจ sha256 หลังโหลดเสร็จ)
  // โหลดได้เฉพาะสื่อที่อยู่ใน manifest ปัจจุบันของอุปกรณ์นี้ — กันอุปกรณ์โหลดสื่อของโครงการอื่น/แคมเปญที่ยังไม่อนุมัติ
  // ไม่อยู่ = 404 เหมือนไม่มีสื่อนี้ (ไม่บอกว่ามีอยู่จริง)
  .get("/media/:id", async (c) => {
    const id = c.req.param("id").toLowerCase();
    if (!/^[0-9a-f-]{36}$/.test(id)) return c.json({ error: "not_found" }, 404);
    const db = getDb();
    const { manifest } = await buildManifest(db, c.get("device"));
    if (!manifest.items.some((i) => i.media?.mediaId === id)) return c.json({ error: "not_found" }, 404);
    const [m] = await db
      .select({ key: schema.mediaAssets.r2Key })
      .from(schema.mediaAssets)
      .where(and(eq(schema.mediaAssets.id, id), isNull(schema.mediaAssets.deletedAt)))
      .limit(1);
    if (!m) return c.json({ error: "not_found" }, 404);
    return c.redirect(await storage.presignDownload(m.key), 302);
  })

  // proof-of-play — ส่งเป็นชุด, ส่งซ้ำได้ (dedupe ด้วย device_id + client_log_id)
  .post("/play-logs", async (c) => {
    const parsed = playLogBatchSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues.slice(0, 5) }, 400);
    const device = c.get("device");
    const db = getDb();
    // รับเฉพาะ creative ที่มีอยู่และแคมเปญเคย target โครงการของอุปกรณ์นี้ — ไม่ตรวจกับ manifest ปัจจุบัน
    // เพราะ log ที่เล่นตอนออฟไลน์อาจเป็นแคมเปญที่จบไปแล้ว · กัน FK fail ทั้งชุด + กันอุปกรณ์ปั๊มยอดให้โครงการอื่น
    const ids = [...new Set(parsed.data.logs.map((l) => l.creativeId.toLowerCase()))];
    const known = new Set(
      (
        await db
          .selectDistinct({ id: schema.creatives.id })
          .from(schema.creatives)
          .innerJoin(schema.campaignTargets, eq(schema.campaignTargets.campaignId, schema.creatives.campaignId))
          .where(and(inArray(schema.creatives.id, ids), eq(schema.campaignTargets.projectCode, device.projectCode)))
      ).map((r) => r.id),
    );
    const logs: typeof parsed.data.logs = [];
    const rejected: string[] = [];
    for (const l of parsed.data.logs) {
      if (known.has(l.creativeId.toLowerCase())) logs.push(l);
      else rejected.push(l.clientLogId);
    }
    const values = logs.map((l) => ({
      deviceId: device.id,
      clientLogId: l.clientLogId,
      creativeId: l.creativeId.toLowerCase(),
      startedAt: new Date(l.startedAt),
      playedMs: l.playedMs,
      completed: l.completed,
      nearStopId: l.nearStopId ?? null,
    }));
    if (values.length) await db.insert(schema.playLogs).values(values).onConflictDoNothing();
    return c.json({ accepted: values.length, rejected } satisfies PlayLogBatchResponse);
  })

  // FCM token สำหรับประกาศฉุกเฉิน
  .put("/fcm-token", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { token?: unknown } | null;
    const token = typeof body?.token === "string" ? body.token.trim() : "";
    if (!token || token.length > 4096) return c.json({ error: "invalid_body" }, 400);
    await getDb().update(schema.devices).set({ fcmToken: token }).where(eq(schema.devices.id, c.get("device").id));
    return c.json({ ok: true });
  });
