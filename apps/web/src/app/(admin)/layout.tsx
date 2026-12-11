// โครงหน้าหลังบ้าน — ตรวจ session จริงที่นี่ (proxy ตรวจแค่ว่ามี cookie) · หน้าตาอยู่ที่ admin-shell.tsx (theme ตาม evt-office)
import { evtOfficeEnabled } from "@/server/evt-office";
import { requireUser } from "@/server/page-auth";
import { AdminShell } from "./admin-shell";
import { ROLE_LABELS, navFor } from "./nav";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  // cookie หมดอายุ / ถูก logout ที่อื่น → login ใหม่
  const user = await requireUser();
  const items = navFor(user.role).map(({ href, icon, label, sub }) => ({ href, icon, label, sub: sub?.map((s) => ({ href: s.href, label: s.label })) }));
  return (
    <AdminShell items={items} user={{ displayName: user.displayName, roleLabel: ROLE_LABELS[user.role], isAdmin: user.role === "super_admin", canChangePassword: !evtOfficeEnabled() }}>
      {children}
    </AdminShell>
  );
}
