"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CHANNEL_MEDIA_KINDS, CHANNELS, type Channel, type MediaKind } from "@evt/ad-shared";
import type { CreativeItem } from "@/server/routes/admin-creatives";

type MediaOption = { id: string; kind: MediaKind; originalName: string };

export const CHANNEL_LABELS: Record<Channel, string> = {
  announcer_audio: "เสียงตามสาย (เสียง)",
  announcer_screen: "จอในรถ",
  smart_sign: "จอป้ายอัจฉริยะ",
};

const input = "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 focus:border-slate-500 focus:outline-none";
const btn = "rounded-md border border-slate-300 px-3 py-1 text-sm hover:bg-slate-50 disabled:opacity-60";

export function CreativesEditor({
  campaignId,
  creatives,
  media,
  readOnly,
}: {
  campaignId: string;
  creatives: CreativeItem[];
  media: MediaOption[];
  readOnly: boolean;
}) {
  const router = useRouter();
  const [channel, setChannel] = useState<Channel>("smart_sign");
  const [mediaId, setMediaId] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const usable = media.filter((m) => CHANNEL_MEDIA_KINDS[channel].includes(m.kind));
  const base = `/api/admin/campaigns/${campaignId}/creatives`;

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
    <section className="mt-6 rounded-lg border border-slate-200 bg-white p-5">
      <h2 className="font-medium">สื่อที่เล่น</h2>
      <p className="mt-1 text-sm text-slate-500">อุปกรณ์จะได้เฉพาะชิ้นที่ตรงกับช่องทางของมัน · ไม่มีชิ้นไหนเลย = แคมเปญไม่ขึ้นที่ไหน</p>

      {creatives.length === 0 ? (
        <p className="mt-4 text-sm text-slate-500">ยังไม่มีสื่อ</p>
      ) : (
        <ul className="mt-4 divide-y divide-slate-100">
          {creatives.map((c) => (
            <li key={c.id} className={`flex flex-wrap items-center gap-2 py-3 text-sm ${c.active ? "" : "text-slate-400"}`}>
              <span className="w-40 shrink-0 font-medium">{CHANNEL_LABELS[c.channel]}</span>
              <span className="min-w-0 flex-1 truncate">
                {c.media ? c.media.originalName : ""}
                {c.media && c.text ? " · " : ""}
                {c.text ? `“${c.text}”` : ""}
                {!c.active && " (ปิดใช้)"}
              </span>
              {!readOnly && (
                <>
                  <button type="button" className={btn} disabled={busy} onClick={() => call(`${base}/${c.id}`, "PATCH", { active: !c.active })}>
                    {c.active ? "ปิดใช้" : "เปิดใช้"}
                  </button>
                  <button type="button" className={btn} disabled={busy} onClick={() => confirm("ลบชิ้นนี้?") && call(`${base}/${c.id}`, "DELETE")}>
                    ลบ
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {!readOnly && (
        <form
          className="mt-4 grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await call(base, "POST", { channel, mediaId: mediaId || null, text: text || null, lang: text ? "th" : null })) {
              setMediaId("");
              setText("");
            }
          }}
        >
          <label className="block">
            <span className="text-sm font-medium">ช่องทาง</span>
            <select
              value={channel}
              onChange={(e) => {
                setChannel(e.target.value as Channel);
                setMediaId("");
              }}
              className={input}
            >
              {CHANNELS.map((ch) => (
                <option key={ch} value={ch}>
                  {CHANNEL_LABELS[ch]}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-sm font-medium">สื่อจากคลัง</span>
            <select value={mediaId} onChange={(e) => setMediaId(e.target.value)} required={channel === "announcer_audio"} className={input}>
              <option value="">{channel === "announcer_audio" ? "— เลือกไฟล์เสียง —" : "— ไม่มี (ข้อความอย่างเดียว) —"}</option>
              {usable.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.originalName}
                </option>
              ))}
            </select>
            {usable.length === 0 && <span className="mt-1 block text-xs text-slate-500">ยังไม่มีสื่อชนิดที่ใช้ได้ — อัปโหลดที่เมนูคลังสื่อ</span>}
          </label>
          {channel !== "announcer_audio" && (
            <label className="block sm:col-span-2">
              <span className="text-sm font-medium">ข้อความวิ่ง (ไม่บังคับ)</span>
              <input maxLength={500} value={text} onChange={(e) => setText(e.target.value)} className={input} />
            </label>
          )}
          <div className="sm:col-span-2">
            <button type="submit" disabled={busy} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-60">
              เพิ่มสื่อ
            </button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-600">
          {error}
        </p>
      )}
    </section>
  );
}
