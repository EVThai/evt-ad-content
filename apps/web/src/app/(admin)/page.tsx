// หน้าแรกหลังบ้าน — สิ่งที่ต้องทำตาม role (อุปกรณ์เงียบ, งานรออนุมัติ) + การ์ดเมนู
import Link from "next/link";
import { SILENT_HOURS } from "@evt/ad-shared";
import { recentLoginFailures } from "@/server/audit-log";
import { listCampaigns } from "@/server/campaigns";
import { requireUser } from "@/server/page-auth";
import { listApprovals } from "@/server/routes/admin-approvals";
import { listDevices } from "@/server/routes/admin-devices";
import { isApprover } from "@/server/workflow";
import { navFor } from "./nav";

export default async function Home() {
  const user = await requireUser();
  const seesDevices = user.role === "super_admin" || user.role === "project_admin";
  const [devices, approvals, campaigns, loginFailures] = await Promise.all([
    seesDevices ? listDevices(user) : Promise.resolve([]),
    seesDevices ? listApprovals(user) : Promise.resolve([]),
    isApprover(user) ? listCampaigns(user) : Promise.resolve([]),
    // login ไม่สำเร็จไม่ผูกโครงการ — เตือนเฉพาะผู้ดูแลระบบ (AD-157)
    user.role === "super_admin" ? recentLoginFailures() : Promise.resolve(0),
  ]);
  const alerts = [
    {
      n: devices.filter((d) => d.active && d.health === "silent").length,
      text: `อุปกรณ์เงียบเกิน ${SILENT_HOURS} ชั่วโมง`,
      href: "/devices",
      tone: "border-red-200 bg-red-50 text-red-800",
    },
    {
      n: campaigns.filter((c) => c.status === "review").length,
      text: "แคมเปญรออนุมัติ",
      href: "/campaigns",
      tone: "border-amber-200 bg-amber-50 text-amber-900",
    },
    {
      n: approvals.filter((a) => a.status === "pending").length,
      text: "โฆษณารอโครงการอนุมัติ",
      href: "/approvals",
      tone: "border-amber-200 bg-amber-50 text-amber-900",
    },
    {
      n: loginFailures,
      text: "ครั้งที่เข้าสู่ระบบไม่สำเร็จใน 24 ชม.",
      href: "/audit?action=login_failed",
      tone: "border-gray-200 bg-white text-gray-800",
    },
  ].filter((a) => a.n > 0);

  return (
    <div>
      <h1 className="text-xl font-bold text-gray-900">สวัสดี {user.displayName}</h1>
      <p className="mt-0.5 text-sm text-gray-500">ระบบบริหารโฆษณาและคอนเทนต์สำหรับโครงการเดินรถ</p>
      {alerts.length > 0 && (
        <div className="mt-6 flex flex-wrap gap-3">
          {alerts.map((a) => (
            <Link key={a.href + a.text} href={a.href} className={`rounded-lg border px-4 py-3 text-sm ${a.tone}`}>
              <span className="text-lg font-semibold tabular-nums">{a.n}</span> {a.text}
            </Link>
          ))}
        </div>
      )}
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {navFor(user.role).map((s) => (
          <Link key={s.href} href={s.href} className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm transition hover:border-brand hover:shadow-md">
            <h2 className="font-medium">{s.label}</h2>
            <p className="mt-1 text-sm text-gray-600">{s.desc}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
