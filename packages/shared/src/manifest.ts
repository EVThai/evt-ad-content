import { z } from "zod";
import { CAMPAIGN_KINDS, CHANNELS, DEVICE_TYPES, MEDIA_KINDS } from "./enums";

// Manifest = รายการคอนเทนต์ที่อุปกรณ์เครื่องหนึ่งต้องมีและเล่นได้ ณ ตอนนี้
// อุปกรณ์เรียก GET /api/device/manifest พร้อม If-None-Match → 304 ถ้าไม่มีอะไรเปลี่ยน
// ไฟล์สื่อดาวน์โหลดผ่าน GET /api/device/media/{mediaId} (redirect ไป R2 presigned URL) แล้วตรวจ sha256

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "ต้องเป็น HH:mm");

export const manifestMediaSchema = z.object({
  mediaId: z.uuid(),
  kind: z.enum(MEDIA_KINDS),
  mime: z.string(),
  bytes: z.number().int().nonnegative(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  /** วิดีโอ = ความยาวไฟล์ · ภาพ = เวลาแสดงที่กำหนดในหลังบ้าน (AD-123) · null = ไม่ทราบ */
  durationMs: z.number().int().nonnegative().nullable(),
  /** ปรับระดับเสียงตอนเล่น (dB) ให้ทุกไฟล์ดังเท่ากัน — null = ไม่ปรับ */
  gainDb: z.number().nullable(),
});

export const manifestItemSchema = z.object({
  creativeId: z.uuid(),
  campaignId: z.uuid(),
  campaignKind: z.enum(CAMPAIGN_KINDS),
  channel: z.enum(CHANNELS),
  /** ตาม PLAY_PRIORITY — น้อย = สำคัญกว่า */
  priority: z.number().int(),
  media: manifestMediaSchema.nullable(),
  /** ข้อความวิ่ง/คำบรรยาย (ถ้ามี) */
  text: z.string().nullable(),
  lang: z.string().nullable(),
  window: z.object({
    startsAt: z.iso.datetime({ offset: true }),
    endsAt: z.iso.datetime({ offset: true }).nullable(),
    /** ช่วงเวลาในแต่ละวัน (เวลาไทย) — null = ทั้งวัน */
    dailyStart: hhmm.nullable(),
    dailyEnd: hhmm.nullable(),
    /** bitmask วัน: bit0 = อาทิตย์ ... bit6 = เสาร์ · 127 = ทุกวัน */
    daysOfWeek: z.number().int().min(0).max(127),
  }),
  maxPlaysPerHour: z.number().int().positive().nullable(),
  /** เล่นเฉพาะเมื่อรถอยู่ใกล้ป้ายเหล่านี้ (เสียงตามสาย) — null = เล่นได้ทุกที่ */
  geofence: z
    .object({
      stopIds: z.array(z.number().int()),
      radiusM: z.number().int().positive(),
    })
    .nullable(),
});

export const deviceManifestSchema = z.object({
  schemaVersion: z.literal(1),
  generatedAt: z.iso.datetime({ offset: true }),
  device: z.object({
    id: z.uuid(),
    type: z.enum(DEVICE_TYPES),
    projectCode: z.string(),
  }),
  items: z.array(manifestItemSchema),
  /**
   * ประกาศฉุกเฉินที่ยังไม่หมดอายุ (AD-207) — สำคัญกว่าทุกอย่าง (PLAY_PRIORITY.emergency)
   * เสียงตามสาย: อ่านด้วย TTS ทันทีครั้งแรกที่เห็น id ใหม่ แล้วซ้ำตาม repeatEveryMin จนหมดอายุ · จอ: แสดงแถบข้อความจนหมดอายุ
   * ช่องนี้เพิ่มทีหลัง — แอปรุ่นเก่าที่ไม่รู้จักให้ข้ามได้
   */
  emergencies: z
    .array(
      z.object({
        id: z.uuid(),
        message: z.string(),
        lang: z.literal("th"),
        createdAt: z.iso.datetime({ offset: true }),
        expiresAt: z.iso.datetime({ offset: true }),
        repeatEveryMin: z.number().int().positive(),
      }),
    )
    .default([]),
});

export type ManifestMedia = z.infer<typeof manifestMediaSchema>;
export type ManifestItem = z.infer<typeof manifestItemSchema>;
export type DeviceManifest = z.infer<typeof deviceManifestSchema>;

// Proof-of-play — อุปกรณ์ส่งเป็นชุด (เก็บใน Room ระหว่างออฟไลน์)
export const playLogBatchSchema = z.object({
  logs: z
    .array(
      z.object({
        /** id ฝั่งอุปกรณ์ — กันส่งซ้ำ */
        clientLogId: z.string().min(1).max(64),
        creativeId: z.uuid(),
        startedAt: z.iso.datetime({ offset: true }),
        playedMs: z.number().int().nonnegative(),
        completed: z.boolean(),
        /** ป้ายที่อยู่ใกล้ที่สุดตอนเล่น (ถ้ารู้) — ไม่ส่งพิกัดดิบ */
        nearStopId: z.number().int().nullable().optional(),
      }),
    )
    .min(1)
    .max(500),
});
export type PlayLogBatch = z.infer<typeof playLogBatchSchema>;

/**
 * คำตอบของ POST /api/device/play-logs
 * - accepted: จำนวน log ที่รับ (รวมที่เคยส่งแล้ว — ส่งซ้ำได้)
 * - rejected: clientLogId ที่ไม่รับ เพราะ creative ไม่มีอยู่ หรือไม่ใช่ของโครงการอุปกรณ์นี้ — แอปลบทิ้งได้ ไม่ต้องส่งซ้ำ
 */
export type PlayLogBatchResponse = { accepted: number; rejected: string[] };
