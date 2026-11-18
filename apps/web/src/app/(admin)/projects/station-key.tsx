"use client";

// key ที่แอป StationAnnouncer ใช้ดึงโฆษณาของโครงการ (AD-125) — แสดงครั้งเดียวตอนออก · ออกใหม่ = key เดิมใช้ไม่ได้ทันที
import { useRouter } from "next/navigation";
import { useState } from "react";

const btn = "rounded-xl border border-gray-300 px-3 py-1 hover:bg-gray-50 disabled:opacity-60";

export function StationKey({ code, issuedAt }: { code: string; issuedAt: string | null }) {
  const router = useRouter();
  const [key, setKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function issue() {
    if (issuedAt && !confirm("ออก key ใหม่? key เดิมจะใช้ไม่ได้ทันที — รถทุกคันในโครงการนี้ต้องใส่ key ใหม่")) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/projects/${encodeURIComponent(code)}/station-key`, { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as { apiKey?: string; message?: string };
      if (res.ok && body.apiKey) {
        setKey(body.apiKey);
        router.refresh();
      } else setError(body.message ?? "ออก key ไม่สำเร็จ");
    } catch {
      setError("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้");
    }
    setBusy(false);
  }

  return (
    <div className="mt-4 border-t border-gray-100 pt-4 text-sm">
      <p className="text-gray-500">โฆษณาในแอปจอในรถ (StationAnnouncer)</p>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <span>{issuedAt ? `ออก key แล้วเมื่อ ${new Date(issuedAt).toLocaleString("th-TH", { timeZone: "Asia/Bangkok" })}` : "ยังไม่ได้ออก key"}</span>
        <button type="button" disabled={busy} onClick={issue} className={btn}>
          {issuedAt ? "ออก key ใหม่" : "ออก key"}
        </button>
      </div>
      {key && (
        <div role="status" className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-4">
          <p className="font-medium">Key โฆษณาของโครงการ {code} (แสดงครั้งเดียว)</p>
          <p className="mt-2 font-mono text-base break-all select-all">{key}</p>
          <p className="mt-2 text-gray-600">
            ในแอปตั้ง URL โฆษณาเป็น <span className="font-mono select-all">{`${window.location.origin}/api/station`}</span> และใส่ key นี้ ·
            ห้ามส่งทางแชตกลุ่มหรืออีเมล · หายแล้วออกใหม่ได้
          </p>
          <button type="button" className={`${btn} mt-3`} onClick={() => setKey(null)}>
            ปิด
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
