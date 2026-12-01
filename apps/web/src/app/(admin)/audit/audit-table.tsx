// ตารางบันทึกการใช้งาน (AD-156) — ใช้ทั้งหน้า /audit และแท็บ "ประวัติ" ในหน้ารายการ (AD-157)
// server component ล้วน: กดแถวเปิดค่าเดิม → ค่าใหม่ด้วย <details> ไม่ต้องใช้ JS
import Link from "next/link";
import type { AuditRow } from "@/server/audit-log";
import { AUDIT_ACTOR_LABELS, actionLabel, auditEntityHref, entityLabel, fieldLabel, formatAuditValue } from "@/server/audit-labels";

const ACTION_TONE: Record<string, string> = {
  create: "bg-emerald-50 text-emerald-700",
  approve: "bg-emerald-50 text-emerald-700",
  register: "bg-emerald-50 text-emerald-700",
  update: "bg-amber-50 text-amber-800",
  rotate_key: "bg-amber-50 text-amber-800",
  delete: "bg-red-50 text-red-700",
  reject: "bg-red-50 text-red-700",
  login_failed: "bg-red-50 text-red-700",
  export: "bg-sky-50 text-sky-700",
};

const time = (iso: string) => new Date(iso).toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "short", timeStyle: "medium" });

function Actor({ r }: { r: AuditRow }) {
  if (r.actorKind === "system") return <span className="text-gray-500">⚙ {AUDIT_ACTOR_LABELS.system}</span>;
  if (r.actorKind === "device") return <span className="text-gray-500">📱 {AUDIT_ACTOR_LABELS.device}</span>;
  return <span>{r.userName ?? <span className="text-gray-400">ไม่ทราบ</span>}</span>;
}

function Changes({ changes }: { changes: NonNullable<AuditRow["changes"]> }) {
  return (
    <table className="mt-2 w-full text-xs">
      <thead className="text-gray-500">
        <tr>
          <th className="py-1 pr-3 text-left font-medium">ฟิลด์</th>
          <th className="py-1 pr-3 text-left font-medium">ค่าเดิม</th>
          <th className="py-1 text-left font-medium">ค่าใหม่</th>
        </tr>
      </thead>
      <tbody>
        {Object.entries(changes).map(([k, [before, after]]) => (
          <tr key={k} className="border-t border-gray-100 align-top">
            <td className="py-1 pr-3 text-gray-600">{fieldLabel(k)}</td>
            <td className="py-1 pr-3 text-red-700 line-through decoration-red-300">{formatAuditValue(before)}</td>
            <td className="py-1 text-emerald-700">{formatAuditValue(after)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function AuditTable({ rows, showEntity = true }: { rows: AuditRow[]; showEntity?: boolean }) {
  if (!rows.length) return <p className="mt-6 text-sm text-gray-500">ไม่พบบันทึกตามเงื่อนไขนี้</p>;
  return (
    <div className="mt-4 overflow-x-auto rounded-2xl border border-gray-100 bg-white shadow-sm">
      <table className="w-full min-w-[760px] text-left text-sm">
        <thead className="border-b border-gray-200 bg-gray-50 text-gray-600">
          <tr>
            <th className="px-4 py-2 font-medium">เวลา</th>
            <th className="px-4 py-2 font-medium">ผู้ทำ</th>
            <th className="px-4 py-2 font-medium">การกระทำ</th>
            {showEntity && <th className="px-4 py-2 font-medium">รายการ</th>}
            <th className="px-4 py-2 font-medium">รายละเอียด</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const href = auditEntityHref(r);
            return (
              <tr key={r.id} className="border-b border-gray-100 align-top last:border-0">
                <td className="whitespace-nowrap px-4 py-3 tabular-nums text-gray-600">{time(r.at)}</td>
                <td className="whitespace-nowrap px-4 py-3">
                  <Actor r={r} />
                </td>
                <td className="px-4 py-3">
                  <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${ACTION_TONE[r.action] ?? "bg-gray-100 text-gray-700"}`}>
                    {actionLabel(r.action)}
                  </span>
                </td>
                {showEntity && (
                  <td className="px-4 py-3">
                    <div className="text-xs text-gray-500">
                      {entityLabel(r.entity)}
                      {r.projectCode && <> · {r.projectCode}</>}
                    </div>
                    {r.entityLabel ? (
                      href ? (
                        <Link href={href} className="text-brand hover:underline">
                          {r.entityLabel}
                        </Link>
                      ) : (
                        r.entityLabel
                      )
                    ) : href ? (
                      <Link href={href} className="text-xs text-brand hover:underline">
                        เปิดหน้า
                      </Link>
                    ) : null}
                  </td>
                )}
                <td className="px-4 py-3 text-gray-700">
                  {r.changes ? (
                    <details>
                      <summary className="cursor-pointer marker:text-gray-400">
                        {r.detail ?? `เปลี่ยน ${Object.keys(r.changes).length} ฟิลด์`}
                      </summary>
                      <Changes changes={r.changes} />
                    </details>
                  ) : (
                    (r.detail ?? <span className="text-gray-400">—</span>)
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
