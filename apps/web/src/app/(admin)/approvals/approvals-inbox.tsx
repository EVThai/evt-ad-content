"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ApprovalItem } from "@/server/routes/admin-approvals";
import { CHANNEL_LABELS } from "../campaigns/labels";

const STATUS = {
  pending: { label: "รออนุมัติ", style: "bg-amber-100 text-amber-800" },
  approved: { label: "อนุมัติแล้ว", style: "bg-emerald-100 text-emerald-800" },
  rejected: { label: "ปฏิเสธแล้ว", style: "bg-red-100 text-red-700" },
} as const;
const btn = "rounded-xl border border-gray-300 px-3 py-1 text-sm hover:bg-gray-50 disabled:opacity-60";

export function ApprovalsInbox({ approvals }: { approvals: ApprovalItem[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!approvals.length) return <p className="mt-6 text-sm text-gray-500">ไม่มีโฆษณาที่รอโครงการตัดสิน</p>;

  async function decide(a: ApprovalItem, decision: "approved" | "rejected") {
    let note: string | undefined;
    if (decision === "rejected") {
      const n = prompt(`เหตุผลที่ไม่ให้ "${a.campaign.name}" ลงใน${a.projectName}`);
      if (!n?.trim()) return;
      note = n.trim();
    }
    const key = `${a.campaignId}/${a.projectCode}`;
    setBusy(key);
    setError(null);
    try {
      const res = await fetch(`/api/admin/approvals/${a.campaignId}/${encodeURIComponent(a.projectCode)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ decision, note }),
      });
      if (!res.ok) setError(((await res.json().catch(() => ({}))) as { message?: string }).message ?? "บันทึกไม่สำเร็จ");
      else router.refresh();
    } catch {
      setError("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้");
    }
    setBusy(null);
  }

  return (
    <div className="mt-6 space-y-4">
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      {approvals.map((a) => {
        const key = `${a.campaignId}/${a.projectCode}`;
        return (
          <section key={key} className="rounded-2xl border border-gray-100 bg-white shadow-sm p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="font-medium">{a.campaign.name}</h2>
                <p className="text-sm text-gray-500">
                  {a.campaign.advertiserName ?? "—"} · {a.campaign.categoryName ?? "ไม่ระบุหมวด"} · {a.campaign.startDate} – {a.campaign.endDate ?? "ไม่กำหนด"}
                </p>
                <p className="text-sm text-gray-500">ลงใน {a.projectName}</p>
              </div>
              <span className={`rounded-full px-2 py-0.5 text-xs ${STATUS[a.status].style}`}>{STATUS[a.status].label}</span>
            </div>
            <ul className="mt-3 space-y-1 text-sm">
              {a.creatives.map((cr, i) => (
                <li key={i}>
                  <span className="text-gray-500">{CHANNEL_LABELS[cr.channel]}:</span>{" "}
                  {cr.media && (
                    <a
                      href={`/api/admin/approvals/${a.campaignId}/${encodeURIComponent(a.projectCode)}/media/${cr.media.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="underline"
                    >
                      {cr.media.originalName}
                    </a>
                  )}
                  {cr.text && ` “${cr.text}”`}
                </li>
              ))}
            </ul>
            {a.note && <p className="mt-2 text-sm text-gray-600">เหตุผล: {a.note}</p>}
            <div className="mt-4 flex gap-2">
              {a.status !== "approved" && (
                <button
                  type="button"
                  disabled={busy === key}
                  onClick={() => decide(a, "approved")}
                  className="rounded-xl bg-brand px-4 py-1.5 text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-60"
                >
                  อนุมัติให้ลงโครงการ
                </button>
              )}
              {a.status !== "rejected" && (
                <button type="button" disabled={busy === key} onClick={() => decide(a, "rejected")} className={btn}>
                  {a.status === "approved" ? "ถอนการอนุมัติ" : "ปฏิเสธ"}
                </button>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
