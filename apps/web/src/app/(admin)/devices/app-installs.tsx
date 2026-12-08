"use client";

// เครื่องที่ติดตั้งแอป StationAnnouncer (AD-127, AD-134) — ตั้งชื่อ · กำหนดโครงการและเส้นทางที่แอปเปิดให้ (คนขับเปลี่ยนเองได้ AD-142 แล้วค่าที่นี่เปลี่ยนตาม AD-148) · สั่งอัพเดตโฆษณา · ปิดใช้
// แอปถามคำสั่งทุก ~1 นาทีขณะเปิดอยู่ ประกาศฉุกเฉินของโครงการไปถึงเครื่องทางเดียวกัน
import { useRouter } from "next/navigation";
import { useState } from "react";
import { APP_SILENT_HOURS } from "@evt/ad-shared";
import type { AppInstallItem } from "@/server/routes/admin-app-installs";
import { SearchSelect } from "../search-select";

type ProjectOption = { code: string; name: string };
type RouteOption = { id: number; projectCode: string; name: string };

const btn = "rounded-xl border border-gray-300 px-3 py-1 hover:bg-gray-50 disabled:opacity-60";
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

export function AppInstalls({ installs, projects, routes }: { installs: AppInstallItem[]; projects: ProjectOption[]; routes: RouteOption[] }) {
  const router = useRouter();
  const [notice, setNotice] = useState<string | null>(null);
  const silent = installs.filter((i) => i.silent && !i.disabled).length;
  const routeName = new Map(routes.map((r) => [r.id, r.name]));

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
        {installs.some((i) => i.registered && !i.disabled) && (
          <button type="button" className={btn} onClick={refreshAll}>
            สั่งอัพเดตโฆษณาทุกเครื่อง
          </button>
        )}
      </div>
      <p className="mt-1 text-gray-500">
        แอปลงทะเบียนเองตอนเปิดครั้งแรกและถามคำสั่งทุก ~1 นาทีขณะเปิดอยู่ · กำหนดโครงการ/เส้นทาง = แอปเปิดเส้นทางนั้นให้ตอนเปิดแอปและทุกครั้งที่เปลี่ยนที่นี่ (คนขับเลือกเองในแอปได้ — ค่าที่นี่เปลี่ยนตาม ใครเปลี่ยนล่าสุดได้)
        · ประกาศของโครงการขึ้นบนจอในรถ (ฉุกเฉินมีเสียง) · ไม่ได้ติดต่อเกิน {APP_SILENT_HOURS} ชม. = เงียบ
      </p>
      {silent > 0 && <p className="mt-2 text-amber-700">เงียบ {silent} เครื่อง</p>}
      {notice && (
        <p role="status" className="mt-2 text-brand">
          {notice}
        </p>
      )}
      {installs.length === 0 ? (
        <p className="mt-3 text-gray-400">ยังไม่มีเครื่อง — ติดตั้งแอปแล้วเปิดครั้งแรก เครื่องจะขึ้นที่นี่เอง</p>
      ) : (
        <ul className="mt-3 divide-y divide-gray-100">
          {installs.map((i) => (
            <InstallRow key={i.id} install={i} projects={projects} routes={routes} routeName={routeName} />
          ))}
        </ul>
      )}
    </section>
  );
}

function InstallRow({
  install: i,
  projects,
  routes,
  routeName,
}: {
  install: AppInstallItem;
  projects: ProjectOption[];
  routes: RouteOption[];
  routeName: Map<number, string>;
}) {
  const router = useRouter();
  const [label, setLabel] = useState(i.label ?? "");
  const [chassis, setChassis] = useState(i.chassisNumber ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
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
  return (
    <li className={`space-y-2 py-3 ${i.disabled ? "text-gray-400" : ""}`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <input
          aria-label="ชื่อเครื่อง"
          placeholder="ตั้งชื่อ เช่น รถ 12 สาย 1"
          value={label}
          maxLength={100}
          disabled={busy}
          onChange={(e) => setLabel(e.target.value)}
          onBlur={() => label.trim() !== (i.label ?? "") && run("PATCH", base, { label })}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          className={`${field} w-52`}
        />
        {i.outOfService && (
          <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800" title={i.serviceChangedAt ? `ตั้งแต่ ${fmt(i.serviceChangedAt)}` : undefined}>
            งดให้บริการ{i.serviceChangedAt ? ` · ${fmt(i.serviceChangedAt)}` : ""}
          </span>
        )}
        <span className={i.silent ? "text-amber-700" : "text-gray-500"}>
          {i.disabled ? "ปิดใช้ · " : i.silent ? "เงียบ · " : ""}ล่าสุด {fmt(i.lastSeenAt)}
        </span>
        <span className="text-gray-500">
          อยู่ที่ {i.projectName ? `${i.projectName} (${i.projectCode})` : (i.projectCode ?? "—")}
          {i.currentRouteId != null && ` · ${routeName.get(i.currentRouteId) ?? `เส้นทาง ${i.currentRouteId}`}`}
        </span>
        <span className="text-gray-500">
          แอป {i.appVersion ?? "?"}
          {i.model && ` · ${i.model}`} · โฆษณา {i.lastAdCount ?? 0} รายการ
        </span>
      </div>

      {/* ข้อมูลรถ (AD-160): เลขทะเบียนมาจากแอปเท่านั้น · เลข Chassis ผู้ดูแลกรอก */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span>
          <span className="text-gray-500">เลขทะเบียน </span>
          <span className="font-medium" data-testid="plate">
            {i.plateNumber ?? <span className="font-normal text-gray-400">ยังไม่ได้กรอกในแอป</span>}
          </span>
        </span>
        <label className="flex items-center gap-1">
          <span className="text-gray-500">เลข Chassis</span>
          <input
            aria-label="เลข Chassis"
            placeholder="เลขตัวถัง"
            value={chassis}
            maxLength={30}
            disabled={busy}
            onChange={(e) => setChassis(e.target.value.toUpperCase())}
            onBlur={() => chassis.trim() !== (i.chassisNumber ?? "") && run("PATCH", base, { chassisNumber: chassis })}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            className={`${field} w-56 font-mono`}
          />
        </label>
      </div>
      {i.registered ? (
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1">
            โครงการ
            <SearchSelect
              value={i.assignedProjectCode ?? ""}
              disabled={busy || i.disabled}
              onChange={(x) => run("PATCH", base, { assignedProjectCode: x || null })}
              emptyLabel="— คนขับเลือกเอง —"
              options={projects.map((p) => ({
                value: p.code,
                label: `${p.name} (${p.code})`,
              }))}
              className={`${field} w-72`}
            />
          </label>
          <label className="flex items-center gap-1">
            เส้นทาง
            <SearchSelect
              value={i.assignedRouteId != null ? String(i.assignedRouteId) : ""}
              disabled={busy || i.disabled || !i.assignedProjectCode}
              onChange={(x) => run("PATCH", base, { assignedRouteId: x ? Number(x) : null })}
              emptyLabel="— ไม่กำหนด —"
              options={projectRoutes.map((r) => ({
                value: String(r.id),
                label: r.name,
              }))}
              className={`${field} w-56`}
            />
          </label>
          <button type="button" className={btn} disabled={busy || i.disabled} onClick={() => run("POST", `${base}/refresh-ads`)}>
            สั่งอัพเดตโฆษณา
          </button>
          {i.adsRefreshAt && <span className="text-xs text-gray-400">สั่งล่าสุด {fmt(i.adsRefreshAt)}</span>}
          <div className="ml-auto flex gap-2">
            <button
              type="button"
              className={`${btn} ${i.disabled ? "" : "text-red-700"}`}
              disabled={busy}
              onClick={() => (i.disabled || confirm("ปิดใช้เครื่องนี้? แอปจะไม่ได้โฆษณาและคำสั่งจนกว่าจะเปิดใช้อีกครั้ง")) && run("PATCH", base, { disabled: !i.disabled })}
            >
              {i.disabled ? "เปิดใช้" : "ปิดใช้"}
            </button>
            {del}
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <p className="text-xs text-gray-400">แอปเวอร์ชันนี้ยังไม่ลงทะเบียน — อัพเดตแอปเป็นเวอร์ชันใหม่เพื่อกำหนดโครงการ/เส้นทางและส่งคำสั่งได้</p>
          <div className="ml-auto">{del}</div>
        </div>
      )}
      {error && (
        <p role="alert" className="text-red-600">
          {error}
        </p>
      )}
    </li>
  );
}
