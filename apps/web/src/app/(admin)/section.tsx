// หน้าเมนูที่ยังไม่ได้ทำ — ตรวจสิทธิ์ตาม NAV แล้วบอกว่างานอยู่ในคิวไหน
// ตอนทำหน้าจริง: เรียก requireSection(href) ต้นหน้า แล้วแทนที่ <SectionPlaceholder>
import { notFound } from "next/navigation";
import { requireUser } from "@/server/page-auth";
import { NAV } from "./nav";

/** ผู้ใช้ที่ login + มี role ที่เห็นเมนูนี้ — ไม่มีสิทธิ์ = 404 (ไม่บอกว่ามีหน้านี้) */
export async function requireSection(href: string) {
  const item = NAV.find((n) => n.href === href);
  if (!item) throw new Error(`ไม่มีเมนู ${href} ใน NAV`);
  const user = await requireUser(href);
  if (!item.roles.includes(user.role)) notFound();
  return { user, item };
}

export async function SectionPlaceholder({ href }: { href: string }) {
  const { item } = await requireSection(href);
  return (
    <div>
      <h1 className="text-2xl font-semibold">{item.label}</h1>
      <p className="mt-1 text-slate-600">{item.desc}</p>
      <p className="mt-6 rounded-md border border-dashed border-slate-300 bg-white p-4 text-sm text-slate-500">
        ยังไม่เปิดใช้ — อยู่ในคิวงาน {item.task}
      </p>
    </div>
  );
}
