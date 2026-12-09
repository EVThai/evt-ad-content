// รายงาน Proof-of-Play (AD-401) — ฟอร์มแบบ GET (ลิงก์แชร์ได้) + ดาวน์โหลด CSV
import { bangkokYmd, listCampaigns } from "@/server/campaigns";
import { listProjects } from "@/server/projects";
import { REPORT_GROUPS, adReport, isFlat, playReport, reportQuerySchema, type AdReportRow, type ReportGroup, type ReportRow } from "@/server/reports";
import { requireSection } from "../section";
import { SearchSelect } from "../search-select";

const GROUP_LABELS: Record<ReportGroup, string> = { campaign: "แคมเปญ", ad: "ผู้ลงโฆษณา", project: "โครงการ", device: "อุปกรณ์", day: "วัน" };
const input = "mt-1 w-full rounded-xl border border-gray-300 px-3 py-2";
const num = (n: number) => n.toLocaleString("th-TH");
const duration = (sec: number) => (sec >= 3600 ? `${(sec / 3600).toFixed(1)} ชม.` : sec >= 60 ? `${Math.round(sec / 60)} นาที` : `${sec} วินาที`);
const minutes = (sec: number) => (sec / 60).toLocaleString("th-TH", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const pct = (r: { plays: number; completedPlays: number }) => (r.plays ? Math.round((r.completedPlays / r.plays) * 100) : 0);
const KIND: Record<string, string> = { image: "ภาพ", video: "วิดีโอ", audio: "เสียง" };

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { user, item } = await requireSection("/reports");
  const sp = await searchParams;
  const today = bangkokYmd(new Date());
  const raw = {
    from: sp.from || `${today.slice(0, 8)}01`,
    to: sp.to || today,
    groupBy: sp.groupBy || "campaign",
    campaignId: sp.campaignId || undefined,
    projectCode: sp.projectCode || undefined,
  };
  const parsed = reportQuerySchema.safeParse(raw);
  const allowedProject = !raw.projectCode || user.projectCodes === null || user.projectCodes.includes(raw.projectCode);
  const q = parsed.success && allowedProject ? parsed.data : null;
  const [flatRows, adRows, campaigns, projects] = await Promise.all([
    q && isFlat(q) ? playReport(user, q) : Promise.resolve([] as ReportRow[]),
    q && !isFlat(q) ? adReport(user, q) : Promise.resolve([] as AdReportRow[]),
    listCampaigns(user),
    listProjects(user),
  ]);
  const byAd = parsed.success && parsed.data.groupBy === "ad";
  const rows = flatRows;
  const csvHref = `/api/admin/reports/plays?${new URLSearchParams(Object.entries({ ...raw, format: "csv" }).filter(([, v]) => v) as [string, string][])}`;
  // รวมทั้งหมด: แถวเดียวต่อกลุ่ม หรือแถวรวมของผู้ลงโฆษณา (ไม่บวกซ้ำกับแถวโฆษณา/โครงการ)
  const totalOf = byAd ? adRows.filter((r) => r.level === "advertiser") : rows;
  const total = totalOf.reduce((a, r) => ({ plays: a.plays + r.plays, completed: a.completed + r.completedPlays, sec: a.sec + r.totalSeconds }), { plays: 0, completed: 0, sec: 0 });
  const hasRows = byAd ? adRows.length > 0 : rows.length > 0;

  return (
    <div>
      <h1 className="text-xl font-bold text-gray-900">{item.label}</h1>
      <p className="mt-0.5 text-sm text-gray-500">{item.desc}</p>
      <p className="mt-1 text-sm text-gray-500">สรุปจาก log ที่อุปกรณ์ส่งมา อัปเดตทุกชั่วโมง · วันตามเวลาไทย · อุปกรณ์ที่ออฟไลน์จะส่ง log ย้อนหลังเมื่อกลับมาออนไลน์</p>

      <form className="mt-6 grid gap-4 rounded-2xl border border-gray-100 bg-white shadow-sm p-5 sm:grid-cols-3 lg:grid-cols-6">
        <label className="block text-sm">
          <span className="font-medium">ตั้งแต่</span>
          <input type="date" name="from" defaultValue={raw.from} className={input} />
        </label>
        <label className="block text-sm">
          <span className="font-medium">ถึง</span>
          <input type="date" name="to" defaultValue={raw.to} className={input} />
        </label>
        <label className="block text-sm">
          <span className="font-medium">แยกตาม</span>
          <SearchSelect name="groupBy" defaultValue={raw.groupBy} options={REPORT_GROUPS.map((g) => ({ value: g, label: GROUP_LABELS[g] }))} className={input} />
        </label>
        <label className="block text-sm">
          <span className="font-medium">แคมเปญ</span>
          <SearchSelect
            name="campaignId"
            defaultValue={raw.campaignId ?? ""}
            emptyLabel="ทั้งหมด"
            options={campaigns.map((c) => ({ value: c.id, label: c.name }))}
            className={input}
          />
        </label>
        <label className="block text-sm">
          <span className="font-medium">โครงการ</span>
          <SearchSelect
            name="projectCode"
            defaultValue={raw.projectCode ?? ""}
            emptyLabel="ทั้งหมด"
            options={projects.map((p) => ({ value: p.code, label: `${p.name} (${p.code})` }))}
            className={input}
          />
        </label>
        <div className="flex items-end gap-2">
          <button type="submit" className="rounded-xl bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark">
            ดูรายงาน
          </button>
          {parsed.success && hasRows && (
            <a href={csvHref} className="rounded-xl border border-gray-300 px-3 py-2 text-sm hover:bg-gray-50">
              CSV
            </a>
          )}
        </div>
      </form>

      {!parsed.success ? (
        <p role="alert" className="mt-4 text-sm text-red-600">
          {parsed.error.issues.map((i) => i.message).join(" · ")}
        </p>
      ) : !hasRows ? (
        <p className="mt-6 text-sm text-gray-500">ไม่มีข้อมูลการเล่นในช่วงนี้</p>
      ) : byAd ? (
        <AdTable rows={adRows} total={total} />
      ) : (
        <div className="mt-6 overflow-x-auto rounded-2xl border border-gray-100 bg-white shadow-sm">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-gray-600">
              <tr>
                <th className="px-4 py-2 font-medium">{GROUP_LABELS[parsed.data.groupBy]}</th>
                <th className="px-4 py-2 text-right font-medium">เล่น (ครั้ง)</th>
                <th className="px-4 py-2 text-right font-medium">เล่นจบ</th>
                <th className="px-4 py-2 text-right font-medium">เวลาเล่นรวม</th>
                <th className="px-4 py-2 text-right font-medium">อุปกรณ์</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className="border-b border-gray-100 last:border-0">
                  <td className="px-4 py-3">
                    {r.label}
                    {r.sub && <div className="text-gray-500">{r.sub}</div>}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{num(r.plays)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {num(r.completedPlays)} <span className="text-gray-400">({r.plays ? Math.round((r.completedPlays / r.plays) * 100) : 0}%)</span>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{duration(r.totalSeconds)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{num(r.devices)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-gray-200 bg-gray-50 font-medium">
              <tr>
                <td className="px-4 py-2">รวม</td>
                <td className="px-4 py-2 text-right tabular-nums">{num(total.plays)}</td>
                <td className="px-4 py-2 text-right tabular-nums">{num(total.completed)}</td>
                <td className="px-4 py-2 text-right tabular-nums">{duration(total.sec)}</td>
                <td className="px-4 py-2" />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}

/**
 * รายงานตามผู้ลงโฆษณา (AD-165): แถวผู้ลงโฆษณา (รวม) → โฆษณาแต่ละชิ้น (รวมทุกโครงการ) → แยกโครงการ
 * อุปกรณ์นับไม่ซ้ำในแต่ละระดับ จึงไม่ใช่ผลบวกของแถวย่อย
 */
function AdTable({ rows, total }: { rows: AdReportRow[]; total: { plays: number; completed: number; sec: number } }) {
  const th = "px-4 py-2 text-right font-medium";
  const td = "px-4 py-2.5 text-right tabular-nums";
  return (
    <div className="mt-6 overflow-x-auto rounded-2xl border border-gray-100 bg-white shadow-sm">
      <table className="w-full min-w-[760px] text-left text-sm" aria-label="รายงานตามผู้ลงโฆษณา">
        <thead className="border-b border-gray-200 bg-gray-50 text-gray-600">
          <tr>
            <th className="px-4 py-2 font-medium">ผู้ลงโฆษณา / โฆษณา / โครงการ</th>
            <th className={th}>เล่น (ครั้ง)</th>
            <th className={th}>เล่นจบ</th>
            <th className={th}>เวลาเล่น (นาที)</th>
            <th className={th}>อุปกรณ์</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const nums = (
              <>
                <td className={td}>{num(r.plays)}</td>
                <td className={td}>
                  {num(r.completedPlays)} <span className="text-gray-400">({pct(r)}%)</span>
                </td>
                <td className={td}>{minutes(r.totalSeconds)}</td>
                <td className={td}>{num(r.devices)}</td>
              </>
            );
            if (r.level === "advertiser")
              return (
                <tr key={r.key} data-level="advertiser" className="border-t border-gray-200 bg-brand/5 font-medium first:border-t-0">
                  <td className="px-4 py-2.5">{r.advertiserName}</td>
                  {nums}
                </tr>
              );
            if (r.level === "ad")
              return (
                <tr key={r.key} data-level="ad" className="border-t border-gray-100">
                  <td className="py-2.5 pr-4 pl-8">
                    <span className="font-medium">{r.adLabel}</span>
                    {r.mediaKind && <span className="ml-2 rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600">{KIND[r.mediaKind] ?? r.mediaKind}</span>}
                    <div className="text-xs text-gray-500">แคมเปญ {r.campaignName}</div>
                  </td>
                  {nums}
                </tr>
              );
            return (
              <tr key={r.key} data-level="project" className="text-gray-600">
                <td className="py-1.5 pr-4 pl-14 text-xs">
                  <span className="text-gray-400">└</span> {r.projectName}
                </td>
                {nums}
              </tr>
            );
          })}
        </tbody>
        <tfoot className="border-t border-gray-200 bg-gray-50 font-medium">
          <tr>
            <td className="px-4 py-2">รวม</td>
            <td className={td}>{num(total.plays)}</td>
            <td className={td}>{num(total.completed)}</td>
            <td className={td}>{minutes(total.sec)}</td>
            <td className="px-4 py-2" />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
