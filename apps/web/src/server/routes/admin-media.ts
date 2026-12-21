// อัปโหลดสื่อ: (1) ขอ URL → (2) browser PUT ไฟล์ตรงเข้า R2 → (3) แจ้งว่าเสร็จพร้อม sha256 ที่ browser คำนวณ
import { randomUUID } from "crypto";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { getDb, schema } from "@evt/ad-db";
import { MEDIA_LIMITS, MEDIA_SPEC, mediaSpecProblems, type UploadKind } from "@evt/ad-shared";
import { advertiserScope, getAdvertiser } from "../advertisers";
import { audit } from "../audit";
import { requireAdmin, type AdminEnv, type SessionUser } from "../auth";
import { mediaInUse } from "../manifest";
import { notMusicMedia } from "../music";
import { storage } from "../r2";

/** สเปกไฟล์อยู่ที่ packages/shared/src/media-spec.ts (ใช้ร่วมกับ browser) */
export { MEDIA_LIMITS };

const requestSchema = z.object({
  // อัปโหลดได้เฉพาะชนิดใน MEDIA_LIMITS (ไม่มีไฟล์เสียงล้วน — AD-122)
  kind: z.enum(Object.keys(MEDIA_LIMITS) as [UploadKind, ...UploadKind[]]),
  mime: z.string(),
  bytes: z.number().int().positive(),
  originalName: z.string().min(1).max(200),
  /** เจ้าของสื่อ (AD-124) */
  advertiserId: z.uuid(),
  durationMs: z.number().int().nonnegative().nullable().optional(),
  width: z.number().int().positive().nullable().optional(),
  height: z.number().int().positive().nullable().optional(),
});

const EXT: Record<string, string> = {
  "video/mp4": "mp4",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "audio/mpeg": "mp3",
  "audio/aac": "aac",
  "audio/mp4": "m4a",
};

const s = schema;

/** key ของไฟล์ใน R2: media/YYYY/MM/<id>.<ext> (dev storage รองรับรูปแบบนี้) — ใช้ร่วมกับเพลง (AD-177) */
export function mediaR2Key(id: string, mime: string, now = new Date()) {
  return `media/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${id}.${EXT[mime]}`;
}

/** ตรวจว่าไฟล์ขึ้น R2 ครบ (ขนาดตรงกับที่แจ้งตอนขอ URL) · null = ผ่าน · ใช้ร่วมกับเพลง (AD-177) */
export async function uploadProblem(key: string, bytes: number) {
  const head = await storage.headObject(key);
  if (!head) return { error: "not_uploaded", message: "ยังไม่พบไฟล์ใน R2 — อัปโหลดไม่สำเร็จ" } as const;
  if (head.bytes !== bytes) return { error: "size_mismatch", message: `ขนาดไฟล์ใน R2 (${head.bytes} bytes) ไม่ตรงกับที่แจ้ง (${bytes} bytes)` } as const;
  return null;
}

/** สื่ออยู่ภายใต้ผู้ลงโฆษณา (AD-124) — project_admin เห็นเฉพาะสื่อของผู้ลงโฆษณาของโครงการตัวเอง · role อื่นเห็นทั้งหมด
 * ไฟล์เพลง (AD-177) ไม่ใช่สื่อของผู้ลงโฆษณา — ไม่แสดง/แก้/ลบผ่านคลังสื่อ (จัดการที่หน้า "เพลง") */
const ownScope = (u: SessionUser) => {
  const scope = advertiserScope(u);
  return and(notMusicMedia(), scope ? inArray(s.mediaAssets.advertiserId, getDb().select({ id: s.advertisers.id }).from(s.advertisers).where(scope)) : undefined);
};

export type MediaListItem = {
  id: string;
  advertiserId: string | null;
  kind: string;
  mime: string;
  originalName: string;
  bytes: number;
  durationMs: number | null;
  width: number | null;
  height: number | null;
  ready: boolean;
  createdAt: string;
};

/** สื่อที่ผู้ใช้เห็น · ระบุ advertiserId = เฉพาะสื่อของผู้ลงโฆษณารายนั้น */
export async function listMedia(u: SessionUser, advertiserId?: string): Promise<MediaListItem[]> {
  const rows = await getDb()
    .select()
    .from(s.mediaAssets)
    .where(and(isNull(s.mediaAssets.deletedAt), ownScope(u), advertiserId ? eq(s.mediaAssets.advertiserId, advertiserId) : undefined))
    .orderBy(desc(s.mediaAssets.createdAt))
    .limit(500);
  return rows.map((m) => ({
    id: m.id,
    advertiserId: m.advertiserId,
    kind: m.kind,
    mime: m.mime,
    originalName: m.originalName,
    bytes: m.bytes,
    durationMs: m.durationMs,
    width: m.width,
    height: m.height,
    ready: m.sha256 !== null,
    createdAt: m.createdAt.toISOString(),
  }));
}

async function findOwn(u: SessionUser, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [m] = await getDb()
    .select()
    .from(s.mediaAssets)
    .where(and(eq(s.mediaAssets.id, id), isNull(s.mediaAssets.deletedAt), ownScope(u)))
    .limit(1);
  return m ?? null;
}

export const adminMediaRoutes = new Hono<AdminEnv>()
  .use(requireAdmin(["super_admin", "sales", "project_admin"]))

  .get("/", async (c) => {
    const adv = c.req.query("advertiserId");
    if (adv && !/^[0-9a-f-]{36}$/i.test(adv)) return c.json({ error: "invalid_query" }, 400);
    return c.json({ media: await listMedia(c.get("user"), adv), limits: MEDIA_LIMITS });
  })

  .post("/upload-url", async (c) => {
    const parsed = requestSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues.slice(0, 5) }, 400);
    const b = parsed.data;
    const limit = MEDIA_LIMITS[b.kind];
    if (!(limit.mimes as readonly string[]).includes(b.mime)) return c.json({ error: "unsupported_type" }, 400);
    if (b.bytes > limit.maxBytes) return c.json({ error: "file_too_large", maxBytes: limit.maxBytes }, 400);
    // ความยาว/ความละเอียดอ่านจาก browser — ตรวจซ้ำที่นี่ตามสเปก D-5
    const problems = mediaSpecProblems(b.kind, { durationMs: b.durationMs ?? null, width: b.width ?? null, height: b.height ?? null });
    if (problems.length) return c.json({ error: "spec_mismatch", message: problems.join(" · "), problems }, 400);
    const adv = await getAdvertiser(c.get("user"), b.advertiserId);
    if (!adv || !adv.active) return c.json({ error: "invalid_advertiser", message: "ไม่พบผู้ลงโฆษณา หรือถูกปิดใช้" }, 400);

    const id = randomUUID();
    const now = new Date();
    const key = mediaR2Key(id, b.mime, now);
    // ขอ URL ก่อนบันทึก — ถ้าที่เก็บไฟล์ใช้ไม่ได้ จะไม่มีแถว "อัปโหลดไม่เสร็จ" ค้าง
    const uploadUrl = await storage.presignUpload(key, b.mime);
    await getDb().insert(s.mediaAssets).values({
      id,
      r2Key: key,
      kind: b.kind,
      mime: b.mime,
      originalName: b.originalName,
      bytes: b.bytes,
      durationMs: b.durationMs ?? null,
      width: b.width ?? null,
      height: b.height ?? null,
      advertiserId: adv.id,
      uploadedBy: c.get("user").id,
    });
    await audit({
      userId: c.get("user").id,
      action: "create",
      entity: "media",
      entityId: id,
      label: b.originalName,
      parentId: adv.id,
      projectCode: adv.projectCode,
      detail: `${b.kind} ${b.bytes} bytes`,
    });
    return c.json({ mediaId: id, uploadUrl, headers: { "Content-Type": b.mime } });
  })

  // แก้เวลาแสดงภาพ (AD-123) — เฉพาะภาพ · มีผลกับอุปกรณ์ในรอบ sync ถัดไป (ETag เปลี่ยน)
  .patch("/:id", async (c) => {
    const { minImageDisplayMs, maxDurationMs } = MEDIA_SPEC;
    const parsed = z
      .object({ displayMs: z.number().int().min(minImageDisplayMs).max(maxDurationMs) })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success)
      return c.json({ error: "invalid_body", message: `เวลาแสดงภาพต้องอยู่ระหว่าง ${minImageDisplayMs / 1000}–${maxDurationMs / 1000} วินาที` }, 400);
    const me = c.get("user");
    const m = await findOwn(me, c.req.param("id"));
    if (!m) return c.json({ error: "not_found" }, 404);
    if (m.kind !== "image") return c.json({ error: "not_image", message: "กำหนดเวลาแสดงได้เฉพาะภาพ" }, 400);
    await getDb().update(s.mediaAssets).set({ durationMs: parsed.data.displayMs }).where(eq(s.mediaAssets.id, m.id));
    await audit({
      userId: me.id,
      action: "update",
      entity: "media",
      entityId: m.id,
      ...(await mediaCtx(m)),
      changes: { durationMs: [m.durationMs, parsed.data.displayMs] },
      detail: `เวลาแสดงภาพ ${(m.durationMs ?? 0) / 1000} → ${parsed.data.displayMs / 1000} วินาที` });
    return c.json({ ok: true });
  })

  // ยืนยันว่าอัปโหลดครบ: ขนาดใน R2 ต้องตรงกับที่แจ้งตอนขอ URL แล้วจึงบันทึก sha256 (สื่อพร้อมใช้)
  // sha256 คำนวณที่ browser — อุปกรณ์ตรวจซ้ำหลังดาวน์โหลด ถ้าไม่ตรงจะไม่เล่น
  .post("/:id/complete", async (c) => {
    const body = z.object({ sha256: z.string().regex(/^[0-9a-f]{64}$/) }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    const me = c.get("user");
    const db = getDb();
    const [m] = await db
      .select()
      .from(s.mediaAssets)
      .where(and(eq(s.mediaAssets.id, c.req.param("id")), eq(s.mediaAssets.uploadedBy, me.id), isNull(s.mediaAssets.sha256), isNull(s.mediaAssets.deletedAt), notMusicMedia()))
      .limit(1);
    if (!m) return c.json({ error: "not_found" }, 404);
    const problem = await uploadProblem(m.r2Key, m.bytes);
    if (problem) return c.json(problem, 409);
    await db.update(s.mediaAssets).set({ sha256: body.data.sha256 }).where(eq(s.mediaAssets.id, m.id));
    await audit({ userId: me.id, action: "update", entity: "media", entityId: m.id, ...(await mediaCtx(m)), detail: "อัปโหลดเสร็จ (ตรวจขนาดใน R2 + บันทึก sha256)" });
    return c.json({ ok: true });
  })

  // ดูตัวอย่างในหลังบ้าน — redirect ไป presigned URL อายุสั้น
  .get("/:id/preview", async (c) => {
    const m = await findOwn(c.get("user"), c.req.param("id"));
    if (!m || !m.sha256) return c.json({ error: "not_found" }, 404);
    return c.redirect(await storage.presignDownload(m.r2Key), 302);
  })

  // ลบแบบ soft — object ใน R2 ถูกลบโดยงาน cron ภายหลัง (AD-403) · ใช้อยู่ในแคมเปญที่ยังไม่จบ = ลบไม่ได้
  .delete("/:id", async (c) => {
    const me = c.get("user");
    const m = await findOwn(me, c.req.param("id"));
    if (!m) return c.json({ error: "not_found" }, 404);
    const db = getDb();
    if (await mediaInUse(db, m.id)) return c.json({ error: "in_use", message: "สื่อนี้ยังใช้อยู่ในแคมเปญ — เอาออกจากแคมเปญก่อน" }, 409);
    await db.update(s.mediaAssets).set({ deletedAt: new Date() }).where(eq(s.mediaAssets.id, m.id));
    await audit({ userId: me.id, action: "delete", entity: "media", entityId: m.id, ...(await mediaCtx(m)), detail: m.originalName.slice(0, 100) });
    return c.json({ ok: true });
  });

/** ชื่อไฟล์ + ผู้ลงโฆษณา (รายการแม่) + โครงการของผู้ลงโฆษณา สำหรับ audit */
async function mediaCtx(m: { originalName: string; advertiserId: string | null }) {
  const [a] = m.advertiserId
    ? await getDb().select({ projectCode: s.advertisers.projectCode }).from(s.advertisers).where(eq(s.advertisers.id, m.advertiserId)).limit(1)
    : [];
  return { label: m.originalName, parentId: m.advertiserId, projectCode: a?.projectCode ?? null };
}
