// ค่า enum ที่ใช้ร่วมกันระหว่าง DB, API และแอปบนอุปกรณ์ — แก้ที่นี่ที่เดียว

/** ประเภทอุปกรณ์ที่เล่นคอนเทนต์ */
export const DEVICE_TYPES = ["announcer", "smart_sign"] as const;
export type DeviceType = (typeof DEVICE_TYPES)[number];

/**
 * ช่องทางที่ creative ถูกทำมาให้ (หนึ่งแคมเปญมีได้หลายช่องทาง) — ตรงกับ enum ใน DB
 * announcer_audio เลิกใช้แล้ว (AD-122: จอในรถมีช่องทางเดียวคือภาพ/วิดีโอ) แต่คงไว้เพราะ Postgres ลบค่า enum ไม่ได้
 */
export const CHANNELS = ["announcer_audio", "announcer_screen", "smart_sign"] as const;
export type Channel = (typeof CHANNELS)[number];

/** ช่องทางที่สร้าง creative ใหม่ได้ */
export const ACTIVE_CHANNELS = ["announcer_screen", "smart_sign"] as const satisfies readonly Channel[];
export type ActiveChannel = (typeof ACTIVE_CHANNELS)[number];

/** ช่องทางที่อุปกรณ์แต่ละประเภทเล่นได้ */
export const DEVICE_CHANNELS: Record<DeviceType, readonly Channel[]> = {
  announcer: ["announcer_screen"],
  smart_sign: ["smart_sign"],
};

/**
 * ประเภทแคมเปญตามเจ้าของ
 * - network_ad: โฆษณาเชิงพาณิชย์ ลงได้หลายโครงการ (ต้องผ่าน category blocklist + การอนุมัติของโครงการ)
 * - project_pr: คอนเทนต์ของโครงการเอง (วิดีโอแนะนำ/ประชาสัมพันธ์) เล่นได้เฉพาะโครงการเจ้าของ
 * - system: ประกาศจาก EVT เช่น ความปลอดภัย/ฉุกเฉิน — override ได้ทุกโครงการ
 */
export const CAMPAIGN_KINDS = ["network_ad", "project_pr", "system"] as const;
export type CampaignKind = (typeof CAMPAIGN_KINDS)[number];

export const CAMPAIGN_STATUSES = ["draft", "review", "approved", "paused", "ended", "rejected"] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export const APPROVAL_STATUSES = ["pending", "approved", "rejected"] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

/** audio = ไฟล์เสียงล้วน เลิกใช้แล้ว (AD-122) — คงไว้เพราะเป็นค่า enum ใน DB */
export const MEDIA_KINDS = ["video", "image", "audio"] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];

/** ชนิดสื่อที่ใช้กับแต่ละช่องทางได้ (creative ที่ไม่มีสื่อ = ข้อความวิ่งอย่างเดียว ใช้ได้เฉพาะช่องทางที่มีจอ) */
export const CHANNEL_MEDIA_KINDS: Record<Channel, readonly MediaKind[]> = {
  announcer_audio: [],
  announcer_screen: ["video", "image"],
  smart_sign: ["video", "image"],
};

/** ad_approver: ผู้อนุมัติแคมเปญฝั่ง EVT (draft/review → approved) ตาม D-8 */
export const USER_ROLES = ["super_admin", "sales", "project_admin", "ad_approver"] as const;
export type UserRole = (typeof USER_ROLES)[number];

/**
 * ลำดับความสำคัญตอนเล่น (ตัวเลขน้อย = สำคัญกว่า)
 * ประกาศชื่อสถานี (TTS ในแอป) อยู่ระดับ 2 — ไม่ได้มาจากระบบนี้ แต่แอปต้องให้มันตัดโฆษณาเสมอ
 */
export const PLAY_PRIORITY = {
  emergency: 1,
  station_announcement: 2,
  project_pr: 3,
  network_ad: 4,
  filler: 5,
} as const;

/**
 * ประเภทประกาศจากหน้า "ประกาศ" (AD-144) — ทั่วไป หรือฉุกเฉิน 3 ระดับ
 * จอในรถ: general เล่นในรอบเดียวกับป้ายและโฆษณา · emergency_low/medium สลับกับป้าย (โฆษณาหยุด) · emergency_high เต็มจอ ไม่มีป้าย/โฆษณา/ปุ่มปิด · ฉุกเฉินอ่านออกเสียง
 */
export const ANNOUNCEMENT_KINDS = ["general", "emergency_low", "emergency_medium", "emergency_high"] as const;
export type AnnouncementKind = (typeof ANNOUNCEMENT_KINDS)[number];

export const ANNOUNCEMENT_KIND_LABELS: Record<AnnouncementKind, string> = {
  general: "ประกาศทั่วไป",
  emergency_low: "ฉุกเฉิน · เล็กน้อย",
  emergency_medium: "ฉุกเฉิน · ปานกลาง",
  emergency_high: "ฉุกเฉิน · มาก",
};

/** สีเริ่มต้นของแต่ละประเภท (#RRGGBB) — ผู้ดูแลระบบเปลี่ยนได้ที่หน้าประกาศ (ตาราง announcement_styles) */
export const ANNOUNCEMENT_DEFAULT_STYLES: Record<AnnouncementKind, { bgColor: string; textColor: string }> = {
  general: { bgColor: "#00553A", textColor: "#FFFFFF" },
  emergency_low: { bgColor: "#FFF4CC", textColor: "#4A3600" },
  emergency_medium: { bgColor: "#F59E0B", textColor: "#1F1300" },
  emergency_high: { bgColor: "#B3261E", textColor: "#FFFFFF" },
};

export const isEmergencyKind = (k: AnnouncementKind) => k !== "general";
