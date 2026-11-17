import { listApprovals } from "@/server/routes/admin-approvals";
import { requireSection } from "../section";
import { ApprovalsInbox } from "./approvals-inbox";

export default async function ApprovalsPage() {
  const { user, item } = await requireSection("/approvals");
  const approvals = await listApprovals(user);
  return (
    <div>
      <h1 className="text-2xl font-semibold">{item.label}</h1>
      <p className="mt-1 text-slate-600">โฆษณาที่ EVT อนุมัติแล้วและจะลงในโครงการ — ขึ้นจอ/เสียงในโครงการเมื่อโครงการอนุมัติเท่านั้น</p>
      <ApprovalsInbox approvals={approvals} />
    </div>
  );
}
