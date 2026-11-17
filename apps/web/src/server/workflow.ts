// workflow สถานะแคมเปญ (AD-109) — ตารางเดียวบอกว่าใครเปลี่ยนจากสถานะไหนไปไหนได้
//   draft/rejected --submit--> review --approve--> approved <--resume-- paused
//   review --withdraw--> draft · review --reject--> rejected · approved --pause--> paused · approved/paused --end--> ended
// ผู้อนุมัติฝั่ง EVT (D-8) = ad_approver หรือ super_admin
import type { CampaignStatus } from "@evt/ad-shared";
import type { SessionUser } from "./auth";
import { canManage } from "./campaigns";

export const WORKFLOW_ACTIONS = ["submit", "withdraw", "approve", "reject", "pause", "resume", "end"] as const;
export type WorkflowAction = (typeof WORKFLOW_ACTIONS)[number];

type Who = "manager" | "approver";

const TRANSITIONS: Record<WorkflowAction, { from: readonly CampaignStatus[]; to: CampaignStatus; who: readonly Who[] }> = {
  submit: { from: ["draft", "rejected"], to: "review", who: ["manager"] },
  withdraw: { from: ["review"], to: "draft", who: ["manager"] },
  approve: { from: ["review"], to: "approved", who: ["approver"] },
  reject: { from: ["review"], to: "rejected", who: ["approver"] },
  pause: { from: ["approved"], to: "paused", who: ["manager", "approver"] },
  resume: { from: ["paused"], to: "approved", who: ["approver"] },
  end: { from: ["approved", "paused"], to: "ended", who: ["manager", "approver"] },
};

export const ACTION_LABELS: Record<WorkflowAction, string> = {
  submit: "ส่งขออนุมัติ",
  withdraw: "ถอนกลับเป็นร่าง",
  approve: "อนุมัติ",
  reject: "ปฏิเสธ",
  pause: "หยุดชั่วคราว",
  resume: "เล่นต่อ",
  end: "จบแคมเปญ",
};

export const isApprover = (u: SessionUser) => u.role === "super_admin" || u.role === "ad_approver";

type Campaign = Parameters<typeof canManage>[1] & { status: CampaignStatus };

export function canDo(u: SessionUser, c: Campaign, action: WorkflowAction) {
  const t = TRANSITIONS[action];
  if (!t.from.includes(c.status)) return false;
  return (t.who.includes("manager") && canManage(u, c)) || (t.who.includes("approver") && isApprover(u));
}

export const nextStatus = (action: WorkflowAction) => TRANSITIONS[action].to;

export const availableActions = (u: SessionUser, c: Campaign) => WORKFLOW_ACTIONS.filter((a) => canDo(u, c, a));
