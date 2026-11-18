// Drizzle client — ใช้ใน API (Vercel Functions)
// DATABASE_URL = Supabase Transaction pooler (port 6543) ด้วยบัญชี evt_app · ตรวจใบรับรองด้วย Supabase Root CA ที่มากับโค้ด
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";
import { SUPABASE_ROOT_CA } from "./supabase-ca";

export * as schema from "./schema";

function databaseUrl() {
  const url = process.env.DATABASE_URL?.trim().replace(/^(["'])([\s\S]*)\1$/, "$2").trim();
  if (!url) throw new Error("DATABASE_URL is not set");
  if (!/^postgres(ql)?:\/\//.test(url)) throw new Error("DATABASE_URL ต้องขึ้นต้นด้วย postgresql://");
  return url;
}

/** connection string → ค่าเชื่อมต่อของ pg · Supabase: ตรวจใบรับรองด้วย Root CA ที่มากับโค้ด (ใช้ทั้งแอปและสคริปต์ตั้งฐานข้อมูล) */
export function connectionOptions(raw: string) {
  const u = new URL(raw);
  const isSupabase = /\.supabase\.(com|co)$/i.test(u.hostname);
  // ssl ใน URL จะทับค่า ssl ของ Pool — ตัดออกแล้วกำหนดเองเมื่อเป็น Supabase
  if (isSupabase) for (const p of ["ssl", "sslmode", "sslrootcert", "uselibpqcompat"]) u.searchParams.delete(p);
  return {
    connectionString: isSupabase ? u.toString() : raw,
    ssl: isSupabase ? { ca: process.env.DATABASE_CA_CERT || SUPABASE_ROOT_CA, rejectUnauthorized: true } : undefined,
  };
}

function createDb() {
  const pool = new Pool({
    ...connectionOptions(databaseUrl()),
    // Vercel Functions: instance ละ connection น้อยๆ — pooler ของ Supabase จัดการต่อ
    max: 3,
    idleTimeoutMillis: 10_000,
  });
  return drizzle(pool, { schema });
}

export type Db = ReturnType<typeof createDb>;

// ใช้ instance เดิมข้ามการเรียกใน function instance เดียวกัน (และข้าม hot reload ตอน dev)
const g = globalThis as unknown as { __evtAdDb?: Db };
export function getDb(): Db {
  return (g.__evtAdDb ??= createDb());
}
