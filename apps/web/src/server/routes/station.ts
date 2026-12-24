// API โฆษณาสำหรับแอป StationAnnouncer (AD-125) — สเปก: StationAnnouncer/docs/ads-api-spec.md
// ยืนยันตัวตนด้วย x-api-key = key แอป (AD-126) ใช้ได้ทุกโครงการ ฝังในแอปตอน build · ออก/ยกเลิกที่หน้าอุปกรณ์ (DB เก็บ sha256)
// ห้ามตอบ 200 + ads: [] ตอนระบบมีปัญหา — แอปจะลบโฆษณาทั้งหมดในเครื่อง (error ทั่วไปตอบ 500 จาก app.onError)
import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { z } from "zod";
import { getDb, schema, type Db } from "@evt/ad-db";
import { randomToken, sha256Hex } from "../crypto";
import { activeEmergencies, announcementStyles, buildStationAds } from "../manifest";
import { audit } from "../audit";
import { PLAY_LOG_MAX_AGE_DAYS } from "../play-retention";
import { maybeLogBattery, parseBatteryExtras } from "../battery";
import { locationBatchSchema, saveLocations } from "../location";
import { boardBuses, boardProject, boardProjects } from "../board";
import { buildMusicPlayback, buildMusicPlaylist } from "../music";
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

/** เครื่องที่ผู้ดูแลปิดใช้ (AD-134) — ไม่ได้โฆษณาและคำสั่ง */
async function installDisabled(installId: string | undefined) {
  if (!installId || !INSTALL_ID.test(installId)) return false;
  const [r] = await getDb()
    .select({ disabledAt: schema.appInstalls.disabledAt })
    .from(schema.appInstalls)
    .where(eq(schema.appInstalls.installId, installId.toLowerCase()))
    .limit(1);
  return !!r?.disabledAt;
}

const disabled = { error: "disabled", message: "เครื่องนี้ถูกปิดใช้ที่ EVT Ad Content" } as const;

/** โครงการที่มีอยู่ (ไม่สนว่ายัง active ใน fleet ไหม — โครงการที่หายไปก็แค่ไม่มีโฆษณาใหม่) */
async function projectExists(code: string) {
  const [p] = await getDb().select({ code: schema.projectRefs.projectCode }).from(schema.projectRefs).where(eq(schema.projectRefs.projectCode, code)).limit(1);
  return !!p;
}

const appPlayLogBatchSchema = z.object({
  logs: z
    .array(
      z.object({
        /** id ฝั่งแอป (UUID) — กันส่งซ้ำ */
        client_log_id: z.string().min(1).max(64),
        /** ad_id จาก GET /projects/:code/ads */
        ad_id: z.uuid(),
        project_code: z.string().min(1).max(50),
        route_id: z.number().int().positive().nullable().optional(),
        started_at: z.iso.datetime({ offset: true }),
        /** เวลาที่ขึ้นจอจริง (ไม่นับช่วงที่ถูกบัง) · สูงสุด 1 ชม. */
        played_ms: z.number().int().nonnegative().max(3600e3),
        /** เล่นครบเวลา (รูป) / จนจบ (วิดีโอ) */
        completed: z.boolean(),
      }),
    )
    .min(1)
    .max(500),
});

/** แบตเตอรี่จาก header (AD-168) — % ต้องเป็นจำนวนเต็ม 0–100 ไม่งั้นไม่บันทึก · สถานะชาร์จไม่ส่ง/อ่านไม่ออก = null */
export function parseBattery(pct: string | undefined, charging: string | undefined) {
  if (pct === undefined || !/^\d{1,3}$/.test(pct.trim())) return null;
  const n = Number(pct.trim());
  if (n > 100) return null;
  const c = charging?.trim().toLowerCase();
  return { pct: n, charging: c === "true" || c === "1" ? true : c === "false" || c === "0" ? false : null };
}

/**
 * สถานะอัปเดตแอปจาก header (AD-169): x-app-version-code · x-device-owner true/false · x-update-ready versionCode ที่รอติดตั้ง (ว่าง = ไม่มี)
 * · x-update-error ข้อความผิดพลาดล่าสุด (encodeURIComponent, ว่าง = ไม่มี, ตัดที่ 200 ตัว) — ไม่มี x-app-version-code (แอปเก่า) = null ไม่แตะค่าเดิม
 */
export function parseUpdateStatus(header: (name: string) => string | undefined) {
  const code = header("x-app-version-code")?.trim();
  if (!code || !/^\d{1,10}$/.test(code)) return null;
  const owner = header("x-device-owner")?.trim().toLowerCase();
  const ready = header("x-update-ready")?.trim();
  let error = header("x-update-error")?.trim() ?? "";
  try {
    error = decodeURIComponent(error);
  } catch {
    // ส่งมาไม่ได้เข้ารหัส — ใช้ตามที่ได้
  }
  return {
    appVersionCode: Number(code),
    deviceOwner: owner === "true" ? true : owner === "false" ? false : null,
    updateReadyCode: ready && /^\d{1,10}$/.test(ready) ? Number(ready) : null,
    updateError: error.slice(0, 200) || null,
  };
}

export const PLATE_MAX = 30;
const INVALID = Symbol("invalid");

/** เลขทะเบียนจากแอป: ไม่ส่งช่อง = undefined (ไม่แตะ) · null/ว่าง = ล้าง · ยุบช่องว่างซ้อน · ยาวเกิน = INVALID */
function parsePlate(v: unknown): string | null | undefined | typeof INVALID {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== "string") return INVALID;
  const p = v.trim().replace(/\s+/g, " ");
  if (!p) return null;
  return p.length > PLATE_MAX ? INVALID : p;
}

export const stationRoutes = new Hono()
  .use(requireAppKey)

  .get("/projects/:code/ads", async (c) => {
    const code = c.req.param("code");
    if (!(await projectExists(code))) return c.json(notFound, 404);
    if (await installDisabled(c.req.header("x-device-id"))) return c.json(disabled, 403);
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

  // ─── เพลงพื้นหลัง (AD-177) — ทั้ง StationAnnouncer และ StationBoard ───
  // เล่นตอนไม่มีโฆษณาหรือโฆษณาไม่มีเสียง · tracks: [] = โครงการไม่มีเพลง (ห้ามตอบ [] ตอนระบบมีปัญหา — error = 500)
  // media_url คงที่ตราบใดไฟล์ไม่เปลี่ยน (v = sha256 12 ตัวแรก) — แอปใช้ URL/sha256 ตัดสินว่าต้องโหลดใหม่ไหม
  .get("/projects/:code/music", async (c) => {
    const code = c.req.param("code");
    if (!(await projectExists(code))) return c.json(notFound, 404);
    if (await installDisabled(c.req.header("x-device-id"))) return c.json(disabled, 403);
    // playback (AD-178): ตั้งค่าการเล่นจากหน้า /music · enabled คิดต่อเครื่องจาก x-device-id (ไม่ส่ง = จอป้าย ตามสวิตช์โครงการ)
    // tracks ส่งเหมือนเดิมแม้ enabled = false — เครื่องเก็บไฟล์ไว้ แค่ไม่เล่น
    const deviceId = c.req.header("x-device-id")?.trim() || null;
    const [tracks, playback] = await Promise.all([buildMusicPlaylist(getDb(), code), buildMusicPlayback(getDb(), code, deviceId)]);
    const base = `${new URL(c.req.url).origin}/api/station/projects/${encodeURIComponent(code)}/music`;
    c.header("Cache-Control", "private, no-cache");
    return c.json({
      project_code: code,
      playback,
      tracks: tracks.map((t) => ({
        track_id: t.trackId,
        title: t.title,
        mime: t.mime,
        bytes: t.bytes,
        sha256: t.sha256,
        duration_ms: t.durationMs,
        gain_db: t.gainDb,
        media_url: `${base}/${t.trackId}/file?v=${t.sha256.slice(0, 12)}`,
      })),
    });
  })

  // ไฟล์เพลง — โหลดได้เฉพาะเพลงที่อยู่ใน playlist ปัจจุบันของโครงการ · redirect ไป R2 presigned URL
  .get("/projects/:code/music/:trackId/file", async (c) => {
    const id = c.req.param("trackId").toLowerCase();
    if (!/^[0-9a-f-]{36}$/.test(id)) return c.json({ error: "not_found" }, 404);
    const t = (await buildMusicPlaylist(getDb(), c.req.param("code"))).find((x) => x.trackId === id);
    if (!t) return c.json({ error: "not_found" }, 404);
    return c.redirect(await storage.presignDownload(t.r2Key), 302);
  })

  // ─── จอป้ายสถานี (แอป StationBoard) ───
  // เลือกโครงการ/ป้ายในแอป แล้วดึงพิกัดรถของโครงการทุก ~15 วินาที แอปคำนวณเวลาถึง/เวลาออกเอง
  .get("/board/projects", async (c) => {
    c.header("Cache-Control", "private, no-cache");
    return c.json(await boardProjects());
  })
  .get("/board/projects/:code", async (c) => {
    const p = await boardProject(c.req.param("code"));
    if (!p) return c.json(notFound, 404);
    c.header("Cache-Control", "private, no-cache");
    return c.json(p);
  })
  .get("/board/projects/:code/buses", async (c) => {
    const code = c.req.param("code");
    if (!(await projectExists(code))) return c.json(notFound, 404);
    c.header("Cache-Control", "no-store");
    return c.json({ project_code: code, generated_at: new Date().toISOString(), buses: await boardBuses(code) });
  })

  // ─── ลงทะเบียนเครื่อง + สถานะ (AD-134) ───
  // แอปลงทะเบียนตอนเปิดครั้งแรก (หรือเมื่อ key หาย) ได้ device key อัตโนมัติ · ใช้ได้ทันที ผู้ดูแลกำหนดโครงการ/เส้นทางทีหลัง
  // ลงทะเบียนซ้ำด้วย install_id เดิม = ออก key ใหม่ (key เดิมใช้ไม่ได้)
  .post("/devices/register", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { install_id?: unknown; app_version?: unknown; model?: unknown } | null;
    const installId = typeof body?.install_id === "string" ? body.install_id.toLowerCase() : "";
    if (!INSTALL_ID.test(installId)) return c.json({ error: "invalid_body", message: "install_id ต้องเป็น UUID" }, 400);
    const appVersion = typeof body?.app_version === "string" ? body.app_version.trim().slice(0, 50) || null : null;
    const model = typeof body?.model === "string" ? body.model.trim().slice(0, 100) || null : null;
    const key = randomToken(32);
    const db = getDb();
    const [cur] = await db
      .select({ disabledAt: schema.appInstalls.disabledAt, label: schema.appInstalls.label, projectCode: schema.appInstalls.assignedProjectCode })
      .from(schema.appInstalls).where(eq(schema.appInstalls.installId, installId)).limit(1);
    if (cur?.disabledAt) return c.json(disabled, 403);
    const [row] = await db
      .insert(schema.appInstalls)
      .values({ installId, appVersion, model, deviceKeyHash: sha256Hex(key) })
      .onConflictDoUpdate({
        target: schema.appInstalls.installId,
        set: { deviceKeyHash: sha256Hex(key), model, appVersion: sql`coalesce(${appVersion}, ${schema.appInstalls.appVersion})`, lastSeenAt: new Date() },
      })
      .returning({ id: schema.appInstalls.id });
    // ลงทะเบียนซ้ำ = key เดิมใช้ไม่ได้ทันที — เหตุการณ์ด้านความปลอดภัย ต้องตรวจย้อนได้ (AD-155)
    await audit({
      userId: null,
      actor: "device",
      action: "register",
      entity: "app_install",
      entityId: row.id,
      label: cur?.label ?? model,
      projectCode: cur?.projectCode ?? null,
      detail: cur ? `ลงทะเบียนซ้ำ (ออก key ใหม่) · แอป ${appVersion ?? "-"}` : `ลงทะเบียนเครื่องใหม่ · แอป ${appVersion ?? "-"}`,
    });
    return c.json({ device_id: row.id, device_key: key }, 201);
  })

  // คนขับเลือกโครงการ/เส้นทางเองในแอป (AD-148) → ค่าที่กำหนดบนเว็บเปลี่ยนตาม (ใครเปลี่ยนล่าสุดได้)
  // route_id null = เลือกโครงการแล้วยังไม่ได้เลือกเส้นทาง · แอปส่งเฉพาะตอนคนขับเลือก ไม่ใช่ทุกรอบที่ถาม
  .post("/device/choice", async (c) => {
    const key = c.req.header("x-device-key");
    if (!key || key.length < 20) return c.json(unauthorized, 401);
    const db = getDb();
    const [d] = await db.select().from(schema.appInstalls).where(eq(schema.appInstalls.deviceKeyHash, sha256Hex(key))).limit(1);
    if (!d) return c.json({ error: "unregistered", message: "ไม่พบเครื่องนี้ — ลงทะเบียนใหม่" }, 401);
    if (d.disabledAt) return c.json(disabled, 403);
    const body = (await c.req.json().catch(() => null)) as { project_code?: unknown; route_id?: unknown; plate_number?: unknown } | null;
    const project = typeof body?.project_code === "string" ? body.project_code.trim().slice(0, 50) : "";
    const routeId = body?.route_id == null ? null : Number(body.route_id);
    // เลขทะเบียนส่งมาพร้อมเส้นทาง (AD-160) — ไม่ส่ง = ไม่แตะ · แอปเก่าไม่ส่งช่องนี้
    const plate = parsePlate(body?.plate_number);
    if (plate === INVALID) return c.json({ error: "invalid_body", message: `เลขทะเบียนยาวได้ไม่เกิน ${PLATE_MAX} ตัวอักษร` }, 400);
    if (!project || !(await projectExists(project))) return c.json({ error: "invalid_body", message: "ไม่พบโครงการนี้" }, 400);
    if (routeId !== null) {
      const [r] = Number.isInteger(routeId)
        ? await db
            .select({ id: schema.routeRefs.routeId })
            .from(schema.routeRefs)
            .where(and(eq(schema.routeRefs.routeId, routeId), eq(schema.routeRefs.projectCode, project)))
            .limit(1)
        : [];
      if (!r) return c.json({ error: "invalid_body", message: "เส้นทางนี้ไม่อยู่ในโครงการที่เลือก" }, 400);
    }
    const routeChanged = project !== d.assignedProjectCode || routeId !== d.assignedRouteId;
    const plateChanged = plate !== undefined && plate !== d.plateNumber;
    if (routeChanged || plateChanged) {
      await db
        .update(schema.appInstalls)
        .set({
          ...(routeChanged ? { assignedProjectCode: project, assignedRouteId: routeId, projectCode: project, currentRouteId: routeId } : {}),
          ...(plateChanged ? { plateNumber: plate } : {}),
          lastSeenAt: new Date(),
        })
        .where(eq(schema.appInstalls.id, d.id));
      const detail = [
        routeChanged && `โครงการ ${d.assignedProjectCode ?? "(ไม่กำหนด)"} → ${project} · เส้นทาง ${d.assignedRouteId ?? "(ไม่กำหนด)"} → ${routeId ?? "(ไม่กำหนด)"}`,
        plateChanged && `เลขทะเบียน ${d.plateNumber ?? "(ไม่มี)"} → ${plate ?? "(ไม่มี)"}`,
      ].filter(Boolean);
      await audit({
        userId: null,
        actor: "device",
        action: "update",
        entity: "app_install",
        entityId: d.id,
        label: d.label ?? (plateChanged ? plate : d.plateNumber) ?? d.model,
        projectCode: project,
        changes: {
          ...(routeChanged ? { assignedProjectCode: [d.assignedProjectCode, project], assignedRouteId: [d.assignedRouteId, routeId] } : {}),
          ...(plateChanged ? { plateNumber: [d.plateNumber, plate] } : {}),
        },
        detail: `คนขับเลือกในแอป: ${detail.join(" · ")}`,
      });
    }
    return c.json({ ok: true, assigned_project_code: project, assigned_route_id: routeId, plate_number: plateChanged ? plate : d.plateNumber });
  })

  // สถานะรถจากแอป (AD-160): คนขับกด "งดให้บริการ"/"กลับมาให้บริการ" หรือแก้เลขทะเบียน — ส่งเฉพาะช่องที่เปลี่ยน
  // changed_at = เวลาที่กดจริงบนเครื่อง (กดตอนออฟไลน์แล้วส่งทีหลัง) · ไม่ส่ง/เพี้ยน = เวลาที่เซิร์ฟเวอร์ได้รับ
  .post("/device/status", async (c) => {
    const key = c.req.header("x-device-key");
    if (!key || key.length < 20) return c.json(unauthorized, 401);
    const db = getDb();
    const [d] = await db.select().from(schema.appInstalls).where(eq(schema.appInstalls.deviceKeyHash, sha256Hex(key))).limit(1);
    if (!d) return c.json({ error: "unregistered", message: "ไม่พบเครื่องนี้ — ลงทะเบียนใหม่" }, 401);
    if (d.disabledAt) return c.json(disabled, 403);
    const body = (await c.req.json().catch(() => null)) as { out_of_service?: unknown; plate_number?: unknown; changed_at?: unknown } | null;
    if (body?.out_of_service !== undefined && typeof body.out_of_service !== "boolean")
      return c.json({ error: "invalid_body", message: "out_of_service ต้องเป็น true/false" }, 400);
    const plate = parsePlate(body?.plate_number);
    if (plate === INVALID) return c.json({ error: "invalid_body", message: `เลขทะเบียนยาวได้ไม่เกิน ${PLATE_MAX} ตัวอักษร` }, 400);
    const out = body?.out_of_service as boolean | undefined;
    if (out === undefined && plate === undefined) return c.json({ error: "invalid_body", message: "ส่ง out_of_service หรือ plate_number อย่างน้อยหนึ่งช่อง" }, 400);

    const now = new Date();
    const reportedAt = typeof body?.changed_at === "string" ? new Date(body.changed_at) : null;
    // ยอมรับเวลาย้อนหลังไม่เกิน 7 วัน และไม่ล้ำอนาคต (นาฬิกาเครื่องเพี้ยน)
    const changedAt = reportedAt && !Number.isNaN(reportedAt.getTime()) && reportedAt <= now && now.getTime() - reportedAt.getTime() <= 7 * 86400e3 ? reportedAt : now;
    // ส่งซ้ำ/ส่งช้ากว่ารายการที่บันทึกแล้ว → ไม่ย้อนสถานะ
    const serviceChanged = out !== undefined && out !== d.outOfService && (!d.serviceChangedAt || changedAt >= d.serviceChangedAt);
    const plateChanged = plate !== undefined && plate !== d.plateNumber;
    if (serviceChanged || plateChanged) {
      await db
        .update(schema.appInstalls)
        .set({
          ...(serviceChanged ? { outOfService: out, serviceChangedAt: changedAt } : {}),
          ...(plateChanged ? { plateNumber: plate } : {}),
          lastSeenAt: now,
        })
        .where(eq(schema.appInstalls.id, d.id));
      const plateNow = plateChanged ? plate : d.plateNumber;
      await audit({
        userId: null,
        actor: "device",
        action: "update",
        entity: "app_install",
        entityId: d.id,
        label: d.label ?? plateNow ?? d.model,
        projectCode: d.assignedProjectCode ?? d.projectCode,
        changes: {
          ...(serviceChanged ? { outOfService: [d.outOfService, out] } : {}),
          ...(plateChanged ? { plateNumber: [d.plateNumber, plate] } : {}),
        },
        detail: [
          serviceChanged && (out ? "คนขับกดงดให้บริการ" : "คนขับกดกลับมาให้บริการ"),
          plateChanged && `เลขทะเบียน ${d.plateNumber ?? "(ไม่มี)"} → ${plate ?? "(ไม่มี)"}`,
        ]
          .filter(Boolean)
          .join(" · "),
      });
    }
    return c.json({
      ok: true,
      out_of_service: serviceChanged ? out : d.outOfService,
      plate_number: plateChanged ? plate : d.plateNumber,
    });
  })

  // ประวัติการเล่นโฆษณา (AD-163) — แอปเก็บไว้ในเครื่องแล้วส่งเป็นชุด ส่งซ้ำได้ (กันซ้ำด้วย install_id + client_log_id)
  // รับเฉพาะโฆษณาที่แคมเปญ target โครงการที่ส่งมา (ไม่ตรวจกับรายการปัจจุบัน — log ที่เล่นตอนออฟไลน์อาจเป็นแคมเปญที่จบแล้ว)
  // ตอบ rejected = client_log_id ที่ไม่รับ แอปลบทิ้งได้ ไม่ต้องส่งซ้ำ
  .post("/device/play-logs", async (c) => {
    const key = c.req.header("x-device-key");
    if (!key || key.length < 20) return c.json(unauthorized, 401);
    const db = getDb();
    const [d] = await db.select().from(schema.appInstalls).where(eq(schema.appInstalls.deviceKeyHash, sha256Hex(key))).limit(1);
    if (!d) return c.json({ error: "unregistered", message: "ไม่พบเครื่องนี้ — ลงทะเบียนใหม่" }, 401);
    if (d.disabledAt) return c.json(disabled, 403);
    const parsed = appPlayLogBatchSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", message: parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join(" · ") }, 400);

    const now = Date.now();
    const logs = parsed.data.logs;
    const pairs = [...new Set(logs.map((l) => `${l.ad_id.toLowerCase()}|${l.project_code}`))];
    const ids = [...new Set(logs.map((l) => l.ad_id.toLowerCase()))];
    const allowed = new Set(
      (
        await db
          .selectDistinct({ id: schema.creatives.id, project: schema.campaignTargets.projectCode })
          .from(schema.creatives)
          .innerJoin(schema.campaignTargets, eq(schema.campaignTargets.campaignId, schema.creatives.campaignId))
          .where(inArray(schema.creatives.id, ids))
      )
        .map((r) => `${r.id}|${r.project}`)
        .filter((p) => pairs.includes(p)),
    );
    const rejected: string[] = [];
    const values: (typeof schema.appPlayLogs.$inferInsert)[] = [];
    for (const l of logs) {
      const startedAt = new Date(l.started_at);
      const age = now - startedAt.getTime();
      // เก่าเกินระยะที่งานสรุปยอดย้อนไปนับ หรือนาฬิกาเครื่องล้ำอนาคต = ไม่รับ
      if (!allowed.has(`${l.ad_id.toLowerCase()}|${l.project_code}`) || age > PLAY_LOG_MAX_AGE_DAYS * 86400e3 || age < -10 * 60e3) {
        rejected.push(l.client_log_id);
        continue;
      }
      values.push({
        installId: d.installId,
        clientLogId: l.client_log_id,
        creativeId: l.ad_id.toLowerCase(),
        projectCode: l.project_code,
        routeId: l.route_id ?? null,
        startedAt,
        playedMs: l.played_ms,
        completed: l.completed,
      });
    }
    if (values.length) await db.insert(schema.appPlayLogs).values(values).onConflictDoNothing();
    return c.json({ accepted: values.length, rejected });
  })

  // พิกัดดิบ (AD-175): แอปเก็บทุก 1 วินาทีขณะเปิดเส้นทาง ส่งเป็นชุดทุก ~10 วินาที (AD-179 · สูงสุด 500 จุด) · ส่งซ้ำได้ (เครื่อง+เวลาเดิม ข้าม)
  .post("/device/locations", async (c) => {
    const key = c.req.header("x-device-key");
    if (!key || key.length < 20) return c.json(unauthorized, 401);
    const db = getDb();
    const [d] = await db.select().from(schema.appInstalls).where(eq(schema.appInstalls.deviceKeyHash, sha256Hex(key))).limit(1);
    if (!d) return c.json({ error: "unregistered", message: "ไม่พบเครื่องนี้ — ลงทะเบียนใหม่" }, 401);
    if (d.disabledAt) return c.json(disabled, 403);
    const parsed = locationBatchSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", message: parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join(" · ") }, 400);
    return c.json(await saveLocations(db, d, parsed.data.points));
  })

  // แอปถามทุก 3 นาที (StationAnnouncer LINK_POLL_MS): ส่งโครงการ/เส้นทางที่เปิดอยู่มา (x-project-code, x-route-id) ได้คำสั่งกลับไป
  .get("/device/state", async (c) => {
    const key = c.req.header("x-device-key");
    if (!key || key.length < 20) return c.json(unauthorized, 401);
    const db = getDb();
    const [d] = await db.select().from(schema.appInstalls).where(eq(schema.appInstalls.deviceKeyHash, sha256Hex(key))).limit(1);
    if (!d) return c.json({ error: "unregistered", message: "ไม่พบเครื่องนี้ — ลงทะเบียนใหม่" }, 401);
    if (d.disabledAt) return c.json(disabled, 403);
    const reported = c.req.header("x-project-code")?.trim().slice(0, 50) || null;
    const routeHeader = Number(c.req.header("x-route-id"));
    const currentRouteId = Number.isInteger(routeHeader) && routeHeader > 0 ? routeHeader : null;
    const project = d.assignedProjectCode ?? reported;
    const version = c.req.header("x-app-version")?.trim().slice(0, 50) || null;
    // โครงการที่รายงานมาต้องมีอยู่จริง (กัน FK ล้ม) — ไม่มีก็ไม่บันทึกโครงการ
    const knownProject = project && (project === d.projectCode || (await projectExists(project))) ? project : d.projectCode;
    // แบตเตอรี่โทรศัพท์ (AD-168): x-battery-pct 0–100 · x-battery-charging true/false — แอปเก่าไม่ส่ง = ไม่แตะค่าเดิม
    const battery = parseBattery(c.req.header("x-battery-pct"), c.req.header("x-battery-charging"));
    // สถานะอัปเดตแอป (AD-169) — แอปตั้งแต่ 1.0.5 ส่ง x-app-version-code เสมอ ใช้เป็นตัวบอกว่ามีรายงานสถานะมาด้วย
    const update = parseUpdateStatus(c.req.header.bind(c.req));
    const now = new Date();
    await db
      .update(schema.appInstalls)
      .set({
        lastSeenAt: now,
        projectCode: knownProject,
        currentRouteId,
        ...(version ? { appVersion: version } : {}),
        ...(battery ? { batteryPct: battery.pct, batteryCharging: battery.charging, batteryAt: now } : {}),
        ...(update ? { ...update, updateReportedAt: now } : {}),
      })
      .where(eq(schema.appInstalls.id, d.id));
    // ประวัติแบต (AD-170) — ทุก ~5 นาที พร้อมแหล่งไฟ อุณหภูมิ เปิดเส้นทาง/ต่อ dongle อยู่ไหม + เส้นทาง/เวอร์ชันแอป (AD-174) · บันทึกไม่ได้ไม่กระทบคำตอบ
    if (battery) {
      await maybeLogBattery(db, d, { pct: battery.pct, charging: battery.charging, ...parseBatteryExtras(c.req.header.bind(c.req)), onRoute: currentRouteId !== null, routeId: currentRouteId, appVersion: version ?? d.appVersion }, now).catch((e) =>
        console.error("battery log failed", e),
      );
    }
    c.header("Cache-Control", "private, no-cache");
    return c.json({
      device_id: d.id,
      label: d.label,
      assigned_project_code: d.assignedProjectCode,
      assigned_route_id: d.assignedRouteId,
      // ข้อมูลรถที่เว็บเก็บไว้ (AD-160) — แอปที่ติดตั้งใหม่ใช้เติมช่องเลขทะเบียน
      plate_number: d.plateNumber,
      // เลข Chassis กรอกบนเว็บ (AD-160) — แอปเก็บไว้ในเครื่อง (AD-179)
      chassis_number: d.chassisNumber,
      out_of_service: d.outOfService,
      ads_refresh_at: d.adsRefreshAt?.toISOString() ?? null,
      // ผู้ดูแลกด "สั่งอัปเดตแอป" (AD-169) — แอปเช็กเวอร์ชันทันทีเมื่อค่านี้ใหม่กว่าที่เคยทำ
      app_update_at: d.appUpdateAt?.toISOString() ?? null,
      ...(await stateAnnouncements(db, knownProject, currentRouteId, d.id, new URL(c.req.url).origin)),
      server_time: new Date().toISOString(),
    });
  })

  // ข้อมูลรถ (AD-179): แอปเรียกตอนเปิดถ้ายังไม่มีเลข Chassis ในเครื่อง — อ่านอย่างเดียว ไม่แตะ last_seen หรือค่าอื่น
  .get("/device/vehicle", async (c) => {
    const key = c.req.header("x-device-key");
    if (!key || key.length < 20) return c.json(unauthorized, 401);
    const i = schema.appInstalls;
    const [d] = await getDb()
      .select({ disabledAt: i.disabledAt, plateNumber: i.plateNumber, chassisNumber: i.chassisNumber, outOfService: i.outOfService })
      .from(i)
      .where(eq(i.deviceKeyHash, sha256Hex(key)))
      .limit(1);
    if (!d) return c.json({ error: "unregistered", message: "ไม่พบเครื่องนี้ — ลงทะเบียนใหม่" }, 401);
    if (d.disabledAt) return c.json(disabled, 403);
    c.header("Cache-Control", "private, no-cache");
    return c.json({ plate_number: d.plateNumber, chassis_number: d.chassisNumber, out_of_service: d.outOfService });
  })

  // ไฟล์แนบประกาศฉุกเฉิน (AD-137) — เฉพาะประกาศที่ยังไม่หมดเวลา/ไม่ถูกยกเลิก
  .get("/emergencies/:id/media", async (c) => {
    const id = c.req.param("id");
    if (!/^[0-9a-f-]{36}$/i.test(id)) return c.json({ error: "not_found" }, 404);
    const [e] = await getDb()
      .select({ key: schema.emergencyBroadcasts.mediaR2Key, expiresAt: schema.emergencyBroadcasts.expiresAt, cancelledAt: schema.emergencyBroadcasts.cancelledAt })
      .from(schema.emergencyBroadcasts)
      .where(eq(schema.emergencyBroadcasts.id, id))
      .limit(1);
    if (!e?.key || e.cancelledAt || e.expiresAt <= new Date()) return c.json({ error: "not_found" }, 404);
    return c.redirect(await storage.presignDownload(e.key), 302);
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

/**
 * ประกาศของเครื่องนี้ (AD-144) — announcements: ทุกประเภท พร้อมสีของประเภท (แอปรุ่นใหม่)
 * emergencies: เฉพาะฉุกเฉิน รูปแบบเดิม — แอปรุ่นก่อน AD-145 ขึ้นเต็มจอทุกอัน จึงไม่ส่งประกาศทั่วไปให้
 */
async function stateAnnouncements(db: Db, project: string | null, routeId: number | null, installId: string, origin: string) {
  if (!project) return { announcements: [], emergencies: [] };
  const [rows, styles] = await Promise.all([activeEmergencies(db, project, new Date(), { routeId, installId }), announcementStyles(db)]);
  const announcements = rows.map((e) => ({
    id: e.id,
    kind: e.kind,
    message: e.message,
    bg_color: styles[e.kind].bgColor,
    text_color: styles[e.kind].textColor,
    created_at: e.createdAt,
    expires_at: e.expiresAt,
    repeat_every_min: e.repeatEveryMin,
    // รูป/วิดีโอแนบ (AD-137) — URL อยู่บนโฮสต์ API (ส่ง key) แล้ว redirect ไป R2
    media: e.media ? { type: e.media.kind, bytes: e.media.bytes, sha256: e.media.sha256, url: `${origin}/api/station/emergencies/${e.id}/media` } : null,
  }));
  return { announcements, emergencies: announcements.filter((a) => a.kind !== "general") };
}
