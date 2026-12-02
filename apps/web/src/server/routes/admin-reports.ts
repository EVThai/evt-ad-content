// รายงาน Proof-of-Play (AD-401) — JSON หรือ CSV (?format=csv)
import { Hono } from "hono";
import { audit } from "../audit";
import { canAccessProject, requireAdmin, type AdminEnv } from "../auth";
import { playReport, reportCsv, reportQuerySchema } from "../reports";

export const adminReportRoutes = new Hono<AdminEnv>()
  .use(requireAdmin())

  .get("/plays", async (c) => {
    const parsed = reportQuerySchema.safeParse(c.req.query());
    if (!parsed.success) return c.json({ error: "invalid_query", message: parsed.error.issues.map((i) => i.message).join(" · ") }, 400);
    const q = parsed.data;
    const me = c.get("user");
    if (q.projectCode && !canAccessProject(me, q.projectCode)) return c.json({ error: "not_found" }, 404);
    const rows = await playReport(me, q);
    if (c.req.query("format") === "csv") {
      await audit({
        userId: me.id,
        action: "export",
        entity: "report",
        projectCode: q.projectCode ?? null,
        detail: `รายงาน PoP แยกตาม ${q.groupBy} · ${q.from} – ${q.to} · ${rows.length} แถว`,
      });
      c.header("Content-Type", "text/csv; charset=utf-8");
      c.header("Content-Disposition", `attachment; filename="pop-${q.groupBy}-${q.from}-${q.to}.csv"`);
      c.header("Cache-Control", "no-store");
      return c.body(reportCsv(q, rows));
    }
    return c.json({ rows });
  });
