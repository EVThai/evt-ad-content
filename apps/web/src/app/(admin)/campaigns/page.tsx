import Link from "next/link";
import { KINDS_BY_ROLE, listCampaigns } from "@/server/campaigns";
import { requireSection } from "../section";
import { CampaignsTable } from "./campaigns-table";

export default async function CampaignsPage() {
  const { user, item } = await requireSection("/campaigns");
  const campaigns = await listCampaigns(user);
  const canCreate = KINDS_BY_ROLE[user.role].length > 0;
  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">{item.label}</h1>
          <p className="mt-0.5 text-sm text-gray-500">{item.desc}</p>
        </div>
        {canCreate && (
          <Link href="/campaigns/new" className="rounded-xl bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark">
            สร้างแคมเปญ
          </Link>
        )}
      </div>

      {campaigns.length === 0 ? (
        <p className="mt-6 text-sm text-gray-500">ยังไม่มีแคมเปญ</p>
      ) : (
        <CampaignsTable campaigns={campaigns} />
      )}
    </div>
  );
}
