"use client";

// สื่อที่เล่นของแคมเปญ — เพิ่ม/ลบชิ้น (ร่าง/ถูกปฏิเสธ) · ตั้งค่าการเล่นของแต่ละชิ้นได้ทุกสถานะยกเว้นจบแล้ว (AD-128) · ดูตัวอย่างในกรอบจอจริง (AD-129)
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FaArrowDown, FaArrowUp } from "react-icons/fa";
import { ACTIVE_CHANNELS, CHANNEL_MEDIA_KINDS, MEDIA_SPEC, type ActiveChannel, type MediaKind } from "@evt/ad-shared";
import type { CreativeItem } from "@/server/routes/admin-creatives";
import { CHANNEL_LABELS } from "../labels";
import { ScreenFrame } from "../../screen-frame";

type MediaOption = { id: string; kind: MediaKind; originalName: string };

const input = "mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 focus:border-brand focus:ring-2 focus:ring-brand focus:outline-none";
const small = "rounded-xl border border-gray-300 px-2 py-1 text-sm focus:border-brand focus:ring-2 focus:ring-brand focus:outline-none";
const btn = "rounded-xl border border-gray-300 px-3 py-1 text-sm hover:bg-gray-50 disabled:opacity-60";

export function CreativesEditor({
  campaignId,
  creatives,
  media,
  readOnly,
  canSetPlayback,
  campaignDates,
}: {
  campaignId: string;
  creatives: CreativeItem[];
  media: MediaOption[];
  /** เพิ่ม/ลบชิ้นไม่ได้ (แคมเปญไม่ใช่ร่าง/ถูกปฏิเสธ หรือไม่มีสิทธิ์) */
  readOnly: boolean;
  /** ตั้งค่าการเล่นได้ (มีสิทธิ์ + แคมเปญยังไม่จบ) */
  canSetPlayback: boolean;
  campaignDates: { startDate: string; endDate: string | null };
}) {
  const router = useRouter();
  const [channel, setChannel] = useState<ActiveChannel>("announcer_screen");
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

  function move(index: number, delta: number) {
    const ids = creatives.map((c) => c.id);
    const to = index + delta;
    if (to < 0 || to >= ids.length) return;
    [ids[index], ids[to]] = [ids[to], ids[index]];
    void call(`${base}/order`, "PUT", { ids });
  }

  return (
    <section className="mt-6 rounded-2xl border border-gray-100 bg-white shadow-sm p-5">
      <h2 className="font-medium">สื่อที่เล่น</h2>
      <p className="mt-1 text-sm text-gray-500">
        อุปกรณ์จะได้เฉพาะชิ้นที่ตรงกับช่องทางของมัน · เล่นตามลำดับจากบนลงล่าง · เวลาแสดงและช่วงวันที่ของแต่ละชิ้นแก้ได้ตลอดโดยไม่ต้องอนุมัติใหม่
        (ช่วงวันที่ต้องอยู่ในช่วงแคมเปญ {campaignDates.startDate} – {campaignDates.endDate ?? "ไม่มีกำหนด"})
      </p>

      {creatives.length === 0 ? (
        <p className="mt-4 text-sm text-gray-500">ยังไม่มีสื่อ</p>
      ) : (
        <ul className="mt-4 divide-y divide-gray-100">
          {creatives.map((c, i) => (
            <CreativeRow
              key={c.id}
              creative={c}
              mediaUrl={c.media ? `${base}/${c.id}/media` : null}
              campaignDates={campaignDates}
              busy={busy}
              canSetPlayback={canSetPlayback}
              canDelete={!readOnly}
              onPatch={(body) => call(`${base}/${c.id}`, "PATCH", body)}
              onDelete={() => confirm("ลบชิ้นนี้?") && call(`${base}/${c.id}`, "DELETE")}
              onUp={i > 0 ? () => move(i, -1) : undefined}
              onDown={i < creatives.length - 1 ? () => move(i, 1) : undefined}
            />
          ))}
        </ul>
      )}

      {!readOnly && (
        <form
          className="mt-4 grid gap-4 border-t border-gray-100 pt-4 sm:grid-cols-2"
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
                setChannel(e.target.value as ActiveChannel);
                setMediaId("");
              }}
              className={input}
            >
              {ACTIVE_CHANNELS.map((ch) => (
                <option key={ch} value={ch}>
                  {CHANNEL_LABELS[ch]}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-sm font-medium">สื่อจากคลัง</span>
            <select value={mediaId} onChange={(e) => setMediaId(e.target.value)} className={input}>
              <option value="">— ไม่มี (ข้อความอย่างเดียว) —</option>
              {usable.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.originalName}
                </option>
              ))}
            </select>
            {usable.length === 0 && <span className="mt-1 block text-xs text-gray-500">ยังไม่มีสื่อชนิดที่ใช้ได้ — อัปโหลดที่หน้าผู้ลงโฆษณา</span>}
          </label>
          <label className="block sm:col-span-2">
            <span className="text-sm font-medium">ข้อความวิ่ง (ไม่บังคับ)</span>
            <input maxLength={500} value={text} onChange={(e) => setText(e.target.value)} className={input} />
          </label>
          <div className="sm:col-span-2">
            <button type="submit" disabled={busy} className="rounded-xl bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-60">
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

function CreativeRow({
  creative: c,
  mediaUrl,
  campaignDates,
  busy,
  canSetPlayback,
  canDelete,
  onPatch,
  onDelete,
  onUp,
  onDown,
}: {
  creative: CreativeItem;
  mediaUrl: string | null;
  campaignDates: { startDate: string; endDate: string | null };
  busy: boolean;
  canSetPlayback: boolean;
  canDelete: boolean;
  onPatch: (body: object) => Promise<boolean>;
  onDelete: () => void;
  onUp?: () => void;
  onDown?: () => void;
}) {
  const isImage = c.media?.kind === "image";
  const mediaSeconds = (c.media?.durationMs ?? MEDIA_SPEC.defaultImageDisplayMs) / 1000;
  const [seconds, setSeconds] = useState(c.displayMs != null ? String(c.displayMs / 1000) : "");
  const [preview, setPreview] = useState(false);

  function saveSeconds() {
    const v = seconds.trim();
    const ms = v === "" ? null : Math.round(Number(v) * 1000);
    if (ms === c.displayMs) return;
    if (ms !== null && !Number.isFinite(ms)) return setSeconds(c.displayMs != null ? String(c.displayMs / 1000) : "");
    void onPatch({ displayMs: ms }).then((ok) => ok || setSeconds(c.displayMs != null ? String(c.displayMs / 1000) : ""));
  }

  return (
    <li className={`flex flex-wrap items-start gap-4 py-4 text-sm ${c.active ? "" : "text-gray-400"}`}>
      {c.media && mediaUrl ? (
        <button type="button" onClick={() => setPreview(true)} title="ดูตัวอย่าง" className="shrink-0">
          <ScreenFrame channel={c.channel} kind={c.media.kind} src={mediaUrl} size="thumb" />
        </button>
      ) : (
        <div className="flex h-24 w-14 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-xs text-gray-400">ข้อความ</div>
      )}

      <div className="min-w-0 flex-1 space-y-2">
        <p>
          <span className="font-medium">{CHANNEL_LABELS[c.channel]}</span>
          <span className="ml-2 break-all">
            {c.media ? c.media.originalName : ""}
            {c.media && c.text ? " · " : ""}
            {c.text ? `“${c.text}”` : ""}
          </span>
          {!c.active && <span className="ml-2 rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-500">ปิดใช้</span>}
        </p>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {isImage && (
            <label className="flex items-center gap-1">
              แสดงนาน
              <input
                type="number"
                min={MEDIA_SPEC.minImageDisplayMs / 1000}
                max={MEDIA_SPEC.maxDurationMs / 1000}
                step={1}
                placeholder={String(mediaSeconds)}
                value={seconds}
                disabled={!canSetPlayback || busy}
                onChange={(e) => setSeconds(e.target.value)}
                onBlur={saveSeconds}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                className={`${small} w-20`}
              />
              วินาที
              {c.displayMs == null && <span className="text-xs text-gray-400">(ตามสื่อ)</span>}
            </label>
          )}
          {c.media?.kind === "video" && <span className="text-gray-500">วิดีโอเล่นจนจบ ({((c.media.durationMs ?? 0) / 1000).toFixed(0)} วินาที)</span>}
          <label className="flex items-center gap-1">
            ตั้งแต่
            <input
              type="date"
              min={campaignDates.startDate}
              max={campaignDates.endDate ?? undefined}
              value={c.startDate ?? ""}
              disabled={!canSetPlayback || busy}
              onChange={(e) => void onPatch({ startDate: e.target.value || null })}
              className={small}
            />
          </label>
          <label className="flex items-center gap-1">
            ถึง
            <input
              type="date"
              min={c.startDate ?? campaignDates.startDate}
              max={campaignDates.endDate ?? undefined}
              value={c.endDate ?? ""}
              disabled={!canSetPlayback || busy}
              onChange={(e) => void onPatch({ endDate: e.target.value || null })}
              className={small}
            />
          </label>
          {!c.startDate && !c.endDate && <span className="text-xs text-gray-400">(ตามแคมเปญ)</span>}
        </div>
      </div>

      {(canSetPlayback || canDelete) && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {canSetPlayback && (
            <>
              <button type="button" aria-label="เลื่อนขึ้น" className={btn} disabled={busy || !onUp} onClick={onUp}>
                <FaArrowUp size={12} />
              </button>
              <button type="button" aria-label="เลื่อนลง" className={btn} disabled={busy || !onDown} onClick={onDown}>
                <FaArrowDown size={12} />
              </button>
              <button type="button" className={btn} disabled={busy} onClick={() => void onPatch({ active: !c.active })}>
                {c.active ? "ปิดใช้" : "เปิดใช้"}
              </button>
            </>
          )}
          {canDelete && (
            <button type="button" className={btn} disabled={busy} onClick={onDelete}>
              ลบ
            </button>
          )}
        </div>
      )}

      {preview && c.media && mediaUrl && (
        <div role="dialog" aria-label="ตัวอย่าง" className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={() => setPreview(false)}>
          <div className="max-h-full" onClick={(e) => e.stopPropagation()}>
            <ScreenFrame channel={c.channel} kind={c.media.kind} src={mediaUrl} size="large" />
            <div className="mt-3 flex items-center justify-between gap-4 text-sm text-white">
              <span>
                {CHANNEL_LABELS[c.channel]} ·{" "}
                {isImage ? `แสดง ${(c.displayMs ?? c.media.durationMs ?? MEDIA_SPEC.defaultImageDisplayMs) / 1000} วินาที` : "เล่นจนจบ"}
              </span>
              <button type="button" className="rounded-xl bg-white/20 px-3 py-1 hover:bg-white/30" onClick={() => setPreview(false)}>
                ปิด
              </button>
            </div>
          </div>
        </div>
      )}
    </li>
  );
}
