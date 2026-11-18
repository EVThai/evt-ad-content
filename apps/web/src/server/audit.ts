// บันทึก audit_logs — เรียกทุกครั้งที่แก้แคมเปญ / อนุมัติ / อุปกรณ์ / ผู้ใช้ / สื่อ และทุกการ login
// PDPA: ไม่เก็บ IP / user agent · detail เป็นข้อความสั้นที่คนอ่านได้ ห้ามใส่รหัสผ่าน / token / device key
import { and, count, eq, gt } from "drizzle-orm";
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
  "login",
  "login_failed",
  "logout",
  "change_password",
  "reset_password",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_ENTITIES = ["user", "auth", "project", "advertiser", "campaign", "creative", "media", "device", "emergency", "app_api_key", "app_install", "app_release"] as const;
export type AuditEntity = (typeof AUDIT_ENTITIES)[number];

export type AuditEntry = {
  /** null = ไม่รู้ว่าใคร (เช่น login ผิดด้วยอีเมลที่ไม่มีในระบบ) */
  userId: string | null;
  action: AuditAction;
  entity: AuditEntity;
  entityId?: string | null;
  detail?: string | null;
};

export async function audit(entry: AuditEntry, db: Executor = getDb()) {
  await db.insert(schema.auditLogs).values({
    userId: entry.userId,
    action: entry.action,
    entity: entry.entity,
    entityId: entry.entityId ?? null,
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
