// ตั้งค่ารายโครงการ: หมวดที่ห้ามแสดง · โฆษณาต้องให้โครงการอนุมัติ · สัดส่วนคอนเทนต์โครงการ
// super_admin ทุกโครงการ · project_admin เฉพาะโครงการที่ดูแล (โครงการอื่นตอบ 404 — ไม่บอกว่ามีอยู่)
// ชื่อโครงการ/สาย/ป้ายแก้ไม่ได้ที่นี่ — มาจาก evt-fleet-mangement ผ่าน sync-refs
import { and, eq, notInArray } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { getDb, schema } from "@evt/ad-db";
import { audit } from "../audit";
import { canAccessProject, requireAdmin, type AdminEnv } from "../auth";
import { syncRefs } from "../jobs";
import { lastProjectSync, listCategories, listProjects } from "../projects";

/** กดดึงข้อมูลซ้ำได้ไม่ถี่กว่านี้ (Station API เป็นของระบบโครงการเดินรถ) */
const SYNC_MIN_INTERVAL_MS = 60 * 1000;

const s = schema;

const settingsSchema = z.object({
  requireAdApproval: z.boolean(),
  prSharePercent: z.number().int().min(0).max(100),
  blockedCategories: z.array(z.string().min(1).max(50)).max(100),
});

export const adminProjectRoutes = new Hono<AdminEnv>()
  .use(requireAdmin(["super_admin", "project_admin"]))

  .get("/", async (c) => c.json({ projects: await listProjects(c.get("user")), categories: await listCategories() }))

  // ดึงโครงการ/สาย/ป้ายจากระบบโครงการเดินรถ (Station API ชุดเดียวกับ StationAnnouncer) — งานเดียวกับ cron sync-refs
  .post("/sync", requireAdmin(["super_admin"]), async (c) => {
    const last = await lastProjectSync();
    if (last && Date.now() - last.getTime() < SYNC_MIN_INTERVAL_MS)
      return c.json({ error: "too_soon", message: "เพิ่งดึงข้อมูลไป รอสักครู่แล้วลองใหม่" }, 429);
    if (!process.env.STATION_API_BASE_URL?.trim() || !process.env.STATION_API_KEY?.trim())
      return c.json({ error: "not_configured", message: "ยังไม่ได้ตั้งค่า Station API (STATION_API_BASE_URL / STATION_API_KEY)" }, 503);
    let result: Awaited<ReturnType<typeof syncRefs>>;
    try {
      result = await syncRefs();
    } catch (e) {
      console.error(e);
      return c.json({ error: "sync_failed", message: "ดึงข้อมูลจากระบบโครงการเดินรถไม่สำเร็จ — ลองใหม่ภายหลัง" }, 502);
    }
    const summary = Object.entries(result.detail)
      .map(([code, d]) => `${code}: ${d.routes} สาย ${d.stops} ป้าย${d.skippedNoLocation ? ` (ข้าม ${d.skippedNoLocation} ป้ายไม่มีพิกัด)` : ""}`)
      .join(" · ");
    await audit({ userId: c.get("user").id, action: "update", entity: "project", detail: `ดึงข้อมูลจากระบบโครงการเดินรถ ${result.projects} โครงการ · ${summary}` });
    return c.json({ ok: true, ...result });
  })

  .put("/:code/settings", async (c) => {
    const code = c.req.param("code");
    const me = c.get("user");
    if (!canAccessProject(me, code)) return c.json({ error: "not_found" }, 404);
    const parsed = settingsSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues.slice(0, 5) }, 400);
    const b = parsed.data;
    const db = getDb();
    const [ref] = await db.select().from(s.projectRefs).where(eq(s.projectRefs.projectCode, code)).limit(1);
    if (!ref) return c.json({ error: "not_found" }, 404);

    const blocked = [...new Set(b.blockedCategories)].sort();
    const known = new Set((await listCategories(db)).map((x) => x.code));
    const unknown = blocked.filter((x) => !known.has(x));
    if (unknown.length) return c.json({ error: "invalid_categories", message: `ไม่พบหมวด: ${unknown.join(", ")}` }, 400);

    const [before] = await listProjects({ ...me, projectCodes: [code] }, db);
    await db.transaction(async (tx) => {
      await tx
        .insert(s.projectSettings)
        .values({ projectCode: code, requireAdApproval: b.requireAdApproval, prSharePercent: b.prSharePercent })
        .onConflictDoUpdate({
          target: s.projectSettings.projectCode,
          set: { requireAdApproval: b.requireAdApproval, prSharePercent: b.prSharePercent },
        });
      await tx
        .delete(s.projectCategoryBlocks)
        .where(
          and(
            eq(s.projectCategoryBlocks.projectCode, code),
            blocked.length ? notInArray(s.projectCategoryBlocks.categoryCode, blocked) : undefined,
          ),
        );
      if (blocked.length)
        await tx
          .insert(s.projectCategoryBlocks)
          .values(blocked.map((categoryCode) => ({ projectCode: code, categoryCode, createdBy: me.id })))
          .onConflictDoNothing();

      const changes: string[] = [];
      if (before.requireAdApproval !== b.requireAdApproval) changes.push(`ต้องอนุมัติโฆษณา ${b.requireAdApproval ? "เปิด" : "ปิด"}`);
      if (before.prSharePercent !== b.prSharePercent) changes.push(`สัดส่วนคอนเทนต์โครงการ ${before.prSharePercent}% → ${b.prSharePercent}%`);
      if (before.blockedCategories.join() !== blocked.join()) changes.push(`หมวดที่ห้าม: ${blocked.join(", ") || "ไม่มี"}`);
      if (changes.length) await audit({ userId: me.id, action: "update", entity: "project", entityId: code, detail: changes.join(" · ") }, tx);
    });
    return c.json({ ok: true });
  });
