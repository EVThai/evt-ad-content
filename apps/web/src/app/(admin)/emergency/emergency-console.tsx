"use client";

// หน้าประกาศ (AD-207, AD-144, AD-149) — ฟอร์มสร้าง/แก้ไขประกาศ (ประเภท · โครงการ · ขึ้นที่ไหน · ข้อความ · ไฟล์แนบ · ส่งทันทีหรือตั้งเวลา)
// และรายการประกาศที่บันทึกไว้: แก้ไข · คัดลอกไปสร้างใหม่ · ปิด/เปิด · ลบ
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ANNOUNCEMENT_KIND_LABELS, ANNOUNCEMENT_KINDS, isEmergencyKind, type AnnouncementKind } from "@evt/ad-shared";
import type { EmergencyItem } from "@/server/routes/admin-emergency";
import { ListSearch, matchesQuery } from "../list-search";
import { SearchSelect } from "../search-select";

const input = "mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 focus:border-brand focus:ring-2 focus:ring-brand focus:outline-none";
const btn = "rounded-xl border border-gray-300 px-3 py-1 hover:bg-gray-50 disabled:opacity-60";
const fmt = (iso: string) => new Date(iso).toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "short", timeStyle: "short" });
const durationLabel = (min: number) => (min >= 60 ? `${min / 60} ชั่วโมง` : `${min} นาที`);

/** วันในสัปดาห์ตามลำดับ bit (bit0 = อาทิตย์) */
const DAYS = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];
const ALL_DAYS = 127;

/** เวลาไทยในช่อง datetime-local ("YYYY-MM-DDTHH:mm") ↔ ISO */
const toLocalInput = (ms: number) => new Date(ms + 7 * 3600e3).toISOString().slice(0, 16);
const fromLocalInput = (v: string) => new Date(`${v}:00+07:00`).toISOString();

const STATUS: Record<EmergencyItem["status"], { label: string; className: string }> = {
  active: { label: "กำลังแสดง", className: "bg-emerald-100 text-emerald-800" },
  waiting: { label: "รอเริ่ม", className: "bg-sky-100 text-sky-800" },
  off_hours: { label: "นอกวัน/เวลาที่ตั้ง", className: "bg-gray-100 text-gray-700" },
  paused: { label: "ปิดอยู่", className: "bg-amber-100 text-amber-800" },
  ended: { label: "หมดช่วงแล้ว", className: "bg-gray-100 text-gray-500" },
};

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

/** สรุปช่วงเวลาในรายการ */
function scheduleSummary(e: EmergencyItem) {
  const days = e.daysOfWeek === ALL_DAYS ? "ทุกวัน" : DAYS.filter((_, i) => e.daysOfWeek & (1 << i)).join(" ");
  const hours = e.dailyStart ? `${e.dailyStart}–${e.dailyEnd}` : "ทั้งวัน";
  return `${fmt(e.startsAt)} – ${fmt(e.expiresAt)} · ${days} · ${hours}`;
}

async function sha256Hex(file: File) {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** ค่าทั้งหมดในฟอร์ม — ใช้ทั้งสร้าง แก้ไข และคัดลอก */
type Form = {
  projectCode: string;
  kind: AnnouncementKind;
  name: string;
  message: string;
  target: Target;
  picked: string[];
  timing: "now" | "schedule";
  durationMin: number;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  dailyStart: string;
  dailyEnd: string;
  daysOfWeek: number;
};

const blankForm = (projectCode: string): Form => {
  const now = Date.now();
  return {
    projectCode,
    kind: "general",
    name: "",
    message: "",
    target: "project",
    picked: [],
    timing: "now",
    durationMin: 60,
    startsAt: toLocalInput(now),
    endsAt: toLocalInput(now + 7 * 86400e3),
    allDay: true,
    dailyStart: "07:00",
    dailyEnd: "09:00",
    daysOfWeek: ALL_DAYS,
  };
};

/** ประกาศเดิม → ค่าในฟอร์ม · คัดลอกประกาศที่หมดช่วงแล้ว = เริ่มตอนนี้ด้วยความยาวเท่าเดิม */
function formFrom(e: EmergencyItem, copy: boolean): Form {
  const start = new Date(e.startsAt).getTime();
  const end = new Date(e.expiresAt).getTime();
  const restart = copy && end <= Date.now();
  return {
    projectCode: e.projectCode,
    kind: e.kind,
    name: e.name ?? "",
    message: e.message,
    target: e.routeIds.length ? "routes" : e.appInstallIds.length ? "devices" : "project",
    picked: e.routeIds.length ? e.routeIds.map(String) : e.appInstallIds,
    timing: "schedule",
    durationMin: 60,
    startsAt: toLocalInput(restart ? Date.now() : start),
    endsAt: toLocalInput(restart ? Date.now() + (end - start) : end),
    allDay: !e.dailyStart,
    dailyStart: e.dailyStart ?? "07:00",
    dailyEnd: e.dailyEnd ?? "09:00",
    daysOfWeek: e.daysOfWeek,
  };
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
  const [form, setForm] = useState<Form>(() => blankForm(projects[0]?.code ?? ""));
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => ({ ...f, [key]: value }));
  // กำลังแก้ประกาศไหนอยู่ (null = สร้างใหม่) และไฟล์แนบเดิมของมัน
  const [editing, setEditing] = useState<EmergencyItem | null>(null);
  const [removeMedia, setRemoveMedia] = useState(false);
  // รูปหรือวิดีโอแนบ (AD-137)
  const [file, setFile] = useState<File | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");

  const kindLabel = ANNOUNCEMENT_KIND_LABELS[form.kind];
  const projectRoutes = routes.filter((r) => r.projectCode === form.projectCode);
  const projectDevices = devices.filter((d) => d.projectCodes.includes(form.projectCode));
  const options = form.target === "routes" ? projectRoutes.map((r) => ({ id: String(r.id), name: r.name })) : form.target === "devices" ? projectDevices : [];
  const toggle = (id: string) => set("picked", form.picked.includes(id) ? form.picked.filter((x) => x !== id) : [...form.picked, id]);
  const toggleDay = (i: number) => set("daysOfWeek", form.daysOfWeek ^ (1 << i));
  const shown = emergencies.filter((e) =>
    matchesQuery(query, e.name, e.message, e.projectName, e.projectCode, e.target, ANNOUNCEMENT_KIND_LABELS[e.kind], STATUS[e.status].label),
  );

  const describe = (p: PushInfo) =>
    !p
      ? "อุปกรณ์จะได้ประกาศในรอบ sync ปกติ (จอในรถ ~1 นาที)"
      : !p.configured
        ? "ยังไม่ได้ตั้งค่า FCM — จอป้ายจะได้ในรอบ sync ปกติ (ไม่เกิน ~15 นาที) · จอในรถ ~1 นาที"
        : `ปลุกอุปกรณ์แล้ว ${p.sent}/${p.devices} เครื่อง${p.failed ? ` (ไม่สำเร็จ ${p.failed} — จะได้ในรอบ sync ปกติ)` : ""}`;

  function startOver() {
    setForm(blankForm(form.projectCode));
    setEditing(null);
    setRemoveMedia(false);
    setFile(null);
    setFileInputKey((k) => k + 1);
  }

  function load(e: EmergencyItem, copy: boolean) {
    setForm(formFrom(e, copy));
    setEditing(copy ? null : e);
    setRemoveMedia(false);
    setFile(null);
    setFileInputKey((k) => k + 1);
    setResult(null);
    setError(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const project = projects.find((p) => p.code === form.projectCode)?.name;
    if (form.target !== "project" && form.picked.length === 0) {
      setError(form.target === "routes" ? "เลือกเส้นทางอย่างน้อย 1 เส้นทาง" : "เลือกเครื่องอย่างน้อย 1 เครื่อง");
      return;
    }
    if (form.timing === "schedule" && form.daysOfWeek === 0) {
      setError("เลือกวันในสัปดาห์อย่างน้อย 1 วัน");
      return;
    }
    const where =
      form.target === "project"
        ? `ทุกอุปกรณ์ใน${project}`
        : `${options
            .filter((o) => form.picked.includes(o.id))
            .map((o) => o.name)
            .join(", ")} (${project})`;
    const when = form.timing === "now" ? `ตอนนี้ นาน ${durationLabel(form.durationMin)}` : "ตามวันเวลาที่ตั้ง";
    if (!editing && !confirm(`ส่ง${kindLabel} ไปที่ ${where} ${when}?\n\n"${form.message}"`)) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      // อัปโหลดไฟล์แนบตรงเข้า storage ก่อน แล้วส่งประกาศพร้อมอ้างถึงไฟล์
      let media: { key: string; mime: string; bytes: number; sha256: string } | null | undefined = editing && !removeMedia ? undefined : null;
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
      const timing =
        form.timing === "now"
          ? { durationMin: form.durationMin }
          : {
              startsAt: fromLocalInput(form.startsAt),
              endsAt: fromLocalInput(form.endsAt),
              dailyStart: form.allDay ? null : form.dailyStart,
              dailyEnd: form.allDay ? null : form.dailyEnd,
              daysOfWeek: form.daysOfWeek,
            };
      const res = await fetch(editing ? `/api/admin/emergency/${editing.id}` : "/api/admin/emergency", {
        method: editing ? "PUT" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          projectCode: form.projectCode,
          kind: form.kind,
          name: form.name.trim() || null,
          message: form.message,
          routeIds: form.target === "routes" ? form.picked.map(Number) : [],
          appInstallIds: form.target === "devices" ? form.picked : [],
          ...timing,
          ...(media === undefined ? {} : { media }),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; push?: PushInfo; targeted?: boolean; status?: EmergencyItem["status"] };
      if (!res.ok) setError(data.message ?? "บันทึกไม่สำเร็จ");
      else {
        const state = data.status ? STATUS[data.status].label : "";
        setResult(
          `${editing ? "บันทึกการแก้ไขแล้ว" : "บันทึกประกาศแล้ว"} · ${state}${data.status === "active" ? ` · ${data.targeted ? "เครื่องในรถที่เลือกจะขึ้นภายใน ~1 นาที" : describe(data.push ?? null)}` : ""}`,
        );
        startOver();
        router.refresh();
      }
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้");
    }
    setBusy(false);
  }

  async function act(item: EmergencyItem, action: "cancel" | "resume" | "delete") {
    const label = item.name || item.message;
    if (action === "cancel" && !confirm(`ปิดประกาศ "${label}"? เปิดกลับได้ภายหลัง`)) return;
    if (action === "delete" && !confirm(`ลบประกาศ "${label}" ออกจากรายการ? ลบแล้วกู้คืนไม่ได้`)) return;
    const res = await fetch(action === "delete" ? `/api/admin/emergency/${item.id}` : `/api/admin/emergency/${item.id}/${action}`, {
      method: action === "delete" ? "DELETE" : "POST",
    });
    const data = (await res.json().catch(() => ({}))) as { message?: string };
    if (!res.ok) setError(data.message ?? "ทำรายการไม่สำเร็จ");
    if (action === "delete" && editing?.id === item.id) startOver();
    router.refresh();
  }

  return (
    <div className="mt-6 space-y-6">
      {projects.length > 0 && (
        <form onSubmit={save} className={`space-y-4 rounded-lg border bg-white p-5 ${editing ? "border-brand" : "border-gray-200"}`}>
          {editing && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-brand/10 px-3 py-2 text-sm">
              <span>
                กำลังแก้ไข: <strong>{editing.name || editing.message}</strong>
              </span>
              <button type="button" className={btn} onClick={startOver}>
                ยกเลิกแก้ไข
              </button>
            </div>
          )}
          <fieldset>
            <legend className="text-sm font-medium">ประเภท</legend>
            <div className="mt-1 flex flex-wrap gap-2">
              {ANNOUNCEMENT_KINDS.map((k) => (
                <label
                  key={k}
                  className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-1.5 text-sm ${form.kind === k ? "border-gray-900 ring-1 ring-gray-900" : "border-gray-300"}`}
                >
                  <input type="radio" name="kind" checked={form.kind === k} onChange={() => set("kind", k)} className="sr-only" />
                  <span className="h-4 w-4 rounded-full border border-gray-300" style={{ background: styles[k].bgColor }} aria-hidden />
                  {ANNOUNCEMENT_KIND_LABELS[k]}
                </label>
              ))}
            </div>
            <p className="mt-1 text-xs text-gray-500">
              {form.kind === "emergency_high"
                ? "จอในรถ: ขึ้นเต็มจอ ไม่แสดงป้ายหรือโฆษณา ไม่มีปุ่มปิด จนกว่าจะหมดเวลาหรือปิด อ่านออกเสียงซ้ำทุก 5 นาที"
                : isEmergencyKind(form.kind)
                  ? "จอในรถ: สลับกับป้ายถัดไปในกรอบเดียวกัน (โฆษณาหยุดจนประกาศหมด) อ่านออกเสียงซ้ำทุก 5 นาที"
                  : "จอในรถ: เล่นในรอบเดียวกับป้ายถัดไปและโฆษณา (ต่อจากป้ายถัดไป) ไม่อ่านออกเสียง · จอป้ายไม่แสดงประกาศทั่วไป"}
            </p>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="text-sm font-medium">ชื่อประกาศ (ไม่บังคับ)</span>
              <input value={form.name} maxLength={100} onChange={(e) => set("name", e.target.value)} placeholder="เช่น แจ้งปิดถนนช่วงเช้า" className={input} />
            </label>
            <label className="block">
              <span className="text-sm font-medium">โครงการ</span>
              <SearchSelect
                value={form.projectCode}
                onChange={(x) => setForm((f) => ({ ...f, projectCode: x, picked: [] }))}
                options={projects.map((p) => ({ value: p.code, label: `${p.name} (${p.code})` }))}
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
                  <input type="radio" name="target" checked={form.target === value} onChange={() => setForm((f) => ({ ...f, target: value, picked: [] }))} />
                  {label}
                </label>
              ))}
            </div>
            {form.target !== "project" && (
              <div className="mt-2 grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
                {options.length === 0 && (
                  <p className="text-sm text-gray-500">{form.target === "routes" ? "โครงการนี้ยังไม่มีเส้นทาง" : "ยังไม่มีเครื่องแอปที่ลงทะเบียนในโครงการนี้"}</p>
                )}
                {options.map((o) => (
                  <label key={o.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={form.picked.includes(o.id)} onChange={() => toggle(o.id)} />
                    {o.name}
                  </label>
                ))}
              </div>
            )}
            {form.target !== "project" && <p className="mt-1 text-xs text-gray-500">ขึ้นเฉพาะจอในรถ (แอป StationAnnouncer) · จอป้ายไม่ได้ประกาศที่เลือกเส้นทาง/เครื่อง</p>}
          </fieldset>
          <label className="block">
            <span className="text-sm font-medium">ข้อความ{isEmergencyKind(form.kind) ? " (อ่านออกเสียงด้วย TTS)" : ""}</span>
            <textarea required maxLength={300} rows={3} value={form.message} onChange={(e) => set("message", e.target.value)} className={input} />
            <span className="text-xs text-gray-500">{form.message.length}/300</span>
          </label>
          {form.message.trim() && (
            <div className="rounded-xl px-5 py-4" style={{ background: styles[form.kind].bgColor, color: styles[form.kind].textColor }} aria-label="ตัวอย่าง">
              <p className="text-sm font-semibold opacity-80">{isEmergencyKind(form.kind) ? "ประกาศฉุกเฉิน" : "ประกาศ"}</p>
              <p className="mt-1 text-2xl font-semibold whitespace-pre-wrap">{form.message}</p>
            </div>
          )}

          <fieldset className="rounded-xl border border-gray-200 p-4">
            <legend className="px-1 text-sm font-medium">วันเวลา</legend>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-1">
                <input type="radio" name="timing" checked={form.timing === "now"} onChange={() => set("timing", "now")} />
                ส่งตอนนี้
              </label>
              <label className="flex items-center gap-1">
                <input type="radio" name="timing" checked={form.timing === "schedule"} onChange={() => set("timing", "schedule")} />
                ตั้งช่วงวันเวลา
              </label>
            </div>
            {form.timing === "now" ? (
              <label className="mt-3 block max-w-xs">
                <span className="text-sm">แสดงนาน</span>
                <SearchSelect
                  value={String(form.durationMin)}
                  onChange={(x) => set("durationMin", Number(x))}
                  options={durations.map((d) => ({ value: String(d), label: durationLabel(d) }))}
                  className={input}
                />
              </label>
            ) : (
              <div className="mt-3 space-y-3">
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block">
                    <span className="text-sm">เริ่ม</span>
                    <input type="datetime-local" required value={form.startsAt} onChange={(e) => set("startsAt", e.target.value)} className={input} />
                  </label>
                  <label className="block">
                    <span className="text-sm">สิ้นสุด</span>
                    <input
                      type="datetime-local"
                      required
                      value={form.endsAt}
                      min={form.startsAt}
                      onChange={(e) => set("endsAt", e.target.value)}
                      className={input}
                    />
                  </label>
                </div>
                <div>
                  <span className="text-sm">วัน</span>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {DAYS.map((d, i) => (
                      <button
                        key={d}
                        type="button"
                        aria-pressed={!!(form.daysOfWeek & (1 << i))}
                        onClick={() => toggleDay(i)}
                        className={`h-9 w-10 rounded-lg border text-sm ${form.daysOfWeek & (1 << i) ? "border-brand bg-brand text-white" : "border-gray-300 text-gray-600 hover:bg-gray-50"}`}
                      >
                        {d}
                      </button>
                    ))}
                    <button type="button" className="ml-2 text-xs text-gray-500 hover:underline" onClick={() => set("daysOfWeek", ALL_DAYS)}>
                      ทุกวัน
                    </button>
                    <button type="button" className="text-xs text-gray-500 hover:underline" onClick={() => set("daysOfWeek", 0b0111110)}>
                      จ–ศ
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-sm">
                  <label className="flex items-center gap-1">
                    <input type="radio" name="hours" checked={form.allDay} onChange={() => set("allDay", true)} />
                    ทั้งวัน
                  </label>
                  <label className="flex items-center gap-1">
                    <input type="radio" name="hours" checked={!form.allDay} onChange={() => set("allDay", false)} />
                    เฉพาะเวลา
                  </label>
                  {!form.allDay && (
                    <span className="flex items-center gap-2">
                      <input
                        type="time"
                        required
                        value={form.dailyStart}
                        onChange={(e) => set("dailyStart", e.target.value)}
                        className="rounded-xl border border-gray-300 px-2 py-1"
                      />
                      ถึง
                      <input
                        type="time"
                        required
                        value={form.dailyEnd}
                        onChange={(e) => set("dailyEnd", e.target.value)}
                        className="rounded-xl border border-gray-300 px-2 py-1"
                      />
                    </span>
                  )}
                </div>
                <p className="text-xs text-gray-500">เวลาประเทศไทย · ช่วงเวลาในวันต้องไม่ข้ามเที่ยงคืน</p>
              </div>
            )}
          </fieldset>

          <div className="block">
            <span className="text-sm font-medium">แนบรูปหรือวิดีโอ (ไม่บังคับ)</span>
            {editing?.mediaKind && !removeMedia && !file && (
              <p className="mt-1 text-sm">
                มี{editing.mediaKind === "image" ? "รูป" : "วิดีโอ"}แนบอยู่แล้ว ·{" "}
                <a href={`/api/admin/emergency/${editing.id}/media`} target="_blank" rel="noreferrer" className="text-brand hover:underline">
                  ดู
                </a>{" "}
                ·{" "}
                <button type="button" className="text-red-700 hover:underline" onClick={() => setRemoveMedia(true)}>
                  เอาออก
                </button>{" "}
                · เลือกไฟล์ใหม่เพื่อแทนที่
              </p>
            )}
            <input
              key={fileInputKey}
              type="file"
              accept="image/jpeg,image/png,image/webp,video/mp4"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="mt-1 block text-sm"
              aria-label="แนบรูปหรือวิดีโอ"
            />
            <span className="text-xs text-gray-500">แสดงคู่กับข้อความบนจอในรถ · วิดีโอเล่นวนแบบไม่มีเสียง · จอป้ายแสดงเฉพาะข้อความ</span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl px-4 py-2 text-sm font-medium hover:opacity-90 disabled:opacity-60"
              style={{ background: styles[form.kind].bgColor, color: styles[form.kind].textColor, boxShadow: "inset 0 0 0 1px rgb(0 0 0 / 0.15)" }}
            >
              {busy ? "กำลังบันทึก…" : editing ? "บันทึกการแก้ไข" : form.timing === "now" ? `ส่ง${kindLabel}` : "บันทึกประกาศตั้งเวลา"}
            </button>
            {!editing && (form.message || form.name) && (
              <button type="button" className={btn} onClick={startOver}>
                ล้างฟอร์ม
              </button>
            )}
          </div>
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

      <section className="space-y-3">
        <h2 className="font-medium">ประกาศที่บันทึกไว้</h2>
        {emergencies.length > 0 && (
          <ListSearch
            value={query}
            onChange={setQuery}
            placeholder="ค้นหาชื่อ ข้อความ โครงการ หรือสถานะ"
            shown={shown.length}
            total={emergencies.length}
            unit="ประกาศ"
          />
        )}
        {emergencies.length === 0 ? (
          <p className="text-sm text-gray-500">ยังไม่มีประกาศ</p>
        ) : shown.length === 0 ? (
          <p className="text-sm text-gray-500">ไม่พบประกาศที่ตรงกับ &quot;{query.trim()}&quot;</p>
        ) : (
          <ul className="divide-y divide-gray-100 rounded-2xl border border-gray-100 bg-white shadow-sm">
            {shown.map((e) => (
              <li key={e.id} className={`flex flex-wrap items-start gap-3 px-4 py-3 text-sm ${editing?.id === e.id ? "bg-brand/5" : ""}`}>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <KindBadge kind={e.kind} styles={styles} />
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS[e.status].className}`}>{STATUS[e.status].label}</span>
                    {e.name && <span className="font-medium">{e.name}</span>}
                  </div>
                  <p className={e.status === "ended" ? "text-gray-500" : ""}>{e.message}</p>
                  <p className="text-gray-500">
                    {e.projectName} · {e.target}
                    {e.mediaKind && (
                      <>
                        {" · "}
                        <a href={`/api/admin/emergency/${e.id}/media`} target="_blank" rel="noreferrer" className="text-brand hover:underline">
                          ดู{e.mediaKind === "image" ? "รูป" : "วิดีโอ"}แนบ
                        </a>
                      </>
                    )}
                  </p>
                  <p className="text-xs text-gray-500">{scheduleSummary(e)}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={btn} onClick={() => load(e, false)}>
                    แก้ไข
                  </button>
                  <button type="button" className={btn} onClick={() => load(e, true)}>
                    คัดลอก
                  </button>
                  {e.status !== "ended" &&
                    (e.cancelled ? (
                      <button type="button" className={btn} onClick={() => act(e, "resume")}>
                        เปิด
                      </button>
                    ) : (
                      <button type="button" className={`${btn} text-amber-800`} onClick={() => act(e, "cancel")}>
                        ปิด
                      </button>
                    ))}
                  <button type="button" className={`${btn} text-red-700`} onClick={() => act(e, "delete")}>
                    ลบ
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
