// ค่าที่ใช้ร่วมกันของ E2E (AD-158) — ฐานข้อมูลแยกเฉพาะ E2E เท่านั้น ห้ามชี้ไปฐานข้อมูลที่ใช้งานอยู่หรือ production
export const E2E_PORT = Number(process.env.E2E_PORT ?? 3011);
export const E2E_BASE_URL = `http://localhost:${E2E_PORT}`;

/** รหัสผ่านของบัญชีทดสอบ — ใช้ได้เฉพาะฐานข้อมูล E2E ที่ reset ทุกครั้ง ไม่ใช่ความลับ */
export const E2E_PASSWORD = "E2e-Passw0rd!";

export const E2E_USERS = {
  admin: { username: "e2e-admin", displayName: "E2E ผู้ดูแลระบบ", role: "super_admin" },
  sales: { username: "e2e-sales", displayName: "E2E ฝ่ายขาย", role: "sales" },
  projectAdmin: { username: "e2e-pa", displayName: "E2E ผู้ดูแลโครงการ", role: "project_admin" },
  approver: { username: "e2e-approver", displayName: "E2E ผู้อนุมัติ", role: "ad_approver" },
} as const;
export type E2eRole = keyof typeof E2E_USERS;

/** บัญชีรหัสชั่วคราว — ทดสอบการบังคับเปลี่ยนรหัส (ไม่ใช้ login ร่วมกับ test อื่น) */
export const E2E_TEMP_USER = { username: "e2e-temp", displayName: "E2E รหัสชั่วคราว", role: "sales" } as const;
/** บัญชีรหัสชั่วคราวอีกบัญชี — account.spec เปลี่ยนรหัสจริง (แยกจาก auth.spec ที่ต้องการให้ยังเป็นรหัสชั่วคราว) */
export const E2E_TEMP_USER2 = { username: "e2e-temp2", displayName: "E2E เปลี่ยนรหัส", role: "sales" } as const;

export const authFile = (role: E2eRole) => `e2e/.auth/${role}.json`;

/** URL ฐานข้อมูล E2E — ต้องเป็นเครื่องนี้และชื่อลงท้าย _e2e (กันรันผิดฐานข้อมูล เพราะ reset ลบทุกตาราง) */
export function e2eDatabaseUrl(): string {
  const raw = process.env.E2E_DATABASE_URL?.trim();
  if (!raw)
    throw new Error(
      "ตั้ง E2E_DATABASE_URL ก่อน เช่น postgresql://postgres:<รหัส>@127.0.0.1:5432/evt_ad_content_e2e (ฐานข้อมูลจะถูกล้างทุกครั้งที่รัน)",
    );
  const u = new URL(raw);
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(u.hostname)) throw new Error(`E2E_DATABASE_URL ต้องเป็นเครื่องนี้ (ได้ ${u.hostname})`);
  if (!u.pathname.replace(/^\//, "").endsWith("_e2e")) throw new Error("ชื่อฐานข้อมูลใน E2E_DATABASE_URL ต้องลงท้ายด้วย _e2e");
  return raw;
}
