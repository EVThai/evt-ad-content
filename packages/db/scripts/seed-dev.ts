// บัญชีสำหรับรันใน local (dev) — username admin / user รหัส P@ssw0rd (รหัส dev ที่รู้กันทั่วไป ไม่ใช่ความลับ)
// pnpm --filter @evt/ad-db seed:dev · รันซ้ำได้ (มีแล้วข้าม) · ปฏิเสธเมื่อ NODE_ENV=production หรือ DATABASE_URL เป็น Supabase
// login ด้วยบัญชีนี้ได้เฉพาะโหมดบัญชีของระบบเอง (ไม่ตั้ง EVT_OFFICE_API_URL)
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { getDb, schema as s } from "../src/drizzle";

const DEV_PASSWORD = "P@ssw0rd";
const ACCOUNTS = [
  { evtUsername: "admin", displayName: "Admin (dev)", role: "super_admin" as const },
  { evtUsername: "user", displayName: "User (dev)", role: "sales" as const },
];

function assertNotProduction() {
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.NODE_ENV === "production" || /supabase\.(com|co)/i.test(url))
    throw new Error("seed:dev ใช้กับฐานข้อมูล local เท่านั้น — ปฏิเสธเพราะเป็น production/Supabase");
}

async function main() {
  assertNotProduction();
  const db = getDb();
  const passwordHash = await bcrypt.hash(DEV_PASSWORD, 10);
  for (const a of ACCOUNTS) {
    const [existing] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.evtUsername, a.evtUsername)).limit(1);
    if (existing) {
      console.log(`มี ${a.evtUsername} แล้ว — ข้าม`);
      continue;
    }
    await db.insert(s.users).values({ ...a, passwordHash, mustChangePassword: false });
    console.log(`สร้าง ${a.evtUsername} (${a.role})`);
  }
  console.log(`รหัสผ่านบัญชี dev: ${DEV_PASSWORD}`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => getDb().$client.end());
