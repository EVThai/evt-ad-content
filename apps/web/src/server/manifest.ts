// สร้าง manifest ของอุปกรณ์หนึ่งเครื่อง — กฎว่าคอนเทนต์ไหนขึ้นที่ไหน อยู่ที่ไฟล์นี้ที่เดียว
// MVP: คำนวณทุกครั้งที่อุปกรณ์ถาม (ตอบ 304 ถ้า ETag ตรง) · ถ้าโหลดสูงค่อยเก็บผลไว้ในตาราง/แคช
import { and, eq, gt, inArray, isNull, lte, or } from "drizzle-orm";
import type { Db } from "@evt/ad-db";
import { schema } from "@evt/ad-db";
import {
  ANNOUNCEMENT_DEFAULT_STYLES,
  ANNOUNCEMENT_KINDS,
  DEVICE_CHANNELS,
  PLAY_PRIORITY,
  type AnnouncementKind,
  type DeviceManifest,
  type ManifestItem,
} from "@evt/ad-shared";
import { currentOccurrence } from "./announcement-schedule";
import { sha256Hex } from "./crypto";
import { dateRange } from "./campaigns";
import type { DeviceRow } from "./device-auth";
import { musicMediaInUse } from "./music";

const s = schema;

/** สีของประกาศแต่ละประเภท (AD-144) — ค่าที่ตั้งไว้ทับค่าเริ่มต้น */
export async function announcementStyles(db: Db): Promise<Record<AnnouncementKind, { bgColor: string; textColor: string }>> {
  const rows = await db.select().from(s.announcementStyles);
  const set = new Map(rows.map((r) => [r.kind, r]));
  return Object.fromEntries(
    ANNOUNCEMENT_KINDS.map((k) => {
      const r = set.get(k);
      return [k, r ? { bgColor: r.bgColor, textColor: r.textColor } : ANNOUNCEMENT_DEFAULT_STYLES[k]];
    }),
  ) as Record<AnnouncementKind, { bgColor: string; textColor: string }>;
}

/** ประกาศฉุกเฉินซ้ำทุกกี่นาทีจนหมดอายุ */
export const EMERGENCY_REPEAT_MIN = 5;

/**
 * ประกาศของโครงการที่กำลังแสดงตอนนี้ (เปิดอยู่ · ในช่วงวันที่ · ตรงวันและเวลาที่ตั้ง AD-149) — ใช้ทั้ง manifest และสถานะเครื่องของแอป
 * ประกาศที่เลือกเส้นทาง/เครื่องไว้ (AD-136) ขึ้นเฉพาะเครื่องแอปที่ตรง (target) · ไม่ส่ง target (manifest) = เฉพาะประกาศทั้งโครงการ
 * expiresAt = ท้ายรอบนี้ (เช่น 09:00 ของวันนี้) — เครื่องที่หลุดเน็ตก็เลิกแสดงตรงเวลา
 */
export async function activeEmergencies(db: Db, project: string, now = new Date(), target?: { routeId: number | null; installId: string }) {
  const rows = await db
    .select()
    .from(s.emergencyBroadcasts)
    .where(
      and(
        eq(s.emergencyBroadcasts.projectCode, project),
        isNull(s.emergencyBroadcasts.cancelledAt),
        lte(s.emergencyBroadcasts.startsAt, now),
        gt(s.emergencyBroadcasts.expiresAt, now),
      ),
    )
    .orderBy(s.emergencyBroadcasts.createdAt);
  return rows.flatMap((e) => {
    const routes = e.routeIds ?? [];
    const installs = e.appInstallIds ?? [];
    if (routes.length || installs.length) {
      if (!target) return [];
      if (!((target.routeId !== null && routes.includes(target.routeId)) || installs.includes(target.installId))) return [];
    }
    const occurrence = currentOccurrence(e, now);
    if (!occurrence) return [];
    return [
      {
        id: e.id,
        kind: e.kind,
        message: e.message,
        media: e.mediaR2Key && e.mediaSha256 ? { kind: e.mediaKind!, bytes: e.mediaBytes!, sha256: e.mediaSha256 } : null,
        lang: "th" as const,
        createdAt: e.createdAt.toISOString(),
        expiresAt: occurrence.end.toISOString(),
        repeatEveryMin: EMERGENCY_REPEAT_MIN,
      },
    ];
  });
}

type Window = { startsAt: Date; endsAt: Date | null };

/** ช่วงเวลาจริงของชิ้น = ช่วงของแคมเปญ ตัดด้วยช่วงที่ตั้งไว้ที่ชิ้น (AD-128) · endsAt null = ไม่มีกำหนด */
export function creativeWindow(c: Window, cr: { startsAt: Date | null; endsAt: Date | null }): Window {
  const startsAt = cr.startsAt && cr.startsAt > c.startsAt ? cr.startsAt : c.startsAt;
  const ends = [c.endsAt, cr.endsAt].filter((d): d is Date => d !== null);
  return { startsAt, endsAt: ends.length ? new Date(Math.min(...ends.map((d) => d.getTime()))) : null };
}

/** เวลาแสดงของสื่อในชิ้นนี้ (ms): ภาพใช้ค่าที่ตั้งที่ชิ้นก่อน ไม่ตั้ง = ค่าของสื่อ · วิดีโอ = ความยาวไฟล์ */
export const creativeDurationMs = (cr: { displayMs: number | null }, m: { kind: string; durationMs: number | null }) =>
  m.kind === "image" ? (cr.displayMs ?? m.durationMs) : m.durationMs;

export async function buildManifest(db: Db, device: DeviceRow, now = new Date()) {
  const project = device.projectCode;
  // จอป้ายได้เฉพาะประกาศฉุกเฉิน (ประกาศทั่วไป AD-144 เป็นของจอในรถ) — สัญญา manifest ไม่เปลี่ยน
  const emergencies = (await activeEmergencies(db, project, now)).filter((e) => e.kind !== "general");
  const finalize = (items: ManifestItem[]) => finalizeManifest(device, items, emergencies, now);

  // 1) แคมเปญที่อยู่ในช่วงเวลาและอนุมัติแล้ว + มี target ในโครงการของอุปกรณ์
  const rows = await db
    .select({ campaign: s.campaigns, target: s.campaignTargets })
    .from(s.campaignTargets)
    .innerJoin(s.campaigns, eq(s.campaigns.id, s.campaignTargets.campaignId))
    .where(
      and(
        eq(s.campaignTargets.projectCode, project),
        eq(s.campaigns.status, "approved"),
        lte(s.campaigns.startsAt, now),
        or(isNull(s.campaigns.endsAt), gt(s.campaigns.endsAt, now)),
      ),
    );

  // 2) กฎของโครงการ
  const allowed = await projectRules(db, project);

  // จอป้าย: สายที่ผ่านป้ายนี้ (ใช้ตัดสิน target ระดับสาย)
  const routesAtStop = new Set<number>();
  if (device.type === "smart_sign" && device.stopId != null) {
    const rs = await db.select({ routeId: s.routeStopRefs.routeId }).from(s.routeStopRefs).where(eq(s.routeStopRefs.stopId, device.stopId));
    rs.forEach((r) => routesAtStop.add(r.routeId));
  }

  // 3) กรองตามกฎ แล้วรวม target ของแต่ละแคมเปญ
  type Picked = { campaign: (typeof rows)[number]["campaign"]; geofenceStops: Set<number>; wholeArea: boolean };
  const picked = new Map<string, Picked>();
  for (const { campaign: c, target: t } of rows) {
    if (!allowed(c)) continue;
    if (t.deviceId && t.deviceId !== device.id) continue;

    let stopForGeofence: number | null = null;
    if (device.type === "smart_sign") {
      if (t.stopId != null && t.stopId !== device.stopId) continue;
      if (t.routeId != null && !routesAtStop.has(t.routeId)) continue;
    } else if (t.stopId != null) {
      // เสียงตามสาย: target ระดับป้าย = เล่นเมื่อรถเข้าใกล้ป้ายนั้น
      stopForGeofence = t.stopId;
    }
    // TODO: เสียงตามสาย + target ระดับสาย — ต้องรู้ว่ารถวิ่งสายไหน (จาก fleet) ตอนนี้ปล่อยผ่านทั้งโครงการ

    const p = picked.get(c.id) ?? { campaign: c, geofenceStops: new Set<number>(), wholeArea: false };
    if (stopForGeofence != null) p.geofenceStops.add(stopForGeofence);
    else p.wholeArea = true;
    picked.set(c.id, p);
  }
  if (picked.size === 0) return finalize([]);

  // 4) creative ตามช่องทางของอุปกรณ์ + สื่อที่อัปโหลดเสร็จแล้ว
  const creativeRows = await db
    .select({ creative: s.creatives, media: s.mediaAssets })
    .from(s.creatives)
    .leftJoin(s.mediaAssets, eq(s.mediaAssets.id, s.creatives.mediaId))
    .where(
      and(inArray(s.creatives.campaignId, [...picked.keys()]), inArray(s.creatives.channel, [...DEVICE_CHANNELS[device.type]]), eq(s.creatives.active, true)),
    );

  const items: ManifestItem[] = [];
  const sortOrder = new Map<string, number>();
  for (const { creative: cr, media: m } of creativeRows) {
    const p = picked.get(cr.campaignId)!;
    const c = p.campaign;
    if (cr.mediaId && (!m || m.deletedAt || !m.sha256)) continue; // สื่อยังไม่พร้อม/ถูกลบ
    if (!cr.mediaId && !cr.text) continue;
    const w = creativeWindow(c, cr);
    if (w.startsAt > now || (w.endsAt && w.endsAt <= now)) continue; // ชิ้นนี้ตั้งช่วงวันที่ไว้แคบกว่าแคมเปญ
    sortOrder.set(cr.id, cr.sortOrder);
    const useGeofence = !p.wholeArea && p.geofenceStops.size > 0;
    items.push({
      creativeId: cr.id,
      campaignId: c.id,
      campaignKind: c.kind,
      channel: cr.channel,
      priority: c.kind === "system" ? PLAY_PRIORITY.emergency : PLAY_PRIORITY[c.kind],
      media: m
        ? {
            mediaId: m.id,
            kind: m.kind,
            mime: m.mime,
            bytes: m.bytes,
            sha256: m.sha256!,
            durationMs: creativeDurationMs(cr, m),
            gainDb: m.gainDb,
          }
        : null,
      text: cr.text,
      lang: cr.lang,
      window: {
        startsAt: w.startsAt.toISOString(),
        endsAt: w.endsAt?.toISOString() ?? null,
        dailyStart: c.dailyStart,
        dailyEnd: c.dailyEnd,
        daysOfWeek: c.daysOfWeek,
      },
      maxPlaysPerHour: c.maxPlaysPerHour,
      geofence: useGeofence ? { stopIds: [...p.geofenceStops].sort((a, b) => a - b), radiusM: c.geofenceRadiusM ?? 300 } : null,
    });
  }
  items.sort((a, b) => a.priority - b.priority || sortOrder.get(a.creativeId)! - sortOrder.get(b.creativeId)! || a.creativeId.localeCompare(b.creativeId));
  return finalize(items);
}

type CampaignRow = typeof s.campaigns.$inferSelect;

/** กฎของโครงการที่ใช้กับทุกอุปกรณ์: PR ของโครงการอื่นไม่ขึ้น · โฆษณาหมวดที่ห้ามไม่ขึ้น · โฆษณาต้องให้โครงการอนุมัติ (ถ้าเปิดไว้) */
async function projectRules(db: Db, project: string) {
  const [settings] = await db.select().from(s.projectSettings).where(eq(s.projectSettings.projectCode, project));
  const requireApproval = settings?.requireAdApproval ?? true;
  const blocked = new Set(
    (await db.select({ code: s.projectCategoryBlocks.categoryCode }).from(s.projectCategoryBlocks).where(eq(s.projectCategoryBlocks.projectCode, project))).map(
      (r) => r.code,
    ),
  );
  const approved = new Set(
    (
      await db
        .select({ id: s.campaignProjectApprovals.campaignId })
        .from(s.campaignProjectApprovals)
        .where(and(eq(s.campaignProjectApprovals.projectCode, project), eq(s.campaignProjectApprovals.status, "approved")))
    ).map((r) => r.id),
  );
  return (c: CampaignRow) => {
    if (c.kind === "project_pr" && c.ownerProjectCode !== project) return false;
    if (c.kind === "network_ad") {
      if (c.categoryCode && blocked.has(c.categoryCode)) return false;
      if (requireApproval && !approved.has(c.id)) return false;
    }
    return true;
  };
}

// ─── แอป StationAnnouncer (AD-125) ─────────────────────────────────────────
// สเปก: StationAnnouncer/docs/ads-api-spec.md — แอปรู้แค่โครงการ + ช่วงวันที่ (ไม่รู้รถ/สาย/เวลาในวัน)
// แคมเปญที่ตั้งเงื่อนไขที่แอปทำตามไม่ได้ = ไม่ส่ง (ไม่ให้โฆษณาเล่นผิดเวลา/ผิดที่) — หน้าแคมเปญเตือนด้วย stationAdIssues

/** เงื่อนไขของแคมเปญที่แอปจอในรถยังทำตามไม่ได้ · [] = ส่งให้แอปได้ */
export function stationScheduleIssues(c: Pick<CampaignRow, "dailyStart" | "daysOfWeek" | "maxPlaysPerHour">): string[] {
  const out: string[] = [];
  if (c.dailyStart) out.push("ตั้งช่วงเวลาในวัน");
  if (c.daysOfWeek !== 127) out.push("เลือกเฉพาะบางวันในสัปดาห์");
  if (c.maxPlaysPerHour != null) out.push("จำกัดรอบต่อชั่วโมง");
  return out;
}

/** ข้อความเตือนในหน้าแคมเปญ: เหตุที่จะไม่ขึ้นจอในรถ · targets = รายการพื้นที่แสดงของแคมเปญ */
export function stationAdIssues(c: Pick<CampaignRow, "dailyStart" | "daysOfWeek" | "maxPlaysPerHour">, targets: { projectCode: string; scope: string }[]) {
  const out = stationScheduleIssues(c);
  const whole = new Set(targets.filter((t) => t.scope === "project").map((t) => t.projectCode));
  const partial = [...new Set(targets.filter((t) => !whole.has(t.projectCode)).map((t) => t.projectCode))];
  if (partial.length) out.push(`ลงเฉพาะสาย/ป้าย/อุปกรณ์ (${partial.join(", ")}) — จอในรถรับได้เฉพาะทั้งโครงการ`);
  return out;
}

export type StationAd = {
  adId: string;
  title: string;
  mediaType: "image" | "video";
  mediaId: string;
  sha256: string;
  /** ภาพ: เวลาแสดง (s) · วิดีโอ: null = เล่นจนจบ */
  durationSeconds: number | null;
  /** yyyy-MM-dd เวลาไทย รวมวันนั้น */
  startDate: string;
  endDate: string | null;
};

/** โฆษณาที่แอปควรมีในเครื่องตอนนี้ = กำลังแสดง + จะแสดงในอนาคต (แอปตัดสินช่วงวันที่เอง) */
export async function buildStationAds(db: Db, project: string, now = new Date()): Promise<StationAd[]> {
  const rows = await db
    .select({ campaign: s.campaigns, target: s.campaignTargets })
    .from(s.campaignTargets)
    .innerJoin(s.campaigns, eq(s.campaigns.id, s.campaignTargets.campaignId))
    .where(and(eq(s.campaignTargets.projectCode, project), eq(s.campaigns.status, "approved"), or(isNull(s.campaigns.endsAt), gt(s.campaigns.endsAt, now))));
  const allowed = await projectRules(db, project);
  const picked = new Map<string, CampaignRow>();
  for (const { campaign: c, target: t } of rows) {
    // ต้องลงทั้งโครงการ — target ระดับสาย/ป้าย/อุปกรณ์ แอปแยกไม่ได้
    if (t.routeId != null || t.stopId != null || t.deviceId) continue;
    if (!allowed(c) || stationScheduleIssues(c).length) continue;
    picked.set(c.id, c);
  }
  if (picked.size === 0) return [];

  const creativeRows = await db
    .select({ creative: s.creatives, media: s.mediaAssets })
    .from(s.creatives)
    .innerJoin(s.mediaAssets, eq(s.mediaAssets.id, s.creatives.mediaId))
    .where(and(inArray(s.creatives.campaignId, [...picked.keys()]), eq(s.creatives.channel, "announcer_screen"), eq(s.creatives.active, true)))
    .orderBy(s.creatives.sortOrder, s.creatives.createdAt);

  const ads: (StationAd & { priority: number; startsAt: number })[] = [];
  for (const { creative: cr, media: m } of creativeRows) {
    if (m.deletedAt || !m.sha256 || (m.kind !== "image" && m.kind !== "video")) continue;
    const c = picked.get(cr.campaignId)!;
    const w = creativeWindow(c, cr);
    if (w.endsAt && w.endsAt <= now) continue; // ชิ้นนี้จบแล้วแม้แคมเปญยังไม่จบ
    const v = dateRange(w.startsAt, w.endsAt);
    const ms = creativeDurationMs(cr, m);
    ads.push({
      adId: cr.id,
      title: c.name,
      mediaType: m.kind,
      mediaId: m.id,
      sha256: m.sha256,
      durationSeconds: m.kind === "image" ? Math.min(300, Math.max(1, Math.round((ms ?? 10_000) / 1000))) : null,
      startDate: v.startDate,
      endDate: v.endDate,
      priority: c.kind === "system" ? PLAY_PRIORITY.emergency : PLAY_PRIORITY[c.kind],
      startsAt: c.startsAt.getTime(),
    });
  }
  // ลำดับ = ลำดับที่แอปต่อท้ายโฆษณาใหม่: ประกาศระบบ → คอนเทนต์โครงการ → โฆษณา แล้วตามวันเริ่มของแคมเปญ
  // ในแคมเปญเดียวกันตามลำดับที่ตั้งไว้ (query เรียงมาแล้ว · Array.sort คงลำดับเดิมเมื่อเท่ากัน)
  ads.sort((a, b) => a.priority - b.priority || a.startsAt - b.startsAt);
  return ads.map(({ priority: _p, startsAt: _s, ...a }) => a);
}

function finalizeManifest(device: DeviceRow, items: ManifestItem[], emergencies: DeviceManifest["emergencies"], now: Date) {
  const manifest: DeviceManifest = {
    schemaVersion: 1,
    generatedAt: now.toISOString(),
    device: { id: device.id, type: device.type, projectCode: device.projectCode },
    items,
    emergencies,
  };
  // ETag ไม่รวม generatedAt — เปลี่ยนเฉพาะเมื่อเนื้อหาเปลี่ยน · ใส่ emergencies เฉพาะเมื่อมี (ETag เดิมไม่เปลี่ยนตอนไม่มีประกาศ)
  const etag = `"${sha256Hex(JSON.stringify({ d: manifest.device, items, ...(emergencies.length ? { e: emergencies } : {}) })).slice(0, 32)}"`;
  return { manifest, etag };
}

// ใช้ในงานอื่น (เช่น ลบสื่อ, purge-media) — มีแคมเปญที่ยังใช้งานสื่อนี้อยู่ไหม หรือเป็นไฟล์ของเพลงที่ยังไม่ลบ (AD-177)
export async function mediaInUse(db: Db, mediaId: string) {
  if (await musicMediaInUse(db, mediaId)) return true;
  const r = await db
    .select({ id: s.creatives.id })
    .from(s.creatives)
    .innerJoin(s.campaigns, eq(s.campaigns.id, s.creatives.campaignId))
    .where(and(eq(s.creatives.mediaId, mediaId), inArray(s.campaigns.status, ["draft", "review", "approved", "paused", "rejected"])))
    .limit(1);
  return r.length > 0;
}
