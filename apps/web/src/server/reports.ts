// รายงาน Proof-of-Play (AD-401) — อ่านจาก play_daily (สรุปทุกชั่วโมงโดยงาน rollup-plays, วันตามเวลาไทย)
// project_admin เห็นเฉพาะอุปกรณ์ในโครงการตัวเอง · role อื่นเห็นทั้งหมด
import { and, asc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema, type Db } from "@evt/ad-db";
import type { SessionUser } from "./auth";

const s = schema;
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const REPORT_GROUPS = ["campaign", "project", "device", "day"] as const;
export type ReportGroup = (typeof REPORT_GROUPS)[number];

export const reportQuerySchema = z
  .object({
    from: ymd,
    to: ymd,
    groupBy: z.enum(REPORT_GROUPS).default("campaign"),
    campaignId: z.uuid().optional(),
    projectCode: z.string().min(1).max(50).optional(),
  })
  .refine((q) => q.from <= q.to, { message: "วันเริ่มต้องไม่หลังวันสิ้นสุด" })
  .refine((q) => (Date.parse(q.to) - Date.parse(q.from)) / 86400e3 <= 366, { message: "ช่วงวันที่ยาวได้ไม่เกิน 1 ปี" });
export type ReportQuery = z.infer<typeof reportQuerySchema>;

export type ReportRow = {
  key: string;
  label: string;
  /** รายละเอียดรอง เช่น โครงการของอุปกรณ์ */
  sub: string | null;
  plays: number;
  completedPlays: number;
  /** เวลาเล่นรวม (วินาที) */
  totalSeconds: number;
  devices: number;
};

export async function playReport(u: SessionUser, q: ReportQuery, db: Db = getDb()): Promise<ReportRow[]> {
  if (u.projectCodes !== null && !u.projectCodes.length) return [];
  const key = {
    campaign: s.campaigns.id,
    project: s.devices.projectCode,
    device: s.devices.id,
    day: sql<string>`${s.playDaily.day}::text`,
  }[q.groupBy];
  const label = {
    campaign: s.campaigns.name,
    project: s.projectRefs.name,
    device: s.devices.code,
    day: sql<string>`${s.playDaily.day}::text`,
  }[q.groupBy];
  // ช่องรายละเอียดรอง — ไม่มีสำหรับวัน/โครงการ (Postgres ไม่ยอมให้ group by ค่าคงที่ null จึงไม่ใส่ใน group by)
  const subCol = q.groupBy === "device" ? s.projectRefs.name : q.groupBy === "campaign" ? s.campaigns.kind : null;
  const sub = subCol ?? sql<null>`null`;

  const rows = await db
    .select({
      key,
      label,
      sub,
      plays: sql<number>`sum(${s.playDaily.plays})::int`,
      completedPlays: sql<number>`sum(${s.playDaily.completedPlays})::int`,
      totalMs: sql<number>`sum(${s.playDaily.totalMs})::bigint`,
      devices: sql<number>`count(distinct ${s.playDaily.deviceId})::int`,
    })
    .from(s.playDaily)
    .innerJoin(s.creatives, eq(s.creatives.id, s.playDaily.creativeId))
    .innerJoin(s.campaigns, eq(s.campaigns.id, s.creatives.campaignId))
    .innerJoin(s.devices, eq(s.devices.id, s.playDaily.deviceId))
    .innerJoin(s.projectRefs, eq(s.projectRefs.projectCode, s.devices.projectCode))
    .where(
      and(
        gte(s.playDaily.day, q.from),
        lte(s.playDaily.day, q.to),
        q.campaignId ? eq(s.campaigns.id, q.campaignId) : undefined,
        q.projectCode ? eq(s.devices.projectCode, q.projectCode) : undefined,
        u.projectCodes === null ? undefined : inArray(s.devices.projectCode, u.projectCodes),
      ),
    )
    .groupBy(...(subCol ? [key, label, subCol] : [key, label]))
    .orderBy(q.groupBy === "day" ? asc(key) : asc(label));

  return rows.map((r) => ({
    key: String(r.key),
    label: String(r.label),
    sub: r.sub === null ? null : String(r.sub),
    plays: Number(r.plays),
    completedPlays: Number(r.completedPlays),
    totalSeconds: Math.round(Number(r.totalMs) / 1000),
    devices: Number(r.devices),
  }));
}

const GROUP_LABELS: Record<ReportGroup, string> = { campaign: "แคมเปญ", project: "โครงการ", device: "อุปกรณ์", day: "วันที่" };

/** CSV (UTF-8 + BOM ให้ Excel อ่านภาษาไทยได้) — กัน formula injection ด้วยการนำหน้าค่าที่ขึ้นต้นด้วย = + - @ */
export function reportCsv(q: ReportQuery, rows: ReportRow[]) {
  const cell = (v: string | number | null) => {
    let t = v === null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
    return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const header = [GROUP_LABELS[q.groupBy], "รายละเอียด", "จำนวนครั้งที่เล่น", "เล่นจบ", "เวลาเล่นรวม (วินาที)", "จำนวนอุปกรณ์"];
  const lines = [header, ...rows.map((r) => [r.label, r.sub, r.plays, r.completedPlays, r.totalSeconds, r.devices])].map((l) => l.map(cell).join(","));
  return `﻿${lines.join("\r\n")}\r\n`;
}
