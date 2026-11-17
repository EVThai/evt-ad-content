"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { USER_ROLES, type UserRole } from "@evt/ad-shared";
import type { UserListItem } from "@/server/users";

type Project = { code: string; name: string };
/** evtMode = login ด้วยบัญชี EVT Staff Portal: ระบุ username แทนอีเมล · ไม่มีรหัสในระบบนี้ */
type Props = { users: UserListItem[]; projects: Project[]; roleLabels: Record<UserRole, string>; meId: string; evtMode: boolean };
/** ฟอร์มสร้าง/แก้ไข — id = null คือสร้างใหม่ */
type Draft = { id: string | null; ident: string; displayName: string; role: UserRole; projectCodes: string[] };

const input = "mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 focus:border-brand focus:ring-2 focus:ring-brand focus:outline-none";
const btn = "rounded-xl border border-gray-300 px-3 py-1 text-sm hover:bg-gray-50 disabled:opacity-60";
const fmt = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "medium", timeStyle: "short" }) : "—";

/** ชื่อบัญชีที่ใช้ login */
const identOf = (u: UserListItem) => u.evtUsername ?? u.email ?? "";

export function UsersManager({ users, projects, roleLabels, meId, evtMode }: Props) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** รหัสชั่วคราวที่เพิ่งออก — แสดงครั้งเดียว */
  const [issued, setIssued] = useState<{ email: string; password: string } | null>(null);
  const projectName = new Map(projects.map((p) => [p.code, p.name]));

  async function call(url: string, method: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, {
        method,
        headers: body ? { "content-type": "application/json" } : {},
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string; temporaryPassword?: string };
      if (!res.ok) {
        setError(data.message ?? "บันทึกไม่สำเร็จ");
        return null;
      }
      router.refresh();
      return data;
    } catch {
      setError("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const projectCodes = draft.role === "project_admin" ? draft.projectCodes : [];
    if (draft.id === null) {
      const ident = evtMode ? { evtUsername: draft.ident } : { email: draft.ident };
      const r = await call("/api/admin/users", "POST", { ...ident, displayName: draft.displayName, role: draft.role, projectCodes });
      if (r?.temporaryPassword) setIssued({ email: draft.ident, password: r.temporaryPassword });
      if (r) setDraft(null);
    } else {
      const r = await call(`/api/admin/users/${draft.id}`, "PATCH", { displayName: draft.displayName, role: draft.role, projectCodes });
      if (r) setDraft(null);
    }
  }

  async function toggleActive(u: UserListItem) {
    if (!confirm(u.active ? `ปิดบัญชี ${identOf(u)}? (ออกจากระบบทันที)` : `เปิดบัญชี ${identOf(u)}?`)) return;
    await call(`/api/admin/users/${u.id}`, "PATCH", { active: !u.active });
  }

  async function resetPassword(u: UserListItem) {
    if (!confirm(`รีเซ็ตรหัสผ่านของ ${identOf(u)}? รหัสเดิมจะใช้ไม่ได้และออกจากระบบทุกเครื่อง`)) return;
    const r = await call(`/api/admin/users/${u.id}/reset-password`, "POST");
    if (r?.temporaryPassword) setIssued({ email: identOf(u), password: r.temporaryPassword });
  }

  return (
    <div className="mt-6 space-y-4">
      {issued && (
        <div role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm">
          <p className="font-medium">รหัสผ่านชั่วคราวของ {issued.email} (แสดงครั้งเดียว)</p>
          <p className="mt-2 font-mono text-base select-all">{issued.password}</p>
          <p className="mt-2 text-gray-600">ส่งให้เจ้าของบัญชีทางช่องทางที่ปลอดภัย · ผู้ใช้ต้องตั้งรหัสใหม่ตอน login ครั้งแรก</p>
          <button type="button" className={`${btn} mt-3`} onClick={() => setIssued(null)}>
            ปิด
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}

      {draft ? (
        <form onSubmit={save} className="space-y-4 rounded-2xl border border-gray-100 bg-white shadow-sm p-5">
          <h2 className="font-medium">{draft.id ? "แก้ไขผู้ใช้" : "เพิ่มผู้ใช้"}</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="text-sm font-medium">{evtMode ? "ชื่อผู้ใช้ EVT Staff Portal" : "อีเมล"}</span>
              <input
                type={evtMode ? "text" : "email"}
                required
                disabled={draft.id !== null}
                value={draft.ident}
                onChange={(e) => setDraft({ ...draft, ident: e.target.value })}
                className={`${input} disabled:bg-gray-100`}
              />
            </label>
            <label className="block">
              <span className="text-sm font-medium">ชื่อที่แสดง</span>
              <input required maxLength={100} value={draft.displayName} onChange={(e) => setDraft({ ...draft, displayName: e.target.value })} className={input} />
            </label>
            <label className="block">
              <span className="text-sm font-medium">บทบาท</span>
              <select
                value={draft.role}
                disabled={draft.id === meId}
                onChange={(e) => setDraft({ ...draft, role: e.target.value as UserRole })}
                className={`${input} disabled:bg-gray-100`}
              >
                {USER_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {roleLabels[r]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {draft.role === "project_admin" && (
            <fieldset>
              <legend className="text-sm font-medium">โครงการที่ดูแล</legend>
              {projects.length === 0 ? (
                <p className="mt-1 text-sm text-gray-500">ยังไม่มีโครงการ — รอ sync จาก evt-fleet-mangement (AD-006)</p>
              ) : (
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {projects.map((p) => (
                    <label key={p.code} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={draft.projectCodes.includes(p.code)}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            projectCodes: e.target.checked ? [...draft.projectCodes, p.code] : draft.projectCodes.filter((c) => c !== p.code),
                          })
                        }
                      />
                      {p.name} <span className="text-gray-400">({p.code})</span>
                    </label>
                  ))}
                </div>
              )}
            </fieldset>
          )}
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className="rounded-xl bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-60">
              {busy ? "กำลังบันทึก…" : "บันทึก"}
            </button>
            <button type="button" className={btn} onClick={() => setDraft(null)}>
              ยกเลิก
            </button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          className="rounded-xl bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark"
          onClick={() => {
            setError(null);
            setDraft({ id: null, ident: "", displayName: "", role: "sales", projectCodes: [] });
          }}
        >
          เพิ่มผู้ใช้
        </button>
      )}

      <div className="overflow-x-auto rounded-2xl border border-gray-100 bg-white shadow-sm">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="border-b border-gray-200 bg-gray-50 text-gray-600">
            <tr>
              <th className="px-4 py-2 font-medium">ผู้ใช้</th>
              <th className="px-4 py-2 font-medium">บทบาท / โครงการ</th>
              <th className="px-4 py-2 font-medium">สถานะ</th>
              <th className="px-4 py-2 font-medium">เข้าระบบล่าสุด</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className={`border-b border-gray-100 last:border-0 ${u.active ? "" : "text-gray-400"}`}>
                <td className="px-4 py-3">
                  <div className="font-medium">{u.displayName}</div>
                  <div className="text-gray-500">{identOf(u)}</div>
                </td>
                <td className="px-4 py-3">
                  {roleLabels[u.role]}
                  {u.projectCodes.length > 0 && (
                    <div className="text-gray-500">{u.projectCodes.map((c) => projectName.get(c) ?? c).join(", ")}</div>
                  )}
                </td>
                <td className="px-4 py-3">
                  {u.active ? "ใช้งาน" : "ปิดแล้ว"}
                  {u.active && u.mustChangePassword && <div className="text-amber-700">รอตั้งรหัสใหม่</div>}
                </td>
                <td className="px-4 py-3">{fmt(u.lastLoginAt)}</td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      className={btn}
                      disabled={busy}
                      onClick={() => {
                        setError(null);
                        setDraft({ id: u.id, ident: identOf(u), displayName: u.displayName, role: u.role, projectCodes: u.projectCodes });
                      }}
                    >
                      แก้ไข
                    </button>
                    {u.id !== meId && (
                      <>
                        {!evtMode && (
                          <button type="button" className={btn} disabled={busy} onClick={() => resetPassword(u)}>
                            รีเซ็ตรหัส
                          </button>
                        )}
                        <button type="button" className={btn} disabled={busy} onClick={() => toggleActive(u)}>
                          {u.active ? "ปิดบัญชี" : "เปิดบัญชี"}
                        </button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
