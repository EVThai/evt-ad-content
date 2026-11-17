// สถานะอุปกรณ์ (AD-402) — เทียบ ETag ที่เครื่องได้ล่าสุดกับ manifest ปัจจุบัน · เกณฑ์ออนไลน์/เงียบอยู่ที่ packages/shared/src/device-health.ts
import { getDb, schema } from "@evt/ad-db";
import { buildManifest } from "./manifest";

/** ตรวจ ETag เทียบ manifest ปัจจุบันเมื่ออุปกรณ์ไม่เกินจำนวนนี้ (คำนวณ manifest ทีละเครื่อง) */
const ETAG_CHECK_LIMIT = 100;

type DeviceRow = typeof schema.devices.$inferSelect;

/** ETag ล่าสุดที่เครื่องได้ ตรงกับ manifest ปัจจุบันไหม · null = ไม่ได้ตรวจ (เครื่องเยอะเกิน/ไม่เคยถาม/ปิดใช้) */
export async function manifestFreshness(devices: DeviceRow[]) {
  const out = new Map<string, boolean | null>();
  const check = devices.length <= ETAG_CHECK_LIMIT;
  const db = getDb();
  for (const d of devices) {
    if (!check || !d.active || !d.lastManifestEtag) out.set(d.id, null);
    else out.set(d.id, (await buildManifest(db, d)).etag === d.lastManifestEtag);
  }
  return out;
}
