// พิกัดดิบจากแอป StationAnnouncer (AD-175) — แอปเก็บทุก 1 วินาทีขณะเปิดเส้นทาง ส่งเป็นชุดทุก ~10 วินาที (AD-179 · เดิม 30 วินาที/3 นาที)
// ละเอียดทุกวินาทีเฉพาะ LOCATION_FULL_DETAIL_HOURS ชม.ล่าสุด เก่ากว่านั้นเหลือ 1 จุด/LOCATION_THIN_SECONDS วินาที/เครื่อง (thinLocations)
// เก็บสั้น LOCATION_LOG_RETENTION_DAYS วัน · ตำแหน่งล่าสุดอยู่ที่ app_installs · หน่วย: องศา WGS84, เมตร, km/h, องศาทิศ
// Ahanthrik ยืนยันให้เก็บพิกัดดิบได้ 2026-12-14 (เดิม PDPA ของโปรเจกต์ห้าม) — ไม่ส่งพิกัดออกนอกระบบเอง
import { and, asc, eq, gte, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema, type Db } from "@evt/ad-db";

/**
 * พิกัดดิบเก็บกี่วัน (AD-179 ประเมินที่ 21 คัน × 16 ชม./วัน · ~170 ไบต์/แถวรวม index):
 * - 24 ชม.ล่าสุด ทุก 1 วินาที: 21 × 16 × 3,600 ≈ 1.2M แถว ≈ 200 MB (ก่อนรอบ thin ถัดไปอาจค้างถึง ~25 ชม.)
 * - วันที่ 2–7 เหลือ 1 จุด/30 วินาที: 21 × 16 × 120 ≈ 40k แถว/วัน ≈ 7 MB/วัน → 6 วัน ≈ 42 MB
 * รวม ≈ 250 MB (Supabase Free 500 MB) · แถวที่ลบไปพื้นที่ถูกนำกลับมาใช้หลัง autovacuum (ไฟล์ไม่หดเอง)
 */
export const LOCATION_LOG_RETENTION_DAYS = 7;
/** เก็บละเอียดทุกจุดกี่ชั่วโมงล่าสุด */
export const LOCATION_FULL_DETAIL_HOURS = 24;
/** จุดที่เก่ากว่า LOCATION_FULL_DETAIL_HOURS เหลือจุดแรกของแต่ละช่วงกี่วินาที (ต่อเครื่อง · ช่วงนับจาก epoch) */
export const LOCATION_THIN_SECONDS = 30;
/** รอบทุกชั่วโมง thin ย้อนไปกี่ชั่วโมงก่อนขอบ 24 ชม. — รอบที่พลาดไปยังถูกเก็บตก · งาน purge รายวัน thin ทั้งช่วงที่เหลือ */
const LOCATION_THIN_LOOKBACK_HOURS = 24;
/** แผนที่หน้าเว็บ: 1 จุด/กี่วินาที ต่อช่วงที่ดู (วัน) — CSV ยังได้ทุกจุด */
export const LOCATION_MAP_STEP_SECONDS: Record<number, number> = { 1: 5, 7: 30 };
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

/** ปัดเวลาลงให้ตรงขอบช่วง LOCATION_THIN_SECONDS — ขอบช่วงที่ thin ตรงขอบ bucket เสมอ bucket จึงไม่ถูกตัดครึ่ง (ไม่เหลือ 2 จุดใน bucket เดียว) */
const alignThin = (t: SQL) => sql`to_timestamp(floor(extract(epoch from ${t}) / ${LOCATION_THIN_SECONDS}::int) * ${LOCATION_THIN_SECONDS}::int)`;

/**
 * thin พิกัดที่เก่ากว่า LOCATION_FULL_DETAIL_HOURS: ลบทุกแถวที่ไม่ใช่จุดแรกของ (เครื่อง, ช่วง LOCATION_THIN_SECONDS วินาทีนับจาก epoch)
 * - scope "recent" (งาน rollup-plays ทุกชั่วโมง): เฉพาะ LOCATION_THIN_LOOKBACK_HOURS ชม. ก่อนขอบ — ส่วนใหญ่ thin แล้ว เหลือใหม่ ~1 ชม.
 * - scope "all" (งาน purge รายวัน): ตั้งแต่ขอบระยะเก็บถึงขอบ 24 ชม. — เก็บตกจุดที่แอปส่งค้างมาทีหลังหรือรอบรายชั่วโมงหายไปนาน
 * ใช้ index (at) หาช่วง แล้วลบด้วย PK id · คืนจำนวนแถวที่ลบ
 */
export async function thinLocations(db: Db = getDb(), scope: "recent" | "all" = "recent") {
  const upper = alignThin(sql`now() - make_interval(hours => ${LOCATION_FULL_DETAIL_HOURS}::int)`);
  const lower =
    scope === "recent"
      ? alignThin(sql`now() - make_interval(hours => ${LOCATION_FULL_DETAIL_HOURS + LOCATION_THIN_LOOKBACK_HOURS}::int)`)
      : sql`now() - make_interval(days => ${LOCATION_LOG_RETENTION_DAYS + 1}::int)`;
  const r = await db.execute(sql`
    delete from app_location_logs l
    using (
      select id from (
        select id, row_number() over (
          partition by app_install_id, floor(extract(epoch from at) / ${LOCATION_THIN_SECONDS}::int)
          order by at, id) as n
        from app_location_logs
        where at >= ${lower} and at < ${upper}
      ) x where n > 1
    ) d
    where l.id = d.id`);
  return r.rowCount ?? 0;
}

export const locationDays = (v: string | undefined) => ((LOCATION_PERIODS as readonly number[]).includes(Number(v)) ? Number(v) : 1);

const trackCols = () => {
  const l = schema.appLocationLogs;
  return { at: l.at, lat: l.lat, lng: l.lng, accuracyM: l.accuracyM, speedKmh: l.speedKmh, bearing: l.bearing, routeId: l.routeId };
};
const trackWhere = (appInstallId: string, days: number) =>
  and(eq(schema.appLocationLogs.appInstallId, appInstallId), gte(schema.appLocationLogs.at, new Date(Date.now() - days * 86400e3)));

/** เส้นทางที่วิ่งของเครื่องเดียวย้อนหลัง N วัน ทุกจุด (เรียงตามเวลา) — ใช้กับ CSV */
export async function locationTrack(appInstallId: string, days: number, db: Db = getDb()) {
  return db.select(trackCols()).from(schema.appLocationLogs).where(trackWhere(appInstallId, days)).orderBy(asc(schema.appLocationLogs.at));
}

/** เส้นทางสำหรับแผนที่ — จุดแรกของทุกช่วง LOCATION_MAP_STEP_SECONDS[days] วินาที (1 วัน ≈ 57k → ≤ 11.5k จุด) เรียงตามเวลา */
export async function locationMapTrack(appInstallId: string, days: number, db: Db = getDb()) {
  const step = LOCATION_MAP_STEP_SECONDS[days] ?? LOCATION_THIN_SECONDS;
  // ค่าคงที่จำนวนเต็ม (ไม่ใช่ input) — ใส่ตรงๆ เพราะ distinct on กับ order by ต้องเป็น expression เดียวกัน (parameter คนละตัวจะไม่ตรง)
  const bucket = sql`floor(extract(epoch from ${schema.appLocationLogs.at}) / ${sql.raw(String(Math.trunc(step)))})`;
  return db.selectDistinctOn([bucket], trackCols()).from(schema.appLocationLogs).where(trackWhere(appInstallId, days)).orderBy(bucket, asc(schema.appLocationLogs.at));
}

/** CSV พิกัดของเครื่อง — เวลาไทย · UTF-8 + BOM */
export function locationCsv(rows: Awaited<ReturnType<typeof locationTrack>>) {
  const bkk = (d: Date) => new Date(d.getTime() + 7 * 3600e3).toISOString().replace("T", " ").slice(0, 19);
  const n = (v: number | null, dp: number) => (v === null ? "" : v.toFixed(dp));
  const header = ["เวลา (ไทย)", "ละติจูด", "ลองจิจูด", "ความแม่นยำ (ม.)", "ความเร็ว (กม./ชม.)", "ทิศ (องศา)", "เส้นทาง"];
  const lines = rows.map((r) => [bkk(r.at), r.lat.toFixed(6), r.lng.toFixed(6), n(r.accuracyM, 0), n(r.speedKmh, 1), n(r.bearing, 0), r.routeId ?? ""].join(","));
  return `﻿${[header.join(","), ...lines].join("\r\n")}\r\n`;
}
