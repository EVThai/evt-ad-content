// เทียบเวอร์ชันแอปของเครื่องกับเวอร์ชันล่าสุดที่ให้ติดตั้ง (AD-169) — ไม่มี dependency ฝั่งเซิร์ฟเวอร์ ใช้ในหน้าเว็บได้

export type LatestRelease = { versionCode: number; versionName: string } | null;

/**
 * เครื่องนี้ยังไม่ใช่เวอร์ชันล่าสุดไหม — เทียบ versionCode ถ้าแอปส่งมา (1.0.5 ขึ้นไป) ไม่งั้นเทียบชื่อเวอร์ชัน
 * ไม่มีเวอร์ชันให้ติดตั้ง / ไม่รู้เวอร์ชันของเครื่อง = false
 */
export function isOutdated(i: { appVersion: string | null; appVersionCode: number | null }, latest: LatestRelease) {
  if (!latest) return false;
  if (i.appVersionCode !== null) return i.appVersionCode < latest.versionCode;
  return !!i.appVersion && i.appVersion !== latest.versionName;
}
