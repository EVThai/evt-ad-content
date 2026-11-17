import type { CampaignKind, CampaignStatus, Channel } from "@evt/ad-shared";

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
  draft: "bg-slate-100 text-slate-700",
  review: "bg-amber-100 text-amber-800",
  approved: "bg-emerald-100 text-emerald-800",
  paused: "bg-slate-200 text-slate-700",
  ended: "bg-slate-100 text-slate-500",
  rejected: "bg-red-100 text-red-700",
};

/** อาทิตย์ = bit0 … เสาร์ = bit6 */
export const DAY_LABELS = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];

export const CHANNEL_LABELS: Record<Channel, string> = {
  announcer_audio: "เสียงตามสาย (เสียง)",
  announcer_screen: "จอในรถ",
  smart_sign: "จอป้ายอัจฉริยะ",
};
