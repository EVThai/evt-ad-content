// ช่วงเวลาของประกาศ (AD-149) — ช่วงวันที่ starts_at–expires_at · วันในสัปดาห์ (bit0 = อาทิตย์) · เวลาในวัน "HH:mm"–"HH:mm" ตามเวลาไทย
// ประกาศขึ้นเป็นรอบ: วันละรอบตามช่วงเวลาในวัน (หรือทั้งวัน) — แอป/จอป้ายได้ expiresAt เป็นท้ายรอบนี้ จึงหยุดเองแม้ออฟไลน์

export type AnnouncementSchedule = {
  startsAt: Date;
  expiresAt: Date;
  dailyStart: string | null;
  dailyEnd: string | null;
  daysOfWeek: number;
  cancelledAt: Date | null;
};

/** แสดงอยู่ · รอถึงวันเริ่ม · อยู่ในช่วงวันที่แต่นอกวัน/เวลาที่ตั้ง · หมดช่วงแล้ว · ปิดไว้ */
export type AnnouncementStatus = "active" | "waiting" | "off_hours" | "ended" | "paused";

export const ALL_DAYS = 127;
const BKK_MS = 7 * 3600e3;

/** วันที่ไทย "YYYY-MM-DD" และวันในสัปดาห์ (0 = อาทิตย์) */
function bangkokDay(now: Date) {
  const shifted = new Date(now.getTime() + BKK_MS);
  return { ymd: shifted.toISOString().slice(0, 10), dow: shifted.getUTCDay() };
}

const at = (ymd: string, hhmm: string) => new Date(`${ymd}T${hhmm}:00+07:00`);

/** รอบที่กำลังแสดงตอนนี้ — null = ตอนนี้ไม่แสดง */
export function currentOccurrence(a: AnnouncementSchedule, now = new Date()): { start: Date; end: Date } | null {
  if (a.cancelledAt || now < a.startsAt || now >= a.expiresAt) return null;
  const { ymd, dow } = bangkokDay(now);
  if (!(a.daysOfWeek & (1 << dow))) return null;
  const clip = (end: Date) => (end < a.expiresAt ? end : a.expiresAt);
  if (a.dailyStart && a.dailyEnd) {
    const start = at(ymd, a.dailyStart);
    const end = at(ymd, a.dailyEnd);
    return now >= start && now < end ? { start: start > a.startsAt ? start : a.startsAt, end: clip(end) } : null;
  }
  // ทั้งวัน: ทุกวัน = ต่อเนื่องจนจบช่วง · เลือกบางวัน = ถึงเที่ยงคืนวันนี้
  const start = at(ymd, "00:00");
  return {
    start: start > a.startsAt ? start : a.startsAt,
    end: a.daysOfWeek === ALL_DAYS ? a.expiresAt : clip(new Date(start.getTime() + 86400e3)),
  };
}

export function announcementStatus(a: AnnouncementSchedule, now = new Date()): AnnouncementStatus {
  if (now >= a.expiresAt) return "ended";
  if (a.cancelledAt) return "paused";
  if (now < a.startsAt) return "waiting";
  return currentOccurrence(a, now) ? "active" : "off_hours";
}
