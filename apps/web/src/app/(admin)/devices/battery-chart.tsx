"use client";

// กราฟแบตของเครื่องเดียว — เปิดจากการกดรูปแบตในตารางอุปกรณ์ · 1 / 7 / 30 วัน · สีเส้น = เสียบสายชาร์จ × ต่อจอ (dongle)
// ชี้ที่กราฟเพื่อดูค่า ณ เวลานั้น · มีตารางให้ดูแทนกราฟ · หน่วย % / °C · เวลาไทย
import { useEffect, useMemo, useRef, useState } from "react";
import type { AppInstallItem } from "@/server/routes/admin-app-installs";
import type { BatteryPoint } from "@/server/battery";

type History = { days: number; bucketMin: number; gapMin: number; points: BatteryPoint[] };

const PERIODS = [
  { days: 1, label: "24 ชม." },
  { days: 7, label: "7 วัน" },
  { days: 30, label: "30 วัน" },
] as const;

const LOW_PCT = 20;

/**
 * สีเส้นตามการเสียบสายชาร์จและ dongle (สีผ่านตัวตรวจตาบอดสีแล้ว):
 * เสียบสาย + dongle = ฟ้า · เสียบสาย ไม่มี dongle = เขียว · ไม่เสียบ + dongle = ส้ม · ไม่เสียบ ไม่มี dongle = เหลือง · แอปไม่ได้บอก = เทา
 */
type PowerState = "plugDongle" | "plug" | "dongle" | "none" | "unknown";
const STATE_ORDER: PowerState[] = ["plugDongle", "plug", "dongle", "none", "unknown"];
const powerState = (p: BatteryPoint): PowerState =>
  p.power === null || p.dongle === null ? "unknown" : p.power ? (p.dongle ? "plugDongle" : "plug") : p.dongle ? "dongle" : "none";
const POWER: Record<PowerState, { label: string; stroke: string; fill: string; bg: string }> = {
  plugDongle: { label: "เสียบสาย + ต่อจอ", stroke: "stroke-[#2563eb]", fill: "fill-[#2563eb]", bg: "bg-[#2563eb]" },
  plug: { label: "เสียบสาย ไม่ต่อจอ", stroke: "stroke-[#059669]", fill: "fill-[#059669]", bg: "bg-[#059669]" },
  dongle: { label: "ไม่เสียบสาย + ต่อจอ", stroke: "stroke-[#d9480f]", fill: "fill-[#d9480f]", bg: "bg-[#d9480f]" },
  none: { label: "ไม่เสียบสาย ไม่ต่อจอ", stroke: "stroke-[#e0a800]", fill: "fill-[#e0a800]", bg: "bg-[#e0a800]" },
  unknown: { label: "ไม่ทราบ", stroke: "stroke-gray-400", fill: "fill-gray-400", bg: "bg-gray-400" },
};
const H = 240;
const PAD = { l: 36, r: 12, t: 12, b: 26 };
const PH = H - PAD.t - PAD.b;

const TZ = "Asia/Bangkok";
const fmtFull = (ms: number) => new Date(ms).toLocaleString("th-TH", { timeZone: TZ, dateStyle: "medium", timeStyle: "short" });
const fmtTime = (ms: number) => new Date(ms).toLocaleTimeString("th-TH", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const fmtDay = (ms: number) => new Date(ms).toLocaleDateString("th-TH", { timeZone: TZ, day: "numeric", month: "short" });
const HOUR = 3_600_000;
const BKK_OFFSET = 7 * HOUR;

/** เส้นแบ่งแกนเวลา: 24 ชม. ทุก 3 ชม. · 7 วัน ทุกเที่ยงคืน · 30 วัน ทุก 5 วัน (ตามเวลาไทย) */
function timeTicks(from: number, to: number, days: number, narrow: boolean) {
  const step = (days <= 1 ? 3 * HOUR : days <= 7 ? 24 * HOUR : 5 * 24 * HOUR) * (narrow ? 2 : 1);
  const first = Math.ceil((from + BKK_OFFSET) / step) * step - BKK_OFFSET;
  const out: number[] = [];
  for (let t = first; t <= to; t += step) out.push(t);
  return out;
}

/** พอสำหรับเปิดกราฟ: id + แบตล่าสุด */
export type BatteryDevice = Pick<AppInstallItem, "id" | "batteryPct" | "batteryCharging" | "batteryAt">;

/** ชื่อเครื่องที่กดแล้วเปิดกราฟ — ใช้ในหน้าวิเคราะห์แบตเตอรี่ (server component ใส่ได้) */
export function BatteryChartButton({ device, name, className = "" }: { device: BatteryDevice; name: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        title="กดเพื่อดูกราฟแบต"
        onClick={() => setOpen(true)}
        className={`text-left underline decoration-gray-300 underline-offset-2 hover:decoration-gray-700 focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none ${className}`}
      >
        {name}
      </button>
      {open && <BatteryChartDialog install={device} name={name} onClose={() => setOpen(false)} />}
    </>
  );
}

export function BatteryChartDialog({ install: i, name, onClose }: { install: BatteryDevice; name: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [days, setDays] = useState<number>(1);
  const [data, setData] = useState<History | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  useEffect(() => {
    let alive = true;
    setError(null);
    fetch(`/api/admin/app-installs/${i.id}/battery-history?days=${days}`)
      .then(async (res) => {
        if (!res.ok) throw new Error("โหลดประวัติแบตไม่สำเร็จ");
        return (await res.json()) as History;
      })
      .then((h) => alive && setData(h))
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : "โหลดประวัติแบตไม่สำเร็จ"));
    return () => {
      alive = false;
    };
  }, [i.id, days]);

  const shown = data && data.days === days ? data : null;

  return (
    <dialog
      ref={ref}
      aria-labelledby="battery-chart-title"
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current?.close()}
      className="m-auto w-[min(44rem,calc(100vw-2rem))] rounded-2xl p-0 shadow-xl backdrop:bg-black/40"
      data-testid="battery-chart"
    >
      <div className="space-y-3 p-5 text-sm">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 id="battery-chart-title" className="text-base font-medium">
              แบตเตอรี่ · {name}
            </h3>
            <p className="mt-0.5 text-xs text-gray-500">
              ล่าสุด {i.batteryPct ?? "—"}%{i.batteryCharging ? " กำลังชาร์จ" : ""}
              {i.batteryAt ? ` · ${fmtFull(Date.parse(i.batteryAt))}` : ""}
            </p>
          </div>
          <div className="flex gap-2">
            <div role="group" aria-label="ช่วงเวลา" className="flex overflow-hidden rounded-xl border border-gray-300 text-xs">
              {PERIODS.map((p) => (
                <button
                  key={p.days}
                  type="button"
                  aria-pressed={days === p.days}
                  onClick={() => setDays(p.days)}
                  className={`px-3 py-1 ${days === p.days ? "bg-gray-900 text-white" : "hover:bg-gray-50"}`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <button type="button" className="rounded-xl border border-gray-300 px-3 py-1 text-xs hover:bg-gray-50" onClick={() => ref.current?.close()}>
              ปิด
            </button>
          </div>
        </div>

        {error ? (
          <p className="rounded-xl bg-red-50 px-3 py-2 text-red-700">{error}</p>
        ) : !shown ? (
          <p className="py-16 text-center text-gray-500">กำลังโหลด…</p>
        ) : !shown.points.length ? (
          <p className="py-16 text-center text-gray-500">ยังไม่มีประวัติแบตในช่วงนี้ (เครื่องต้องใช้แอป 1.0.5 ขึ้นไป)</p>
        ) : (
          <Chart history={shown} />
        )}
      </div>
    </dialog>
  );
}

function Chart({ history: h }: { history: History }) {
  const pts = h.points;
  // กว้างตามกล่องจริง ตัวหนังสือบนกราฟจึงไม่หดบนมือถือ
  const wrapRef = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const PW = W - PAD.l - PAD.r;
  const t = useMemo(() => pts.map((p) => Date.parse(p.at)), [pts]);
  const to = Date.now();
  const from = to - h.days * 24 * HOUR;
  const x = (ms: number) => PAD.l + ((ms - from) / (to - from)) * PW;
  const y = (pct: number) => PAD.t + (1 - pct / 100) * PH;
  const gap = h.gapMin * 60_000;

  // เส้นแบตเปลี่ยนสีตามการเสียบสายและ dongle: ช่วงจากจุดก่อนหน้าถึงจุดนี้ใช้สถานะของจุดนี้ · เว้นเส้นตรงที่ไม่มีข้อมูลนานกว่า gapMin
  const pt = (k: number) => `${x(t[k]).toFixed(1)},${y(pts[k].pct).toFixed(1)}`;
  const segs: { state: PowerState; d: string }[] = [];
  for (let k = 1; k < pts.length; k++) {
    if (t[k] - t[k - 1] > gap) continue;
    const state = powerState(pts[k]);
    const last = segs[segs.length - 1];
    if (last && last.state === state && last.d.endsWith(pt(k - 1))) last.d += `L${pt(k)}`;
    else segs.push({ state, d: `M${pt(k - 1)}L${pt(k)}` });
  }
  // จุดเดี่ยว (ไม่มีจุดติดกัน) ไม่มีเส้นให้เห็น — วาดเป็นจุดเล็ก
  const lone = pts.map((_, k) => k).filter((k) => (k === 0 || t[k] - t[k - 1] > gap) && (k === pts.length - 1 || t[k + 1] - t[k] > gap));

  const pcts = pts.map((p) => p.pct);
  const temps = pts.map((p) => p.tempC).filter((v): v is number => v !== null);
  let powerMs = 0;
  for (let k = 1; k < pts.length; k++) if (pts[k].power && t[k] - t[k - 1] <= gap) powerMs += t[k] - t[k - 1];
  const powerMin = powerMs / 60_000;

  const [hover, setHover] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  function onMove(e: React.PointerEvent) {
    const r = svgRef.current?.getBoundingClientRect();
    if (!r) return;
    const ms = from + (((e.clientX - r.left) / r.width) * W - PAD.l) / PW * (to - from);
    let best = 0;
    for (let k = 1; k < t.length; k++) if (Math.abs(t[k] - ms) < Math.abs(t[best] - ms)) best = k;
    setHover(best);
  }

  const hp = hover === null ? null : pts[hover];
  const hx = hover === null ? 0 : x(t[hover]);

  return (
    <div className="space-y-3">
      <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
        <Stat label="ต่ำสุด" value={`${Math.min(...pcts)}%`} warn={Math.min(...pcts) < LOW_PCT} />
        <Stat label="สูงสุด" value={`${Math.max(...pcts)}%`} />
        <Stat label="เสียบไฟรวม" value={powerMin >= 60 ? `${(powerMin / 60).toFixed(1)} ชม.` : `${Math.round(powerMin)} นาที`} />
        <Stat label="อุณหภูมิสูงสุด" value={temps.length ? `${Math.max(...temps).toFixed(1)} °C` : "—"} />
      </dl>

      <div className="flex flex-wrap items-center gap-4 text-xs text-gray-600" aria-hidden>
        {STATE_ORDER.filter((st) => st !== "unknown" || segs.some((g) => g.state === "unknown")).map((st) => (
          <span key={st} className="flex items-center gap-1.5">
            <span className={`inline-block h-[3px] w-4 rounded ${POWER[st].bg}`} /> {POWER[st].label}
          </span>
        ))}
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-4 border-t-[1.5px] border-dashed border-gray-500" /> แบตต่ำ ({LOW_PCT}%)
        </span>
      </div>

      <div className="relative" ref={wrapRef}>
        <svg
          ref={svgRef}
          width={W}
          height={H}
          viewBox={`0 0 ${W} ${H}`}
          className="block max-w-full touch-none select-none"
          role="img"
          aria-label={`กราฟแบตเตอรี่ ${h.days === 1 ? "24 ชั่วโมง" : `${h.days} วัน`} ต่ำสุด ${Math.min(...pcts)}% สูงสุด ${Math.max(...pcts)}%`}
          onPointerMove={onMove}
          onPointerDown={onMove}
          onPointerLeave={() => setHover(null)}
        >
          {[0, 50, 100].map((v) => (
            <g key={v}>
              <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} className="stroke-gray-200" strokeWidth={1} />
              <text x={PAD.l - 6} y={y(v)} dy="0.32em" textAnchor="end" className="fill-gray-500 text-[11px]">
                {v}%
              </text>
            </g>
          ))}
          <line x1={PAD.l} x2={W - PAD.r} y1={y(LOW_PCT)} y2={y(LOW_PCT)} className="stroke-gray-500" strokeWidth={1.5} strokeDasharray="4 3" />
          <text x={PAD.l - 6} y={y(LOW_PCT)} dy="0.32em" textAnchor="end" className="fill-gray-600 text-[11px]">
            {LOW_PCT}%
          </text>
          {timeTicks(from, to, h.days, W < 480).map((ms) => (
            <text key={ms} x={x(ms)} y={H - 8} textAnchor="middle" className="fill-gray-500 text-[11px]">
              {h.days <= 1 ? fmtTime(ms) : fmtDay(ms)}
            </text>
          ))}
          {segs.map((s, k) => (
            <path key={k} d={s.d} fill="none" className={POWER[s.state].stroke} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" data-power={s.state} />
          ))}
          {lone.map((k) => (
            <circle key={k} cx={x(t[k])} cy={y(pts[k].pct)} r={2} className={POWER[powerState(pts[k])].fill} />
          ))}
          {hp && (
            <g pointerEvents="none">
              <line x1={hx} x2={hx} y1={PAD.t} y2={PAD.t + PH} className="stroke-gray-400" strokeWidth={1} />
              <circle cx={hx} cy={y(hp.pct)} r={4.5} className={`${POWER[powerState(hp)].fill} stroke-white`} strokeWidth={2} />
            </g>
          )}
        </svg>
        {hp && hover !== null && (
          <div
            className={`pointer-events-none absolute z-10 w-44 ${y(hp.pct) < PAD.t + PH / 2 ? "bottom-8" : "top-1"} rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs shadow-md`}
            style={hx / W > 0.6 ? { right: `${(1 - hx / W) * 100 + 1.5}%` } : { left: `${(hx / W) * 100 + 1.5}%` }}
            data-testid="battery-tooltip"
          >
            <div className="text-gray-500">{fmtFull(t[hover])}</div>
            <div className="mt-0.5 text-sm font-medium text-gray-900">{hp.pct}%</div>
            <div className="flex items-center gap-1.5 text-gray-600">
              <span className={`inline-block h-2 w-2 rounded-full ${POWER[powerState(hp)].bg}`} />
              {POWER[powerState(hp)].label}
            </div>
            {hp.tempC !== null && <div className="text-gray-600">{hp.tempC.toFixed(1)} °C</div>}
            {hp.onRoute && <div className="text-gray-600">เปิดเส้นทางอยู่</div>}
          </div>
        )}
      </div>
      {h.bucketMin > 0 && <p className="text-xs text-gray-400">แต่ละจุดเป็นค่าเฉลี่ย {h.bucketMin === 60 ? "1 ชั่วโมง" : `${h.bucketMin} นาที`}</p>}

      <details className="text-xs">
        <summary className="cursor-pointer text-gray-600">ดูเป็นตาราง</summary>
        <div className="mt-2 max-h-56 overflow-auto rounded-xl border border-gray-200">
          <table className="w-full text-left">
            <thead className="sticky top-0 bg-gray-50 text-gray-600">
              <tr>
                <th className="px-2 py-1 font-medium">เวลา</th>
                <th className="px-2 py-1 text-right font-medium">แบต</th>
                <th className="px-2 py-1 font-medium">เสียบไฟ</th>
                <th className="px-2 py-1 font-medium">ต่อจอ</th>
                <th className="px-2 py-1 text-right font-medium">°C</th>
              </tr>
            </thead>
            <tbody>
              {pts
                .map((p, k) => ({ p, ms: t[k] }))
                .reverse()
                .map(({ p, ms }) => (
                  <tr key={ms} className="border-t border-gray-100">
                    <td className="px-2 py-1 whitespace-nowrap">{fmtFull(ms)}</td>
                    <td className="px-2 py-1 text-right tabular-nums">{p.pct}%</td>
                    <td className="px-2 py-1">{p.power === null ? "—" : p.power ? "ใช่" : "ไม่"}</td>
                    <td className="px-2 py-1">{p.dongle === null ? "—" : p.dongle ? "ต่อ" : "ไม่"}</td>
                    <td className="px-2 py-1 text-right tabular-nums">{p.tempC?.toFixed(1) ?? "—"}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

function Stat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="rounded-xl bg-gray-50 px-3 py-2">
      <dt className="text-gray-500">{label}</dt>
      <dd className={`mt-0.5 text-sm font-medium tabular-nums ${warn ? "text-red-700" : "text-gray-900"}`}>{value}</dd>
    </div>
  );
}
