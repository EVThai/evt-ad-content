"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { WorkflowAction } from "@/server/workflow";

const PRIMARY: readonly WorkflowAction[] = ["submit", "approve", "resume"];

export function WorkflowPanel({
  campaignId,
  actions,
  labels,
  reviewNote,
  projectApprovals,
}: {
  campaignId: string;
  actions: WorkflowAction[];
  labels: Record<WorkflowAction, string>;
  reviewNote: string | null;
  projectApprovals: { projectName: string; status: "pending" | "approved" | "rejected"; note: string | null }[];
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(action: WorkflowAction) {
    let note: string | undefined;
    if (action === "reject") {
      const n = prompt("เหตุผลที่ปฏิเสธ (ผู้สร้างแคมเปญจะเห็นข้อความนี้)");
      if (!n?.trim()) return;
      note = n.trim();
    } else if (action === "end" && !confirm("จบแคมเปญ? อุปกรณ์จะหยุดเล่นในรอบ sync ถัดไป และเปิดกลับไม่ได้")) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/campaigns/${campaignId}/transition`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, note }),
      });
      if (!res.ok) setError(((await res.json().catch(() => ({}))) as { message?: string }).message ?? "ไม่สำเร็จ");
      else router.refresh();
    } catch {
      setError("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้");
    }
    setBusy(false);
  }

  const APPROVAL_LABELS = { pending: "รอโครงการอนุมัติ", approved: "โครงการอนุมัติแล้ว", rejected: "โครงการปฏิเสธ" } as const;
  if (!actions.length && !reviewNote && !projectApprovals.length) return null;
  return (
    <section className="mt-6 space-y-3 rounded-2xl border border-gray-100 bg-white shadow-sm p-5">
      {reviewNote && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          <span className="font-medium">หมายเหตุจากผู้อนุมัติ:</span> {reviewNote}
        </p>
      )}
      {projectApprovals.length > 0 && (
        <ul className="space-y-1 text-sm">
          {projectApprovals.map((a) => (
            <li key={a.projectName}>
              {a.projectName}: <span className={a.status === "approved" ? "text-emerald-700" : a.status === "rejected" ? "text-red-700" : "text-amber-700"}>{APPROVAL_LABELS[a.status]}</span>
              {a.note ? ` — ${a.note}` : ""}
            </li>
          ))}
        </ul>
      )}
      {actions.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {actions.map((a) => (
            <button
              key={a}
              type="button"
              disabled={busy}
              onClick={() => run(a)}
              className={
                PRIMARY.includes(a)
                  ? "rounded-xl bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-60"
                  : "rounded-xl border border-gray-300 px-4 py-2 text-sm hover:bg-gray-50 disabled:opacity-60"
              }
            >
              {labels[a]}
            </button>
          ))}
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
    </section>
  );
}
