// โครงการ (สำเนาจาก evt-fleet-mangement — ห้ามแก้ชื่อ/สาย/ป้ายที่นี่) + การตั้งค่าที่ระบบนี้เป็นเจ้าของ
// ใช้ทั้ง API (/api/admin/projects) และหน้า /projects
import { and, asc, count, eq, inArray, max } from "drizzle-orm";
import { getDb, schema, type Db } from "@evt/ad-db";
import type { SessionUser } from "./auth";

const s = schema;

/** ค่าเริ่มต้นเมื่อโครงการยังไม่มีแถวใน project_settings — ต้องตรงกับ default ใน schema */
export const DEFAULT_PROJECT_SETTINGS = { requireAdApproval: true, prSharePercent: 30 } as const;

export type ProjectSummary = {
  code: string;
  name: string;
  active: boolean;
  requireAdApproval: boolean;
  prSharePercent: number;
  blockedCategories: string[];
  routes: number;
  stops: number;
  devices: number;
  /** ดึงจากระบบโครงการเดินรถครั้งล่าสุด (ISO) */
  syncedAt: string;
  /** username (EVT Staff Portal) ของผู้ดูแลโครงการนี้ — มีผลเมื่อบัญชีนั้นได้บทบาทผู้ดูแลโครงการจาก evt-office */
  admins: string[];
  /** ออก key แอป StationAnnouncer (โฆษณา) ล่าสุดเมื่อ (ISO) · null = ยังไม่เคยออก */
  stationKeyIssuedAt: string | null;
};

/** โครงการที่ผู้ใช้เห็น — project_admin เห็นเฉพาะที่ดูแล */
export async function listProjects(user: SessionUser, db: Db = getDb()): Promise<ProjectSummary[]> {
  const scope = user.projectCodes === null ? undefined : inArray(s.projectRefs.projectCode, user.projectCodes);
  if (user.projectCodes !== null && user.projectCodes.length === 0) return [];
  const rows = await db
    .select({ ref: s.projectRefs, settings: s.projectSettings })
    .from(s.projectRefs)
    .leftJoin(s.projectSettings, eq(s.projectSettings.projectCode, s.projectRefs.projectCode))
    .where(scope)
    .orderBy(asc(s.projectRefs.name));
  if (!rows.length) return [];
  const codes = rows.map((r) => r.ref.projectCode);
  const countBy = async (table: typeof s.routeRefs | typeof s.stopRefs | typeof s.devices) =>
    new Map(
      (
        await db
          .select({ code: table.projectCode, n: count() })
          .from(table)
          .where(and(inArray(table.projectCode, codes), eq(table.active, true)))
          .groupBy(table.projectCode)
      ).map((r) => [r.code, r.n]),
    );
  const [routes, stops, devices, blocks, admins] = await Promise.all([
    countBy(s.routeRefs),
    countBy(s.stopRefs),
    countBy(s.devices),
    db.select().from(s.projectCategoryBlocks).where(inArray(s.projectCategoryBlocks.projectCode, codes)),
    db
      .select({ code: s.userProjects.projectCode, username: s.users.evtUsername })
      .from(s.userProjects)
      .innerJoin(s.users, eq(s.users.id, s.userProjects.userId))
      .where(inArray(s.userProjects.projectCode, codes)),
  ]);
  return rows.map(({ ref, settings }) => ({
    code: ref.projectCode,
    name: ref.name,
    active: ref.active,
    requireAdApproval: settings?.requireAdApproval ?? DEFAULT_PROJECT_SETTINGS.requireAdApproval,
    prSharePercent: settings?.prSharePercent ?? DEFAULT_PROJECT_SETTINGS.prSharePercent,
    blockedCategories: blocks.filter((b) => b.projectCode === ref.projectCode).map((b) => b.categoryCode).sort(),
    routes: routes.get(ref.projectCode) ?? 0,
    stops: stops.get(ref.projectCode) ?? 0,
    devices: devices.get(ref.projectCode) ?? 0,
    syncedAt: ref.syncedAt.toISOString(),
    admins: admins
      .filter((a) => a.code === ref.projectCode && a.username)
      .map((a) => a.username!)
      .sort(),
    stationKeyIssuedAt: settings?.stationKeyIssuedAt?.toISOString() ?? null,
  }));
}

export async function listCategories(db: Db = getDb()) {
  return db.select().from(s.categories).orderBy(asc(s.categories.code));
}

/** เวลาที่ sync จากระบบโครงการเดินรถล่าสุด (ทุกโครงการ) · null = ยังไม่เคย */
export async function lastProjectSync(db: Db = getDb()) {
  const [r] = await db.select({ at: max(s.projectRefs.syncedAt) }).from(s.projectRefs);
  return r?.at ?? null;
}
