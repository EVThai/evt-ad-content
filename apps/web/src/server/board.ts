// ข้อมูลสำหรับจอป้ายสถานี (แอป StationBoard) — โครงการ สาย ป้าย และตำแหน่งล่าสุดของรถในโครงการ
// แอปเลือกโครงการ/ป้ายเอง แล้วคำนวณเวลาถึง/เวลาออกเองจากพิกัดรถกับลำดับป้าย (StationBoard docs/API.md)
// พิกัดมาจากแอป StationAnnouncer บนรถ (AD-175) · ส่งเฉพาะเลขรถ — ไม่ส่งทะเบียน/ชื่อคนขับ/รหัสเครื่อง
import { and, asc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { getDb, schema, type Db } from "@evt/ad-db";

/** รถที่ส่งพิกัดล่าสุดเก่ากว่านี้ ไม่นับว่ากำลังวิ่ง (แอปส่งทุก ~30 วินาที) */
export const BOARD_FRESH_SEC = 180;
/** หน้าแผนที่ตำแหน่งรถของโครงการ (จอแสดงเป็น QR) */
export const trackerUrl = (code: string) => `https://tracker.evthai.dev/project/${encodeURIComponent(code)}`;

/** โครงการที่มีสายใช้งาน (อย่างน้อย 2 ป้าย) — หน้าเลือกโครงการของจอ */
export async function boardProjects(db: Db = getDb()) {
  const rows = await db.execute<{ code: string; name: string }>(sql`
    select p.project_code as code, p.name
    from project_refs p
    where p.active and exists (
      select 1 from route_refs r
      where r.project_code = p.project_code and r.active
        and (select count(*) from route_stop_refs rs join stop_refs s using (stop_id) where rs.route_id = r.route_id and s.active) >= 2)
    order by p.name`);
  return rows.rows.map((r) => ({ code: r.code, name: r.name }));
}

/** สายของโครงการ (ป้ายเรียงตามลำดับวิ่ง — วนกลับต้นทาง = ป้ายแรกซ้ำท้าย) และป้ายพร้อมพิกัด · null = ไม่มีโครงการนี้ */
export async function boardProject(code: string, db: Db = getDb()) {
  const [project] = await db
    .select({ code: schema.projectRefs.projectCode, name: schema.projectRefs.name })
    .from(schema.projectRefs)
    .where(and(eq(schema.projectRefs.projectCode, code), eq(schema.projectRefs.active, true)));
  if (!project) return null;
  const routes = await db
    .select({ id: schema.routeRefs.routeId, name: schema.routeRefs.name, color: schema.routeRefs.color })
    .from(schema.routeRefs)
    .where(and(eq(schema.routeRefs.projectCode, code), eq(schema.routeRefs.active, true)))
    .orderBy(asc(schema.routeRefs.routeId));
  const stops = await db
    .select({ id: schema.stopRefs.stopId, th: schema.stopRefs.nameTh, en: schema.stopRefs.nameEn, lat: schema.stopRefs.lat, lon: schema.stopRefs.lon })
    .from(schema.stopRefs)
    .where(and(eq(schema.stopRefs.projectCode, code), eq(schema.stopRefs.active, true)));
  const active = new Set(stops.map((s) => s.id));
  const seq = routes.length
    ? await db
        .select({ routeId: schema.routeStopRefs.routeId, stopId: schema.routeStopRefs.stopId })
        .from(schema.routeStopRefs)
        .where(inArray(schema.routeStopRefs.routeId, routes.map((r) => r.id)))
        .orderBy(asc(schema.routeStopRefs.routeId), asc(schema.routeStopRefs.sequence))
    : [];
  const withStops = routes
    .map((r) => ({ ...r, stops: seq.filter((x) => x.routeId === r.id && active.has(x.stopId)).map((x) => x.stopId) }))
    .filter((r) => r.stops.length >= 2);
  const used = new Set(withStops.flatMap((r) => r.stops));
  return {
    code: project.code,
    name: project.name,
    tracker_url: trackerUrl(project.code),
    routes: withStops,
    stops: stops.filter((s) => used.has(s.id)).sort((a, b) => a.id - b.id),
  };
}

/** เลขรถที่ผู้โดยสารเห็น: ตัวเลขชุดแรกของชื่อที่ผู้ดูแลตั้ง ("รถ 12 สาย 1" → "12") — ไม่ใช้ทะเบียน */
export const busNumber = (label: string | null) => label?.match(/\d+/)?.[0] ?? null;

/**
 * ตำแหน่งล่าสุดของรถในโครงการที่กำลังเปิดเส้นทางอยู่ — ไม่รวมเครื่องที่ปิดใช้ งดให้บริการ หรือพิกัดเก่ากว่า BOARD_FRESH_SEC
 * ความเร็ว/ทิศจากจุดล่าสุดใน app_location_logs (ใช้แยกขาไป/ขากลับที่ใช้ถนนเดียวกัน)
 */
export async function boardBuses(code: string, db: Db = getDb(), now = new Date()) {
  const i = schema.appInstalls;
  const since = new Date(now.getTime() - BOARD_FRESH_SEC * 1000);
  const rows = await db
    .select({
      label: i.label,
      routeId: i.currentRouteId,
      lat: i.locationLat,
      lng: i.locationLng,
      accuracyM: i.locationAccuracyM,
      at: i.locationAt,
      speedKmh: sql<number | null>`(select l.speed_kmh from app_location_logs l where l.app_install_id = ${i.id} order by l.at desc limit 1)`,
      bearing: sql<number | null>`(select l.bearing from app_location_logs l where l.app_install_id = ${i.id} order by l.at desc limit 1)`,
    })
    .from(i)
    .innerJoin(schema.routeRefs, and(eq(schema.routeRefs.routeId, i.currentRouteId), eq(schema.routeRefs.active, true)))
    .where(
      and(
        eq(schema.routeRefs.projectCode, code),
        sql`coalesce(${i.assignedProjectCode}, ${i.projectCode}) = ${code}`,
        isNull(i.disabledAt),
        eq(i.outOfService, false),
        gt(i.locationAt, since),
      ),
    )
    .orderBy(asc(i.currentRouteId), asc(i.label));
  return rows
    .filter((r) => r.lat != null && r.lng != null && r.at)
    .map((r) => ({
      bus_label: busNumber(r.label),
      route_id: r.routeId!,
      lat: r.lat!,
      lng: r.lng!,
      accuracy_m: r.accuracyM,
      speed_kmh: r.speedKmh == null ? null : Number(r.speedKmh),
      bearing: r.bearing == null ? null : Number(r.bearing),
      at: r.at!.toISOString(),
    }));
}
