// สถานะอุปกรณ์จากเวลาที่ถาม manifest ล่าสุด (AD-402) — ใช้ทั้งเซิร์ฟเวอร์และหน้าเว็บ
// แอปถาม manifest ทุก ~15 นาที (WorkManager) → เกิน ONLINE_MINUTES ถือว่าหลุด · เกิน SILENT_HOURS = เตือน
export const ONLINE_MINUTES = 30;
export const SILENT_HOURS = 6;

/** แอป StationAnnouncer ดึงโฆษณาอัตโนมัติวันละครั้ง (+ ตอนเปิดแอป/กดอัพเดต) — ไม่ได้ดึงเกินนี้ = เงียบ (AD-127) */
export const APP_SILENT_HOURS = 48;

export type DeviceHealth = "online" | "offline" | "silent" | "never";

export function healthOf(lastSeenAt: Date | null, now = new Date()): DeviceHealth {
  if (!lastSeenAt) return "never";
  const ageMin = (now.getTime() - lastSeenAt.getTime()) / 60000;
  if (ageMin <= ONLINE_MINUTES) return "online";
  return ageMin > SILENT_HOURS * 60 ? "silent" : "offline";
}
