// นโยบายรหัสผ่าน + รหัสชั่วคราว — ใช้ทั้งเปลี่ยนรหัสเอง และ super_admin สร้าง/รีเซ็ตบัญชี
import bcrypt from "bcryptjs";
import { randomBytes } from "crypto";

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

/** รหัสชั่วคราว 16 ตัว (ไม่มีตัวที่สับสน 0/O, 1/l/I) — แสดงครั้งเดียว ผู้ใช้ต้องเปลี่ยนตอน login */
export function temporaryPassword() {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz";
  const digits = "23456789";
  const pick = (set: string, n: number) => Array.from(randomBytes(n), (b) => set[b % set.length]).join("");
  return `${pick(letters, 6)}${pick(digits, 4)}${pick(letters, 6)}`;
}

export const hashPassword = (password: string) => bcrypt.hash(password, 10);
