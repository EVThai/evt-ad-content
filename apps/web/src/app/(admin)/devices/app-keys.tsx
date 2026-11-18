"use client";

// key แอป StationAnnouncer (AD-126) — key เดียวใช้ได้ทุกโครงการ ใส่ใน local.properties ตอน build แอป · แสดงครั้งเดียวตอนออก
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { AppKeyItem } from "@/server/routes/admin-app-keys";

const btn = "rounded-xl border border-gray-300 px-3 py-1 hover:bg-gray-50 disabled:opacity-60";
const fmt = (iso: string) => new Date(iso).toLocaleString("th-TH", { timeZone: "Asia/Bangkok" });

export function AppKeys({ keys }: { keys: AppKeyItem[] }) {
  const router = useRouter();
  const [label, setLabel] = useState("");
  const [issued, setIssued] = useState<{ label: string; key: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function call(url: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, { method: "POST", headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
      const data = (await res.json().catch(() => ({}))) as { apiKey?: string; message?: string };
      if (!res.ok) {
        setError(data.message ?? "บันทึกไม่สำเร็จ");
        return null;
      }
      router.refresh();
      return data;
    } catch {
      setError("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้");
      return null;
    } finally {
      setBusy(false);
    }
  }

  const active = keys.filter((k) => !k.revokedAt);
  return (
    <section className="mt-6 rounded-2xl border border-gray-100 bg-white p-5 text-sm shadow-sm">
      <h2 className="font-medium">Key แอป StationAnnouncer (โฆษณาจอในรถ)</h2>
      <p className="mt-1 text-gray-500">
        key เดียวใช้ได้ทุกโครงการ — ใส่ใน <span className="font-mono">local.properties</span> ตอน build แอป ติดตั้งแล้วใช้ได้ทันที (เลือกโครงการในแอป) ·
        จะเปลี่ยน key: ออกอันใหม่ → build แอปใหม่ → รถอัปเดตครบแล้วค่อยยกเลิกอันเก่า
      </p>

      {issued && (
        <div role="status" className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-4">
          <p className="font-medium">Key &quot;{issued.label}&quot; (แสดงครั้งเดียว)</p>
          <p className="mt-2 font-mono text-base break-all select-all">{issued.key}</p>
          <p className="mt-2 text-gray-600">ใส่ใน local.properties ของแอป:</p>
          <pre className="mt-1 overflow-x-auto rounded-lg bg-white p-2 font-mono text-xs select-all">
            {`AD_API_BASE_URL=${window.location.origin}/api/station/\nAD_API_KEY=${issued.key}`}
          </pre>
          <p className="mt-2 text-gray-600">ห้ามส่งทางแชตกลุ่มหรืออีเมล · ห้าม commit ลง git · หายแล้วออกใหม่ได้</p>
          <button type="button" className={`${btn} mt-3`} onClick={() => setIssued(null)}>
            ปิด
          </button>
        </div>
      )}

      <ul className="mt-3 divide-y divide-gray-100">
        {keys.length === 0 && <li className="py-2 text-gray-400">ยังไม่มี key — แอปยังดึงโฆษณาไม่ได้</li>}
        {keys.map((k) => (
          <li key={k.id} className="flex flex-wrap items-center gap-3 py-2">
            <span className={k.revokedAt ? "text-gray-400 line-through" : "font-medium"}>{k.label}</span>
            <span className="text-gray-500">
              ออกเมื่อ {fmt(k.createdAt)} · {k.lastUsedAt ? `ใช้ล่าสุด ${fmt(k.lastUsedAt)}` : "ยังไม่มีแอปใช้"}
              {k.revokedAt && ` · ยกเลิกเมื่อ ${fmt(k.revokedAt)}`}
            </span>
            {!k.revokedAt && (
              <button
                type="button"
                disabled={busy}
                className={`${btn} ml-auto text-red-700`}
                onClick={() =>
                  confirm(
                    `ยกเลิก key "${k.label}"? รถที่แอปยังใช้ key นี้จะโหลดโฆษณาใหม่ไม่ได้ทันที${active.length === 1 ? " — นี่คือ key สุดท้ายที่ใช้ได้" : ""}`,
                  ) && call(`/api/admin/app-keys/${k.id}/revoke`)
                }
              >
                ยกเลิก
              </button>
            )}
          </li>
        ))}
      </ul>

      <form
        className="mt-3 flex flex-wrap gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          const r = await call("/api/admin/app-keys", { label });
          if (r?.apiKey) {
            setIssued({ label, key: r.apiKey });
            setLabel("");
          }
        }}
      >
        <input
          aria-label="ชื่อ key"
          placeholder="ชื่อ key เช่น StationAnnouncer 2026-11"
          required
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          className="w-72 rounded-xl border border-gray-300 px-3 py-1 focus:border-brand focus:ring-2 focus:ring-brand focus:outline-none"
        />
        <button type="submit" disabled={busy} className="rounded-xl bg-brand px-4 py-1 font-medium text-white hover:bg-brand-dark disabled:opacity-60">
          ออก key ใหม่
        </button>
      </form>
      {error && (
        <p role="alert" className="mt-2 text-red-600">
          {error}
        </p>
      )}
    </section>
  );
}
