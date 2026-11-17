// แคมเปญ CRUD (AD-106) — สร้างเป็น draft เสมอ · แก้ได้เฉพาะ draft/rejected · เปลี่ยนสถานะอยู่ที่ workflow (AD-109)
// target (AD-108) และ creative (AD-107) แยก route
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { getDb, schema } from "@evt/ad-db";
import { audit } from "../audit";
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

const s = schema;
type Db = ReturnType<typeof getDb>;

/** ตรวจว่าค่าที่อ้างถึงมีอยู่จริงและผู้ใช้มีสิทธิ์ · คืนข้อความภาษาไทย หรือ null */
async function checkRefs(db: Db, u: SessionUser, v: CampaignInput) {
  if (!canManage(u, v)) return "คุณสร้าง/แก้แคมเปญประเภทนี้ (หรือของโครงการนี้) ไม่ได้";
  if (v.ownerProjectCode) {
    const [p] = await db.select().from(s.projectRefs).where(eq(s.projectRefs.projectCode, v.ownerProjectCode)).limit(1);
    if (!p) return "ไม่พบโครงการ";
  }
  if (v.advertiserId) {
    const [a] = await db.select().from(s.advertisers).where(and(eq(s.advertisers.id, v.advertiserId), eq(s.advertisers.active, true))).limit(1);
    if (!a) return "ไม่พบผู้ลงโฆษณา (หรือถูกปิดใช้)";
  }
  if (v.categoryCode) {
    const [cat] = await db.select().from(s.categories).where(eq(s.categories.code, v.categoryCode)).limit(1);
    if (!cat) return "ไม่พบหมวด";
  }
  return null;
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
    const [row] = await db
      .insert(s.campaigns)
      .values({ ...inputToRow(parsed.data), status: "draft", createdBy: me.id })
      .returning({ id: s.campaigns.id });
    await audit({ userId: me.id, action: "create", entity: "campaign", entityId: row.id, detail: `${parsed.data.kind} · ${parsed.data.name}` });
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

    const before = rowToInput(cur);
    const changed = (Object.keys(before) as (keyof CampaignInput)[]).filter((k) => before[k] !== parsed.data[k]);
    await db.update(s.campaigns).set(inputToRow(parsed.data)).where(eq(s.campaigns.id, cur.id));
    if (changed.length) await audit({ userId: me.id, action: "update", entity: "campaign", entityId: cur.id, detail: `แก้ ${changed.join(", ")}` });
    return c.json({ ok: true });
  })

  // ลบได้เฉพาะร่าง (ยังไม่เคยขึ้นอุปกรณ์ จึงไม่มี play log อ้างถึง)
  .delete("/:id", async (c) => {
    const me = c.get("user");
    const cur = await getCampaign(me, c.req.param("id"));
    if (!cur) return c.json({ error: "not_found" }, 404);
    if (!canManage(me, cur)) return c.json({ error: "forbidden", message: "คุณลบแคมเปญนี้ไม่ได้" }, 403);
    if (cur.status !== "draft") return c.json({ error: "not_deletable", message: "ลบได้เฉพาะร่าง — แคมเปญอื่นใช้ปิด/จบแทน" }, 409);
    await getDb().delete(s.campaigns).where(eq(s.campaigns.id, cur.id));
    await audit({ userId: me.id, action: "delete", entity: "campaign", entityId: cur.id, detail: cur.name });
    return c.json({ ok: true });
  });
