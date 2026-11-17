// เมนูหลังบ้าน + role ที่เห็นแต่ละเมนู — หน้าใช้ตารางนี้ตรวจสิทธิ์ด้วย (requireSection)
import type { UserRole } from "@evt/ad-shared";

export type NavItem = { href: string; label: string; desc: string; roles: readonly UserRole[]; task: string };

const ALL: readonly UserRole[] = ["super_admin", "sales", "project_admin", "ad_approver"];

export const NAV: readonly NavItem[] = [
  { href: "/campaigns", label: "แคมเปญ", desc: "สร้างและตั้งเวลาโฆษณา / ประชาสัมพันธ์ของโครงการ", roles: ALL, task: "AD-106" },
  { href: "/approvals", label: "อนุมัติโฆษณา", desc: "โฆษณาที่รอโครงการอนุมัติ", roles: ["super_admin", "project_admin"], task: "AD-110" },
  { href: "/media", label: "คลังสื่อ", desc: "อัปโหลดวิดีโอ ภาพ เสียง (เก็บใน Cloudflare R2)", roles: ["super_admin", "sales", "project_admin"], task: "AD-103" },
  { href: "/advertisers", label: "ผู้ลงโฆษณา", desc: "ชื่อองค์กรผู้ลงโฆษณา", roles: ["super_admin", "sales"], task: "AD-105" },
  { href: "/projects", label: "โครงการ", desc: "หมวดที่ห้ามแสดง · การอนุมัติโฆษณา · สัดส่วนคอนเทนต์โครงการ", roles: ["super_admin", "project_admin"], task: "AD-102" },
  { href: "/devices", label: "อุปกรณ์", desc: "แอปเสียงตามสายและจอป้าย — ลงทะเบียน ออก key สถานะ", roles: ["super_admin", "project_admin"], task: "AD-111" },
  { href: "/emergency", label: "ประกาศฉุกเฉิน", desc: "ส่งข้อความด่วนให้ทุกอุปกรณ์ในโครงการเล่น/แสดงทันที", roles: ["super_admin", "project_admin"], task: "AD-207" },
  { href: "/reports", label: "รายงาน", desc: "Proof-of-Play รายวัน ต่อแคมเปญ / โครงการ / อุปกรณ์", roles: ALL, task: "AD-401" },
  { href: "/users", label: "ผู้ใช้", desc: "บัญชีหลังบ้านและโครงการที่ดูแล", roles: ["super_admin"], task: "AD-101" },
];

export const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: "ผู้ดูแลระบบ",
  sales: "ฝ่ายขาย",
  project_admin: "ผู้ดูแลโครงการ",
  ad_approver: "ผู้อนุมัติแคมเปญ",
};

export const navFor = (role: UserRole) => NAV.filter((n) => n.roles.includes(role));
