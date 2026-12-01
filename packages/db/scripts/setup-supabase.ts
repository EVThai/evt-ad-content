// ตั้งฐานข้อมูล Supabase ครั้งแรก / หลังมี migration ใหม่ — คำสั่งเดียว รันซ้ำได้ (ดู docs/DEPLOY.md)
//   MIGRATION_DATABASE_URL = Session pooler (5432) ด้วย postgres.<project-ref>
//   EVT_APP_PASSWORD       = รหัสผ่านของบัญชี evt_app ที่แอปใช้ — ตั้งตอนสร้างบัญชีครั้งแรก · ส่งผ่าน environment เท่านั้น ห้ามเก็บใน repo
//   RESET_EVT_APP_PASSWORD=1 = เปลี่ยนรหัส evt_app เป็น EVT_APP_PASSWORD (ไม่ตั้ง = บัญชีที่มีแล้วไม่เปลี่ยนรหัส
//                              เพราะเปลี่ยนแต่ละครั้งแอปบน Vercel ต่อฐานข้อมูลไม่ได้ชั่วครู่)
// ทำ: migrate → บัญชี evt_app + สิทธิ์ → timezone Asia/Bangkok → ถอนสิทธิ์ Data API (anon/authenticated) → หมวดเริ่มต้น (seed.sql)
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";
import { connectionOptions } from "../src/drizzle";

const url = process.env.MIGRATION_DATABASE_URL?.trim();
const appPassword = process.env.EVT_APP_PASSWORD ?? "";
if (!url) throw new Error("ตั้ง MIGRATION_DATABASE_URL (Session pooler 5432, postgres.<project-ref>)");
if (appPassword.length < 20) throw new Error("ตั้ง EVT_APP_PASSWORD อย่างน้อย 20 ตัวอักษร");

const client = new Client(connectionOptions(url));
await client.connect();
const q = (text: string, values?: unknown[]) => client.query(text, values);

try {
  await migrate(drizzle(client), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
  console.log("✓ migrate");

  // บัญชีแอป: ไม่ใช่เจ้าของตาราง — อ่าน/เขียนข้อมูลได้ แก้โครงสร้างไม่ได้
  const exists = (await q("select 1 from pg_roles where rolname = 'evt_app'")).rowCount;
  const resetPassword = !exists || process.env.RESET_EVT_APP_PASSWORD === "1";
  if (resetPassword) {
    const pw = (await q("select quote_literal($1) as v", [appPassword])).rows[0].v as string;
    await q(`${exists ? "alter" : "create"} role evt_app login password ${pw}`);
  }
  await q("alter role evt_app set timezone = 'Asia/Bangkok'");
  for (const sql of [
    "grant usage on schema public to evt_app",
    "grant select, insert, update, delete on all tables in schema public to evt_app",
    "grant usage, select on all sequences in schema public to evt_app",
    "alter default privileges in schema public grant select, insert, update, delete on tables to evt_app",
    "alter default privileges in schema public grant usage, select on sequences to evt_app",
    // audit log แก้/ลบย้อนหลังไม่ได้ — ลบตามอายุผ่านฟังก์ชัน purge_audit_logs (security definer, migration 0017)
    "revoke update, delete, truncate on audit_logs from evt_app",
    "revoke all on function public.purge_audit_logs(integer, integer) from public",
    "grant execute on function public.purge_audit_logs(integer, integer) to evt_app",
  ])
    await q(sql);
  console.log(`✓ บัญชี evt_app (${!exists ? "สร้างใหม่" : resetPassword ? "เปลี่ยนรหัสผ่าน" : "มีอยู่แล้ว ไม่เปลี่ยนรหัส"})`);

  // ทั้งฐานข้อมูล: บาง plan ไม่ให้ postgres แก้ — บัญชี evt_app ตั้งแล้วด้านบน จึงไม่ถือว่าล้ม
  await q("alter database postgres set timezone = 'Asia/Bangkok'").then(
    () => console.log("✓ timezone Asia/Bangkok"),
    (e) => console.warn(`! ตั้ง timezone ทั้งฐานข้อมูลไม่ได้ (${e.message}) — evt_app ตั้งแล้ว`),
  );

  // กันไว้อีกชั้นเผื่อมีคนเปิด Data API ภายหลัง (แอปไม่ได้ใช้ PostgREST)
  const apiRoles = (await q("select rolname from pg_roles where rolname in ('anon', 'authenticated')")).rows.map((r) => r.rolname as string);
  if (apiRoles.length) {
    const who = apiRoles.join(", ");
    for (const kind of ["tables", "sequences", "functions"]) {
      await q(`revoke all on all ${kind} in schema public from ${who}`);
      await q(`alter default privileges in schema public revoke all on ${kind} from ${who}`);
    }
    console.log(`✓ ถอนสิทธิ์ ${who}`);
  }

  await q(readFileSync(new URL("./seed.sql", import.meta.url), "utf8"));
  console.log("✓ หมวดโฆษณาเริ่มต้น");
} finally {
  await client.end();
}
