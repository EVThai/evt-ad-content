// ประกาศ (AD-207, AD-144: ทั่วไป + ฉุกเฉิน 3 ระดับ, AD-149: ตั้งเวลา/บันทึกไว้ใช้ซ้ำ) — super_admin ทุกโครงการ · project_admin เฉพาะโครงการที่ดูแล
// ประกาศหนึ่งรายการ = ข้อความ + ประเภท + โครงการ/เส้นทาง/เครื่อง + ช่วงวันที่ วันในสัปดาห์ เวลาในวัน — แก้ไข ปิด/เปิด ลบ ได้
// สีของแต่ละประเภท: ทุกคนดูได้ · super_admin แก้ได้
// ที่กำลังแสดงทันที: FCM ปลุกอุปกรณ์ที่มี token ให้ sync เดี๋ยวนี้ · ตั้งเวลาไว้: อุปกรณ์ได้เองในรอบ sync/ถามคำสั่งถัดไป
import { and, desc, eq, gt, inArray, isNotNull, isNull, or } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { getDb, schema } from "@evt/ad-db";
import { audit, diffChanges } from "../audit";
import { canAccessProject, requireAdmin, type AdminEnv, type SessionUser } from "../auth";
import { push, type PushResult } from "../fcm";
import { ANNOUNCEMENT_KIND_LABELS, ANNOUNCEMENT_KINDS, MEDIA_LIMITS, type AnnouncementKind } from "@evt/ad-shared";
import { announcementStyles } from "../manifest";
import { ALL_DAYS, announcementStatus, type AnnouncementStatus } from "../announcement-schedule";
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

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "เวลาต้องเป็น HH:mm");
const mediaSchema = z.object({
  key: z.string().regex(MEDIA_KEY),
  mime: z.string(),
  bytes: z.number().int().min(1),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});

/**
 * ประกาศหนึ่งรายการ — เวลา: durationMin = เริ่มทันทีนานเท่านี้ · หรือ startsAt/endsAt (+ วันในสัปดาห์ เวลาในวัน) = ตั้งเวลา (AD-149)
 * media: ไฟล์ที่อัปโหลดแล้วผ่าน /media-url · ตอนแก้ไข ไม่ส่ง = คงไฟล์เดิม · null = เอาไฟล์ออก
 */
const announcementSchema = z
  .object({
    projectCode: z.string().min(1).max(50),
    kind: z.enum(ANNOUNCEMENT_KINDS).default("emergency_high"),
    name: z.string().trim().max(100).nullable().optional(),
    message: z.string().trim().min(1).max(300),
    durationMin: z
      .number()
      .int()
      .refine((v) => (EMERGENCY_DURATIONS as readonly number[]).includes(v), { message: "ระยะเวลาประกาศไม่ถูกต้อง" })
      .optional(),
    startsAt: z.iso.datetime({ offset: true }).optional(),
    endsAt: z.iso.datetime({ offset: true }).optional(),
    dailyStart: hhmm.nullable().default(null),
    dailyEnd: hhmm.nullable().default(null),
    daysOfWeek: z.number().int().min(1).max(ALL_DAYS).default(ALL_DAYS),
    /** ว่างทั้งคู่ = ทุกอุปกรณ์ในโครงการ (AD-136) */
    routeIds: z.array(z.number().int().positive()).max(100).default([]),
    appInstallIds: z.array(z.uuid()).max(500).default([]),
    media: mediaSchema.nullable().optional(),
  })
  .superRefine((v, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: "custom", message });
    if (v.durationMin === undefined && (!v.startsAt || !v.endsAt)) issue("ต้องเลือกระยะเวลา หรือวันเวลาเริ่มและสิ้นสุด");
    if (v.startsAt && v.endsAt && new Date(v.endsAt) <= new Date(v.startsAt)) issue("วันเวลาสิ้นสุดต้องหลังวันเวลาเริ่ม");
    if ((v.dailyStart === null) !== (v.dailyEnd === null)) issue("ต้องระบุเวลาเริ่มและเวลาสิ้นสุดในวันคู่กัน");
    if (v.dailyStart && v.dailyEnd && v.dailyEnd <= v.dailyStart) issue("เวลาสิ้นสุดในวันต้องหลังเวลาเริ่ม (ไม่ข้ามเที่ยงคืน)");
  });
type AnnouncementInput = z.infer<typeof announcementSchema>;

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const stylesSchema = z.partialRecord(z.enum(ANNOUNCEMENT_KINDS), z.object({ bgColor: hex, textColor: hex }));

export type EmergencyItem = {
  id: string;
  kind: AnnouncementKind;
  name: string | null;
  projectCode: string;
  projectName: string;
  message: string;
  createdAt: string;
  startsAt: string;
  expiresAt: string;
  dailyStart: string | null;
  dailyEnd: string | null;
  daysOfWeek: number;
  /** แสดงอยู่ · รอเริ่ม · นอกวัน/เวลา · หมดช่วง · ปิดไว้ (AD-149) */
  status: AnnouncementStatus;
  active: boolean;
  cancelled: boolean;
  routeIds: number[];
  appInstallIds: string[];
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
    .limit(200);
  const routeIds = [...new Set(rows.flatMap(({ e }) => e.routeIds ?? []))];
  const installIds = [...new Set(rows.flatMap(({ e }) => e.appInstallIds ?? []))];
  const [routeNames, installNames] = await Promise.all([
    routeIds.length ? getDb().select({ id: s.routeRefs.routeId, name: s.routeRefs.name }).from(s.routeRefs).where(inArray(s.routeRefs.routeId, routeIds)) : [],
    installIds.length
      ? getDb()
          .select({ id: s.appInstalls.id, label: s.appInstalls.label, model: s.appInstalls.model })
          .from(s.appInstalls)
          .where(inArray(s.appInstalls.id, installIds))
      : [],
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
  return rows.map(({ e, projectName }) => {
    const status = announcementStatus(e, now);
    return {
      id: e.id,
      kind: e.kind,
      name: e.name,
      projectCode: e.projectCode,
      projectName,
      message: e.message,
      createdAt: e.createdAt.toISOString(),
      startsAt: e.startsAt.toISOString(),
      expiresAt: e.expiresAt.toISOString(),
      dailyStart: e.dailyStart,
      dailyEnd: e.dailyEnd,
      daysOfWeek: e.daysOfWeek,
      status,
      active: status === "active",
      cancelled: !!e.cancelledAt,
      routeIds: e.routeIds ?? [],
      appInstallIds: e.appInstallIds ?? [],
      target: targetOf(e),
      mediaKind: e.mediaKind === "image" || e.mediaKind === "video" ? e.mediaKind : null,
    };
  });
}

/** สรุปช่วงเวลาไว้ใน audit */
function scheduleText(v: { startsAt: Date; expiresAt: Date; dailyStart: string | null; dailyEnd: string | null; daysOfWeek: number }) {
  const fmt = (d: Date) => d.toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "short", timeStyle: "short" });
  const days = v.daysOfWeek === ALL_DAYS ? "" : ` · วัน ${["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"].filter((_, i) => v.daysOfWeek & (1 << i)).join(",")}`;
  const hours = v.dailyStart ? ` · ${v.dailyStart}–${v.dailyEnd}` : "";
  return `${fmt(v.startsAt)} – ${fmt(v.expiresAt)}${days}${hours}`;
}

type Row = typeof s.emergencyBroadcasts.$inferSelect;

/**
 * ตรวจและแปลงเป็นค่าที่บันทึก — โครงการที่ดูแล · เส้นทาง/เครื่องอยู่ในโครงการ · ไฟล์แนบอัปโหลดเสร็จ
 * cur = รายการเดิมตอนแก้ไข (คงไฟล์แนบเดิมถ้าไม่ส่ง media มา)
 */
async function prepare(v: AnnouncementInput, me: SessionUser, cur?: Row) {
  const fail = (status: 400 | 409, error: string, message: string) => ({ fail: { status, error, message } }) as const;
  if (!canAccessProject(me, v.projectCode)) return fail(400, "invalid_project", "คุณส่งประกาศในโครงการนี้ไม่ได้");
  const db = getDb();
  const [p] = await db.select().from(s.projectRefs).where(eq(s.projectRefs.projectCode, v.projectCode)).limit(1);
  if (!p) return fail(400, "invalid_project", "ไม่พบโครงการ");
  // เส้นทาง/เครื่องที่เลือกต้องอยู่ในโครงการนี้
  const routeIds = [...new Set(v.routeIds)];
  const installIds = [...new Set(v.appInstallIds.map((x) => x.toLowerCase()))];
  if (routeIds.length) {
    const ok = await db
      .select({ id: s.routeRefs.routeId })
      .from(s.routeRefs)
      .where(and(eq(s.routeRefs.projectCode, v.projectCode), inArray(s.routeRefs.routeId, routeIds)));
    if (ok.length !== routeIds.length) return fail(400, "invalid_body", "มีเส้นทางที่ไม่อยู่ในโครงการนี้");
  }
  if (installIds.length) {
    const ok = await db
      .select({ id: s.appInstalls.id })
      .from(s.appInstalls)
      .where(
        and(inArray(s.appInstalls.id, installIds), or(eq(s.appInstalls.projectCode, v.projectCode), eq(s.appInstalls.assignedProjectCode, v.projectCode))),
      );
    if (ok.length !== installIds.length) return fail(400, "invalid_body", "มีเครื่องที่ไม่อยู่ในโครงการนี้");
  }
  // ไฟล์แนบใหม่ต้องอัปโหลดเสร็จและขนาดตรง
  const m = v.media;
  let media: Partial<Row> = {};
  if (m) {
    const type = EMERGENCY_MEDIA[m.mime];
    if (!type || !m.key.endsWith(`.${type.ext}`)) return fail(400, "invalid_body", "ชนิดไฟล์แนบไม่ถูกต้อง");
    const head = await storage.headObject(m.key);
    if (!head || head.bytes !== m.bytes) return fail(409, "not_uploaded", "ไฟล์แนบยังอัปโหลดไม่เสร็จ — ลองใหม่");
    media = { mediaR2Key: m.key, mediaKind: type.kind, mediaMime: m.mime, mediaBytes: m.bytes, mediaSha256: m.sha256 };
  } else if (m === null || !cur) {
    media = { mediaR2Key: null, mediaKind: null, mediaMime: null, mediaBytes: null, mediaSha256: null };
  }
  // ส่งทันที = เริ่มตอนนี้ ไม่จำกัดวัน/เวลา · ตั้งเวลา = ตามที่เลือก
  const now = new Date();
  const timing =
    v.durationMin !== undefined
      ? { startsAt: now, expiresAt: new Date(now.getTime() + v.durationMin * 60e3), dailyStart: null, dailyEnd: null, daysOfWeek: ALL_DAYS }
      : { startsAt: new Date(v.startsAt!), expiresAt: new Date(v.endsAt!), dailyStart: v.dailyStart, dailyEnd: v.dailyEnd, daysOfWeek: v.daysOfWeek };
  if (timing.expiresAt <= now) return fail(400, "invalid_body", "วันเวลาสิ้นสุดต้องอยู่ในอนาคต");
  return {
    values: {
      projectCode: v.projectCode,
      kind: v.kind,
      name: v.name || null,
      message: v.message,
      routeIds: routeIds.length ? routeIds : null,
      appInstallIds: installIds.length ? installIds : null,
      ...media,
      ...timing,
    },
    targeted: routeIds.length > 0 || installIds.length > 0,
  } as const;
}

/** ประกาศทั้งโครงการที่ขึ้นตอนนี้ ปลุกจอป้ายให้ sync ทันที — เลือกเส้นทาง/เครื่อง = เฉพาะแอปในรถ (ถามทุก ~1 นาที) */
async function wakeIfShowing(row: Row, reason: string) {
  if (row.routeIds?.length || row.appInstallIds?.length || announcementStatus(row) !== "active") return null;
  return wakeProject(row.projectCode, { type: "sync", reason, id: row.id }).catch((e: unknown) => {
    console.error(e);
    return null;
  });
}

async function findManaged(me: SessionUser, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [e] = await getDb().select().from(s.emergencyBroadcasts).where(eq(s.emergencyBroadcasts.id, id)).limit(1);
  return e && canAccessProject(me, e.projectCode) ? e : null;
}

const bad = (parsed: { error: z.ZodError }) => ({ error: "invalid_body", message: parsed.error.issues.map((i) => i.message).join(" · ") });

/** ปลุกอุปกรณ์ที่ใช้งานอยู่ในโครงการ + ล้าง token ที่ FCM บอกว่าเสีย */
async function wakeProject(projectCode: string, data: Record<string, string>): Promise<PushResult & { devices: number }> {
  const db = getDb();
  const devices = await db
    .select({ id: s.devices.id, token: s.devices.fcmToken })
    .from(s.devices)
    .where(and(eq(s.devices.projectCode, projectCode), eq(s.devices.active, true), isNotNull(s.devices.fcmToken)));
  const r = await push.sendSync(
    devices.map((d) => d.token!),
    data,
  );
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
    const parsed = announcementSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json(bad(parsed), 400);
    const me = c.get("user");
    const prep = await prepare(parsed.data, me);
    if ("fail" in prep) return c.json({ error: prep.fail.error, message: prep.fail.message }, prep.fail.status);
    const [row] = await getDb()
      .insert(s.emergencyBroadcasts)
      .values({ ...prep.values, createdBy: me.id })
      .returning();
    // บันทึกก่อนส่ง push — ถ้า push ล่ม ประกาศยังอยู่ใน manifest
    await audit({
      userId: me.id,
      action: "create",
      entity: "emergency",
      entityId: row.id,
      label: row.name ?? row.message.slice(0, 100),
      projectCode: row.projectCode,
      detail: `${ANNOUNCEMENT_KIND_LABELS[row.kind]} · ${row.projectCode} · ${scheduleText(row)} · ${prep.targeted ? `เส้นทาง [${(row.routeIds ?? []).join(",")}] เครื่อง ${(row.appInstallIds ?? []).length}` : "ทั้งโครงการ"} · ${row.message}`,
    });
    return c.json({ id: row.id, status: announcementStatus(row), push: await wakeIfShowing(row, "emergency"), targeted: prep.targeted }, 201);
  })

  // แก้ไขประกาศที่บันทึกไว้ (AD-149) — ส่งค่าครบทุกช่องเหมือนตอนสร้าง · สถานะเปิด/ปิดคงเดิม
  .put("/:id", async (c) => {
    const me = c.get("user");
    const cur = await findManaged(me, c.req.param("id"));
    if (!cur) return c.json({ error: "not_found" }, 404);
    const parsed = announcementSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json(bad(parsed), 400);
    const prep = await prepare(parsed.data, me, cur);
    if ("fail" in prep) return c.json({ error: prep.fail.error, message: prep.fail.message }, prep.fail.status);
    const [row] = await getDb()
      .update(s.emergencyBroadcasts)
      .set({ ...prep.values, updatedAt: new Date() })
      .where(eq(s.emergencyBroadcasts.id, cur.id))
      .returning();
    await audit({
      userId: me.id,
      action: "update",
      entity: "emergency",
      entityId: row.id,
      label: row.name ?? row.message.slice(0, 100),
      projectCode: row.projectCode,
      changes: diffChanges(cur, row, ["name", "kind", "message", "startsAt", "expiresAt", "dailyStart", "dailyEnd", "daysOfWeek", "routeIds", "appInstallIds"]),
      detail: `แก้ไข ${ANNOUNCEMENT_KIND_LABELS[row.kind]} · ${row.projectCode} · ${scheduleText(row)} · ${row.message}`,
    });
    return c.json({ id: row.id, status: announcementStatus(row), push: await wakeIfShowing(row, "emergency") });
  })

  // เปิดกลับ (AD-149) — ได้ถ้ายังไม่หมดช่วง
  .post("/:id/resume", async (c) => {
    const me = c.get("user");
    const cur = await findManaged(me, c.req.param("id"));
    if (!cur) return c.json({ error: "not_found" }, 404);
    if (cur.expiresAt <= new Date()) return c.json({ error: "ended", message: "ประกาศนี้หมดช่วงแล้ว — แก้วันเวลาก่อนเปิด" }, 409);
    const [row] = await getDb()
      .update(s.emergencyBroadcasts)
      .set({ cancelledAt: null, updatedAt: new Date() })
      .where(eq(s.emergencyBroadcasts.id, cur.id))
      .returning();
    await audit({ userId: me.id, action: "update", entity: "emergency", entityId: row.id, label: row.name ?? row.message.slice(0, 100), projectCode: row.projectCode, detail: `เปิด ${row.projectCode} · ${row.message}` });
    return c.json({ ok: true, status: announcementStatus(row), push: await wakeIfShowing(row, "emergency") });
  })

  // ลบออกจากรายการ (AD-149)
  .delete("/:id", async (c) => {
    const me = c.get("user");
    const cur = await findManaged(me, c.req.param("id"));
    if (!cur) return c.json({ error: "not_found" }, 404);
    await getDb().delete(s.emergencyBroadcasts).where(eq(s.emergencyBroadcasts.id, cur.id));
    await audit({ userId: me.id, action: "delete", entity: "emergency", entityId: cur.id, label: cur.name ?? cur.message.slice(0, 100), projectCode: cur.projectCode, detail: `ลบ ${cur.projectCode} · ${cur.message}` });
    const showing = announcementStatus(cur) === "active" && !cur.routeIds?.length && !cur.appInstallIds?.length;
    const wake = showing ? await wakeProject(cur.projectCode, { type: "sync", reason: "emergency_cancel", id: cur.id }).catch(() => null) : null;
    return c.json({ ok: true, push: wake });
  })

  // ปิด (ยกเลิก) — เปิดกลับได้ด้วย /resume · ปลุกอุปกรณ์อีกครั้งให้เอาออก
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
    await db.update(s.emergencyBroadcasts).set({ cancelledAt: new Date(), updatedAt: new Date() }).where(eq(s.emergencyBroadcasts.id, e.id));
    await audit({ userId: me.id, action: "update", entity: "emergency", entityId: e.id, label: e.name ?? e.message.slice(0, 100), projectCode: e.projectCode, detail: `ปิด ${e.projectCode} · ${e.message}` });
    const wake = await wakeProject(e.projectCode, { type: "sync", reason: "emergency_cancel", id: e.id }).catch(() => null);
    return c.json({ ok: true, push: wake });
  });
