"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ListSearch, matchesQuery } from "../list-search";

import type { AdvertiserListItem as Advertiser } from "@/server/advertisers";

const input = "w-full rounded-xl border border-gray-300 px-3 py-2 focus:border-brand focus:ring-2 focus:ring-brand focus:outline-none";
const btn = "rounded-xl border border-gray-300 px-3 py-1 text-sm hover:bg-gray-50 disabled:opacity-60";

/** canEdit = เพิ่ม/แก้ผู้ลงโฆษณาทั่วไปได้ (super_admin, sales) · ของโครงการ/EVT ระบบจัดการเอง */
export function AdvertisersManager({ advertisers, canEdit }: { advertisers: Advertiser[]; canEdit: boolean }) {
  const router = useRouter();
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // ค้นหาตามชื่อหรือรหัสโครงการ (AD-140)
  const [query, setQuery] = useState("");
  const shown = advertisers.filter((a) => matchesQuery(query, a.name, a.projectCode, a.isEvt ? "ประกาศระบบ EVT" : null));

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
      {canEdit && (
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
          <button type="submit" disabled={busy} className="shrink-0 rounded-xl bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-60">
            เพิ่ม
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}

      {advertisers.length > 0 && (
        <ListSearch value={query} onChange={setQuery} placeholder="ค้นหาผู้ลงโฆษณาหรือรหัสโครงการ" shown={shown.length} total={advertisers.length} unit="ราย" />
      )}
      {advertisers.length === 0 ? (
        <p className="text-sm text-gray-500">ยังไม่มีผู้ลงโฆษณา</p>
      ) : shown.length === 0 ? (
        <p className="text-sm text-gray-500">ไม่พบผู้ลงโฆษณาที่ตรงกับ &quot;{query.trim()}&quot;</p>
      ) : (
        <ul className="divide-y divide-gray-100 rounded-2xl border border-gray-100 bg-white shadow-sm">
          {shown.map((a) => (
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
                  <Link href={`/advertisers/${a.id}`} className={`flex-1 font-medium hover:text-brand hover:underline ${a.active ? "" : "text-gray-400 line-through"}`}>
                    {a.name}
                  </Link>
                  {a.projectCode && <span className="rounded-full bg-green-50 px-2 py-0.5 text-xs text-brand">โครงการ</span>}
                  {a.isEvt && <span className="rounded-full bg-green-50 px-2 py-0.5 text-xs text-brand">ประกาศระบบ</span>}
                  <span className="text-sm text-gray-500">{a.media} สื่อ</span>
                  <Link href={`/advertisers/${a.id}`} className={btn}>
                    คลังสื่อ
                  </Link>
                  {canEdit && !a.projectCode && !a.isEvt && (
                    <>
                      <button type="button" className={btn} disabled={busy} onClick={() => setEditing({ id: a.id, name: a.name })}>
                        แก้ชื่อ
                      </button>
                      <button type="button" className={btn} disabled={busy} onClick={() => call(`/api/admin/advertisers/${a.id}`, "PATCH", { active: !a.active })}>
                        {a.active ? "ปิดใช้" : "เปิดใช้"}
                      </button>
                    </>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
