// ค้นหา / ส่งออก audit log (AD-156)
// สิทธิ์: super_admin เห็นทั้งหมด · project_admin เห็น log ของโครงการตัวเอง + แคมเปญที่ตัวเองเห็น + สิ่งที่ตัวเองทำ
// role อื่นไม่มีเมนูนี้ (route ตรวจด้วย requireAdmin)
import { and, desc, eq, gte, ilike, inArray, isNotNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema, type Db } from "@evt/ad-db";
import { AUDIT_ACTIONS, AUDIT_ACTORS, AUDIT_ENTITIES } from "./audit";
import { AUDIT_ACTOR_LABELS, actionLabel, entityLabel, fieldLabel, formatAuditValue } from "./audit-labels";
import type { SessionUser } from "./auth";
import { bangkokMidnight } from "./campaigns";

const s = schema;
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const optional = <T extends z.ZodType>(t: T) => z.preprocess((v) => (v === "" ? undefined : v), t.optional());

export const AUDIT_PAGE_SIZE = 50;
export const AUDIT_CSV_MAX_ROWS = 10_000;

export const auditQuerySchema = z
  .object({
    from: optional(ymd),
    to: optional(ymd),
    userId: optional(z.uuid()),
    actor: optional(z.enum(AUDIT_ACTORS)),
    entity: optional(z.enum(AUDIT_ENTITIES)),
    action: optional(z.enum(AUDIT_ACTIONS)),
    projectCode: optional(z.string().min(1).max(50)),
    q: optional(z.string().trim().min(1).max(100)),
    /** ประวัติของรายการเดียว (แท็บ "ประวัติ") — รวมรายการลูกที่ parent_id = id นี้ */
    entityId: optional(z.string().min(1).max(100)),
    hideAuth: z.preprocess((v) => v === "1" || v === "true" || v === true, z.boolean()).default(false),
    cursor: optional(z.coerce.number().int().positive()),
    limit: z.coerce.number().int().min(1).max(200).default(AUDIT_PAGE_SIZE),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { message: "วันเริ่มต้องไม่หลังวันสิ้นสุด" });
export type AuditQuery = z.infer<typeof auditQuerySchema>;

export type AuditRow = {
  id: number;
  at: string;
  actorKind: string;
  userId: string | null;
  userName: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  entityLabel: string | null;
  parentId: string | null;
  projectCode: string | null;
  detail: string | null;
  changes: Record<string, [unknown, unknown]> | null;
};

const a = s.auditLogs;

/** เงื่อนไขสิทธิ์ — undefined = เห็นทั้งหมด */
function visibleTo(u: SessionUser): SQL | undefined {
  if (u.projectCodes === null) return undefined;
  const mine = u.projectCodes.length ? u.projectCodes : [""];
  // แคมเปญที่ผู้ดูแลโครงการเห็น (เหมือน campaigns.visibleTo) — id เป็น text เพราะ entity_id/parent_id เป็น text
  const db = getDb();
  const targeted = db.select({ id: s.campaignTargets.campaignId }).from(s.campaignTargets).where(inArray(s.campaignTargets.projectCode, mine));
  const campaignIds = () =>
    db
      .select({ id: sql<string>`${s.campaigns.id}::text` })
      .from(s.campaigns)
      .where(or(inArray(s.campaigns.ownerProjectCode, mine), inArray(s.campaigns.id, targeted)));
  return or(
    inArray(a.projectCode, mine),
    eq(a.userId, u.id),
    and(eq(a.entity, "campaign"), inArray(a.entityId, campaignIds())),
    and(isNotNull(a.parentId), inArray(a.parentId, campaignIds())),
  );
}

function filters(u: SessionUser, q: AuditQuery): SQL | undefined {
  const like = q.q ? `%${q.q.replace(/[\\%_]/g, (m) => `\\${m}`)}%` : null;
  return and(
    visibleTo(u),
    q.from ? gte(a.at, bangkokMidnight(q.from)) : undefined,
    q.to ? lt(a.at, new Date(bangkokMidnight(q.to).getTime() + 86400e3)) : undefined,
    q.userId ? eq(a.userId, q.userId) : undefined,
    q.actor ? eq(a.actorKind, q.actor) : undefined,
    q.entityId
      ? or(and(q.entity ? eq(a.entity, q.entity) : undefined, eq(a.entityId, q.entityId)), eq(a.parentId, q.entityId))
      : q.entity
        ? eq(a.entity, q.entity)
        : undefined,
    q.action ? eq(a.action, q.action) : undefined,
    q.projectCode ? eq(a.projectCode, q.projectCode) : undefined,
    q.hideAuth ? ne(a.entity, "auth") : undefined,
    like ? or(ilike(a.detail, like), ilike(a.entityLabel, like), ilike(a.entityId, like)) : undefined,
  );
}

const columns = {
  id: a.id,
  at: a.at,
  actorKind: a.actorKind,
  userId: a.userId,
  userName: sql<string | null>`coalesce(${s.users.displayName}, ${s.users.evtUsername})`,
  action: a.action,
  entity: a.entity,
  entityId: a.entityId,
  entityLabel: a.entityLabel,
  parentId: a.parentId,
  projectCode: a.projectCode,
  detail: a.detail,
  changes: a.changes,
};

async function select(u: SessionUser, q: AuditQuery, limit: number, db: Db): Promise<AuditRow[]> {
  const rows = await db
    .select(columns)
    .from(a)
    .leftJoin(s.users, eq(s.users.id, a.userId))
    .where(and(filters(u, q), q.cursor ? lt(a.id, q.cursor) : undefined))
    .orderBy(desc(a.id))
    .limit(limit);
  return rows.map((r) => ({ ...r, at: r.at.toISOString(), changes: r.changes ?? null }));
}

/** หน้าละ q.limit แถว เรียงใหม่ → เก่า · nextCursor = ส่งเป็น cursor เพื่อโหลดต่อ (null = หมดแล้ว) */
export async function listAudit(u: SessionUser, q: AuditQuery, db: Db = getDb()) {
  const rows = await select(u, q, q.limit + 1, db);
  const more = rows.length > q.limit;
  const page = more ? rows.slice(0, q.limit) : rows;
  return { rows: page, nextCursor: more ? page[page.length - 1].id : null };
}

/** ผู้ใช้ที่มีใน log ที่ผู้ใช้คนนี้เห็น — ตัวเลือกในตัวกรอง */
export async function auditUsers(u: SessionUser, db: Db = getDb()) {
  return db
    .selectDistinct({ id: s.users.id, name: sql<string>`coalesce(${s.users.displayName}, ${s.users.evtUsername}, '')` })
    .from(a)
    .innerJoin(s.users, eq(s.users.id, a.userId))
    .where(visibleTo(u))
    .orderBy(sql`2`);
}

/** login ไม่สำเร็จใน 24 ชม. — การ์ดเตือนหน้าแรก (เฉพาะผู้ที่เห็น log ทั้งหมด) */
export async function recentLoginFailures(db: Db = getDb()) {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(a)
    .where(and(eq(a.action, "login_failed"), gte(a.at, new Date(Date.now() - 86400e3))));
  return r?.n ?? 0;
}

const bangkokTime = (iso: string) =>
  new Date(iso).toLocaleString("sv-SE", { timeZone: "Asia/Bangkok", hour12: false }).replace("T", " ");

/** CSV (UTF-8 + BOM) — กัน formula injection แบบเดียวกับรายงาน PoP · สูงสุด AUDIT_CSV_MAX_ROWS แถว */
export async function auditCsv(u: SessionUser, q: AuditQuery, db: Db = getDb()) {
  const rows = await select(u, { ...q, cursor: undefined }, AUDIT_CSV_MAX_ROWS, db);
  const cell = (v: string | number | null) => {
    let t = v === null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
    return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const header = ["เวลา (ไทย)", "ผู้ทำ", "ประเภทผู้ทำ", "การกระทำ", "ประเภทรายการ", "รหัสรายการ", "ชื่อรายการ", "โครงการ", "รายละเอียด", "ค่าที่เปลี่ยน"];
  const body = rows.map((r) => [
    bangkokTime(r.at),
    r.userName,
    AUDIT_ACTOR_LABELS[r.actorKind] ?? r.actorKind,
    actionLabel(r.action),
    entityLabel(r.entity),
    r.entityId,
    r.entityLabel,
    r.projectCode,
    r.detail,
    r.changes
      ? Object.entries(r.changes)
          .map(([k, [b, n]]) => `${fieldLabel(k)}: ${formatAuditValue(b)} → ${formatAuditValue(n)}`)
          .join(" · ")
      : null,
  ]);
  const lines = [header, ...body].map((l) => l.map(cell).join(","));
  return { csv: `﻿${lines.join("\r\n")}\r\n`, rows: rows.length };
}
