import Link from "next/link";
import { KINDS_BY_ROLE, listCampaigns } from "@/server/campaigns";
import { requireSection } from "../section";
import { KIND_LABELS, STATUS_LABELS, STATUS_STYLES } from "./labels";

export default async function CampaignsPage() {
  const { user, item } = await requireSection("/campaigns");
  const campaigns = await listCampaigns(user);
  const canCreate = KINDS_BY_ROLE[user.role].length > 0;
  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{item.label}</h1>
          <p className="mt-1 text-slate-600">{item.desc}</p>
        </div>
        {canCreate && (
          <Link href="/campaigns/new" className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700">
            สร้างแคมเปญ
          </Link>
        )}
      </div>

      {campaigns.length === 0 ? (
        <p className="mt-6 text-sm text-slate-500">ยังไม่มีแคมเปญ</p>
      ) : (
        <div className="mt-6 overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2 font-medium">แคมเปญ</th>
                <th className="px-4 py-2 font-medium">ประเภท</th>
                <th className="px-4 py-2 font-medium">ช่วงวันที่</th>
                <th className="px-4 py-2 font-medium">สถานะ</th>
              </tr>
            </thead>
            <tbody>
              {campaigns.map((c) => (
                <tr key={c.id} className="border-b border-slate-100 last:border-0">
                  <td className="px-4 py-3">
                    <Link href={`/campaigns/${c.id}`} className="font-medium underline-offset-2 hover:underline">
                      {c.name}
                    </Link>
                    <div className="text-slate-500">{c.advertiserName ?? c.ownerProjectCode ?? ""}</div>
                  </td>
                  <td className="px-4 py-3">{KIND_LABELS[c.kind]}</td>
                  <td className="px-4 py-3">
                    {c.startDate} – {c.endDate ?? "ไม่กำหนด"}
                  </td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2 py-0.5 text-xs ${STATUS_STYLES[c.status]}`}>{STATUS_LABELS[c.status]}</span>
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
