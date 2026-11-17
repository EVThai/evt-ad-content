"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type Advertiser = { id: string; name: string; active: boolean };

const input = "w-full rounded-md border border-slate-300 px-3 py-2 focus:border-slate-500 focus:outline-none";
const btn = "rounded-md border border-slate-300 px-3 py-1 text-sm hover:bg-slate-50 disabled:opacity-60";

export function AdvertisersManager({ advertisers }: { advertisers: Advertiser[] }) {
  const router = useRouter();
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function call(url: string, method: string, body: unknown) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: string };
        setError(data.message ?? "บันทึกไม่สำเร็จ");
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
    <div className="mt-6 space-y-4">
      <form
        className="flex max-w-xl gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await call("/api/admin/advertisers", "POST", { name: newName })) setNewName("");
        }}
      >
        <input
          aria-label="ชื่อองค์กรผู้ลงโฆษณา"
          placeholder="ชื่อองค์กร เช่น บริษัท ตัวอย่าง จำกัด"
          required
          maxLength={200}
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          className={input}
        />
        <button type="submit" disabled={busy} className="shrink-0 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-60">
          เพิ่ม
        </button>
      </form>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}

      {advertisers.length === 0 ? (
        <p className="text-sm text-slate-500">ยังไม่มีผู้ลงโฆษณา</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
          {advertisers.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-2 px-4 py-3">
              {editing?.id === a.id ? (
                <form
                  className="flex flex-1 gap-2"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (await call(`/api/admin/advertisers/${a.id}`, "PATCH", { name: editing.name })) setEditing(null);
                  }}
                >
                  <input
                    aria-label="ชื่อใหม่"
                    required
                    maxLength={200}
                    value={editing.name}
                    onChange={(e) => setEditing({ id: a.id, name: e.target.value })}
                    className={input}
                  />
                  <button type="submit" disabled={busy} className={btn}>
                    บันทึก
                  </button>
                  <button type="button" className={btn} onClick={() => setEditing(null)}>
                    ยกเลิก
                  </button>
                </form>
              ) : (
                <>
                  <span className={`flex-1 ${a.active ? "" : "text-slate-400 line-through"}`}>{a.name}</span>
                  <button type="button" className={btn} disabled={busy} onClick={() => setEditing({ id: a.id, name: a.name })}>
                    แก้ชื่อ
                  </button>
                  <button type="button" className={btn} disabled={busy} onClick={() => call(`/api/admin/advertisers/${a.id}`, "PATCH", { active: !a.active })}>
                    {a.active ? "ปิดใช้" : "เปิดใช้"}
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
