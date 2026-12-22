// เพลงพื้นหลัง (AD-177) — แอป StationAnnouncer (บนรถ) และ StationBoard (ที่ป้าย) เล่นตอนไม่มีโฆษณาหรือโฆษณาไม่มีเสียง
// เพลงเป็นของระบบ (ไม่ใช่ของผู้ลงโฆษณา) — ไฟล์อยู่ใน media_assets (advertiser_id = null) แต่ไม่ขึ้นในคลังสื่อของผู้ลงโฆษณา
// ใช้ทั้ง API แอป (/api/station/projects/:code/music) และหน้า /music
import { and, asc, eq, inArray, isNotNull, isNull, notInArray, or, sql } from "drizzle-orm";
import { MUSIC_PLAYBACK_DEFAULTS, type MusicHourWindow } from "@evt/ad-shared";
import { getDb, schema, type Db } from "@evt/ad-db";

const s = schema;

/** เงื่อนไข "ไม่ใช่ไฟล์เพลง" — คลังสื่อของผู้ลงโฆษณาใช้กรองไฟล์เพลงออก (รวมเพลงที่ลบแล้ว) */
export const notMusicMedia = (db: Db = getDb()) => notInArray(s.mediaAssets.id, db.select({ id: s.musicTracks.mediaId }).from(s.musicTracks));

export type PlaylistTrack = {
  trackId: string;
  title: string;
  mime: string;
  bytes: number;
  sha256: string;
  durationMs: number | null;
  gainDb: number | null;
  r2Key: string;
};

/**
 * playlist ของโครงการตามลำดับ — เฉพาะเพลงที่ไม่ถูกลบ ไฟล์อัปโหลดเสร็จ (sha256) และยังไม่ถูกลบ/ล้างจาก R2
 * [] = โครงการนี้ไม่มีเพลง (คำตอบที่ถูกต้อง) · error ให้โยนขึ้นไป ห้ามกลืนเป็น []
 */
export async function buildMusicPlaylist(db: Db, projectCode: string): Promise<PlaylistTrack[]> {
  const rows = await db
    .select({
      trackId: s.musicTracks.id,
      title: s.musicTracks.title,
      mime: s.mediaAssets.mime,
      bytes: s.mediaAssets.bytes,
      sha256: s.mediaAssets.sha256,
      durationMs: s.mediaAssets.durationMs,
      gainDb: s.mediaAssets.gainDb,
      r2Key: s.mediaAssets.r2Key,
    })
    .from(s.musicTrackProjects)
    .innerJoin(s.musicTracks, eq(s.musicTracks.id, s.musicTrackProjects.trackId))
    .innerJoin(s.mediaAssets, eq(s.mediaAssets.id, s.musicTracks.mediaId))
    .where(
      and(
        eq(s.musicTrackProjects.projectCode, projectCode),
        isNull(s.musicTracks.deletedAt),
        isNotNull(s.mediaAssets.sha256),
        isNull(s.mediaAssets.deletedAt),
        isNull(s.mediaAssets.purgedAt),
      ),
    )
    // position เท่ากัน (ไม่ควรเกิด) → เพลงที่เพิ่มก่อนเล่นก่อน ให้ลำดับคงที่ทุกครั้ง
    .orderBy(asc(s.musicTrackProjects.position), asc(s.musicTracks.createdAt), asc(s.musicTracks.id));
  return rows.map((r) => ({ ...r, sha256: r.sha256! }));
}

/** ไฟล์นี้เป็นเพลงที่ยังไม่ถูกลบและอัปโหลดเสร็จ — งานล้างสื่อต้องไม่ลบ (อัปโหลดค้างของเพลงล้างได้ตามปกติ) */
export async function musicMediaInUse(db: Db, mediaId: string) {
  const r = await db
    .select({ id: s.musicTracks.id })
    .from(s.musicTracks)
    .innerJoin(s.mediaAssets, eq(s.mediaAssets.id, s.musicTracks.mediaId))
    .where(and(eq(s.musicTracks.mediaId, mediaId), isNull(s.musicTracks.deletedAt), isNotNull(s.mediaAssets.sha256)))
    .limit(1);
  return r.length > 0;
}

export type MusicTrackItem = {
  id: string;
  mediaId: string;
  title: string;
  licenseNote: string;
  mime: string;
  bytes: number;
  durationMs: number | null;
  ready: boolean;
  createdAt: string;
  /** โครงการที่เล่นเพลงนี้ + ลำดับใน playlist ของโครงการนั้น (เริ่ม 1) */
  projects: { code: string; position: number }[];
};

/** เพลงทั้งหมดที่ยังไม่ลบ (รวมที่อัปโหลดไม่เสร็จ) — ไฟล์ที่ถูกล้างไปแล้ว (อัปโหลดค้างเกิน 1 วัน) ไม่แสดง */
export async function listMusicTracks(db: Db = getDb()): Promise<MusicTrackItem[]> {
  const rows = await db
    .select({ t: s.musicTracks, m: s.mediaAssets })
    .from(s.musicTracks)
    .innerJoin(s.mediaAssets, eq(s.mediaAssets.id, s.musicTracks.mediaId))
    .where(and(isNull(s.musicTracks.deletedAt), isNull(s.mediaAssets.purgedAt)))
    .orderBy(asc(s.musicTracks.title), asc(s.musicTracks.createdAt))
    .limit(500);
  if (!rows.length) return [];
  const ids = rows.map((r) => r.t.id);
  // ลำดับแสดงผล = อันดับใน playlist ที่แอปได้ (นับเฉพาะเพลงที่พร้อม) — คิดจาก position ทั้งหมดของโครงการ
  const links = await db
    .select({ trackId: s.musicTrackProjects.trackId, code: s.musicTrackProjects.projectCode, position: s.musicTrackProjects.position })
    .from(s.musicTrackProjects)
    .where(inArray(s.musicTrackProjects.trackId, ids))
    .orderBy(asc(s.musicTrackProjects.projectCode), asc(s.musicTrackProjects.position));
  return rows.map(({ t, m }) => ({
    id: t.id,
    mediaId: m.id,
    title: t.title,
    licenseNote: t.licenseNote,
    mime: m.mime,
    bytes: m.bytes,
    durationMs: m.durationMs,
    ready: m.sha256 !== null,
    createdAt: t.createdAt.toISOString(),
    projects: links.filter((l) => l.trackId === t.id).map((l) => ({ code: l.code, position: l.position })),
  }));
}

/** ลำดับถัดไปของ playlist โครงการ (ต่อท้าย) */
export async function nextPosition(db: Pick<Db, "select">, projectCode: string) {
  const [r] = await db
    .select({ top: sql<number | null>`max(${s.musicTrackProjects.position})` })
    .from(s.musicTrackProjects)
    .where(eq(s.musicTrackProjects.projectCode, projectCode));
  return Number(r?.top ?? 0) + 1;
}

// ─── ตั้งค่าการเล่นเพลงต่อโครงการ (AD-178) ───

export type MusicSettings = {
  projectCode: string;
  enabled: boolean;
  allDevices: boolean;
  defaultVolumePct: number;
  /** ISO · null = เว็บยังไม่เคยตั้งระดับเสียง */
  volumeSetAt: string | null;
  hours: MusicHourWindow[];
  tracksPerSet: number | null;
  restMinutes: number | null;
  /** install_id ของจอในรถที่เลือก (ใช้เมื่อ allDevices = false) */
  installIds: string[];
  updatedAt: string | null;
};

/** ตั้งค่าของหลายโครงการ — โครงการที่ไม่มีแถว = ค่าเริ่มต้น (MUSIC_PLAYBACK_DEFAULTS) */
export async function getMusicSettings(db: Db, codes: string[]): Promise<Map<string, MusicSettings>> {
  const out = new Map<string, MusicSettings>();
  if (!codes.length) return out;
  const [rows, devices] = await Promise.all([
    db.select().from(s.musicProjectSettings).where(inArray(s.musicProjectSettings.projectCode, codes)),
    db.select().from(s.musicProjectDevices).where(inArray(s.musicProjectDevices.projectCode, codes)),
  ]);
  for (const code of codes) {
    const r = rows.find((x) => x.projectCode === code);
    const d = MUSIC_PLAYBACK_DEFAULTS;
    out.set(code, {
      projectCode: code,
      enabled: r?.enabled ?? d.enabled,
      allDevices: r?.allDevices ?? d.allDevices,
      defaultVolumePct: r?.defaultVolumePct ?? d.defaultVolumePct,
      volumeSetAt: r?.volumeSetAt?.toISOString() ?? d.volumeSetAt,
      hours: r?.hours ?? d.hours,
      tracksPerSet: r?.tracksPerSet ?? d.tracksPerSet,
      restMinutes: r?.restMinutes ?? d.restMinutes,
      installIds: devices.filter((x) => x.projectCode === code).map((x) => x.installId).sort(),
      updatedAt: r?.updatedAt.toISOString() ?? null,
    });
  }
  return out;
}

export type MusicPlayback = {
  enabled: boolean;
  default_volume_pct: number;
  volume_set_at: string | null;
  hours: MusicHourWindow[];
  tracks_per_set: number | null;
  rest_minutes: number | null;
};

/**
 * `playback` ที่ส่งให้แอป — enabled = เปิดเพลงของโครงการ และ (ทุกเครื่อง หรือ x-device-id อยู่ในรายการที่เลือก)
 * ไม่มี installId (จอป้าย StationBoard) = ตามสวิตช์ของโครงการอย่างเดียว
 */
export async function buildMusicPlayback(db: Db, projectCode: string, installId: string | null): Promise<MusicPlayback> {
  const m = (await getMusicSettings(db, [projectCode])).get(projectCode)!;
  const forDevice = installId === null || m.allDevices || m.installIds.includes(installId.toLowerCase());
  return {
    enabled: m.enabled && forDevice,
    default_volume_pct: m.defaultVolumePct,
    volume_set_at: m.volumeSetAt,
    hours: m.hours.map((w) => ({ start: w.start, end: w.end })),
    tracks_per_set: m.tracksPerSet,
    rest_minutes: m.restMinutes,
  };
}

export type MusicDevice = {
  installId: string;
  /** ชื่อเหมือนหน้าอุปกรณ์: ชื่อเครื่อง → เลขทะเบียน → รุ่น → รหัส 8 ตัวแรก */
  name: string;
  plateNumber: string | null;
  model: string | null;
  disabled: boolean;
  /** เครื่องที่เลือกไว้แต่ย้ายไปโครงการอื่นแล้ว */
  otherProject: string | null;
};

/** จอในรถของโครงการ (โครงการที่กำหนดให้ หรือที่ขอโฆษณาล่าสุด) + เครื่องที่เลือกไว้แต่ย้ายโครงการไปแล้ว ให้เอาออกได้ */
export async function listMusicDevices(db: Db, projectCode: string, selected: string[] = []): Promise<MusicDevice[]> {
  const i = s.appInstalls;
  const owner = sql<string | null>`coalesce(${i.assignedProjectCode}, ${i.projectCode})`;
  const rows = await db
    .select({ installId: i.installId, label: i.label, plateNumber: i.plateNumber, model: i.model, disabledAt: i.disabledAt, project: owner })
    .from(i)
    .where(selected.length ? or(sql`${owner} = ${projectCode}`, inArray(i.installId, selected)) : sql`${owner} = ${projectCode}`)
    .orderBy(asc(i.label), asc(i.plateNumber), asc(i.installId))
    .limit(1000);
  return rows.map((r) => ({
    installId: r.installId,
    name: r.label ?? r.plateNumber ?? r.model ?? r.installId.slice(0, 8),
    plateNumber: r.plateNumber,
    model: r.model,
    disabled: !!r.disabledAt,
    otherProject: r.project === projectCode ? null : r.project,
  }));
}
