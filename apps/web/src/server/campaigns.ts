// แคมเปญ: กติกาข้อมูล + สิทธิ์ (ใครเห็น/แก้แคมเปญไหน) — ใช้ทั้ง API และหน้า /campaigns
// ช่วงวันที่เก็บเป็น timestamptz · หน้าเว็บเลือกเป็น "วัน" ตามเวลาไทย: เริ่ม 00:00 ของวันแรก ถึง 00:00 ของวันถัดจากวันสุดท้าย
import { and, desc, eq, inArray, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema, type Db } from "@evt/ad-db";
import { CAMPAIGN_KINDS, type CampaignKind, type CampaignStatus } from "@evt/ad-shared";
import type { SessionUser } from "./auth";

const s = schema;

/** แก้เนื้อหาได้เฉพาะสถานะเหล่านี้ — สถานะอื่นต้องเปลี่ยนผ่าน workflow (AD-109) */
export const EDITABLE_STATUSES: readonly CampaignStatus[] = ["draft", "rejected"];

/** role → ประเภทแคมเปญที่สร้าง/แก้ได้ */
export const KINDS_BY_ROLE: Record<SessionUser["role"], readonly CampaignKind[]> = {
  super_admin: CAMPAIGN_KINDS,
  sales: ["network_ad"],
  project_admin: ["project_pr"],
  ad_approver: [],
};

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "เวลาต้องเป็น HH:mm");
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "วันที่ต้องเป็น YYYY-MM-DD");

export const campaignInputSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    kind: z.enum(CAMPAIGN_KINDS),
    ownerProjectCode: z.string().min(1).max(50).nullable().default(null),
    advertiserId: z.uuid().nullable().default(null),
    categoryCode: z.string().min(1).max(50).nullable().default(null),
    /** วันแรก/วันสุดท้าย (เวลาไทย) — endDate null = ไม่มีกำหนดสิ้นสุด */
    startDate: ymd,
    endDate: ymd.nullable().default(null),
    dailyStart: hhmm.nullable().default(null),
    dailyEnd: hhmm.nullable().default(null),
    /** bitmask bit0 = อาทิตย์ … bit6 = เสาร์ */
    daysOfWeek: z.number().int().min(1).max(127).default(127),
    maxPlaysPerHour: z.number().int().min(1).max(120).nullable().default(null),
    /** เสียงตามสาย target ระดับป้าย: รัศมี (เมตร) · null = ค่าเริ่มต้น 300 m */
    geofenceRadiusM: z.number().int().min(50).max(2000).nullable().default(null),
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (v.kind === "project_pr" && !v.ownerProjectCode) issue("ownerProjectCode", "คอนเทนต์โครงการต้องระบุโครงการเจ้าของ");
    if (v.kind !== "project_pr" && v.ownerProjectCode) issue("ownerProjectCode", "ระบุโครงการเจ้าของได้เฉพาะคอนเทนต์โครงการ");
    if (v.kind === "network_ad" && !v.advertiserId) issue("advertiserId", "โฆษณาต้องระบุผู้ลงโฆษณา");
    if (v.kind === "network_ad" && !v.categoryCode) issue("categoryCode", "โฆษณาต้องระบุหมวด (ใช้กับหมวดที่โครงการห้าม)");
    // คอนเทนต์โครงการ/ประกาศระบบ: ระบบกำหนดผู้ลงโฆษณาให้เอง (ของโครงการ / EVT) — ค่าที่ส่งมาจะถูกแทนที่ (AD-124)
    if (v.endDate && v.endDate < v.startDate) issue("endDate", "วันสิ้นสุดต้องไม่ก่อนวันเริ่ม");
    if ((v.dailyStart === null) !== (v.dailyEnd === null)) issue("dailyEnd", "ต้องระบุเวลาเริ่มและเวลาสิ้นสุดคู่กัน");
    if (v.dailyStart && v.dailyEnd && v.dailyEnd <= v.dailyStart) issue("dailyEnd", "เวลาสิ้นสุดต้องหลังเวลาเริ่ม (ไม่ข้ามเที่ยงคืน)");
  });
export type CampaignInput = z.infer<typeof campaignInputSchema>;

/** "2026-12-01" (เวลาไทย) → Date 00:00 ของวันนั้นในเวลาไทย */
export const bangkokMidnight = (ymdStr: string) => new Date(`${ymdStr}T00:00:00+07:00`);
/** Date → "YYYY-MM-DD" ตามเวลาไทย */
export const bangkokYmd = (d: Date) => new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10);
const addDays = (ymdStr: string, n: number) => bangkokYmd(new Date(bangkokMidnight(ymdStr).getTime() + n * 86400e3));

/** ช่วงเวลา (timestamptz) → วันแรก/วันสุดท้ายตามเวลาไทย · endsAt = 00:00 ของวันถัดจากวันสุดท้าย */
export function dateRange(startsAt: Date, endsAt: Date | null) {
  return { startDate: bangkokYmd(startsAt), endDate: endsAt ? addDays(bangkokYmd(endsAt), -1) : null };
}

/** วันแรก/วันสุดท้าย (เวลาไทย) → ช่วงเวลา (timestamptz) — คู่กับ dateRange */
export function rangeFromDates(startDate: string, endDate: string | null) {
  return { startsAt: bangkokMidnight(startDate), endsAt: endDate ? bangkokMidnight(addDays(endDate, 1)) : null };
}

export function inputToRow(v: CampaignInput) {
  return {
    name: v.name,
    kind: v.kind,
    ownerProjectCode: v.ownerProjectCode,
    advertiserId: v.advertiserId,
    categoryCode: v.categoryCode,
    ...rangeFromDates(v.startDate, v.endDate),
    dailyStart: v.dailyStart,
    dailyEnd: v.dailyEnd,
    daysOfWeek: v.daysOfWeek,
    maxPlaysPerHour: v.maxPlaysPerHour,
    geofenceRadiusM: v.geofenceRadiusM,
  };
}

type CampaignRow = typeof s.campaigns.$inferSelect;

export function rowToInput(c: CampaignRow): CampaignInput {
  return {
    name: c.name,
    kind: c.kind,
    ownerProjectCode: c.ownerProjectCode,
    advertiserId: c.advertiserId,
    categoryCode: c.categoryCode,
    ...dateRange(c.startsAt, c.endsAt),
    dailyStart: c.dailyStart,
    dailyEnd: c.dailyEnd,
    daysOfWeek: c.daysOfWeek,
    maxPlaysPerHour: c.maxPlaysPerHour,
    geofenceRadiusM: c.geofenceRadiusM,
  };
}

/** แก้แคมเปญนี้ได้ไหม (ไม่ดูสถานะ) — ประเภทตาม role + project_admin ต้องเป็นโครงการที่ดูแล */
export function canManage(u: SessionUser, c: { kind: CampaignKind; ownerProjectCode: string | null }) {
  if (!KINDS_BY_ROLE[u.role].includes(c.kind)) return false;
  if (u.projectCodes !== null) return c.ownerProjectCode !== null && u.projectCodes.includes(c.ownerProjectCode);
  return true;
}

/** เงื่อนไขแคมเปญที่ผู้ใช้เห็น: project_admin = PR ของโครงการตัวเอง + แคมเปญที่ลงโครงการตัวเอง · role อื่นเห็นทั้งหมด */
function visibleTo(u: SessionUser) {
  if (u.projectCodes === null) return undefined;
  if (!u.projectCodes.length) return eq(s.campaigns.id, "00000000-0000-0000-0000-000000000000");
  const targeted = getDb()
    .select({ id: s.campaignTargets.campaignId })
    .from(s.campaignTargets)
    .where(inArray(s.campaignTargets.projectCode, u.projectCodes));
  return or(inArray(s.campaigns.ownerProjectCode, u.projectCodes), inArray(s.campaigns.id, targeted));
}

export type CampaignListItem = {
  id: string;
  name: string;
  kind: CampaignKind;
  status: CampaignStatus;
  ownerProjectCode: string | null;
  advertiserName: string | null;
  categoryCode: string | null;
  startDate: string;
  endDate: string | null;
  canEdit: boolean;
};

export async function listCampaigns(u: SessionUser, db: Db = getDb()): Promise<CampaignListItem[]> {
  const rows = await db
    .select({ c: s.campaigns, advertiserName: s.advertisers.name })
    .from(s.campaigns)
    .leftJoin(s.advertisers, eq(s.advertisers.id, s.campaigns.advertiserId))
    .where(visibleTo(u))
    .orderBy(desc(s.campaigns.createdAt))
    .limit(500);
  return rows.map(({ c, advertiserName }) => {
    const v = rowToInput(c);
    return {
      id: c.id,
      name: c.name,
      kind: c.kind,
      status: c.status,
      ownerProjectCode: c.ownerProjectCode,
      advertiserName,
      categoryCode: c.categoryCode,
      startDate: v.startDate,
      endDate: v.endDate,
      canEdit: canManage(u, c) && EDITABLE_STATUSES.includes(c.status),
    };
  });
}

/** แคมเปญที่ผู้ใช้เห็นได้ · null = ไม่มี/ไม่มีสิทธิ์เห็น */
export async function getCampaign(u: SessionUser, id: string, db: Db = getDb()) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [c] = await db.select().from(s.campaigns).where(and(eq(s.campaigns.id, id), visibleTo(u))).limit(1);
  return c ?? null;
}

/** ตัวเลือกในฟอร์ม: โครงการ / ผู้ลงโฆษณา / หมวด ที่ผู้ใช้เลือกได้ */
export async function campaignFormOptions(u: SessionUser, db: Db = getDb()) {
  const [projects, advertisers, categories] = await Promise.all([
    db
      .select({ code: s.projectRefs.projectCode, name: s.projectRefs.name })
      .from(s.projectRefs)
      .where(and(eq(s.projectRefs.active, true), u.projectCodes === null ? undefined : inArray(s.projectRefs.projectCode, u.projectCodes.length ? u.projectCodes : [""]))),
    // ตัวเลือกผู้ลงโฆษณาของแคมเปญโฆษณา = ผู้ลงโฆษณาทั่วไปเท่านั้น (ไม่รวมของโครงการ/EVT)
    db
      .select({ id: s.advertisers.id, name: s.advertisers.name })
      .from(s.advertisers)
      .where(and(eq(s.advertisers.active, true), isNull(s.advertisers.projectCode), eq(s.advertisers.isEvt, false))),
    db.select({ code: s.categories.code, name: s.categories.nameTh }).from(s.categories),
  ]);
  return { kinds: KINDS_BY_ROLE[u.role], projects, advertisers, categories };
}
