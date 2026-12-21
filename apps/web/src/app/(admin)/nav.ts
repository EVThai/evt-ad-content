// เมนูหลังบ้าน + role ที่เห็นแต่ละเมนู — หน้าใช้ตารางนี้ตรวจสิทธิ์ด้วย (requireSection)
import type { UserRole } from "@evt/ad-shared";

/** เมนูย่อย — สิทธิ์ตามเมนูหลัก */
export type NavSub = { href: string; label: string; desc: string };
/** icon = ชื่อ key ใน admin-shell.tsx (ส่งชื่อแทน component เพราะ layout เป็น server component) · sub = เมนูย่อยใต้เมนูนี้ */
export type NavItem = { href: string; icon: string; label: string; desc: string; roles: readonly UserRole[]; task: string; sub?: readonly NavSub[] };

const ALL: readonly UserRole[] = ["super_admin", "sales", "project_admin", "ad_approver"];

export const NAV: readonly NavItem[] = [
  { href: "/campaigns", icon: "campaigns", label: "แคมเปญ", desc: "สร้างและตั้งเวลาโฆษณา / ประชาสัมพันธ์ของโครงการ", roles: ALL, task: "AD-106" },
  { href: "/approvals", icon: "approvals", label: "อนุมัติโฆษณา", desc: "โฆษณาที่รอโครงการอนุมัติ", roles: ["super_admin", "project_admin"], task: "AD-110" },
  { href: "/advertisers", icon: "advertisers", label: "ผู้ลงโฆษณา / สื่อ", desc: "ผู้ลงโฆษณาและคลังสื่อของแต่ละราย (วิดีโอ ภาพ)", roles: ["super_admin", "sales", "project_admin"], task: "AD-105" },
  { href: "/projects", icon: "projects", label: "โครงการ", desc: "หมวดที่ห้ามแสดง · การอนุมัติโฆษณา · สัดส่วนคอนเทนต์โครงการ", roles: ["super_admin", "project_admin"], task: "AD-102" },
  { href: "/devices", icon: "devices", label: "อุปกรณ์", desc: "เครื่องลงทะเบียนเองเมื่อเปิดแอป — กำหนดโครงการ/เส้นทาง สั่งอัพเดตโฆษณา สถานะ อัปเดตแอป", roles: ["super_admin", "project_admin"], task: "AD-111",
    sub: [
      { href: "/devices", label: "เครื่องในรถ", desc: "เครื่องลงทะเบียนเองเมื่อเปิดแอป — กำหนดโครงการ/เส้นทาง สั่งอัพเดตโฆษณา สถานะ อัปเดตแอป" },
      { href: "/devices/battery", label: "วิเคราะห์แบตเตอรี่", desc: "แบตลดต่อชั่วโมง เสียบไฟแต่แบตลด แบตต่ำ อุณหภูมิ — ข้อสังเกตเพื่อหาวิธีประหยัดแบต · CSV รายวัน" },
    ],
  },
  { href: "/emergency", icon: "emergency", label: "ประกาศ", desc: "ประกาศทั่วไปหรือประกาศฉุกเฉิน (เล็กน้อย/ปานกลาง/มาก) — ส่งทันทีหรือตั้งเวลา บันทึกไว้ใช้ซ้ำได้", roles: ["super_admin", "project_admin"], task: "AD-207" },
  { href: "/music", icon: "music", label: "เพลง", desc: "เพลงพื้นหลังที่จอในรถและจอป้ายเล่นตอนไม่มีโฆษณาหรือโฆษณาไม่มีเสียง — อัปโหลดเพลงที่มีสิทธิ์เปิดในที่สาธารณะ เลือกโครงการและลำดับ", roles: ["super_admin"], task: "AD-177" },
  { href: "/reports", icon: "reports", label: "รายงาน", desc: "Proof-of-Play รายวัน ต่อแคมเปญ / โครงการ / อุปกรณ์", roles: ALL, task: "AD-401" },
  { href: "/audit", icon: "audit", label: "บันทึกการใช้งาน", desc: "ใครทำอะไร เมื่อไร — ค้นหาย้อนหลัง ดูค่าเดิม → ค่าใหม่ ส่งออก CSV", roles: ["super_admin", "project_admin"], task: "AD-156" },
];

export const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: "ผู้ดูแลระบบ",
  sales: "ฝ่ายขาย",
  project_admin: "ผู้ดูแลโครงการ",
  ad_approver: "ผู้อนุมัติแคมเปญ",
};

export const navFor = (role: UserRole) => NAV.filter((n) => n.roles.includes(role));
