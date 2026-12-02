// บัญชีของ smoke test — ค่าเริ่มต้น = บัญชี dev จาก seed:dev (packages/db/scripts/seed-dev.ts, รหัส dev ที่รู้กันทั่วไป ไม่ใช่ความลับ)
// เครื่องที่ใช้บัญชีอื่น: ตั้ง DEV_SMOKE_ADMIN / DEV_SMOKE_SALES / DEV_SMOKE_PASSWORD
const password = process.env.DEV_SMOKE_PASSWORD ?? "P@ssw0rd";

export const DEV_USERS = {
  admin: { username: process.env.DEV_SMOKE_ADMIN ?? "admin", password },
  sales: { username: process.env.DEV_SMOKE_SALES ?? "user", password },
} as const;
export type DevRole = keyof typeof DEV_USERS;

export const devAuthFile = (role: DevRole) => `e2e-dev/.auth/${role}.json`;
