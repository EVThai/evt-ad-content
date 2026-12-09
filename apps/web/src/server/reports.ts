// รายงาน Proof-of-Play (AD-401) — อ่านจาก play_daily + app_play_daily (สรุปทุกชั่วโมงโดยงาน rollup-plays, วันตามเวลาไทย)
// project_admin เห็นเฉพาะอุปกรณ์ในโครงการตัวเอง · role อื่นเห็นทั้งหมด
// "ad" (AD-165) = ผู้ลงโฆษณา → โฆษณาแต่ละชิ้น → แยกโครงการ (adReport) · อื่นๆ = ตารางแถวเดียวต่อกลุ่ม (playReport)
import { sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, type Db } from "@evt/ad-db";
import type { SessionUser } from "./auth";

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const REPORT_GROUPS = ["campaign", "ad", "project", "device", "day"] as const;
export type ReportGroup = (typeof REPORT_GROUPS)[number];
type FlatGroup = Exclude<ReportGroup, "ad">;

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

/**
 * ยอดเล่นรายวันจากทุกแหล่งในรูปเดียวกัน: อุปกรณ์ (play_daily) + แอป StationAnnouncer (app_play_daily, AD-163)
 * unit_key แยกเครื่องไม่ซ้ำกันข้ามแหล่ง · ชื่อเครื่องแอป = ชื่อที่ตั้ง · ทะเบียน (เครื่องที่ลบจากรายการแล้วยังนับยอด)
 */
const unifiedDaily = sql`(
  select pd.day, pd.creative_id, d.project_code, 'device:' || d.id::text as unit_key, d.code as unit_label,
         pd.plays, pd.completed_plays, pd.total_ms
  from play_daily pd join devices d on d.id = pd.device_id
  union all
  select ad.day, ad.creative_id, ad.project_code, 'app:' || ad.install_id,
         case when ai.id is null then 'เครื่องที่ลบแล้ว ' || left(ad.install_id, 8)
              else coalesce(nullif(concat_ws(' · ', ai.label, ai.plate_number), ''), coalesce(ai.model, 'เครื่อง') || ' ' || left(ad.install_id, 8)) end,
         ad.plays, ad.completed_plays, ad.total_ms
  from app_play_daily ad left join app_installs ai on ai.install_id = ad.install_id
) u`;

/** เงื่อนไขร่วม: ช่วงวัน · แคมเปญ · โครงการ · สิทธิ์ตามโครงการ */
function reportWhere(u: SessionUser, q: ReportQuery) {
  const where = [
    sql`u.day >= ${q.from}::date`,
    sql`u.day <= ${q.to}::date`,
    q.campaignId ? sql`c.id = ${q.campaignId}::uuid` : undefined,
    q.projectCode ? sql`u.project_code = ${q.projectCode}` : undefined,
    u.projectCodes === null ? undefined : sql`u.project_code in (${sql.join(u.projectCodes.map((p) => sql`${p}`), sql`, `)})`,
  ].filter((w) => w !== undefined);
  return sql.join(where, sql` and `);
}

export type AdReportRow = {
  /** advertiser = รวมของผู้ลงโฆษณา · ad = รวมของโฆษณาชิ้นนั้นทุกโครงการ · project = โฆษณาชิ้นนั้นในโครงการเดียว */
  level: "advertiser" | "ad" | "project";
  key: string;
  advertiserName: string;
  campaignName: string | null;
  adLabel: string | null;
  mediaKind: string | null;
  projectCode: string | null;
  projectName: string | null;
  plays: number;
  completedPlays: number;
  totalSeconds: number;
  /** อุปกรณ์ไม่ซ้ำในระดับนั้น (รวมของโฆษณา ≠ ผลบวกของโครงการ ถ้าเครื่องเดียวเล่นหลายโครงการ) */
  devices: number;
};

export const NO_ADVERTISER = "ไม่ระบุผู้ลงโฆษณา";

/**
 * รายงานตามผู้ลงโฆษณา (AD-165): ผู้ลงโฆษณา → โฆษณาแต่ละชิ้น (ชื่อไฟล์/ข้อความ + แคมเปญ) → แยกโครงการ
 * ใช้ GROUPING SETS ให้จำนวนอุปกรณ์แต่ละระดับนับไม่ซ้ำจริง · เรียงเป็นลำดับชั้นพร้อมแสดงได้ทันที
 */
export async function adReport(u: SessionUser, q: ReportQuery, db: Db = getDb()): Promise<AdReportRow[]> {
  if (u.projectCodes !== null && !u.projectCodes.length) return [];
  const adv = sql`coalesce(c.advertiser_id::text, '')`;
  const res = await db.execute(sql`
    select grouping(cr.id) as g_ad, grouping(u.project_code) as g_project,
           ${adv} as adv_key, max(a.name) as advertiser_name,
           cr.id::text as creative_id, max(c.name) as campaign_name,
           max(coalesce(m.original_name, nullif(left(cr.text, 80), ''), 'ชิ้นที่ ' || (cr.sort_order + 1))) as ad_label,
           max(m.kind::text) as media_kind,
           u.project_code, max(pr.name) as project_name,
           sum(u.plays)::int as plays, sum(u.completed_plays)::int as completed_plays, sum(u.total_ms)::bigint as total_ms,
           count(distinct u.unit_key)::int as devices
    from ${unifiedDaily}
    join creatives cr on cr.id = u.creative_id
    join campaigns c on c.id = cr.campaign_id
    left join advertisers a on a.id = c.advertiser_id
    left join media_assets m on m.id = cr.media_id
    join project_refs pr on pr.project_code = u.project_code
    where ${reportWhere(u, q)}
    group by grouping sets ((${adv}), (${adv}, cr.id), (${adv}, cr.id, u.project_code))
    order by max(a.name) nulls last, ${adv}, grouping(cr.id) desc, max(c.name), max(coalesce(m.original_name, cr.text, '')), cr.id,
             grouping(u.project_code) desc, max(pr.name)`);
  type Raw = {
    g_ad: number;
    g_project: number;
    adv_key: string;
    advertiser_name: string | null;
    creative_id: string | null;
    campaign_name: string | null;
    ad_label: string | null;
    media_kind: string | null;
    project_code: string | null;
    project_name: string | null;
    plays: number;
    completed_plays: number;
    total_ms: string | number;
    devices: number;
  };
  return (res as unknown as { rows: Raw[] }).rows.map((r) => {
    const level = Number(r.g_ad) === 1 ? "advertiser" : Number(r.g_project) === 1 ? "ad" : "project";
    return {
      level,
      key: [r.adv_key || "none", r.creative_id, r.project_code].filter(Boolean).join("|"),
      advertiserName: r.advertiser_name ?? NO_ADVERTISER,
      campaignName: level === "advertiser" ? null : r.campaign_name,
      adLabel: level === "advertiser" ? null : r.ad_label,
      mediaKind: level === "advertiser" ? null : r.media_kind,
      projectCode: level === "project" ? r.project_code : null,
      projectName: level === "project" ? r.project_name : null,
      plays: Number(r.plays),
      completedPlays: Number(r.completed_plays),
      totalSeconds: Math.round(Number(r.total_ms) / 1000),
      devices: Number(r.devices),
    };
  });
}

/** CSV ของรายงานตามผู้ลงโฆษณา — แถวโฆษณา (โครงการ = "ทุกโครงการ") ตามด้วยแถวแยกโครงการ · เวลาเป็นนาที */
export function adReportCsv(rows: AdReportRow[]) {
  const header = ["ผู้ลงโฆษณา", "แคมเปญ", "โฆษณา", "โครงการ", "จำนวนครั้งที่เล่น", "เล่นจบ", "เวลาเล่นรวม (นาที)", "จำนวนอุปกรณ์"];
  const lines = rows
    .filter((r) => r.level !== "advertiser")
    .map((r) => [r.advertiserName, r.campaignName, r.adLabel, r.level === "ad" ? "ทุกโครงการ" : r.projectName, r.plays, r.completedPlays, (r.totalSeconds / 60).toFixed(1), r.devices]);
  return toCsv([header, ...lines]);
}

export async function playReport(u: SessionUser, q: ReportQuery & { groupBy: FlatGroup }, db: Db = getDb()): Promise<ReportRow[]> {
  if (u.projectCodes !== null && !u.projectCodes.length) return [];
  // เครื่องเดียวเปิดได้หลายโครงการ (คนขับเปลี่ยน) → แยกแถวตามโครงการ
  const key = { campaign: sql`c.id::text`, project: sql`u.project_code`, device: sql`u.unit_key || '|' || u.project_code`, day: sql`u.day::text` }[q.groupBy];
  const label = { campaign: sql`c.name`, project: sql`pr.name`, device: sql`u.unit_label`, day: sql`u.day::text` }[q.groupBy];
  // ช่องรายละเอียดรอง — ไม่มีสำหรับวัน/โครงการ (Postgres ไม่ยอมให้ group by ค่าคงที่ null จึงไม่ใส่ใน group by)
  const subCol = q.groupBy === "device" ? sql`pr.name` : q.groupBy === "campaign" ? sql`c.kind::text` : null;
  const res = await db.execute(sql`
    select ${key} as key, ${label} as label, ${subCol ?? sql`null`} as sub,
           sum(u.plays)::int as plays, sum(u.completed_plays)::int as completed_plays, sum(u.total_ms)::bigint as total_ms,
           count(distinct u.unit_key)::int as devices
    from ${unifiedDaily}
    join creatives cr on cr.id = u.creative_id
    join campaigns c on c.id = cr.campaign_id
    join project_refs pr on pr.project_code = u.project_code
    where ${reportWhere(u, q)}
    group by ${subCol ? sql`${key}, ${label}, ${subCol}` : sql`${key}, ${label}`}
    order by ${q.groupBy === "day" ? key : label}, 1`);
  const rows = (res as unknown as { rows: { key: string; label: string; sub: string | null; plays: number; completed_plays: number; total_ms: string | number; devices: number }[] }).rows.map(
    (r) => ({ ...r, completedPlays: r.completed_plays, totalMs: r.total_ms }),
  );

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

const GROUP_LABELS: Record<FlatGroup, string> = { campaign: "แคมเปญ", project: "โครงการ", device: "อุปกรณ์", day: "วันที่" };

/** CSV (UTF-8 + BOM ให้ Excel อ่านภาษาไทยได้) — กัน formula injection ด้วยการนำหน้าค่าที่ขึ้นต้นด้วย = + - @ */
function toCsv(lines: (string | number | null)[][]) {
  const cell = (v: string | number | null) => {
    let t = v === null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
    return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  return `﻿${lines.map((l) => l.map(cell).join(",")).join("\r\n")}\r\n`;
}

export function reportCsv(q: ReportQuery & { groupBy: FlatGroup }, rows: ReportRow[]) {
  const header = [GROUP_LABELS[q.groupBy], "รายละเอียด", "จำนวนครั้งที่เล่น", "เล่นจบ", "เวลาเล่นรวม (วินาที)", "จำนวนอุปกรณ์"];
  return toCsv([header, ...rows.map((r) => [r.label, r.sub, r.plays, r.completedPlays, r.totalSeconds, r.devices])]);
}

/** groupBy ที่เป็นตารางแถวเดียวต่อกลุ่ม (ไม่ใช่ "ad") */
export function isFlat(q: ReportQuery): q is ReportQuery & { groupBy: FlatGroup } {
  return q.groupBy !== "ad";
}
