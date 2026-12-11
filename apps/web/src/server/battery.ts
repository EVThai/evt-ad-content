// ประวัติแบตเตอรี่โทรศัพท์ในรถ (AD-170) — บันทึกจาก device/state ทุก ~5 นาที · สรุปรายวัน · วิเคราะห์หาวิธีประหยัดแบต
// ข้อมูลของเครื่อง ไม่ใช่ข้อมูลส่วนบุคคล · ไม่มีพิกัด · หน่วย metric (°C, %, นาที, ชั่วโมง)
import { sql, type SQL } from "drizzle-orm";
import { getDb, schema, type Db } from "@evt/ad-db";
import type { SessionUser } from "./auth";

/** บันทึกแบตลงประวัติทุกกี่นาที (แอปถามทุกนาที) — 5 นาที ≈ 288 แถว/เครื่อง/วัน */
export const BATTERY_LOG_EVERY_MIN = 5;
/** ประวัติดิบเก็บกี่วัน — 20 คัน × 30 วัน ≈ 20 MB · สรุปรายวันเก็บถาวร */
export const BATTERY_LOG_RETENTION_DAYS = 30;
/** ช่องว่างระหว่างสองจุดที่ยาวกว่านี้ (แอปปิด/ไม่มีเน็ต) ไม่เอามาคิดอัตราแบตลด */
const MAX_GAP_MIN = 15;
/** ช่วงไม่เสียบไฟรวมต่ำกว่านี้ (นาที) ไม่คิดอัตราแบตลด — สั้นไปเชื่อไม่ได้ */
const MIN_DRAIN_WINDOW_MIN = 30;

const PLUGGED = ["ac", "usb", "wireless", "none"] as const;

/** ค่าประกอบจาก header: x-battery-temp (°C) · x-battery-plugged ac/usb/wireless/none · x-dongle true/false — ผิดรูป = null */
export function parseBatteryExtras(header: (name: string) => string | undefined) {
  const t = Number(header("x-battery-temp"));
  const plugged = header("x-battery-plugged")?.trim().toLowerCase();
  const dongle = header("x-dongle")?.trim().toLowerCase();
  return {
    tempC: header("x-battery-temp") !== undefined && Number.isFinite(t) && t >= -30 && t <= 100 ? Math.round(t * 10) / 10 : null,
    plugged: (PLUGGED as readonly string[]).includes(plugged ?? "") ? plugged! : null,
    dongle: dongle === "true" ? true : dongle === "false" ? false : null,
  };
}

/** บันทึกลงประวัติเมื่อถึงรอบ — เรียกจาก device/state หลังอ่านค่าแบตได้ */
export async function maybeLogBattery(
  db: Db,
  install: { id: string; batteryLoggedAt: Date | null },
  v: {
    pct: number;
    charging: boolean | null;
    tempC: number | null;
    plugged: string | null;
    onRoute: boolean;
    dongle: boolean | null;
    routeId?: number | null;
    appVersion?: string | null;
  },
  now = new Date(),
) {
  if (install.batteryLoggedAt && now.getTime() - install.batteryLoggedAt.getTime() < (BATTERY_LOG_EVERY_MIN * 60 - 10) * 1000) return false;
  await db.insert(schema.appBatteryLogs).values({ appInstallId: install.id, at: now, ...v });
  await db.update(schema.appInstalls).set({ batteryLoggedAt: now }).where(sql`${schema.appInstalls.id} = ${install.id}`);
  return true;
}

/**
 * สรุปรายวัน (วันตามเวลาไทย) ของ 2 วันล่าสุดจากประวัติดิบ — เรียกในงาน rollup-plays ทุกชั่วโมง
 * อัตราแบตลด = %ที่ลด ÷ ชั่วโมง จากคู่จุดติดกันที่ห่างไม่เกิน MAX_GAP_MIN และไม่เสียบไฟทั้งสองจุด
 * "เสียบไฟแต่แบตลด" = คู่จุดที่เสียบไฟทั้งคู่แต่ % ลดลง
 */
export async function rollupBattery(db: Db = getDb()) {
  const unplugged = (p: string, ch: string) => sql.raw(`coalesce(${p}, case when ${ch} then 'unknown' else 'none' end) = 'none'`);
  const drain = (extra: string) => sql.raw(`case when sum(gap_min) filter (where valid and both_unplugged${extra}) >= ${MIN_DRAIN_WINDOW_MIN}
      then greatest(sum(prev_pct - pct) filter (where valid and both_unplugged${extra}), 0) / (sum(gap_min) filter (where valid and both_unplugged${extra}) / 60.0) end`);
  const res = await db.execute(sql`
    with s as (
      select app_install_id, at, pct, charging, plugged, temp_c, on_route, dongle,
             (at at time zone 'Asia/Bangkok')::date as day,
             lag(at) over w as prev_at, lag(pct) over w as prev_pct, lag(charging) over w as prev_charging, lag(plugged) over w as prev_plugged
      from app_battery_logs
      where at >= ((now() at time zone 'Asia/Bangkok')::date - 2)::timestamp at time zone 'Asia/Bangkok' - interval '1 hour'
      window w as (partition by app_install_id order by at)
    ), seg as (
      select *, extract(epoch from at - prev_at) / 60.0 as gap_min,
             prev_at is not null and at - prev_at <= make_interval(mins => ${MAX_GAP_MIN}::int) as valid,
             ${unplugged("plugged", "charging")} and ${unplugged("prev_plugged", "prev_charging")} as both_unplugged
      from s
    )
    insert into app_battery_daily (day, app_install_id, samples, min_pct, max_pct, avg_pct, drain_pct_per_hour, drain_on_route_pct_per_hour,
                                   drain_dongle_pct_per_hour, unplugged_minutes, charging_minutes, charging_drain_minutes, low_events, max_temp_c)
    select day, app_install_id, count(*), min(pct), max(pct), avg(pct),
           ${drain("")}, ${drain(" and on_route")}, ${drain(" and dongle")},
           coalesce(round(sum(gap_min) filter (where valid and both_unplugged)), 0)::int,
           coalesce(round(sum(gap_min) filter (where valid and not both_unplugged)), 0)::int,
           coalesce(round(sum(gap_min) filter (where valid and not both_unplugged and pct < prev_pct)), 0)::int,
           count(*) filter (where prev_pct >= 20 and pct < 20)::int,
           max(temp_c)
    from seg
    where day >= (now() at time zone 'Asia/Bangkok')::date - 2
    group by day, app_install_id
    on conflict (day, app_install_id) do update set
      samples = excluded.samples, min_pct = excluded.min_pct, max_pct = excluded.max_pct, avg_pct = excluded.avg_pct,
      drain_pct_per_hour = excluded.drain_pct_per_hour, drain_on_route_pct_per_hour = excluded.drain_on_route_pct_per_hour,
      drain_dongle_pct_per_hour = excluded.drain_dongle_pct_per_hour, unplugged_minutes = excluded.unplugged_minutes,
      charging_minutes = excluded.charging_minutes, charging_drain_minutes = excluded.charging_drain_minutes,
      low_events = excluded.low_events, max_temp_c = excluded.max_temp_c`);
  return res.rowCount ?? 0;
}

export async function purgeBattery(db: Db = getDb()) {
  const r = await db.execute(sql`delete from app_battery_logs where at < now() - make_interval(days => ${BATTERY_LOG_RETENTION_DAYS}::int)`);
  return r.rowCount ?? 0;
}

export type BatteryDeviceRow = {
  id: string;
  name: string;
  appVersion: string | null;
  days: number;
  minPct: number;
  /** %/ชม. เฉลี่ยถ่วงตามเวลาที่ไม่เสียบไฟ */
  drainPctPerHour: number | null;
  drainOnRoutePctPerHour: number | null;
  drainDonglePctPerHour: number | null;
  unpluggedMinutes: number;
  chargingMinutes: number;
  chargingDrainMinutes: number;
  lowEvents: number;
  maxTempC: number | null;
  /** แบตล่าสุดของเครื่อง — ใช้เปิดกราฟรายเครื่อง */
  batteryPct: number | null;
  batteryCharging: boolean | null;
  batteryAt: string | null;
};

export const BATTERY_PERIODS = [1, 7, 30] as const;
export const HOT_TEMP_C = 45;

/** วิเคราะห์แบตต่อเครื่องย้อนหลัง N วัน (รวมวันนี้) จากสรุปรายวัน — project_admin เห็นเฉพาะเครื่องในโครงการตัวเอง */
export async function batteryAnalysis(u: SessionUser, days: number, db: Db = getDb()): Promise<BatteryDeviceRow[]> {
  if (u.projectCodes !== null && !u.projectCodes.length) return [];
  const codes = u.projectCodes === null ? null : sql.join(u.projectCodes.map((p) => sql`${p}`), sql`, `);
  // อัตราเฉลี่ยถ่วงน้ำหนักด้วยนาทีที่ไม่เสียบไฟของแต่ละวัน
  const weighted = (col: string) => sql.raw(`sum(${col} * unplugged_minutes) filter (where ${col} is not null) / nullif(sum(unplugged_minutes) filter (where ${col} is not null), 0)`);
  const res = await db.execute(sql`
    select i.id::text as id, coalesce(nullif(concat_ws(' · ', i.label, i.plate_number), ''), coalesce(i.model, 'เครื่อง') || ' ' || left(i.install_id, 8)) as name,
           i.app_version, i.battery_pct, i.battery_charging, i.battery_at, count(*)::int as days, min(d.min_pct)::int as min_pct,
           ${weighted("d.drain_pct_per_hour")} as drain, ${weighted("d.drain_on_route_pct_per_hour")} as drain_route, ${weighted("d.drain_dongle_pct_per_hour")} as drain_dongle,
           sum(d.unplugged_minutes)::int as unplugged, sum(d.charging_minutes)::int as charging, sum(d.charging_drain_minutes)::int as charging_drain,
           sum(d.low_events)::int as low_events, max(d.max_temp_c) as max_temp
    from app_battery_daily d join app_installs i on i.id = d.app_install_id
    where d.day > (now() at time zone 'Asia/Bangkok')::date - ${days}::int
      ${codes ? sql`and (i.project_code in (${codes}) or i.assigned_project_code in (${codes}))` : sql``}
    group by i.id
    order by drain desc nulls last, name`);
  type Raw = {
    id: string;
    name: string;
    app_version: string | null;
    days: number;
    min_pct: number;
    drain: number | null;
    drain_route: number | null;
    drain_dongle: number | null;
    unplugged: number;
    charging: number;
    charging_drain: number;
    low_events: number;
    max_temp: number | null;
    battery_pct: number | null;
    battery_charging: boolean | null;
    battery_at: Date | string | null;
  };
  const r1 = (v: number | null) => (v === null ? null : Math.round(Number(v) * 10) / 10);
  return (res as unknown as { rows: Raw[] }).rows.map((r) => ({
    id: r.id,
    name: r.name,
    appVersion: r.app_version,
    days: Number(r.days),
    minPct: Number(r.min_pct),
    drainPctPerHour: r1(r.drain),
    drainOnRoutePctPerHour: r1(r.drain_route),
    drainDonglePctPerHour: r1(r.drain_dongle),
    unpluggedMinutes: Number(r.unplugged),
    chargingMinutes: Number(r.charging),
    chargingDrainMinutes: Number(r.charging_drain),
    lowEvents: Number(r.low_events),
    maxTempC: r1(r.max_temp),
    batteryPct: r.battery_pct,
    batteryCharging: r.battery_charging,
    batteryAt: r.battery_at ? new Date(r.battery_at).toISOString() : null,
  }));
}

export type BatteryInsight = { tone: "warn" | "info"; text: string };

/**
 * ข้อสังเกตอัตโนมัติจากผลวิเคราะห์ — บอกสิ่งที่ข้อมูลชี้ ไม่ฟันธงสาเหตุ
 * เกณฑ์: เสียบไฟแต่แบตลด ≥ 30 นาที · กินแบตเกิน 1.5 เท่าของค่ากลางทั้งฝูง · dongle กินเพิ่ม ≥ 30% · ไม่เสียบไฟเกินครึ่ง · แบตต่ำกว่า 20% · ร้อน ≥ 45°C
 */
export function batteryInsights(rows: BatteryDeviceRow[]): BatteryInsight[] {
  const out: BatteryInsight[] = [];
  const list = (rs: BatteryDeviceRow[]) => rs.slice(0, 5).map((r) => r.name).join(", ") + (rs.length > 5 ? ` และอีก ${rs.length - 5} เครื่อง` : "");
  const weak = rows.filter((r) => r.chargingDrainMinutes >= 30);
  if (weak.length)
    out.push({ tone: "warn", text: `เสียบไฟอยู่แต่แบตยังลด ${weak.length} เครื่อง (${list(weak)}) — ไฟที่จ่ายจากรถอาจไม่พอกับการใช้งาน ลองเปลี่ยนสาย/หัวชาร์จที่จ่ายไฟได้มากขึ้น` });
  const drains = rows.map((r) => r.drainPctPerHour).filter((v): v is number => v !== null).sort((a, b) => a - b);
  if (drains.length >= 3) {
    const median = drains[Math.floor(drains.length / 2)];
    const heavy = rows.filter((r) => r.drainPctPerHour !== null && r.drainPctPerHour > median * 1.5 && r.drainPctPerHour - median >= 2);
    if (heavy.length)
      out.push({ tone: "warn", text: `แบตลดเร็วกว่าเครื่องอื่นมาก ${heavy.length} เครื่อง (${list(heavy)}) — ค่ากลางทั้งหมด ${median.toFixed(1)} %/ชม. · ตรวจความสว่างจอ แอปอื่นที่เปิดค้าง หรือแบตเสื่อม` });
  }
  const both = rows.filter((r) => r.drainDonglePctPerHour !== null && r.drainOnRoutePctPerHour !== null);
  if (both.length) {
    const d = both.reduce((a, r) => a + r.drainDonglePctPerHour!, 0) / both.length;
    const n = both.reduce((a, r) => a + r.drainOnRoutePctPerHour!, 0) / both.length;
    if (n > 0 && d >= n * 1.3)
      out.push({ tone: "info", text: `ช่วงต่อจอ (ส่งภาพขึ้นทีวี) แบตลดเฉลี่ย ${d.toFixed(1)} %/ชม. เทียบกับทั้งหมดที่เปิดเส้นทาง ${n.toFixed(1)} %/ชม. — ควรเสียบไฟทุกครั้งที่ต่อจอ` });
  }
  const unpluggedMost = rows.filter((r) => r.unpluggedMinutes > 60 && r.unpluggedMinutes > r.chargingMinutes);
  if (unpluggedMost.length) out.push({ tone: "info", text: `ใช้งานโดยไม่เสียบไฟเกินครึ่งของเวลา ${unpluggedMost.length} เครื่อง (${list(unpluggedMost)})` });
  const low = rows.filter((r) => r.lowEvents > 0);
  if (low.length) out.push({ tone: "warn", text: `แบตลดต่ำกว่า 20% รวม ${low.reduce((a, r) => a + r.lowEvents, 0)} ครั้ง ใน ${low.length} เครื่อง (${list(low)})` });
  const hot = rows.filter((r) => r.maxTempC !== null && r.maxTempC >= HOT_TEMP_C);
  if (hot.length)
    out.push({ tone: "warn", text: `แบตร้อนถึง ${HOT_TEMP_C}°C ขึ้นไป ${hot.length} เครื่อง (${list(hot)}) — ความร้อนทำให้แบตเสื่อมเร็ว ระวังวางโทรศัพท์โดนแดดหรือใกล้ช่องลมร้อน` });
  return out;
}

/** CSV สรุปรายวัน — สำหรับวิเคราะห์ต่อใน Excel (UTF-8 + BOM · กันสูตร Excel) */
export async function batteryDailyCsv(u: SessionUser, days: number, db: Db = getDb()) {
  if (u.projectCodes !== null && !u.projectCodes.length) return "﻿\r\n";
  const codes = u.projectCodes === null ? null : sql.join(u.projectCodes.map((p) => sql`${p}`), sql`, `);
  const res = await db.execute(sql`
    select d.day::text as day, coalesce(nullif(concat_ws(' · ', i.label, i.plate_number), ''), coalesce(i.model, 'เครื่อง') || ' ' || left(i.install_id, 8)) as name,
           d.samples, d.min_pct, d.max_pct, round(d.avg_pct::numeric, 1) as avg_pct, round(d.drain_pct_per_hour::numeric, 1) as drain,
           round(d.drain_on_route_pct_per_hour::numeric, 1) as drain_route, round(d.drain_dongle_pct_per_hour::numeric, 1) as drain_dongle,
           d.unplugged_minutes, d.charging_minutes, d.charging_drain_minutes, d.low_events, round(d.max_temp_c::numeric, 1) as max_temp
    from app_battery_daily d join app_installs i on i.id = d.app_install_id
    where d.day > (now() at time zone 'Asia/Bangkok')::date - ${days}::int
      ${codes ? sql`and (i.project_code in (${codes}) or i.assigned_project_code in (${codes}))` : sql``}
    order by d.day, name`);
  const cell = (v: unknown) => {
    let t = v === null || v === undefined ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
    return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const header = [
    "วันที่",
    "เครื่อง",
    "จำนวนจุดบันทึก",
    "แบตต่ำสุด (%)",
    "แบตสูงสุด (%)",
    "แบตเฉลี่ย (%)",
    "แบตลดตอนไม่เสียบไฟ (%/ชม.)",
    "แบตลดตอนเปิดเส้นทาง (%/ชม.)",
    "แบตลดตอนต่อจอ (%/ชม.)",
    "ไม่เสียบไฟ (นาที)",
    "เสียบไฟ (นาที)",
    "เสียบไฟแต่แบตลด (นาที)",
    "ลดต่ำกว่า 20% (ครั้ง)",
    "อุณหภูมิสูงสุด (°C)",
  ];
  const rows = (res as unknown as { rows: Record<string, unknown>[] }).rows.map((r) => Object.values(r));
  return `﻿${[header, ...rows].map((l) => l.map(cell).join(",")).join("\r\n")}\r\n`;
}

/** จุดหนึ่งบนกราฟแบตของเครื่อง — at = ISO · power = เสียบไฟ/ชาร์จอยู่ · dongle = ต่อ dongle อยู่ (null = ไม่ทราบ) */
export type BatteryPoint = { at: string; pct: number; power: boolean | null; dongle: boolean | null; tempC: number | null; onRoute: boolean | null };

/**
 * ประวัติแบตของเครื่องเดียวย้อนหลัง N วัน (1 / 7 / 30) สำหรับกราฟ — 1 วันใช้จุดดิบ (~5 นาที)
 * 7 วันเฉลี่ยทุก 15 นาที · 30 วันทุก 1 ชั่วโมง ให้จุดไม่เกิน ~720 · power / dongle = ช่วงนั้นเป็นจริงเกินครึ่ง
 * gapMin = ช่องว่างที่ยาวกว่านี้ให้กราฟเว้นเส้น (แอปปิด/ไม่มีเน็ต)
 */
export async function batteryHistory(appInstallId: string, days: number, db: Db = getDb()) {
  const bucketMin = days <= 1 ? 0 : days <= 7 ? 15 : 60;
  const power = sql.raw(`coalesce(plugged <> 'none', charging)`);
  const since = sql`now() - make_interval(days => ${days}::int)`;
  const res = bucketMin
    ? await db.execute(sql`
        select date_bin(make_interval(mins => ${bucketMin}::int), at, timestamptz '2000-01-01') as at,
               round(avg(pct))::int as pct,
               case when count(${power}) = 0 then null else avg(case when ${power} then 1 else 0 end) >= 0.5 end as power,
               case when count(dongle) = 0 then null else avg(case when dongle then 1 else 0 end) >= 0.5 end as dongle,
               max(temp_c) as temp_c, bool_or(on_route) as on_route
        from app_battery_logs where app_install_id = ${appInstallId} and at >= ${since}
        group by 1 order by 1`)
    : await db.execute(sql`
        select at, pct, ${power} as power, dongle, temp_c, on_route
        from app_battery_logs where app_install_id = ${appInstallId} and at >= ${since}
        order by at`);
  type Raw = { at: Date | string; pct: number; power: boolean | null; dongle: boolean | null; temp_c: number | null; on_route: boolean | null };
  const points: BatteryPoint[] = (res as unknown as { rows: Raw[] }).rows.map((r) => ({
    at: new Date(r.at).toISOString(),
    pct: Number(r.pct),
    power: r.power,
    dongle: r.dongle,
    tempC: r.temp_c === null ? null : Math.round(Number(r.temp_c) * 10) / 10,
    onRoute: r.on_route,
  }));
  return { days, bucketMin, gapMin: Math.max(MAX_GAP_MIN, bucketMin * 2), points };
}

// ─── เจาะลึกจากประวัติดิบ (AD-173): เครื่องที่ควรตรวจ · อะไรทำให้แบตลด ───

/** ช่วงชาร์จที่แบตเกินนี้ไม่เอามาคิดความเร็วชาร์จ (ใกล้เต็มชาร์จช้าลงเองตามปกติ) */
const CHARGE_RATE_MAX_PCT = 95;
/** ชั่วโมงขั้นต่ำก่อนเชื่ออัตรา — น้อยกว่านี้ไม่แสดง */
const MIN_RATE_HOURS = 0.5;

/** CTE l, p: คู่จุดติดกัน (ห่างไม่เกิน MAX_GAP_MIN) ของเครื่องที่ผู้ใช้เห็น ตั้งแต่ from — power = เสียบไฟ/ชาร์จ (null = ไม่ทราบ) */
function batteryPairs(u: SessionUser, from: SQL) {
  const codes = u.projectCodes === null ? null : sql.join(u.projectCodes.map((p) => sql`${p}`), sql`, `);
  return sql`
    l as (
      select b.app_install_id, b.at, b.pct, b.temp_c, b.on_route, b.dongle, b.route_id, b.app_version, coalesce(b.plugged <> 'none', b.charging) as power,
             lag(b.at) over w as prev_at, lag(b.pct) over w as prev_pct, lag(coalesce(b.plugged <> 'none', b.charging)) over w as prev_power
      from app_battery_logs b join app_installs i on i.id = b.app_install_id
      where b.at >= ${from} - make_interval(mins => ${MAX_GAP_MIN}::int)
        ${codes ? sql`and (i.project_code in (${codes}) or i.assigned_project_code in (${codes}))` : sql``}
      window w as (partition by b.app_install_id order by b.at)
    ), p as (
      select l.*, extract(epoch from at - prev_at) / 3600.0 as gap_h,
             coalesce(power = false and prev_power = false, false) as unplugged,
             coalesce(power and prev_power, false) as plugged
      from l
      where prev_at is not null and at - prev_at <= make_interval(mins => ${MAX_GAP_MIN}::int) and at >= ${from}
    )`;
}

/** เริ่มช่วง N วัน (รวมวันนี้) ตามเวลาไทย — ตรงกับตารางสรุปต่อเครื่อง */
const periodStart = (days: number) => sql`((now() at time zone 'Asia/Bangkok')::date - ${days - 1}::int)::timestamp at time zone 'Asia/Bangkok'`;

export type BatteryFactor = "screen" | "route" | "temp" | "model" | "line" | "version";
/** label = ชื่อที่แสดง (เส้นทาง) · ปัจจัยอื่นแปลง bucket เองที่หน้าเว็บ */
export type BatteryFactorRow = { factor: BatteryFactor; bucket: string; label: string | null; drainPctPerHour: number; hours: number; devices: number };

/**
 * อะไรทำให้แบตลด: อัตราแบตลด (%/ชม.) ช่วงไม่เสียบไฟ แยกตาม ต่อจอ / เปิดเส้นทาง / อุณหภูมิ / รุ่นโทรศัพท์ / เส้นทาง / เวอร์ชันแอป (AD-174 — log ก่อน migration 0023 ไม่มีสองค่าหลัง)
 * จากประวัติดิบ (เก็บ 30 วัน) · กลุ่มที่มีข้อมูลไม่ถึง MIN_RATE_HOURS ไม่แสดง
 */
export async function batteryFactors(u: SessionUser, days: number, db: Db = getDb()): Promise<BatteryFactorRow[]> {
  if (u.projectCodes !== null && !u.projectCodes.length) return [];
  const res = await db.execute(sql`
    with ${batteryPairs(u, periodStart(days))}
    select f.factor, f.bucket, max(f.label) as label, greatest(sum(p.prev_pct - p.pct), 0) / sum(p.gap_h) as drain, sum(p.gap_h) as hours, count(distinct p.app_install_id)::int as devices
    from p join app_installs i on i.id = p.app_install_id
    left join route_refs r on r.route_id = p.route_id
    cross join lateral (values
      ('screen', case when p.dongle then 'on' when p.dongle = false then 'off' end, null),
      ('route', case when p.on_route then 'on' when p.on_route = false then 'off' end, null),
      ('temp', case when p.temp_c is null then null when p.temp_c < 35 then 'cool' when p.temp_c < ${HOT_TEMP_C} then 'warm' else 'hot' end, null),
      ('model', i.model, null),
      ('line', p.route_id::text, coalesce(r.name, 'เส้นทาง ' || p.route_id)),
      ('version', p.app_version, null)
    ) as f(factor, bucket, label)
    where p.unplugged and f.bucket is not null
    group by f.factor, f.bucket
    having sum(p.gap_h) >= ${MIN_RATE_HOURS}
    order by f.factor, drain desc`);
  type Raw = { factor: BatteryFactor; bucket: string; label: string | null; drain: number; hours: number; devices: number };
  return (res as unknown as { rows: Raw[] }).rows.map((r) => ({
    factor: r.factor,
    bucket: r.bucket,
    label: r.label,
    drainPctPerHour: Math.round(Number(r.drain) * 10) / 10,
    hours: Math.round(Number(r.hours) * 10) / 10,
    devices: Number(r.devices),
  }));
}

export type BatteryCheckReason =
  | { kind: "fast_drain"; drainPctPerHour: number; medianPctPerHour: number; runtimeHours: number }
  | { kind: "charging_drain"; minutes: number }
  | { kind: "slower_charge"; beforePctPerHour: number; nowPctPerHour: number };
export type BatteryCheckRow = {
  id: string;
  name: string;
  batteryPct: number | null;
  batteryCharging: boolean | null;
  batteryAt: string | null;
  reasons: BatteryCheckReason[];
};

/**
 * เครื่องที่ควรตรวจ — จากประวัติดิบ ช่วงที่เลือก เทียบกับช่วงก่อนหน้าที่ยาวเท่ากัน
 * แบตลดเร็ว: ≥ 1.5 เท่าของค่ากลางทั้งฝูง และมากกว่า ≥ 2 %/ชม. (ต้องมีข้อมูล ≥ 3 เครื่อง) · เสียบไฟแต่แบตลด ≥ 30 นาที
 * ชาร์จช้าลง: ความเร็วชาร์จ (เสียบไฟ แบตต่ำกว่า 95% และไม่ลด — ช่วงที่ลดนับเป็น "เสียบไฟแต่แบตลด" แทน) เหลือ < 70% ของช่วงก่อนหน้า
 */
export async function batteryChecks(u: SessionUser, days: number, db: Db = getDb()): Promise<BatteryCheckRow[]> {
  if (u.projectCodes !== null && !u.projectCodes.length) return [];
  const res = await db.execute(sql`
    with ${batteryPairs(u, periodStart(days * 2))}, s as (
      select app_install_id, at >= ${periodStart(days)} as cur,
             sum(gap_h) filter (where unplugged) as unplug_h,
             greatest(sum(prev_pct - pct) filter (where unplugged), 0) as unplug_drop,
             sum(gap_h) filter (where plugged and prev_pct < ${CHARGE_RATE_MAX_PCT} and pct >= prev_pct) as charge_h,
             sum(pct - prev_pct) filter (where plugged and prev_pct < ${CHARGE_RATE_MAX_PCT} and pct >= prev_pct) as charge_gain,
             coalesce(sum(gap_h) filter (where plugged and pct < prev_pct), 0) * 60 as charging_drain_min
      from p group by 1, 2
    )
    select i.id::text as id, coalesce(nullif(concat_ws(' · ', i.label, i.plate_number), ''), coalesce(i.model, 'เครื่อง') || ' ' || left(i.install_id, 8)) as name,
           i.battery_pct, i.battery_charging, i.battery_at,
           c.unplug_h, c.unplug_drop, c.charge_h, c.charge_gain, c.charging_drain_min, b.charge_h as prev_charge_h, b.charge_gain as prev_charge_gain
    from s c join app_installs i on i.id = c.app_install_id
    left join s b on b.app_install_id = c.app_install_id and not b.cur
    where c.cur`);
  type Raw = {
    id: string;
    name: string;
    battery_pct: number | null;
    battery_charging: boolean | null;
    battery_at: Date | string | null;
    unplug_h: number | null;
    unplug_drop: number | null;
    charge_h: number | null;
    charge_gain: number | null;
    charging_drain_min: number;
    prev_charge_h: number | null;
    prev_charge_gain: number | null;
  };
  const raws = (res as unknown as { rows: Raw[] }).rows;
  const rate = (gain: number | null, h: number | null) => (h !== null && Number(h) >= MIN_RATE_HOURS && gain !== null ? Number(gain) / Number(h) : null);
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const drains = new Map(raws.map((r) => [r.id, rate(r.unplug_drop, r.unplug_h)]));
  const sorted = [...drains.values()].filter((v): v is number => v !== null).sort((a, b) => a - b);
  const median = sorted.length >= 3 ? sorted[Math.floor(sorted.length / 2)] : null;
  const out: BatteryCheckRow[] = [];
  for (const r of raws) {
    const reasons: BatteryCheckReason[] = [];
    const drain = drains.get(r.id) ?? null;
    if (drain !== null && median !== null && drain > median * 1.5 && drain - median >= 2)
      reasons.push({ kind: "fast_drain", drainPctPerHour: r1(drain), medianPctPerHour: r1(median), runtimeHours: r1(100 / drain) });
    const cdm = Math.round(Number(r.charging_drain_min));
    if (cdm >= 30) reasons.push({ kind: "charging_drain", minutes: cdm });
    const now = rate(r.charge_gain, r.charge_h);
    const before = rate(r.prev_charge_gain, r.prev_charge_h);
    if (now !== null && before !== null && before > 0 && now < before * 0.7) reasons.push({ kind: "slower_charge", beforePctPerHour: r1(before), nowPctPerHour: r1(now) });
    if (reasons.length)
      out.push({
        id: r.id,
        name: r.name,
        batteryPct: r.battery_pct,
        batteryCharging: r.battery_charging,
        batteryAt: r.battery_at ? new Date(r.battery_at).toISOString() : null,
        reasons,
      });
  }
  return out.sort((a, b) => b.reasons.length - a.reasons.length || a.name.localeCompare(b.name, "th"));
}
