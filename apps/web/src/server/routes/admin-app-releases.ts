// เวอร์ชันแอป StationAnnouncer ให้เครื่องอัปเดตตัวเอง (AD-131) — super_admin เท่านั้น
// อัปโหลด APK ตรงเข้า R2: ขอ presigned URL → PUT → ยืนยัน (ตรวจขนาดใน R2 + sha256 ที่ browser คำนวณ) — แนวเดียวกับคลังสื่อ
// version_code ต้องสูงกว่าทุกเวอร์ชันที่เคยอัปโหลด (รวมที่ยกเลิกแล้ว — อาจมีเครื่องติดตั้งไปแล้ว Android ลดเวอร์ชันไม่ได้)
import { randomUUID } from "crypto";
import { and, desc, eq, isNotNull, isNull, max } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { getDb, schema, type Db } from "@evt/ad-db";
import { audit } from "../audit";
import { requireAdmin, type AdminEnv } from "../auth";
import { storage } from "../r2";

const s = schema;

export const APK_MIME = "application/vnd.android.package-archive";
export const APK_MAX_BYTES = 200 * 1024 * 1024;

export type AppReleaseItem = {
  id: string;
  versionCode: number;
  versionName: string;
  notes: string | null;
  bytes: number;
  ready: boolean;
  createdAt: string;
  revokedAt: string | null;
};

export async function listAppReleases(db: Db = getDb()): Promise<AppReleaseItem[]> {
  const rows = await db.select().from(s.appReleases).orderBy(desc(s.appReleases.versionCode)).limit(100);
  return rows.map((r) => ({
    id: r.id,
    versionCode: r.versionCode,
    versionName: r.versionName,
    notes: r.notes,
    bytes: r.bytes,
    ready: !!r.sha256,
    createdAt: r.createdAt.toISOString(),
    revokedAt: r.revokedAt?.toISOString() ?? null,
  }));
}

/** เวอร์ชันที่เครื่องควรมี = version_code สูงสุดที่อัปโหลดเสร็จและไม่ยกเลิก · null = ไม่มี */
export async function latestAppRelease(db: Db = getDb()) {
  const [r] = await db
    .select()
    .from(s.appReleases)
    .where(and(isNotNull(s.appReleases.sha256), isNull(s.appReleases.revokedAt)))
    .orderBy(desc(s.appReleases.versionCode))
    .limit(1);
  return r ?? null;
}

const uploadSchema = z.object({
  versionCode: z.number().int().min(1).max(2_100_000_000),
  versionName: z.string().trim().min(1).max(50),
  notes: z.string().trim().max(500).nullable().default(null),
  bytes: z.number().int().min(1),
  mime: z.string().optional(),
});

export const adminAppReleaseRoutes = new Hono<AdminEnv>()
  .use(requireAdmin(["super_admin"]))

  .get("/", async (c) => c.json({ releases: await listAppReleases() }))

  .post("/upload-url", async (c) => {
    const parsed = uploadSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", message: parsed.error.issues.map((i) => i.message).join(" · ") }, 400);
    const v = parsed.data;
    if (v.bytes > APK_MAX_BYTES) return c.json({ error: "file_too_large", message: `ไฟล์ใหญ่เกิน ${APK_MAX_BYTES / 1024 / 1024} MB` }, 400);
    const db = getDb();
    // อัปโหลดค้าง (ไม่เสร็จ) ของ version_code เดิม = ลองใหม่ได้
    await db.delete(s.appReleases).where(and(eq(s.appReleases.versionCode, v.versionCode), isNull(s.appReleases.sha256)));
    const [{ top }] = await db.select({ top: max(s.appReleases.versionCode) }).from(s.appReleases);
    if (top !== null && v.versionCode <= top)
      return c.json({ error: "version_too_low", message: `versionCode ต้องมากกว่า ${top} (เวอร์ชันที่เคยอัปโหลดแล้ว)` }, 409);
    const now = new Date();
    // เก็บใต้ media/ ปี/เดือน เหมือนสื่อ (dev storage รองรับรูปแบบนี้) · งานล้างสื่อไม่แตะ เพราะไม่อยู่ใน media_assets
    const key = `media/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${randomUUID()}.apk`;
    const uploadUrl = await storage.presignUpload(key, APK_MIME);
    const [row] = await db
      .insert(s.appReleases)
      .values({ versionCode: v.versionCode, versionName: v.versionName, notes: v.notes, r2Key: key, bytes: v.bytes, uploadedBy: c.get("user").id })
      .returning({ id: s.appReleases.id });
    return c.json({ releaseId: row.id, uploadUrl, headers: { "Content-Type": APK_MIME } });
  })

  .post("/:id/complete", async (c) => {
    const parsed = z.object({ sha256: z.string().regex(/^[0-9a-f]{64}$/) }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
    const db = getDb();
    const [r] = await db
      .select()
      .from(s.appReleases)
      .where(and(eq(s.appReleases.id, c.req.param("id")), isNull(s.appReleases.sha256)))
      .limit(1);
    if (!r) return c.json({ error: "not_found" }, 404);
    const head = await storage.headObject(r.r2Key);
    if (!head) return c.json({ error: "not_uploaded", message: "ยังไม่พบไฟล์ใน storage — อัปโหลดใหม่" }, 409);
    if (head.bytes !== r.bytes) return c.json({ error: "size_mismatch", message: "ขนาดไฟล์ไม่ตรง — อัปโหลดใหม่" }, 409);
    await db.update(s.appReleases).set({ sha256: parsed.data.sha256 }).where(eq(s.appReleases.id, r.id));
    await audit({ userId: c.get("user").id, action: "create", entity: "app_release", entityId: r.id, label: r.versionName, detail: `${r.versionName} (${r.versionCode})` });
    return c.json({ ok: true });
  })

  // ยกเลิก = เครื่องที่ยังไม่อัปเดตจะไม่ได้เวอร์ชันนี้ (ได้เวอร์ชันก่อนหน้าที่ยังใช้ได้ ถ้าสูงกว่าที่เครื่องมี) · เครื่องที่ติดตั้งแล้วไม่ถูกถอย
  .post("/:id/revoke", async (c) => {
    const [r] = await getDb()
      .update(s.appReleases)
      .set({ revokedAt: new Date() })
      .where(and(eq(s.appReleases.id, c.req.param("id")), isNull(s.appReleases.revokedAt)))
      .returning();
    if (!r) return c.json({ error: "not_found" }, 404);
    await audit({ userId: c.get("user").id, action: "update", entity: "app_release", entityId: r.id, label: r.versionName, changes: { revoked: [false, true] }, detail: `ยกเลิก ${r.versionName} (${r.versionCode})` });
    return c.json({ ok: true });
  })

  .get("/:id/apk", async (c) => {
    const [r] = await getDb().select().from(s.appReleases).where(eq(s.appReleases.id, c.req.param("id"))).limit(1);
    if (!r?.sha256) return c.json({ error: "not_found" }, 404);
    return c.redirect(await storage.presignDownload(r.r2Key), 302);
  });
