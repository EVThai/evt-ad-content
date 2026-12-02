// key ของแอป StationAnnouncer (AD-126) — ใช้ได้ทุกโครงการ ฝังในแอปตอน build · super_admin เท่านั้น
// ออก key = แสดงครั้งเดียว (DB เก็บ sha256) · มีได้หลายอัน: ออกอันใหม่ → build แอปใหม่ → รถอัปเดตครบแล้วค่อยยกเลิกอันเก่า
import { desc, eq, isNull, and } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { getDb, schema, type Db } from "@evt/ad-db";
import { audit } from "../audit";
import { requireAdmin, type AdminEnv } from "../auth";
import { randomToken, sha256Hex } from "../crypto";

const s = schema;

export type AppKeyItem = { id: string; label: string; createdAt: string; lastUsedAt: string | null; revokedAt: string | null };

export async function listAppKeys(db: Db = getDb()): Promise<AppKeyItem[]> {
  const rows = await db.select().from(s.appApiKeys).orderBy(desc(s.appApiKeys.createdAt));
  return rows.map((k) => ({
    id: k.id,
    label: k.label,
    createdAt: k.createdAt.toISOString(),
    lastUsedAt: k.lastUsedAt?.toISOString() ?? null,
    revokedAt: k.revokedAt?.toISOString() ?? null,
  }));
}

export const adminAppKeyRoutes = new Hono<AdminEnv>()
  .use(requireAdmin(["super_admin"]))

  .get("/", async (c) => c.json({ keys: await listAppKeys() }))

  .post("/", async (c) => {
    const parsed = z.object({ label: z.string().trim().min(1).max(100) }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", message: "ต้องตั้งชื่อ key" }, 400);
    const key = randomToken(32);
    const db = getDb();
    const [row] = await db.insert(s.appApiKeys).values({ label: parsed.data.label, keyHash: sha256Hex(key), createdBy: c.get("user").id }).returning();
    await audit({ userId: c.get("user").id, action: "create", entity: "app_api_key", entityId: row.id, label: row.label, detail: row.label });
    return c.json({ id: row.id, apiKey: key }, 201);
  })

  // ยกเลิกมีผลทันที — รถที่แอปยังใช้ key นี้จะโหลดโฆษณาใหม่ไม่ได้ (โฆษณาที่โหลดไว้แล้วยังเล่นต่อ)
  .post("/:id/revoke", async (c) => {
    const id = c.req.param("id");
    if (!/^[0-9a-f-]{36}$/i.test(id)) return c.json({ error: "not_found" }, 404);
    const [row] = await getDb()
      .update(s.appApiKeys)
      .set({ revokedAt: new Date() })
      .where(and(eq(s.appApiKeys.id, id), isNull(s.appApiKeys.revokedAt)))
      .returning();
    if (!row) return c.json({ error: "not_found" }, 404);
    await audit({ userId: c.get("user").id, action: "update", entity: "app_api_key", entityId: id, label: row.label, changes: { revoked: [false, true] }, detail: `ยกเลิก ${row.label}` });
    return c.json({ ok: true });
  });
