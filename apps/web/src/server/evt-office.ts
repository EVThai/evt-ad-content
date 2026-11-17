// login ด้วยบัญชี evt-office (AD-117) — ใช้ API ของแอปมือถือ evt-office (portal.evthai.com)
//   POST {EVT_OFFICE_API_URL}/api/mobile/auth/login {username, password, otp?, client:"ad-content"} → token (session ของ evt-office)
//   GET  /api/mobile/me (Bearer) → ผู้ใช้ + features.adContent = สิทธิ์เมนู "EVT Ad Content"
//   POST /api/mobile/auth/logout (Bearer) → คืน token ทันที (ระบบนี้ออก session ของตัวเอง ไม่เก็บ token ของ evt-office)
// ไม่ตั้ง EVT_OFFICE_API_URL = ใช้บัญชีของระบบเอง (email + รหัสผ่าน) — สำหรับ dev/test
// PDPA: username/รหัสผ่านส่งไปยังระบบภายในองค์กรเท่านั้น ไม่เก็บรหัสผ่าน และไม่เก็บข้อมูลพนักงานจาก /me

export const evtOfficeEnabled = () => !!process.env.EVT_OFFICE_API_URL?.trim();
const base = () => process.env.EVT_OFFICE_API_URL!.trim().replace(/\/+$/, "");

export type EvtLoginResult =
  | { ok: true; token: string }
  | { ok: false; status: number; message: string; otpRequired: boolean };

export type EvtMe = {
  username: string;
  displayName: string;
  /** role ใน evt-office: admin | user */
  role: string;
  /** สิทธิ์ดูเมนู "EVT Ad Content" ใน evt-office = สิทธิ์ใช้ระบบนี้ */
  canUseAdContent: boolean;
};

async function login(username: string, password: string, otp?: string): Promise<EvtLoginResult> {
  const res = await fetch(`${base()}/api/mobile/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username, password, otp: otp || undefined, client: "ad-content" }),
    cache: "no-store",
  });
  const body = (await res.json().catch(() => ({}))) as { ok?: boolean; token?: string; error?: string; otpRequired?: boolean };
  if (res.ok && body.ok && body.token) return { ok: true, token: body.token };
  return {
    ok: false,
    status: res.status >= 500 ? 502 : res.status === 429 ? 429 : 401,
    message: res.status >= 500 ? "ระบบ EVT Staff Portal ไม่ตอบ กรุณาลองใหม่" : (body.error ?? "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง"),
    otpRequired: !!body.otpRequired,
  };
}

async function me(token: string): Promise<EvtMe> {
  const res = await fetch(`${base()}/api/mobile/me`, { headers: { authorization: `Bearer ${token}` }, cache: "no-store" });
  if (!res.ok) throw new Error(`evt-office /api/mobile/me → HTTP ${res.status}`);
  const body = (await res.json()) as {
    user: { username: string; displayName: string; role: string };
    features?: { adContent?: { view?: boolean } };
  };
  return {
    username: body.user.username,
    displayName: body.user.displayName,
    role: body.user.role,
    canUseAdContent: !!body.features?.adContent?.view,
  };
}

async function logout(token: string) {
  await fetch(`${base()}/api/mobile/auth/logout`, { method: "POST", headers: { authorization: `Bearer ${token}` }, cache: "no-store" }).catch(() => null);
}

/** จุดเรียก evt-office — test แทนที่ได้โดยไม่ต้องต่อ evt-office จริง */
export const evtOffice = { login, me, logout };
