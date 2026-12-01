// กล่องอนุมัติของโครงการ (AD-110) — project_admin ตัดสินโฆษณา (network_ad) ที่ EVT อนุมัติแล้วและลงโครงการตัวเอง
// เปลี่ยนใจได้ตลอดที่แคมเปญยังเล่นอยู่ (approved/paused) · ปฏิเสธต้องมีเหตุผล · super_admin ทำแทนได้ทุกโครงการ
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { getDb, schema } from "@evt/ad-db";
import type { ApprovalStatus, Channel } from "@evt/ad-shared";
import { audit } from "../audit";
import { canAccessProject, requireAdmin, type AdminEnv, type SessionUser } from "../auth";
import { rowToInput } from "../campaigns";
import { storage } from "../r2";

const s = schema;
const LIVE = ["approved", "paused"] as const;

export type ApprovalItem = {
  campaignId: string;
  projectCode: string;
  projectName: string;
  status: ApprovalStatus;
  note: string | null;
  decidedAt: string | null;
  campaign: { name: string; advertiserName: string | null; categoryName: string | null; startDate: string; endDate: string | null };
  creatives: { channel: Channel; text: string | null; media: { id: string; kind: string; originalName: string } | null }[];
};

export async function listApprovals(u: SessionUser): Promise<ApprovalItem[]> {
  if (u.projectCodes !== null && !u.projectCodes.length) return [];
  const db = getDb();
  const rows = await db
    .select({ a: s.campaignProjectApprovals, c: s.campaigns, projectName: s.projectRefs.name, advertiserName: s.advertisers.name, categoryName: s.categories.nameTh })
    .from(s.campaignProjectApprovals)
    .innerJoin(s.campaigns, eq(s.campaigns.id, s.campaignProjectApprovals.campaignId))
    .innerJoin(s.projectRefs, eq(s.projectRefs.projectCode, s.campaignProjectApprovals.projectCode))
    .leftJoin(s.advertisers, eq(s.advertisers.id, s.campaigns.advertiserId))
    .leftJoin(s.categories, eq(s.categories.code, s.campaigns.categoryCode))
    .leftJoin(s.projectSettings, eq(s.projectSettings.projectCode, s.campaignProjectApprovals.projectCode))
    .where(
      and(
        inArray(s.campaigns.status, [...LIVE]),
        // แสดงเฉพาะโครงการที่ตอนนี้ตั้ง "ต้องอนุมัติ" (ไม่มีแถว settings = ค่าเริ่มต้นเปิด D-4) — โครงการที่ปิดไว้ โฆษณาขึ้นเลยไม่ต้องกด
        sql`coalesce(${s.projectSettings.requireAdApproval}, true)`,
        u.projectCodes === null ? undefined : inArray(s.campaignProjectApprovals.projectCode, u.projectCodes),
      ),
    )
    .orderBy(asc(s.campaigns.startsAt));
  if (!rows.length) return [];
  const creatives = await db
    .select({ c: s.creatives, m: s.mediaAssets })
    .from(s.creatives)
    .leftJoin(s.mediaAssets, eq(s.mediaAssets.id, s.creatives.mediaId))
    .where(and(inArray(s.creatives.campaignId, [...new Set(rows.map((r) => r.c.id))]), eq(s.creatives.active, true)));
  // รอตัดสินขึ้นก่อน
  const order: Record<ApprovalStatus, number> = { pending: 0, rejected: 1, approved: 2 };
  return rows
    .map(({ a, c, projectName, advertiserName, categoryName }) => {
      const v = rowToInput(c);
      return {
        campaignId: c.id,
        projectCode: a.projectCode,
        projectName,
        status: a.status,
        note: a.note,
        decidedAt: a.decidedAt?.toISOString() ?? null,
        campaign: { name: c.name, advertiserName, categoryName, startDate: v.startDate, endDate: v.endDate },
        creatives: creatives
          .filter((x) => x.c.campaignId === c.id)
          .map((x) => ({ channel: x.c.channel, text: x.c.text, media: x.m ? { id: x.m.id, kind: x.m.kind, originalName: x.m.originalName } : null })),
      };
    })
    .sort((x, y) => order[x.status] - order[y.status]);
}

async function findApproval(u: SessionUser, campaignId: string, projectCode: string) {
  if (!canAccessProject(u, projectCode) || !/^[0-9a-f-]{36}$/i.test(campaignId)) return null;
  const [row] = await getDb()
    .select({ a: s.campaignProjectApprovals, status: s.campaigns.status })
    .from(s.campaignProjectApprovals)
    .innerJoin(s.campaigns, eq(s.campaigns.id, s.campaignProjectApprovals.campaignId))
    .where(and(eq(s.campaignProjectApprovals.campaignId, campaignId), eq(s.campaignProjectApprovals.projectCode, projectCode)))
    .limit(1);
  return row && (LIVE as readonly string[]).includes(row.status) ? row.a : null;
}

export const adminApprovalRoutes = new Hono<AdminEnv>()
  .use(requireAdmin(["super_admin", "project_admin"]))

  .get("/", async (c) => c.json({ approvals: await listApprovals(c.get("user")) }))

  .post("/:campaignId/:projectCode", async (c) => {
    const parsed = z
      .object({ decision: z.enum(["approved", "rejected"]), note: z.string().trim().max(1000).optional() })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
    const { decision, note } = parsed.data;
    if (decision === "rejected" && !note) return c.json({ error: "note_required", message: "กรุณาระบุเหตุผลที่ปฏิเสธ" }, 400);
    const me = c.get("user");
    const a = await findApproval(me, c.req.param("campaignId"), c.req.param("projectCode"));
    if (!a) return c.json({ error: "not_found" }, 404);
    await getDb()
      .update(s.campaignProjectApprovals)
      .set({ status: decision, note: note ?? null, decidedBy: me.id, decidedAt: new Date() })
      .where(and(eq(s.campaignProjectApprovals.campaignId, a.campaignId), eq(s.campaignProjectApprovals.projectCode, a.projectCode)));
    await audit({
      userId: me.id,
      action: decision === "approved" ? "approve" : "reject",
      entity: "campaign",
      entityId: a.campaignId,
      projectCode: a.projectCode,
      changes: { [`approval:${a.projectCode}`]: [a.status, decision] },
      detail: `โครงการ ${a.projectCode}: ${a.status} → ${decision}${note ? ` · ${note}` : ""}`,
    });
    return c.json({ ok: true });
  })

  // ดูตัวอย่างสื่อของแคมเปญที่รอโครงการตัดสิน (คลังสื่อปกติให้ project_admin เห็นเฉพาะของตัวเอง)
  .get("/:campaignId/:projectCode/media/:mediaId", async (c) => {
    const a = await findApproval(c.get("user"), c.req.param("campaignId"), c.req.param("projectCode"));
    if (!a) return c.json({ error: "not_found" }, 404);
    const [m] = await getDb()
      .select({ key: s.mediaAssets.r2Key })
      .from(s.creatives)
      .innerJoin(s.mediaAssets, eq(s.mediaAssets.id, s.creatives.mediaId))
      .where(and(eq(s.creatives.campaignId, a.campaignId), eq(s.mediaAssets.id, c.req.param("mediaId"))))
      .limit(1);
    if (!m) return c.json({ error: "not_found" }, 404);
    return c.redirect(await storage.presignDownload(m.key), 302);
  });
