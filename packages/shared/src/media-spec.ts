// สเปกไฟล์สื่อ (D-5) — ใช้ตรวจทั้งใน browser ก่อนอัปโหลด และที่ API ตอนขอ URL
// ตัดสินแล้ว: ยาวไม่เกิน 30 s · 16:9 แนวนอน (จอป้าย) หรือแนวตั้ง 9:16 (ช่องโฆษณาในแอปจอในรถ, AD-125) ไม่เกิน 1920 px ด้านยาว · ยังรอ: ขนาดไฟล์สูงสุด (ใช้ค่าด้านล่างไปก่อน), ระดับเสียง (AD-502)
import type { MediaKind } from "./enums";

/** ชนิดที่อัปโหลดได้ — ไม่มีไฟล์เสียงล้วน (AD-122: จอในรถใช้ภาพ/วิดีโอ, เสียงมากับวิดีโอ) */
export const MEDIA_LIMITS = {
  video: { mimes: ["video/mp4"], maxBytes: 200 * 1024 * 1024 },
  image: { mimes: ["image/jpeg", "image/png", "image/webp"], maxBytes: 10 * 1024 * 1024 },
} as const satisfies Partial<Record<MediaKind, { mimes: readonly string[]; maxBytes: number }>>;
export type UploadKind = keyof typeof MEDIA_LIMITS;

export const MEDIA_SPEC = {
  /** ความยาวสูงสุดของวิดีโอ/เสียง และเวลาแสดงภาพสูงสุด (ms) */
  maxDurationMs: 30_000,
  /** เวลาแสดงภาพ (AD-123): ต่ำสุด / ค่าเริ่มต้น (ms) */
  minImageDisplayMs: 1_000,
  defaultImageDisplayMs: 10_000,
  /** จอเป้าหมาย — 16:9 แนวนอน · แนวตั้งใช้ค่าเดียวกันสลับด้าน (1080×1920) */
  screen: { width: 1920, height: 1080 },
  /** ด้านยาวต่ำสุดที่ยอมรับ (ขยายขึ้นจอแล้วยังดูได้) */
  minWidth: 1280,
  /** ยอมให้สัดส่วนคลาดจาก 16:9 ได้เท่านี้ (เช่น 1920×1088 จาก encoder) */
  aspectTolerance: 0.01,
} as const;

export type MediaMeta = { durationMs: number | null; width: number | null; height: number | null };

/** ข้อความภาษาไทยของทุกข้อที่ไม่ผ่าน · [] = ผ่าน */
export function mediaSpecProblems(kind: MediaKind, m: MediaMeta): string[] {
  const out: string[] = [];
  const { maxDurationMs, screen, minWidth, aspectTolerance, minImageDisplayMs } = MEDIA_SPEC;
  // ภาพ: durationMs = เวลาแสดงที่ผู้ใช้กำหนด (AD-123)
  if (kind === "image" && (m.durationMs == null || m.durationMs < minImageDisplayMs || m.durationMs > maxDurationMs))
    out.push(`เวลาแสดงภาพต้องอยู่ระหว่าง ${minImageDisplayMs / 1000}–${maxDurationMs / 1000} วินาที`);
  if (kind === "video" || kind === "audio") {
    if (m.durationMs == null) out.push("อ่านความยาวไฟล์ไม่ได้ — ตรวจว่าไฟล์เปิดเล่นได้ (วิดีโอควรเป็น H.264, เสียงเป็น MP3/AAC)");
    else if (m.durationMs > maxDurationMs) out.push(`ยาวเกิน ${maxDurationMs / 1000} วินาที (ไฟล์นี้ ${(m.durationMs / 1000).toFixed(1)} วินาที)`);
  }
  if (kind === "video" || kind === "image") {
    if (m.width == null || m.height == null) out.push("อ่านความละเอียดไม่ได้ — ตรวจว่าไฟล์เปิดได้ (วิดีโอควรเป็น H.264)");
    else {
      // เทียบด้านยาว/ด้านสั้น — ใช้ได้ทั้งแนวนอน 16:9 และแนวตั้ง 9:16
      const want = screen.width / screen.height;
      const long = Math.max(m.width, m.height);
      const short = Math.min(m.width, m.height);
      const size = `(ไฟล์นี้ ${m.width}×${m.height})`;
      if (Math.abs(long / short - want) / want > aspectTolerance) out.push(`ต้องเป็นแนวนอน 16:9 หรือแนวตั้ง 9:16 ${size}`);
      else if (long > screen.width) out.push(`ความละเอียดเกิน ${screen.width}×${screen.height} หรือ ${screen.height}×${screen.width} ${size}`);
      else if (long < minWidth) out.push(`ความละเอียดต่ำเกินไป — ด้านยาวอย่างน้อย ${minWidth} px ${size}`);
    }
  }
  return out;
}

/**
 * เพลงพื้นหลัง (AD-177) — อัปโหลดได้เฉพาะหน้า "เพลง" ไม่ใช่คลังสื่อของผู้ลงโฆษณา (โฆษณายังไม่มีไฟล์เสียงล้วน — AD-122)
 * ความยาวอ่านจาก <audio> ใน browser แล้วตรวจซ้ำที่ API
 */
export const MUSIC_LIMITS = {
  mimes: ["audio/mpeg", "audio/mp4", "audio/aac"],
  maxBytes: 30 * 1024 * 1024,
  maxDurationMs: 20 * 60_000,
} as const;

/** ข้อความภาษาไทยของทุกข้อที่ไม่ผ่าน · [] = ผ่าน */
export function musicSpecProblems(m: { mime: string; bytes: number; durationMs: number | null }): string[] {
  const out: string[] = [];
  if (!(MUSIC_LIMITS.mimes as readonly string[]).includes(m.mime)) out.push("รองรับเฉพาะ MP3, M4A หรือ AAC");
  if (m.bytes > MUSIC_LIMITS.maxBytes) out.push(`ไฟล์ใหญ่เกิน ${MUSIC_LIMITS.maxBytes / 1024 / 1024} MB`);
  if (m.durationMs == null || m.durationMs <= 0) out.push("อ่านความยาวเพลงไม่ได้ — ตรวจว่าไฟล์เปิดเล่นได้");
  else if (m.durationMs > MUSIC_LIMITS.maxDurationMs) out.push(`ยาวเกิน ${MUSIC_LIMITS.maxDurationMs / 60_000} นาที (ไฟล์นี้ ${(m.durationMs / 60_000).toFixed(1)} นาที)`);
  return out;
}
