// โครงสร้างฐานข้อมูล evt-ad-content (Supabase Postgres)
// - ข้อมูลโครงการ/สาย/ป้าย เป็น "สำเนาอ้างอิง" sync จาก Station API ของ evt-fleet-mangement — ห้ามแก้ที่นี่
// - ไฟล์สื่อเก็บใน Cloudflare R2 — ตารางนี้เก็บแค่ object key + metadata
// - PDPA: เก็บข้อมูลส่วนบุคคลให้น้อยที่สุด · ไม่เก็บข้อมูลผู้โดยสาร · พิกัดดิบของรถเก็บได้ตั้งแต่ AD-175 (Ahanthrik ยืนยัน 2026-12-14) เก็บสั้นตาม LOCATION_LOG_RETENTION_DAYS
import { sql } from "drizzle-orm";
import {
  bigint,
  bigserial,
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import {
  ANNOUNCEMENT_KINDS,
  APPROVAL_STATUSES,
  CAMPAIGN_KINDS,
  CAMPAIGN_STATUSES,
  CHANNELS,
  DEVICE_TYPES,
  MEDIA_KINDS,
  USER_ROLES,
} from "@evt/ad-shared";

const ts = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => ts("created_at").notNull().defaultNow();
const updatedAt = () =>
  ts("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

// ─── enums ────────────────────────────────────────────────────────────────
export const deviceType = pgEnum("device_type", DEVICE_TYPES);
export const channel = pgEnum("channel", CHANNELS);
export const campaignKind = pgEnum("campaign_kind", CAMPAIGN_KINDS);
export const campaignStatus = pgEnum("campaign_status", CAMPAIGN_STATUSES);
export const approvalStatus = pgEnum("approval_status", APPROVAL_STATUSES);
export const mediaKind = pgEnum("media_kind", MEDIA_KINDS);
export const announcementKind = pgEnum("announcement_kind", ANNOUNCEMENT_KINDS);
export const userRole = pgEnum("user_role", USER_ROLES);

// ─── ข้อมูลอ้างอิงจาก evt-fleet-mangement (sync ด้วย cron) ──────────────────
export const projectRefs = pgTable("project_refs", {
  projectCode: text("project_code").primaryKey(),
  name: text("name").notNull(),
  /** false = ไม่พบใน Station API รอบล่าสุด (ไม่ลบ เพราะมีแคมเปญ/log อ้างอยู่) */
  active: boolean("active").notNull().default(true),
  syncedAt: ts("synced_at").notNull().defaultNow(),
});

export const routeRefs = pgTable(
  "route_refs",
  {
    routeId: integer("route_id").primaryKey(),
    projectCode: text("project_code")
      .notNull()
      .references(() => projectRefs.projectCode),
    name: text("name").notNull(),
    color: text("color"),
    active: boolean("active").notNull().default(true),
    syncedAt: ts("synced_at").notNull().defaultNow(),
  },
  (t) => [index("route_refs_project_idx").on(t.projectCode)],
);

export const stopRefs = pgTable(
  "stop_refs",
  {
    stopId: integer("stop_id").primaryKey(),
    projectCode: text("project_code")
      .notNull()
      .references(() => projectRefs.projectCode),
    nameTh: text("name_th").notNull(),
    nameEn: text("name_en"),
    lon: doublePrecision("lon").notNull(),
    lat: doublePrecision("lat").notNull(),
    active: boolean("active").notNull().default(true),
    syncedAt: ts("synced_at").notNull().defaultNow(),
  },
  (t) => [index("stop_refs_project_idx").on(t.projectCode)],
);

export const routeStopRefs = pgTable(
  "route_stop_refs",
  {
    routeId: integer("route_id")
      .notNull()
      .references(() => routeRefs.routeId, { onDelete: "cascade" }),
    stopId: integer("stop_id")
      .notNull()
      .references(() => stopRefs.stopId, { onDelete: "cascade" }),
    sequence: integer("sequence").notNull(),
  },
  (t) => [primaryKey({ columns: [t.routeId, t.sequence] }), index("route_stop_refs_stop_idx").on(t.stopId)],
);

// ─── ผู้ใช้หลังบ้าน (session ของระบบเอง ไม่ใช้ Supabase Auth — แบบ evt-office) ─
export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** login แบบบัญชีของระบบเอง (ใช้เมื่อไม่ได้ตั้ง EVT_OFFICE_API_URL เช่น dev/test) */
  email: text("email").unique(),
  /** login ด้วยบัญชี evt-office (AD-117) — username ใน portal.evthai.com (ตัวพิมพ์เล็ก) */
  evtUsername: text("evt_username").unique(),
  displayName: text("display_name").notNull(),
  /** null = บัญชี evt-office (รหัสผ่านอยู่ที่ evt-office ไม่เก็บที่นี่) */
  passwordHash: text("password_hash"),
  role: userRole("role").notNull(),
  active: boolean("active").notNull().default(true),
  /** true = ใช้รหัสชั่วคราวอยู่ (สร้างใหม่/รีเซ็ต) — ต้องตั้งรหัสใหม่ก่อนใช้เมนูอื่น */
  mustChangePassword: boolean("must_change_password").notNull().default(false),
  lastLoginAt: ts("last_login_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** project_admin เห็น/จัดการได้เฉพาะโครงการในตารางนี้ */
export const userProjects = pgTable(
  "user_projects",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    projectCode: text("project_code")
      .notNull()
      .references(() => projectRefs.projectCode),
  },
  (t) => [primaryKey({ columns: [t.userId, t.projectCode] })],
);

export const sessions = pgTable(
  "sessions",
  {
    /** sha256 ของ token ใน cookie — ไม่เก็บ token ตรงๆ */
    tokenHash: text("token_hash").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: ts("expires_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user_idx").on(t.userId), index("sessions_expires_idx").on(t.expiresAt)],
);

// ─── หมวดหมู่ + การบล็อกต่อโครงการ ────────────────────────────────────────
export const categories = pgTable("categories", {
  code: text("code").primaryKey(),
  nameTh: text("name_th").notNull(),
  nameEn: text("name_en"),
});

/** โครงการนี้ห้ามแสดงโฆษณาหมวดนี้ (เช่น มหาวิทยาลัยห้ามแอลกอฮอล์) */
export const projectCategoryBlocks = pgTable(
  "project_category_blocks",
  {
    projectCode: text("project_code")
      .notNull()
      .references(() => projectRefs.projectCode),
    categoryCode: text("category_code")
      .notNull()
      .references(() => categories.code),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.projectCode, t.categoryCode] })],
);

/** การตั้งค่ารายโครงการ */
export const projectSettings = pgTable("project_settings", {
  projectCode: text("project_code")
    .primaryKey()
    .references(() => projectRefs.projectCode),
  /** true = โฆษณาเชิงพาณิชย์ต้องให้โครงการกดอนุมัติก่อนขึ้น */
  requireAdApproval: boolean("require_ad_approval").notNull().default(true),
  /** สัดส่วนเวลาใน loop ที่กันไว้ให้คอนเทนต์ของโครงการ (0–100) */
  prSharePercent: smallint("pr_share_percent").notNull().default(30),
  updatedAt: updatedAt(),
});

// ─── ผู้ลงโฆษณา / แคมเปญ ─────────────────────────────────────────────────
/** เก็บเฉพาะชื่อองค์กร — ข้อมูลผู้ติดต่อ (ข้อมูลส่วนบุคคล) อยู่ในระบบขาย ไม่เก็บที่นี่ */
export const advertisers = pgTable("advertisers", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  /**
   * ผู้ลงโฆษณาที่แทนโครงการ (AD-124) — เจ้าของสื่อ/แคมเปญคอนเทนต์โครงการ · null = ผู้ลงโฆษณาทั่วไป
   * สร้างอัตโนมัติเมื่อ sync โครงการ · ผู้ดูแลโครงการเห็นเฉพาะของโครงการตัวเอง
   */
  projectCode: text("project_code")
    .unique()
    .references(() => projectRefs.projectCode),
  /** ผู้ลงโฆษณาของ EVT เอง (ประกาศระบบ) — มีได้แถวเดียว */
  isEvt: boolean("is_evt").notNull().default(false),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
});

export const campaigns = pgTable(
  "campaigns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: campaignKind("kind").notNull(),
    name: text("name").notNull(),
    /** project_pr: โครงการเจ้าของ (บังคับ) · อื่นๆ: null */
    ownerProjectCode: text("owner_project_code").references(() => projectRefs.projectCode),
    advertiserId: uuid("advertiser_id").references(() => advertisers.id),
    categoryCode: text("category_code").references(() => categories.code),
    status: campaignStatus("status").notNull().default("draft"),
    startsAt: ts("starts_at").notNull(),
    endsAt: ts("ends_at"),
    /** ช่วงเวลาในวัน (เวลาไทย, "HH:mm") — null = ทั้งวัน */
    dailyStart: text("daily_start"),
    dailyEnd: text("daily_end"),
    /** bitmask: bit0 = อาทิตย์ ... bit6 = เสาร์ */
    daysOfWeek: smallint("days_of_week").notNull().default(127),
    maxPlaysPerHour: integer("max_plays_per_hour"),
    /** เสียงตามสาย: เล่นเมื่อรถอยู่ในรัศมีนี้ของป้ายที่ target (เมตร) — null = ไม่ใช้ geofence */
    geofenceRadiusM: integer("geofence_radius_m"),
    /** เหตุผลล่าสุดจากผู้อนุมัติฝั่ง EVT (เช่น ตอนปฏิเสธ) — ประวัติเต็มอยู่ใน audit_logs */
    reviewNote: text("review_note"),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("campaigns_status_idx").on(t.status, t.startsAt)],
);

/**
 * campaign ลงที่ไหน — แต่ละแถวคือขอบเขตหนึ่ง (กว้างไปแคบ):
 * project เท่านั้น = ทั้งโครงการ · + route = สายนั้น · + stop = ป้ายนั้น · + device = เครื่องนั้น
 */
export const campaignTargets = pgTable(
  "campaign_targets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    projectCode: text("project_code")
      .notNull()
      .references(() => projectRefs.projectCode),
    routeId: integer("route_id").references(() => routeRefs.routeId),
    stopId: integer("stop_id").references(() => stopRefs.stopId),
    deviceId: uuid("device_id").references(() => devices.id, { onDelete: "cascade" }),
  },
  (t) => [index("campaign_targets_campaign_idx").on(t.campaignId), index("campaign_targets_project_idx").on(t.projectCode)],
);

/** การอนุมัติโฆษณา network_ad รายโครงการ (เมื่อ project_settings.require_ad_approval = true) */
export const campaignProjectApprovals = pgTable(
  "campaign_project_approvals",
  {
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    projectCode: text("project_code")
      .notNull()
      .references(() => projectRefs.projectCode),
    status: approvalStatus("status").notNull().default("pending"),
    note: text("note"),
    decidedBy: uuid("decided_by").references(() => users.id),
    decidedAt: ts("decided_at"),
  },
  (t) => [primaryKey({ columns: [t.campaignId, t.projectCode] })],
);

// ─── สื่อ (ไฟล์อยู่ใน R2) / creative ──────────────────────────────────────
export const mediaAssets = pgTable("media_assets", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** สื่ออยู่ภายใต้ผู้ลงโฆษณา (AD-124) — null = สื่อเก่าก่อนมีกติกานี้ */
  advertiserId: uuid("advertiser_id").references(() => advertisers.id),
  r2Key: text("r2_key").notNull().unique(),
  kind: mediaKind("kind").notNull(),
  mime: text("mime").notNull(),
  originalName: text("original_name").notNull(),
  bytes: bigint("bytes", { mode: "number" }).notNull(),
  /** ยืนยันหลังอัปโหลดเสร็จ — null = ยังอัปโหลดไม่เสร็จ/ยังไม่ตรวจ ห้ามใช้ */
  sha256: text("sha256"),
  durationMs: integer("duration_ms"),
  width: integer("width"),
  height: integer("height"),
  gainDb: real("gain_db"),
  uploadedBy: uuid("uploaded_by").references(() => users.id),
  createdAt: createdAt(),
  /** ลบแบบ soft — object ใน R2 ถูกลบโดยงาน cron หลังพ้นระยะเก็บ */
  deletedAt: ts("deleted_at"),
  /** งาน purge-media ลบ object ใน R2 แล้ว (แถวยังอยู่เพราะ creative/play log อ้างถึง) */
  purgedAt: ts("purged_at"),
});

export const creatives = pgTable(
  "creatives",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    channel: channel("channel").notNull(),
    mediaId: uuid("media_id").references(() => mediaAssets.id),
    /** ข้อความวิ่ง / คำบรรยาย */
    text: text("text"),
    lang: text("lang"),
    active: boolean("active").notNull().default(true),
    // ─── ตั้งค่าการเล่น (AD-128) — แก้ได้ตลอด ไม่ต้องอนุมัติใหม่ (ไม่เปลี่ยนเนื้อหา · วันที่อยู่ในช่วงของแคมเปญเสมอ) ───
    /** ภาพ: เวลาแสดง (ms) ของชิ้นนี้ · null = ใช้ค่าที่ตั้งไว้ที่สื่อ */
    displayMs: integer("display_ms"),
    /** ลำดับในแคมเปญ (น้อย = ก่อน) */
    sortOrder: integer("sort_order").notNull().default(0),
    /** ช่วงวันที่ของชิ้นนี้ (00:00 เวลาไทย, ends_at = วันถัดจากวันสุดท้าย) · null = ตามแคมเปญ */
    startsAt: ts("starts_at"),
    endsAt: ts("ends_at"),
    createdAt: createdAt(),
  },
  (t) => [index("creatives_campaign_idx").on(t.campaignId)],
);

// ─── เพลงพื้นหลัง (AD-177) ─────────────────────────────────────────────────
/**
 * เพลงที่แอป StationAnnouncer/StationBoard เล่นตอนไม่มีโฆษณาหรือโฆษณาไม่มีเสียง — ของระบบ ไม่ใช่ของผู้ลงโฆษณา
 * (media_assets.advertiser_id = null) · license_note บังคับ: เปิดเพลงบนรถ/ที่ป้าย = เผยแพร่ต่อสาธารณะ ต้องมีสิทธิ์
 */
export const musicTracks = pgTable("music_tracks", {
  id: uuid("id").primaryKey().defaultRandom(),
  mediaId: uuid("media_id")
    .notNull()
    .references(() => mediaAssets.id),
  title: text("title").notNull(),
  /** ที่มาของสิทธิ์เปิดในที่สาธารณะ เช่น "royalty-free จาก X license #..." */
  licenseNote: text("license_note").notNull(),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
  /** ลบแบบ soft — ไม่อยู่ใน playlist ของแอปอีก · ไฟล์ถูกลบโดย purge-media หลังลบ media */
  deletedAt: ts("deleted_at"),
});

/** playlist ต่อโครงการ — position น้อย = เล่นก่อน */
export const musicTrackProjects = pgTable(
  "music_track_projects",
  {
    trackId: uuid("track_id")
      .notNull()
      .references(() => musicTracks.id, { onDelete: "cascade" }),
    projectCode: text("project_code")
      .notNull()
      .references(() => projectRefs.projectCode),
    position: integer("position").notNull(),
  },
  (t) => [primaryKey({ columns: [t.trackId, t.projectCode] }), index("music_track_projects_project_idx").on(t.projectCode, t.position)],
);

/**
 * ตั้งค่าการเล่นเพลงต่อโครงการ (AD-178) — แอปได้เป็น `playback` ใน GET /api/station/projects/:code/music
 * ไม่มีแถว = ค่าเริ่มต้น (MUSIC_PLAYBACK_DEFAULTS ใน @evt/ad-shared): เปิด ทุกเครื่อง 50 % ทั้งวัน เล่นต่อเนื่อง
 */
export const musicProjectSettings = pgTable("music_project_settings", {
  projectCode: text("project_code")
    .primaryKey()
    .references(() => projectRefs.projectCode),
  enabled: boolean("enabled").notNull().default(true),
  /** true = จอในรถทุกเครื่องของโครงการ · false = เฉพาะเครื่องใน music_project_devices */
  allDevices: boolean("all_devices").notNull().default(true),
  /** ระดับเสียงเริ่มต้น 0–100 % */
  defaultVolumePct: smallint("default_volume_pct").notNull().default(50),
  /** บันทึกระดับเสียงจากเว็บล่าสุดเมื่อไร — แอปใช้ค่าเมื่อเวลานี้เปลี่ยน · null = เว็บยังไม่เคยตั้ง */
  volumeSetAt: ts("volume_set_at"),
  /** ช่วงเวลาเล่น (เวลาไทย "HH:MM") 0–4 ช่วง · [] = ทั้งวัน */
  hours: jsonb("hours").$type<{ start: string; end: string }[]>().notNull().default([]),
  /** เล่นกี่เพลงแล้วพัก — null ทั้งคู่ = เล่นต่อเนื่อง */
  tracksPerSet: smallint("tracks_per_set"),
  restMinutes: smallint("rest_minutes"),
  updatedAt: ts("updated_at").notNull().defaultNow(),
  updatedBy: uuid("updated_by").references(() => users.id),
});

/** จอในรถที่เลือกให้เล่นเพลง (ใช้เมื่อ all_devices = false) — ลบเครื่องออกจากรายการ = หายจากที่นี่ด้วย */
export const musicProjectDevices = pgTable(
  "music_project_devices",
  {
    projectCode: text("project_code")
      .notNull()
      .references(() => projectRefs.projectCode),
    installId: text("install_id")
      .notNull()
      .references(() => appInstalls.installId, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.projectCode, t.installId] })],
);

// ─── อุปกรณ์ ──────────────────────────────────────────────────────────────
/**
 * key ของแอป StationAnnouncer (AD-126) — key เดียวใช้ได้ทุกโครงการ ฝังในแอปตอน build (แอปเลือกโครงการเอง)
 * อ่านโฆษณาได้อย่างเดียว · มีได้หลายอันพร้อมกัน เพื่อหมุน key โดยไม่ตัดรถที่ยังใช้แอปเวอร์ชันเดิม · ยกเลิกแทนลบ
 */
export const appApiKeys = pgTable("app_api_keys", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** ชื่อไว้จำ เช่น "StationAnnouncer 2026-11" */
  label: text("label").notNull(),
  /** sha256 ของ key — ตัว key แสดงครั้งเดียวตอนออก */
  keyHash: text("key_hash").notNull().unique(),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
  lastUsedAt: ts("last_used_at"),
  revokedAt: ts("revoked_at"),
});

/**
 * เวอร์ชันของแอป StationAnnouncer ที่ให้เครื่องอัปเดตตัวเอง (AD-131) — APK อยู่ใน R2 (private)
 * เครื่องได้ "เวอร์ชันล่าสุด" = version_code สูงสุดที่อัปโหลดเสร็จและยังไม่ยกเลิก · ติดตั้งได้เมื่อสูงกว่าที่เครื่องมี (Android ลดเวอร์ชันไม่ได้)
 */
export const appReleases = pgTable("app_releases", {
  id: uuid("id").primaryKey().defaultRandom(),
  versionCode: integer("version_code").notNull().unique(),
  versionName: text("version_name").notNull(),
  notes: text("notes"),
  r2Key: text("r2_key").notNull().unique(),
  bytes: bigint("bytes", { mode: "number" }).notNull(),
  /** null = ยังอัปโหลดไม่เสร็จ */
  sha256: text("sha256"),
  uploadedBy: uuid("uploaded_by").references(() => users.id),
  createdAt: createdAt(),
  /** ยกเลิกแล้ว = เครื่องไม่ได้เวอร์ชันนี้อีก (เครื่องที่ติดตั้งไปแล้วไม่ถูกถอย) */
  revokedAt: ts("revoked_at"),
});

/**
 * เครื่องที่ติดตั้งแอป StationAnnouncer และมาขอโฆษณา (AD-127) — บันทึกทุกครั้งที่ขอ
 * install_id = UUID ที่แอปสุ่มตอนติดตั้ง (ไม่ใช่รหัสฮาร์ดแวร์ · ลงแอปใหม่ = รหัสใหม่) · ไม่มีพิกัด/ข้อมูลคนขับ (PDPA)
 */
export const appInstalls = pgTable("app_installs", {
  id: uuid("id").primaryKey().defaultRandom(),
  installId: text("install_id").notNull().unique(),
  /** โครงการที่ขอโฆษณาครั้งล่าสุด (เครื่องเปลี่ยนโครงการได้ในแอป) */
  projectCode: text("project_code").references(() => projectRefs.projectCode),
  appVersion: text("app_version"),
  /** ชื่อที่ผู้ดูแลตั้ง เช่น "รถ 12 สาย 1" — ให้รู้ว่าเป็นคันไหน */
  label: text("label"),
  /** จำนวนโฆษณาที่ได้รอบล่าสุด */
  lastAdCount: integer("last_ad_count"),
  firstSeenAt: createdAt(),
  lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
  // ─── ลงทะเบียนเครื่อง (AD-134) — แอปลงทะเบียนเองตอนเปิดครั้งแรก ได้ device key อัตโนมัติ ───
  /** sha256 ของ device key ที่ออกให้เครื่องนี้ · null = ยังไม่ลงทะเบียน (แอปเวอร์ชันก่อน) */
  deviceKeyHash: text("device_key_hash").unique(),
  /** รุ่นเครื่อง (Build.MODEL) — ไม่ใช่ข้อมูลส่วนบุคคล */
  model: text("model"),
  /** ผู้ดูแลกำหนดจากเว็บ: โครงการและเส้นทางที่แอปเปิดให้ (คนขับเปลี่ยนเองได้) */
  assignedProjectCode: text("assigned_project_code").references(() => projectRefs.projectCode),
  assignedRouteId: integer("assigned_route_id").references(() => routeRefs.routeId),
  /** เส้นทางที่เครื่องรายงานว่าเปิดอยู่ตอนถามสถานะล่าสุด */
  currentRouteId: integer("current_route_id"),
  /** ผู้ดูแลกด "สั่งอัพเดตโฆษณา" ล่าสุด — แอปอัพเดตเมื่อค่านี้ใหม่กว่าที่เคยทำ */
  adsRefreshAt: ts("ads_refresh_at"),
  /** ปิดใช้ = key ใช้ไม่ได้ แอปไม่ได้โฆษณา/คำสั่ง */
  disabledAt: ts("disabled_at"),
  // ─── ข้อมูลรถ (AD-160) — ข้อมูลของรถ/บริษัท ไม่ใช่ข้อมูลส่วนบุคคล ───
  /** เลขทะเบียนรถ — คนขับกรอกในแอป ส่งมาพร้อมเส้นทาง/สถานะ (เว็บแก้ไม่ได้) */
  plateNumber: text("plate_number"),
  /** เลข Chassis (เลขตัวถัง) — ผู้ดูแลกรอกบนเว็บ */
  chassisNumber: text("chassis_number"),
  /** คนขับกด "งดให้บริการ" ในแอปอยู่ */
  outOfService: boolean("out_of_service").notNull().default(false),
  /** เวลาที่สถานะให้บริการเปลี่ยนล่าสุด (ตามที่แอปรายงาน) */
  serviceChangedAt: ts("service_changed_at"),
  // ─── แบตเตอรี่โทรศัพท์ (AD-168) — ค่าล่าสุดที่แอปส่งมากับ device/state ทุกนาที · ไม่เก็บประวัติ · ไม่มีพิกัด ───
  /** 0–100 % */
  batteryPct: smallint("battery_pct"),
  /** กำลังชาร์จ (ต่อสายไฟในรถ) */
  batteryCharging: boolean("battery_charging"),
  batteryAt: ts("battery_at"),
  // ─── อัปเดตแอป (AD-169) — แอปรายงานมากับ device/state ทุกนาที ───
  /** versionCode ของแอปที่ติดตั้งอยู่ (แอปก่อน 1.0.5 ไม่ส่ง — ใช้ app_version แทน) */
  appVersionCode: integer("app_version_code"),
  /** เครื่องตั้งเป็น Device Owner = ติดตั้งเวอร์ชันใหม่เงียบได้เสมอ */
  deviceOwner: boolean("device_owner"),
  /** versionCode ที่ดาวน์โหลดและตรวจแล้ว รอติดตั้ง (รอคนขับกด) · null = ไม่มี */
  updateReadyCode: integer("update_ready_code"),
  /** ข้อความผิดพลาดล่าสุดตอนติดตั้ง · null = ไม่มี */
  updateError: text("update_error"),
  updateReportedAt: ts("update_reported_at"),
  /** ผู้ดูแลกด "สั่งอัปเดตแอป" ล่าสุด — แอปเช็กเวอร์ชันทันทีเมื่อค่านี้ใหม่กว่าที่เคยทำ */
  appUpdateAt: ts("app_update_at"),
  /** บันทึกแบตลง app_battery_logs ล่าสุดเมื่อไร (AD-170) — บันทึกทุก BATTERY_LOG_EVERY_MIN นาที ไม่ใช่ทุกครั้งที่ถาม */
  batteryLoggedAt: ts("battery_logged_at"),
  // ─── ตำแหน่งล่าสุด (AD-175) — จุดใหม่สุดที่แอปส่งมา ───
  locationLat: doublePrecision("location_lat"),
  locationLng: doublePrecision("location_lng"),
  /** ความแม่นยำ (เมตร) */
  locationAccuracyM: real("location_accuracy_m"),
  locationAt: ts("location_at"),
});

/**
 * พิกัดดิบจากแอป (AD-175) — ทุก ~30 วินาทีขณะเปิดเส้นทาง ส่งเป็นชุดพร้อมรอบถามสถานะ · เก็บ LOCATION_LOG_RETENTION_DAYS วัน
 * องศาทศนิยม WGS84 · ความเร็ว km/h · ทิศ 0–360° · ลบเครื่องออกจากรายการ = พิกัดหายด้วย
 */
export const appLocationLogs = pgTable(
  "app_location_logs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    appInstallId: uuid("app_install_id")
      .notNull()
      .references(() => appInstalls.id, { onDelete: "cascade" }),
    /** เวลาที่ได้พิกัด (จากเครื่อง) */
    at: ts("at").notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    accuracyM: real("accuracy_m"),
    speedKmh: real("speed_kmh"),
    bearing: real("bearing"),
    /** เส้นทางที่เปิดอยู่ตอนได้พิกัด */
    routeId: integer("route_id"),
  },
  (t) => [uniqueIndex("app_location_logs_install_at_idx").on(t.appInstallId, t.at), index("app_location_logs_at_idx").on(t.at)],
);

/**
 * ประวัติแบตเตอรี่โทรศัพท์ (AD-170) — ทุก ~5 นาทีขณะเปิดแอป เก็บ 30 วัน · ใช้ดูแนวโน้มและหาวิธีประหยัดแบต
 * ข้อมูลของเครื่อง ไม่ใช่ข้อมูลส่วนบุคคล · ไม่มีพิกัด · ลบเครื่องออกจากรายการ = ประวัติแบตหายด้วย (ไม่ใช่ข้อมูลออกบิล)
 */
export const appBatteryLogs = pgTable(
  "app_battery_logs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    appInstallId: uuid("app_install_id")
      .notNull()
      .references(() => appInstalls.id, { onDelete: "cascade" }),
    at: ts("at").notNull(),
    pct: smallint("pct").notNull(),
    charging: boolean("charging"),
    /** แหล่งไฟ: ac (ที่ชาร์จ) · usb (พอร์ตในรถ/คอมพิวเตอร์) · wireless · none */
    plugged: text("plugged"),
    /** อุณหภูมิแบต (°C) */
    tempC: real("temp_c"),
    /** เปิดเส้นทางอยู่ (จอนำทาง + โฆษณา) */
    onRoute: boolean("on_route"),
    /** ต่อ USB HDMI dongle ส่งภาพขึ้นทีวีอยู่ */
    dongle: boolean("dongle"),
    /** เส้นทางที่เปิดอยู่ (AD-174) — ไม่ผูก FK: เส้นทางถูกลบได้แต่ประวัติยังอยู่ */
    routeId: integer("route_id"),
    /** เวอร์ชันแอปตอนบันทึก (AD-174) — เทียบแบตก่อน/หลังอัปเดตแอป */
    appVersion: text("app_version"),
  },
  (t) => [index("app_battery_logs_install_at_idx").on(t.appInstallId, t.at), index("app_battery_logs_at_idx").on(t.at)],
);

/** สรุปแบตรายวันต่อเครื่อง (วันตามเวลาไทย, AD-170) — เก็บถาวร · งาน rollup-plays สรุปใหม่ 2 วันล่าสุดทุกชั่วโมง */
export const appBatteryDaily = pgTable(
  "app_battery_daily",
  {
    day: date("day").notNull(),
    appInstallId: uuid("app_install_id")
      .notNull()
      .references(() => appInstalls.id, { onDelete: "cascade" }),
    samples: integer("samples").notNull(),
    minPct: smallint("min_pct").notNull(),
    maxPct: smallint("max_pct").notNull(),
    avgPct: real("avg_pct").notNull(),
    /** แบตลดเฉลี่ย %/ชม. ช่วงไม่เสียบไฟ (null = ไม่มีช่วงไม่เสียบไฟพอคำนวณ) */
    drainPctPerHour: real("drain_pct_per_hour"),
    /** ช่วงเปิดเส้นทาง / ต่อ dongle แยก เพื่อดูว่าอะไรกินแบต */
    drainOnRoutePctPerHour: real("drain_on_route_pct_per_hour"),
    drainDonglePctPerHour: real("drain_dongle_pct_per_hour"),
    unpluggedMinutes: integer("unplugged_minutes").notNull(),
    chargingMinutes: integer("charging_minutes").notNull(),
    /** เสียบไฟอยู่แต่แบตยังลด (ไฟจากรถไม่พอ) */
    chargingDrainMinutes: integer("charging_drain_minutes").notNull(),
    /** จำนวนครั้งที่ลดลงต่ำกว่า 20% */
    lowEvents: integer("low_events").notNull(),
    maxTempC: real("max_temp_c"),
  },
  (t) => [primaryKey({ columns: [t.day, t.appInstallId] })],
);

export const devices = pgTable(
  "devices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** รหัสที่คนอ่านได้ เช่น ANN-CU-012, SIGN-CU-S05 */
    code: text("code").notNull().unique(),
    type: deviceType("type").notNull(),
    projectCode: text("project_code")
      .notNull()
      .references(() => projectRefs.projectCode),
    /** จอป้าย: ป้ายที่ติดตั้ง */
    stopId: integer("stop_id").references(() => stopRefs.stopId),
    /** เสียงตามสาย: เลขรถตามระบบ fleet (อ้างอิงเท่านั้น) */
    vehicleRef: text("vehicle_ref"),
    /** sha256 ของ device key — ตัว key แสดงครั้งเดียวตอนสร้าง */
    keyHash: text("key_hash").notNull().unique(),
    /** token FCM สำหรับประกาศฉุกเฉิน */
    fcmToken: text("fcm_token"),
    appVersion: text("app_version"),
    lastManifestEtag: text("last_manifest_etag"),
    lastSeenAt: ts("last_seen_at"),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index("devices_project_idx").on(t.projectCode)],
);

// ─── ประกาศฉุกเฉิน (AD-207) ───────────────────────────────────────────────
/** ข้อความด่วนที่อุปกรณ์ในโครงการต้องเล่น/แสดงทันที — ส่งใน manifest (priority 1) + FCM ปลุกให้ sync */
export const emergencyBroadcasts = pgTable(
  "emergency_broadcasts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectCode: text("project_code")
      .notNull()
      .references(() => projectRefs.projectCode),
    message: text("message").notNull(),
    /** ชื่อไว้เรียกในรายการประกาศที่บันทึกไว้ (AD-149) — ไม่ตั้ง = ใช้ข้อความ */
    name: text("name"),
    /** ทั่วไป หรือฉุกเฉิน 3 ระดับ (AD-144) — ประกาศก่อนหน้านี้ทั้งหมดเป็นฉุกเฉินเต็มจอ = emergency_high */
    kind: announcementKind("kind").notNull().default("emergency_high"),
    /**
     * ขึ้นที่ไหน (AD-136) — ว่างทั้งคู่ = ทุกอุปกรณ์ในโครงการ · route_ids = เฉพาะรถแอป StationAnnouncer ที่เปิดเส้นทางเหล่านี้อยู่
     * app_install_ids = เฉพาะเครื่องแอปเหล่านี้ · ตั้งไว้อย่างใดอย่างหนึ่ง = จอป้าย (manifest) ไม่ได้ประกาศนี้
     */
    routeIds: integer("route_ids").array(),
    appInstallIds: uuid("app_install_ids").array(),
    /** รูปหรือวิดีโอแนบ (AD-137) — ไฟล์ใน R2 · ขึ้นเต็มจอในรถพร้อมข้อความ · จอป้ายได้เฉพาะข้อความ */
    mediaR2Key: text("media_r2_key"),
    mediaKind: mediaKind("media_kind"),
    mediaMime: text("media_mime"),
    mediaBytes: bigint("media_bytes", { mode: "number" }),
    mediaSha256: text("media_sha256"),
    /**
     * ช่วงที่ขึ้น (AD-149): starts_at–expires_at · ในช่วงนั้นขึ้นเฉพาะวันใน days_of_week (bit0 = อาทิตย์) และเวลาในวัน
     * daily_start–daily_end (เวลาไทย "HH:mm", ไม่ข้ามเที่ยงคืน; null = ทั้งวัน) — ส่งทันที = starts_at ตอนส่ง ไม่จำกัดวัน/เวลา
     */
    startsAt: ts("starts_at").notNull().defaultNow(),
    expiresAt: ts("expires_at").notNull(),
    dailyStart: text("daily_start"),
    dailyEnd: text("daily_end"),
    daysOfWeek: smallint("days_of_week").notNull().default(127),
    /** ปิดไว้ (ยกเลิก) — เปิดกลับได้ถ้ายังไม่หมดช่วง (AD-149) */
    cancelledAt: ts("cancelled_at"),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("emergency_broadcasts_project_idx").on(t.projectCode, t.expiresAt)],
);

/** สีพื้นหลัง/ตัวหนังสือของประกาศแต่ละประเภท (AD-144) — ไม่มีแถว = ใช้ ANNOUNCEMENT_DEFAULT_STYLES */
export const announcementStyles = pgTable("announcement_styles", {
  kind: announcementKind("kind").primaryKey(),
  bgColor: text("bg_color").notNull(),
  textColor: text("text_color").notNull(),
  updatedBy: uuid("updated_by").references(() => users.id),
  updatedAt: updatedAt(),
});

// ─── Proof-of-play ────────────────────────────────────────────────────────
/**
 * log ดิบ — งาน cron สรุปเป็น play_daily แล้วลบแถวที่เก่ากว่าระยะเก็บ
 * ถ้าข้อมูลโตมาก: เปลี่ยนเป็น partition รายเดือนด้วย migration SQL (drizzle-kit ยังไม่สร้าง partition ให้)
 */
export const playLogs = pgTable(
  "play_logs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    deviceId: uuid("device_id")
      .notNull()
      .references(() => devices.id),
    clientLogId: text("client_log_id").notNull(),
    creativeId: uuid("creative_id")
      .notNull()
      .references(() => creatives.id),
    startedAt: ts("started_at").notNull(),
    playedMs: integer("played_ms").notNull(),
    completed: boolean("completed").notNull(),
    nearStopId: integer("near_stop_id"),
    receivedAt: ts("received_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("play_logs_dedupe_idx").on(t.deviceId, t.clientLogId),
    index("play_logs_started_idx").on(t.startedAt),
  ],
);

/** สรุปรายวัน (วันตามเวลาไทย) — ใช้ทำรายงาน/ออกบิล */
export const playDaily = pgTable(
  "play_daily",
  {
    day: date("day").notNull(),
    deviceId: uuid("device_id")
      .notNull()
      .references(() => devices.id),
    creativeId: uuid("creative_id")
      .notNull()
      .references(() => creatives.id),
    plays: integer("plays").notNull(),
    completedPlays: integer("completed_plays").notNull(),
    totalMs: bigint("total_ms", { mode: "number" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.deviceId, t.creativeId] })],
);

/**
 * Proof-of-play ของแอป StationAnnouncer (AD-163) — ผูกกับ install_id (UUID ที่แอปสุ่มตอนติดตั้ง) ไม่ใช่ FK ไป app_installs
 * เพราะลบเครื่องออกจากรายการแล้วยอดเล่นที่ใช้ออกบิลต้องยังอยู่ · แอปที่ลงทะเบียนกลับมาใช้ install_id เดิม
 * project_code = โครงการที่แอปเปิดอยู่ตอนเล่น (คนขับเปลี่ยนโครงการได้) · ไม่มีพิกัด/ข้อมูลผู้โดยสาร
 */
export const appPlayLogs = pgTable(
  "app_play_logs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    installId: text("install_id").notNull(),
    clientLogId: text("client_log_id").notNull(),
    creativeId: uuid("creative_id")
      .notNull()
      .references(() => creatives.id),
    projectCode: text("project_code")
      .notNull()
      .references(() => projectRefs.projectCode),
    /** เส้นทางที่เปิดอยู่ตอนเล่น (ถ้ารู้) */
    routeId: integer("route_id"),
    startedAt: ts("started_at").notNull(),
    playedMs: integer("played_ms").notNull(),
    completed: boolean("completed").notNull(),
    receivedAt: ts("received_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("app_play_logs_dedupe_idx").on(t.installId, t.clientLogId),
    index("app_play_logs_started_idx").on(t.startedAt),
  ],
);

/** สรุปรายวันของแอป (วันตามเวลาไทย) — รายงานรวมกับ play_daily */
export const appPlayDaily = pgTable(
  "app_play_daily",
  {
    day: date("day").notNull(),
    installId: text("install_id").notNull(),
    creativeId: uuid("creative_id")
      .notNull()
      .references(() => creatives.id),
    projectCode: text("project_code")
      .notNull()
      .references(() => projectRefs.projectCode),
    plays: integer("plays").notNull(),
    completedPlays: integer("completed_plays").notNull(),
    totalMs: bigint("total_ms", { mode: "number" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.installId, t.creativeId, t.projectCode] }), index("app_play_daily_install_idx").on(t.installId)],
);

// ─── audit ────────────────────────────────────────────────────────────────
export const auditLogs = pgTable(
  "audit_logs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    userId: uuid("user_id").references(() => users.id),
    action: text("action").notNull(),
    entity: text("entity").notNull(),
    entityId: text("entity_id"),
    detail: text("detail"),
    at: ts("at").notNull().default(sql`now()`),
    /** ใครทำ (AD-155): user = คนในหลังบ้าน · system = cron/งานเบื้องหลัง · device = เครื่องในรถ (เช่น คนขับเลือกเส้นทางในแอป) */
    actorKind: text("actor_kind").notNull().default("user"),
    /** โครงการที่เกี่ยว — ใช้กรองให้ผู้ดูแลโครงการเห็นเฉพาะโครงการตัวเอง · null = ไม่ผูกโครงการ */
    projectCode: text("project_code"),
    /** ชื่อรายการ ณ ตอนบันทึก (ชื่อแคมเปญ/เครื่อง/ไฟล์) — อ่านได้แม้รายการถูกลบแล้ว */
    entityLabel: text("entity_label"),
    /** รายการแม่ (creative → campaign id, media → advertiser id) — แท็บ "ประวัติ" ของแม่รวมรายการลูกด้วย */
    parentId: text("parent_id"),
    /** ค่าเดิม → ค่าใหม่ ต่อฟิลด์ {field: [before, after]} — ห้ามมีรหัสผ่าน/key/token (audit() ตัดชื่อฟิลด์ต้องห้ามออก) */
    changes: jsonb("changes").$type<Record<string, [unknown, unknown]>>(),
  },
  (t) => [
    index("audit_logs_entity_idx").on(t.entity, t.entityId),
    index("audit_logs_at_idx").on(t.at.desc()),
    index("audit_logs_user_idx").on(t.userId, t.at),
    index("audit_logs_project_idx").on(t.projectCode, t.at),
    index("audit_logs_parent_idx").on(t.parentId),
  ],
);
