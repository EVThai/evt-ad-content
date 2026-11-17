// สถานะอุปกรณ์จากเวลาที่ถาม manifest ล่าสุด (AD-402) — ใช้ทั้งเซิร์ฟเวอร์และหน้าเว็บ
// แอปถาม manifest ทุก ~15 นาที (WorkManager) → เกิน ONLINE_MINUTES ถือว่าหลุด · เกิน SILENT_HOURS = เตือน
export const ONLINE_MINUTES = 30;
export const SILENT_HOURS = 6;

export type DeviceHealth = "online" | "offline" | "silent" | "never";

export function healthOf(lastSeenAt: Date | null, now = new Date()): DeviceHealth {
  if (!lastSeenAt) return "never";
  const ageMin = (now.getTime() - lastSeenAt.getTime()) / 60000;
  if (ageMin <= ONLINE_MINUTES) return "online";
  return ageMin > SILENT_HOURS * 60 ? "silent" : "offline";
}
