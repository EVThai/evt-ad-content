"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { EmergencyItem } from "@/server/routes/admin-emergency";

const input = "mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 focus:border-brand focus:ring-2 focus:ring-brand focus:outline-none";
const fmt = (iso: string) => new Date(iso).toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "short", timeStyle: "short" });
const durationLabel = (min: number) => (min >= 60 ? `${min / 60} ชั่วโมง` : `${min} นาที`);

type PushInfo = { configured: boolean; sent: number; failed: number; devices: number } | null;

export function EmergencyConsole({
  emergencies,
  projects,
  durations,
}: {
  emergencies: EmergencyItem[];
  projects: { code: string; name: string }[];
  durations: number[];
}) {
  const router = useRouter();
  const [projectCode, setProjectCode] = useState(projects[0]?.code ?? "");
  const [message, setMessage] = useState("");
  const [durationMin, setDurationMin] = useState(60);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const describe = (p: PushInfo) =>
    !p
      ? "ส่ง push ไม่สำเร็จ — อุปกรณ์จะได้ประกาศในรอบ sync ปกติ (ไม่เกิน ~15 นาที)"
      : !p.configured
        ? "ยังไม่ได้ตั้งค่า FCM — อุปกรณ์จะได้ประกาศในรอบ sync ปกติ (ไม่เกิน ~15 นาที)"
        : `ปลุกอุปกรณ์แล้ว ${p.sent}/${p.devices} เครื่อง${p.failed ? ` (ไม่สำเร็จ ${p.failed} — จะได้ในรอบ sync ปกติ)` : ""}`;

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const project = projects.find((p) => p.code === projectCode)?.name;
    if (!confirm(`ส่งประกาศฉุกเฉินไปทุกอุปกรณ์ใน${project} นาน ${durationLabel(durationMin)}?\n\n"${message}"`)) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch("/api/admin/emergency", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ projectCode, message, durationMin }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; push?: PushInfo };
      if (!res.ok) setError(data.message ?? "ส่งไม่สำเร็จ");
      else {
        setResult(`ส่งประกาศแล้ว · ${describe(data.push ?? null)}`);
        setMessage("");
        router.refresh();
      }
    } catch {
      setError("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้");
    }
    setBusy(false);
  }

  async function cancel(item: EmergencyItem) {
    if (!confirm(`ยกเลิกประกาศ "${item.message}"?`)) return;
    const res = await fetch(`/api/admin/emergency/${item.id}/cancel`, { method: "POST" });
    if (!res.ok) setError("ยกเลิกไม่สำเร็จ");
    router.refresh();
  }

  return (
    <div className="mt-6 space-y-6">
      {projects.length > 0 && (
        <form onSubmit={send} className="space-y-4 rounded-lg border border-red-200 bg-white p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="text-sm font-medium">โครงการ</span>
              <select value={projectCode} onChange={(e) => setProjectCode(e.target.value)} className={input}>
                {projects.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-sm font-medium">แสดงนาน</span>
              <select value={durationMin} onChange={(e) => setDurationMin(Number(e.target.value))} className={input}>
                {durations.map((d) => (
                  <option key={d} value={d}>
                    {durationLabel(d)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="block">
            <span className="text-sm font-medium">ข้อความ (อ่านออกเสียงด้วย TTS)</span>
            <textarea required maxLength={300} rows={3} value={message} onChange={(e) => setMessage(e.target.value)} className={input} />
            <span className="text-xs text-gray-500">{message.length}/300</span>
          </label>
          <button type="submit" disabled={busy} className="rounded-xl bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-60">
            {busy ? "กำลังส่ง…" : "ส่งประกาศฉุกเฉิน"}
          </button>
          {result && (
            <p role="status" className="text-sm text-emerald-700">
              {result}
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
        </form>
      )}

      <section>
        <h2 className="font-medium">ประกาศล่าสุด</h2>
        {emergencies.length === 0 ? (
          <p className="mt-2 text-sm text-gray-500">ยังไม่มีประกาศ</p>
        ) : (
          <ul className="mt-2 divide-y divide-gray-100 rounded-2xl border border-gray-100 bg-white shadow-sm">
            {emergencies.map((e) => (
              <li key={e.id} className="flex flex-wrap items-start gap-3 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className={e.active ? "font-medium" : "text-gray-500"}>{e.message}</p>
                  <p className="text-gray-500">
                    {e.projectName} · ส่ง {fmt(e.createdAt)} · {e.cancelled ? "ยกเลิกแล้ว" : e.active ? `ถึง ${fmt(e.expiresAt)}` : "หมดเวลาแล้ว"}
                  </p>
                </div>
                {e.active && (
                  <button type="button" onClick={() => cancel(e)} className="rounded-xl border border-gray-300 px-3 py-1 hover:bg-gray-50">
                    ยกเลิก
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
