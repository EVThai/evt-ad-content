"use client";

// เครื่องที่ติดตั้งแอป StationAnnouncer (AD-127, AD-134) — ตารางหนึ่งเครื่องต่อแถว (AD-162) · ตั้งชื่อ · กำหนดโครงการและเส้นทางที่แอปเปิดให้ (คนขับเปลี่ยนเองได้ AD-142 แล้วค่าที่นี่เปลี่ยนตาม AD-148) · สั่งอัพเดตโฆษณา · ปิดใช้
// แอปถามคำสั่งทุก ~1 นาทีขณะเปิดอยู่ ประกาศฉุกเฉินของโครงการไปถึงเครื่องทางเดียวกัน
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { APP_SILENT_HOURS } from "@evt/ad-shared";
import type { AppInstallItem } from "@/server/routes/admin-app-installs";
import { isOutdated, type LatestRelease } from "@/server/app-version";
import { SearchSelect } from "../search-select";
import { BatteryChartDialog } from "./battery-chart";

type ProjectOption = { code: string; name: string };
type RouteOption = { id: number; projectCode: string; name: string };

const btn = "whitespace-nowrap rounded-xl border border-gray-300 px-3 py-1 hover:bg-gray-50 disabled:opacity-60";
const field = "rounded-xl border border-gray-300 bg-white px-2 py-1 focus:border-brand focus:ring-2 focus:ring-brand focus:outline-none";
const fmt = (iso: string) => new Date(iso).toLocaleString("th-TH", { timeZone: "Asia/Bangkok" });

async function send(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: body ? { "content-type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { message?: string }).message ?? "บันทึกไม่สำเร็จ");
  return res.json().catch(() => ({}));
}

type Filters = { version: string; name: string; vehicle: string; project: string; route: string };
const NO_FILTER: Filters = { version: "", name: "", vehicle: "", project: "", route: "" };
const norm = (v: string | null | undefined) => (v ?? "").toLowerCase().replace(/\s+/g, "");

/** กรองเครื่อง (AD-163): ชื่อ = ชื่อที่ตั้ง/รุ่นเครื่อง · ข้อมูลรถ = ทะเบียน/Chassis (ไม่สนช่องว่าง/ตัวพิมพ์) · โครงการ/เส้นทาง = ที่เปิดอยู่หรือที่กำหนดจากเว็บ */
export function filterInstalls(installs: AppInstallItem[], f: Filters) {
  const name = norm(f.name);
  const vehicle = norm(f.vehicle);
  return installs.filter(
    (i) =>
      (!f.version || (i.appVersion ?? "") === f.version) &&
      (!name || norm(i.label).includes(name) || norm(i.model).includes(name)) &&
      (!vehicle || norm(i.plateNumber).includes(vehicle) || norm(i.chassisNumber).includes(vehicle)) &&
      (!f.project || i.projectCode === f.project || i.assignedProjectCode === f.project) &&
      (!f.route || String(i.currentRouteId) === f.route || String(i.assignedRouteId) === f.route),
  );
}

// ─── จัดเรียง (AD-166) ───
export const SORT_KEYS = {
  lastSeen: "ติดต่อล่าสุด",
  name: "ชื่อเครื่อง",
  plate: "เลขทะเบียน",
  version: "เวอร์ชันแอป",
  status: "สถานะ",
  battery: "แบตเตอรี่",
  project: "โครงการ",
  route: "เส้นทาง",
} as const;
export type SortKey = keyof typeof SORT_KEYS;
export type Sort = { key: SortKey; dir: "asc" | "desc" };
const DEFAULT_SORT: Sort = { key: "lastSeen", dir: "desc" };
// ล่าสุดก่อน = เรียงจากมากไปน้อย · อื่นๆ เริ่มจาก ก→ฮ / น้อย→มาก
const firstDir = (k: SortKey): Sort["dir"] => (k === "lastSeen" ? "desc" : "asc");
const statusRank = (i: AppInstallItem) => (i.disabled ? 3 : i.silent ? 2 : i.outOfService ? 1 : 0);

/**
 * เรียงเครื่อง: ค่าว่าง (ยังไม่ตั้งชื่อ/ไม่มีทะเบียน/ไม่กำหนด) อยู่ท้ายเสมอไม่ว่าเรียงทางไหน · ข้อความเทียบแบบไทย · เวอร์ชันเทียบแบบตัวเลข (1.0.10 > 1.0.9)
 * โครงการ/เส้นทาง = ที่กำหนดจากเว็บ ถ้าไม่มีใช้ที่เครื่องเปิดอยู่ · ค่าเท่ากันเรียงตามติดต่อล่าสุด
 */
export function sortInstalls(installs: AppInstallItem[], s: Sort, routeName: Map<number, string> = new Map(), projectName: Map<string, string> = new Map()) {
  const value = (i: AppInstallItem): string | number | null => {
    switch (s.key) {
      case "lastSeen":
        return Date.parse(i.lastSeenAt);
      case "name":
        return i.label ?? null;
      case "plate":
        return i.plateNumber ?? null;
      case "version":
        return i.appVersion ?? null;
      case "status":
        return statusRank(i);
      case "battery":
        return i.batteryPct;
      case "project": {
        const code = i.assignedProjectCode ?? i.projectCode;
        return code ? (projectName.get(code) ?? code) : null;
      }
      case "route": {
        const id = i.assignedRouteId ?? i.currentRouteId;
        return id == null ? null : (routeName.get(id) ?? `เส้นทาง ${id}`);
      }
    }
  };
  const sign = s.dir === "asc" ? 1 : -1;
  return [...installs].sort((a, b) => {
    const va = value(a);
    const vb = value(b);
    if (va === null || vb === null) return va === vb ? Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt) : va === null ? 1 : -1;
    const c = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb), "th", { numeric: true, sensitivity: "base" });
    return c !== 0 ? c * sign : Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt);
  });
}

function SortHeader({ k, sort, onSort, children, className = "" }: { k: SortKey; sort: Sort; onSort: (k: SortKey) => void; children: React.ReactNode; className?: string }) {
  const active = sort.key === k;
  return (
    <th className={`px-3 py-2 font-medium ${className}`} aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      <button type="button" onClick={() => onSort(k)} className={`inline-flex items-center gap-1 hover:text-gray-900 ${active ? "text-gray-900" : ""}`}>
        {children}
        <span aria-hidden className={active ? "" : "text-gray-300"}>
          {active ? (sort.dir === "asc" ? "▲" : "▼") : "↕"}
        </span>
      </button>
    </th>
  );
}

export function AppInstalls({
  installs,
  projects,
  routes,
  latest = null,
}: {
  installs: AppInstallItem[];
  projects: ProjectOption[];
  routes: RouteOption[];
  latest?: LatestRelease;
}) {
  const router = useRouter();
  const [notice, setNotice] = useState<string | null>(null);
  const [filters, setFilters] = useState<Filters>(NO_FILTER);
  const [sort, setSort] = useState<Sort>(DEFAULT_SORT);
  const [editing, setEditing] = useState<AppInstallItem | null>(null);
  const silent = installs.filter((i) => i.silent && !i.disabled).length;
  const lowBattery = installs.filter(batteryLow).length;
  const outdated = installs.filter((i) => i.registered && !i.disabled && isOutdated(i, latest)).length;

  async function updateAll() {
    if (!latest || !confirm(`สั่งเครื่องที่ยังไม่ใช่ ${latest.versionName} (${outdated} เครื่อง) ให้เช็กและติดตั้งเวอร์ชันใหม่ตอนนี้?`)) return;
    try {
      const r = (await send("/api/admin/app-installs/update-app", "POST")) as { count?: number };
      setNotice(`สั่งอัปเดตแอปแล้ว ${r.count ?? 0} เครื่อง — เครื่องที่เปิดแอปอยู่จะเช็กภายใน ~1 นาที`);
      router.refresh();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "สั่งไม่สำเร็จ");
    }
  }
  const routeName = new Map(routes.map((r) => [r.id, r.name]));
  const projectName = new Map(projects.map((p) => [p.code, p.name]));
  const shown = sortInstalls(filterInstalls(installs, filters), sort, routeName, projectName);
  const onSort = (k: SortKey) => setSort((s) => (s.key === k ? { key: k, dir: s.dir === "asc" ? "desc" : "asc" } : { key: k, dir: firstDir(k) }));
  const filtered = JSON.stringify(filters) !== JSON.stringify(NO_FILTER);
  const versions = [...new Set(installs.map((i) => i.appVersion ?? ""))].sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  const setFilter = (k: keyof Filters) => (v: string) => setFilters((f) => ({ ...f, [k]: v, ...(k === "project" ? { route: "" } : {}) }));

  async function refreshAll() {
    if (!confirm("สั่งทุกเครื่องให้อัพเดตโฆษณาตอนนี้?")) return;
    try {
      const r = (await send("/api/admin/app-installs/refresh-ads", "POST")) as {
        count?: number;
      };
      setNotice(`สั่งแล้ว ${r.count ?? 0} เครื่อง — เครื่องที่เปิดแอปอยู่จะอัพเดตภายใน ~1 นาที`);
      router.refresh();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "สั่งไม่สำเร็จ");
    }
  }

  return (
    <section className="mt-6 rounded-2xl border border-gray-100 bg-white p-5 text-sm shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-medium">เครื่องที่ติดตั้งแอป StationAnnouncer</h2>
        <div className="flex flex-wrap gap-2">
          {outdated > 0 && latest && (
            <button type="button" className={btn} onClick={updateAll}>
              สั่งอัปเดตแอปเป็น {latest.versionName} ({outdated} เครื่อง)
            </button>
          )}
          {installs.some((i) => i.registered && !i.disabled) && (
            <button type="button" className={btn} onClick={refreshAll}>
              สั่งอัพเดตโฆษณาทุกเครื่อง
            </button>
          )}
        </div>
      </div>
      <p className="mt-1 text-gray-500">
        แอปลงทะเบียนเองตอนเปิดครั้งแรกและถามคำสั่งทุก ~1 นาทีขณะเปิดอยู่ · กำหนดโครงการ/เส้นทาง = แอปเปิดเส้นทางนั้นให้ตอนเปิดแอปและทุกครั้งที่เปลี่ยนที่นี่ (คนขับเลือกเองในแอปได้ — ค่าที่นี่เปลี่ยนตาม ใครเปลี่ยนล่าสุดได้)
        · ประกาศของโครงการขึ้นบนจอในรถ (ฉุกเฉินมีเสียง) · ไม่ได้ติดต่อเกิน {APP_SILENT_HOURS} ชม. = เงียบ
      </p>
      {(silent > 0 || lowBattery > 0 || outdated > 0) && (
        <p className="mt-2 flex flex-wrap gap-x-4">
          {silent > 0 && <span className="text-amber-700">เงียบ {silent} เครื่อง</span>}
          {outdated > 0 && latest && (
            <span className="text-amber-700">
              ยังไม่ได้แอป {latest.versionName} {outdated} เครื่อง
            </span>
          )}
          {lowBattery > 0 && (
            <span className="text-red-700">
              แบตต่ำกว่า {BATTERY_LOW_PCT}% และไม่ได้ชาร์จ {lowBattery} เครื่อง
            </span>
          )}
        </p>
      )}
      {notice && (
        <p role="status" className="mt-2 text-brand">
          {notice}
        </p>
      )}
      {installs.length > 0 && (
        <div role="search" aria-label="กรองเครื่อง" className="mt-3 grid gap-2 rounded-xl bg-gray-50 p-3 sm:grid-cols-2 lg:grid-cols-6">
          <label className="block">
            <span className="text-xs text-gray-500">ชื่อเครื่อง</span>
            <input value={filters.name} onChange={(e) => setFilter("name")(e.target.value)} placeholder="ชื่อ หรือรุ่นเครื่อง" className={`${field} mt-0.5 w-full`} />
          </label>
          <label className="block">
            <span className="text-xs text-gray-500">ข้อมูลรถ</span>
            <input value={filters.vehicle} onChange={(e) => setFilter("vehicle")(e.target.value)} placeholder="ทะเบียน หรือ Chassis" className={`${field} mt-0.5 w-full`} />
          </label>
          <label className="block">
            <span className="text-xs text-gray-500">เวอร์ชันแอป</span>
            <SearchSelect
              aria-label="กรองเวอร์ชันแอป"
              value={filters.version}
              onChange={setFilter("version")}
              emptyLabel="ทุกเวอร์ชัน"
              options={versions.filter(Boolean).map((v) => ({ value: v, label: v }))}
              className={`${field} mt-0.5 w-full`}
            />
          </label>
          <label className="block">
            <span className="text-xs text-gray-500">โครงการ</span>
            <SearchSelect
              aria-label="กรองโครงการ"
              value={filters.project}
              onChange={setFilter("project")}
              emptyLabel="ทุกโครงการ"
              options={projects.map((p) => ({ value: p.code, label: `${p.name} (${p.code})` }))}
              className={`${field} mt-0.5 w-full`}
            />
          </label>
          <label className="block">
            <span className="text-xs text-gray-500">เส้นทาง</span>
            <SearchSelect
              aria-label="กรองเส้นทาง"
              value={filters.route}
              onChange={setFilter("route")}
              emptyLabel="ทุกเส้นทาง"
              options={routes
                .filter((r) => !filters.project || r.projectCode === filters.project)
                .map((r) => ({ value: String(r.id), label: filters.project ? r.name : `${r.name} (${r.projectCode})` }))}
              className={`${field} mt-0.5 w-full`}
            />
          </label>
          <div className="flex items-end gap-1">
            <label className="block min-w-0 flex-1">
              <span className="text-xs text-gray-500">เรียงตาม</span>
              <select
                aria-label="เรียงตาม"
                value={sort.key}
                onChange={(e) => setSort({ key: e.target.value as SortKey, dir: firstDir(e.target.value as SortKey) })}
                className={`${field} mt-0.5 w-full`}
              >
                {(Object.keys(SORT_KEYS) as SortKey[]).map((k) => (
                  <option key={k} value={k}>
                    {SORT_KEYS[k]}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className={`${btn} px-2`}
              onClick={() => setSort((s) => ({ ...s, dir: s.dir === "asc" ? "desc" : "asc" }))}
              aria-label={sort.dir === "asc" ? "เรียงจากน้อยไปมาก — กดเพื่อกลับด้าน" : "เรียงจากมากไปน้อย — กดเพื่อกลับด้าน"}
              title="กลับด้าน"
            >
              {sort.dir === "asc" ? "▲" : "▼"}
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500 sm:col-span-2 lg:col-span-6">
            <span aria-live="polite">
              แสดง {shown.length} จาก {installs.length} เครื่อง
            </span>
            {filtered && (
              <button type="button" className={btn} onClick={() => setFilters(NO_FILTER)}>
                ล้างตัวกรอง
              </button>
            )}
          </div>
        </div>
      )}
      {installs.length === 0 ? (
        <p className="mt-3 text-gray-400">ยังไม่มีเครื่อง — ติดตั้งแอปแล้วเปิดครั้งแรก เครื่องจะขึ้นที่นี่เอง</p>
      ) : shown.length === 0 ? (
        <p className="mt-3 text-gray-400">ไม่มีเครื่องที่ตรงกับตัวกรอง</p>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-xl border border-gray-100">
          <table className="w-full min-w-[980px] text-left">
            <thead className="border-b border-gray-200 bg-gray-50 text-xs text-gray-600">
              <tr>
                <SortHeader k="name" sort={sort} onSort={onSort}>
                  เครื่อง
                </SortHeader>
                <SortHeader k="plate" sort={sort} onSort={onSort}>
                  ข้อมูลรถ
                </SortHeader>
                <SortHeader k="lastSeen" sort={sort} onSort={onSort}>
                  สถานะล่าสุด
                </SortHeader>
                <SortHeader k="project" sort={sort} onSort={onSort}>
                  กำหนดจากเว็บ
                </SortHeader>
                <th className="px-3 py-2 text-right font-medium">จัดการ</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((i) => (
                <InstallRow key={i.id} install={i} projects={projects} routes={routes} routeName={routeName} latest={latest} onEdit={() => setEditing(i)} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && <EditDialog install={editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

/** แก้ชื่อเครื่อง + ข้อมูลรถ (AD-163) — เลขทะเบียนมาจากแอปเท่านั้น (AD-160) จึงแสดงอย่างเดียว */
function EditDialog({ install: i, onClose }: { install: AppInstallItem; onClose: () => void }) {
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  const [label, setLabel] = useState(i.label ?? "");
  const [chassis, setChassis] = useState(i.chassisNumber ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const body: Record<string, string> = {};
    if (label.trim() !== (i.label ?? "")) body.label = label;
    if (chassis.trim() !== (i.chassisNumber ?? "")) body.chassisNumber = chassis;
    if (!Object.keys(body).length) return onClose();
    setBusy(true);
    setError(null);
    try {
      await send(`/api/admin/app-installs/${i.id}`, "PATCH", body);
      router.refresh();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "บันทึกไม่สำเร็จ");
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby="edit-install-title"
      onClose={onClose}
      onClick={(e) => e.target === ref.current && !busy && ref.current?.close()}
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-2xl p-0 shadow-xl backdrop:bg-black/40"
    >
      <form onSubmit={save} className="space-y-4 p-5 text-sm">
        <div>
          <h3 id="edit-install-title" className="text-base font-medium">
            แก้ไขเครื่อง
          </h3>
          <p className="mt-0.5 text-xs text-gray-500">
            {i.model ?? "รุ่นไม่ทราบ"} · แอป {i.appVersion ?? "?"}
          </p>
        </div>
        <label className="block">
          <span className="font-medium">ชื่อเครื่อง</span>
          <input
            autoFocus
            value={label}
            maxLength={100}
            placeholder="เช่น รถ 12 สาย 1"
            onChange={(e) => setLabel(e.target.value)}
            className={`${field} mt-1 w-full px-3 py-2`}
          />
        </label>
        <fieldset className="space-y-3 rounded-xl border border-gray-200 p-3">
          <legend className="px-1 font-medium">ข้อมูลรถ</legend>
          <div>
            <span className="text-xs text-gray-500">เลขทะเบียน (คนขับกรอกในแอป แก้ที่เว็บไม่ได้)</span>
            <p className="mt-0.5 font-medium" data-testid="dialog-plate">
              {i.plateNumber ?? <span className="font-normal text-gray-400">ยังไม่ได้กรอกในแอป</span>}
            </p>
          </div>
          <label className="block">
            <span className="text-xs text-gray-500">เลข Chassis</span>
            <input
              value={chassis}
              maxLength={30}
              placeholder="เลขตัวถัง"
              onChange={(e) => setChassis(e.target.value.toUpperCase())}
              className={`${field} mt-1 w-full px-3 py-2 font-mono`}
            />
          </label>
        </fieldset>
        {error && (
          <p role="alert" className="text-red-600">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className={btn} disabled={busy} onClick={() => ref.current?.close()}>
            ยกเลิก
          </button>
          <button type="submit" disabled={busy} className="whitespace-nowrap rounded-xl bg-brand px-4 py-1.5 font-medium text-white hover:bg-brand-dark disabled:opacity-60">
            {busy ? "กำลังบันทึก…" : "บันทึก"}
          </button>
        </div>
      </form>
    </dialog>
  );
}

/**
 * สถานะอัปเดตแอป (AD-169): ยังไม่ใช่เวอร์ชันล่าสุด → บอกว่าค้างที่ไหน
 * ดาวน์โหลดแล้วรอกด = คนขับแตะจอนำทางแล้วกด "ติดตั้งเวอร์ชันใหม่" · ติดตั้งไม่สำเร็จ = ข้อความจาก Android · Device Owner = ติดตั้งเงียบได้เสมอ
 */
function UpdateStatus({ install: i, latest }: { install: AppInstallItem; latest: LatestRelease }) {
  if (!latest || !isOutdated(i, latest)) return i.deviceOwner ? <div className="mt-1 text-xs text-gray-400">Device Owner</div> : null;
  const waiting = i.updateReadyCode !== null && i.updateReadyCode >= latest.versionCode;
  return (
    <div className="mt-1 max-w-48 space-y-0.5 text-xs" data-testid="update-status">
      <div className="font-medium text-amber-700">มีเวอร์ชันใหม่ {latest.versionName}</div>
      {i.updateError ? (
        <div className="text-red-700">ติดตั้งไม่สำเร็จ: {i.updateError}</div>
      ) : waiting ? (
        <div className="text-amber-700">ดาวน์โหลดแล้ว รอคนขับกดติดตั้ง (แตะจอนำทาง)</div>
      ) : i.appVersionCode === null ? (
        <div className="text-gray-500">แอปเวอร์ชันนี้ต้องกดติดตั้งที่เครื่อง (ออกจากจอนำทาง → แถบ "มีแอปเวอร์ชันใหม่")</div>
      ) : null}
      {i.deviceOwner && <div className="text-gray-400">Device Owner</div>}
    </div>
  );
}

/** แบตต่ำ = ต่ำกว่านี้และไม่ได้ชาร์จ (AD-168) */
export const BATTERY_LOW_PCT = 20;
export const batteryLow = (i: AppInstallItem) => !i.disabled && i.batteryPct !== null && i.batteryPct < BATTERY_LOW_PCT && i.batteryCharging !== true;

/** แบตเตอรี่โทรศัพท์ล่าสุด (AD-168): แถบ + % + ⚡ ถ้ากำลังชาร์จ · ต่ำและไม่ชาร์จ = แดง · แอปเก่าที่ยังไม่ส่ง = ไม่แสดง */
function Battery({ install: i, onOpen }: { install: AppInstallItem; onOpen: () => void }) {
  if (i.batteryPct === null) return null;
  const low = batteryLow(i);
  const fill = low ? "bg-red-500" : i.batteryPct < 50 ? "bg-amber-400" : "bg-emerald-500";
  const label = `แบตเตอรี่ ${i.batteryPct}%${i.batteryCharging ? " กำลังชาร์จ" : ""}${low ? " (ต่ำ)" : ""}`;
  // กดเพื่อดูกราฟการใช้แบต
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={onOpen}
      title={`${i.batteryAt ? `${label} · ณ ${fmt(i.batteryAt)}` : label} · กดเพื่อดูกราฟ`}
      className="-mx-1 mt-0.5 block rounded-md px-1 py-0.5 hover:bg-gray-100 focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none"
    >
      <span
        className={`flex items-center gap-1.5 text-xs ${low ? "font-medium text-red-700" : "text-gray-600"}`}
        data-testid="battery"
        aria-label={label}
      >
        <span aria-hidden className="relative inline-block h-2.5 w-6 rounded-[3px] border border-gray-400 p-px">
          <span className={`block h-full rounded-[1px] ${fill}`} style={{ width: `${Math.max(i.batteryPct, 4)}%` }} />
          <span className="absolute top-1/2 -right-[3px] h-1 w-[2px] -translate-y-1/2 rounded-r-sm bg-gray-400" />
        </span>
        <span aria-hidden>
          {i.batteryPct}%{i.batteryCharging ? " ⚡" : ""}
        </span>
      </span>
    </button>
  );
}

/** ตำแหน่งล่าสุด (AD-175): พิกัด + ความแม่นยำ + เวลา · เปิดแผนที่ (แท็บใหม่ ผู้ใช้กดเอง) · CSV พิกัด 24 ชม. / 7 วัน */
function Location({ install: i }: { install: AppInstallItem }) {
  if (i.locationLat === null || i.locationLng === null) return null;
  const ll = `${i.locationLat.toFixed(5)}, ${i.locationLng.toFixed(5)}`;
  const link = "underline decoration-gray-300 underline-offset-2 hover:text-gray-900 hover:decoration-gray-700";
  return (
    <div className="mt-1 text-xs text-gray-600" data-testid="location">
      <div className="tabular-nums" title={i.locationAt ? `ณ ${fmt(i.locationAt)}` : undefined}>
        ตำแหน่ง {ll}
        {i.locationAccuracyM !== null && <span className="whitespace-nowrap text-gray-400"> ±{Math.round(i.locationAccuracyM)} ม.</span>}
      </div>
      <div className="flex flex-wrap gap-x-2">
        {i.locationAt && <span className="text-gray-400">{fmt(i.locationAt)}</span>}
        <a className={link} href={`https://www.google.com/maps/search/?api=1&query=${i.locationLat},${i.locationLng}`} target="_blank" rel="noopener noreferrer">
          แผนที่
        </a>
        <a className={link} href={`/api/admin/app-installs/${i.id}/locations.csv?days=1`}>
          CSV 24 ชม.
        </a>
        <a className={link} href={`/api/admin/app-installs/${i.id}/locations.csv?days=7`}>
          7 วัน
        </a>
      </div>
    </div>
  );
}

function InstallRow({
  install: i,
  projects,
  routes,
  routeName,
  latest,
  onEdit,
}: {
  install: AppInstallItem;
  projects: ProjectOption[];
  routes: RouteOption[];
  routeName: Map<number, string>;
  latest: LatestRelease;
  onEdit: () => void;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [chart, setChart] = useState(false);
  const base = `/api/admin/app-installs/${i.id}`;

  async function run(method: string, url: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      await send(url, method, body);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "บันทึกไม่สำเร็จ");
    }
    setBusy(false);
  }

  const del = (
    <button
      type="button"
      className={`${btn} text-red-700`}
      disabled={busy}
      onClick={() =>
        confirm(
          'ลบเครื่องนี้ออกจากรายการ?\n\nถ้าแอปบนเครื่องยังเปิดอยู่ จะลงทะเบียนกลับมาเป็นเครื่องใหม่ภายใน ~1 นาที (ชื่อ/โครงการที่กำหนดไว้จะหาย) — ถ้าไม่ต้องการให้กลับมา ใช้ "ปิดใช้" แทน',
        ) && run("DELETE", base)
      }
    >
      ลบ
    </button>
  );
  const projectRoutes = routes.filter((r) => r.projectCode === i.assignedProjectCode);
  const status = i.disabled
    ? { text: "ปิดใช้", tone: "bg-gray-100 text-gray-600" }
    : i.outOfService
      ? { text: "งดให้บริการ", tone: "bg-red-100 text-red-800" }
      : i.silent
        ? { text: "เงียบ", tone: "bg-amber-100 text-amber-800" }
        : { text: "ใช้งานอยู่", tone: "bg-emerald-100 text-emerald-800" };
  const cell = "px-3 py-3 align-top";
  return (
    <>
      <tr className={`border-b border-gray-100 last:border-0 ${i.disabled ? "text-gray-400" : ""}`}>
        {/* เครื่อง */}
        <td className={cell}>
          <div className="flex items-start gap-2">
            <div className="min-w-0">
              <div className="max-w-44 font-medium" data-testid="install-name">
                {i.label ?? <span className="font-normal text-gray-400">ยังไม่ตั้งชื่อ</span>}
              </div>
              <div className="mt-1 max-w-44 text-xs text-gray-500">
                {i.model ?? "รุ่นไม่ทราบ"} · แอป {i.appVersion ?? "?"}
              </div>
              <UpdateStatus install={i} latest={latest} />
            </div>
          </div>
        </td>

        {/* ข้อมูลรถ (AD-160): เลขทะเบียนมาจากแอปเท่านั้น · เลข Chassis ผู้ดูแลกรอก — แก้ผ่านปุ่มแก้ไข (AD-163) */}
        <td className={cell}>
          <div className="whitespace-nowrap">
            <span className="text-xs text-gray-500">ทะเบียน </span>
            <span className="font-medium" data-testid="plate">
              {i.plateNumber ?? <span className="font-normal text-gray-400">ยังไม่ได้กรอกในแอป</span>}
            </span>
          </div>
          <div className="mt-1 whitespace-nowrap">
            <span className="text-xs text-gray-500">Chassis </span>
            <span className="font-mono text-xs" data-testid="chassis">
              {i.chassisNumber ?? <span className="font-sans text-gray-400">—</span>}
            </span>
          </div>
          <button type="button" className={`${btn} mt-2 text-xs`} disabled={busy} onClick={onEdit} aria-label={`แก้ไขชื่อเครื่องและข้อมูลรถ ${i.label ?? i.model ?? ""}`.trim()}>
            แก้ไข
          </button>
        </td>

        {/* สถานะล่าสุด: ป้าย · ติดต่อล่าสุด · อยู่ที่ (ตามที่แอปรายงาน) */}
        <td className={`${cell} min-w-52`}>
          <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${status.tone}`}>{status.text}</span>
          {i.outOfService && i.serviceChangedAt && !i.disabled && <div className="mt-1 text-xs text-red-700">ตั้งแต่ {fmt(i.serviceChangedAt)}</div>}
          <div className={`mt-1 text-xs ${i.silent && !i.disabled ? "text-amber-700" : "text-gray-500"}`}>ล่าสุด {fmt(i.lastSeenAt)}</div>
          <Battery install={i} onOpen={() => setChart(true)} />
          {chart && <BatteryChartDialog install={i} name={i.label ?? i.plateNumber ?? i.model ?? "เครื่อง"} onClose={() => setChart(false)} />}
          <Location install={i} />
          <div className="mt-1 text-xs text-gray-600" title={i.projectName ?? undefined}>
            {i.projectCode ?? "—"}
            {i.currentRouteId != null && ` · ${routeName.get(i.currentRouteId) ?? `เส้นทาง ${i.currentRouteId}`}`} · โฆษณา {i.lastAdCount ?? 0}
          </div>
        </td>

        {/* กำหนดจากเว็บ */}
        <td className={cell}>
          {i.registered ? (
            <div className="space-y-1">
              <label className="flex items-center gap-2">
                <span className="w-12 shrink-0 text-xs text-gray-500">โครงการ</span>
                <SearchSelect
                  value={i.assignedProjectCode ?? ""}
                  disabled={busy || i.disabled}
                  onChange={(x) => run("PATCH", base, { assignedProjectCode: x || null })}
                  emptyLabel="— คนขับเลือกเอง —"
                  options={projects.map((p) => ({ value: p.code, label: `${p.name} (${p.code})` }))}
                  className={`${field} w-56`}
                />
              </label>
              <label className="flex items-center gap-2">
                <span className="w-12 shrink-0 text-xs text-gray-500">เส้นทาง</span>
                <SearchSelect
                  value={i.assignedRouteId != null ? String(i.assignedRouteId) : ""}
                  disabled={busy || i.disabled || !i.assignedProjectCode}
                  onChange={(x) => run("PATCH", base, { assignedRouteId: x ? Number(x) : null })}
                  emptyLabel="— ไม่กำหนด —"
                  options={projectRoutes.map((r) => ({ value: String(r.id), label: r.name }))}
                  className={`${field} w-56`}
                />
              </label>
            </div>
          ) : (
            <p className="max-w-56 text-xs text-gray-400">แอปเวอร์ชันนี้ยังไม่ลงทะเบียน — อัพเดตแอปเป็นเวอร์ชันใหม่เพื่อกำหนดโครงการ/เส้นทางและส่งคำสั่งได้</p>
          )}
        </td>

        {/* จัดการ */}
        <td className={`${cell} text-right`}>
          <div className="flex flex-col items-end gap-1.5">
            {i.registered && (
              <>
                <button type="button" className={btn} disabled={busy || i.disabled} onClick={() => run("POST", `${base}/refresh-ads`)}>
                  สั่งอัพเดตโฆษณา
                </button>
                {isOutdated(i, latest) && (
                  <button type="button" className={btn} disabled={busy || i.disabled} onClick={() => run("POST", `${base}/update-app`)}>
                    สั่งอัปเดตแอป
                  </button>
                )}
                <button
                  type="button"
                  className={`${btn} ${i.disabled ? "" : "text-red-700"}`}
                  disabled={busy}
                  onClick={() => (i.disabled || confirm("ปิดใช้เครื่องนี้? แอปจะไม่ได้โฆษณาและคำสั่งจนกว่าจะเปิดใช้อีกครั้ง")) && run("PATCH", base, { disabled: !i.disabled })}
                >
                  {i.disabled ? "เปิดใช้" : "ปิดใช้"}
                </button>
              </>
            )}
            {del}
          </div>
          {i.adsRefreshAt && <div className="mt-1 whitespace-nowrap text-xs text-gray-400">สั่งล่าสุด {fmt(i.adsRefreshAt)}</div>}
          {i.appUpdateAt && isOutdated(i, latest) && <div className="mt-1 whitespace-nowrap text-xs text-gray-400">สั่งอัปเดตแอป {fmt(i.appUpdateAt)}</div>}
        </td>
      </tr>
      {error && (
        <tr>
          <td colSpan={5} className="px-3 pb-3">
            <p role="alert" className="text-red-600">
              {error}
            </p>
          </td>
        </tr>
      )}
    </>
  );
}
