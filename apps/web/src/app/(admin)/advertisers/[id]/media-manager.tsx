"use client";

// อัปโหลดสื่อตรงเข้า R2: อ่าน metadata + คำนวณ sha256 ใน browser → ขอ presigned URL → PUT → ยืนยัน
// ไฟล์ไม่ผ่านเซิร์ฟเวอร์ของเรา (Vercel รับ body ได้ราว 4.5 MB)
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { MEDIA_SPEC, mediaSpecProblems, type MEDIA_LIMITS, type MediaKind, type MediaMeta as Meta, type UploadKind } from "@evt/ad-shared";
import { FaCloudUploadAlt, FaUpload } from "react-icons/fa";
import type { MediaListItem } from "@/server/routes/admin-media";
import { ListSearch, matchesQuery } from "../../list-search";

type Limits = typeof MEDIA_LIMITS;

const KIND_LABELS: Record<MediaKind, string> = { video: "วิดีโอ", image: "ภาพ", audio: "เสียง" };
const btn = "rounded-xl border border-gray-300 px-3 py-1 text-sm hover:bg-gray-50 disabled:opacity-60";

const formatBytes = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const formatDuration = (ms: number | null) => (ms == null ? "" : `${(ms / 1000).toFixed(1)} s`);

function kindOf(mime: string, limits: Limits): UploadKind | null {
  for (const k of Object.keys(limits) as UploadKind[]) if ((limits[k].mimes as readonly string[]).includes(mime)) return k;
  return null;
}

/** ความยาว/ความละเอียดจาก element ของ browser — อ่านไม่ได้ = null (ไม่ขวางการอัปโหลด) */
function readMeta(file: File, kind: MediaKind): Promise<Meta> {
  const url = URL.createObjectURL(file);
  const done = (m: Meta) => {
    URL.revokeObjectURL(url);
    return m;
  };
  return new Promise((resolve) => {
    const fail = () => resolve(done({ durationMs: null, width: null, height: null }));
    if (kind === "image") {
      const img = new Image();
      img.onload = () => resolve(done({ durationMs: null, width: img.naturalWidth, height: img.naturalHeight }));
      img.onerror = fail;
      img.src = url;
      return;
    }
    const el = document.createElement(kind === "video" ? "video" : "audio");
    el.preload = "metadata";
    el.onloadedmetadata = () => {
      const v = el as HTMLVideoElement;
      resolve(
        done({
          durationMs: Number.isFinite(el.duration) ? Math.round(el.duration * 1000) : null,
          width: kind === "video" ? v.videoWidth || null : null,
          height: kind === "video" ? v.videoHeight || null : null,
        }),
      );
    };
    el.onerror = fail;
    el.src = url;
  });
}

async function sha256Hex(file: File) {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** PUT ด้วย XHR เพื่อให้มี progress */
function putWithProgress(url: string, file: File, headers: Record<string, string>, onProgress: (pct: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`R2 ตอบ ${xhr.status}`)));
    xhr.onerror = () => reject(new Error("อัปโหลดไป R2 ไม่สำเร็จ (เครือข่าย/CORS)"));
    xhr.send(file);
  });
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; message?: string };
  if (!res.ok) throw new Error(data.message ?? data.error ?? `ผิดพลาด (${res.status})`);
  return data;
}

/** คลังสื่อของผู้ลงโฆษณาหนึ่งราย (AD-124) — อัปโหลดเข้าเจ้าของรายนี้ */
export function MediaManager({ advertiserId, media, limits, canMusic = false }: { advertiserId: string; media: MediaListItem[]; limits: Limits; canMusic?: boolean }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // ไฟล์เพลง (MP3/M4A) ไม่ใช่สื่อโฆษณา — ชี้ไปเมนูเพลงพื้นหลัง (AD-177)
  const [musicFile, setMusicFile] = useState(false);
  const [busy, setBusy] = useState(false);
  // ค้นหาตามชื่อไฟล์หรือชนิด (AD-140)
  const [query, setQuery] = useState("");
  const shown = media.filter((m) => matchesQuery(query, m.originalName, m.kind === "image" ? "ภาพ image" : m.kind === "video" ? "วิดีโอ video" : m.kind));

  async function upload(file: File) {
    setError(null);
    setMusicFile(false);
    const kind = kindOf(file.type, limits);
    if (!kind && file.type.startsWith("audio/")) return setMusicFile(true);
    if (!kind) return setError(`ไม่รองรับไฟล์ชนิด ${file.type || "ไม่ทราบ"}`);
    if (file.size > limits[kind].maxBytes) return setError(`ไฟล์${KIND_LABELS[kind]}ต้องไม่เกิน ${formatBytes(limits[kind].maxBytes)}`);
    setBusy(true);
    try {
      setStatus("กำลังอ่านไฟล์…");
      const meta = await readMeta(file, kind);
      // ภาพไม่มีความยาวในตัว — เริ่มที่ 10 วินาที แล้วแก้ได้ในรายการ (AD-123)
      if (kind === "image") meta.durationMs = MEDIA_SPEC.defaultImageDisplayMs;
      // ตรวจสเปก (D-5) ก่อนเสียเวลาคำนวณ sha256/อัปโหลด — API ตรวจซ้ำอีกชั้น
      const problems = mediaSpecProblems(kind, meta);
      if (problems.length) throw new Error(problems.join(" · "));
      setStatus("กำลังคำนวณ checksum…");
      const sha256 = await sha256Hex(file);
      setStatus("กำลังขอสิทธิ์อัปโหลด…");
      const up = await postJson<{ mediaId: string; uploadUrl: string; headers: Record<string, string> }>("/api/admin/media/upload-url", {
        advertiserId,
        kind,
        mime: file.type,
        bytes: file.size,
        originalName: file.name.slice(0, 200),
        ...meta,
      });
      await putWithProgress(up.uploadUrl, file, up.headers, (pct) => setStatus(`กำลังอัปโหลด ${pct}%`));
      setStatus("กำลังตรวจไฟล์…");
      await postJson(`/api/admin/media/${up.mediaId}/complete`, { sha256 });
      setStatus(null);
      if (fileRef.current) fileRef.current.value = "";
      router.refresh();
    } catch (e) {
      setStatus(null);
      setError(e instanceof Error ? e.message : "อัปโหลดไม่สำเร็จ");
    }
    setBusy(false);
  }

  /** บันทึกเวลาแสดงภาพเมื่อออกจากช่อง — ค่าเดิมไม่ยิง · ผิดช่วง = คืนค่าเดิม */
  async function saveDisplay(m: MediaListItem, sec: number, el: HTMLInputElement) {
    const before = (m.durationMs ?? MEDIA_SPEC.defaultImageDisplayMs) / 1000;
    if (sec === before) return;
    setError(null);
    const res = await fetch(`/api/admin/media/${m.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ displayMs: Math.round(sec * 1000) }),
    });
    if (!res.ok) {
      el.value = String(before);
      setError(((await res.json().catch(() => ({}))) as { message?: string }).message ?? "บันทึกไม่สำเร็จ");
      return;
    }
    setStatus(`บันทึกเวลาแสดง ${m.originalName} = ${sec} วินาที`);
    router.refresh();
  }

  async function remove(m: MediaListItem) {
    if (!confirm(`ลบ ${m.originalName}?`)) return;
    setError(null);
    const res = await fetch(`/api/admin/media/${m.id}`, { method: "DELETE" });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      setError(data.message ?? "ลบไม่สำเร็จ");
    }
    router.refresh();
  }

  const accept = Object.values(limits)
    .flatMap((l) => l.mimes)
    .join(",");

  return (
    <div className="mt-6 space-y-4">
      {/* กล่องอัปโหลด: กดปุ่มเลือกไฟล์ หรือลากไฟล์มาวาง */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!busy) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const file = e.dataTransfer.files?.[0];
          if (file && !busy) upload(file);
        }}
        className={`rounded-2xl border-2 border-dashed bg-white p-6 text-center shadow-sm transition ${
          dragging ? "border-brand bg-green-50" : "border-gray-200"
        }`}
      >
        <input
          id="media-file"
          ref={fileRef}
          type="file"
          accept={accept}
          disabled={busy}
          onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
          className="sr-only"
        />
        <FaCloudUploadAlt size={36} className="mx-auto text-brand" />
        <label
          htmlFor="media-file"
          className={`mt-3 inline-flex cursor-pointer items-center gap-2 rounded-xl bg-brand px-6 py-3 font-semibold text-white shadow-sm transition hover:bg-brand-dark ${
            busy ? "pointer-events-none opacity-60" : ""
          }`}
        >
          <FaUpload size={14} />
          {busy ? "กำลังอัปโหลด…" : "เลือกไฟล์อัปโหลด"}
        </label>
        <p className="mt-2 text-sm text-gray-500">หรือลากไฟล์มาวางที่นี่</p>
        <p className="mt-3 text-xs text-gray-500">
          {(Object.keys(limits) as UploadKind[]).map((k) => `${KIND_LABELS[k]} ≤ ${formatBytes(limits[k].maxBytes)}`).join(" · ")}
        </p>
        <p className="mt-1 text-xs text-gray-500">
          วิดีโอยาวไม่เกิน {MEDIA_SPEC.maxDurationMs / 1000} วินาที · แนะนำวิดีโอ/ภาพแนวนอน 16:9 (จอในรถแสดงเต็มภาพในช่องกว้าง · แนวตั้ง 9:16 รับได้แต่จะเล็กอยู่กลางช่อง) ด้านยาว{" "}
          {MEDIA_SPEC.minWidth}–{MEDIA_SPEC.screen.width} px · วิดีโอ H.264
        </p>
        {status && (
          <p role="status" className="mt-2 text-sm text-gray-700">
            {status}
          </p>
        )}
        {musicFile && (
          <p role="alert" className="mt-2 text-sm text-red-600">
            ไฟล์เพลงอัปโหลดที่นี่ไม่ได้ — เพลงพื้นหลังที่จอในรถ (StationAnnouncer) และจอป้ายเล่น อัปโหลดที่เมนู{" "}
            {canMusic ? (
              <Link href="/music" className="font-medium text-brand underline">
                เพลง
              </Link>
            ) : (
              <>“เพลง” (ผู้ดูแลระบบ)</>
            )}
          </p>
        )}
        {error && (
          <p role="alert" className="mt-2 text-sm text-red-600">
            {error}
          </p>
        )}
      </div>

      {media.length > 0 && (
        <ListSearch value={query} onChange={setQuery} placeholder="ค้นหาชื่อไฟล์ หรือ ภาพ/วิดีโอ" shown={shown.length} total={media.length} unit="ไฟล์" />
      )}
      {media.length === 0 ? (
        <p className="text-sm text-gray-500">ยังไม่มีสื่อ</p>
      ) : shown.length === 0 ? (
        <p className="text-sm text-gray-500">ไม่พบสื่อที่ตรงกับ &quot;{query.trim()}&quot;</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-gray-100 bg-white shadow-sm">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-gray-600">
              <tr>
                <th className="px-4 py-2 font-medium">ไฟล์</th>
                <th className="px-4 py-2 font-medium">ชนิด</th>
                <th className="px-4 py-2 font-medium">ขนาด / ความยาว</th>
                <th className="px-4 py-2 font-medium">สถานะ</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {shown.map((m) => (
                <tr key={m.id} className="border-b border-gray-100 last:border-0">
                  <td className="max-w-xs truncate px-4 py-3" title={m.originalName}>
                    {m.originalName}
                  </td>
                  <td className="px-4 py-3">{KIND_LABELS[m.kind as MediaKind] ?? m.kind}</td>
                  <td className="px-4 py-3">
                    {formatBytes(m.bytes)}
                    {m.width && m.height ? ` · ${m.width}×${m.height}` : ""}
                    {m.kind !== "image" && m.durationMs != null ? ` · ${formatDuration(m.durationMs)}` : ""}
                    {m.kind === "image" && m.ready && (
                      <label className="mt-1 flex items-center gap-2 text-gray-600">
                        แสดงนาน
                        <input
                          type="number"
                          aria-label={`เวลาแสดง ${m.originalName} (วินาที)`}
                          min={MEDIA_SPEC.minImageDisplayMs / 1000}
                          max={MEDIA_SPEC.maxDurationMs / 1000}
                          step={1}
                          defaultValue={(m.durationMs ?? MEDIA_SPEC.defaultImageDisplayMs) / 1000}
                          onBlur={(e) => saveDisplay(m, Number(e.currentTarget.value), e.currentTarget)}
                          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                          className="w-16 rounded-lg border border-gray-300 px-2 py-1 text-center focus:border-brand focus:ring-2 focus:ring-brand focus:outline-none"
                        />
                        วินาที
                      </label>
                    )}
                  </td>
                  <td className="px-4 py-3">{m.ready ? "พร้อมใช้" : <span className="text-amber-700">อัปโหลดไม่เสร็จ</span>}</td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      {m.ready && (
                        <a href={`/api/admin/media/${m.id}/preview`} target="_blank" rel="noreferrer" className={btn}>
                          ดู
                        </a>
                      )}
                      <button type="button" className={btn} onClick={() => remove(m)}>
                        ลบ
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
