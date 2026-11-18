"use client";

// ผู้ดูแลโครงการ (AD-119) — username ของ EVT Staff Portal · มีผลเมื่อบัญชีนั้นได้บทบาท "ผู้ดูแลโครงการ" จากเมนูใน evt-office
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FaTimes } from "react-icons/fa";

export function ProjectAdmins({ code, admins, canManage }: { code: string; admins: string[]; canManage: boolean }) {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const base = `/api/admin/projects/${encodeURIComponent(code)}/admins`;

  async function call(url: string, method: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
      if (!res.ok) {
        setError(((await res.json().catch(() => ({}))) as { message?: string }).message ?? "บันทึกไม่สำเร็จ");
        return false;
      }
      router.refresh();
      return true;
    } catch {
      setError("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้");
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 border-t border-gray-100 pt-4 text-sm">
      <p className="text-gray-500">ผู้ดูแลโครงการ</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {admins.length === 0 && <span className="text-gray-400">ยังไม่มี</span>}
        {admins.map((a) => (
          <span key={a} className="inline-flex items-center gap-1 rounded-full bg-green-50 px-3 py-1 text-brand">
            {a}
            {canManage && (
              <button
                type="button"
                aria-label={`ลบ ${a}`}
                disabled={busy}
                onClick={() => confirm(`เอา ${a} ออกจากผู้ดูแลโครงการนี้?`) && call(`${base}/${encodeURIComponent(a)}`, "DELETE")}
                className="text-brand/60 hover:text-red-600"
              >
                <FaTimes size={10} />
              </button>
            )}
          </span>
        ))}
        {canManage && (
          <form
            className="flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await call(base, "POST", { username })) setUsername("");
            }}
          >
            <input
              aria-label="username ของ EVT Staff Portal"
              placeholder="username ของ portal"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-44 rounded-xl border border-gray-300 px-3 py-1 focus:border-brand focus:ring-2 focus:ring-brand focus:outline-none"
            />
            <button type="submit" disabled={busy} className="rounded-xl border border-gray-300 px-3 py-1 hover:bg-gray-50 disabled:opacity-60">
              เพิ่ม
            </button>
          </form>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-2 text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
