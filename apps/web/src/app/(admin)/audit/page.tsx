// บันทึกการใช้งาน (AD-156) — ฟอร์มแบบ GET (ลิงก์แชร์ได้) · หน้าละ 50 แถว เลื่อนด้วย cursor · ส่งออก CSV
import Link from "next/link";
import { AUDIT_ACTIONS, AUDIT_ACTORS, AUDIT_ENTITIES } from "@/server/audit";
import { AUDIT_ACTOR_LABELS, actionLabel, entityLabel } from "@/server/audit-labels";
import { AUDIT_CSV_MAX_ROWS, auditQuerySchema, auditUsers, listAudit } from "@/server/audit-log";
import { bangkokYmd } from "@/server/campaigns";
import { listProjects } from "@/server/projects";
import { requireSection } from "../section";
import { SearchSelect } from "../search-select";
import { AuditTable } from "./audit-table";

const input = "mt-1 w-full rounded-xl border border-gray-300 px-3 py-2";

export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { user, item } = await requireSection("/audit");
  const sp = await searchParams;
  const today = bangkokYmd(new Date());
  const weekAgo = bangkokYmd(new Date(Date.now() - 6 * 86400e3));
  // มาจาก "ดูทั้งหมด" ในส่วนประวัติ = ไม่จำกัดช่วงวันที่เป็นค่าเริ่มต้น
  const history = !!sp.entityId;
  const raw: Record<string, string> = {
    from: sp.from ?? (history ? "" : weekAgo),
    to: sp.to ?? (history ? "" : today),
    entityId: sp.entityId ?? "",
    userId: sp.userId ?? "",
    actor: sp.actor ?? "",
    entity: sp.entity ?? "",
    action: sp.action ?? "",
    projectCode: sp.projectCode ?? "",
    q: sp.q ?? "",
    hideAuth: sp.hideAuth ?? "",
  };
  const parsed = auditQuerySchema.safeParse({ ...raw, cursor: sp.cursor });
  const allowedProject = !raw.projectCode || user.projectCodes === null || user.projectCodes.includes(raw.projectCode);
  const [page, users, projects] = await Promise.all([
    parsed.success && allowedProject ? listAudit(user, parsed.data) : Promise.resolve({ rows: [], nextCursor: null }),
    auditUsers(user),
    listProjects(user),
  ]);
  const qs = (extra: Record<string, string | number | undefined>) =>
    new URLSearchParams(Object.entries({ ...raw, ...extra }).filter(([, v]) => v !== undefined && v !== "") as [string, string][]).toString();

  return (
    <div>
      <h1 className="text-xl font-bold text-gray-900">{item.label}</h1>
      <p className="mt-0.5 text-sm text-gray-500">{item.desc}</p>
      <p className="mt-1 text-sm text-gray-500">
        เวลาตามเวลาไทย · เก็บการแก้ข้อมูล 2 ปี และการเข้า/ออกระบบ 180 วัน · แก้ไขหรือลบบันทึกไม่ได้
        {user.projectCodes !== null && " · คุณเห็นเฉพาะบันทึกของโครงการที่ดูแลและสิ่งที่คุณทำเอง"}
      </p>

      <form className="mt-6 grid gap-4 rounded-2xl border border-gray-100 bg-white p-5 shadow-sm sm:grid-cols-2 lg:grid-cols-4">
        {history && (
          <p className="text-sm sm:col-span-2 lg:col-span-4">
            <input type="hidden" name="entityId" value={raw.entityId} />
            <span className="rounded-full bg-brand/10 px-3 py-1 text-brand">เฉพาะประวัติของรายการเดียว (รหัส {raw.entityId.slice(0, 8)})</span>{" "}
            <Link href="/audit" className="text-gray-500 hover:underline">
              ดูทุกรายการ
            </Link>
          </p>
        )}
        <label className="block text-sm">
          <span className="font-medium">ตั้งแต่</span>
          <input type="date" name="from" defaultValue={raw.from} className={input} />
        </label>
        <label className="block text-sm">
          <span className="font-medium">ถึง</span>
          <input type="date" name="to" defaultValue={raw.to} className={input} />
        </label>
        <label className="block text-sm">
          <span className="font-medium">ผู้ใช้</span>
          <SearchSelect name="userId" defaultValue={raw.userId} emptyLabel="ทั้งหมด" options={users.map((u) => ({ value: u.id, label: u.name }))} className={input} />
        </label>
        <label className="block text-sm">
          <span className="font-medium">โครงการ</span>
          <SearchSelect
            name="projectCode"
            defaultValue={raw.projectCode}
            emptyLabel="ทั้งหมด"
            options={projects.map((p) => ({ value: p.code, label: `${p.name} (${p.code})` }))}
            className={input}
          />
        </label>
        <label className="block text-sm">
          <span className="font-medium">ประเภทรายการ</span>
          <SearchSelect name="entity" defaultValue={raw.entity} emptyLabel="ทั้งหมด" options={AUDIT_ENTITIES.filter((e) => e !== "user").map((e) => ({ value: e, label: entityLabel(e) }))} className={input} />
        </label>
        <label className="block text-sm">
          <span className="font-medium">การกระทำ</span>
          <SearchSelect name="action" defaultValue={raw.action} emptyLabel="ทั้งหมด" options={AUDIT_ACTIONS.map((a) => ({ value: a, label: actionLabel(a) }))} className={input} />
        </label>
        <label className="block text-sm">
          <span className="font-medium">ผู้ทำ</span>
          <SearchSelect name="actor" defaultValue={raw.actor} emptyLabel="ทั้งหมด" options={AUDIT_ACTORS.map((a) => ({ value: a, label: AUDIT_ACTOR_LABELS[a] }))} className={input} />
        </label>
        <label className="block text-sm">
          <span className="font-medium">ค้นหา</span>
          <input type="search" name="q" defaultValue={raw.q} placeholder="ชื่อรายการ / รายละเอียด / รหัส" className={input} />
        </label>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-4">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="hideAuth" value="1" defaultChecked={raw.hideAuth === "1"} className="h-4 w-4 rounded border-gray-300" />
            ซ่อนการเข้า/ออกระบบ
          </label>
          <div className="ml-auto flex gap-2">
            <Link href="/audit" className="rounded-xl border border-gray-300 px-3 py-2 text-sm hover:bg-gray-50">
              ล้างตัวกรอง
            </Link>
            <button type="submit" className="rounded-xl bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark">
              ค้นหา
            </button>
            {parsed.success && page.rows.length > 0 && (
              <a href={`/api/admin/audit/export.csv?${qs({})}`} className="rounded-xl border border-gray-300 px-3 py-2 text-sm hover:bg-gray-50" title={`สูงสุด ${AUDIT_CSV_MAX_ROWS.toLocaleString("th-TH")} แถว`}>
                CSV
              </a>
            )}
          </div>
        </div>
      </form>

      {!parsed.success ? (
        <p role="alert" className="mt-4 text-sm text-red-600">
          {parsed.error.issues.map((i) => i.message).join(" · ")}
        </p>
      ) : (
        <>
          <AuditTable rows={page.rows} />
          {(page.nextCursor || sp.cursor) && (
            <div className="mt-4 flex justify-between text-sm">
              {sp.cursor ? (
                <Link href={`/audit?${qs({})}`} className="text-brand hover:underline">
                  ← กลับไปรายการล่าสุด
                </Link>
              ) : (
                <span />
              )}
              {page.nextCursor && (
                <Link href={`/audit?${qs({ cursor: page.nextCursor })}`} className="text-brand hover:underline">
                  เก่ากว่า →
                </Link>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
