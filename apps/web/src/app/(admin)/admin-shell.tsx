"use client";

// โครงหน้าหลังบ้านแบบเดียวกับ evt-office (DashboardShell): sidebar เขียวเข้มตรึงซ้าย + topbar ขาว
// desktop ย่อ sidebar ได้ (จำใน localStorage) · มือถือเปิดเป็นลิ้นชัก
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { IconType } from "react-icons";
import {
  FaAngleDoubleLeft,
  FaAngleDoubleRight,
  FaBars,
  FaBroadcastTower,
  FaBullhorn,
  FaChartBar,
  FaCheckDouble,
  FaChevronRight,
  FaFolderOpen,
  FaHandshake,
  FaHistory,
  FaKey,
  FaMapMarkedAlt,
  FaMusic,
  FaSignOutAlt,
  FaTimes,
  FaTv,
} from "react-icons/fa";
import { MdDashboard } from "react-icons/md";

const ICONS: Record<string, IconType> = {
  campaigns: FaBullhorn,
  approvals: FaCheckDouble,
  media: FaFolderOpen,
  advertisers: FaHandshake,
  projects: FaMapMarkedAlt,
  devices: FaTv,
  emergency: FaBroadcastTower,
  music: FaMusic,
  reports: FaChartBar,
  audit: FaHistory,
};

const COLLAPSED_KEY = "evt_ad_sidebar_collapsed";

type Item = { href: string; icon: string; label: string; sub?: { href: string; label: string }[] };

function NavLink({ href, label, Icon, active, collapsed, onNavigate }: { href: string; label: string; Icon: IconType; active: boolean; collapsed: boolean; onNavigate: () => void }) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      title={collapsed ? label : undefined}
      aria-current={active ? "page" : undefined}
      className={`relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all ${collapsed ? "lg:justify-center" : ""} ${
        active ? "bg-brand text-white shadow-md" : "text-white/70 hover:bg-white/10 hover:text-white"
      }`}
    >
      <Icon size={16} className="flex-shrink-0" />
      <span className={`flex-1 truncate whitespace-nowrap ${collapsed ? "lg:hidden" : ""}`}>{label}</span>
      {active && <FaChevronRight size={10} className={`opacity-60 ${collapsed ? "lg:hidden" : ""}`} />}
    </Link>
  );
}

export function AdminShell({
  items,
  user,
  children,
}: {
  items: Item[];
  user: { displayName: string; roleLabel: string; isAdmin: boolean; canChangePassword: boolean };
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(COLLAPSED_KEY) === "1");
    } catch {}
  }, []);

  // มือถือ: เปิดเมนูแล้วล็อกการเลื่อนของหน้าด้านหลัง
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  const toggleCollapsed = () =>
    setCollapsed((prev) => {
      try {
        localStorage.setItem(COLLAPSED_KEY, prev ? "0" : "1");
      } catch {}
      return !prev;
    });

  async function logout() {
    setBusy(true);
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
    window.location.assign("/login");
  }

  const isActive = (href: string) => pathname === href || pathname.startsWith(href + "/");
  const current = items.find((i) => isActive(i.href));
  // เมนูย่อยที่ตรงที่สุด (path ยาวสุดที่ขึ้นต้นตรงกัน) — /devices/battery ไม่ทำให้ "เครื่องในรถ" (/devices) ติดด้วย
  const activeSub = (i: Item) =>
    i.sub?.filter((s) => isActive(s.href)).sort((a, b) => b.href.length - a.href.length)[0]?.href;
  const currentSub = current?.sub?.find((s) => s.href === activeSub(current));
  const pageTitle = pathname === "/" ? "ภาพรวม" : current ? (currentSub && currentSub.href !== current.href ? `${current.label} · ${currentSub.label}` : current.label) : "EVT Ad Content";
  const close = () => setOpen(false);

  return (
    <div className="flex min-h-dvh bg-gray-100">
      {open && <div className="fixed inset-0 z-20 bg-black/40 lg:hidden" onClick={close} />}

      <aside
        className={`fixed top-0 left-0 z-30 flex h-dvh w-64 max-w-[85vw] flex-col bg-brand-deep transition-all duration-300 ${
          open ? "translate-x-0" : "-translate-x-full"
        } lg:translate-x-0 ${collapsed ? "lg:w-20" : ""}`}
      >
        <div className={`flex items-center gap-3 border-b border-white/10 px-5 py-5 ${collapsed ? "lg:justify-center lg:px-0" : ""}`}>
          <Image src="/Logo.png" alt="EVT" width={36} height={36} className="flex-shrink-0 object-contain" />
          <div className={`whitespace-nowrap ${collapsed ? "lg:hidden" : ""}`}>
            <p className="text-sm leading-tight font-bold text-white">EVT Ad Content</p>
            <p className="text-xs text-white/50">โฆษณาและคอนเทนต์</p>
          </div>
          <button type="button" className="ml-auto text-white/60 hover:text-white lg:hidden" onClick={close} aria-label="ปิดเมนู">
            <FaTimes size={16} />
          </button>
        </div>

        <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain px-3 py-4">
          <NavLink href="/" label="ภาพรวม" Icon={MdDashboard} active={pathname === "/"} collapsed={collapsed} onNavigate={close} />
          {items.map((i) => (
            <div key={i.href}>
              <NavLink href={i.href} label={i.label} Icon={ICONS[i.icon] ?? FaFolderOpen} active={isActive(i.href) && (!i.sub || collapsed)} collapsed={collapsed} onNavigate={close} />
              {i.sub && (
                <ul className={`mt-1 ml-5 space-y-0.5 border-l border-white/15 pl-3 ${collapsed ? "lg:hidden" : ""}`} aria-label={`เมนูย่อย ${i.label}`}>
                  {i.sub.map((s) => {
                    const on = activeSub(i) === s.href;
                    return (
                      <li key={s.href}>
                        <Link
                          href={s.href}
                          onClick={close}
                          aria-current={on ? "page" : undefined}
                          className={`block truncate rounded-lg px-3 py-1.5 text-sm transition-all ${on ? "bg-brand font-medium text-white shadow-md" : "text-white/60 hover:bg-white/10 hover:text-white"}`}
                        >
                          {s.label}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ))}
        </nav>

        <div className="flex-shrink-0 space-y-1 border-t border-white/10 px-3 py-3 lg:space-y-2 lg:py-4">
          <div className={`flex items-center gap-3 px-3 py-2 ${collapsed ? "lg:justify-center" : ""}`} title={`${user.displayName}\n${user.roleLabel}`}>
            <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-brand-light text-sm font-bold text-white">
              {user.displayName[0]?.toUpperCase()}
            </div>
            <div className={`min-w-0 ${collapsed ? "lg:hidden" : ""}`}>
              <p className="truncate text-sm font-medium text-white">{user.displayName}</p>
              <p className="truncate text-xs text-white/50">{user.roleLabel}</p>
            </div>
          </div>
          {user.canChangePassword && (
            <Link
              href="/account/password"
              onClick={close}
              title={collapsed ? "เปลี่ยนรหัสผ่าน" : undefined}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-white/70 transition-all hover:bg-white/10 hover:text-white ${collapsed ? "lg:justify-center" : ""}`}
            >
              <FaKey size={14} className="flex-shrink-0" />
              <span className={`whitespace-nowrap ${collapsed ? "lg:hidden" : ""}`}>เปลี่ยนรหัสผ่าน</span>
            </Link>
          )}
          <button
            type="button"
            onClick={logout}
            disabled={busy}
            title={collapsed ? "ออกจากระบบ" : undefined}
            className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-white/70 transition-all hover:bg-white/10 hover:text-white disabled:opacity-60 ${collapsed ? "lg:justify-center" : ""}`}
          >
            <FaSignOutAlt size={14} className="flex-shrink-0" />
            <span className={`whitespace-nowrap ${collapsed ? "lg:hidden" : ""}`}>ออกจากระบบ</span>
          </button>
        </div>
      </aside>

      <div className={`flex min-w-0 flex-1 flex-col transition-all duration-300 ${collapsed ? "lg:pl-20" : "lg:pl-64"}`}>
        <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-gray-200 bg-white px-4 py-3 shadow-sm sm:px-6">
          <button type="button" className="p-1 text-gray-500 hover:text-gray-900 lg:hidden" onClick={() => setOpen(true)} aria-label="เปิดเมนู">
            <FaBars size={18} />
          </button>
          <button
            type="button"
            className="hidden p-1 text-gray-500 hover:text-gray-900 lg:block"
            onClick={toggleCollapsed}
            aria-label={collapsed ? "ขยายเมนู" : "ย่อเมนู"}
            title={collapsed ? "ขยายเมนู" : "ย่อเมนู"}
          >
            {collapsed ? <FaAngleDoubleRight size={16} /> : <FaAngleDoubleLeft size={16} />}
          </button>
          <p className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-800">{pageTitle}</p>
          <div className="hidden items-center gap-2 text-xs text-gray-400 sm:flex">
            <span>
              ยินดีต้อนรับ <span className="font-medium text-gray-600">{user.displayName}</span>
            </span>
            <span className={`rounded-full px-2 py-0.5 font-medium ${user.isAdmin ? "bg-brand text-white" : "bg-gray-100 text-gray-600"}`}>{user.roleLabel}</span>
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
