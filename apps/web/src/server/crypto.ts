import { createHash, randomBytes, timingSafeEqual } from "crypto";

export const sha256Hex = (s: string) => createHash("sha256").update(s).digest("hex");

/** token แบบสุ่ม (base64url) สำหรับ session / device key */
export const randomToken = (bytes = 32) => randomBytes(bytes).toString("base64url");

export function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}
