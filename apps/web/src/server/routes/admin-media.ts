// อัปโหลดสื่อ: (1) ขอ URL → (2) browser PUT ไฟล์ตรงเข้า R2 → (3) แจ้งว่าเสร็จพร้อม sha256 ที่ browser คำนวณ
import { randomUUID } from "crypto";
import { and, eq, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { getDb, schema } from "@evt/ad-db";
import { MEDIA_KINDS } from "@evt/ad-shared";
import { audit } from "../audit";
import { requireAdmin, type AdminEnv } from "../auth";
import { presignUpload } from "../r2";

/** สเปกไฟล์ที่รับ — ปรับตามสเปกจอจริง */
export const MEDIA_LIMITS = {
  video: { mimes: ["video/mp4"], maxBytes: 200 * 1024 * 1024 },
  image: { mimes: ["image/jpeg", "image/png", "image/webp"], maxBytes: 10 * 1024 * 1024 },
  audio: { mimes: ["audio/mpeg", "audio/aac", "audio/mp4"], maxBytes: 20 * 1024 * 1024 },
} as const;

const requestSchema = z.object({
  kind: z.enum(MEDIA_KINDS),
  mime: z.string(),
  bytes: z.number().int().positive(),
  originalName: z.string().min(1).max(200),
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

export const adminMediaRoutes = new Hono<AdminEnv>()
  .use(requireAdmin(["super_admin", "sales", "project_admin"]))

  .post("/upload-url", async (c) => {
    const parsed = requestSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues.slice(0, 5) }, 400);
    const b = parsed.data;
    const limit = MEDIA_LIMITS[b.kind];
    if (!(limit.mimes as readonly string[]).includes(b.mime)) return c.json({ error: "unsupported_type" }, 400);
    if (b.bytes > limit.maxBytes) return c.json({ error: "file_too_large", maxBytes: limit.maxBytes }, 400);

    const id = randomUUID();
    const now = new Date();
    const key = `media/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${id}.${EXT[b.mime]}`;
    await getDb().insert(schema.mediaAssets).values({
      id,
      r2Key: key,
      kind: b.kind,
      mime: b.mime,
      originalName: b.originalName,
      bytes: b.bytes,
      durationMs: b.durationMs ?? null,
      width: b.width ?? null,
      height: b.height ?? null,
      uploadedBy: c.get("user").id,
    });
    await audit({ userId: c.get("user").id, action: "create", entity: "media", entityId: id, detail: `${b.kind} ${b.bytes} bytes` });
    return c.json({ mediaId: id, uploadUrl: await presignUpload(key, b.mime), headers: { "Content-Type": b.mime } });
  })

  .post("/:id/complete", async (c) => {
    const body = z.object({ sha256: z.string().regex(/^[0-9a-f]{64}$/) }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    // TODO: HeadObject ตรวจขนาดจริงใน R2 ให้ตรงกับที่แจ้ง ก่อนเปิดให้ใช้
    const res = await getDb()
      .update(schema.mediaAssets)
      .set({ sha256: body.data.sha256 })
      .where(and(eq(schema.mediaAssets.id, c.req.param("id")), eq(schema.mediaAssets.uploadedBy, c.get("user").id), isNull(schema.mediaAssets.sha256)))
      .returning({ id: schema.mediaAssets.id });
    if (!res.length) return c.json({ error: "not_found" }, 404);
    await audit({ userId: c.get("user").id, action: "update", entity: "media", entityId: res[0].id, detail: "อัปโหลดเสร็จ (ยืนยัน sha256)" });
    return c.json({ ok: true });
  });
