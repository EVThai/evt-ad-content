"use client";

// เครื่องที่ติดตั้งแอป StationAnnouncer และมาขอโฆษณา (AD-127) — ตั้งชื่อเครื่องได้ (บันทึกเมื่อออกจากช่อง)
import { useRouter } from "next/navigation";
import { useState } from "react";
import { APP_SILENT_HOURS } from "@evt/ad-shared";
import type { AppInstallItem } from "@/server/routes/admin-app-installs";

const fmt = (iso: string) => new Date(iso).toLocaleString("th-TH", { timeZone: "Asia/Bangkok" });

export function AppInstalls({ installs }: { installs: AppInstallItem[] }) {
  const silent = installs.filter((i) => i.silent).length;
  return (
    <section className="mt-6 rounded-2xl border border-gray-100 bg-white p-5 text-sm shadow-sm">
      <h2 className="font-medium">เครื่องที่ดึงโฆษณา (แอป StationAnnouncer)</h2>
      <p className="mt-1 text-gray-500">
        บันทึกทุกครั้งที่แอปขอโฆษณา (อัตโนมัติวันละครั้ง + ตอนเปิดแอป/กดอัพเดต) · ไม่ได้ดึงเกิน {APP_SILENT_HOURS} ชม. = เงียบ ·
        ตั้งชื่อเครื่องให้รู้ว่าเป็นคันไหน · รหัสเครื่องสุ่มตอนติดตั้ง ลงแอปใหม่จะเป็นเครื่องใหม่
      </p>
      {silent > 0 && <p className="mt-2 text-amber-700">เงียบ {silent} เครื่อง</p>}
      {installs.length === 0 ? (
        <p className="mt-3 text-gray-400">ยังไม่มีเครื่องมาขอโฆษณา (แอปเวอร์ชันเก่าที่ไม่ส่งรหัสเครื่องจะไม่ถูกบันทึก)</p>
      ) : (
        <ul className="mt-3 divide-y divide-gray-100">
          {installs.map((i) => (
            <InstallRow key={i.id} install={i} />
          ))}
        </ul>
      )}
    </section>
  );
}

function InstallRow({ install: i }: { install: AppInstallItem }) {
  const router = useRouter();
  const [label, setLabel] = useState(i.label ?? "");
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (label.trim() === (i.label ?? "")) return;
    setError(null);
    try {
      const res = await fetch(`/api/admin/app-installs/${i.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ label }),
      });
      if (res.ok) router.refresh();
      else setError(((await res.json().catch(() => ({}))) as { message?: string }).message ?? "บันทึกไม่สำเร็จ");
    } catch {
      setError("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้");
    }
  }

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
      <input
        aria-label="ชื่อเครื่อง"
        placeholder="ตั้งชื่อ เช่น รถ 12 สาย 1"
        value={label}
        maxLength={100}
        onChange={(e) => setLabel(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        className="w-52 rounded-xl border border-gray-300 px-3 py-1 focus:border-brand focus:ring-2 focus:ring-brand focus:outline-none"
      />
      <span>{i.projectName ? `${i.projectName} (${i.projectCode})` : (i.projectCode ?? "—")}</span>
      <span className={i.silent ? "text-amber-700" : "text-gray-500"}>
        {i.silent && "เงียบ · "}ล่าสุด {fmt(i.lastSeenAt)}
      </span>
      <span className="text-gray-500">
        โฆษณา {i.lastAdCount ?? 0} รายการ · แอป {i.appVersion ?? "ไม่ทราบเวอร์ชัน"} · เริ่มใช้ {fmt(i.firstSeenAt)}
      </span>
      {error && (
        <span role="alert" className="text-red-600">
          {error}
        </span>
      )}
    </li>
  );
}
