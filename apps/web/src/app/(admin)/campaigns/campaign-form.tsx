"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { CampaignKind, CampaignStatus } from "@evt/ad-shared";
import type { CampaignInput } from "@/server/campaigns";
import { DAY_LABELS, KIND_LABELS } from "./labels";

type Options = {
  kinds: readonly CampaignKind[];
  projects: { code: string; name: string }[];
  advertisers: { id: string; name: string }[];
  categories: { code: string; name: string }[];
};

const input = "mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 focus:border-brand focus:ring-2 focus:ring-brand focus:outline-none disabled:bg-gray-100";
const btn = "rounded-xl border border-gray-300 px-3 py-2 text-sm hover:bg-gray-50 disabled:opacity-60";

export function CampaignForm({
  id,
  status,
  options,
  initial,
  readOnly = false,
}: {
  id?: string;
  status?: CampaignStatus;
  options: Options;
  initial: CampaignInput;
  readOnly?: boolean;
}) {
  const router = useRouter();
  const [v, setV] = useState<CampaignInput>(initial);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof CampaignInput>(k: K, val: CampaignInput[K]) => {
    setSaved(false);
    setV((p) => ({ ...p, [k]: val }));
  };
  // ประเภทที่ผู้ใช้เลือกได้ + ประเภทเดิมของแคมเปญ (กรณีดูอย่างเดียว)
  const kinds = options.kinds.includes(v.kind) ? options.kinds : [v.kind, ...options.kinds];
  const timed = v.dailyStart !== null;

  function changeKind(kind: CampaignKind) {
    setV((p) => ({
      ...p,
      kind,
      ownerProjectCode: kind === "project_pr" ? (p.ownerProjectCode ?? options.projects[0]?.code ?? null) : null,
      advertiserId: kind === "network_ad" ? p.advertiserId : null,
    }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(id ? `/api/admin/campaigns/${id}` : "/api/admin/campaigns", {
        method: id ? "PUT" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(v),
      });
      const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
      if (!res.ok) setError(data.message ?? "บันทึกไม่สำเร็จ");
      else if (!id && data.id) router.push(`/campaigns/${data.id}`);
      else {
        setSaved(true);
        router.refresh();
      }
    } catch {
      setError("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้");
    }
    setBusy(false);
  }

  async function remove() {
    if (!id || !confirm("ลบร่างแคมเปญนี้?")) return;
    const res = await fetch(`/api/admin/campaigns/${id}`, { method: "DELETE" });
    if (res.ok) router.push("/campaigns");
    else setError(((await res.json().catch(() => ({}))) as { message?: string }).message ?? "ลบไม่สำเร็จ");
  }

  return (
    <form onSubmit={submit} className="mt-6 space-y-6 rounded-2xl border border-gray-100 bg-white shadow-sm p-5">
      <fieldset disabled={readOnly || busy} className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block sm:col-span-2">
            <span className="text-sm font-medium">ชื่อแคมเปญ</span>
            <input required maxLength={200} value={v.name} onChange={(e) => set("name", e.target.value)} className={input} />
          </label>
          <label className="block">
            <span className="text-sm font-medium">ประเภท</span>
            <select value={v.kind} disabled={!!id} onChange={(e) => changeKind(e.target.value as CampaignKind)} className={input}>
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
          {v.kind === "project_pr" && (
            <label className="block">
              <span className="text-sm font-medium">โครงการเจ้าของ</span>
              <select required value={v.ownerProjectCode ?? ""} onChange={(e) => set("ownerProjectCode", e.target.value || null)} className={input}>
                <option value="">— เลือก —</option>
                {options.projects.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {v.kind === "network_ad" && (
            <label className="block">
              <span className="text-sm font-medium">ผู้ลงโฆษณา</span>
              <select required value={v.advertiserId ?? ""} onChange={(e) => set("advertiserId", e.target.value || null)} className={input}>
                <option value="">— เลือก —</option>
                {options.advertisers.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="block">
            <span className="text-sm font-medium">หมวด{v.kind === "network_ad" ? "" : " (ไม่บังคับ)"}</span>
            <select required={v.kind === "network_ad"} value={v.categoryCode ?? ""} onChange={(e) => set("categoryCode", e.target.value || null)} className={input}>
              <option value="">— ไม่ระบุ —</option>
              {options.categories.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="text-sm font-medium">วันเริ่ม</span>
            <input type="date" required value={v.startDate} onChange={(e) => set("startDate", e.target.value)} className={input} />
          </label>
          <label className="block">
            <span className="text-sm font-medium">วันสุดท้าย (ว่าง = ไม่กำหนด)</span>
            <input type="date" min={v.startDate} value={v.endDate ?? ""} onChange={(e) => set("endDate", e.target.value || null)} className={input} />
          </label>
        </div>

        <div className="space-y-3">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={timed}
              onChange={(e) => {
                setSaved(false);
                setV((p) => ({ ...p, dailyStart: e.target.checked ? "07:00" : null, dailyEnd: e.target.checked ? "19:00" : null }));
              }}
            />
            เล่นเฉพาะช่วงเวลา (เวลาไทย)
          </label>
          {timed && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <input type="time" required value={v.dailyStart ?? ""} onChange={(e) => set("dailyStart", e.target.value)} className="rounded-xl border border-gray-300 px-3 py-2" />
              ถึง
              <input type="time" required value={v.dailyEnd ?? ""} onChange={(e) => set("dailyEnd", e.target.value)} className="rounded-xl border border-gray-300 px-3 py-2" />
            </div>
          )}
          <fieldset>
            <legend className="text-sm font-medium">วันในสัปดาห์</legend>
            <div className="mt-2 flex flex-wrap gap-3">
              {DAY_LABELS.map((d, i) => (
                <label key={d} className="flex items-center gap-1 text-sm">
                  <input
                    type="checkbox"
                    checked={(v.daysOfWeek & (1 << i)) !== 0}
                    onChange={(e) => set("daysOfWeek", e.target.checked ? v.daysOfWeek | (1 << i) : v.daysOfWeek & ~(1 << i))}
                  />
                  {d}
                </label>
              ))}
            </div>
          </fieldset>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="text-sm font-medium">เล่นสูงสุดต่อชั่วโมง (ว่าง = ไม่จำกัด)</span>
            <input
              type="number"
              min={1}
              max={120}
              value={v.maxPlaysPerHour ?? ""}
              onChange={(e) => set("maxPlaysPerHour", e.target.value ? Number(e.target.value) : null)}
              className={input}
            />
          </label>
          <label className="block">
            <span className="text-sm font-medium">รัศมีเล่นเมื่อรถใกล้ป้าย (เมตร, ว่าง = 300)</span>
            <input
              type="number"
              min={50}
              max={2000}
              step={10}
              value={v.geofenceRadiusM ?? ""}
              onChange={(e) => set("geofenceRadiusM", e.target.value ? Number(e.target.value) : null)}
              className={input}
            />
          </label>
        </div>
      </fieldset>

      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      {saved && (
        <p role="status" className="text-sm text-emerald-700">
          บันทึกแล้ว
        </p>
      )}
      {!readOnly && (
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={busy || v.daysOfWeek === 0} className="rounded-xl bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-60">
            {busy ? "กำลังบันทึก…" : id ? "บันทึก" : "สร้างร่าง"}
          </button>
          {id && status === "draft" && (
            <button type="button" className={btn} onClick={remove}>
              ลบร่าง
            </button>
          )}
        </div>
      )}
    </form>
  );
}
