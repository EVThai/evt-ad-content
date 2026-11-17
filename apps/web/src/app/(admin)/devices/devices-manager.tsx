"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { SILENT_HOURS, type DeviceHealth, type DeviceType } from "@evt/ad-shared";
import type { DeviceListItem } from "@/server/routes/admin-devices";

const TYPE_LABELS: Record<DeviceType, string> = { announcer: "เสียงตามสาย", smart_sign: "จอป้าย" };
const HEALTH: Record<DeviceHealth, { label: string; style: string }> = {
  online: { label: "ออนไลน์", style: "bg-emerald-100 text-emerald-800" },
  offline: { label: "ไม่ได้เชื่อมต่อสักพัก", style: "bg-gray-100 text-gray-700" },
  silent: { label: `เงียบเกิน ${SILENT_HOURS} ชม.`, style: "bg-red-100 text-red-700" },
  never: { label: "ยังไม่เคยเชื่อมต่อ", style: "bg-amber-100 text-amber-800" },
};
const input = "mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 focus:border-brand focus:ring-2 focus:ring-brand focus:outline-none";
const btn = "rounded-xl border border-gray-300 px-3 py-1 text-sm hover:bg-gray-50 disabled:opacity-60";

const fmt = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "short", timeStyle: "short" }) : "ยังไม่เคยเชื่อมต่อ";

type Draft = { code: string; type: DeviceType; projectCode: string; stopId: string; vehicleRef: string };

export function DevicesManager({ devices, projects }: { devices: DeviceListItem[]; projects: { code: string; name: string }[] }) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [stops, setStops] = useState<{ id: number; name: string }[]>([]);
  /** key ที่เพิ่งออก — แสดงครั้งเดียว */
  const [issued, setIssued] = useState<{ code: string; key: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const project = draft?.projectCode;
  useEffect(() => {
    if (!project) return;
    let stale = false;
    fetch(`/api/admin/devices/stops?project=${encodeURIComponent(project)}`)
      .then((r) => (r.ok ? r.json() : { stops: [] }))
      .then((d) => !stale && setStops(d.stops))
      .catch(() => !stale && setStops([]));
    return () => {
      stale = true;
    };
  }, [project]);

  async function call(url: string, method: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
      const data = (await res.json().catch(() => ({}))) as { message?: string; deviceKey?: string; code?: string };
      if (!res.ok) {
        setError(data.message ?? "บันทึกไม่สำเร็จ");
        return null;
      }
      router.refresh();
      return data;
    } catch {
      setError("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const r = await call("/api/admin/devices", "POST", {
      code: draft.code,
      type: draft.type,
      projectCode: draft.projectCode,
      stopId: draft.type === "smart_sign" && draft.stopId ? Number(draft.stopId) : null,
      vehicleRef: draft.type === "announcer" && draft.vehicleRef ? draft.vehicleRef : null,
    });
    if (r?.deviceKey) {
      setIssued({ code: r.code ?? draft.code, key: r.deviceKey });
      setDraft(null);
    }
  }

  async function rotate(d: DeviceListItem) {
    if (!confirm(`ออก key ใหม่ให้ ${d.code}? key เดิมจะใช้ไม่ได้ทันที ต้องใส่ key ใหม่ในเครื่อง`)) return;
    const r = await call(`/api/admin/devices/${d.id}/rotate-key`, "POST");
    if (r?.deviceKey) setIssued({ code: d.code, key: r.deviceKey });
  }

  return (
    <div className="mt-6 space-y-4">
      {issued && (
        <div role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm">
          <p className="font-medium">Device key ของ {issued.code} (แสดงครั้งเดียว)</p>
          <p className="mt-2 font-mono text-base break-all select-all">{issued.key}</p>
          <p className="mt-2 text-gray-600">ใส่ในแอปบนเครื่องที่ช่อง Device key · ห้ามส่งทางแชตกลุ่มหรืออีเมล · หายแล้วออกใหม่ได้</p>
          <button type="button" className={`${btn} mt-3`} onClick={() => setIssued(null)}>
            ปิด
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}

      {draft ? (
        <form onSubmit={create} className="space-y-4 rounded-2xl border border-gray-100 bg-white shadow-sm p-5">
          <h2 className="font-medium">ลงทะเบียนอุปกรณ์</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="text-sm font-medium">รหัสอุปกรณ์</span>
              <input
                required
                placeholder="เช่น SIGN-CU-S05"
                pattern="[A-Za-z0-9][A-Za-z0-9-]{1,39}"
                value={draft.code}
                onChange={(e) => setDraft({ ...draft, code: e.target.value.toUpperCase() })}
                className={input}
              />
            </label>
            <label className="block">
              <span className="text-sm font-medium">ประเภท</span>
              <select value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value as DeviceType })} className={input}>
                {(Object.keys(TYPE_LABELS) as DeviceType[]).map((t) => (
                  <option key={t} value={t}>
                    {TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-sm font-medium">โครงการ</span>
              <select value={draft.projectCode} onChange={(e) => setDraft({ ...draft, projectCode: e.target.value, stopId: "" })} className={input}>
                {projects.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            {draft.type === "smart_sign" ? (
              <label className="block">
                <span className="text-sm font-medium">ป้ายที่ติดตั้ง</span>
                <select required value={draft.stopId} onChange={(e) => setDraft({ ...draft, stopId: e.target.value })} className={input}>
                  <option value="">— เลือก —</option>
                  {stops.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="block">
                <span className="text-sm font-medium">เลขรถตามระบบ fleet (ไม่บังคับ)</span>
                <input maxLength={50} value={draft.vehicleRef} onChange={(e) => setDraft({ ...draft, vehicleRef: e.target.value })} className={input} />
              </label>
            )}
          </div>
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className="rounded-xl bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-60">
              ลงทะเบียนและออก key
            </button>
            <button type="button" className={btn} onClick={() => setDraft(null)}>
              ยกเลิก
            </button>
          </div>
        </form>
      ) : (
        projects.length > 0 && (
          <button
            type="button"
            className="rounded-xl bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark"
            onClick={() => setDraft({ code: "", type: "smart_sign", projectCode: projects[0].code, stopId: "", vehicleRef: "" })}
          >
            ลงทะเบียนอุปกรณ์
          </button>
        )
      )}

      {devices.length === 0 ? (
        <p className="text-sm text-gray-500">ยังไม่มีอุปกรณ์</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-gray-100 bg-white shadow-sm">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-gray-600">
              <tr>
                <th className="px-4 py-2 font-medium">อุปกรณ์</th>
                <th className="px-4 py-2 font-medium">โครงการ / ตำแหน่ง</th>
                <th className="px-4 py-2 font-medium">สถานะ / เชื่อมต่อล่าสุด</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {devices.map((d) => (
                <tr key={d.id} className={`border-b border-gray-100 last:border-0 ${d.active ? "" : "text-gray-400"}`}>
                  <td className="px-4 py-3">
                    <div className="font-medium">{d.code}</div>
                    <div className="text-gray-500">
                      {TYPE_LABELS[d.type]}
                      {d.appVersion ? ` · แอป ${d.appVersion}` : ""}
                      {d.active ? "" : " · ปิดใช้"}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {d.projectName}
                    <div className="text-gray-500">{d.type === "smart_sign" ? (d.stopName ?? "—") : d.vehicleRef ? `รถ ${d.vehicleRef}` : ""}</div>
                  </td>
                  <td className="px-4 py-3">
                    {d.active ? (
                      <span className={`rounded-full px-2 py-0.5 text-xs ${HEALTH[d.health].style}`}>{HEALTH[d.health].label}</span>
                    ) : null}
                    <div className="mt-1 text-gray-500">{fmt(d.lastSeenAt)}</div>
                    {d.manifestUpToDate === false && <div className="text-amber-700">ยังไม่ได้คอนเทนต์ล่าสุด</div>}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      <Link href={`/devices/${d.id}/manifest`} className={btn}>
                        ดู manifest
                      </Link>
                      <button type="button" className={btn} disabled={busy} onClick={() => rotate(d)}>
                        ออก key ใหม่
                      </button>
                      <button
                        type="button"
                        className={btn}
                        disabled={busy}
                        onClick={() => confirm(d.active ? `ปิดใช้ ${d.code}? เครื่องจะดึงคอนเทนต์ใหม่ไม่ได้` : `เปิดใช้ ${d.code}?`) && call(`/api/admin/devices/${d.id}`, "PATCH", { active: !d.active })}
                      >
                        {d.active ? "ปิดใช้" : "เปิดใช้"}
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
