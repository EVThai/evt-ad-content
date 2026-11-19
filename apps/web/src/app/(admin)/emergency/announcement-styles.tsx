"use client";

// สีพื้นหลัง/ตัวหนังสือของประกาศแต่ละประเภท (AD-144) — ใช้ทั้งในหน้านี้และบนจอในรถ · super_admin แก้ได้ คนอื่นดูอย่างเดียว
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ANNOUNCEMENT_DEFAULT_STYLES, ANNOUNCEMENT_KIND_LABELS, ANNOUNCEMENT_KINDS, type AnnouncementKind } from "@evt/ad-shared";
import type { Styles } from "./emergency-console";

const HEX = /^#[0-9a-fA-F]{6}$/;

export function AnnouncementStyles({ styles, canEdit }: { styles: Styles; canEdit: boolean }) {
  const router = useRouter();
  const [draft, setDraft] = useState<Styles>(styles);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const changed = ANNOUNCEMENT_KINDS.some((k) => draft[k].bgColor !== styles[k].bgColor || draft[k].textColor !== styles[k].textColor);
  const valid = ANNOUNCEMENT_KINDS.every((k) => HEX.test(draft[k].bgColor) && HEX.test(draft[k].textColor));
  const set = (k: AnnouncementKind, field: "bgColor" | "textColor", value: string) =>
    setDraft((d) => ({ ...d, [k]: { ...d[k], [field]: value.toUpperCase() } }));

  async function save() {
    setBusy(true);
    setError(null);
    setNotice(null);
    const res = await fetch("/api/admin/emergency/styles", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(draft) });
    const data = (await res.json().catch(() => ({}))) as { styles?: Styles; message?: string };
    if (!res.ok || !data.styles) setError(data.message ?? "บันทึกไม่สำเร็จ");
    else {
      setDraft(data.styles);
      setNotice("บันทึกแล้ว · จอในรถใช้สีใหม่ภายใน ~1 นาที");
      router.refresh();
    }
    setBusy(false);
  }

  return (
    <section className="rounded-2xl border border-gray-100 bg-white p-5 text-sm shadow-sm">
      <h2 className="font-medium">สีของประกาศแต่ละประเภท</h2>
      <p className="mt-0.5 text-gray-500">ใช้บนจอในรถและในหน้านี้{canEdit ? "" : " · เปลี่ยนได้เฉพาะผู้ดูแลระบบ"}</p>
      <ul className="mt-3 grid gap-3 sm:grid-cols-2">
        {ANNOUNCEMENT_KINDS.map((k) => (
          <li key={k} className="rounded-xl border border-gray-200 p-3">
            <div className="rounded-lg px-4 py-3" style={{ background: draft[k].bgColor, color: draft[k].textColor }}>
              <p className="text-xs font-semibold opacity-80">{ANNOUNCEMENT_KIND_LABELS[k]}</p>
              <p className="text-lg font-semibold">ตัวอย่างข้อความประกาศ</p>
            </div>
            {canEdit && (
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
                {(
                  [
                    ["bgColor", "พื้นหลัง"],
                    ["textColor", "ตัวหนังสือ"],
                  ] as const
                ).map(([field, label]) => (
                  <label key={field} className="flex items-center gap-1.5">
                    {label}
                    <input
                      type="color"
                      value={HEX.test(draft[k][field]) ? draft[k][field] : "#000000"}
                      onChange={(e) => set(k, field, e.target.value)}
                      className="h-7 w-9 cursor-pointer rounded border border-gray-300"
                      aria-label={`${ANNOUNCEMENT_KIND_LABELS[k]} สี${label}`}
                    />
                    <input
                      value={draft[k][field]}
                      maxLength={7}
                      onChange={(e) => set(k, field, e.target.value)}
                      className={`w-20 rounded-lg border px-1.5 py-0.5 font-mono text-xs ${HEX.test(draft[k][field]) ? "border-gray-300" : "border-red-500"}`}
                      aria-label={`${ANNOUNCEMENT_KIND_LABELS[k]} รหัสสี${label}`}
                    />
                  </label>
                ))}
                <button
                  type="button"
                  className="ml-auto text-xs text-gray-500 hover:underline"
                  onClick={() => setDraft((d) => ({ ...d, [k]: ANNOUNCEMENT_DEFAULT_STYLES[k] }))}
                >
                  คืนค่าเริ่มต้น
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {canEdit && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={!changed || !valid || busy}
            onClick={save}
            className="rounded-xl bg-brand px-4 py-2 font-medium text-white hover:opacity-90 disabled:opacity-50"
          >
            {busy ? "กำลังบันทึก…" : "บันทึกสี"}
          </button>
          {changed && (
            <button type="button" className="text-gray-500 hover:underline" onClick={() => setDraft(styles)}>
              ยกเลิกที่แก้
            </button>
          )}
          {!valid && <span className="text-red-600">รหัสสีต้องเป็นรูปแบบ #RRGGBB</span>}
          {notice && (
            <span role="status" className="text-emerald-700">
              {notice}
            </span>
          )}
          {error && (
            <span role="alert" className="text-red-600">
              {error}
            </span>
          )}
        </div>
      )}
    </section>
  );
}
