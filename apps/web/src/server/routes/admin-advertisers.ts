// ผู้ลงโฆษณา — เก็บเฉพาะชื่อองค์กร (PDPA: ผู้ติดต่อ/เบอร์/อีเมลอยู่ในระบบขาย ห้ามเก็บที่นี่)
// ไม่มีลบ (แคมเปญอ้างถึง) — ปิดใช้แทน · ชื่อซ้ำ (ไม่สนตัวพิมพ์/ช่องว่าง) ไม่ได้
import { asc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { getDb, schema, type Db } from "@evt/ad-db";
import { audit } from "../audit";
import { requireAdmin, type AdminEnv } from "../auth";

const s = schema;
const nameSchema = z.string().trim().min(1).max(200);

export const listAdvertisers = (db: Db = getDb()) => db.select().from(s.advertisers).orderBy(asc(s.advertisers.name));

async function nameTaken(db: Db, name: string, exceptId?: string) {
  const rows = await db
    .select({ id: s.advertisers.id })
    .from(s.advertisers)
    .where(sql`lower(btrim(${s.advertisers.name})) = ${name.toLowerCase()}`);
  return rows.some((r) => r.id !== exceptId);
}

export const adminAdvertiserRoutes = new Hono<AdminEnv>()
  .use(requireAdmin(["super_admin", "sales"]))

  .get("/", async (c) => c.json({ advertisers: await listAdvertisers() }))

  .post("/", async (c) => {
    const parsed = z.object({ name: nameSchema }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
    const db = getDb();
    if (await nameTaken(db, parsed.data.name)) return c.json({ error: "name_taken", message: "มีผู้ลงโฆษณาชื่อนี้แล้ว" }, 409);
    const [row] = await db.insert(s.advertisers).values({ name: parsed.data.name }).returning();
    await audit({ userId: c.get("user").id, action: "create", entity: "advertiser", entityId: row.id, detail: row.name });
    return c.json({ advertiser: row }, 201);
  })

  .patch("/:id", async (c) => {
    const parsed = z.object({ name: nameSchema.optional(), active: z.boolean().optional() }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
    const id = c.req.param("id");
    const db = getDb();
    const [cur] = await db.select().from(s.advertisers).where(eq(s.advertisers.id, id)).limit(1);
    if (!cur) return c.json({ error: "not_found" }, 404);
    const name = parsed.data.name ?? cur.name;
    const active = parsed.data.active ?? cur.active;
    if (name !== cur.name && (await nameTaken(db, name, id))) return c.json({ error: "name_taken", message: "มีผู้ลงโฆษณาชื่อนี้แล้ว" }, 409);
    await db.update(s.advertisers).set({ name, active }).where(eq(s.advertisers.id, id));
    const changes = [name !== cur.name && `ชื่อ ${cur.name} → ${name}`, active !== cur.active && (active ? "เปิดใช้" : "ปิดใช้")].filter(Boolean);
    if (changes.length) await audit({ userId: c.get("user").id, action: "update", entity: "advertiser", entityId: id, detail: changes.join(" · ") });
    return c.json({ ok: true });
  });
