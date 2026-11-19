"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ANNOUNCEMENT_KIND_LABELS, ANNOUNCEMENT_KINDS, isEmergencyKind, type AnnouncementKind } from "@evt/ad-shared";
import type { EmergencyItem } from "@/server/routes/admin-emergency";
import { SearchSelect } from "../search-select";

const input = "mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 focus:border-brand focus:ring-2 focus:ring-brand focus:outline-none";
const fmt = (iso: string) => new Date(iso).toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "short", timeStyle: "short" });
const durationLabel = (min: number) => (min >= 60 ? `${min / 60} ชั่วโมง` : `${min} นาที`);

type PushInfo = { configured: boolean; sent: number; failed: number; devices: number } | null;
type RouteOption = { id: number; projectCode: string; name: string };
type DeviceOption = { id: string; name: string; projectCodes: string[] };
type Target = "project" | "routes" | "devices";
export type Styles = Record<AnnouncementKind, { bgColor: string; textColor: string }>;

/** ป้ายประเภทประกาศ ในสีของประเภทนั้น */
export function KindBadge({ kind, styles }: { kind: AnnouncementKind; styles: Styles }) {
  return (
    <span
      className="rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap"
      style={{ background: styles[kind].bgColor, color: styles[kind].textColor }}
    >
      {ANNOUNCEMENT_KIND_LABELS[kind]}
    </span>
  );
}

async function sha256Hex(file: File) {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function EmergencyConsole({
  emergencies,
  projects,
  durations,
  routes,
  devices,
  styles,
}: {
  emergencies: EmergencyItem[];
  styles: Styles;
  projects: { code: string; name: string }[];
  durations: number[];
  routes: RouteOption[];
  devices: DeviceOption[];
}) {
  const router = useRouter();
  const [projectCode, setProjectCode] = useState(projects[0]?.code ?? "");
  const [kind, setKind] = useState<AnnouncementKind>("general");
  const kindLabel = ANNOUNCEMENT_KIND_LABELS[kind];
  const [message, setMessage] = useState("");
  const [durationMin, setDurationMin] = useState(60);
  const [target, setTarget] = useState<Target>("project");
  const [picked, setPicked] = useState<string[]>([]);
  // รูปหรือวิดีโอแนบ (AD-137)
  const [file, setFile] = useState<File | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const projectRoutes = routes.filter((r) => r.projectCode === projectCode);
  const projectDevices = devices.filter((d) => d.projectCodes.includes(projectCode));
  const options = target === "routes" ? projectRoutes.map((r) => ({ id: String(r.id), name: r.name })) : target === "devices" ? projectDevices : [];
  const toggle = (id: string) => setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const describe = (p: PushInfo) =>
    !p
      ? "ส่ง push ไม่สำเร็จ — อุปกรณ์จะได้ประกาศในรอบ sync ปกติ (ไม่เกิน ~15 นาที)"
      : !p.configured
        ? "ยังไม่ได้ตั้งค่า FCM — อุปกรณ์จะได้ประกาศในรอบ sync ปกติ (ไม่เกิน ~15 นาที)"
        : `ปลุกอุปกรณ์แล้ว ${p.sent}/${p.devices} เครื่อง${p.failed ? ` (ไม่สำเร็จ ${p.failed} — จะได้ในรอบ sync ปกติ)` : ""}`;

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const project = projects.find((p) => p.code === projectCode)?.name;
    if (target !== "project" && picked.length === 0) {
      setError(target === "routes" ? "เลือกเส้นทางอย่างน้อย 1 เส้นทาง" : "เลือกเครื่องอย่างน้อย 1 เครื่อง");
      return;
    }
    const where =
      target === "project"
        ? `ทุกอุปกรณ์ใน${project}`
        : `${options
            .filter((o) => picked.includes(o.id))
            .map((o) => o.name)
            .join(", ")} (${project})`;
    if (!confirm(`ส่ง${kindLabel} ไปที่ ${where} นาน ${durationLabel(durationMin)}?\n\n"${message}"`)) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      // อัปโหลดไฟล์แนบตรงเข้า storage ก่อน แล้วส่งประกาศพร้อมอ้างถึงไฟล์
      let media: { key: string; mime: string; bytes: number; sha256: string } | null = null;
      if (file) {
        const up = await fetch("/api/admin/emergency/media-url", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ mime: file.type, bytes: file.size }),
        });
        const u = (await up.json().catch(() => ({}))) as { key?: string; uploadUrl?: string; headers?: Record<string, string>; message?: string };
        if (!up.ok || !u.key || !u.uploadUrl) throw new Error(u.message ?? "แนบไฟล์ไม่สำเร็จ");
        const put = await fetch(u.uploadUrl, { method: "PUT", headers: u.headers, body: file });
        if (!put.ok) throw new Error("อัปโหลดไฟล์แนบไม่สำเร็จ");
        media = { key: u.key, mime: file.type, bytes: file.size, sha256: await sha256Hex(file) };
      }
      const res = await fetch("/api/admin/emergency", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          projectCode,
          kind,
          message,
          durationMin,
          routeIds: target === "routes" ? picked.map(Number) : [],
          appInstallIds: target === "devices" ? picked : [],
          media,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; push?: PushInfo; targeted?: boolean };
      if (!res.ok) setError(data.message ?? "ส่งไม่สำเร็จ");
      else {
        setResult(data.targeted ? "ส่งประกาศแล้ว · เครื่องในรถที่เลือกจะขึ้นภายใน ~1 นาที" : `ส่งประกาศแล้ว · ${describe(data.push ?? null)}`);
        setPicked([]);
        setFile(null);
        setFileInputKey((k) => k + 1);
        setMessage("");
        router.refresh();
      }
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้");
    }
    setBusy(false);
  }

  async function cancel(item: EmergencyItem) {
    if (!confirm(`ยกเลิกประกาศ "${item.message}"?`)) return;
    const res = await fetch(`/api/admin/emergency/${item.id}/cancel`, { method: "POST" });
    if (!res.ok) setError("ยกเลิกไม่สำเร็จ");
    router.refresh();
  }

  return (
    <div className="mt-6 space-y-6">
      {projects.length > 0 && (
        <form onSubmit={send} className="space-y-4 rounded-lg border border-gray-200 bg-white p-5">
          <fieldset>
            <legend className="text-sm font-medium">ประเภท</legend>
            <div className="mt-1 flex flex-wrap gap-2">
              {ANNOUNCEMENT_KINDS.map((k) => (
                <label
                  key={k}
                  className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-1.5 text-sm ${kind === k ? "border-gray-900 ring-1 ring-gray-900" : "border-gray-300"}`}
                >
                  <input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} className="sr-only" />
                  <span className="h-4 w-4 rounded-full border border-gray-300" style={{ background: styles[k].bgColor }} aria-hidden />
                  {ANNOUNCEMENT_KIND_LABELS[k]}
                </label>
              ))}
            </div>
            <p className="mt-1 text-xs text-gray-500">
              {kind === "emergency_high"
                ? "จอในรถ: ขึ้นเต็มจอ ไม่แสดงป้ายหรือโฆษณา ไม่มีปุ่มปิด จนกว่าจะหมดเวลาหรือยกเลิก อ่านออกเสียงซ้ำทุก 5 นาที"
                : isEmergencyKind(kind)
                  ? "จอในรถ: สลับกับป้ายถัดไปในกรอบเดียวกัน (โฆษณาหยุดจนประกาศหมด) อ่านออกเสียงซ้ำทุก 5 นาที"
                  : "จอในรถ: เล่นในรอบเดียวกับป้ายถัดไปและโฆษณา (ต่อจากป้ายถัดไป) ไม่อ่านออกเสียง · จอป้ายไม่แสดงประกาศทั่วไป"}
            </p>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="text-sm font-medium">โครงการ</span>
              <SearchSelect
                value={projectCode}
                onChange={(x) => {
                  setProjectCode(x);
                  setPicked([]);
                }}
                options={projects.map((p) => ({ value: p.code, label: `${p.name} (${p.code})` }))}
                className={input}
              />
            </label>
            <label className="block">
              <span className="text-sm font-medium">แสดงนาน</span>
              <SearchSelect
                value={String(durationMin)}
                onChange={(x) => setDurationMin(Number(x))}
                options={durations.map((d) => ({ value: String(d), label: durationLabel(d) }))}
                className={input}
              />
            </label>
          </div>
          <fieldset>
            <legend className="text-sm font-medium">ขึ้นที่</legend>
            <div className="mt-1 flex flex-wrap gap-4 text-sm">
              {(
                [
                  ["project", "ทุกอุปกรณ์ในโครงการ"],
                  ["routes", "เฉพาะเส้นทาง"],
                  ["devices", "เฉพาะเครื่อง"],
                ] as const
              ).map(([value, label]) => (
                <label key={value} className="flex items-center gap-1">
                  <input
                    type="radio"
                    name="target"
                    checked={target === value}
                    onChange={() => {
                      setTarget(value);
                      setPicked([]);
                    }}
                  />
                  {label}
                </label>
              ))}
            </div>
            {target !== "project" && (
              <div className="mt-2 grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
                {options.length === 0 && (
                  <p className="text-sm text-gray-500">{target === "routes" ? "โครงการนี้ยังไม่มีเส้นทาง" : "ยังไม่มีเครื่องแอปที่ลงทะเบียนในโครงการนี้"}</p>
                )}
                {options.map((o) => (
                  <label key={o.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={picked.includes(o.id)} onChange={() => toggle(o.id)} />
                    {o.name}
                  </label>
                ))}
              </div>
            )}
            {target !== "project" && <p className="mt-1 text-xs text-gray-500">ขึ้นเฉพาะจอในรถ (แอป StationAnnouncer) · จอป้ายไม่ได้ประกาศที่เลือกเส้นทาง/เครื่อง</p>}
          </fieldset>
          <label className="block">
            <span className="text-sm font-medium">ข้อความ{isEmergencyKind(kind) ? " (อ่านออกเสียงด้วย TTS)" : ""}</span>
            <textarea required maxLength={300} rows={3} value={message} onChange={(e) => setMessage(e.target.value)} className={input} />
            <span className="text-xs text-gray-500">{message.length}/300</span>
          </label>
          {message.trim() && (
            <div className="rounded-xl px-5 py-4" style={{ background: styles[kind].bgColor, color: styles[kind].textColor }} aria-label="ตัวอย่าง">
              <p className="text-sm font-semibold opacity-80">{isEmergencyKind(kind) ? "ประกาศฉุกเฉิน" : "ประกาศ"}</p>
              <p className="mt-1 text-2xl font-semibold whitespace-pre-wrap">{message}</p>
            </div>
          )}
          <label className="block">
            <span className="text-sm font-medium">แนบรูปหรือวิดีโอ (ไม่บังคับ)</span>
            <input
              key={fileInputKey}
              type="file"
              accept="image/jpeg,image/png,image/webp,video/mp4"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="mt-1 block text-sm"
            />
            <span className="text-xs text-gray-500">แสดงคู่กับข้อความบนจอในรถ · วิดีโอเล่นวนแบบไม่มีเสียง · จอป้ายแสดงเฉพาะข้อความ</span>
          </label>
          <button
            type="submit"
            disabled={busy}
            className="rounded-xl px-4 py-2 text-sm font-medium hover:opacity-90 disabled:opacity-60"
            style={{ background: styles[kind].bgColor, color: styles[kind].textColor, boxShadow: "inset 0 0 0 1px rgb(0 0 0 / 0.15)" }}
          >
            {busy ? "กำลังส่ง…" : `ส่ง${kindLabel}`}
          </button>
          {result && (
            <p role="status" className="text-sm text-emerald-700">
              {result}
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
        </form>
      )}

      <section>
        <h2 className="font-medium">ประกาศล่าสุด</h2>
        {emergencies.length === 0 ? (
          <p className="mt-2 text-sm text-gray-500">ยังไม่มีประกาศ</p>
        ) : (
          <ul className="mt-2 divide-y divide-gray-100 rounded-2xl border border-gray-100 bg-white shadow-sm">
            {emergencies.map((e) => (
              <li key={e.id} className="flex flex-wrap items-start gap-3 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className={e.active ? "font-medium" : "text-gray-500"}>
                    <KindBadge kind={e.kind} styles={styles} /> {e.message}
                  </p>
                  <p className="text-gray-500">
                    {e.projectName} · {e.target}
                    {e.mediaKind && (
                      <>
                        {" · "}
                        <a href={`/api/admin/emergency/${e.id}/media`} target="_blank" rel="noreferrer" className="text-brand hover:underline">
                          ดู{e.mediaKind === "image" ? "รูป" : "วิดีโอ"}แนบ
                        </a>
                      </>
                    )}{" "}
                    · ส่ง {fmt(e.createdAt)} · {e.cancelled ? "ยกเลิกแล้ว" : e.active ? `ถึง ${fmt(e.expiresAt)}` : "หมดเวลาแล้ว"}
                  </p>
                </div>
                {e.active && (
                  <button type="button" onClick={() => cancel(e)} className="rounded-xl border border-gray-300 px-3 py-1 hover:bg-gray-50">
                    ยกเลิก
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
