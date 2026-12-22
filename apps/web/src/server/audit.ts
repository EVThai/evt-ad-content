// บันทึก audit_logs — เรียกทุกครั้งที่แก้แคมเปญ / อนุมัติ / อุปกรณ์ / ผู้ใช้ / สื่อ และทุกการ login
// PDPA: ไม่เก็บ IP / user agent · detail เป็นข้อความสั้นที่คนอ่านได้ ห้ามใส่รหัสผ่าน / token / device key
// แอป (evt_app) เพิ่ม/อ่านตารางนี้ได้อย่างเดียว — ลบตามอายุผ่าน purgeAuditLogs() (AD-155)
import { and, count, eq, gt, sql } from "drizzle-orm";
import { getDb, schema, type Db } from "@evt/ad-db";

/** db หรือ tx ของ drizzle — ให้ audit อยู่ใน transaction เดียวกับการแก้ข้อมูลได้ */
type Executor = Pick<Db, "insert" | "select">;

export const AUDIT_ACTIONS = [
  "create",
  "update",
  "delete",
  "approve",
  "reject",
  "rotate_key",
  "register",
  "export",
  "login",
  "login_failed",
  "logout",
  "change_password",
  "reset_password",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_ENTITIES = [
  "user",
  "auth",
  "project",
  "advertiser",
  "campaign",
  "creative",
  "media",
  "device",
  "emergency",
  "app_api_key",
  "app_install",
  "app_release",
  "music_track",
  "music_settings",
  "report",
  "audit",
] as const;
export type AuditEntity = (typeof AUDIT_ENTITIES)[number];

export const AUDIT_ACTORS = ["user", "system", "device"] as const;
export type AuditActor = (typeof AUDIT_ACTORS)[number];

export type AuditChanges = Record<string, [unknown, unknown]>;

export type AuditEntry = {
  /** null = ไม่รู้ว่าใคร (เช่น login ผิดด้วยอีเมลที่ไม่มีในระบบ) หรือไม่ใช่คน (system/device) */
  userId: string | null;
  /** ค่าเริ่มต้น user */
  actor?: AuditActor;
  action: AuditAction;
  entity: AuditEntity;
  entityId?: string | null;
  /** ชื่อรายการ ณ ตอนนี้ — อ่านได้แม้รายการถูกลบ */
  label?: string | null;
  /** โครงการที่เกี่ยว — ผู้ดูแลโครงการเห็นเฉพาะ log ของโครงการตัวเอง */
  projectCode?: string | null;
  /** รายการแม่: creative → campaign id, media → advertiser id */
  parentId?: string | null;
  /** ค่าเดิม → ค่าใหม่ — ใช้ diffChanges() สร้าง */
  changes?: AuditChanges | null;
  detail?: string | null;
};

/** ชื่อฟิลด์ที่ห้ามลง audit แม้เผลอส่งมา */
const SECRET_FIELD = /pass(word)?|secret|token|api_?key|key_?hash|device_?key|otp/i;
const MAX_VALUE_CHARS = 300;

function cleanValue(v: unknown): unknown {
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "string" && v.length > MAX_VALUE_CHARS) return `${v.slice(0, MAX_VALUE_CHARS)}…`;
  if (v === undefined) return null;
  return v;
}

export function sanitizeChanges(changes: AuditChanges | null | undefined): AuditChanges | null {
  if (!changes) return null;
  const out: AuditChanges = {};
  for (const [k, [a, b]] of Object.entries(changes)) {
    if (SECRET_FIELD.test(k)) continue;
    out[k] = [cleanValue(a), cleanValue(b)];
  }
  return Object.keys(out).length ? out : null;
}

const same = (a: unknown, b: unknown) => JSON.stringify(cleanValue(a)) === JSON.stringify(cleanValue(b));

/** เทียบค่าเดิม/ใหม่ของฟิลด์ที่ระบุ — คืนเฉพาะที่เปลี่ยน (null = ไม่มีอะไรเปลี่ยน) */
export function diffChanges<T extends Record<string, unknown>>(before: T, after: Partial<T>, fields?: readonly (keyof T & string)[]): AuditChanges | null {
  const out: AuditChanges = {};
  for (const k of fields ?? (Object.keys(after) as (keyof T & string)[])) {
    if (!(k in after)) continue;
    if (!same(before[k], after[k])) out[k] = [before[k], after[k]];
  }
  return Object.keys(out).length ? out : null;
}

export async function audit(entry: AuditEntry, db: Executor = getDb()) {
  await db.insert(schema.auditLogs).values({
    userId: entry.userId,
    actorKind: entry.actor ?? "user",
    action: entry.action,
    entity: entry.entity,
    entityId: entry.entityId ?? null,
    entityLabel: entry.label?.slice(0, 200) ?? null,
    projectCode: entry.projectCode ?? null,
    parentId: entry.parentId ?? null,
    changes: sanitizeChanges(entry.changes),
    detail: entry.detail?.slice(0, 500) ?? null,
  });
}

/** นับ audit ที่ตรงเงื่อนไขในช่วงเวลาที่ผ่านมา — ใช้จำกัดการ login ผิดซ้ำ */
export async function countRecent(
  q: { action: AuditAction; entity: AuditEntity; entityId: string; withinMs: number },
  db: Executor = getDb(),
) {
  const [row] = await db
    .select({ n: count() })
    .from(schema.auditLogs)
    .where(
      and(
        eq(schema.auditLogs.action, q.action),
        eq(schema.auditLogs.entity, q.entity),
        eq(schema.auditLogs.entityId, q.entityId),
        gt(schema.auditLogs.at, new Date(Date.now() - q.withinMs)),
      ),
    );
  return row?.n ?? 0;
}

/** อายุการเก็บ (ตัดสิน 2026-12-01): login/logout 180 วัน · อื่นๆ 2 ปี */
export const AUDIT_RETENTION_DAYS = { auth: 180, other: 730 } as const;

/** ลบ log หมดอายุผ่านฟังก์ชัน security definer (migration 0017) — evt_app ไม่มีสิทธิ์ DELETE ตรง */
export async function purgeAuditLogs(db: Pick<Db, "execute"> = getDb()) {
  const res = await db.execute(sql`select purge_audit_logs(${AUDIT_RETENTION_DAYS.auth}, ${AUDIT_RETENTION_DAYS.other}) as n`);
  return Number((res.rows[0] as { n: number } | undefined)?.n ?? 0);
}
