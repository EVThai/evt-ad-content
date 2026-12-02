// บันทึกการใช้งาน (AD-156) — ค้นหา / ตัวเลือกผู้ใช้ / ส่งออก CSV · ดูอย่างเดียว ไม่มี route แก้/ลบ
import { Hono } from "hono";
import { audit } from "../audit";
import { auditCsv, auditQuerySchema, auditUsers, listAudit } from "../audit-log";
import { canAccessProject, requireAdmin, type AdminEnv } from "../auth";

export const adminAuditRoutes = new Hono<AdminEnv>()
  .use(requireAdmin(["super_admin", "project_admin"]))

  .get("/", async (c) => {
    const parsed = auditQuerySchema.safeParse(c.req.query());
    if (!parsed.success) return c.json({ error: "invalid_query", message: parsed.error.issues.map((i) => i.message).join(" · ") }, 400);
    const me = c.get("user");
    if (parsed.data.projectCode && !canAccessProject(me, parsed.data.projectCode)) return c.json({ rows: [], nextCursor: null });
    return c.json(await listAudit(me, parsed.data));
  })

  .get("/users", async (c) => c.json({ users: await auditUsers(c.get("user")) }))

  // การส่งออกเองก็ถูกบันทึก (PDPA: ใครดึงข้อมูลออกไปเมื่อไร)
  .get("/export.csv", async (c) => {
    const parsed = auditQuerySchema.safeParse(c.req.query());
    if (!parsed.success) return c.json({ error: "invalid_query", message: parsed.error.issues.map((i) => i.message).join(" · ") }, 400);
    const me = c.get("user");
    const q = parsed.data;
    if (q.projectCode && !canAccessProject(me, q.projectCode)) return c.json({ error: "not_found" }, 404);
    const { csv, rows } = await auditCsv(me, q);
    const range = [q.from, q.to].filter(Boolean).join("_") || "all";
    await audit({
      userId: me.id,
      action: "export",
      entity: "audit",
      projectCode: q.projectCode ?? null,
      detail: `ส่งออกบันทึกการใช้งาน ${rows} แถว · ${range}${q.entity ? ` · ${q.entity}` : ""}${q.projectCode ? ` · ${q.projectCode}` : ""}`,
    });
    c.header("Content-Type", "text/csv; charset=utf-8");
    c.header("Content-Disposition", `attachment; filename="audit-${range}.csv"`);
    c.header("Cache-Control", "no-store");
    return c.body(csv);
  });
