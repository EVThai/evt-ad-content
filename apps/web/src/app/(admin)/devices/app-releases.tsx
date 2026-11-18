"use client";

// อัปเดตแอป StationAnnouncer (AD-131) — อัปโหลด APK ตรงเข้า R2 (sha256 คำนวณใน browser) · เครื่องเช็กเองตอนเปิดแอป + วันละครั้ง
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { AppReleaseItem } from "@/server/routes/admin-app-releases";

const btn = "rounded-xl border border-gray-300 px-3 py-1 hover:bg-gray-50 disabled:opacity-60";
const field = "rounded-xl border border-gray-300 px-3 py-1 focus:border-brand focus:ring-2 focus:ring-brand focus:outline-none";
const fmt = (iso: string) => new Date(iso).toLocaleString("th-TH", { timeZone: "Asia/Bangkok" });
const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`;

async function sha256Hex(file: File) {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function postJson<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as T & { message?: string };
  if (!res.ok) throw new Error(data.message ?? "บันทึกไม่สำเร็จ");
  return data;
}

export function AppReleases({ releases, installsByVersion }: { releases: AppReleaseItem[]; installsByVersion: Record<string, number> }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [versionCode, setVersionCode] = useState("");
  const [versionName, setVersionName] = useState("");
  const [notes, setNotes] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const latest = releases.find((r) => r.ready && !r.revokedAt);
  const top = releases[0]?.versionCode ?? 0;

  async function upload(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      setStatus("กำลังตรวจไฟล์…");
      const sha256 = await sha256Hex(file);
      const up = await postJson<{ releaseId: string; uploadUrl: string; headers: Record<string, string> }>("/api/admin/app-releases/upload-url", {
        versionCode: Number(versionCode),
        versionName,
        notes: notes || null,
        bytes: file.size,
      });
      setStatus("กำลังอัปโหลด…");
      const put = await fetch(up.uploadUrl, { method: "PUT", headers: up.headers, body: file });
      if (!put.ok) throw new Error("อัปโหลดไฟล์ไม่สำเร็จ");
      await postJson(`/api/admin/app-releases/${up.releaseId}/complete`, { sha256 });
      setFile(null);
      setVersionCode("");
      setVersionName("");
      setNotes("");
      setStatus(null);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "อัปโหลดไม่สำเร็จ");
      setStatus(null);
    }
    setBusy(false);
  }

  async function revoke(r: AppReleaseItem) {
    if (!confirm(`ยกเลิกเวอร์ชัน ${r.versionName}? เครื่องที่ยังไม่อัปเดตจะไม่ได้เวอร์ชันนี้ (เครื่องที่ติดตั้งแล้วไม่ถูกถอยกลับ)`)) return;
    setBusy(true);
    setError(null);
    try {
      await postJson(`/api/admin/app-releases/${r.id}/revoke`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "ยกเลิกไม่สำเร็จ");
    }
    setBusy(false);
  }

  return (
    <section className="mt-6 rounded-2xl border border-gray-100 bg-white p-5 text-sm shadow-sm">
      <h2 className="font-medium">อัปเดตแอป StationAnnouncer</h2>
      <p className="mt-1 text-gray-500">
        เครื่องเช็กเวอร์ชันใหม่เองตอนเปิดแอปและวันละครั้ง · เครื่องที่ตั้งเป็น Device Owner ติดตั้งเองเงียบๆ เครื่องทั่วไปจะขึ้นปุ่มให้คนขับกดติดตั้ง ·
        APK ต้องเซ็นด้วย key เดียวกับเวอร์ชันที่ติดตั้งอยู่ และ versionCode ต้องสูงกว่าเดิม
      </p>
      <p className="mt-2">
        เวอร์ชันที่ให้ติดตั้งตอนนี้: <span className="font-medium">{latest ? `${latest.versionName} (${latest.versionCode})` : "ยังไม่มี"}</span>
      </p>

      <ul className="mt-3 divide-y divide-gray-100">
        {releases.map((r) => (
          <li key={r.id} className={`flex flex-wrap items-center gap-x-4 gap-y-1 py-2 ${r.revokedAt || !r.ready ? "text-gray-400" : ""}`}>
            <span className={`font-medium ${r.revokedAt ? "line-through" : ""}`}>
              {r.versionName} ({r.versionCode})
            </span>
            <span>
              {mb(r.bytes)} · อัปโหลด {fmt(r.createdAt)}
              {!r.ready && " · อัปโหลดไม่เสร็จ"}
              {r.revokedAt && ` · ยกเลิก ${fmt(r.revokedAt)}`}
            </span>
            <span className="text-gray-500">ใช้อยู่ {installsByVersion[r.versionName] ?? 0} เครื่อง</span>
            {r.notes && <span className="w-full text-gray-500">{r.notes}</span>}
            {r.ready && (
              <span className="ml-auto flex gap-2">
                <a href={`/api/admin/app-releases/${r.id}/apk`} className={btn}>
                  ดาวน์โหลด APK
                </a>
                {!r.revokedAt && (
                  <button type="button" className={`${btn} text-red-700`} disabled={busy} onClick={() => revoke(r)}>
                    ยกเลิก
                  </button>
                )}
              </span>
            )}
          </li>
        ))}
      </ul>

      <form onSubmit={upload} className="mt-4 flex flex-wrap items-end gap-3 border-t border-gray-100 pt-4">
        <label className="flex flex-col gap-1">
          <span className="text-gray-500">ไฟล์ APK (release)</span>
          <input type="file" accept=".apk,application/vnd.android.package-archive" required onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-gray-500">versionCode (มากกว่า {top})</span>
          <input type="number" min={top + 1} required value={versionCode} onChange={(e) => setVersionCode(e.target.value)} className={`${field} w-32`} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-gray-500">ชื่อเวอร์ชัน</span>
          <input required maxLength={50} placeholder="เช่น 1.1" value={versionName} onChange={(e) => setVersionName(e.target.value)} className={`${field} w-28`} />
        </label>
        <label className="flex min-w-60 flex-1 flex-col gap-1">
          <span className="text-gray-500">มีอะไรใหม่ (ไม่บังคับ)</span>
          <input maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} className={field} />
        </label>
        <button type="submit" disabled={busy || !file} className="rounded-xl bg-brand px-4 py-1.5 font-medium text-white hover:bg-brand-dark disabled:opacity-60">
          {status ?? "อัปโหลดเวอร์ชันใหม่"}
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
