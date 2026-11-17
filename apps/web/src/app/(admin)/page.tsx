// หน้าแรกหลังบ้าน — การ์ดเมนูตาม role (หน้าจริงแต่ละเมนูอยู่ในคิวงาน docs/TASK-QUEUE.md)
import Link from "next/link";
import { requireUser } from "@/server/page-auth";
import { navFor } from "./nav";

export default async function Home() {
  const user = await requireUser();
  return (
    <div>
      <h1 className="text-2xl font-semibold">สวัสดี {user.displayName}</h1>
      <p className="mt-1 text-slate-600">ระบบบริหารโฆษณาและคอนเทนต์สำหรับโครงการเดินรถ</p>
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {navFor(user.role).map((s) => (
          <Link key={s.href} href={s.href} className="rounded-lg border border-slate-200 bg-white p-5 hover:border-slate-400">
            <h2 className="font-medium">{s.label}</h2>
            <p className="mt-1 text-sm text-slate-600">{s.desc}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
