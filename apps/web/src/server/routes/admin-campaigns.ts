// แคมเปญ CRUD (AD-106) — สร้างเป็น draft เสมอ · แก้ได้เฉพาะ draft/rejected · เปลี่ยนสถานะอยู่ที่ workflow (AD-109)
// target (AD-108) และ creative (AD-107) แยก route
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { getDb, schema } from "@evt/ad-db";
import { ensureEvtAdvertiser, ensureProjectAdvertiser, isGeneralAdvertiser } from "../advertisers";
import { audit, diffChanges } from "../audit";
import { requireAdmin, type AdminEnv, type SessionUser } from "../auth";
import {
  EDITABLE_STATUSES,
  campaignInputSchema,
  canManage,
  getCampaign,
  inputToRow,
  listCampaigns,
  rowToInput,
  type CampaignInput,
} from "../campaigns";
import { ACTION_LABELS, WORKFLOW_ACTIONS, canDo, nextStatus } from "../workflow";

const s = schema;
type Db = ReturnType<typeof getDb>;

class ConflictError extends Error {}

/** ตรวจว่าค่าที่อ้างถึงมีอยู่จริงและผู้ใช้มีสิทธิ์ · คืนข้อความภาษาไทย หรือ null */
async function checkRefs(db: Db, u: SessionUser, v: CampaignInput) {
  if (!canManage(u, v)) return "คุณสร้าง/แก้แคมเปญประเภทนี้ (หรือของโครงการนี้) ไม่ได้";
  if (v.ownerProjectCode) {
    const [p] = await db.select().from(s.projectRefs).where(eq(s.projectRefs.projectCode, v.ownerProjectCode)).limit(1);
    if (!p) return "ไม่พบโครงการ";
  }
  if (v.kind === "network_ad" && v.advertiserId) {
    const [a] = await db.select().from(s.advertisers).where(and(eq(s.advertisers.id, v.advertiserId), eq(s.advertisers.active, true))).limit(1);
    if (!a) return "ไม่พบผู้ลงโฆษณา (หรือถูกปิดใช้)";
    if (!isGeneralAdvertiser(a)) return "แคมเปญโฆษณาต้องเลือกผู้ลงโฆษณาทั่วไป (ไม่ใช่ของโครงการ/EVT)";
  }
  if (v.categoryCode) {
    const [cat] = await db.select().from(s.categories).where(eq(s.categories.code, v.categoryCode)).limit(1);
    if (!cat) return "ไม่พบหมวด";
  }
  return null;
}

/** ผู้ลงโฆษณาของแคมเปญ (AD-124): โฆษณา = ที่เลือก · คอนเทนต์โครงการ = ของโครงการเจ้าของ · ประกาศระบบ = EVT */
async function resolveAdvertiser(db: Db, v: CampaignInput): Promise<CampaignInput> {
  if (v.kind === "network_ad") return v;
  if (v.kind === "project_pr") {
    const [p] = await db.select().from(s.projectRefs).where(eq(s.projectRefs.projectCode, v.ownerProjectCode!)).limit(1);
    return { ...v, advertiserId: (await ensureProjectAdvertiser(db, p.projectCode, p.name)).id };
  }
  return { ...v, advertiserId: (await ensureEvtAdvertiser(db)).id };
}

const invalid = (issues: { path: PropertyKey[]; message: string }[]) => ({
  error: "invalid_body",
  message: issues.map((i) => i.message).join(" · "),
  issues: issues.slice(0, 10).map((i) => ({ path: i.path.join("."), message: i.message })),
});

export const adminCampaignRoutes = new Hono<AdminEnv>()
  .use(requireAdmin())

  .get("/", async (c) => c.json({ campaigns: await listCampaigns(c.get("user")) }))

  .get("/:id", async (c) => {
    const row = await getCampaign(c.get("user"), c.req.param("id"));
    if (!row) return c.json({ error: "not_found" }, 404);
    return c.json({ campaign: { id: row.id, status: row.status, ...rowToInput(row) } });
  })

  .post("/", async (c) => {
    const parsed = campaignInputSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json(invalid(parsed.error.issues), 400);
    const me = c.get("user");
    const db = getDb();
    const problem = await checkRefs(db, me, parsed.data);
    if (problem) return c.json({ error: "forbidden_or_invalid", message: problem }, 400);
    const v = await resolveAdvertiser(db, parsed.data);
    const [row] = await db
      .insert(s.campaigns)
      .values({ ...inputToRow(v), status: "draft", createdBy: me.id })
      .returning({ id: s.campaigns.id });
    await audit({
      userId: me.id,
      action: "create",
      entity: "campaign",
      entityId: row.id,
      label: v.name,
      projectCode: v.ownerProjectCode,
      detail: `${parsed.data.kind} · ${parsed.data.name}`,
    });
    return c.json({ id: row.id }, 201);
  })

  .put("/:id", async (c) => {
    const me = c.get("user");
    const cur = await getCampaign(me, c.req.param("id"));
    if (!cur) return c.json({ error: "not_found" }, 404);
    if (!canManage(me, cur)) return c.json({ error: "forbidden", message: "คุณแก้แคมเปญนี้ไม่ได้" }, 403);
    if (!EDITABLE_STATUSES.includes(cur.status))
      return c.json({ error: "not_editable", message: "แก้ได้เฉพาะแคมเปญที่เป็นร่างหรือถูกปฏิเสธ" }, 409);
    const parsed = campaignInputSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json(invalid(parsed.error.issues), 400);
    if (parsed.data.kind !== cur.kind) return c.json({ error: "kind_locked", message: "เปลี่ยนประเภทแคมเปญไม่ได้ — สร้างใหม่แทน" }, 400);
    const db = getDb();
    const problem = await checkRefs(db, me, parsed.data);
    if (problem) return c.json({ error: "forbidden_or_invalid", message: problem }, 400);

    const v = await resolveAdvertiser(db, parsed.data);
    const before = rowToInput(cur);
    const changes = diffChanges(before, v, Object.keys(before) as (keyof CampaignInput)[]);
    await db.update(s.campaigns).set(inputToRow(v)).where(eq(s.campaigns.id, cur.id));
    if (changes)
      await audit({
        userId: me.id,
        action: "update",
        entity: "campaign",
        entityId: cur.id,
        label: v.name,
        projectCode: v.ownerProjectCode,
        changes,
        detail: `แก้ ${Object.keys(changes).join(", ")}`,
      });
    return c.json({ ok: true });
  })

  // เปลี่ยนสถานะตาม workflow (server/workflow.ts)
  .post("/:id/transition", async (c) => {
    const parsed = z
      .object({ action: z.enum(WORKFLOW_ACTIONS), note: z.string().trim().max(1000).optional() })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
    const { action, note } = parsed.data;
    const me = c.get("user");
    const cur = await getCampaign(me, c.req.param("id"));
    if (!cur) return c.json({ error: "not_found" }, 404);
    if (!canDo(me, cur, action))
      return c.json({ error: "not_allowed", message: `${ACTION_LABELS[action]}ไม่ได้ในสถานะนี้ หรือคุณไม่มีสิทธิ์` }, 409);
    if (action === "reject" && !note) return c.json({ error: "note_required", message: "กรุณาระบุเหตุผลที่ปฏิเสธ" }, 400);

    const db = getDb();
    if (action === "submit") {
      const [targets, creatives] = await Promise.all([
        db.select({ id: s.campaignTargets.id }).from(s.campaignTargets).where(eq(s.campaignTargets.campaignId, cur.id)).limit(1),
        db
          .select({ id: s.creatives.id, mediaId: s.creatives.mediaId, deletedAt: s.mediaAssets.deletedAt, sha256: s.mediaAssets.sha256 })
          .from(s.creatives)
          .leftJoin(s.mediaAssets, eq(s.mediaAssets.id, s.creatives.mediaId))
          .where(and(eq(s.creatives.campaignId, cur.id), eq(s.creatives.active, true))),
      ]);
      const missing = [!targets.length && "พื้นที่แสดง", !creatives.length && "สื่อที่เปิดใช้"].filter(Boolean);
      if (missing.length) return c.json({ error: "incomplete", message: `ยังไม่มี${missing.join(" และ ")}` }, 400);
      // สื่อที่ถูกลบ/ยังไม่พร้อมจะไม่ออก manifest — ให้แก้ก่อนส่ง แทนที่จะอนุมัติแล้วเงียบหายไป
      if (creatives.some((cr) => cr.mediaId && (cr.deletedAt || !cr.sha256)))
        return c.json({ error: "media_unavailable", message: "มีสื่อในแคมเปญที่ถูกลบหรือยังอัปโหลดไม่เสร็จ — เอาออกหรือเปลี่ยนก่อนส่ง" }, 400);
    }

    const to = nextStatus(action);
    try {
      await db.transaction(async (tx) => {
        // กันกดซ้อนกัน: เปลี่ยนเฉพาะเมื่อสถานะยังเป็นค่าเดิม
        const res = await tx
          .update(s.campaigns)
          .set({ status: to, ...(action === "approve" || action === "reject" ? { reviewNote: note ?? null } : {}) })
          .where(and(eq(s.campaigns.id, cur.id), eq(s.campaigns.status, cur.status)))
          .returning({ id: s.campaigns.id });
        if (!res.length) throw new ConflictError();
        // อนุมัติโฆษณา → เปิดรายการรอโครงการอนุมัติ (AD-110) ใหม่ทุกครั้ง เพราะเนื้อหาอาจเปลี่ยนตั้งแต่รอบก่อน
        // สร้างให้ทุกโครงการที่ลง ไม่ใช่เฉพาะที่ตอนนี้ต้องอนุมัติ — ถ้าโครงการเปิด "ต้องอนุมัติ" ทีหลัง จะได้มีรายการให้กด
        // (manifest/กล่องอนุมัติดูค่าตั้งค่าปัจจุบันของโครงการเอง)
        if (action === "approve" && cur.kind === "network_ad") {
          await tx.delete(s.campaignProjectApprovals).where(eq(s.campaignProjectApprovals.campaignId, cur.id));
          const projects = await tx
            .selectDistinct({ code: s.campaignTargets.projectCode })
            .from(s.campaignTargets)
            .where(eq(s.campaignTargets.campaignId, cur.id));
          if (projects.length) await tx.insert(s.campaignProjectApprovals).values(projects.map((p) => ({ campaignId: cur.id, projectCode: p.code })));
        }
        const auditAction = action === "approve" ? "approve" : action === "reject" ? "reject" : "update";
        await audit(
          {
            userId: me.id,
            action: auditAction,
            entity: "campaign",
            entityId: cur.id,
            label: cur.name,
            projectCode: cur.ownerProjectCode,
            changes: { status: [cur.status, to] },
            detail: `${cur.status} → ${to}${note ? ` · ${note}` : ""}`,
          },
          tx,
        );
      });
    } catch (e) {
      if (e instanceof ConflictError) return c.json({ error: "conflict", message: "สถานะเพิ่งถูกเปลี่ยนโดยผู้อื่น — โหลดหน้าใหม่" }, 409);
      throw e;
    }
    return c.json({ ok: true, status: to });
  })

  // ลบได้เฉพาะร่าง (ยังไม่เคยขึ้นอุปกรณ์ จึงไม่มี play log อ้างถึง)
  .delete("/:id", async (c) => {
    const me = c.get("user");
    const cur = await getCampaign(me, c.req.param("id"));
    if (!cur) return c.json({ error: "not_found" }, 404);
    if (!canManage(me, cur)) return c.json({ error: "forbidden", message: "คุณลบแคมเปญนี้ไม่ได้" }, 403);
    if (cur.status !== "draft") return c.json({ error: "not_deletable", message: "ลบได้เฉพาะร่าง — แคมเปญอื่นใช้ปิด/จบแทน" }, 409);
    await getDb().delete(s.campaigns).where(eq(s.campaigns.id, cur.id));
    await audit({ userId: me.id, action: "delete", entity: "campaign", entityId: cur.id, label: cur.name, projectCode: cur.ownerProjectCode, detail: cur.name });
    return c.json({ ok: true });
  });
