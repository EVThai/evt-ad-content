"use client";

// เล่นวนโฆษณาของโครงการในกรอบจอในรถ (AD-129) — ภาพค้างตามวินาทีที่ตั้ง · วิดีโอเล่นจนจบ · กรองตามวันที่ที่เลือก
import { useEffect, useState } from "react";
import { ScreenFrame } from "../../../screen-frame";

export type PreviewAd = {
  id: string;
  title: string;
  kind: "image" | "video";
  src: string;
  /** ภาพ: วินาที · วิดีโอ: null (เล่นจนจบ) */
  seconds: number | null;
  startDate: string;
  endDate: string | null;
};

const btn = "rounded-xl border border-gray-300 px-3 py-1 text-sm hover:bg-gray-50 disabled:opacity-60";

export function PreviewPlayer({ ads, today }: { ads: PreviewAd[]; today: string }) {
  const [date, setDate] = useState(today);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  // วันที่เป็น yyyy-MM-dd เทียบแบบข้อความได้ (เหมือนในแอป)
  const showing = ads.filter((a) => a.startDate <= date && (!a.endDate || date <= a.endDate));
  const current = showing.length ? showing[index % showing.length] : null;
  const next = () => setIndex((i) => (showing.length ? (i + 1) % showing.length : 0));

  // ภาพ: ไปชิ้นถัดไปเมื่อครบเวลา · วิดีโอเลื่อนเองตอนเล่นจบ (onEnded)
  useEffect(() => {
    if (!playing || !current || current.kind !== "image") return;
    const t = setTimeout(next, (current.seconds ?? 10) * 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- เริ่มนับใหม่เมื่อเปลี่ยนชิ้นหรือกดหยุด/เล่น
  }, [playing, current?.id, index]);

  return (
    <div className="mt-6 flex flex-col gap-6 lg:flex-row lg:items-start">
      <div className="flex flex-col items-center gap-3">
        {current ? (
          <ScreenFrame key={`${current.id}-${index}`} channel="announcer_screen" kind={current.kind} src={current.src} size="player" onEnded={playing ? next : undefined} />
        ) : (
          <div className="flex aspect-[9/16] h-[70vh] max-h-[800px] items-center justify-center rounded-lg border-4 border-gray-900 bg-black p-6 text-center text-sm text-gray-400">
            ไม่มีโฆษณาในวันนี้ — บนรถจะเห็นเฉพาะประกาศในตัวของแอป
          </div>
        )}
        <div className="flex items-center gap-2">
          <button type="button" className={btn} disabled={!showing.length} onClick={() => setIndex((i) => (i - 1 + showing.length) % showing.length)}>
            ก่อนหน้า
          </button>
          <button type="button" className={btn} disabled={!showing.length} onClick={() => setPlaying((p) => !p)}>
            {playing ? "หยุด" : "เล่น"}
          </button>
          <button type="button" className={btn} disabled={!showing.length} onClick={next}>
            ถัดไป
          </button>
        </div>
      </div>

      <div className="min-w-0 flex-1 rounded-2xl border border-gray-100 bg-white p-5 text-sm shadow-sm">
        <label className="flex items-center gap-2">
          <span className="font-medium">วันที่</span>
          <input
            type="date"
            value={date}
            onChange={(e) => {
              setDate(e.target.value || today);
              setIndex(0);
            }}
            className="rounded-xl border border-gray-300 px-2 py-1 focus:border-brand focus:ring-2 focus:ring-brand focus:outline-none"
          />
          {date !== today && (
            <button type="button" className="text-brand hover:underline" onClick={() => setDate(today)}>
              วันนี้
            </button>
          )}
        </label>
        <p className="mt-3 text-gray-500">
          วันนี้ขึ้น {showing.length} รายการ · ทั้งหมดที่ส่งให้แอป {ads.length} รายการ (รวมที่จะเริ่มในวันหลัง)
        </p>
        <ol className="mt-3 divide-y divide-gray-100">
          {ads.map((a) => {
            const on = showing.includes(a);
            const isCurrent = current?.id === a.id;
            return (
              <li key={a.id} className={`flex flex-wrap items-center gap-x-3 gap-y-1 py-2 ${on ? "" : "text-gray-400"} ${isCurrent ? "font-medium text-brand" : ""}`}>
                <button type="button" disabled={!on} className="min-w-0 flex-1 text-left hover:underline disabled:no-underline" onClick={() => setIndex(showing.indexOf(a))}>
                  {isCurrent && "▶ "}
                  {a.title}
                </button>
                <span>{a.kind === "image" ? `ภาพ ${a.seconds} วินาที` : "วิดีโอ เล่นจนจบ"}</span>
                <span>
                  {a.startDate} – {a.endDate ?? "ไม่มีกำหนด"}
                </span>
                {!on && <span>(ไม่ขึ้นวันที่เลือก)</span>}
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
