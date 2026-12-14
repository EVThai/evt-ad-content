// พิกัดดิบจากแอป StationAnnouncer (AD-175) — แอปเก็บทุก ~30 วินาทีขณะเปิดเส้นทาง แล้วส่งเป็นชุดพร้อมรอบถามสถานะ
// เก็บสั้น LOCATION_LOG_RETENTION_DAYS วัน · ตำแหน่งล่าสุดอยู่ที่ app_installs · หน่วย: องศา WGS84, เมตร, km/h, องศาทิศ
// Ahanthrik ยืนยันให้เก็บพิกัดดิบได้ 2026-12-14 (เดิม PDPA ของโปรเจกต์ห้าม) — ไม่ส่งพิกัดออกนอกระบบเอง
import { and, asc, eq, gte, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema, type Db } from "@evt/ad-db";

/** พิกัดดิบเก็บกี่วัน — 20 คัน × 16 ชม. × 120 จุด/ชม. ≈ 38k แถว/วัน ≈ 7 MB/วัน → 7 วัน ≈ 50 MB (Supabase Free) */
export const LOCATION_LOG_RETENTION_DAYS = 7;
/** จุดที่เก่ากว่านี้ (เครื่องเก็บค้างไว้นาน) ไม่รับ — เท่ากับระยะเก็บ */
const MAX_AGE_MS = LOCATION_LOG_RETENTION_DAYS * 86400e3;
/** นาฬิกาเครื่องล้ำอนาคตเกินนี้ไม่รับ */
const MAX_FUTURE_MS = 10 * 60e3;
/** ช่วงดูย้อนหลัง/ส่งออก (วัน) */
export const LOCATION_PERIODS = [1, 7] as const;

export const locationBatchSchema = z.object({
  points: z
    .array(
      z.object({
        at: z.iso.datetime({ offset: true }),
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
        accuracy_m: z.number().nonnegative().max(100_000).nullable().optional(),
        speed_kmh: z.number().nonnegative().max(400).nullable().optional(),
        bearing: z.number().min(0).max(360).nullable().optional(),
        route_id: z.number().int().positive().nullable().optional(),
      }),
    )
    .min(1)
    .max(500),
});
export type LocationPoint = z.infer<typeof locationBatchSchema>["points"][number];

/** บันทึกชุดพิกัด — ซ้ำ (เครื่องเดิม เวลาเดิม) ข้าม · เก่า/ล้ำอนาคต ไม่รับ · อัปเดตตำแหน่งล่าสุดถ้าใหม่กว่าเดิม */
export async function saveLocations(db: Db, install: { id: string; locationAt: Date | null }, points: LocationPoint[], now = Date.now()) {
  let rejected = 0;
  const values: (typeof schema.appLocationLogs.$inferInsert)[] = [];
  for (const p of points) {
    const at = new Date(p.at);
    const age = now - at.getTime();
    if (age > MAX_AGE_MS || age < -MAX_FUTURE_MS || (p.lat === 0 && p.lng === 0)) {
      rejected++;
      continue;
    }
    values.push({
      appInstallId: install.id,
      at,
      lat: p.lat,
      lng: p.lng,
      accuracyM: p.accuracy_m ?? null,
      speedKmh: p.speed_kmh ?? null,
      bearing: p.bearing ?? null,
      routeId: p.route_id ?? null,
    });
  }
  if (values.length) {
    await db.insert(schema.appLocationLogs).values(values).onConflictDoNothing();
    const latest = values.reduce((a, b) => (b.at! > a.at! ? b : a));
    if (!install.locationAt || latest.at! > install.locationAt)
      await db
        .update(schema.appInstalls)
        .set({ locationLat: latest.lat, locationLng: latest.lng, locationAccuracyM: latest.accuracyM, locationAt: latest.at })
        .where(eq(schema.appInstalls.id, install.id));
  }
  return { accepted: values.length, rejected };
}

export async function purgeLocations(db: Db = getDb()) {
  const r = await db.execute(sql`delete from app_location_logs where at < now() - make_interval(days => ${LOCATION_LOG_RETENTION_DAYS}::int)`);
  return r.rowCount ?? 0;
}

export const locationDays = (v: string | undefined) => ((LOCATION_PERIODS as readonly number[]).includes(Number(v)) ? Number(v) : 1);

/** เส้นทางที่วิ่งของเครื่องเดียวย้อนหลัง N วัน (เรียงตามเวลา) */
export async function locationTrack(appInstallId: string, days: number, db: Db = getDb()) {
  const l = schema.appLocationLogs;
  return db
    .select({ at: l.at, lat: l.lat, lng: l.lng, accuracyM: l.accuracyM, speedKmh: l.speedKmh, bearing: l.bearing, routeId: l.routeId })
    .from(l)
    .where(and(eq(l.appInstallId, appInstallId), gte(l.at, new Date(Date.now() - days * 86400e3))))
    .orderBy(asc(l.at));
}

/** CSV พิกัดของเครื่อง — เวลาไทย · UTF-8 + BOM */
export function locationCsv(rows: Awaited<ReturnType<typeof locationTrack>>) {
  const bkk = (d: Date) => new Date(d.getTime() + 7 * 3600e3).toISOString().replace("T", " ").slice(0, 19);
  const n = (v: number | null, dp: number) => (v === null ? "" : v.toFixed(dp));
  const header = ["เวลา (ไทย)", "ละติจูด", "ลองจิจูด", "ความแม่นยำ (ม.)", "ความเร็ว (กม./ชม.)", "ทิศ (องศา)", "เส้นทาง"];
  const lines = rows.map((r) => [bkk(r.at), r.lat.toFixed(6), r.lng.toFixed(6), n(r.accuracyM, 0), n(r.speedKmh, 1), n(r.bearing, 0), r.routeId ?? ""].join(","));
  return `﻿${[header.join(","), ...lines].join("\r\n")}\r\n`;
}
