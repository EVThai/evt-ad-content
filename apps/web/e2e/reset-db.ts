// ล้างและเตรียมฐานข้อมูล E2E (AD-158) — Playwright เรียกเองก่อนทุกรอบผ่าน db.setup.ts
// รันเองได้: pnpm --filter @evt/ad-web e2e:reset
// สร้างฐานข้อมูลถ้ายังไม่มี → ลบทุกตาราง → migration จริงทุกไฟล์ (แบบเดียวกับ tests/helpers/db.mts) → ข้อมูลตั้งต้น
// ไม่ต่อ Station API / evt-office / R2 / FCM — ข้อมูลโครงการ/สาย/ป้าย ใส่ตรงๆ
import bcrypt from "bcryptjs";
import { readdirSync, readFileSync } from "fs";
import path from "path";
import { Client } from "pg";
import { E2E_PASSWORD, E2E_TEMP_USER, E2E_TEMP_USER2, E2E_USERS, e2eDatabaseUrl } from "./env";

// __dirname (ไม่ใช่ import.meta) — Playwright คอมไพล์ package นี้เป็น CommonJS
const MIGRATIONS = path.resolve(__dirname, "../../../packages/db/drizzle");
const SEED_SQL = path.resolve(__dirname, "../../../packages/db/scripts/seed.sql");

async function ensureDatabase(url: string) {
  const u = new URL(url);
  const name = decodeURIComponent(u.pathname.replace(/^\//, ""));
  u.pathname = "/postgres";
  const admin = new Client({ connectionString: u.toString() });
  await admin.connect();
  try {
    const exists = (await admin.query("select 1 from pg_database where datname = $1", [name])).rowCount;
    if (!exists) {
      await admin.query(`create database "${name.replace(/"/g, '""')}"`);
      console.log(`สร้างฐานข้อมูล ${name}`);
    }
  } finally {
    await admin.end();
  }
}

export async function resetE2eDb() {
  const url = e2eDatabaseUrl();
  await ensureDatabase(url);
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    await db.query("drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;");
    const files = readdirSync(MIGRATIONS).filter((n) => n.endsWith(".sql")).sort();
    for (const f of files) for (const st of readFileSync(path.join(MIGRATIONS, f), "utf8").split("--> statement-breakpoint")) if (st.trim()) await db.query(st);
    await db.query(readFileSync(SEED_SQL, "utf8"));

    // โครงการ / สาย / ป้าย (ปกติ sync จาก Station API)
    await db.query(`insert into project_refs (project_code, name, synced_at) values ('CU', 'จุฬาลงกรณ์มหาวิทยาลัย', now() - interval '1 day'), ('KU', 'มหาวิทยาลัยเกษตรศาสตร์', now() - interval '1 day')`);
    await db.query(`insert into route_refs (route_id, project_code, name, color) values (101, 'CU', 'สาย 1', '#00652E'), (201, 'KU', 'สาย A', '#1565C0')`);
    await db.query(`insert into stop_refs (stop_id, project_code, name_th, lon, lat) values
      (1001, 'CU', 'หอประชุม', 100.5320, 13.7380), (1002, 'CU', 'คณะวิศวกรรมศาสตร์', 100.5330, 13.7365), (2001, 'KU', 'ประตูงามวงศ์วาน', 100.5700, 13.8470)`);
    await db.query(`insert into route_stop_refs (route_id, stop_id, sequence) values (101, 1001, 1), (101, 1002, 2), (201, 2001, 1)`);
    // ผู้ลงโฆษณาของโครงการ (sync สร้างให้) + ผู้ลงโฆษณาทั่วไป
    await db.query(`insert into advertisers (name, project_code) values ('จุฬาลงกรณ์มหาวิทยาลัย', 'CU'), ('มหาวิทยาลัยเกษตรศาสตร์', 'KU')`);
    await db.query(`insert into advertisers (name) values ('บริษัททดสอบ จำกัด')`);

    // บัญชีแบบระบบเอง (ไม่ตั้ง EVT_OFFICE_API_URL) — login ด้วย username
    const hash = await bcrypt.hash(E2E_PASSWORD, 10);
    for (const u of Object.values(E2E_USERS))
      await db.query("insert into users (evt_username, display_name, password_hash, role) values ($1, $2, $3, $4)", [u.username, u.displayName, hash, u.role]);
    for (const u of [E2E_TEMP_USER, E2E_TEMP_USER2])
      await db.query("insert into users (evt_username, display_name, password_hash, role, must_change_password) values ($1, $2, $3, $4, true)", [u.username, u.displayName, hash, u.role]);
    await db.query(`insert into user_projects (user_id, project_code) select id, 'CU' from users where evt_username = $1`, [E2E_USERS.projectAdmin.username]);
    console.log(`ฐานข้อมูล E2E พร้อม: migration ${files.length} ไฟล์ · บัญชี ${Object.keys(E2E_USERS).length + 2} บัญชี`);
  } finally {
    await db.end();
  }
}

if (require.main === module)
  resetE2eDb().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  });
