// ฐานข้อมูลสำหรับ test — PGlite (Postgres ในหน่วยความจำ) + migration จริง · ไม่ต้องมี Postgres / R2
// node --test รันแต่ละไฟล์ใน process แยก → แต่ละไฟล์ได้ DB ใหม่ของตัวเอง
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { readdirSync, readFileSync } from "fs";
import * as schema from "../../../../packages/db/src/drizzle/schema";

export { schema };
export const s = schema;

const MIGRATIONS = new URL("../../../../packages/db/drizzle/", import.meta.url);

/** DB ใหม่ที่ migrate แล้ว และให้ getDb() ของแอปใช้ตัวนี้ (ต้องเรียกก่อน import โค้ดแอป) */
export async function createTestDb() {
  const pg = new PGlite();
  for (const f of readdirSync(MIGRATIONS).filter((n) => n.endsWith(".sql")).sort())
    for (const st of readFileSync(new URL(f, MIGRATIONS), "utf8").split("--> statement-breakpoint")) await pg.exec(st);
  // drizzle ของ PGlite กับของ node-postgres ใช้ query API เดียวกัน — cast ให้โค้ดแอปรับได้
  const db = drizzle(pg, { schema }) as any;
  (globalThis as { __evtAdDb?: unknown }).__evtAdDb = db;
  return db;
}

// presigned URL คำนวณในเครื่อง ไม่ต่อ R2 — ใส่ค่าปลอมได้
Object.assign(process.env, { R2_ACCOUNT_ID: "test", R2_ACCESS_KEY_ID: "test", R2_SECRET_ACCESS_KEY: "test", R2_BUCKET: "test" });
