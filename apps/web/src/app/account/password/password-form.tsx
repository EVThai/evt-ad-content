"use client";

import { useState } from "react";
import { authButton, authInput } from "../../auth-card";

const ERRORS: Record<string, string> = {
  current_password_incorrect: "รหัสผ่านปัจจุบันไม่ถูกต้อง",
  invalid_body: "กรุณากรอกให้ครบ",
};

const input = `mt-1 ${authInput}`;

export function PasswordForm() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    if (form.get("next") !== form.get("confirm")) return setError("รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน");
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ current: form.get("current"), next: form.get("next") }),
      });
      if (res.ok) {
        window.location.assign("/");
        return;
      }
      const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      setError(body.message ?? ERRORS[body.error ?? ""] ?? "เปลี่ยนรหัสผ่านไม่สำเร็จ");
    } catch {
      setError("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้");
    }
    setBusy(false);
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <label className="block">
        <span className="text-sm font-medium">รหัสผ่านปัจจุบัน</span>
        <input name="current" type="password" autoComplete="current-password" required className={input} />
      </label>
      <label className="block">
        <span className="text-sm font-medium">รหัสผ่านใหม่</span>
        <input name="next" type="password" autoComplete="new-password" required className={input} />
      </label>
      <label className="block">
        <span className="text-sm font-medium">ยืนยันรหัสผ่านใหม่</span>
        <input name="confirm" type="password" autoComplete="new-password" required className={input} />
      </label>
      {error && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy}
        className={authButton}
      >
        {busy ? "กำลังบันทึก…" : "บันทึกรหัสผ่านใหม่"}
      </button>
    </form>
  );
}
