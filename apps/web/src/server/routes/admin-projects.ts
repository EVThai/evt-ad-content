// ตั้งค่ารายโครงการ: หมวดที่ห้ามแสดง · โฆษณาต้องให้โครงการอนุมัติ · สัดส่วนคอนเทนต์โครงการ
// super_admin ทุกโครงการ · project_admin เฉพาะโครงการที่ดูแล (โครงการอื่นตอบ 404 — ไม่บอกว่ามีอยู่)
// ชื่อโครงการ/สาย/ป้ายแก้ไม่ได้ที่นี่ — มาจาก evt-fleet-mangement ผ่าน sync-refs
import { and, eq, notInArray } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { getDb, schema } from "@evt/ad-db";
import { audit, diffChanges } from "../audit";
import { canAccessProject, requireAdmin, type AdminEnv } from "../auth";
import { syncRefs } from "../jobs";
import { buildStationAds } from "../manifest";
import { storage } from "../r2";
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

  // ผู้ดูแลโครงการ (AD-119) — กำหนดด้วย username ของ EVT Staff Portal · บัญชียังไม่เคย login ก็เพิ่มได้ (สร้างแถวรอไว้)
  // บทบาทจริงมาจาก evt-office ตอน login — ถ้าบัญชีนั้นไม่ได้บทบาทผู้ดูแลโครงการ รายการนี้ไม่มีผล
  .post("/:code/admins", requireAdmin(["super_admin"]), async (c) => {
    const code = c.req.param("code");
    const parsed = z
      .object({ username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{2,100}$/, "username ใช้ a-z 0-9 . _ - อย่างน้อย 2 ตัว") })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", message: parsed.error.issues.map((i) => i.message).join(" · ") }, 400);
    const { username } = parsed.data;
    const db = getDb();
    const [ref] = await db.select().from(s.projectRefs).where(eq(s.projectRefs.projectCode, code)).limit(1);
    if (!ref) return c.json({ error: "not_found" }, 404);
    await db.transaction(async (tx) => {
      let [u] = await tx.select({ id: s.users.id }).from(s.users).where(eq(s.users.evtUsername, username)).limit(1);
      // ยังไม่เคย login: สร้างแถวรอไว้ (role จะถูกเขียนทับจาก evt-office ตอน login ครั้งแรก)
      u ??= (await tx.insert(s.users).values({ evtUsername: username, displayName: username, role: "project_admin" }).returning({ id: s.users.id }))[0];
      await tx.insert(s.userProjects).values({ userId: u.id, projectCode: code }).onConflictDoNothing();
      await audit({ userId: c.get("user").id, action: "update", entity: "project", entityId: code, projectCode: code, detail: `เพิ่มผู้ดูแลโครงการ ${username}` }, tx);
    });
    return c.json({ ok: true });
  })

  .delete("/:code/admins/:username", requireAdmin(["super_admin"]), async (c) => {
    const code = c.req.param("code");
    const username = c.req.param("username").toLowerCase();
    const db = getDb();
    const [u] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.evtUsername, username)).limit(1);
    if (!u) return c.json({ error: "not_found" }, 404);
    const r = await db
      .delete(s.userProjects)
      .where(and(eq(s.userProjects.userId, u.id), eq(s.userProjects.projectCode, code)))
      .returning({ code: s.userProjects.projectCode });
    if (!r.length) return c.json({ error: "not_found" }, 404);
    // มีผลทันที — session อ่านโครงการของผู้ใช้จาก DB ทุกคำขอ
    await audit({ userId: c.get("user").id, action: "update", entity: "project", entityId: code, projectCode: code, detail: `ลบผู้ดูแลโครงการ ${username}` });
    return c.json({ ok: true });
  })

  // ตัวอย่างจอในรถของโครงการ (AD-129) — สื่อที่อยู่ในรายการโฆษณาของโครงการเท่านั้น · redirect ไป presigned URL อายุสั้น
  .get("/:code/preview-media/:mediaId", async (c) => {
    const code = c.req.param("code");
    const mediaId = c.req.param("mediaId").toLowerCase();
    if (!canAccessProject(c.get("user"), code)) return c.json({ error: "not_found" }, 404);
    const db = getDb();
    if (!(await buildStationAds(db, code)).some((a) => a.mediaId === mediaId)) return c.json({ error: "not_found" }, 404);
    const [m] = await db.select({ key: s.mediaAssets.r2Key }).from(s.mediaAssets).where(eq(s.mediaAssets.id, mediaId)).limit(1);
    if (!m) return c.json({ error: "not_found" }, 404);
    return c.redirect(await storage.presignDownload(m.key), 302);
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
      if (changes.length)
        await audit(
          {
            userId: me.id,
            action: "update",
            entity: "project",
            entityId: code,
            label: ref.name,
            projectCode: code,
            changes: diffChanges(before, { requireAdApproval: b.requireAdApproval, prSharePercent: b.prSharePercent, blockedCategories: blocked }),
            detail: changes.join(" · "),
          },
          tx,
        );
    });
    return c.json({ ok: true });
  });
