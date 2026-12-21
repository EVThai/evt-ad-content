"use client";

// เพลงพื้นหลัง (AD-177) — อัปโหลดตรงเข้า R2 (sha256 + ความยาวอ่านใน browser) · เลือกโครงการ · เรียงลำดับในแต่ละโครงการ
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { MUSIC_LIMITS, musicSpecProblems } from "@evt/ad-shared";
import type { MusicTrackItem } from "@/server/music";

type Project = { code: string; name: string };

const btn = "rounded-xl border border-gray-300 px-3 py-1 hover:bg-gray-50 disabled:opacity-60";
const field = "rounded-xl border border-gray-300 px-3 py-1 focus:border-brand focus:ring-2 focus:ring-brand focus:outline-none";
const card = "mt-6 rounded-2xl border border-gray-100 bg-white p-5 text-sm shadow-sm";
const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`;
const minSec = (ms: number | null) => (ms == null ? "-" : `${Math.floor(ms / 60_000)}:${String(Math.round((ms % 60_000) / 1000)).padStart(2, "0")}`);

/** ชนิดไฟล์จากนามสกุล — browser บางตัวให้ file.type ว่าง (.aac) หรือ audio/x-m4a */
const MIME_BY_EXT: Record<string, string> = { mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac" };
const mimeOf = (f: File) => MIME_BY_EXT[f.name.split(".").pop()?.toLowerCase() ?? ""] ?? f.type;

async function sha256Hex(file: File) {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** ความยาว (ms) จาก metadata ของ <audio> · อ่านไม่ได้ = null (API จะปฏิเสธพร้อมเหตุผล) */
function readDurationMs(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const a = new Audio();
    const done = (v: number | null) => {
      URL.revokeObjectURL(url);
      resolve(v);
    };
    a.preload = "metadata";
    a.onloadedmetadata = () => done(Number.isFinite(a.duration) && a.duration > 0 ? Math.round(a.duration * 1000) : null);
    a.onerror = () => done(null);
    a.src = url;
  });
}

async function send<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as T & { message?: string };
  if (!res.ok) throw new Error(data.message ?? "บันทึกไม่สำเร็จ");
  return data;
}

export function MusicManager({ tracks, projects }: { tracks: MusicTrackItem[]; projects: Project[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "บันทึกไม่สำเร็จ");
    }
    setBusy(false);
  }

  // playlist ต่อโครงการ ตาม position
  const playlists = projects
    .map((p) => ({
      ...p,
      tracks: tracks
        .flatMap((t) => t.projects.filter((x) => x.code === p.code).map((x) => ({ track: t, position: x.position })))
        .sort((a, b) => a.position - b.position || a.track.createdAt.localeCompare(b.track.createdAt))
        .map((x) => x.track),
    }))
    .filter((p) => p.tracks.length);

  function move(code: string, ids: string[], from: number, to: number) {
    const next = [...ids];
    const [x] = next.splice(from, 1);
    next.splice(to, 0, x);
    return run(() => send("PUT", `/api/admin/music/playlists/${encodeURIComponent(code)}`, { trackIds: next }));
  }

  return (
    <>
      <UploadForm onDone={() => router.refresh()} />

      {error && (
        <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}

      <section className={card}>
        <h2 className="font-medium">เพลงทั้งหมด</h2>
        {!tracks.length && <p className="mt-2 text-gray-500">ยังไม่มีเพลง</p>}
        <ul className="mt-2 divide-y divide-gray-100">
          {tracks.map((t) => (
            <TrackRow key={t.id} track={t} projects={projects} busy={busy} run={run} />
          ))}
        </ul>
      </section>

      <section className={card}>
        <h2 className="font-medium">ลำดับเพลงในแต่ละโครงการ</h2>
        <p className="mt-1 text-gray-500">แอปเล่นเพลงตามลำดับนี้ วนซ้ำ · เพลงที่อัปโหลดไม่เสร็จจะไม่ถูกส่งไปที่แอป</p>
        {!playlists.length && <p className="mt-2 text-gray-500">ยังไม่มีโครงการที่เลือกเพลง</p>}
        {playlists.map((p) => {
          const ids = p.tracks.map((t) => t.id);
          return (
            <div key={p.code} className="mt-4" data-testid={`playlist-${p.code}`}>
              <h3 className="font-medium text-gray-700">
                {p.name} ({p.code})
              </h3>
              <ol className="mt-1 divide-y divide-gray-100">
                {p.tracks.map((t, i) => (
                  <li key={t.id} className={`flex items-center gap-3 py-1.5 ${t.ready ? "" : "text-gray-400"}`}>
                    <span className="w-6 text-right text-gray-500">{i + 1}.</span>
                    <span className="flex-1">
                      {t.title}
                      {!t.ready && " (ยังไม่พร้อม)"}
                    </span>
                    <button type="button" className={btn} disabled={busy || i === 0} aria-label={`เลื่อน ${t.title} ขึ้น`} onClick={() => move(p.code, ids, i, i - 1)}>
                      ขึ้น
                    </button>
                    <button type="button" className={btn} disabled={busy || i === ids.length - 1} aria-label={`เลื่อน ${t.title} ลง`} onClick={() => move(p.code, ids, i, i + 1)}>
                      ลง
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          );
        })}
      </section>
    </>
  );
}

function UploadForm({ onDone }: { onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [license, setLicense] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function upload(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!file) return;
    const form = e.currentTarget;
    setBusy(true);
    setError(null);
    try {
      setStatus("กำลังตรวจไฟล์…");
      const mime = mimeOf(file);
      const durationMs = await readDurationMs(file);
      const problems = musicSpecProblems({ mime, bytes: file.size, durationMs });
      if (problems.length) throw new Error(problems.join(" · "));
      const sha256 = await sha256Hex(file);
      const up = await send<{ trackId: string; uploadUrl: string; headers: Record<string, string> }>("POST", "/api/admin/music/upload-url", {
        title,
        licenseNote: license,
        mime,
        bytes: file.size,
        originalName: file.name.slice(0, 200),
        durationMs,
      });
      setStatus("กำลังอัปโหลด…");
      const put = await fetch(up.uploadUrl, { method: "PUT", headers: up.headers, body: file });
      if (!put.ok) throw new Error("อัปโหลดไฟล์ไม่สำเร็จ");
      await send("POST", `/api/admin/music/${up.trackId}/complete`, { sha256 });
      form.reset();
      setFile(null);
      setTitle("");
      setLicense("");
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "อัปโหลดไม่สำเร็จ");
    }
    setStatus(null);
    setBusy(false);
  }

  return (
    <section className={card}>
      <h2 className="font-medium">อัปโหลดเพลง</h2>
      <p className="mt-1 text-gray-500">
        MP3 / M4A / AAC ไม่เกิน {MUSIC_LIMITS.maxBytes / 1024 / 1024} MB ยาวไม่เกิน {MUSIC_LIMITS.maxDurationMs / 60_000} นาที · การเปิดเพลงบนรถและที่ป้ายเป็นการเผยแพร่ต่อสาธารณะ —
        ใช้เฉพาะเพลงที่มีสิทธิ์ และระบุที่มาของสิทธิ์ทุกครั้ง
      </p>
      <form onSubmit={upload} className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span className="text-gray-500">ไฟล์เพลง</span>
          <input
            type="file"
            required
            accept=".mp3,.m4a,.aac,audio/mpeg,audio/mp4,audio/aac"
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              setFile(f);
              if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, "").slice(0, 200));
            }}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-gray-500">ชื่อเพลง</span>
          <input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} className={field} />
        </label>
        <label className="flex flex-col gap-1 sm:col-span-2">
          <span className="text-gray-500">ที่มาของสิทธิ์เปิดในที่สาธารณะ</span>
          <textarea
            required
            maxLength={500}
            rows={2}
            placeholder="เช่น royalty-free จาก … license #…"
            value={license}
            onChange={(e) => setLicense(e.target.value)}
            className={field}
          />
        </label>
        <div className="sm:col-span-2">
          <button type="submit" disabled={busy || !file} className="rounded-xl bg-brand px-4 py-1.5 font-medium text-white hover:bg-brand-dark disabled:opacity-60">
            {status ?? "อัปโหลดเพลง"}
          </button>
        </div>
      </form>
      {error && (
        <p role="alert" className="mt-2 text-red-600">
          {error}
        </p>
      )}
    </section>
  );
}

function TrackRow({ track: t, projects, busy, run }: { track: MusicTrackItem; projects: Project[]; busy: boolean; run: (fn: () => Promise<unknown>) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(t.title);
  const [license, setLicense] = useState(t.licenseNote);
  // ติ๊กแล้วเห็นผลทันที (ระหว่างบันทึก) · ค่าจากเซิร์ฟเวอร์ทับเมื่อหน้าโหลดใหม่ — บันทึกไม่สำเร็จจึงกลับเป็นค่าเดิม
  const fromServer = t.projects.map((p) => p.code).join(",");
  const [selected, setSelected] = useState(() => t.projects.map((p) => p.code));
  useEffect(() => setSelected(fromServer ? fromServer.split(",") : []), [fromServer]);

  function toggle(code: string, on: boolean) {
    const next = on ? [...selected, code] : selected.filter((c) => c !== code);
    setSelected(next);
    return run(async () => {
      try {
        await send("PUT", `/api/admin/music/${t.id}/projects`, { projects: next });
      } catch (err) {
        setSelected(fromServer ? fromServer.split(",") : []);
        throw err;
      }
    });
  }

  return (
    <li className="py-3" data-testid="music-track">
      {editing ? (
        <form
          className="grid gap-2 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await send("PATCH", `/api/admin/music/${t.id}`, { title, licenseNote: license });
              setEditing(false);
            });
          }}
        >
          <label className="flex flex-col gap-1">
            <span className="text-gray-500">ชื่อเพลง</span>
            <input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} className={field} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-gray-500">ที่มาของสิทธิ์เปิดในที่สาธารณะ</span>
            <input required maxLength={500} value={license} onChange={(e) => setLicense(e.target.value)} className={field} />
          </label>
          <span className="flex gap-2 sm:col-span-2">
            <button type="submit" className={btn} disabled={busy}>
              บันทึก
            </button>
            <button
              type="button"
              className={btn}
              onClick={() => {
                setTitle(t.title);
                setLicense(t.licenseNote);
                setEditing(false);
              }}
            >
              ยกเลิก
            </button>
          </span>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="font-medium" data-testid="music-title">
            {t.title}
          </span>
          <span className="text-gray-500">
            {minSec(t.durationMs)} · {mb(t.bytes)}
            {!t.ready && " · อัปโหลดไม่เสร็จ"}
          </span>
          <span className="ml-auto flex gap-2">
            <button type="button" className={btn} disabled={busy} onClick={() => setEditing(true)}>
              แก้ไข
            </button>
            <button
              type="button"
              className={`${btn} text-red-700`}
              disabled={busy}
              onClick={() => {
                if (confirm(`ลบเพลง "${t.title}"? เพลงจะถูกเอาออกจากทุกโครงการ`)) void run(() => send("DELETE", `/api/admin/music/${t.id}`));
              }}
            >
              ลบ
            </button>
          </span>
          <span className="w-full text-gray-500" data-testid="music-license">
            สิทธิ์: {t.licenseNote}
          </span>
        </div>
      )}
      {t.ready && <audio controls preload="none" src={`/api/admin/music/${t.id}/file`} className="mt-2 h-8 w-full max-w-md" aria-label={`ฟังตัวอย่าง ${t.title}`} />}
      <fieldset className="mt-2 flex flex-wrap gap-x-4 gap-y-1" disabled={busy}>
        <legend className="mb-1 text-gray-500">โครงการที่เล่น</legend>
        {projects.map((p) => (
          <label key={p.code} className="flex items-center gap-1.5">
            <input type="checkbox" checked={selected.includes(p.code)} onChange={(e) => void toggle(p.code, e.target.checked)} />
            {p.name} ({p.code})
          </label>
        ))}
      </fieldset>
    </li>
  );
}
