// พื้นที่แสดงของแคมเปญ (AD-108) — แต่ละแถว = ขอบเขตหนึ่ง: ทั้งโครงการ / สาย / ป้าย / อุปกรณ์ (เลือกได้อย่างเดียวต่อแถว)
// สาย/ป้าย/อุปกรณ์ต้องอยู่ในโครงการของแถวนั้น · project_pr ลงได้เฉพาะโครงการเจ้าของ · project_admin ลงได้เฉพาะโครงการที่ดูแล
// แก้ได้เมื่อแก้แคมเปญได้ (ร่าง/ถูกปฏิเสธ)
import { and, asc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { getDb, schema } from "@evt/ad-db";
import { audit } from "../audit";
import { canAccessProject, requireAdmin, type AdminEnv, type SessionUser } from "../auth";
import { EDITABLE_STATUSES, canManage, getCampaign } from "../campaigns";

const s = schema;
type Db = ReturnType<typeof getDb>;
type CampaignRow = NonNullable<Awaited<ReturnType<typeof getCampaign>>>;

const targetSchema = z
  .object({
    projectCode: z.string().min(1).max(50),
    routeId: z.number().int().nullable().default(null),
    stopId: z.number().int().nullable().default(null),
    deviceId: z.uuid().nullable().default(null),
  })
  .refine((v) => [v.routeId, v.stopId, v.deviceId].filter((x) => x !== null).length <= 1, {
    message: "เลือกได้อย่างเดียวต่อแถว: สาย หรือ ป้าย หรือ อุปกรณ์",
  });

export type TargetItem = {
  id: string;
  projectCode: string;
  projectName: string;
  scope: "project" | "route" | "stop" | "device";
  label: string;
};

export async function listTargets(campaignId: string, db: Db = getDb()): Promise<TargetItem[]> {
  const rows = await db
    .select({ t: s.campaignTargets, project: s.projectRefs.name, route: s.routeRefs.name, stop: s.stopRefs.nameTh, device: s.devices.code })
    .from(s.campaignTargets)
    .innerJoin(s.projectRefs, eq(s.projectRefs.projectCode, s.campaignTargets.projectCode))
    .leftJoin(s.routeRefs, eq(s.routeRefs.routeId, s.campaignTargets.routeId))
    .leftJoin(s.stopRefs, eq(s.stopRefs.stopId, s.campaignTargets.stopId))
    .leftJoin(s.devices, eq(s.devices.id, s.campaignTargets.deviceId))
    .where(eq(s.campaignTargets.campaignId, campaignId))
    .orderBy(asc(s.projectRefs.name));
  return rows.map(({ t, project, route, stop, device }) => {
    const scope = t.deviceId ? "device" : t.stopId != null ? "stop" : t.routeId != null ? "route" : "project";
    const label = { project: "ทั้งโครงการ", route: `สาย: ${route ?? t.routeId}`, stop: `ป้าย: ${stop ?? t.stopId}`, device: `อุปกรณ์: ${device ?? t.deviceId}` }[scope];
    return { id: t.id, projectCode: t.projectCode, projectName: project, scope, label };
  });
}

/** โครงการที่แคมเปญนี้ลงได้ สำหรับผู้ใช้คนนี้ */
export async function targetableProjects(u: SessionUser, c: Pick<CampaignRow, "kind" | "ownerProjectCode">, db: Db = getDb()) {
  const rows = await db
    .select({ code: s.projectRefs.projectCode, name: s.projectRefs.name })
    .from(s.projectRefs)
    .where(eq(s.projectRefs.active, true))
    .orderBy(asc(s.projectRefs.name));
  return rows.filter((p) => canAccessProject(u, p.code) && (c.kind !== "project_pr" || p.code === c.ownerProjectCode));
}

async function editableCampaign(u: SessionUser, id: string) {
  const c = await getCampaign(u, id);
  if (!c) return { error: { error: "not_found" }, status: 404 as const };
  if (!canManage(u, c)) return { error: { error: "forbidden", message: "คุณแก้แคมเปญนี้ไม่ได้" }, status: 403 as const };
  if (!EDITABLE_STATUSES.includes(c.status))
    return { error: { error: "not_editable", message: "แก้ได้เฉพาะแคมเปญที่เป็นร่างหรือถูกปฏิเสธ" }, status: 409 as const };
  return { campaign: c };
}

export const adminTargetRoutes = new Hono<AdminEnv>()
  .use(requireAdmin())

  .get("/:campaignId/targets", async (c) => {
    const camp = await getCampaign(c.get("user"), c.req.param("campaignId"));
    if (!camp) return c.json({ error: "not_found" }, 404);
    return c.json({ targets: await listTargets(camp.id) });
  })

  // ตัวเลือกในฟอร์ม: ไม่ส่ง project = รายชื่อโครงการ · ส่ง project = สาย/ป้าย/อุปกรณ์ของโครงการนั้น
  .get("/:campaignId/target-options", async (c) => {
    const me = c.get("user");
    const camp = await getCampaign(me, c.req.param("campaignId"));
    if (!camp) return c.json({ error: "not_found" }, 404);
    const db = getDb();
    const projects = await targetableProjects(me, camp, db);
    const code = c.req.query("project");
    if (!code) return c.json({ projects });
    if (!projects.some((p) => p.code === code)) return c.json({ error: "not_found" }, 404);
    const [routes, stops, devices] = await Promise.all([
      db.select({ id: s.routeRefs.routeId, name: s.routeRefs.name }).from(s.routeRefs).where(and(eq(s.routeRefs.projectCode, code), eq(s.routeRefs.active, true))).orderBy(asc(s.routeRefs.name)),
      db.select({ id: s.stopRefs.stopId, name: s.stopRefs.nameTh }).from(s.stopRefs).where(and(eq(s.stopRefs.projectCode, code), eq(s.stopRefs.active, true))).orderBy(asc(s.stopRefs.nameTh)),
      db.select({ id: s.devices.id, name: s.devices.code, type: s.devices.type }).from(s.devices).where(and(eq(s.devices.projectCode, code), eq(s.devices.active, true))).orderBy(asc(s.devices.code)),
    ]);
    return c.json({ projects, routes, stops, devices });
  })

  .post("/:campaignId/targets", async (c) => {
    const me = c.get("user");
    const r = await editableCampaign(me, c.req.param("campaignId"));
    if ("error" in r) return c.json(r.error, r.status);
    const parsed = targetSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", message: parsed.error.issues.map((i) => i.message).join(" · ") }, 400);
    const v = parsed.data;
    const db = getDb();
    if (!(await targetableProjects(me, r.campaign, db)).some((p) => p.code === v.projectCode))
      return c.json({ error: "invalid_project", message: "แคมเปญนี้ลงโครงการนี้ไม่ได้" }, 400);
    // สาย/ป้าย/อุปกรณ์ต้องอยู่ในโครงการเดียวกับแถว
    const inProject = async () => {
      if (v.routeId !== null)
        return (await db.select().from(s.routeRefs).where(and(eq(s.routeRefs.routeId, v.routeId), eq(s.routeRefs.projectCode, v.projectCode)))).length > 0;
      if (v.stopId !== null)
        return (await db.select().from(s.stopRefs).where(and(eq(s.stopRefs.stopId, v.stopId), eq(s.stopRefs.projectCode, v.projectCode)))).length > 0;
      if (v.deviceId !== null)
        return (await db.select().from(s.devices).where(and(eq(s.devices.id, v.deviceId), eq(s.devices.projectCode, v.projectCode)))).length > 0;
      return true;
    };
    if (!(await inProject())) return c.json({ error: "invalid_scope", message: "สาย/ป้าย/อุปกรณ์ที่เลือกไม่ได้อยู่ในโครงการนี้" }, 400);
    const existing = await db.select().from(s.campaignTargets).where(eq(s.campaignTargets.campaignId, r.campaign.id));
    const same = existing.some(
      (t) => t.projectCode === v.projectCode && t.routeId === v.routeId && t.stopId === v.stopId && t.deviceId === v.deviceId,
    );
    if (same) return c.json({ error: "duplicate", message: "มีพื้นที่นี้อยู่แล้ว" }, 409);

    const [row] = await db.insert(s.campaignTargets).values({ campaignId: r.campaign.id, ...v }).returning({ id: s.campaignTargets.id });
    const scope = v.routeId !== null ? `สาย ${v.routeId}` : v.stopId !== null ? `ป้าย ${v.stopId}` : v.deviceId !== null ? `อุปกรณ์ ${v.deviceId}` : "ทั้งโครงการ";
    await audit({ userId: me.id, action: "update", entity: "campaign", entityId: r.campaign.id, label: r.campaign.name, projectCode: v.projectCode, detail: `เพิ่มพื้นที่ ${v.projectCode} ${scope}` });
    return c.json({ id: row.id }, 201);
  })

  .delete("/:campaignId/targets/:id", async (c) => {
    const me = c.get("user");
    const r = await editableCampaign(me, c.req.param("campaignId"));
    if ("error" in r) return c.json(r.error, r.status);
    const db = getDb();
    const [t] = await db
      .select()
      .from(s.campaignTargets)
      .where(and(eq(s.campaignTargets.id, c.req.param("id")), eq(s.campaignTargets.campaignId, r.campaign.id)));
    if (!t) return c.json({ error: "not_found" }, 404);
    // project_admin ลบได้เฉพาะแถวของโครงการที่ดูแล
    if (!canAccessProject(me, t.projectCode)) return c.json({ error: "not_found" }, 404);
    await db.delete(s.campaignTargets).where(eq(s.campaignTargets.id, t.id));
    await audit({ userId: me.id, action: "update", entity: "campaign", entityId: r.campaign.id, label: r.campaign.name, projectCode: t.projectCode, detail: `ลบพื้นที่ ${t.projectCode}` });
    return c.json({ ok: true });
  });
