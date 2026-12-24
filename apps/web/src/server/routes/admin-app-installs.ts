// เครื่องที่ติดตั้งแอป StationAnnouncer (AD-127, AD-134) — ดู · ตั้งชื่อ · กำหนดโครงการ/เส้นทาง · สั่งอัพเดตโฆษณา · ปิดใช้ · ลบ (AD-141)
// super_admin ทุกเครื่อง · project_admin เฉพาะเครื่องของโครงการที่ดูแล (โครงการที่กำหนดให้ หรือที่ขอโฆษณาล่าสุด) และกำหนดได้เฉพาะโครงการตัวเอง
import { and, desc, eq, inArray, isNotNull, isNull, or } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { getDb, schema, type Db } from "@evt/ad-db";
import { APP_SILENT_HOURS } from "@evt/ad-shared";
import { audit, diffChanges } from "../audit";
import { canAccessProject, requireAdmin, type AdminEnv, type SessionUser } from "../auth";
import { isOutdated } from "../app-version";
import { BATTERY_PERIODS, batteryAnalysis, batteryDailyCsv, batteryHistory, batteryInsights } from "../battery";
import { locationCsv, locationDays, locationMapTrack, locationTrack } from "../location";

/** ช่วงวิเคราะห์แบต 1 / 7 / 30 วัน — ค่าอื่น = 7 */
export const batteryDays = (v: string | undefined) => ((BATTERY_PERIODS as readonly number[]).includes(Number(v)) ? Number(v) : 7);
import { latestAppRelease } from "./admin-app-releases";

const s = schema;

export type AppInstallItem = {
  id: string;
  label: string | null;
  /** โครงการที่ขอโฆษณา/รายงานล่าสุด */
  projectCode: string | null;
  projectName: string | null;
  appVersion: string | null;
  model: string | null;
  lastAdCount: number | null;
  firstSeenAt: string;
  lastSeenAt: string;
  /** ไม่ได้ติดต่อเกิน APP_SILENT_HOURS */
  silent: boolean;
  /** ลงทะเบียนแล้ว (มี device key) — รับคำสั่งจากเว็บได้ */
  registered: boolean;
  assignedProjectCode: string | null;
  assignedRouteId: number | null;
  currentRouteId: number | null;
  adsRefreshAt: string | null;
  disabled: boolean;
  /** เลขทะเบียนจากแอป (AD-160) */
  plateNumber: string | null;
  /** เลข Chassis ที่ผู้ดูแลกรอก */
  chassisNumber: string | null;
  /** คนขับกดงดให้บริการอยู่ */
  outOfService: boolean;
  serviceChangedAt: string | null;
  /** แบตเตอรี่โทรศัพท์ล่าสุด (AD-168) — null = แอปเวอร์ชันที่ยังไม่ส่ง */
  batteryPct: number | null;
  batteryCharging: boolean | null;
  batteryAt: string | null;
  /** อัปเดตแอป (AD-169) — null = แอปเวอร์ชันที่ยังไม่รายงาน */
  appVersionCode: number | null;
  deviceOwner: boolean | null;
  updateReadyCode: number | null;
  updateError: string | null;
  appUpdateAt: string | null;
  /** ตำแหน่งล่าสุด (AD-175) — องศา WGS84 · ความแม่นยำเป็นเมตร */
  locationLat: number | null;
  locationLng: number | null;
  locationAccuracyM: number | null;
  locationAt: string | null;
};


/** เครื่องที่ผู้ใช้เห็น — project_admin: โครงการที่กำหนดให้หรือโครงการล่าสุดอยู่ในโครงการที่ดูแล */
function visible(u: SessionUser) {
  if (u.projectCodes === null) return undefined;
  return or(inArray(s.appInstalls.projectCode, u.projectCodes), inArray(s.appInstalls.assignedProjectCode, u.projectCodes));
}

export async function listAppInstalls(u: SessionUser, db: Db = getDb(), now = new Date()): Promise<AppInstallItem[]> {
  if (u.projectCodes !== null && u.projectCodes.length === 0) return [];
  const rows = await db
    .select({ i: s.appInstalls, projectName: s.projectRefs.name })
    .from(s.appInstalls)
    .leftJoin(s.projectRefs, eq(s.projectRefs.projectCode, s.appInstalls.projectCode))
    .where(visible(u))
    .orderBy(desc(s.appInstalls.lastSeenAt))
    .limit(1000);
  return rows.map(({ i, projectName }) => ({
    id: i.id,
    label: i.label,
    projectCode: i.projectCode,
    projectName,
    appVersion: i.appVersion,
    model: i.model,
    lastAdCount: i.lastAdCount,
    firstSeenAt: i.firstSeenAt.toISOString(),
    lastSeenAt: i.lastSeenAt.toISOString(),
    silent: now.getTime() - i.lastSeenAt.getTime() > APP_SILENT_HOURS * 3600e3,
    registered: !!i.deviceKeyHash,
    assignedProjectCode: i.assignedProjectCode,
    assignedRouteId: i.assignedRouteId,
    currentRouteId: i.currentRouteId,
    adsRefreshAt: i.adsRefreshAt?.toISOString() ?? null,
    disabled: !!i.disabledAt,
    plateNumber: i.plateNumber,
    chassisNumber: i.chassisNumber,
    outOfService: i.outOfService,
    serviceChangedAt: i.serviceChangedAt?.toISOString() ?? null,
    batteryPct: i.batteryPct,
    batteryCharging: i.batteryCharging,
    batteryAt: i.batteryAt?.toISOString() ?? null,
    appVersionCode: i.appVersionCode,
    deviceOwner: i.deviceOwner,
    updateReadyCode: i.updateReadyCode,
    updateError: i.updateError,
    appUpdateAt: i.appUpdateAt?.toISOString() ?? null,
    locationLat: i.locationLat,
    locationLng: i.locationLng,
    locationAccuracyM: i.locationAccuracyM,
    locationAt: i.locationAt?.toISOString() ?? null,
  }));
}

const patchSchema = z.object({
  label: z.string().trim().max(100).optional(),
  assignedProjectCode: z.string().min(1).max(50).nullable().optional(),
  assignedRouteId: z.number().int().positive().nullable().optional(),
  disabled: z.boolean().optional(),
  // เลข Chassis (เลขตัวถัง) — ผู้ดูแลกรอก · ว่าง = ล้าง · เลขทะเบียนมาจากแอปเท่านั้น (AD-160)
  chassisNumber: z.string().trim().toUpperCase().max(30, "เลข Chassis ยาวได้ไม่เกิน 30 ตัวอักษร").optional(),
});

export const adminAppInstallRoutes = new Hono<AdminEnv>()
  .use(requireAdmin(["super_admin", "project_admin"]))

  .get("/", async (c) => c.json({ installs: await listAppInstalls(c.get("user")) }))

  // วิเคราะห์แบต (AD-170): JSON ต่อเครื่อง + ข้อสังเกต · CSV สรุปรายวันสำหรับวิเคราะห์ต่อ (การส่งออกถูกบันทึก)
  .get("/battery", async (c) => {
    const days = batteryDays(c.req.query("days"));
    const rows = await batteryAnalysis(c.get("user"), days);
    return c.json({ days, rows, insights: batteryInsights(rows) });
  })
  .get("/battery.csv", async (c) => {
    const me = c.get("user");
    const days = batteryDays(c.req.query("days"));
    const csv = await batteryDailyCsv(me, days);
    await audit({ userId: me.id, action: "export", entity: "report", detail: `ประวัติแบตเตอรี่รายวัน ${days} วัน · ${Math.max(csv.split("\r\n").length - 2, 0)} แถว` });
    c.header("Content-Type", "text/csv; charset=utf-8");
    c.header("Content-Disposition", `attachment; filename="battery-${days}d.csv"`);
    c.header("Cache-Control", "no-store");
    return c.body(csv);
  })

  // กราฟแบตของเครื่องเดียว (กดรูปแบตในหน้าอุปกรณ์) — ?days=1|7|30 (ค่าอื่น = 1)
  .get("/:id/battery-history", async (c) => {
    const cur = await findVisible(c.get("user"), c.req.param("id"));
    if (!cur) return c.json({ error: "not_found" }, 404);
    const d = Number(c.req.query("days"));
    return c.json(await batteryHistory(cur.id, (BATTERY_PERIODS as readonly number[]).includes(d) ? d : 1));
  })

  // พิกัดของเครื่อง (AD-175) — ?days=1|7 · JSON สำหรับแผนที่ ลดจุดเหลือ 1 จุด/5 วินาที (1 วัน) หรือ /30 วินาที (7 วัน) (AD-179)
  // · CSV ส่งออกทุกจุด (บันทึกการใช้งาน)
  .get("/:id/locations", async (c) => {
    const cur = await findVisible(c.get("user"), c.req.param("id"));
    if (!cur) return c.json({ error: "not_found" }, 404);
    const days = locationDays(c.req.query("days"));
    const rows = await locationMapTrack(cur.id, days);
    return c.json({ days, points: rows.map((r) => ({ ...r, at: r.at.toISOString() })) });
  })
  .get("/:id/locations.csv", async (c) => {
    const me = c.get("user");
    const cur = await findVisible(me, c.req.param("id"));
    if (!cur) return c.json({ error: "not_found" }, 404);
    const days = locationDays(c.req.query("days"));
    const rows = await locationTrack(cur.id, days);
    await audit({ userId: me.id, action: "export", entity: "app_install", entityId: cur.id, ...installCtx(cur), detail: `ส่งออกพิกัด ${days} วัน · ${rows.length} จุด` });
    c.header("Content-Type", "text/csv; charset=utf-8");
    c.header("Content-Disposition", `attachment; filename="locations-${cur.installId.slice(0, 8)}-${days}d.csv"`);
    c.header("Cache-Control", "no-store");
    return c.body(locationCsv(rows));
  })

  // สั่งอัพเดตโฆษณาทุกเครื่องที่เห็น (เลือกโครงการได้ ?project=) — เครื่องทำภายใน ~1 นาทีตอนแอปเปิดอยู่
  .post("/refresh-ads", async (c) => {
    const me = c.get("user");
    const project = c.req.query("project");
    if (project && !canAccessProject(me, project)) return c.json({ error: "not_found" }, 404);
    const where = and(visible(me), project ? or(eq(s.appInstalls.projectCode, project), eq(s.appInstalls.assignedProjectCode, project)) : undefined);
    const rows = await getDb().update(s.appInstalls).set({ adsRefreshAt: new Date() }).where(where).returning({ id: s.appInstalls.id });
    await audit({ userId: me.id, action: "update", entity: "app_install", projectCode: project ?? null, detail: `สั่งอัพเดตโฆษณา ${rows.length} เครื่อง${project ? ` (โครงการ ${project})` : ""}` });
    return c.json({ ok: true, count: rows.length });
  })

  // สั่งอัปเดตแอป (AD-169) — แอปเช็กเวอร์ชันใหม่ทันทีในรอบถามถัดไป (~1 นาที) ไม่ต้องรอรอบรายวัน
  // ทุกเครื่อง = เฉพาะเครื่องที่ลงทะเบียนแล้ว ไม่ปิดใช้ และยังไม่ใช่เวอร์ชันล่าสุด
  .post("/update-app", async (c) => {
    const me = c.get("user");
    const latest = await latestAppRelease();
    if (!latest) return c.json({ error: "no_release", message: "ยังไม่มีเวอร์ชันให้ติดตั้ง — อัปโหลด APK ก่อน" }, 409);
    const db = getDb();
    const targets = (await db.select().from(s.appInstalls).where(and(visible(me), isNotNull(s.appInstalls.deviceKeyHash), isNull(s.appInstalls.disabledAt)))).filter((i) =>
      isOutdated(i, latest),
    );
    if (targets.length) await db.update(s.appInstalls).set({ appUpdateAt: new Date() }).where(inArray(s.appInstalls.id, targets.map((t) => t.id)));
    await audit({ userId: me.id, action: "update", entity: "app_install", detail: `สั่งอัปเดตแอปเป็น ${latest.versionName} (${latest.versionCode}) ${targets.length} เครื่อง` });
    return c.json({ ok: true, count: targets.length, versionName: latest.versionName });
  })

  .post("/:id/update-app", async (c) => {
    const me = c.get("user");
    const cur = await findVisible(me, c.req.param("id"));
    if (!cur) return c.json({ error: "not_found" }, 404);
    const latest = await latestAppRelease();
    if (!latest) return c.json({ error: "no_release", message: "ยังไม่มีเวอร์ชันให้ติดตั้ง — อัปโหลด APK ก่อน" }, 409);
    await getDb().update(s.appInstalls).set({ appUpdateAt: new Date() }).where(eq(s.appInstalls.id, cur.id));
    await audit({ userId: me.id, action: "update", entity: "app_install", entityId: cur.id, ...installCtx(cur), detail: `สั่งอัปเดตแอปเป็น ${latest.versionName} (${latest.versionCode})` });
    return c.json({ ok: true, versionName: latest.versionName });
  })

  .post("/:id/refresh-ads", async (c) => {
    const me = c.get("user");
    const cur = await findVisible(me, c.req.param("id"));
    if (!cur) return c.json({ error: "not_found" }, 404);
    await getDb().update(s.appInstalls).set({ adsRefreshAt: new Date() }).where(eq(s.appInstalls.id, cur.id));
    await audit({ userId: me.id, action: "update", entity: "app_install", entityId: cur.id, ...installCtx(cur), detail: "สั่งอัพเดตโฆษณา" });
    return c.json({ ok: true });
  })

  // ลบออกจากรายการ (AD-141) — key ของเครื่องใช้ไม่ได้ทันที · แอปที่ยังเปิดอยู่จะลงทะเบียนกลับมาเป็นเครื่องใหม่ในการถามครั้งถัดไป
  // (ไม่ต้องการให้กลับมา = ปิดใช้แทน) · ประกาศฉุกเฉินที่เคยเลือกเครื่องนี้ไว้ก็แค่ไม่มีเครื่องให้ขึ้น
  .delete("/:id", async (c) => {
    const me = c.get("user");
    const cur = await findVisible(me, c.req.param("id"));
    if (!cur) return c.json({ error: "not_found" }, 404);
    await getDb().delete(s.appInstalls).where(eq(s.appInstalls.id, cur.id));
    await audit({
      userId: me.id,
      action: "delete",
      entity: "app_install",
      entityId: cur.id,
      ...installCtx(cur),
      detail: `ลบเครื่อง ${cur.label ?? cur.model ?? cur.installId.slice(0, 8)}${cur.projectCode ? ` (${cur.projectCode})` : ""}`,
    });
    return c.json({ ok: true });
  })

  // ตั้งชื่อ · กำหนดโครงการ/เส้นทาง · ปิดใช้ — ส่งเฉพาะค่าที่จะเปลี่ยน
  .patch("/:id", async (c) => {
    const parsed = patchSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", message: parsed.error.issues.map((i) => i.message).join(" · ") }, 400);
    const me = c.get("user");
    const cur = await findVisible(me, c.req.param("id"));
    if (!cur) return c.json({ error: "not_found" }, 404);
    const v = parsed.data;
    const db = getDb();

    const project = v.assignedProjectCode === undefined ? cur.assignedProjectCode : v.assignedProjectCode;
    // เปลี่ยนโครงการแล้วไม่ได้ส่งเส้นทางมา = ล้างเส้นทางเดิม (อยู่คนละโครงการ)
    const route = v.assignedRouteId !== undefined ? v.assignedRouteId : project !== cur.assignedProjectCode ? null : cur.assignedRouteId;
    if (project && !canAccessProject(me, project)) return c.json({ error: "forbidden", message: "กำหนดได้เฉพาะโครงการที่คุณดูแล" }, 403);
    if (project) {
      const [p] = await db.select({ code: s.projectRefs.projectCode }).from(s.projectRefs).where(eq(s.projectRefs.projectCode, project)).limit(1);
      if (!p) return c.json({ error: "invalid_body", message: "ไม่พบโครงการนี้" }, 400);
    }
    if (route !== null) {
      if (!project) return c.json({ error: "invalid_body", message: "กำหนดโครงการก่อนเลือกเส้นทาง" }, 400);
      const [r] = await db
        .select({ id: s.routeRefs.routeId })
        .from(s.routeRefs)
        .where(and(eq(s.routeRefs.routeId, route), eq(s.routeRefs.projectCode, project)))
        .limit(1);
      if (!r) return c.json({ error: "invalid_body", message: "เส้นทางนี้ไม่อยู่ในโครงการที่เลือก" }, 400);
    }

    const label = v.label === undefined ? cur.label : v.label || null;
    const disabledAt = v.disabled === undefined ? cur.disabledAt : v.disabled ? (cur.disabledAt ?? new Date()) : null;
    const chassisNumber = v.chassisNumber === undefined ? cur.chassisNumber : v.chassisNumber || null;
    const changes = [
      label !== cur.label && `ชื่อ ${cur.label ?? "(ไม่มี)"} → ${label ?? "(ไม่มี)"}`,
      project !== cur.assignedProjectCode && `โครงการ ${cur.assignedProjectCode ?? "(ไม่กำหนด)"} → ${project ?? "(ไม่กำหนด)"}`,
      route !== cur.assignedRouteId && `เส้นทาง ${cur.assignedRouteId ?? "(ไม่กำหนด)"} → ${route ?? "(ไม่กำหนด)"}`,
      !!disabledAt !== !!cur.disabledAt && (disabledAt ? "ปิดใช้" : "เปิดใช้"),
      chassisNumber !== cur.chassisNumber && `เลข Chassis ${cur.chassisNumber ?? "(ไม่มี)"} → ${chassisNumber ?? "(ไม่มี)"}`,
    ].filter(Boolean);
    if (changes.length) {
      await db.update(s.appInstalls).set({ label, assignedProjectCode: project, assignedRouteId: route, disabledAt, chassisNumber }).where(eq(s.appInstalls.id, cur.id));
      await audit({
        userId: me.id,
        action: "update",
        entity: "app_install",
        entityId: cur.id,
        label: label ?? cur.plateNumber ?? cur.model ?? cur.installId.slice(0, 8),
        projectCode: project ?? cur.projectCode,
        changes: diffChanges(
          { label: cur.label, assignedProjectCode: cur.assignedProjectCode, assignedRouteId: cur.assignedRouteId, disabled: !!cur.disabledAt, chassisNumber: cur.chassisNumber },
          { label, assignedProjectCode: project, assignedRouteId: route, disabled: !!disabledAt, chassisNumber },
        ),
        detail: changes.join(" · "),
      });
    }
    return c.json({ ok: true });
  });

/** ชื่อ + โครงการของเครื่องสำหรับ audit */
function installCtx(i: { label: string | null; plateNumber: string | null; model: string | null; installId: string; assignedProjectCode: string | null; projectCode: string | null }) {
  return { label: i.label ?? i.plateNumber ?? i.model ?? i.installId.slice(0, 8), projectCode: i.assignedProjectCode ?? i.projectCode };
}

async function findVisible(u: SessionUser, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  if (u.projectCodes !== null && u.projectCodes.length === 0) return null;
  const [r] = await getDb()
    .select()
    .from(s.appInstalls)
    .where(and(eq(s.appInstalls.id, id), visible(u)))
    .limit(1);
  return r ?? null;
}
