import { listApprovals } from "@/server/routes/admin-approvals";
import { requireSection } from "../section";
import { ApprovalsInbox } from "./approvals-inbox";

export default async function ApprovalsPage() {
  const { user, item } = await requireSection("/approvals");
  const approvals = await listApprovals(user);
  return (
    <div>
      <h1 className="text-xl font-bold text-gray-900">{item.label}</h1>
      <p className="mt-0.5 text-sm text-gray-500">โฆษณาที่ EVT อนุมัติแล้วและจะลงในโครงการ — ขึ้นจอ/เสียงในโครงการเมื่อโครงการอนุมัติเท่านั้น</p>
      <ApprovalsInbox approvals={approvals} />
    </div>
  );
}
