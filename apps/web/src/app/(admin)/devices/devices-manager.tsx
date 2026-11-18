"use client";

// อุปกรณ์แบบเก่า (AD-111) — ลงทะเบียนด้วยมือและใช้ manifest · เลิกเพิ่มใหม่แล้ว ทุกเครื่องลงทะเบียนเองผ่านแอป (AD-138)
// เหลือไว้ดู/ออก key ใหม่/ปิดใช้ เครื่องที่ลงทะเบียนไว้ก่อน — ไม่มีเครื่องเหลือ = ส่วนนี้ไม่แสดง

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { SILENT_HOURS, type DeviceHealth } from "@evt/ad-shared";
import type { DeviceListItem } from "@/server/routes/admin-devices";
import { DEVICE_TYPE_LABELS } from "../campaigns/labels";

const TYPE_LABELS = DEVICE_TYPE_LABELS;
const HEALTH: Record<DeviceHealth, { label: string; style: string }> = {
  online: { label: "ออนไลน์", style: "bg-emerald-100 text-emerald-800" },
  offline: { label: "ไม่ได้เชื่อมต่อสักพัก", style: "bg-gray-100 text-gray-700" },
  silent: { label: `เงียบเกิน ${SILENT_HOURS} ชม.`, style: "bg-red-100 text-red-700" },
  never: { label: "ยังไม่เคยเชื่อมต่อ", style: "bg-amber-100 text-amber-800" },
};
const btn = "rounded-xl border border-gray-300 px-3 py-1 text-sm hover:bg-gray-50 disabled:opacity-60";

const fmt = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "short", timeStyle: "short" }) : "ยังไม่เคยเชื่อมต่อ";

export function DevicesManager({ devices }: { devices: DeviceListItem[] }) {
  const router = useRouter();
  /** key ที่เพิ่งออก — แสดงครั้งเดียว */
  const [issued, setIssued] = useState<{ code: string; key: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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

  async function rotate(d: DeviceListItem) {
    if (!confirm(`ออก key ใหม่ให้ ${d.code}? key เดิมจะใช้ไม่ได้ทันที ต้องใส่ key ใหม่ในเครื่อง`)) return;
    const r = await call(`/api/admin/devices/${d.id}/rotate-key`, "POST");
    if (r?.deviceKey) setIssued({ code: d.code, key: r.deviceKey });
  }

  if (devices.length === 0) return null;
  return (
    <section className="mt-6 space-y-4">
      <div>
        <h2 className="font-medium">อุปกรณ์แบบเก่า (ลงทะเบียนด้วยมือ)</h2>
        <p className="mt-1 text-sm text-gray-500">
          ลงทะเบียนไว้ก่อนเปลี่ยนเป็นให้เครื่องลงทะเบียนเอง · เครื่องใหม่ไม่ต้องเพิ่มที่นี่ — ติดตั้งแอปแล้วเปิด เครื่องจะขึ้นในรายการด้านบนเอง ·
          เครื่องที่ไม่ได้ใช้แล้วกด &quot;ปิดใช้&quot;
        </p>
      </div>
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
    </section>
  );
}
