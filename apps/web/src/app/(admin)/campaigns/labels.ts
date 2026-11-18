import type { CampaignKind, CampaignStatus, Channel, DeviceType } from "@evt/ad-shared";

export const KIND_LABELS: Record<CampaignKind, string> = {
  network_ad: "โฆษณา",
  project_pr: "คอนเทนต์โครงการ",
  system: "ประกาศระบบ",
};

export const STATUS_LABELS: Record<CampaignStatus, string> = {
  draft: "ร่าง",
  review: "รออนุมัติ",
  approved: "อนุมัติแล้ว",
  paused: "หยุดชั่วคราว",
  ended: "จบแล้ว",
  rejected: "ถูกปฏิเสธ",
};

export const STATUS_STYLES: Record<CampaignStatus, string> = {
  draft: "bg-gray-100 text-gray-700",
  review: "bg-amber-100 text-amber-800",
  approved: "bg-emerald-100 text-emerald-800",
  paused: "bg-gray-200 text-gray-700",
  ended: "bg-gray-100 text-gray-500",
  rejected: "bg-red-100 text-red-700",
};

/** อาทิตย์ = bit0 … เสาร์ = bit6 */
export const DAY_LABELS = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];

/** ชื่อที่แสดง: อุปกรณ์ในรถ (type announcer) เรียกว่า "จอในรถ" — เล่นได้ทั้งเสียงและภาพ (ผู้ใช้กำหนด 2026-11-17) */
export const DEVICE_TYPE_LABELS: Record<DeviceType, string> = {
  announcer: "จอในรถ",
  smart_sign: "จอป้ายอัจฉริยะ",
};

export const CHANNEL_LABELS: Record<Channel, string> = {
  announcer_audio: "จอในรถ (เสียง)",
  announcer_screen: "จอในรถ (ภาพ/วิดีโอ)",
  smart_sign: "จอป้ายอัจฉริยะ",
};
