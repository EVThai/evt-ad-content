// งานเบื้องหลัง — เรียกผ่าน /api/cron/<job> (Vercel Cron หรือ pg_cron + pg_net)
import { and, eq, inArray, isNull, lt, notInArray, or, sql } from "drizzle-orm";
import { getDb, schema as s } from "@evt/ad-db";
import { ensureProjectAdvertiser } from "./advertisers";
import { purgeAuditLogs } from "./audit";
import { purgeBattery, rollupBattery } from "./battery";
import { purgeLocations, thinLocations } from "./location";
import { mediaInUse } from "./manifest";
import { PLAY_LOG_MAX_AGE_DAYS, PLAY_LOG_RETENTION_DAYS } from "./play-retention";
import { storage } from "./r2";
import { stationApi } from "./station-api";

/** sync โครงการ/สาย/ป้าย จาก Station API — ไม่ลบแถว แค่ mark active=false เมื่อหายไป */
export async function syncRefs() {
  const db = getDb();
  const projects = await stationApi.projects();
  const now = new Date();
  const detail: Record<string, { routes: number; stops: number; skippedNoLocation: number }> = {};

  // ดึงทุกโครงการก่อน — ถ้า API ล่มกลางทาง จะไม่เขียนอะไรเลย
  const perProject = await Promise.all(projects.map(async (p) => ({ p, routes: await stationApi.routeStops(p.project_code) })));

  await db.transaction(async (tx) => {
    const codes = projects.map((p) => p.project_code);
    for (const p of projects) {
      await tx
        .insert(s.projectRefs)
        .values({ projectCode: p.project_code, name: p.project_name, active: true, syncedAt: now })
        .onConflictDoUpdate({ target: s.projectRefs.projectCode, set: { name: p.project_name, active: true, syncedAt: now } });
      // ผู้ลงโฆษณาของโครงการ (เจ้าของสื่อ/คอนเทนต์โครงการ — AD-124)
      await ensureProjectAdvertiser(tx, p.project_code, p.project_name);
    }
    if (codes.length) await tx.update(s.projectRefs).set({ active: false }).where(notInArray(s.projectRefs.projectCode, codes));

    const seenRoutes: number[] = [];
    const seenStops: number[] = [];
    for (const { p, routes } of perProject) {
      const stopIds = new Set<number>();
      const noLocation = new Set<number>();
      for (const r of routes) {
        seenRoutes.push(r.route_id);
        await tx
          .insert(s.routeRefs)
          .values({ routeId: r.route_id, projectCode: p.project_code, name: r.route_name, color: r.route_color ?? null, active: true, syncedAt: now })
          .onConflictDoUpdate({
            target: s.routeRefs.routeId,
            set: { projectCode: p.project_code, name: r.route_name, color: r.route_color ?? null, active: true, syncedAt: now },
          });
        for (const st of r.stops) {
          if (stopIds.has(st.stop_id) || noLocation.has(st.stop_id)) continue;
          // ป้ายที่ยังไม่มีพิกัดใน fleet — ข้าม (stop_refs ต้องมีพิกัดไว้ทำ geofence) รอบหน้ามีพิกัดแล้วจะเข้ามาเอง
          if (!st.location) {
            noLocation.add(st.stop_id);
            continue;
          }
          stopIds.add(st.stop_id);
          seenStops.push(st.stop_id);
          const [lon, lat] = st.location.coordinates;
          const v = { projectCode: p.project_code, nameTh: st.display_name_th ?? st.stop_name, nameEn: st.display_name_en ?? null, lon, lat, active: true, syncedAt: now };
          await tx.insert(s.stopRefs).values({ stopId: st.stop_id, ...v }).onConflictDoUpdate({ target: s.stopRefs.stopId, set: v });
        }
      }
      const routeIds = routes.map((r) => r.route_id);
      if (routeIds.length) {
        await tx.delete(s.routeStopRefs).where(inArray(s.routeStopRefs.routeId, routeIds));
        const rows = routes.flatMap((r) =>
          r.stops.filter((st) => stopIds.has(st.stop_id)).map((st) => ({ routeId: r.route_id, stopId: st.stop_id, sequence: st.sequence })),
        );
        if (rows.length) await tx.insert(s.routeStopRefs).values(rows).onConflictDoNothing();
      }
      detail[p.project_code] = { routes: routes.length, stops: stopIds.size, skippedNoLocation: noLocation.size };
    }
    if (seenRoutes.length) await tx.update(s.routeRefs).set({ active: false }).where(notInArray(s.routeRefs.routeId, seenRoutes));
    if (seenStops.length) await tx.update(s.stopRefs).set({ active: false }).where(notInArray(s.stopRefs.stopId, seenStops));
  });
  return { projects: projects.length, detail };
}

/** สรุป play_logs → play_daily (วันตามเวลาไทย) ย้อนหลัง 2 วัน — log ที่ส่งช้า (อุปกรณ์ออฟไลน์) ยังถูกนับ */
export async function rollupPlays() {
  const res = await getDb().execute(sql`
    insert into play_daily (day, device_id, creative_id, plays, completed_plays, total_ms)
    select (started_at at time zone 'Asia/Bangkok')::date, device_id, creative_id,
           count(*), count(*) filter (where completed), sum(played_ms)
    from play_logs
    where started_at >= ((now() at time zone 'Asia/Bangkok')::date - 2)::timestamp at time zone 'Asia/Bangkok'
    group by 1, 2, 3
    on conflict (day, device_id, creative_id) do update
      set plays = excluded.plays, completed_plays = excluded.completed_plays, total_ms = excluded.total_ms`);
  // แอป StationAnnouncer (AD-163): สรุปใหม่ทั้งวันของทุกวันในช่วงที่แอปส่ง log ย้อนหลังได้ (PLAY_LOG_MAX_AGE_DAYS + 1 วันเผื่อขอบวัน)
  // — แอปออฟไลน์หลายวันแล้วส่งทีหลังก็ยังถูกนับ · ช่วงนี้สั้นกว่าระยะเก็บ log ดิบ วันที่สรุปจึงมี log ครบเสมอ · ใช้ index started_at
  const app = await getDb().execute(sql`
    insert into app_play_daily (day, install_id, creative_id, project_code, plays, completed_plays, total_ms)
    select (started_at at time zone 'Asia/Bangkok')::date, install_id, creative_id, project_code,
           count(*), count(*) filter (where completed), sum(played_ms)
    from app_play_logs
    where started_at >= ((now() at time zone 'Asia/Bangkok')::date - ${PLAY_LOG_MAX_AGE_DAYS + 1}::int)::timestamp at time zone 'Asia/Bangkok'
    group by 1, 2, 3, 4
    on conflict (day, install_id, creative_id, project_code) do update
      set plays = excluded.plays, completed_plays = excluded.completed_plays, total_ms = excluded.total_ms`);
  // สรุปแบตรายวัน (AD-170) — รันในงานเดียวกันทุกชั่วโมง ไม่ต้องตั้ง cron เพิ่ม
  const batteryRows = await rollupBattery();
  // thin พิกัดที่เก่ากว่า 24 ชม. เหลือ 1 จุด/30 วินาที (AD-179) — ช่วง 24–48 ชม. ที่แล้ว รอบที่พลาดไปยังถูกเก็บตก
  const locationThinned = await thinLocations(getDb(), "recent");
  return { rows: res.rowCount ?? 0, appRows: app.rowCount ?? 0, batteryRows, locationThinned };
}

/** ลบ log ดิบที่สรุปแล้วและเก่ากว่า PLAY_LOG_RETENTION_DAYS + session หมดอายุ + audit log หมดอายุ (AUDIT_RETENTION_DAYS) */
export async function purge() {
  const db = getDb();
  // log ดิบเก็บสั้น (AD-167, Supabase Free) — ยอดอยู่ในสรุปรายวันแล้ว
  const keep = sql`now() - make_interval(days => ${PLAY_LOG_RETENTION_DAYS}::int)`;
  const logs = await db.execute(sql`delete from play_logs where started_at < ${keep}`);
  const appLogs = await db.execute(sql`delete from app_play_logs where started_at < ${keep}`);
  const batteryLogs = await purgeBattery(db);
  const locationLogs = await purgeLocations(db);
  // thin ทั้งช่วงที่เหลือ (เก่ากว่า 24 ชม.) — เก็บตกจุดที่แอปส่งค้างมาทีหลัง (AD-179)
  const locationThinned = await thinLocations(db, "all");
  const sessions = await db.execute(sql`delete from sessions where expires_at < now()`);
  const auditLogs = await purgeAuditLogs(db);
  return { playLogs: logs.rowCount ?? 0, appPlayLogs: appLogs.rowCount ?? 0, batteryLogs, locationLogs, locationThinned, sessions: sessions.rowCount ?? 0, auditLogs };
}

/** ลบ object ใน R2 ที่ไม่ใช้แล้ว (AD-403) — แถว media_assets ยังอยู่ แค่บันทึก purged_at
 * - สื่อที่ผู้ใช้ลบ (soft) เกิน MEDIA_DELETE_GRACE_DAYS วัน — เผื่อกู้คืนด้วยมือ
 * - อัปโหลดค้าง (ไม่เคย complete) เกิน 1 วัน — ทำเครื่องหมายลบไปด้วย
 * ข้ามสื่อที่ยังมีแคมเปญใช้อยู่ (ไม่ควรเกิด แต่กันไว้) หรือเป็นไฟล์ของเพลงที่ยังไม่ลบ (AD-177, ผ่าน mediaInUse) · ทำทีละ MEDIA_PURGE_BATCH แถว ที่เหลือรอรอบถัดไป */
export const MEDIA_DELETE_GRACE_DAYS = 7;
const MEDIA_PURGE_BATCH = 200;

export async function purgeMedia() {
  const db = getDb();
  const now = new Date();
  const graceCutoff = new Date(now.getTime() - MEDIA_DELETE_GRACE_DAYS * 86400e3);
  const abandonedCutoff = new Date(now.getTime() - 86400e3);
  const rows = await db
    .select({ id: s.mediaAssets.id, key: s.mediaAssets.r2Key, deletedAt: s.mediaAssets.deletedAt })
    .from(s.mediaAssets)
    .where(
      and(
        isNull(s.mediaAssets.purgedAt),
        or(
          lt(s.mediaAssets.deletedAt, graceCutoff),
          and(isNull(s.mediaAssets.deletedAt), isNull(s.mediaAssets.sha256), lt(s.mediaAssets.createdAt, abandonedCutoff)),
        ),
      ),
    )
    .limit(MEDIA_PURGE_BATCH);

  let purged = 0;
  let skippedInUse = 0;
  for (const m of rows) {
    if (await mediaInUse(db, m.id)) {
      skippedInUse++;
      continue;
    }
    await storage.deleteObject(m.key);
    await db.update(s.mediaAssets).set({ purgedAt: now, deletedAt: m.deletedAt ?? now }).where(eq(s.mediaAssets.id, m.id));
    purged++;
  }
  return { purged, skippedInUse, more: rows.length === MEDIA_PURGE_BATCH };
}

export const JOBS = { "sync-refs": syncRefs, "rollup-plays": rollupPlays, purge, "purge-media": purgeMedia } as const;
export type JobName = keyof typeof JOBS;
