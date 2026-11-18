// creative ของแคมเปญ (AD-107) — หนึ่งแคมเปญมีได้หลายช่องทาง/หลายชิ้น
// announcer_screen (จอในรถ) / smart_sign (จอป้าย) = วิดีโอ/ภาพ และ/หรือข้อความวิ่ง · announcer_audio เลิกใช้ (AD-122)
// แก้ได้เมื่อแก้แคมเปญได้ (ร่าง/ถูกปฏิเสธ) · สื่อต้องอัปโหลดเสร็จและอยู่ในคลังของผู้ลงโฆษณาของแคมเปญ (AD-124)
import { and, asc, eq, isNotNull, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { getDb, schema } from "@evt/ad-db";
import { ACTIVE_CHANNELS, CHANNEL_MEDIA_KINDS, type Channel } from "@evt/ad-shared";
import { audit } from "../audit";
import { requireAdmin, type AdminEnv, type SessionUser } from "../auth";
import { EDITABLE_STATUSES, canManage, getCampaign } from "../campaigns";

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
  media: { id: string; kind: string; originalName: string; durationMs: number | null } | null;
};

export async function listCreatives(campaignId: string): Promise<CreativeItem[]> {
  const rows = await getDb()
    .select({ c: s.creatives, m: s.mediaAssets })
    .from(s.creatives)
    .leftJoin(s.mediaAssets, eq(s.mediaAssets.id, s.creatives.mediaId))
    .where(eq(s.creatives.campaignId, campaignId))
    .orderBy(asc(s.creatives.channel), asc(s.creatives.createdAt));
  return rows.map(({ c, m }) => ({
    id: c.id,
    channel: c.channel,
    active: c.active,
    text: c.text,
    lang: c.lang,
    media: m ? { id: m.id, kind: m.kind, originalName: m.originalName, durationMs: m.durationMs } : null,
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
    }
    const [row] = await db
      .insert(s.creatives)
      .values({ campaignId: r.campaign.id, channel: v.channel, mediaId: v.mediaId, text: v.text, lang: v.lang })
      .returning({ id: s.creatives.id });
    await audit({ userId: me.id, action: "create", entity: "creative", entityId: row.id, detail: `แคมเปญ ${r.campaign.id} · ${v.channel}` });
    return c.json({ id: row.id }, 201);
  })

  .patch("/:campaignId/creatives/:id", async (c) => {
    const me = c.get("user");
    const r = await editableCampaign(me, c.req.param("campaignId"));
    if ("error" in r) return c.json(r.error, r.status);
    const parsed = z.object({ active: z.boolean() }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
    const res = await getDb()
      .update(s.creatives)
      .set({ active: parsed.data.active })
      .where(and(eq(s.creatives.id, c.req.param("id")), eq(s.creatives.campaignId, r.campaign.id)))
      .returning({ id: s.creatives.id });
    if (!res.length) return c.json({ error: "not_found" }, 404);
    await audit({ userId: me.id, action: "update", entity: "creative", entityId: res[0].id, detail: parsed.data.active ? "เปิดใช้" : "ปิดใช้" });
    return c.json({ ok: true });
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
    await audit({ userId: me.id, action: "delete", entity: "creative", entityId: id, detail: `แคมเปญ ${r.campaign.id}` });
    return c.json({ ok: true });
  });
