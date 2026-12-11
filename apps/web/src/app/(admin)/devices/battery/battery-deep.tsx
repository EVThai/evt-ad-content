// เจาะลึกแบต (AD-173): เครื่องที่ควรตรวจ (พร้อมสิ่งที่ควรทำ) · อะไรทำให้แบตลด (เทียบอัตราแบตลดตามปัจจัย)
// จากประวัติดิบ 30 วัน · กดชื่อเครื่องเพื่อดูกราฟ · หน่วย %/ชม., ชม., นาที, °C
import { HOT_TEMP_C, type BatteryCheckReason, type BatteryCheckRow, type BatteryFactor, type BatteryFactorRow } from "@/server/battery";
import { BatteryChartButton } from "../battery-chart";

const num = (v: number) => v.toLocaleString("th-TH", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const card = "mt-4 rounded-2xl border border-gray-100 bg-white p-5 text-sm shadow-sm";

function reasonText(r: BatteryCheckReason) {
  switch (r.kind) {
    case "fast_drain":
      return {
        tone: "warn" as const,
        what: `แบตลด ${num(r.drainPctPerHour)} %/ชม. (ค่ากลางทุกเครื่อง ${num(r.medianPctPerHour)}) — ไม่เสียบสายอยู่ได้ราว ${num(r.runtimeHours)} ชม.`,
        todo: "ตรวจความสว่างจอ แอปอื่นที่เปิดค้าง หรือแบตเสื่อม",
      };
    case "charging_drain":
      return { tone: "warn" as const, what: `เสียบไฟแต่แบตยังลด ${r.minutes.toLocaleString("th-TH")} นาที`, todo: "ตรวจสายและหัวชาร์จในรถ ไฟที่จ่ายอาจไม่พอ" };
    case "slower_charge":
      return {
        tone: "info" as const,
        what: `ชาร์จช้าลง ${num(r.beforePctPerHour)} → ${num(r.nowPctPerHour)} %/ชม. เทียบกับช่วงก่อนหน้า`,
        todo: "สายหรือหัวชาร์จอาจเสื่อม หรือแบตเริ่มเสื่อม",
      };
  }
}

export function BatteryChecks({ rows, days }: { rows: BatteryCheckRow[]; days: number }) {
  return (
    <section className={card} aria-labelledby="battery-checks-title">
      <h2 id="battery-checks-title" className="font-medium">
        เครื่องที่ควรตรวจ
      </h2>
      <p className="mt-1 text-gray-500">
        เทียบกับเครื่องอื่น และกับ{days === 1 ? "เมื่อวาน" : ` ${days} วันก่อนหน้า`} · กดชื่อเครื่องเพื่อดูกราฟ
      </p>
      {rows.length === 0 ? (
        <p className="mt-3 text-gray-400">ไม่พบเครื่องที่ต้องตรวจในช่วงนี้</p>
      ) : (
        <ul className="mt-3 divide-y divide-gray-100 rounded-xl border border-gray-100" aria-label="เครื่องที่ควรตรวจ">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-col gap-1.5 px-3 py-2.5 sm:flex-row sm:gap-4">
              <div className="shrink-0 font-medium sm:w-48">
                <BatteryChartButton device={r} name={r.name} />
              </div>
              <ul className="min-w-0 flex-1 space-y-1">
                {r.reasons.map((x) => {
                  const t = reasonText(x);
                  return (
                    <li key={x.kind} className="flex gap-2">
                      <span aria-hidden className={`mt-1.5 inline-block h-2 w-2 shrink-0 rounded-full ${t.tone === "warn" ? "bg-amber-500" : "bg-sky-500"}`} />
                      <span>
                        <span className="text-gray-900">{t.what}</span>
                        <span className="text-gray-500"> · {t.todo}</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const byVersion = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });
/** multi = ต้องมีอย่างน้อย 2 กลุ่มถึงแสดง (กลุ่มเดียวเทียบอะไรไม่ได้) · sort = เรียงกลุ่มเอง (ไม่ใส่ = กินแบตมากก่อน) */
const FACTORS: { key: BatteryFactor; title: string; order?: string[]; sort?: (a: string, b: string) => number; multi?: boolean; label: (b: string) => string }[] = [
  { key: "screen", title: "ต่อจอหรือไม่", order: ["on", "off"], label: (b) => (b === "on" ? "ต่อจอ" : "ไม่ต่อจอ") },
  { key: "route", title: "เปิดเส้นทางหรือไม่", order: ["on", "off"], label: (b) => (b === "on" ? "เปิดเส้นทาง" : "ไม่เปิดเส้นทาง") },
  {
    key: "temp",
    title: "อุณหภูมิแบต",
    order: ["cool", "warm", "hot"],
    label: (b) => (b === "cool" ? "ต่ำกว่า 35 °C" : b === "warm" ? `35–${HOT_TEMP_C} °C` : `${HOT_TEMP_C} °C ขึ้นไป`),
  },
  { key: "line", title: "เส้นทาง", multi: true, label: (b) => b },
  { key: "version", title: "เวอร์ชันแอป", multi: true, sort: byVersion, label: (b) => `แอป ${b}` },
  { key: "model", title: "รุ่นโทรศัพท์", multi: true, label: (b) => b },
];

/** ประโยคสรุปของแต่ละปัจจัย — ตัวที่กินแบตสุดเทียบกับตัวที่น้อยสุด ถ้าต่างกันตั้งแต่ 1.2 เท่า */
function factorSummary(key: BatteryFactor, rows: BatteryFactorRow[], label: (b: string) => string) {
  if (rows.length < 2) return null;
  const hi = rows.reduce((a, b) => (b.drainPctPerHour > a.drainPctPerHour ? b : a));
  const lo = rows.reduce((a, b) => (b.drainPctPerHour < a.drainPctPerHour ? b : a));
  if (lo.drainPctPerHour <= 0 || hi.drainPctPerHour < lo.drainPctPerHour * 1.2) return "ต่างกันไม่มาก";
  const x = (hi.drainPctPerHour / lo.drainPctPerHour).toLocaleString("th-TH", { maximumFractionDigits: 1 });
  const tip =
    key === "screen" && hi.bucket === "on"
      ? " — ควรเสียบสายทุกครั้งที่ต่อจอ"
      : key === "temp" && hi.bucket === "hot"
        ? " — เลี่ยงวางโทรศัพท์โดนแดดหรือช่องลมร้อน"
        : key === "line"
          ? " — รถเส้นนี้ควรเสียบสายตลอด"
          : key === "version"
            ? " — ดูว่าเวอร์ชันไหนกินแบต แล้วแก้ในแอป"
            : "";
  return `${label(hi.bucket)} แบตลดเร็วกว่า ${label(lo.bucket)} ${x} เท่า${tip}`;
}

export function BatteryFactors({ rows }: { rows: BatteryFactorRow[] }) {
  const max = Math.max(...rows.map((r) => r.drainPctPerHour), 1);
  const groups = FACTORS.map((f) => {
    const rs = rows.filter((r) => r.factor === f.key);
    const ordered = f.order ? f.order.flatMap((b) => rs.filter((r) => r.bucket === b)) : f.sort ? [...rs].sort((a, b) => f.sort!(a.bucket, b.bucket)) : rs;
    // ชื่อเส้นทางมาจาก server (label) — ปัจจัยอื่นแปลงจาก bucket
    const names = new Map(rs.map((r) => [r.bucket, r.label ?? f.label(r.bucket)]));
    return { ...f, label: (b: string) => names.get(b) ?? f.label(b), rows: ordered };
  }).filter((g) => g.rows.length >= (g.multi ? 2 : 1));
  return (
    <section className={card} aria-labelledby="battery-factors-title">
      <h2 id="battery-factors-title" className="font-medium">
        อะไรทำให้แบตลด
      </h2>
      <p className="mt-1 text-gray-500">แบตลดเฉลี่ย (%/ชม.) เฉพาะช่วงไม่เสียบสาย แยกตามสภาพการใช้งาน · ยิ่งยาวยิ่งกินแบต</p>
      {groups.length === 0 ? (
        <p className="mt-3 text-gray-400">ข้อมูลช่วงไม่เสียบสายยังน้อยเกินไป</p>
      ) : (
        <div className="mt-3 grid gap-4 md:grid-cols-2">
          {groups.map((g) => {
            const summary = factorSummary(g.key, g.rows, g.label);
            return (
              <div key={g.key} className="rounded-xl border border-gray-100 p-3" data-testid={`factor-${g.key}`}>
                <h3 className="text-xs font-medium text-gray-600">{g.title}</h3>
                <table className="mt-2 w-full text-left" aria-label={`แบตลดตาม${g.title}`}>
                  <tbody>
                    {g.rows.map((r) => (
                      <tr key={r.bucket} title={`${g.label(r.bucket)}: ${num(r.drainPctPerHour)} %/ชม. จาก ${num(r.hours)} ชม. · ${r.devices} เครื่อง`}>
                        <th scope="row" className="w-28 py-1 pr-2 align-middle text-xs font-normal text-gray-700">
                          {g.label(r.bucket)}
                        </th>
                        <td className="py-1 align-middle">
                          <div className="flex items-center gap-2">
                            <div className="h-3 min-w-0 flex-1">
                              <div className="h-full rounded-r-[4px] bg-[#d9480f]" style={{ width: `${Math.max((r.drainPctPerHour / max) * 100, 1)}%` }} />
                            </div>
                            <span className="w-16 shrink-0 text-right text-xs font-medium tabular-nums text-gray-900">{num(r.drainPctPerHour)}</span>
                          </div>
                          <div className="text-[11px] text-gray-400">
                            {num(r.hours)} ชม. · {r.devices} เครื่อง
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {summary && <p className="mt-1.5 text-xs text-gray-600">{summary}</p>}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
