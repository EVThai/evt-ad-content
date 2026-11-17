import Link from "next/link";
import { notFound } from "next/navigation";
import { EDITABLE_STATUSES, campaignFormOptions, canManage, getCampaign, rowToInput } from "@/server/campaigns";
import { requireSection } from "../../section";
import { CampaignForm } from "../campaign-form";
import { STATUS_LABELS, STATUS_STYLES } from "../labels";

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requireSection("/campaigns");
  const c = await getCampaign(user, (await params).id);
  if (!c) notFound();
  const options = await campaignFormOptions(user);
  const editable = canManage(user, c) && EDITABLE_STATUSES.includes(c.status);
  return (
    <div>
      <Link href="/campaigns" className="text-sm text-slate-600 underline">
        ← แคมเปญทั้งหมด
      </Link>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{c.name}</h1>
        <span className={`rounded-full px-2 py-0.5 text-xs ${STATUS_STYLES[c.status]}`}>{STATUS_LABELS[c.status]}</span>
      </div>
      {!editable && (
        <p className="mt-1 text-sm text-slate-500">
          {canManage(user, c) ? "แก้ได้เฉพาะแคมเปญที่เป็นร่างหรือถูกปฏิเสธ" : "ดูได้อย่างเดียว"}
        </p>
      )}
      <CampaignForm id={c.id} status={c.status} options={options} initial={rowToInput(c)} readOnly={!editable} />
    </div>
  );
}
