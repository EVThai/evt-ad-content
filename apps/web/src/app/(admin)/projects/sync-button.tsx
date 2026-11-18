"use client";

// ปุ่มดึงโครงการ/สาย/ป้ายจากระบบโครงการเดินรถ (AD-118) — super_admin เท่านั้น
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FaSyncAlt } from "react-icons/fa";

const fmt = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "medium", timeStyle: "short" }) : "ยังไม่เคยดึงข้อมูล";

export function SyncButton({ lastSync, canSync }: { lastSync: string | null; canSync: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function sync() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/projects/sync", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { message?: string; projects?: number; detail?: Record<string, { routes: number; stops: number }> };
      if (res.ok) {
        const routes = Object.values(data.detail ?? {}).reduce((n, d) => n + d.routes, 0);
        const stops = Object.values(data.detail ?? {}).reduce((n, d) => n + d.stops, 0);
        setMsg({ ok: true, text: `ดึงข้อมูลแล้ว ${data.projects ?? 0} โครงการ · ${routes} สาย · ${stops} ป้าย` });
        router.refresh();
      } else setMsg({ ok: false, text: data.message ?? "ดึงข้อมูลไม่สำเร็จ" });
    } catch {
      setMsg({ ok: false, text: "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้" });
    }
    setBusy(false);
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
      <div className="text-sm">
        <p className="font-medium text-gray-800">ข้อมูลจากระบบโครงการเดินรถ</p>
        <p className="text-gray-500">ดึงล่าสุด: {fmt(lastSync)} · ดึงอัตโนมัติทุกวัน 03:10 น.</p>
        {msg && (
          <p role={msg.ok ? "status" : "alert"} className={`mt-1 ${msg.ok ? "text-emerald-700" : "text-red-600"}`}>
            {msg.text}
          </p>
        )}
      </div>
      {canSync && (
        <button
          type="button"
          onClick={sync}
          disabled={busy}
          className="inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-dark disabled:opacity-60"
        >
          <FaSyncAlt size={13} className={busy ? "animate-spin" : ""} />
          {busy ? "กำลังดึงข้อมูล…" : "ดึงข้อมูลโครงการ"}
        </button>
      )}
    </div>
  );
}
