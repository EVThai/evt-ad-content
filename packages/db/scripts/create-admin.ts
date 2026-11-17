// สร้าง super_admin คนแรก — มี super_admin อยู่แล้ว = ข้าม ไม่แก้บัญชีเดิม
// ADMIN_EMAIL=... [ADMIN_DISPLAY_NAME=...] [ADMIN_PASSWORD=...] pnpm --filter @evt/ad-db create-admin
// รหัสผ่าน: ADMIN_PASSWORD หรือไม่ตั้ง = สุ่มและแสดงครั้งเดียว — ทั้งสองแบบต้องเปลี่ยนเมื่อ login ครั้งแรก · ห้ามเก็บรหัสผ่านไว้ในโค้ด / repo — ส่งผ่าน environment ตอนรันเท่านั้น
// ใช้ DATABASE_URL (บัญชี evt_app มีสิทธิ์ insert users/audit_logs ตาม supabase-setup.sql)
import bcrypt from "bcryptjs";
import { randomBytes } from "crypto";
import { eq, sql } from "drizzle-orm";
import { getDb, schema as s } from "../src/drizzle";

const db = getDb();

function temporaryPassword() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  return Array.from(randomBytes(16), (b) => chars[b % chars.length]).join("");
}

async function main() {
  const [{ admins }] = await db
    .select({ admins: sql<number>`count(*)::int` })
    .from(s.users)
    .where(eq(s.users.role, "super_admin"));
  if (admins > 0) return console.log(`มี super_admin แล้ว (${admins} บัญชี) — ข้าม`);

  const email = (process.env.ADMIN_EMAIL ?? "").trim().toLowerCase();
  const displayName = (process.env.ADMIN_DISPLAY_NAME ?? "Administrator").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("กรุณาตั้ง ADMIN_EMAIL ให้เป็นอีเมลที่ถูกต้อง");
  const [taken] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.email, email)).limit(1);
  if (taken) throw new Error(`อีเมล ${email} มีบัญชีอยู่แล้ว (แต่ไม่ใช่ super_admin) — แก้ที่ฐานข้อมูลหรือใช้อีเมลอื่น`);

  const given = process.env.ADMIN_PASSWORD ?? "";
  if (given && (given.length < 12 || !/[A-Za-z]/.test(given) || !/\d/.test(given)))
    throw new Error("ADMIN_PASSWORD ต้องยาวอย่างน้อย 12 ตัวอักษร และมีทั้งตัวอักษรภาษาอังกฤษและตัวเลข");
  const password = given || temporaryPassword();

  const passwordHash = await bcrypt.hash(password, 10);
  await db.transaction(async (tx) => {
    const [user] = await tx
      .insert(s.users)
      .values({ email, displayName, passwordHash, role: "super_admin", mustChangePassword: true })
      .returning({ id: s.users.id });
    await tx.insert(s.auditLogs).values({
      userId: user.id,
      action: "create",
      entity: "user",
      entityId: user.id,
      detail: "สร้าง super_admin คนแรก (create-admin)",
    });
  });
  console.log(`สร้าง super_admin ${email} แล้ว`);
  if (!given) console.log(`รหัสผ่าน (แสดงครั้งเดียว): ${password}`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => db.$client.end());
