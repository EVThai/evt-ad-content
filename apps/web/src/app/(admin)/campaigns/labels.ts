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

/** อุปกรณ์เสียงตามสาย = เครื่องในรถ เล่นได้ทั้งเสียงและจอในรถ */
export const DEVICE_TYPE_LABELS: Record<DeviceType, string> = {
  announcer: "เสียงตามสาย + จอในรถ",
  smart_sign: "จอป้ายอัจฉริยะ",
};

export const CHANNEL_LABELS: Record<Channel, string> = {
  announcer_audio: "เสียงตามสาย: เสียง",
  announcer_screen: "เสียงตามสาย: จอในรถ",
  smart_sign: "จอป้ายอัจฉริยะ",
};
