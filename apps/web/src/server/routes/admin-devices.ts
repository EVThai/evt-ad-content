// ลงทะเบียนอุปกรณ์ (AD-111) — ออก device key แสดงครั้งเดียว (DB เก็บ sha256) · หมุน key ได้ · ปิดใช้แทนลบ (play log อ้างถึง)
// super_admin ทุกโครงการ · project_admin เฉพาะโครงการที่ดูแล (อุปกรณ์โครงการอื่นตอบ 404)
import { and, asc, eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { getDb, schema } from "@evt/ad-db";
import { DEVICE_TYPES, healthOf, type DeviceHealth } from "@evt/ad-shared";
import { audit, diffChanges } from "../audit";
import { canAccessProject, requireAdmin, type AdminEnv, type SessionUser } from "../auth";
import { randomToken, sha256Hex } from "../crypto";
import { isUniqueViolation } from "../db-errors";
import { manifestFreshness } from "../device-status";
import { buildManifest } from "../manifest";

const s = schema;
type Db = ReturnType<typeof getDb>;

const createSchema = z.object({
  /** รหัสที่คนอ่านได้ เช่น ANN-CU-012, SIGN-CU-S05 */
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9-]{1,39}$/, "รหัสอุปกรณ์ใช้ A-Z, 0-9 และ - ยาว 2–40 ตัว"),
  type: z.enum(DEVICE_TYPES),
  projectCode: z.string().min(1).max(50),
  /** จอป้าย: ป้ายที่ติดตั้ง (บังคับ) */
  stopId: z.number().int().nullable().default(null),
  /** เสียงตามสาย: เลขรถตามระบบ fleet */
  vehicleRef: z.string().trim().max(50).nullable().default(null),
});

const updateSchema = z.object({
  stopId: z.number().int().nullable().optional(),
  vehicleRef: z.string().trim().max(50).nullable().optional(),
  active: z.boolean().optional(),
});

export type DeviceListItem = {
  id: string;
  code: string;
  type: (typeof DEVICE_TYPES)[number];
  projectCode: string;
  projectName: string;
  stopId: number | null;
  stopName: string | null;
  vehicleRef: string | null;
  appVersion: string | null;
  lastSeenAt: string | null;
  active: boolean;
  health: DeviceHealth;
  /** เครื่องได้ manifest ล่าสุดแล้ว · null = ไม่ได้ตรวจ */
  manifestUpToDate: boolean | null;
};

/** withFreshness = เทียบ ETag กับ manifest ปัจจุบัน (คำนวณ manifest ทีละเครื่อง — ใช้ในหน้าอุปกรณ์เท่านั้น) */
export async function listDevices(u: SessionUser, db: Db = getDb(), withFreshness = false): Promise<DeviceListItem[]> {
  if (u.projectCodes !== null && !u.projectCodes.length) return [];
  const rows = await db
    .select({ d: s.devices, projectName: s.projectRefs.name, stopName: s.stopRefs.nameTh })
    .from(s.devices)
    .innerJoin(s.projectRefs, eq(s.projectRefs.projectCode, s.devices.projectCode))
    .leftJoin(s.stopRefs, eq(s.stopRefs.stopId, s.devices.stopId))
    .where(u.projectCodes === null ? undefined : inArray(s.devices.projectCode, u.projectCodes))
    .orderBy(asc(s.devices.code));
  const fresh = withFreshness ? await manifestFreshness(rows.map((r) => r.d)) : new Map<string, boolean | null>();
  const now = new Date();
  return rows.map(({ d, projectName, stopName }) => ({
    id: d.id,
    code: d.code,
    type: d.type,
    projectCode: d.projectCode,
    projectName,
    stopId: d.stopId,
    stopName,
    vehicleRef: d.vehicleRef,
    appVersion: d.appVersion,
    lastSeenAt: d.lastSeenAt?.toISOString() ?? null,
    active: d.active,
    health: healthOf(d.lastSeenAt, now),
    manifestUpToDate: fresh.get(d.id) ?? null,
  }));
}

/** ป้ายต้องอยู่ในโครงการเดียวกับอุปกรณ์ */
async function stopInProject(db: Db, stopId: number, projectCode: string) {
  const [st] = await db.select().from(s.stopRefs).where(and(eq(s.stopRefs.stopId, stopId), eq(s.stopRefs.projectCode, projectCode))).limit(1);
  return !!st;
}

async function findDevice(u: SessionUser, id: string, db: Db) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [d] = await db.select().from(s.devices).where(eq(s.devices.id, id)).limit(1);
  return d && canAccessProject(u, d.projectCode) ? d : null;
}

/** manifest ที่อุปกรณ์จะได้ + ชื่อแคมเปญ (manifest จริงมีแค่ id) */
export async function previewManifest(d: typeof s.devices.$inferSelect, at?: string) {
  const db = getDb();
  const when = at ? new Date(`${at}T12:00:00+07:00`) : new Date();
  const { manifest, etag } = await buildManifest(db, d, when);
  const ids = [...new Set(manifest.items.map((i) => i.campaignId))];
  const names = ids.length
    ? new Map((await db.select({ id: s.campaigns.id, name: s.campaigns.name }).from(s.campaigns).where(inArray(s.campaigns.id, ids))).map((r) => [r.id, r.name]))
    : new Map<string, string>();
  return { at: when.toISOString(), etag, manifest, campaignNames: Object.fromEntries(names) };
}

/** อุปกรณ์ตาม id ที่ผู้ใช้เข้าถึงได้ — ใช้ในหน้า Next ด้วย */
export const getDevice = (u: SessionUser, id: string) => findDevice(u, id, getDb());

/** device key ใหม่: 32 byte สุ่ม (base64url) — คืนตัว key ให้ผู้ใช้ครั้งเดียว เก็บแค่ hash */
function newKey() {
  const key = randomToken(32);
  return { key, keyHash: sha256Hex(key) };
}

export const adminDeviceRoutes = new Hono<AdminEnv>()
  .use(requireAdmin(["super_admin", "project_admin"]))

  .get("/", async (c) => c.json({ devices: await listDevices(c.get("user"), getDb(), c.req.query("freshness") === "1") }))

  // ป้ายของโครงการ สำหรับเลือกตอนลงทะเบียนจอป้าย
  .get("/stops", async (c) => {
    const code = c.req.query("project") ?? "";
    if (!canAccessProject(c.get("user"), code)) return c.json({ error: "not_found" }, 404);
    const stops = await getDb()
      .select({ id: s.stopRefs.stopId, name: s.stopRefs.nameTh })
      .from(s.stopRefs)
      .where(and(eq(s.stopRefs.projectCode, code), eq(s.stopRefs.active, true)))
      .orderBy(asc(s.stopRefs.nameTh));
    return c.json({ stops });
  })

  .post("/", async (c) => {
    const parsed = createSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", message: parsed.error.issues.map((i) => i.message).join(" · ") }, 400);
    const v = parsed.data;
    const me = c.get("user");
    if (!canAccessProject(me, v.projectCode)) return c.json({ error: "invalid_project", message: "คุณลงทะเบียนอุปกรณ์ในโครงการนี้ไม่ได้" }, 400);
    const db = getDb();
    const [p] = await db.select().from(s.projectRefs).where(eq(s.projectRefs.projectCode, v.projectCode)).limit(1);
    if (!p) return c.json({ error: "invalid_project", message: "ไม่พบโครงการ" }, 400);
    if (v.type === "smart_sign" && v.stopId === null) return c.json({ error: "stop_required", message: "จอป้ายต้องระบุป้ายที่ติดตั้ง" }, 400);
    if (v.stopId !== null && !(await stopInProject(db, v.stopId, v.projectCode)))
      return c.json({ error: "invalid_stop", message: "ป้ายนี้ไม่ได้อยู่ในโครงการ" }, 400);
    const [taken] = await db.select({ id: s.devices.id }).from(s.devices).where(eq(s.devices.code, v.code)).limit(1);
    if (taken) return c.json({ error: "code_taken", message: "รหัสอุปกรณ์นี้มีอยู่แล้ว" }, 409);

    const { key, keyHash } = newKey();
    const inserted = await db
      .insert(s.devices)
      .values({ code: v.code, type: v.type, projectCode: v.projectCode, stopId: v.stopId, vehicleRef: v.type === "announcer" ? v.vehicleRef : null, keyHash })
      .returning({ id: s.devices.id })
      .catch((e: unknown) => {
        // สองคำขอลงทะเบียนรหัสเดียวกันพร้อมกัน — ตัวที่สองชน unique
        if (isUniqueViolation(e)) return null;
        throw e;
      });
    if (!inserted) return c.json({ error: "code_taken", message: "รหัสอุปกรณ์นี้มีอยู่แล้ว" }, 409);
    const [row] = inserted;
    await audit({ userId: me.id, action: "create", entity: "device", entityId: row.id, label: v.code, projectCode: v.projectCode, detail: `${v.code} · ${v.type} · ${v.projectCode}` });
    return c.json({ id: row.id, code: v.code, deviceKey: key }, 201);
  })

  .patch("/:id", async (c) => {
    const parsed = updateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
    const v = parsed.data;
    const me = c.get("user");
    const db = getDb();
    const d = await findDevice(me, c.req.param("id"), db);
    if (!d) return c.json({ error: "not_found" }, 404);
    const stopId = v.stopId === undefined ? d.stopId : v.stopId;
    if (d.type === "smart_sign" && stopId === null) return c.json({ error: "stop_required", message: "จอป้ายต้องระบุป้ายที่ติดตั้ง" }, 400);
    if (stopId !== null && stopId !== d.stopId && !(await stopInProject(db, stopId, d.projectCode)))
      return c.json({ error: "invalid_stop", message: "ป้ายนี้ไม่ได้อยู่ในโครงการ" }, 400);
    const next = { stopId, vehicleRef: v.vehicleRef === undefined ? d.vehicleRef : v.vehicleRef, active: v.active ?? d.active };
    await db.update(s.devices).set(next).where(eq(s.devices.id, d.id));
    const changes = [
      next.stopId !== d.stopId && `ป้าย ${d.stopId ?? "-"} → ${next.stopId ?? "-"}`,
      next.vehicleRef !== d.vehicleRef && `รถ ${d.vehicleRef ?? "-"} → ${next.vehicleRef ?? "-"}`,
      next.active !== d.active && (next.active ? "เปิดใช้" : "ปิดใช้"),
    ].filter(Boolean);
    if (changes.length) await audit({ userId: me.id, action: "update", entity: "device", entityId: d.id, label: d.code, projectCode: d.projectCode, changes: diffChanges(d, next), detail: `${d.code} · ${changes.join(" · ")}` });
    return c.json({ ok: true });
  })

  // ดูตัวอย่าง manifest (AD-112) — ใช้ตรวจกฎก่อนส่งจริง · ?at=YYYY-MM-DD = ดู ณ 12:00 ของวันนั้น (เวลาไทย) · ไม่แตะ last_seen
  .get("/:id/manifest", async (c) => {
    const me = c.get("user");
    const db = getDb();
    const d = await findDevice(me, c.req.param("id"), db);
    if (!d) return c.json({ error: "not_found" }, 404);
    const at = c.req.query("at");
    if (at && !/^\d{4}-\d{2}-\d{2}$/.test(at)) return c.json({ error: "invalid_at" }, 400);
    return c.json(await previewManifest(d, at));
  })

  // หมุน key: key เดิมใช้ไม่ได้ทันที — ต้องใส่ key ใหม่ในแอปบนเครื่อง
  .post("/:id/rotate-key", async (c) => {
    const me = c.get("user");
    const db = getDb();
    const d = await findDevice(me, c.req.param("id"), db);
    if (!d) return c.json({ error: "not_found" }, 404);
    const { key, keyHash } = newKey();
    await db.update(s.devices).set({ keyHash }).where(eq(s.devices.id, d.id));
    await audit({ userId: me.id, action: "rotate_key", entity: "device", entityId: d.id, label: d.code, projectCode: d.projectCode, detail: d.code });
    return c.json({ deviceKey: key });
  });
