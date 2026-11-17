// session สำหรับหน้า Next (server component) — ใช้ตรรกะเดียวกับ API ใน auth.ts
import { cookies } from "next/headers";
import { cache } from "react";
import { SESSION_COOKIE, loadSessionUser } from "./auth";

/** ผู้ใช้ที่ login อยู่ หรือ null · cache ต่อ request (layout + page เรียกซ้ำได้) */
export const currentUser = cache(async () => loadSessionUser((await cookies()).get(SESSION_COOKIE)?.value));

/** รับเฉพาะ path ภายในเว็บนี้ — กัน open redirect เช่น //evil.com หรือ /\evil.com */
export function safeNextPath(next: string | undefined) {
  return next && /^\/(?![/\\])/.test(next) ? next : "/";
}
