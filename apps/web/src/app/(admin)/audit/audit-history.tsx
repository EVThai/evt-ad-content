// ส่วน "ประวัติ" ท้ายหน้ารายการ (AD-157) — 10 รายการล่าสุดของรายการนี้ + รายการลูก (เช่น สื่อในแคมเปญ)
// แสดงเฉพาะ role ที่มีเมนูบันทึกการใช้งาน · สิทธิ์ต่อแถวใช้กฎเดียวกับหน้า /audit
import Link from "next/link";
import type { AuditEntity } from "@/server/audit";
import { auditQuerySchema, listAudit } from "@/server/audit-log";
import type { SessionUser } from "@/server/auth";
import { NAV } from "../nav";
import { AuditTable } from "./audit-table";

const LIMIT = 10;

export async function AuditHistory({ user, entity, entityId }: { user: SessionUser; entity: AuditEntity; entityId: string }) {
  if (!NAV.find((n) => n.href === "/audit")?.roles.includes(user.role)) return null;
  const q = auditQuerySchema.parse({ entity, entityId, limit: LIMIT });
  const { rows, nextCursor } = await listAudit(user, q);
  return (
    <section className="mt-10">
      <div className="flex items-baseline justify-between">
        <h2 className="text-lg font-semibold text-gray-900">ประวัติ</h2>
        {nextCursor && (
          <Link href={`/audit?${new URLSearchParams({ entity, entityId, from: "", to: "" })}`} className="text-sm text-brand hover:underline">
            ดูทั้งหมด →
          </Link>
        )}
      </div>
      <AuditTable rows={rows} showEntity={false} />
    </section>
  );
}
