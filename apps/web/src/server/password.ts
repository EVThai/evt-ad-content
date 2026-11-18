// นโยบายรหัสผ่านของบัญชีระบบเอง (โหมด local/dev) — บัญชี EVT Staff Portal เปลี่ยนรหัสที่ portal
import bcrypt from "bcryptjs";

export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 200;

/** ข้อความภาษาไทยถ้าไม่ผ่าน · null = ผ่าน */
export function passwordProblem(password: string, email: string): string | null {
  if (password.length < PASSWORD_MIN) return `รหัสผ่านต้องมีอย่างน้อย ${PASSWORD_MIN} ตัวอักษร`;
  if (password.length > PASSWORD_MAX) return "รหัสผ่านยาวเกินไป";
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return "รหัสผ่านต้องมีทั้งตัวอักษรภาษาอังกฤษและตัวเลข";
  const name = email.split("@")[0].toLowerCase();
  if (name.length >= 3 && password.toLowerCase().includes(name)) return "รหัสผ่านต้องไม่มีชื่ออีเมลอยู่ในรหัสผ่าน";
  return null;
}

export const hashPassword = (password: string) => bcrypt.hash(password, 10);
