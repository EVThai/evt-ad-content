import Link from "next/link";
import { notFound } from "next/navigation";
import type { MediaKind } from "@evt/ad-shared";
import { EDITABLE_STATUSES, campaignFormOptions, canManage, dateRange, getCampaign, rowToInput } from "@/server/campaigns";
import { listCreatives } from "@/server/routes/admin-creatives";
import { listMedia } from "@/server/routes/admin-media";
import { listTargets, targetableProjects } from "@/server/routes/admin-targets";
import { listCampaignApprovals } from "@/server/approvals";
import { stationAdIssues } from "@/server/manifest";
import { ACTION_LABELS, availableActions } from "@/server/workflow";
import { requireSection } from "../../section";
import { AuditHistory } from "../../audit/audit-history";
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
  const [targets, creatives] = await Promise.all([listTargets(c.id), listCreatives(c.id)]);
  // แอปจอในรถรู้แค่โครงการ + ช่วงวันที่ — แคมเปญที่ตั้งมากกว่านั้นจะไม่ถูกส่งไปจอในรถ (AD-125)
  const stationIssues = creatives.some((cr) => cr.channel === "announcer_screen") ? stationAdIssues(c, targets) : [];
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
          {canManage(user, c)
            ? c.status === "ended"
              ? "แคมเปญจบแล้ว — ดูได้อย่างเดียว"
              : "รายละเอียดแคมเปญ/พื้นที่/การเพิ่มสื่อ แก้ได้เฉพาะร่างหรือถูกปฏิเสธ · ตั้งค่าการเล่นของสื่อ (วินาที ช่วงวันที่ ลำดับ เปิด/ปิด) แก้ได้ด้านล่าง"
            : "ดูได้อย่างเดียว"}
        </p>
      )}
      <WorkflowPanel
        campaignId={c.id}
        actions={availableActions(user, c)}
        labels={ACTION_LABELS}
        reviewNote={c.reviewNote}
        projectApprovals={await listCampaignApprovals(c.id)}
      />
      {stationIssues.length > 0 && (
        <div role="status" className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm">
          <p className="font-medium">แคมเปญนี้จะไม่ขึ้นจอในรถ</p>
          <p className="mt-1 text-gray-700">แอปจอในรถรองรับแค่ช่วงวันที่และทั้งโครงการ — แคมเปญนี้{stationIssues.join(" · ")}</p>
          <p className="mt-1 text-gray-600">ถ้าต้องการให้ขึ้นจอในรถ ให้เอาเงื่อนไขเหล่านี้ออก (จอป้ายยังทำตามเงื่อนไขได้ตามปกติ)</p>
        </div>
      )}
      <CampaignForm id={c.id} status={c.status} options={options} initial={rowToInput(c)} readOnly={!editable} />
      <TargetsEditor
        campaignId={c.id}
        targets={targets}
        projects={editable ? await targetableProjects(user, c) : []}
        readOnly={!editable}
      />
      <CreativesEditor
        campaignId={c.id}
        creatives={creatives}
        media={editable && c.advertiserId ? (await listMedia(user, c.advertiserId)).filter((m) => m.ready).map((m) => ({ id: m.id, kind: m.kind as MediaKind, originalName: m.originalName })) : []}
        readOnly={!editable}
        canSetPlayback={canManage(user, c) && c.status !== "ended"}
        campaignDates={dateRange(c.startsAt, c.endsAt)}
      />
      <AuditHistory user={user} entity="campaign" entityId={c.id} />
    </div>
  );
}
