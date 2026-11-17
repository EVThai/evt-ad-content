// งานเบื้องหลัง — เรียกผ่าน /api/cron/<job> (Vercel Cron หรือ pg_cron + pg_net)
import { inArray, notInArray, sql } from "drizzle-orm";
import { getDb, schema as s } from "@evt/ad-db";
import { stationApi } from "./station-api";

/** sync โครงการ/สาย/ป้าย จาก Station API — ไม่ลบแถว แค่ mark active=false เมื่อหายไป */
export async function syncRefs() {
  const db = getDb();
  const projects = await stationApi.projects();
  const now = new Date();
  const detail: Record<string, { routes: number; stops: number }> = {};

  // ดึงทุกโครงการก่อน — ถ้า API ล่มกลางทาง จะไม่เขียนอะไรเลย
  const perProject = await Promise.all(projects.map(async (p) => ({ p, routes: await stationApi.routeStops(p.project_code) })));

  await db.transaction(async (tx) => {
    const codes = projects.map((p) => p.project_code);
    for (const p of projects) {
      await tx
        .insert(s.projectRefs)
        .values({ projectCode: p.project_code, name: p.project_name, active: true, syncedAt: now })
        .onConflictDoUpdate({ target: s.projectRefs.projectCode, set: { name: p.project_name, active: true, syncedAt: now } });
    }
    if (codes.length) await tx.update(s.projectRefs).set({ active: false }).where(notInArray(s.projectRefs.projectCode, codes));

    const seenRoutes: number[] = [];
    const seenStops: number[] = [];
    for (const { p, routes } of perProject) {
      const stopIds = new Set<number>();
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
          if (stopIds.has(st.stop_id)) continue;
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
        const rows = routes.flatMap((r) => r.stops.map((st) => ({ routeId: r.route_id, stopId: st.stop_id, sequence: st.sequence })));
        if (rows.length) await tx.insert(s.routeStopRefs).values(rows).onConflictDoNothing();
      }
      detail[p.project_code] = { routes: routes.length, stops: stopIds.size };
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
    where started_at >= ((now() at time zone 'Asia/Bangkok')::date - 2) at time zone 'Asia/Bangkok'
    group by 1, 2, 3
    on conflict (day, device_id, creative_id) do update
      set plays = excluded.plays, completed_plays = excluded.completed_plays, total_ms = excluded.total_ms`);
  return { rows: res.rowCount ?? 0 };
}

/** ลบ log ดิบที่สรุปแล้วและเก่ากว่า 90 วัน + session หมดอายุ */
export async function purge() {
  const db = getDb();
  const logs = await db.execute(sql`delete from play_logs where started_at < now() - interval '90 days'`);
  const sessions = await db.execute(sql`delete from sessions where expires_at < now()`);
  return { playLogs: logs.rowCount ?? 0, sessions: sessions.rowCount ?? 0 };
}

export const JOBS = { "sync-refs": syncRefs, "rollup-plays": rollupPlays, purge } as const;
export type JobName = keyof typeof JOBS;
