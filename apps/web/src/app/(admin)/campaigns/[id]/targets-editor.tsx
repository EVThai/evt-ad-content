"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { DeviceType } from "@evt/ad-shared";
import type { TargetItem } from "@/server/routes/admin-targets";
import { DEVICE_TYPE_LABELS } from "../labels";

type Scope = "project" | "route" | "stop" | "device";
type Options = {
  routes: { id: number; name: string }[];
  stops: { id: number; name: string }[];
  devices: { id: string; name: string; type: string }[];
};

const SCOPE_LABELS: Record<Scope, string> = { project: "ทั้งโครงการ", route: "สาย", stop: "ป้าย", device: "อุปกรณ์" };
const input = "mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 focus:border-brand focus:ring-2 focus:ring-brand focus:outline-none";
const btn = "rounded-xl border border-gray-300 px-3 py-1 text-sm hover:bg-gray-50 disabled:opacity-60";

export function TargetsEditor({
  campaignId,
  targets,
  projects,
  readOnly,
}: {
  campaignId: string;
  targets: TargetItem[];
  projects: { code: string; name: string }[];
  readOnly: boolean;
}) {
  const router = useRouter();
  const [project, setProject] = useState(projects[0]?.code ?? "");
  const [scope, setScope] = useState<Scope>("project");
  const [pick, setPick] = useState("");
  const [options, setOptions] = useState<Options | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const base = `/api/admin/campaigns/${campaignId}`;

  // โหลดสาย/ป้าย/อุปกรณ์เมื่อเปลี่ยนโครงการ
  useEffect(() => {
    if (readOnly || !project) return;
    let stale = false;
    setOptions(null);
    fetch(`${base}/target-options?project=${encodeURIComponent(project)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => !stale && d && setOptions(d))
      .catch(() => !stale && setError("โหลดรายการสาย/ป้ายไม่ได้"));
    return () => {
      stale = true;
    };
  }, [base, project, readOnly]);

  async function call(url: string, method: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
      if (!res.ok) {
        setError(((await res.json().catch(() => ({}))) as { message?: string }).message ?? "บันทึกไม่สำเร็จ");
        return false;
      }
      router.refresh();
      return true;
    } catch {
      setError("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้");
      return false;
    } finally {
      setBusy(false);
    }
  }

  const choices: { id: string; name: string }[] =
    scope === "route"
      ? (options?.routes ?? []).map((r) => ({ id: String(r.id), name: r.name }))
      : scope === "stop"
        ? (options?.stops ?? []).map((st) => ({ id: String(st.id), name: st.name }))
        : scope === "device"
          ? (options?.devices ?? []).map((d) => ({ id: d.id, name: `${d.name} (${DEVICE_TYPE_LABELS[d.type as DeviceType] ?? d.type})` }))
          : [];

  return (
    <section className="mt-6 rounded-2xl border border-gray-100 bg-white shadow-sm p-5">
      <h2 className="font-medium">พื้นที่แสดง</h2>
      <p className="mt-1 text-sm text-gray-500">
        ทั้งโครงการ = ทุกอุปกรณ์ในโครงการ · สาย = จอป้ายที่สายนั้นผ่าน · ป้าย = จอที่ป้ายนั้น และเสียงตามสายเล่นเมื่อรถใกล้ป้าย
      </p>

      {targets.length === 0 ? (
        <p className="mt-4 text-sm text-gray-500">ยังไม่ได้เลือกพื้นที่ — แคมเปญจะไม่ขึ้นที่ไหน</p>
      ) : (
        <ul className="mt-4 divide-y divide-gray-100">
          {targets.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-2 py-3 text-sm">
              <span className="w-40 shrink-0 font-medium">{t.projectName}</span>
              <span className="flex-1">{t.label}</span>
              {!readOnly && (
                <button type="button" className={btn} disabled={busy} onClick={() => call(`${base}/targets/${t.id}`, "DELETE")}>
                  ลบ
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {!readOnly &&
        (projects.length === 0 ? (
          <p className="mt-4 text-sm text-gray-500">ไม่มีโครงการที่แคมเปญนี้ลงได้</p>
        ) : (
          <form
            className="mt-4 grid gap-4 border-t border-gray-100 pt-4 sm:grid-cols-3"
            onSubmit={async (e) => {
              e.preventDefault();
              const id = scope === "project" ? null : pick;
              const ok = await call(`${base}/targets`, "POST", {
                projectCode: project,
                routeId: scope === "route" ? Number(id) : null,
                stopId: scope === "stop" ? Number(id) : null,
                deviceId: scope === "device" ? id : null,
              });
              if (ok) setPick("");
            }}
          >
            <label className="block">
              <span className="text-sm font-medium">โครงการ</span>
              <select value={project} onChange={(e) => (setProject(e.target.value), setPick(""))} className={input}>
                {projects.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-sm font-medium">ขอบเขต</span>
              <select value={scope} onChange={(e) => (setScope(e.target.value as Scope), setPick(""))} className={input}>
                {(Object.keys(SCOPE_LABELS) as Scope[]).map((sc) => (
                  <option key={sc} value={sc}>
                    {SCOPE_LABELS[sc]}
                  </option>
                ))}
              </select>
            </label>
            {scope !== "project" && (
              <label className="block">
                <span className="text-sm font-medium">{SCOPE_LABELS[scope]}</span>
                <select required value={pick} onChange={(e) => setPick(e.target.value)} className={input} disabled={!options}>
                  <option value="">{options ? "— เลือก —" : "กำลังโหลด…"}</option>
                  {choices.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      {ch.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="sm:col-span-3">
              <button type="submit" disabled={busy} className="rounded-xl bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-60">
                เพิ่มพื้นที่
              </button>
            </div>
          </form>
        ))}
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-600">
          {error}
        </p>
      )}
    </section>
  );
}
