// creative ของแคมเปญ (AD-107) — หนึ่งแคมเปญมีได้หลายช่องทาง/หลายชิ้น
// announcer_screen (จอในรถ) / smart_sign (จอป้าย) = วิดีโอ/ภาพ และ/หรือข้อความวิ่ง · announcer_audio เลิกใช้ (AD-122)
// เพิ่ม/ลบชิ้นได้เมื่อแก้แคมเปญได้ (ร่าง/ถูกปฏิเสธ) · สื่อต้องอัปโหลดเสร็จและอยู่ในคลังของผู้ลงโฆษณาของแคมเปญ (AD-124)
// ตั้งค่าการเล่น (เปิด/ปิด · ลำดับ · วินาทีของภาพ · ช่วงวันที่ในช่วงแคมเปญ) แก้ได้ทุกสถานะยกเว้นจบแล้ว ไม่ต้องอนุมัติใหม่ (AD-128)
import { and, asc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { getDb, schema } from "@evt/ad-db";
import { ACTIVE_CHANNELS, CHANNEL_MEDIA_KINDS, MEDIA_SPEC, type Channel } from "@evt/ad-shared";
import { audit, type AuditChanges } from "../audit";
import { requireAdmin, type AdminEnv, type SessionUser } from "../auth";
import { EDITABLE_STATUSES, canManage, dateRange, getCampaign, rangeFromDates } from "../campaigns";
import { storage } from "../r2";

const s = schema;

const creativeSchema = z
  .object({
    channel: z.enum(ACTIVE_CHANNELS),
    mediaId: z.uuid().nullable().default(null),
    /** ข้อความวิ่ง / คำบรรยาย */
    text: z.string().trim().max(500).nullable().default(null),
    lang: z.enum(["th", "en"]).nullable().default(null),
  })
  .transform((v) => ({ ...v, text: v.text || null }))
  .superRefine((v, ctx) => {
    if (!v.mediaId && !v.text) ctx.addIssue({ code: "custom", path: ["mediaId"], message: "ต้องมีสื่อหรือข้อความอย่างน้อยหนึ่งอย่าง" });
  });

export type CreativeItem = {
  id: string;
  channel: Channel;
  active: boolean;
  text: string | null;
  lang: string | null;
  media: { id: string; kind: string; originalName: string; durationMs: number | null; width: number | null; height: number | null } | null;
  /** ภาพ: เวลาแสดงที่ตั้งที่ชิ้นนี้ (ms) · null = ใช้ค่าของสื่อ */
  displayMs: number | null;
  /** ช่วงวันที่ของชิ้นนี้ (YYYY-MM-DD เวลาไทย) · null = ตามแคมเปญ */
  startDate: string | null;
  endDate: string | null;
};

export async function listCreatives(campaignId: string): Promise<CreativeItem[]> {
  const rows = await getDb()
    .select({ c: s.creatives, m: s.mediaAssets })
    .from(s.creatives)
    .leftJoin(s.mediaAssets, eq(s.mediaAssets.id, s.creatives.mediaId))
    .where(eq(s.creatives.campaignId, campaignId))
    .orderBy(asc(s.creatives.sortOrder), asc(s.creatives.createdAt));
  return rows.map(({ c, m }) => ({
    id: c.id,
    channel: c.channel,
    active: c.active,
    text: c.text,
    lang: c.lang,
    media: m ? { id: m.id, kind: m.kind, originalName: m.originalName, durationMs: m.durationMs, width: m.width, height: m.height } : null,
    displayMs: c.displayMs,
    ...creativeDates(c),
  }));
}

/** แคมเปญที่ผู้ใช้แก้ creative ได้ · error = ข้อความ + status */
async function editableCampaign(u: SessionUser, id: string) {
  const c = await getCampaign(u, id);
  if (!c) return { error: { error: "not_found" }, status: 404 as const };
  if (!canManage(u, c)) return { error: { error: "forbidden", message: "คุณแก้แคมเปญนี้ไม่ได้" }, status: 403 as const };
  if (!EDITABLE_STATUSES.includes(c.status))
    return { error: { error: "not_editable", message: "แก้ได้เฉพาะแคมเปญที่เป็นร่างหรือถูกปฏิเสธ" }, status: 409 as const };
  return { campaign: c };
}

/** ช่วงวันที่ที่ตั้งไว้ที่ชิ้น (เวลาไทย) · null = ตามแคมเปญ */
function creativeDates(c: { startsAt: Date | null; endsAt: Date | null }) {
  return {
    startDate: c.startsAt ? dateRange(c.startsAt, null).startDate : null,
    endDate: c.endsAt ? dateRange(c.endsAt, c.endsAt).endDate : null,
  };
}

/** แคมเปญที่ผู้ใช้ตั้งค่าการเล่นได้ — ทุกสถานะยกเว้นจบแล้ว */
async function playbackCampaign(u: SessionUser, id: string) {
  const c = await getCampaign(u, id);
  if (!c) return { error: { error: "not_found" }, status: 404 as const };
  if (!canManage(u, c)) return { error: { error: "forbidden", message: "คุณแก้แคมเปญนี้ไม่ได้" }, status: 403 as const };
  if (c.status === "ended") return { error: { error: "not_editable", message: "แคมเปญจบแล้ว" }, status: 409 as const };
  return { campaign: c };
}

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "วันที่ต้องเป็น YYYY-MM-DD");
const playbackSchema = z.object({
  active: z.boolean().optional(),
  /** ภาพ: เวลาแสดง (ms) · null = ใช้ค่าของสื่อ */
  displayMs: z.number().int().min(MEDIA_SPEC.minImageDisplayMs).max(MEDIA_SPEC.maxDurationMs).nullable().optional(),
  startDate: ymd.nullable().optional(),
  endDate: ymd.nullable().optional(),
});

export const adminCreativeRoutes = new Hono<AdminEnv>()
  .use(requireAdmin())

  .get("/:campaignId/creatives", async (c) => {
    const camp = await getCampaign(c.get("user"), c.req.param("campaignId"));
    if (!camp) return c.json({ error: "not_found" }, 404);
    return c.json({ creatives: await listCreatives(camp.id) });
  })

  .post("/:campaignId/creatives", async (c) => {
    const me = c.get("user");
    const r = await editableCampaign(me, c.req.param("campaignId"));
    if ("error" in r) return c.json(r.error, r.status);
    const parsed = creativeSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", message: parsed.error.issues.map((i) => i.message).join(" · ") }, 400);
    const v = parsed.data;
    const db = getDb();
    let mediaName: string | null = null;
    if (v.mediaId) {
      const [m] = await db
        .select()
        .from(s.mediaAssets)
        .where(
          and(
            eq(s.mediaAssets.id, v.mediaId),
            isNull(s.mediaAssets.deletedAt),
            isNotNull(s.mediaAssets.sha256),
            // สื่อต้องเป็นของผู้ลงโฆษณาของแคมเปญนี้ (AD-124)
            r.campaign.advertiserId ? eq(s.mediaAssets.advertiserId, r.campaign.advertiserId) : isNull(s.mediaAssets.id),
          ),
        )
        .limit(1);
      if (!m) return c.json({ error: "invalid_media", message: "ไม่พบสื่อในคลังของผู้ลงโฆษณาแคมเปญนี้ หรือสื่อยังอัปโหลดไม่เสร็จ" }, 400);
      if (!CHANNEL_MEDIA_KINDS[v.channel].includes(m.kind))
        return c.json({ error: "invalid_media", message: `ช่องทางนี้ใช้สื่อชนิด ${m.kind} ไม่ได้` }, 400);
      mediaName = m.originalName;
    }
    const [row] = await db
      .insert(s.creatives)
      .values({
        campaignId: r.campaign.id,
        channel: v.channel,
        mediaId: v.mediaId,
        text: v.text,
        lang: v.lang,
        // ต่อท้ายลำดับเดิม
        sortOrder: sql`(select coalesce(max(${s.creatives.sortOrder}) + 1, 0) from ${s.creatives} where ${s.creatives.campaignId} = ${r.campaign.id})`,
      })
      .returning({ id: s.creatives.id });
    await audit({
      userId: me.id,
      action: "create",
      entity: "creative",
      entityId: row.id,
      label: r.campaign.name, projectCode: r.campaign.ownerProjectCode, parentId: r.campaign.id,
      detail: `${v.channel} · ${mediaName ?? v.text?.slice(0, 100) ?? "-"}`,
    });
    return c.json({ id: row.id }, 201);
  })

  // ตั้งค่าการเล่นของชิ้น (AD-128) — ส่งเฉพาะค่าที่จะเปลี่ยน
  .patch("/:campaignId/creatives/:id", async (c) => {
    const me = c.get("user");
    const r = await playbackCampaign(me, c.req.param("campaignId"));
    if ("error" in r) return c.json(r.error, r.status);
    const parsed = playbackSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", message: parsed.error.issues.map((i) => i.message).join(" · ") }, 400);
    const v = parsed.data;
    const db = getDb();
    const [cur] = await db
      .select({ cr: s.creatives, kind: s.mediaAssets.kind })
      .from(s.creatives)
      .leftJoin(s.mediaAssets, eq(s.mediaAssets.id, s.creatives.mediaId))
      .where(and(eq(s.creatives.id, c.req.param("id")), eq(s.creatives.campaignId, r.campaign.id)))
      .limit(1);
    if (!cur) return c.json({ error: "not_found" }, 404);
    if (v.displayMs != null && cur.kind !== "image") return c.json({ error: "invalid_body", message: "ตั้งเวลาแสดงได้เฉพาะภาพ (วิดีโอเล่นจนจบ)" }, 400);

    // ช่วงวันที่: ค่าที่ไม่ได้ส่ง = ค่าเดิม · ต้องอยู่ในช่วงของแคมเปญ
    const camp = dateRange(r.campaign.startsAt, r.campaign.endsAt);
    const now = creativeDates(cur.cr);
    const start = v.startDate === undefined ? now.startDate : v.startDate;
    const end = v.endDate === undefined ? now.endDate : v.endDate;
    const effStart = start ?? camp.startDate;
    const effEnd = end ?? camp.endDate;
    if (start && start < camp.startDate) return c.json({ error: "invalid_body", message: `วันเริ่มต้องไม่ก่อนวันเริ่มแคมเปญ (${camp.startDate})` }, 400);
    if (end && camp.endDate && end > camp.endDate) return c.json({ error: "invalid_body", message: `วันสิ้นสุดต้องไม่หลังวันสิ้นสุดแคมเปญ (${camp.endDate})` }, 400);
    if (effEnd && effEnd < effStart) return c.json({ error: "invalid_body", message: "วันสิ้นสุดต้องไม่ก่อนวันเริ่ม" }, 400);

    const set: Partial<typeof s.creatives.$inferInsert> = {};
    const changes: string[] = [];
    const diff: AuditChanges = {};
    if (v.active !== undefined && v.active !== cur.cr.active) {
      set.active = v.active;
      diff.active = [cur.cr.active, v.active];
      changes.push(v.active ? "เปิดใช้" : "ปิดใช้");
    }
    if (v.displayMs !== undefined && v.displayMs !== cur.cr.displayMs) {
      set.displayMs = v.displayMs;
      diff.displayMs = [cur.cr.displayMs, v.displayMs];
      changes.push(`เวลาแสดง ${v.displayMs == null ? "ตามสื่อ" : `${v.displayMs / 1000} วินาที`}`);
    }
    if (start !== now.startDate || end !== now.endDate) {
      // เก็บเฉพาะด้านที่ตั้ง · null = ตามแคมเปญ
      set.startsAt = start ? rangeFromDates(start, null).startsAt : null;
      set.endsAt = end ? rangeFromDates(end, end).endsAt : null;
      if (start !== now.startDate) diff.startDate = [now.startDate, start];
      if (end !== now.endDate) diff.endDate = [now.endDate, end];
      changes.push(`ช่วงวันที่ ${start ?? "ตามแคมเปญ"} – ${end ?? "ตามแคมเปญ"}`);
    }
    if (changes.length) {
      await db.update(s.creatives).set(set).where(eq(s.creatives.id, cur.cr.id));
      await audit({ userId: me.id, action: "update", entity: "creative", entityId: cur.cr.id, label: r.campaign.name, projectCode: r.campaign.ownerProjectCode, parentId: r.campaign.id, changes: diff, detail: changes.join(" · ") });
    }
    return c.json({ ok: true });
  })

  // ลำดับการเล่นในแคมเปญ (AD-128) — ส่ง id ทุกชิ้นตามลำดับใหม่
  .put("/:campaignId/creatives/order", async (c) => {
    const me = c.get("user");
    const r = await playbackCampaign(me, c.req.param("campaignId"));
    if ("error" in r) return c.json(r.error, r.status);
    const parsed = z.object({ ids: z.array(z.uuid()).min(1).max(200) }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
    const db = getDb();
    const have = (await db.select({ id: s.creatives.id }).from(s.creatives).where(eq(s.creatives.campaignId, r.campaign.id))).map((x) => x.id);
    const ids = parsed.data.ids.map((x) => x.toLowerCase());
    if (ids.length !== have.length || new Set(ids).size !== ids.length || !ids.every((x) => have.includes(x)))
      return c.json({ error: "invalid_body", message: "รายการไม่ตรงกับชิ้นในแคมเปญ — โหลดหน้าใหม่แล้วลองอีกครั้ง" }, 409);
    await db.transaction(async (tx) => {
      for (const [i, id] of ids.entries()) await tx.update(s.creatives).set({ sortOrder: i }).where(eq(s.creatives.id, id));
      await audit(
        { userId: me.id, action: "update", entity: "campaign", entityId: r.campaign.id, label: r.campaign.name, projectCode: r.campaign.ownerProjectCode, detail: "เรียงลำดับสื่อใหม่" },
        tx,
      );
    });
    return c.json({ ok: true });
  })

  // ดูตัวอย่างสื่อของชิ้น (AD-129) — ใครเห็นแคมเปญก็ดูได้ · redirect ไป presigned URL อายุสั้น
  .get("/:campaignId/creatives/:id/media", async (c) => {
    const camp = await getCampaign(c.get("user"), c.req.param("campaignId"));
    if (!camp) return c.json({ error: "not_found" }, 404);
    const [m] = await getDb()
      .select({ key: s.mediaAssets.r2Key })
      .from(s.creatives)
      .innerJoin(s.mediaAssets, eq(s.mediaAssets.id, s.creatives.mediaId))
      .where(and(eq(s.creatives.id, c.req.param("id")), eq(s.creatives.campaignId, camp.id), isNull(s.mediaAssets.deletedAt), isNotNull(s.mediaAssets.sha256)))
      .limit(1);
    if (!m) return c.json({ error: "not_found" }, 404);
    return c.redirect(await storage.presignDownload(m.key), 302);
  })

  // ลบได้เมื่อยังไม่มี play log อ้างถึง (ร่างที่ไม่เคยขึ้นอุปกรณ์) — ไม่งั้นให้ปิดใช้แทน
  .delete("/:campaignId/creatives/:id", async (c) => {
    const me = c.get("user");
    const r = await editableCampaign(me, c.req.param("campaignId"));
    if ("error" in r) return c.json(r.error, r.status);
    const db = getDb();
    const id = c.req.param("id");
    const [used] = await db.select({ id: s.playLogs.id }).from(s.playLogs).where(eq(s.playLogs.creativeId, id)).limit(1);
    if (used) return c.json({ error: "has_play_logs", message: "ชิ้นนี้เคยเล่นแล้ว — ใช้ปิดใช้แทนการลบ" }, 409);
    const res = await db
      .delete(s.creatives)
      .where(and(eq(s.creatives.id, id), eq(s.creatives.campaignId, r.campaign.id)))
      .returning({ id: s.creatives.id });
    if (!res.length) return c.json({ error: "not_found" }, 404);
    await audit({ userId: me.id, action: "delete", entity: "creative", entityId: id, label: r.campaign.name, projectCode: r.campaign.ownerProjectCode, parentId: r.campaign.id, detail: "ลบสื่อออกจากแคมเปญ" });
    return c.json({ ok: true });
  });
