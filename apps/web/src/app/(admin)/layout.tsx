// โครงหน้าหลังบ้าน — ตรวจ session จริงที่นี่ (proxy ตรวจแค่ว่ามี cookie)
import Link from "next/link";
import { requireUser } from "@/server/page-auth";
import { LogoutButton } from "./logout-button";
import { ROLE_LABELS, navFor } from "./nav";
import { SideNav } from "./side-nav";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  // cookie หมดอายุ / ถูก logout ที่อื่น → login ใหม่
  const user = await requireUser();
  const items = navFor(user.role).map(({ href, label }) => ({ href, label }));

  return (
    <div className="min-h-screen md:flex">
      <aside className="border-b border-slate-200 bg-white md:w-56 md:shrink-0 md:border-r md:border-b-0">
        <div className="flex items-center justify-between px-4 py-3 md:block md:py-5">
          <Link href="/" className="font-semibold">
            EVT Ad Content
          </Link>
        </div>
        <SideNav items={items} />
      </aside>
      <div className="min-w-0 flex-1">
        <header className="flex items-center justify-end gap-3 border-b border-slate-200 bg-white px-4 py-2 text-sm">
          <span className="truncate">
            {user.displayName} <span className="text-slate-500">· {ROLE_LABELS[user.role]}</span>
          </span>
          <Link href="/account/password" className="text-slate-600 underline hover:text-slate-900">
            เปลี่ยนรหัสผ่าน
          </Link>
          <LogoutButton />
        </header>
        <main className="mx-auto max-w-6xl p-4 md:p-8">{children}</main>
      </div>
    </div>
  );
}
