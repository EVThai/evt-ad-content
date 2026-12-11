// วิเคราะห์แบตเตอรี่โทรศัพท์ในรถ (AD-170) — เมนูย่อยของอุปกรณ์ /devices/battery (AD-172) · จากสรุปรายวัน · เลือกช่วง 1/7/30 วัน (ลิงก์ ?days=) · ข้อสังเกตอัตโนมัติ · CSV รายวัน
import Link from "next/link";
import { BATTERY_LOG_EVERY_MIN, BATTERY_PERIODS, HOT_TEMP_C, type BatteryDeviceRow, type BatteryInsight } from "@/server/battery";
import { BatteryChartButton } from "./battery-chart";

const hours = (min: number) => (min / 60).toLocaleString("th-TH", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const rate = (v: number | null) => (v === null ? "—" : v.toLocaleString("th-TH", { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
const th = "px-3 py-2 text-right font-medium";
const td = "px-3 py-2 text-right tabular-nums";

/** children = ส่วนเจาะลึก (เครื่องที่ควรตรวจ · อะไรทำให้แบตลด) แสดงระหว่างข้อสังเกตกับตารางต่อเครื่อง */
export function BatteryAnalysis({ days, rows, insights, children }: { days: number; rows: BatteryDeviceRow[]; insights: BatteryInsight[]; children?: React.ReactNode }) {
  return (
    <>
    <section className="mt-4 rounded-2xl border border-gray-100 bg-white p-5 text-sm shadow-sm" aria-labelledby="battery-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="battery-title" className="font-medium">
          ภาพรวม
        </h2>
        <div className="flex items-center gap-2">
          <nav aria-label="ช่วงวิเคราะห์แบต" className="flex overflow-hidden rounded-xl border border-gray-300">
            {BATTERY_PERIODS.map((d) => (
              <Link
                key={d}
                href={`/devices/battery?days=${d}`}
                scroll={false}
                aria-current={d === days ? "page" : undefined}
                className={`px-3 py-1 ${d === days ? "bg-brand text-white" : "hover:bg-gray-50"}`}
              >
                {d === 1 ? "วันนี้" : `${d} วัน`}
              </Link>
            ))}
          </nav>
          {rows.length > 0 && (
            <a href={`/api/admin/app-installs/battery.csv?days=${days}`} className="rounded-xl border border-gray-300 px-3 py-1 hover:bg-gray-50">
              CSV รายวัน
            </a>
          )}
        </div>
      </div>
      <p className="mt-1 text-gray-500">
        บันทึกทุก ~{BATTERY_LOG_EVERY_MIN} นาทีขณะเปิดแอป (แอปตั้งแต่ 1.0.5) · แบตลด = % ที่ลดต่อชั่วโมงช่วงไม่เสียบไฟ · "เสียบไฟแต่แบตลด" = ไฟจากรถอาจไม่พอ
      </p>

      {rows.length === 0 ? (
        <p className="mt-3 text-gray-400">ยังไม่มีประวัติแบตในช่วงนี้ — เครื่องที่ใช้แอปตั้งแต่ 1.0.5 จะเริ่มบันทึกเอง</p>
      ) : (
        <>
          {insights.length > 0 && (
            <ul className="mt-3 space-y-1.5" aria-label="ข้อสังเกต">
              {insights.map((x) => (
                <li key={x.text} className={`rounded-xl px-3 py-2 ${x.tone === "warn" ? "bg-amber-50 text-amber-900" : "bg-sky-50 text-sky-900"}`}>
                  {x.text}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
    {rows.length > 0 && children}
    {rows.length > 0 && (
      <section className="mt-4 rounded-2xl border border-gray-100 bg-white p-5 text-sm shadow-sm" aria-labelledby="battery-table-title">
          <h2 id="battery-table-title" className="font-medium">
            ตารางต่อเครื่อง
          </h2>
          <p className="mt-1 text-gray-500">กดชื่อเครื่องเพื่อดูกราฟ</p>
          <div className="mt-3 overflow-x-auto rounded-xl border border-gray-100">
            <table className="w-full min-w-[980px] text-left" aria-label="แบตเตอรี่ต่อเครื่อง">
              <thead className="border-b border-gray-200 bg-gray-50 text-xs text-gray-600">
                <tr>
                  <th className="px-3 py-2 font-medium">เครื่อง</th>
                  <th className={th}>แบตลด ไม่เสียบไฟ (%/ชม.)</th>
                  <th className={th}>ตอนเปิดเส้นทาง</th>
                  <th className={th}>ตอนต่อจอ</th>
                  <th className={th}>ไม่เสียบไฟ / เสียบไฟ (ชม.)</th>
                  <th className={th}>เสียบไฟแต่แบตลด (นาที)</th>
                  <th className={th}>ต่ำสุด (%)</th>
                  <th className={th}>ต่ำกว่า 20% (ครั้ง)</th>
                  <th className={th}>ร้อนสุด (°C)</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b border-gray-100 last:border-0">
                    <td className="px-3 py-2">
                      <BatteryChartButton device={r} name={r.name} className="font-medium" />
                      <div className="text-xs text-gray-500">
                        แอป {r.appVersion ?? "?"} · {r.days} วัน
                      </div>
                    </td>
                    <td className={`${td} font-medium`}>{rate(r.drainPctPerHour)}</td>
                    <td className={td}>{rate(r.drainOnRoutePctPerHour)}</td>
                    <td className={td}>{rate(r.drainDonglePctPerHour)}</td>
                    <td className={td}>
                      {hours(r.unpluggedMinutes)} / {hours(r.chargingMinutes)}
                    </td>
                    <td className={`${td} ${r.chargingDrainMinutes >= 30 ? "font-medium text-amber-700" : ""}`}>{r.chargingDrainMinutes}</td>
                    <td className={`${td} ${r.minPct < 20 ? "font-medium text-red-700" : ""}`}>{r.minPct}</td>
                    <td className={`${td} ${r.lowEvents > 0 ? "font-medium text-red-700" : ""}`}>{r.lowEvents}</td>
                    <td className={`${td} ${r.maxTempC !== null && r.maxTempC >= HOT_TEMP_C ? "font-medium text-red-700" : ""}`}>{rate(r.maxTempC)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
      </section>
    )}
    </>
  );
}
