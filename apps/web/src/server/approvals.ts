// การอนุมัติโฆษณารายโครงการ (campaign_project_approvals) — แถวถูกสร้างตอน EVT อนุมัติ network_ad (workflow.ts)
import { asc, eq } from "drizzle-orm";
import { getDb, schema, type Db } from "@evt/ad-db";

const s = schema;

export async function listCampaignApprovals(campaignId: string, db: Db = getDb()) {
  return db
    .select({ projectCode: s.campaignProjectApprovals.projectCode, projectName: s.projectRefs.name, status: s.campaignProjectApprovals.status, note: s.campaignProjectApprovals.note })
    .from(s.campaignProjectApprovals)
    .innerJoin(s.projectRefs, eq(s.projectRefs.projectCode, s.campaignProjectApprovals.projectCode))
    .where(eq(s.campaignProjectApprovals.campaignId, campaignId))
    .orderBy(asc(s.projectRefs.name));
}
