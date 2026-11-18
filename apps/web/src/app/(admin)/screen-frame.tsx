"use client";

// กรอบจอสำหรับดูตัวอย่าง (AD-129) — ให้เหมือนที่จอจริงแสดง
// จอในรถ = ช่องโฆษณา (Block A) ของแอป StationAnnouncer บนทีวี 1920×1080: กว้าง 1840×734 (≈2.5:1)
//   แสดงเต็มภาพไม่ครอป พื้นขาว (แอปใช้ ContentScale.Fit) — สื่อ 16:9 มีขอบขาวด้านข้าง แนวตั้งจะเล็กอยู่กลางช่อง
// จอป้าย = แนวนอน 16:9 เต็มจอ
import type { Channel } from "@evt/ad-shared";

const SIZES = {
  thumb: { slot: "h-10 w-[100px]", sign: "h-[54px] w-24" },
  large: { slot: "w-[min(90vw,1200px)] aspect-[1840/734]", sign: "w-[min(90vw,960px)] aspect-video" },
  player: { slot: "w-full aspect-[1840/734]", sign: "w-full aspect-video" },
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
  const sign = channel === "smart_sign";
  const box = SIZES[size][sign ? "sign" : "slot"];
  const fill = `h-full w-full ${sign ? "object-cover" : "object-contain"}`;
  return (
    <div className={`${box} overflow-hidden rounded-lg border-4 border-gray-900 shadow ${sign ? "bg-black" : "bg-white"}`}>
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
