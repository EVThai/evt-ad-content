// หน้าเมนูที่ยังไม่ได้ทำ — ตรวจสิทธิ์ตาม NAV แล้วบอกว่างานอยู่ในคิวไหน
// ตอนทำหน้าจริง: เรียก requireSection(href) ต้นหน้า แล้วแทนที่ <SectionPlaceholder>
import { notFound } from "next/navigation";
import { requireUser } from "@/server/page-auth";
import { NAV } from "./nav";

/** ผู้ใช้ที่ login + มี role ที่เห็นเมนูนี้ — ไม่มีสิทธิ์ = 404 (ไม่บอกว่ามีหน้านี้) · เมนูย่อยใช้สิทธิ์ของเมนูหลัก แต่ชื่อ/คำอธิบายของตัวเอง */
export async function requireSection(href: string) {
  const parent = NAV.find((n) => n.href === href) ?? NAV.find((n) => n.sub?.some((s) => s.href === href));
  if (!parent) throw new Error(`ไม่มีเมนู ${href} ใน NAV`);
  const sub = parent.href === href ? undefined : parent.sub?.find((s) => s.href === href);
  const item = sub ? { ...parent, ...sub } : parent;
  const user = await requireUser(href);
  if (!item.roles.includes(user.role)) notFound();
  return { user, item };
}

export async function SectionPlaceholder({ href }: { href: string }) {
  const { item } = await requireSection(href);
  return (
    <div>
      <h1 className="text-xl font-bold text-gray-900">{item.label}</h1>
      <p className="mt-0.5 text-sm text-gray-500">{item.desc}</p>
      <p className="mt-6 rounded-xl border border-dashed border-gray-300 bg-white p-4 text-sm text-gray-500">
        ยังไม่เปิดใช้ — อยู่ในคิวงาน {item.task}
      </p>
    </div>
  );
}
