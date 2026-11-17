// session สำหรับหน้า Next (server component) — ใช้ตรรกะเดียวกับ API ใน auth.ts
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { SESSION_COOKIE, loadSessionUser } from "./auth";

/** ผู้ใช้ที่ login อยู่ หรือ null · cache ต่อ request (layout + page เรียกซ้ำได้) */
export const currentUser = cache(async () => loadSessionUser((await cookies()).get(SESSION_COOKIE)?.value));

/**
 * ผู้ใช้ที่ login อยู่ — ไม่มี = ไปหน้า login
 * ทุก page ต้องเรียกเอง: Next render layout กับ page พร้อมกัน จึงพึ่ง redirect ใน layout อย่างเดียวไม่ได้
 */
export async function requireUser(next?: string) {
  const user = await currentUser();
  if (!user) redirect(next ? `/login?next=${encodeURIComponent(next)}` : "/login");
  // ใช้รหัสชั่วคราวอยู่ → ต้องตั้งรหัสใหม่ก่อนใช้หน้าอื่น
  if (user.mustChangePassword) redirect(PASSWORD_PAGE);
  return user;
}

export const PASSWORD_PAGE = "/account/password";

/**
 * รับเฉพาะ path ภายในเว็บนี้ — กัน open redirect เช่น //evil.com, /\evil.com, /<TAB>/evil.com (browser ตัด tab/CR/LF ทิ้ง)
 * แปลงด้วย URL จริงแล้วต้องได้ origin เดิม · คืน path ที่ normalize แล้ว
 */
export function safeNextPath(next: string | undefined) {
  if (!next || !next.startsWith("/") || /[\u0000-\u001f\\]/.test(next)) return "/";
  const base = "http://same.invalid";
  try {
    const u = new URL(next, base);
    return u.origin === base ? u.pathname + u.search : "/";
  } catch {
    return "/";
  }
}
