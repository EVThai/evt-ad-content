// ผู้ลงโฆษณา = เจ้าของสื่อและแคมเปญ (AD-124)
// - ทั่วไป (projectCode null, isEvt false): ผู้ลงโฆษณาเชิงพาณิชย์ — ใช้กับแคมเปญโฆษณา (network_ad)
// - ของโครงการ (projectCode): สร้างอัตโนมัติตอน sync โครงการ — ใช้กับคอนเทนต์โครงการ (project_pr)
// - EVT (isEvt): ใช้กับประกาศระบบ (system)
// project_admin เห็นเฉพาะผู้ลงโฆษณาของโครงการที่ดูแล · role อื่นเห็นทั้งหมด
import { and, asc, eq, inArray, isNull, type SQL } from "drizzle-orm";
import { getDb, schema, type Db } from "@evt/ad-db";
import type { SessionUser } from "./auth";

const s = schema;
type Tx = Pick<Db, "select" | "insert" | "update">;
export type AdvertiserRow = typeof s.advertisers.$inferSelect;

export const EVT_ADVERTISER_NAME = "EVT";

/** เงื่อนไขผู้ลงโฆษณาที่ผู้ใช้เห็น */
export function advertiserScope(u: SessionUser): SQL | undefined {
  if (u.projectCodes === null) return undefined;
  return u.projectCodes.length ? inArray(s.advertisers.projectCode, u.projectCodes) : eq(s.advertisers.id, "00000000-0000-0000-0000-000000000000");
}

export const canAccessAdvertiser = (u: SessionUser, a: Pick<AdvertiserRow, "projectCode">) =>
  u.projectCodes === null || (a.projectCode !== null && u.projectCodes.includes(a.projectCode));

/** แก้ชื่อ/เปิดปิดได้เฉพาะผู้ลงโฆษณาทั่วไป — ของโครงการตามชื่อโครงการ, EVT คงที่ */
export const isGeneralAdvertiser = (a: Pick<AdvertiserRow, "projectCode" | "isEvt">) => a.projectCode === null && !a.isEvt;

export type AdvertiserListItem = { id: string; name: string; active: boolean; projectCode: string | null; isEvt: boolean; media: number };

export async function listAdvertisers(u: SessionUser, db: Db = getDb()): Promise<AdvertiserListItem[]> {
  const rows = await db
    .select()
    .from(s.advertisers)
    .where(advertiserScope(u))
    .orderBy(asc(s.advertisers.isEvt), asc(s.advertisers.projectCode), asc(s.advertisers.name));
  if (!rows.length) return [];
  const counts = await db
    .select({ id: s.mediaAssets.advertiserId })
    .from(s.mediaAssets)
    .where(and(inArray(s.mediaAssets.advertiserId, rows.map((r) => r.id)), isNull(s.mediaAssets.deletedAt)));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    active: r.active,
    projectCode: r.projectCode,
    isEvt: r.isEvt,
    media: counts.filter((c) => c.id === r.id).length,
  }));
}

/** ผู้ลงโฆษณาที่ผู้ใช้เห็นได้ · null = ไม่มี/ไม่มีสิทธิ์ */
export async function getAdvertiser(u: SessionUser, id: string, db: Db = getDb()) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [a] = await db.select().from(s.advertisers).where(eq(s.advertisers.id, id)).limit(1);
  return a && canAccessAdvertiser(u, a) ? a : null;
}

/** ผู้ลงโฆษณาของโครงการ — มีแล้วอัปเดตชื่อตามโครงการ ไม่มีสร้างใหม่ */
export async function ensureProjectAdvertiser(db: Tx, projectCode: string, name: string) {
  const [a] = await db
    .insert(s.advertisers)
    .values({ name, projectCode })
    .onConflictDoUpdate({ target: s.advertisers.projectCode, set: { name } })
    .returning();
  return a;
}

/** ผู้ลงโฆษณา EVT (ประกาศระบบ) — สร้างครั้งแรกที่ต้องใช้ */
export async function ensureEvtAdvertiser(db: Tx) {
  const [found] = await db.select().from(s.advertisers).where(eq(s.advertisers.isEvt, true)).limit(1);
  if (found) return found;
  const [a] = await db.insert(s.advertisers).values({ name: EVT_ADVERTISER_NAME, isEvt: true }).returning();
  return a;
}
