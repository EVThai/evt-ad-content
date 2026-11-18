// เครื่องที่ติดตั้งแอป StationAnnouncer และมาขอโฆษณา (AD-127) — ดู + ตั้งชื่อเครื่อง
// super_admin ทุกเครื่อง · project_admin เฉพาะเครื่องที่ขอโฆษณาของโครงการที่ดูแลครั้งล่าสุด (เครื่องอื่นตอบ 404)
import { desc, eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { getDb, schema, type Db } from "@evt/ad-db";
import { APP_SILENT_HOURS } from "@evt/ad-shared";
import { audit } from "../audit";
import { canAccessProject, requireAdmin, type AdminEnv, type SessionUser } from "../auth";

const s = schema;

export type AppInstallItem = {
  id: string;
  label: string | null;
  projectCode: string | null;
  projectName: string | null;
  appVersion: string | null;
  lastAdCount: number | null;
  firstSeenAt: string;
  lastSeenAt: string;
  /** ไม่ได้ขอโฆษณาเกิน APP_SILENT_HOURS */
  silent: boolean;
};

export async function listAppInstalls(u: SessionUser, db: Db = getDb(), now = new Date()): Promise<AppInstallItem[]> {
  if (u.projectCodes !== null && u.projectCodes.length === 0) return [];
  const rows = await db
    .select({ i: s.appInstalls, projectName: s.projectRefs.name })
    .from(s.appInstalls)
    .leftJoin(s.projectRefs, eq(s.projectRefs.projectCode, s.appInstalls.projectCode))
    .where(u.projectCodes === null ? undefined : inArray(s.appInstalls.projectCode, u.projectCodes))
    .orderBy(desc(s.appInstalls.lastSeenAt))
    .limit(1000);
  return rows.map(({ i, projectName }) => ({
    id: i.id,
    label: i.label,
    projectCode: i.projectCode,
    projectName,
    appVersion: i.appVersion,
    lastAdCount: i.lastAdCount,
    firstSeenAt: i.firstSeenAt.toISOString(),
    lastSeenAt: i.lastSeenAt.toISOString(),
    silent: now.getTime() - i.lastSeenAt.getTime() > APP_SILENT_HOURS * 3600e3,
  }));
}

export const adminAppInstallRoutes = new Hono<AdminEnv>()
  .use(requireAdmin(["super_admin", "project_admin"]))

  .get("/", async (c) => c.json({ installs: await listAppInstalls(c.get("user")) }))

  // ตั้งชื่อเครื่อง เช่น "รถ 12 สาย 1" · ค่าว่าง = ลบชื่อ
  .patch("/:id", async (c) => {
    const id = c.req.param("id");
    const parsed = z.object({ label: z.string().trim().max(100) }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success || !/^[0-9a-f-]{36}$/i.test(id)) return c.json({ error: "invalid_body", message: "ชื่อเครื่องยาวไม่เกิน 100 ตัวอักษร" }, 400);
    const me = c.get("user");
    const db = getDb();
    const [cur] = await db.select().from(s.appInstalls).where(eq(s.appInstalls.id, id)).limit(1);
    if (!cur || (me.projectCodes !== null && !(cur.projectCode && canAccessProject(me, cur.projectCode)))) return c.json({ error: "not_found" }, 404);
    const label = parsed.data.label || null;
    await db.update(s.appInstalls).set({ label }).where(eq(s.appInstalls.id, id));
    if (label !== cur.label)
      await audit({ userId: me.id, action: "update", entity: "app_install", entityId: id, detail: `ชื่อเครื่อง ${cur.label ?? "(ไม่มี)"} → ${label ?? "(ไม่มี)"}` });
    return c.json({ ok: true });
  });
