"use client";

// ตั้งค่าการเล่นเพลงต่อโครงการ (AD-178) — เปิด/ปิด · จอในรถที่เล่น · ระดับเสียงเริ่มต้น · ช่วงเวลาเล่น · เล่น N เพลงแล้วพัก M นาที
// แอปได้ค่าเป็น playback ใน GET /api/station/projects/:code/music ตอน sync เพลงครั้งถัดไป
import { useRouter } from "next/navigation";
import { useState } from "react";
import { MUSIC_PLAYBACK_LIMITS, musicPlaybackProblems, type MusicHourWindow } from "@evt/ad-shared";
import type { MusicDevice, MusicSettings } from "@/server/music";

const btn = "rounded-xl border border-gray-300 px-3 py-1 hover:bg-gray-50 disabled:opacity-60";
const field = "rounded-xl border border-gray-300 px-3 py-1 focus:border-brand focus:ring-2 focus:ring-brand focus:outline-none";
const L = MUSIC_PLAYBACK_LIMITS;

export type ProjectMusicSettings = { code: string; name: string; trackCount: number; settings: MusicSettings; devices: MusicDevice[] };

/** สรุปสั้นในหัวข้อของโครงการ */
export function settingsSummary(m: MusicSettings) {
  if (!m.enabled) return "ปิดเพลง";
  const devices = m.allDevices ? "จอในรถทุกเครื่อง" : `จอในรถ ${m.installIds.length} เครื่อง`;
  const hours = m.hours.length ? m.hours.map((w) => `${w.start}–${w.end}`).join(", ") : "ทั้งวัน";
  const set = m.tracksPerSet === null ? "เล่นต่อเนื่อง" : `${m.tracksPerSet} เพลง พัก ${m.restMinutes} นาที`;
  return `เปิด · ${devices} · ${m.defaultVolumePct} % · ${hours} · ${set}`;
}

export function MusicSettingsSection({ projects }: { projects: ProjectMusicSettings[] }) {
  return (
    <section className="mt-6 rounded-2xl border border-gray-100 bg-white p-5 text-sm shadow-sm">
      <h2 className="font-medium">ตั้งค่าการเล่นเพลงในแต่ละโครงการ</h2>
      <p className="mt-1 text-gray-500">
        การเปลี่ยนแปลงถึงเครื่องตอนเครื่อง sync เพลงครั้งถัดไป — คนขับเปิดเส้นทาง, อัปเดตอัตโนมัติประจำวัน หรือกด &quot;สั่งอัปเดตโฆษณา&quot; ที่หน้าอุปกรณ์ · ช่วงเวลาเป็นเวลาไทย
      </p>
      {!projects.length && <p className="mt-2 text-gray-500">ยังไม่มีโครงการ</p>}
      <div className="mt-3 divide-y divide-gray-100">
        {projects.map((p) => (
          <ProjectSettings key={p.code} p={p} />
        ))}
      </div>
    </section>
  );
}

function ProjectSettings({ p }: { p: ProjectMusicSettings }) {
  const router = useRouter();
  const m = p.settings;
  const [enabled, setEnabled] = useState(m.enabled);
  const [allDevices, setAllDevices] = useState(m.allDevices);
  const [installIds, setInstallIds] = useState<string[]>(m.installIds);
  const [volume, setVolume] = useState(m.defaultVolumePct);
  const [pushVolume, setPushVolume] = useState(false);
  const [hours, setHours] = useState<MusicHourWindow[]>(m.hours);
  const [continuous, setContinuous] = useState(m.tracksPerSet === null);
  const [tracksPerSet, setTracksPerSet] = useState(String(m.tracksPerSet ?? 3));
  const [restMinutes, setRestMinutes] = useState(String(m.restMinutes ?? 10));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    const body = {
      enabled,
      allDevices,
      installIds,
      defaultVolumePct: volume,
      hours,
      tracksPerSet: continuous ? null : Number(tracksPerSet),
      restMinutes: continuous ? null : Number(restMinutes),
      pushVolume,
    };
    const problems = musicPlaybackProblems(body);
    if (problems.length) return setError(problems.join(" · "));
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/music/settings/${encodeURIComponent(p.code)}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) throw new Error(data.message ?? "บันทึกไม่สำเร็จ");
      setSaved(true);
      setPushVolume(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "บันทึกไม่สำเร็จ");
    }
    setBusy(false);
  }

  const setWindow = (i: number, k: keyof MusicHourWindow, v: string) => setHours(hours.map((w, j) => (j === i ? { ...w, [k]: v } : w)));

  return (
    <details className="py-3" data-testid={`music-settings-${p.code}`}>
      <summary className="cursor-pointer">
        <span className="font-medium text-gray-700">
          {p.name} ({p.code})
        </span>
        <span className="ml-2 text-gray-500" data-testid="music-settings-summary">
          {settingsSummary(m)}
          {!p.trackCount && " · ยังไม่มีเพลง"}
        </span>
      </summary>
      <form onSubmit={save} className="mt-3 grid gap-4">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          <span className="font-medium">เปิดเพลงในโครงการนี้</span>
          <span className="text-gray-500">(ปิด = จอในรถและจอป้ายไม่เล่นเพลง แต่ยังเก็บไฟล์ไว้)</span>
        </label>

        <fieldset disabled={!enabled}>
          <legend className="mb-1 font-medium">จอในรถที่เล่นเพลง</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <label className="flex items-center gap-1.5">
              <input type="radio" name={`devices-${p.code}`} checked={allDevices} onChange={() => setAllDevices(true)} />
              ทุกเครื่อง
            </label>
            <label className="flex items-center gap-1.5">
              <input type="radio" name={`devices-${p.code}`} checked={!allDevices} onChange={() => setAllDevices(false)} />
              เลือกเครื่อง
            </label>
          </div>
          {!allDevices && (
            <div className="mt-2 rounded-xl bg-gray-50 p-3">
              {!p.devices.length && <p className="text-gray-500">โครงการนี้ยังไม่มีจอในรถ</p>}
              <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
                {p.devices.map((d) => (
                  <label key={d.installId} className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={installIds.includes(d.installId)}
                      onChange={(e) => setInstallIds(e.target.checked ? [...installIds, d.installId] : installIds.filter((x) => x !== d.installId))}
                    />
                    <span>
                      {d.name}
                      {d.plateNumber && d.plateNumber !== d.name && <span className="text-gray-500"> · {d.plateNumber}</span>}
                      {d.disabled && <span className="text-gray-500"> (ปิดใช้)</span>}
                      {d.otherProject && <span className="text-amber-700"> (ย้ายไป {d.otherProject} แล้ว)</span>}
                    </span>
                  </label>
                ))}
              </div>
              {!installIds.length && <p className="mt-2 text-amber-700">ยังไม่ได้เลือกเครื่อง — จอในรถของโครงการนี้จะไม่เล่นเพลง</p>}
            </div>
          )}
          <p className="mt-1 text-gray-500">จอป้ายสถานีเล่นตามสวิตช์เปิด/ปิดเพลงของโครงการเท่านั้น (ไม่ต้องเลือกเครื่อง)</p>
        </fieldset>

        <div>
          <label className="block font-medium" htmlFor={`volume-${p.code}`}>
            ระดับเสียงเริ่มต้น <span data-testid="music-volume-value">{volume} %</span>
          </label>
          <input
            id={`volume-${p.code}`}
            type="range"
            min={0}
            max={100}
            step={1}
            value={volume}
            onChange={(e) => setVolume(Number(e.target.value))}
            className="mt-1 w-full max-w-md accent-brand"
          />
          <p className="text-gray-500">
            เครื่องตั้งระดับเสียงเพลงตามค่านี้เมื่อได้รับค่าใหม่ แล้วคนขับยังปรับในแอปได้ จนกว่าจะเปลี่ยนค่าที่นี่อีกครั้ง
            {m.volumeSetAt ? ` · ส่งล่าสุด ${new Date(m.volumeSetAt).toLocaleString("th-TH", { timeZone: "Asia/Bangkok" })}` : " · ยังไม่เคยส่ง (เครื่องใช้ระดับเสียงของตัวเอง)"}
          </p>
          {volume === m.defaultVolumePct && (
            <label className="mt-1 flex items-center gap-1.5">
              <input type="checkbox" checked={pushVolume} onChange={(e) => setPushVolume(e.target.checked)} />
              ส่งระดับเสียง {volume} % ไปที่จอในรถอีกครั้ง (ทับค่าที่คนขับปรับไว้)
            </label>
          )}
        </div>

        <div>
          <p className="font-medium">ช่วงเวลาเล่น (เวลาไทย)</p>
          {!hours.length && <p className="text-gray-500">ทั้งวัน</p>}
          <ul className="mt-1 grid gap-2">
            {hours.map((w, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2">
                <input type="time" required aria-label={`เริ่ม ช่วงที่ ${i + 1}`} value={w.start} onChange={(e) => setWindow(i, "start", e.target.value)} className={field} />
                <span>ถึง</span>
                <input type="time" required aria-label={`สิ้นสุด ช่วงที่ ${i + 1}`} value={w.end} onChange={(e) => setWindow(i, "end", e.target.value)} className={field} />
                <span className="text-gray-500">น.{w.end && w.start && w.end < w.start && " (ข้ามเที่ยงคืน)"}</span>
                <button type="button" className={btn} onClick={() => setHours(hours.filter((_, j) => j !== i))}>
                  ลบช่วงนี้
                </button>
              </li>
            ))}
          </ul>
          {hours.length < L.maxWindows && (
            <button type="button" className={`${btn} mt-2`} onClick={() => setHours([...hours, { start: "10:00", end: "14:00" }])}>
              เพิ่มช่วงเวลา
            </button>
          )}
          <p className="mt-1 text-gray-500">ไม่มีช่วงเวลา = เล่นทั้งวัน · ได้สูงสุด {L.maxWindows} ช่วง · นอกช่วงเวลาเพลงหยุด แล้วเล่นต่อจากเดิมเมื่อถึงช่วงถัดไป</p>
        </div>

        <fieldset>
          <legend className="mb-1 font-medium">รูปแบบการเล่น</legend>
          <div className="flex flex-col gap-1">
            <label className="flex items-center gap-1.5">
              <input type="radio" name={`set-${p.code}`} checked={continuous} onChange={() => setContinuous(true)} />
              เล่นต่อเนื่อง
            </label>
            <label className="flex flex-wrap items-center gap-1.5">
              <input type="radio" name={`set-${p.code}`} checked={!continuous} onChange={() => setContinuous(false)} aria-label="เล่นเป็นรอบแล้วพัก" />
              เล่น
              <input
                type="number"
                min={L.tracksPerSet.min}
                max={L.tracksPerSet.max}
                step={1}
                aria-label="จำนวนเพลงต่อรอบ"
                value={tracksPerSet}
                disabled={continuous}
                onChange={(e) => setTracksPerSet(e.target.value)}
                className={`${field} w-20`}
              />
              เพลง แล้วพัก
              <input
                type="number"
                min={L.restMinutes.min}
                max={L.restMinutes.max}
                step={1}
                aria-label="เวลาพัก (นาที)"
                value={restMinutes}
                disabled={continuous}
                onChange={(e) => setRestMinutes(e.target.value)}
                className={`${field} w-20`}
              />
              นาที
            </label>
          </div>
          <p className="mt-1 text-gray-500">
            นับเฉพาะเพลงที่เล่นจบ · {L.tracksPerSet.min}–{L.tracksPerSet.max} เพลง, พัก {L.restMinutes.min}–{L.restMinutes.max} นาที · เริ่มนับใหม่เมื่อปิดเส้นทาง (จอในรถ) หรือเปิดแอปใหม่ (จอป้าย)
          </p>
        </fieldset>

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={busy} className="rounded-xl bg-brand px-4 py-1.5 font-medium text-white hover:bg-brand-dark disabled:opacity-60">
            บันทึกการตั้งค่า
          </button>
          {saved && (
            <span role="status" className="text-green-700">
              บันทึกแล้ว — ถึงเครื่องตอน sync เพลงครั้งถัดไป
            </span>
          )}
        </div>
        {error && (
          <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-red-700">
            {error}
          </p>
        )}
      </form>
    </details>
  );
}
