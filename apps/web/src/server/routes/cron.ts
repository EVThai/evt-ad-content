import { Hono } from "hono";
import { env } from "../env";
import { safeEqual } from "../crypto";
import { audit } from "../audit";
import { JOBS, type JobName } from "../jobs";

/** สรุปผลงานที่แก้ข้อมูลลง audit (actor = system) — null = ไม่บันทึก (rollup ทุกชั่วโมง / รอบที่ไม่ได้ทำอะไร) */
function auditSummary(name: JobName, result: unknown): { entity: "project" | "media" | "audit"; detail: string } | null {
  const r = result as Record<string, number>;
  if (name === "sync-refs") return { entity: "project", detail: `ดึงข้อมูลจากระบบโครงการเดินรถอัตโนมัติ ${r.projects} โครงการ` };
  if (name === "purge-media" && r.purged) return { entity: "media", detail: `ลบไฟล์สื่อที่ไม่ใช้แล้วออกจาก R2 ${r.purged} ไฟล์` };
  if (name === "purge" && r.auditLogs) return { entity: "audit", detail: `ลบบันทึกการใช้งานที่หมดอายุ ${r.auditLogs} รายการ` };
  return null;
}

export const cronRoutes = new Hono().get("/:job", async (c) => {
  const auth = c.req.header("authorization") ?? "";
  if (!safeEqual(auth, `Bearer ${env.cronSecret()}`)) return c.json({ error: "unauthorized" }, 401);
  const name = c.req.param("job");
  if (!(name in JOBS)) return c.json({ error: "unknown_job" }, 404);
  const started = Date.now();
  const result = await JOBS[name as JobName]();
  const summary = auditSummary(name as JobName, result);
  if (summary) await audit({ userId: null, actor: "system", action: "update", ...summary });
  return c.json({ job: name, ms: Date.now() - started, result });
});
