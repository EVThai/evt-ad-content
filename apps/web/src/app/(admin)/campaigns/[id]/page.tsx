import Link from "next/link";
import { notFound } from "next/navigation";
import type { MediaKind } from "@evt/ad-shared";
import { EDITABLE_STATUSES, campaignFormOptions, canManage, getCampaign, rowToInput } from "@/server/campaigns";
import { listCreatives } from "@/server/routes/admin-creatives";
import { listMedia } from "@/server/routes/admin-media";
import { listTargets, targetableProjects } from "@/server/routes/admin-targets";
import { listCampaignApprovals } from "@/server/approvals";
import { ACTION_LABELS, availableActions } from "@/server/workflow";
import { requireSection } from "../../section";
import { CampaignForm } from "../campaign-form";
import { STATUS_LABELS, STATUS_STYLES } from "../labels";
import { CreativesEditor } from "./creatives-editor";
import { TargetsEditor } from "./targets-editor";
import { WorkflowPanel } from "./workflow-panel";

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requireSection("/campaigns");
  const c = await getCampaign(user, (await params).id);
  if (!c) notFound();
  const options = await campaignFormOptions(user);
  const editable = canManage(user, c) && EDITABLE_STATUSES.includes(c.status);
  return (
    <div>
      <Link href="/campaigns" className="text-sm text-brand hover:underline">
        ← แคมเปญทั้งหมด
      </Link>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-bold text-gray-900">{c.name}</h1>
        <span className={`rounded-full px-2 py-0.5 text-xs ${STATUS_STYLES[c.status]}`}>{STATUS_LABELS[c.status]}</span>
      </div>
      {!editable && (
        <p className="mt-1 text-sm text-gray-500">
          {canManage(user, c) ? "แก้ได้เฉพาะแคมเปญที่เป็นร่างหรือถูกปฏิเสธ" : "ดูได้อย่างเดียว"}
        </p>
      )}
      <WorkflowPanel
        campaignId={c.id}
        actions={availableActions(user, c)}
        labels={ACTION_LABELS}
        reviewNote={c.reviewNote}
        projectApprovals={await listCampaignApprovals(c.id)}
      />
      <CampaignForm id={c.id} status={c.status} options={options} initial={rowToInput(c)} readOnly={!editable} />
      <TargetsEditor
        campaignId={c.id}
        targets={await listTargets(c.id)}
        projects={editable ? await targetableProjects(user, c) : []}
        readOnly={!editable}
      />
      <CreativesEditor
        campaignId={c.id}
        creatives={await listCreatives(c.id)}
        media={editable && c.advertiserId ? (await listMedia(user, c.advertiserId)).filter((m) => m.ready).map((m) => ({ id: m.id, kind: m.kind as MediaKind, originalName: m.originalName })) : []}
        readOnly={!editable}
      />
    </div>
  );
}
