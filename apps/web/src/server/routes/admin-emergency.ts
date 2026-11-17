// ประกาศฉุกเฉิน (AD-207) — super_admin ทุกโครงการ · project_admin เฉพาะโครงการที่ดูแล
// ส่งแล้ว: (1) ขึ้นใน manifest ของทุกอุปกรณ์ในโครงการทันที (2) FCM ปลุกอุปกรณ์ที่มี token ให้ sync เดี๋ยวนี้
import { and, desc, eq, gt, inArray, isNotNull, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { getDb, schema } from "@evt/ad-db";
import { audit } from "../audit";
import { canAccessProject, requireAdmin, type AdminEnv, type SessionUser } from "../auth";
import { push, type PushResult } from "../fcm";

const s = schema;

/** อายุประกาศที่เลือกได้ (นาที) */
export const EMERGENCY_DURATIONS = [15, 30, 60, 120, 240, 480, 1440] as const;

const sendSchema = z.object({
  projectCode: z.string().min(1).max(50),
  message: z.string().trim().min(1).max(300),
  durationMin: z
    .number()
    .int()
    .refine((v) => (EMERGENCY_DURATIONS as readonly number[]).includes(v), { message: "ระยะเวลาประกาศไม่ถูกต้อง" }),
});

export type EmergencyItem = {
  id: string;
  projectCode: string;
  projectName: string;
  message: string;
  createdAt: string;
  expiresAt: string;
  active: boolean;
  cancelled: boolean;
};

export async function listEmergencies(u: SessionUser): Promise<EmergencyItem[]> {
  if (u.projectCodes !== null && !u.projectCodes.length) return [];
  const now = new Date();
  const rows = await getDb()
    .select({ e: s.emergencyBroadcasts, projectName: s.projectRefs.name })
    .from(s.emergencyBroadcasts)
    .innerJoin(s.projectRefs, eq(s.projectRefs.projectCode, s.emergencyBroadcasts.projectCode))
    .where(u.projectCodes === null ? undefined : inArray(s.emergencyBroadcasts.projectCode, u.projectCodes))
    .orderBy(desc(s.emergencyBroadcasts.createdAt))
    .limit(50);
  return rows.map(({ e, projectName }) => ({
    id: e.id,
    projectCode: e.projectCode,
    projectName,
    message: e.message,
    createdAt: e.createdAt.toISOString(),
    expiresAt: e.expiresAt.toISOString(),
    active: !e.cancelledAt && e.expiresAt > now,
    cancelled: !!e.cancelledAt,
  }));
}

/** ปลุกอุปกรณ์ที่ใช้งานอยู่ในโครงการ + ล้าง token ที่ FCM บอกว่าเสีย */
async function wakeProject(projectCode: string, data: Record<string, string>): Promise<PushResult & { devices: number }> {
  const db = getDb();
  const devices = await db
    .select({ id: s.devices.id, token: s.devices.fcmToken })
    .from(s.devices)
    .where(and(eq(s.devices.projectCode, projectCode), eq(s.devices.active, true), isNotNull(s.devices.fcmToken)));
  const r = await push.sendSync(devices.map((d) => d.token!), data);
  if (r.invalidTokens.length) await db.update(s.devices).set({ fcmToken: null }).where(inArray(s.devices.fcmToken, r.invalidTokens));
  return { ...r, devices: devices.length };
}

export const adminEmergencyRoutes = new Hono<AdminEnv>()
  .use(requireAdmin(["super_admin", "project_admin"]))

  .get("/", async (c) => c.json({ emergencies: await listEmergencies(c.get("user")) }))

  .post("/", async (c) => {
    const parsed = sendSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", message: parsed.error.issues.map((i) => i.message).join(" · ") }, 400);
    const v = parsed.data;
    const me = c.get("user");
    if (!canAccessProject(me, v.projectCode)) return c.json({ error: "invalid_project", message: "คุณส่งประกาศในโครงการนี้ไม่ได้" }, 400);
    const db = getDb();
    const [p] = await db.select().from(s.projectRefs).where(eq(s.projectRefs.projectCode, v.projectCode)).limit(1);
    if (!p) return c.json({ error: "invalid_project", message: "ไม่พบโครงการ" }, 400);
    const [row] = await db
      .insert(s.emergencyBroadcasts)
      .values({ projectCode: v.projectCode, message: v.message, expiresAt: new Date(Date.now() + v.durationMin * 60e3), createdBy: me.id })
      .returning({ id: s.emergencyBroadcasts.id });
    // บันทึกก่อนส่ง push — ถ้า push ล่ม ประกาศยังอยู่ใน manifest
    await audit({ userId: me.id, action: "create", entity: "emergency", entityId: row.id, detail: `${v.projectCode} · ${v.durationMin} นาที · ${v.message}` });
    const wake = await wakeProject(v.projectCode, { type: "sync", reason: "emergency", id: row.id }).catch((e: unknown) => {
      console.error(e);
      return null;
    });
    return c.json({ id: row.id, push: wake }, 201);
  })

  // ยกเลิกก่อนหมดอายุ — ปลุกอุปกรณ์อีกครั้งให้เอาออก
  .post("/:id/cancel", async (c) => {
    const me = c.get("user");
    const db = getDb();
    const id = c.req.param("id");
    if (!/^[0-9a-f-]{36}$/i.test(id)) return c.json({ error: "not_found" }, 404);
    const [e] = await db
      .select()
      .from(s.emergencyBroadcasts)
      .where(and(eq(s.emergencyBroadcasts.id, id), isNull(s.emergencyBroadcasts.cancelledAt), gt(s.emergencyBroadcasts.expiresAt, new Date())));
    if (!e || !canAccessProject(me, e.projectCode)) return c.json({ error: "not_found" }, 404);
    await db.update(s.emergencyBroadcasts).set({ cancelledAt: new Date() }).where(eq(s.emergencyBroadcasts.id, e.id));
    await audit({ userId: me.id, action: "delete", entity: "emergency", entityId: e.id, detail: `ยกเลิก ${e.projectCode}` });
    const wake = await wakeProject(e.projectCode, { type: "sync", reason: "emergency_cancel", id: e.id }).catch(() => null);
    return c.json({ ok: true, push: wake });
  });
