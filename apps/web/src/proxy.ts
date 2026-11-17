// ด่านแรกของหน้าหลังบ้าน: ไม่มี cookie session → ไปหน้า login พร้อม next
// ตรวจแค่ว่ามี cookie (เร็ว ไม่แตะ DB) — layout (admin) ตรวจ session จริงอีกชั้น · /api ตรวจด้วย requireAdmin เอง
import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "./server/session-cookie";

export function proxy(req: NextRequest) {
  if (req.cookies.has(SESSION_COOKIE)) return NextResponse.next();
  const url = new URL("/login", req.url);
  const next = req.nextUrl.pathname + req.nextUrl.search;
  if (next !== "/") url.searchParams.set("next", next);
  return NextResponse.redirect(url);
}

export const config = {
  // ทุกหน้า ยกเว้น API, ไฟล์ของ Next, ไฟล์ที่มีนามสกุล และหน้า login
  matcher: ["/((?!api/|_next/|login$|.*\\.[a-zA-Z0-9]+$).*)"],
};
