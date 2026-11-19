// ประกาศ (AD-207, AD-144: ทั่วไป + ฉุกเฉิน 3 ระดับ) — super_admin ทุกโครงการ · project_admin เฉพาะโครงการที่ดูแล
// สีของแต่ละประเภท: ทุกคนดูได้ · super_admin แก้ได้
// ส่งแล้ว: (1) ขึ้นใน manifest ของทุกอุปกรณ์ในโครงการทันที (2) FCM ปลุกอุปกรณ์ที่มี token ให้ sync เดี๋ยวนี้
import { and, desc, eq, gt, inArray, isNotNull, isNull, or } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { getDb, schema } from "@evt/ad-db";
import { audit } from "../audit";
import { canAccessProject, requireAdmin, type AdminEnv, type SessionUser } from "../auth";
import { push, type PushResult } from "../fcm";
import { ANNOUNCEMENT_KIND_LABELS, ANNOUNCEMENT_KINDS, MEDIA_LIMITS, type AnnouncementKind } from "@evt/ad-shared";
import { announcementStyles } from "../manifest";
import { randomUUID } from "crypto";
import { storage } from "../r2";

/** ไฟล์แนบประกาศฉุกเฉิน (AD-137): รูปหรือวิดีโอ ขนาดตามคลังสื่อ */
const EMERGENCY_MEDIA: Record<string, { kind: "image" | "video"; ext: string }> = {
  "image/jpeg": { kind: "image", ext: "jpg" },
  "image/png": { kind: "image", ext: "png" },
  "image/webp": { kind: "image", ext: "webp" },
  "video/mp4": { kind: "video", ext: "mp4" },
};
const MEDIA_KEY = /^media\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.(jpg|png|webp|mp4)$/;

const s = schema;

/** อายุประกาศที่เลือกได้ (นาที) */
export const EMERGENCY_DURATIONS = [15, 30, 60, 120, 240, 480, 1440] as const;

const sendSchema = z.object({
  projectCode: z.string().min(1).max(50),
  kind: z.enum(ANNOUNCEMENT_KINDS).default("emergency_high"),
  message: z.string().trim().min(1).max(300),
  durationMin: z
    .number()
    .int()
    .refine((v) => (EMERGENCY_DURATIONS as readonly number[]).includes(v), { message: "ระยะเวลาประกาศไม่ถูกต้อง" }),
  /** ว่างทั้งคู่ = ทุกอุปกรณ์ในโครงการ (AD-136) */
  routeIds: z.array(z.number().int().positive()).max(100).default([]),
  appInstallIds: z.array(z.uuid()).max(500).default([]),
  /** ไฟล์แนบที่อัปโหลดแล้วผ่าน /media-url (AD-137) */
  media: z
    .object({ key: z.string().regex(MEDIA_KEY), mime: z.string(), bytes: z.number().int().min(1), sha256: z.string().regex(/^[0-9a-f]{64}$/) })
    .nullable()
    .default(null),
});

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const stylesSchema = z.partialRecord(z.enum(ANNOUNCEMENT_KINDS), z.object({ bgColor: hex, textColor: hex }));

export type EmergencyItem = {
  id: string;
  kind: AnnouncementKind;
  projectCode: string;
  projectName: string;
  message: string;
  createdAt: string;
  expiresAt: string;
  active: boolean;
  cancelled: boolean;
  /** ขึ้นที่ไหน: "ทั้งโครงการ" หรือรายชื่อเส้นทาง/เครื่อง */
  target: string;
  /** ไฟล์แนบ (AD-137) */
  mediaKind: "image" | "video" | null;
};

export async function listEmergencies(u: SessionUser): Promise<EmergencyItem[]> {
  if (u.projectCodes !== null && !u.projectCodes.length) return [];
  const now = new Date();
  const rows = await getDb()
    .select({ e: s.emergencyBroadcasts, projectName: s.projectRefs.name })
    .from(s.emergencyBroadcasts)
    .innerJoin(s.projectRefs, eq(s.projectRefs.projectCode, s.emergencyBroadcasts.projectCode))
    .where(u.projectCodes === null ? undefined : inArray(s.emergencyBroadcasts.projectCode, u.projectCodes))
    .orderBy(desc(s.emergencyBroadcasts.createdAt))
    .limit(50);
  const routeIds = [...new Set(rows.flatMap(({ e }) => e.routeIds ?? []))];
  const installIds = [...new Set(rows.flatMap(({ e }) => e.appInstallIds ?? []))];
  const [routeNames, installNames] = await Promise.all([
    routeIds.length ? getDb().select({ id: s.routeRefs.routeId, name: s.routeRefs.name }).from(s.routeRefs).where(inArray(s.routeRefs.routeId, routeIds)) : [],
    installIds.length ? getDb().select({ id: s.appInstalls.id, label: s.appInstalls.label, model: s.appInstalls.model }).from(s.appInstalls).where(inArray(s.appInstalls.id, installIds)) : [],
  ]);
  const routeName = new Map(routeNames.map((r) => [r.id, r.name]));
  const installName = new Map(installNames.map((i) => [i.id, i.label ?? i.model ?? i.id.slice(0, 8)]));
  const targetOf = (e: (typeof rows)[number]["e"]) => {
    const parts = [
      ...(e.routeIds ?? []).map((id) => routeName.get(id) ?? `เส้นทาง ${id}`),
      ...(e.appInstallIds ?? []).map((id) => `เครื่อง ${installName.get(id) ?? id.slice(0, 8)}`),
    ];
    return parts.length ? parts.join(", ") : "ทั้งโครงการ";
  };
  return rows.map(({ e, projectName }) => ({
    id: e.id,
    kind: e.kind,
    projectCode: e.projectCode,
    projectName,
    message: e.message,
    createdAt: e.createdAt.toISOString(),
    expiresAt: e.expiresAt.toISOString(),
    active: !e.cancelledAt && e.expiresAt > now,
    cancelled: !!e.cancelledAt,
    target: targetOf(e),
    mediaKind: e.mediaKind === "image" || e.mediaKind === "video" ? e.mediaKind : null,
  }));
}

/** ปลุกอุปกรณ์ที่ใช้งานอยู่ในโครงการ + ล้าง token ที่ FCM บอกว่าเสีย */
async function wakeProject(projectCode: string, data: Record<string, string>): Promise<PushResult & { devices: number }> {
  const db = getDb();
  const devices = await db
    .select({ id: s.devices.id, token: s.devices.fcmToken })
    .from(s.devices)
    .where(and(eq(s.devices.projectCode, projectCode), eq(s.devices.active, true), isNotNull(s.devices.fcmToken)));
  const r = await push.sendSync(devices.map((d) => d.token!), data);
  if (r.invalidTokens.length) await db.update(s.devices).set({ fcmToken: null }).where(inArray(s.devices.fcmToken, r.invalidTokens));
  return { ...r, devices: devices.length };
}

export const adminEmergencyRoutes = new Hono<AdminEnv>()
  .use(requireAdmin(["super_admin", "project_admin"]))

  .get("/", async (c) => c.json({ emergencies: await listEmergencies(c.get("user")) }))

  // สีพื้นหลัง/ตัวหนังสือของแต่ละประเภท (AD-144)
  .get("/styles", async (c) => c.json({ styles: await announcementStyles(getDb()) }))

  .put("/styles", async (c) => {
    const me = c.get("user");
    if (me.role !== "super_admin") return c.json({ error: "forbidden", message: "เฉพาะผู้ดูแลระบบ" }, 403);
    const parsed = stylesSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", message: "สีต้องเป็นรูปแบบ #RRGGBB" }, 400);
    const db = getDb();
    const before = await announcementStyles(db);
    const changed: string[] = [];
    for (const k of ANNOUNCEMENT_KINDS) {
      const v = parsed.data[k];
      if (!v) continue;
      const style = { bgColor: v.bgColor.toUpperCase(), textColor: v.textColor.toUpperCase() };
      if (style.bgColor === before[k].bgColor && style.textColor === before[k].textColor) continue;
      await db
        .insert(s.announcementStyles)
        .values({ kind: k, ...style, updatedBy: me.id })
        .onConflictDoUpdate({ target: s.announcementStyles.kind, set: { ...style, updatedBy: me.id, updatedAt: new Date() } });
      changed.push(`${ANNOUNCEMENT_KIND_LABELS[k]} พื้น ${style.bgColor} ตัวหนังสือ ${style.textColor}`);
    }
    if (changed.length) await audit({ userId: me.id, action: "update", entity: "emergency", detail: `สีประกาศ: ${changed.join(" · ")}` });
    return c.json({ styles: await announcementStyles(db) });
  })

  // ขอ URL อัปโหลดรูป/วิดีโอแนบก่อนส่งประกาศ (AD-137) — ตรงเข้า R2 แบบคลังสื่อ
  .post("/media-url", async (c) => {
    const parsed = z.object({ mime: z.string(), bytes: z.number().int().min(1) }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
    const type = EMERGENCY_MEDIA[parsed.data.mime];
    if (!type) return c.json({ error: "unsupported_type", message: "แนบได้เฉพาะรูป JPG/PNG/WebP หรือวิดีโอ MP4" }, 400);
    const max = MEDIA_LIMITS[type.kind].maxBytes;
    if (parsed.data.bytes > max) return c.json({ error: "file_too_large", message: `ไฟล์ใหญ่เกิน ${max / 1024 / 1024} MB` }, 400);
    const now = new Date();
    const key = `media/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${randomUUID()}.${type.ext}`;
    return c.json({ key, uploadUrl: await storage.presignUpload(key, parsed.data.mime), headers: { "Content-Type": parsed.data.mime } });
  })

  // ดูไฟล์แนบในหลังบ้าน
  .get("/:id/media", async (c) => {
    const id = c.req.param("id");
    if (!/^[0-9a-f-]{36}$/i.test(id)) return c.json({ error: "not_found" }, 404);
    const [e] = await getDb().select().from(s.emergencyBroadcasts).where(eq(s.emergencyBroadcasts.id, id)).limit(1);
    if (!e?.mediaR2Key || !canAccessProject(c.get("user"), e.projectCode)) return c.json({ error: "not_found" }, 404);
    return c.redirect(await storage.presignDownload(e.mediaR2Key), 302);
  })

  .post("/", async (c) => {
    const parsed = sendSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", message: parsed.error.issues.map((i) => i.message).join(" · ") }, 400);
    const v = parsed.data;
    const me = c.get("user");
    if (!canAccessProject(me, v.projectCode)) return c.json({ error: "invalid_project", message: "คุณส่งประกาศในโครงการนี้ไม่ได้" }, 400);
    const db = getDb();
    const [p] = await db.select().from(s.projectRefs).where(eq(s.projectRefs.projectCode, v.projectCode)).limit(1);
    if (!p) return c.json({ error: "invalid_project", message: "ไม่พบโครงการ" }, 400);
    // เส้นทาง/เครื่องที่เลือกต้องอยู่ในโครงการนี้
    const routeIds = [...new Set(v.routeIds)];
    const installIds = [...new Set(v.appInstallIds.map((x) => x.toLowerCase()))];
    if (routeIds.length) {
      const ok = await db.select({ id: s.routeRefs.routeId }).from(s.routeRefs).where(and(eq(s.routeRefs.projectCode, v.projectCode), inArray(s.routeRefs.routeId, routeIds)));
      if (ok.length !== routeIds.length) return c.json({ error: "invalid_body", message: "มีเส้นทางที่ไม่อยู่ในโครงการนี้" }, 400);
    }
    if (installIds.length) {
      const ok = await db
        .select({ id: s.appInstalls.id })
        .from(s.appInstalls)
        .where(and(inArray(s.appInstalls.id, installIds), or(eq(s.appInstalls.projectCode, v.projectCode), eq(s.appInstalls.assignedProjectCode, v.projectCode))));
      if (ok.length !== installIds.length) return c.json({ error: "invalid_body", message: "มีเครื่องที่ไม่อยู่ในโครงการนี้" }, 400);
    }
    const targeted = routeIds.length > 0 || installIds.length > 0;
    // ไฟล์แนบต้องอัปโหลดเสร็จและขนาดตรง
    const m = v.media;
    const type = m ? EMERGENCY_MEDIA[m.mime] : null;
    if (m) {
      if (!type || !m.key.endsWith(`.${type.ext}`)) return c.json({ error: "invalid_body", message: "ชนิดไฟล์แนบไม่ถูกต้อง" }, 400);
      const head = await storage.headObject(m.key);
      if (!head || head.bytes !== m.bytes) return c.json({ error: "not_uploaded", message: "ไฟล์แนบยังอัปโหลดไม่เสร็จ — ลองใหม่" }, 409);
    }
    const [row] = await db
      .insert(s.emergencyBroadcasts)
      .values({
        projectCode: v.projectCode,
        kind: v.kind,
        message: v.message,
        routeIds: routeIds.length ? routeIds : null,
        appInstallIds: installIds.length ? installIds : null,
        ...(m && type ? { mediaR2Key: m.key, mediaKind: type.kind, mediaMime: m.mime, mediaBytes: m.bytes, mediaSha256: m.sha256 } : {}),
        expiresAt: new Date(Date.now() + v.durationMin * 60e3),
        createdBy: me.id,
      })
      .returning({ id: s.emergencyBroadcasts.id });
    // บันทึกก่อนส่ง push — ถ้า push ล่ม ประกาศยังอยู่ใน manifest
    await audit({
      userId: me.id,
      action: "create",
      entity: "emergency",
      entityId: row.id,
      detail: `${ANNOUNCEMENT_KIND_LABELS[v.kind]} · ${v.projectCode} · ${v.durationMin} นาที · ${targeted ? `เส้นทาง [${routeIds.join(",")}] เครื่อง ${installIds.length}` : "ทั้งโครงการ"} · ${v.message}`,
    });
    // ประกาศที่เลือกเส้นทาง/เครื่อง ไปเฉพาะแอปในรถ (ถามทุก ~1 นาที) — ไม่ต้องปลุกจอป้าย
    if (targeted) return c.json({ id: row.id, push: null, targeted: true }, 201);
    const wake = await wakeProject(v.projectCode, { type: "sync", reason: "emergency", id: row.id }).catch((e: unknown) => {
      console.error(e);
      return null;
    });
    return c.json({ id: row.id, push: wake }, 201);
  })

  // ยกเลิกก่อนหมดอายุ — ปลุกอุปกรณ์อีกครั้งให้เอาออก
  .post("/:id/cancel", async (c) => {
    const me = c.get("user");
    const db = getDb();
    const id = c.req.param("id");
    if (!/^[0-9a-f-]{36}$/i.test(id)) return c.json({ error: "not_found" }, 404);
    const [e] = await db
      .select()
      .from(s.emergencyBroadcasts)
      .where(and(eq(s.emergencyBroadcasts.id, id), isNull(s.emergencyBroadcasts.cancelledAt), gt(s.emergencyBroadcasts.expiresAt, new Date())));
    if (!e || !canAccessProject(me, e.projectCode)) return c.json({ error: "not_found" }, 404);
    await db.update(s.emergencyBroadcasts).set({ cancelledAt: new Date() }).where(eq(s.emergencyBroadcasts.id, e.id));
    await audit({ userId: me.id, action: "delete", entity: "emergency", entityId: e.id, detail: `ยกเลิก ${e.projectCode}` });
    const wake = await wakeProject(e.projectCode, { type: "sync", reason: "emergency_cancel", id: e.id }).catch(() => null);
    return c.json({ ok: true, push: wake });
  });
