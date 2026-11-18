"use client";

// กรอบจอสำหรับดูตัวอย่าง (AD-129) — จอในรถ = ช่องโฆษณาแนวตั้ง 9:16 · จอป้าย = แนวนอน 16:9
// สื่อเต็มกรอบแบบครอปเหมือนบนจอจริง (แอปครอปสื่อสัดส่วนอื่นให้เต็มช่อง)
import type { Channel } from "@evt/ad-shared";

const SIZES = {
  thumb: { portrait: "h-24 w-[54px]", landscape: "h-[54px] w-24" },
  large: { portrait: "h-[75vh] max-h-[960px] aspect-[9/16]", landscape: "w-[min(90vw,960px)] aspect-video" },
  player: { portrait: "h-[70vh] max-h-[800px] aspect-[9/16]", landscape: "w-full aspect-video" },
} as const;

export function ScreenFrame({
  channel,
  kind,
  src,
  size,
  onEnded,
}: {
  channel: Channel;
  kind: string;
  src: string;
  size: keyof typeof SIZES;
  /** วิดีโอเล่นจบ (ใช้ในหน้าเล่นวน) — ไม่ส่ง = เล่นวนในตัว */
  onEnded?: () => void;
}) {
  const box = SIZES[size][channel === "smart_sign" ? "landscape" : "portrait"];
  const fill = "h-full w-full object-cover";
  return (
    <div className={`${box} overflow-hidden rounded-lg border-4 border-gray-900 bg-black shadow`}>
      {kind === "video" ? (
        size === "thumb" ? (
          // ภาพแรกของวิดีโอ — ไม่เล่นในรายการ
          <video src={`${src}#t=0.1`} preload="metadata" muted playsInline className={fill} />
        ) : (
          <video key={src} src={src} autoPlay muted playsInline controls={!onEnded} loop={!onEnded} onEnded={onEnded} className={fill} />
        )
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- presigned URL ของ R2 ใช้กับ next/image ไม่ได้
        <img src={src} alt="" className={fill} />
      )}
    </div>
  );
}
