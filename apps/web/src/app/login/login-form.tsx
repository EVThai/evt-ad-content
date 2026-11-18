"use client";

import { useState } from "react";
import { authButton, authInput } from "../auth-card";

const ERRORS: Record<string, string> = {
  invalid_credentials: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง",
  invalid_body: "กรุณากรอกข้อมูลให้ครบ",
  too_many_attempts: "ใส่รหัสผ่านผิดหลายครั้ง กรุณารอ 15 นาทีแล้วลองใหม่",
};

/** evtMode = บัญชี EVT Staff Portal (username + รหัสผ่าน + OTP ถ้าเปิด 2FA) · ไม่ใช่ = บัญชีของระบบเอง (ชื่อผู้ใช้หรืออีเมล) */
export function LoginForm({ next, evtMode }: { next: string; evtMode: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [otpRequired, setOtpRequired] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    const payload = evtMode
      ? { username: form.get("ident"), password: form.get("password"), otp: otpRequired ? form.get("otp") : undefined }
      : { username: form.get("ident"), password: form.get("password") };
    try {
      const res = await fetch("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
      if (res.ok) {
        const body = (await res.json().catch(() => ({}))) as { mustChangePassword?: boolean };
        // โหลดหน้าใหม่ทั้งหน้า ให้ server component อ่าน cookie ใหม่ · รหัสชั่วคราว → ไปตั้งรหัสใหม่ก่อน
        window.location.assign(body.mustChangePassword ? "/account/password" : next);
        return;
      }
      const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string; otpRequired?: boolean };
      if (body.otpRequired) setOtpRequired(true);
      setError(body.message ?? ERRORS[body.error ?? ""] ?? "เข้าสู่ระบบไม่สำเร็จ ลองใหม่อีกครั้ง");
    } catch {
      setError("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้");
    }
    setBusy(false);
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {evtMode && (
        <p className="rounded-xl border border-green-100 bg-green-50 p-3 text-xs text-gray-700">
          ใช้ชื่อผู้ใช้และรหัสผ่านเดียวกับ EVT Staff Portal · ต้องได้รับสิทธิ์เมนู &quot;EVT Ad Content&quot;
        </p>
      )}
      <label className="block">
        <span className="text-sm font-medium">{evtMode ? "ชื่อผู้ใช้" : "ชื่อผู้ใช้หรืออีเมล"}</span>
        <input name="ident" type="text" autoComplete="username" required className={`mt-1 ${authInput}`} />
      </label>
      <label className="block">
        <span className="text-sm font-medium">รหัสผ่าน</span>
        <input name="password" type="password" autoComplete="current-password" required className={`mt-1 ${authInput}`} />
      </label>
      {otpRequired && (
        <label className="block">
          <span className="text-sm font-medium">รหัสยืนยัน 2 ขั้น (6 หลักจากแอป Authenticator)</span>
          <input
            name="otp"
            inputMode="numeric"
            pattern="\d{6}"
            maxLength={6}
            autoComplete="one-time-code"
            required
            autoFocus
            className={`mt-1 text-center font-mono tracking-[0.5em] ${authInput}`}
          />
        </label>
      )}
      {error && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy} className={authButton}>
        {busy ? "กำลังเข้าสู่ระบบ…" : "เข้าสู่ระบบ"}
      </button>
    </form>
  );
}
