// ป้ายชื่อภาษาไทยของ audit log (AD-156) — ไม่มี import ฝั่ง server ใช้ได้ทั้งหน้าเว็บ (client) และ CSV
// ค่าที่ไม่อยู่ในตาราง (log เก่า/ค่าใหม่ที่ยังไม่ได้ใส่ป้าย) แสดงเป็นรหัสเดิม

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  create: "สร้าง",
  update: "แก้ไข",
  delete: "ลบ",
  approve: "อนุมัติ",
  reject: "ปฏิเสธ",
  rotate_key: "ออก key ใหม่",
  register: "ลงทะเบียน",
  export: "ส่งออกข้อมูล",
  login: "เข้าสู่ระบบ",
  login_failed: "เข้าสู่ระบบไม่สำเร็จ",
  logout: "ออกจากระบบ",
  change_password: "เปลี่ยนรหัสผ่าน",
  reset_password: "รีเซ็ตรหัสผ่าน",
};

export const AUDIT_ENTITY_LABELS: Record<string, string> = {
  auth: "การเข้าสู่ระบบ",
  user: "ผู้ใช้",
  project: "โครงการ",
  advertiser: "ผู้ลงโฆษณา",
  campaign: "แคมเปญ",
  creative: "สื่อในแคมเปญ",
  media: "ไฟล์สื่อ",
  device: "อุปกรณ์ (แบบเก่า)",
  app_install: "เครื่องในรถ",
  app_api_key: "key แอป",
  app_release: "เวอร์ชันแอป",
  music_track: "เพลง",
  music_settings: "ตั้งค่าการเล่นเพลง",
  emergency: "ประกาศ",
  report: "รายงาน",
  audit: "บันทึกการใช้งาน",
};

export const AUDIT_ACTOR_LABELS: Record<string, string> = { user: "ผู้ใช้", system: "ระบบ", device: "เครื่องในรถ" };

/** ชื่อฟิลด์ใน changes → ภาษาไทย */
export const AUDIT_FIELD_LABELS: Record<string, string> = {
  name: "ชื่อ",
  label: "ชื่อเครื่อง",
  kind: "ประเภท",
  status: "สถานะ",
  active: "เปิดใช้",
  disabled: "ปิดใช้",
  revoked: "ยกเลิก",
  ownerProjectCode: "โครงการเจ้าของ",
  advertiserId: "ผู้ลงโฆษณา",
  categoryCode: "หมวด",
  startDate: "วันเริ่ม",
  endDate: "วันสิ้นสุด",
  startsAt: "เริ่ม",
  expiresAt: "สิ้นสุด",
  dailyStart: "เวลาเริ่มในวัน",
  dailyEnd: "เวลาสิ้นสุดในวัน",
  daysOfWeek: "วันในสัปดาห์",
  maxPlaysPerHour: "รอบต่อชั่วโมง",
  geofenceRadiusM: "รัศมี geofence (m)",
  displayMs: "เวลาแสดง (ms)",
  durationMs: "เวลาแสดง (ms)",
  message: "ข้อความ",
  routeIds: "เส้นทาง",
  appInstallIds: "เครื่อง",
  assignedProjectCode: "โครงการ",
  assignedRouteId: "เส้นทาง",
  stopId: "ป้าย",
  vehicleRef: "รถ",
  plateNumber: "เลขทะเบียน",
  chassisNumber: "เลข Chassis",
  outOfService: "งดให้บริการ",
  requireAdApproval: "ต้องอนุมัติโฆษณา",
  prSharePercent: "สัดส่วนคอนเทนต์โครงการ (%)",
  blockedCategories: "หมวดที่ห้าม",
  title: "ชื่อเพลง",
  licenseNote: "ที่มาของสิทธิ์เปิดเพลง",
  projects: "โครงการ",
  trackIds: "ลำดับเพลง",
  enabled: "เปิดเพลง",
  allDevices: "ทุกเครื่อง",
  installIds: "จอในรถที่เล่นเพลง",
  defaultVolumePct: "ระดับเสียงเริ่มต้น (%)",
  hours: "ช่วงเวลาเล่น",
  playSet: "จำนวนเพลงต่อรอบ / เวลาพัก",
};

export const actionLabel = (a: string) => AUDIT_ACTION_LABELS[a] ?? a;
export const entityLabel = (e: string) => AUDIT_ENTITY_LABELS[e] ?? e;
export const fieldLabel = (f: string) => (f.startsWith("approval:") ? `การอนุมัติของโครงการ ${f.slice(9)}` : (AUDIT_FIELD_LABELS[f] ?? f));

/** ค่าใน changes → ข้อความสั้นที่คนอ่านได้ */
export function formatAuditValue(v: unknown): string {
  if (v === null || v === undefined || v === "") return "(ไม่มี)";
  if (typeof v === "boolean") return v ? "ใช่" : "ไม่";
  if (Array.isArray(v)) return v.length ? v.join(", ") : "(ไม่มี)";
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v)) {
    const d = new Date(v);
    if (!Number.isNaN(d.getTime())) return d.toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "short", timeStyle: "short" });
  }
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

/** หน้าในหลังบ้านของรายการ — null = ไม่มีหน้า/ไม่รู้ */
export function auditEntityHref(r: { entity: string; entityId: string | null; parentId: string | null; projectCode: string | null }): string | null {
  if (r.entity === "campaign" && r.entityId) return `/campaigns/${r.entityId}`;
  if (r.entity === "creative" && r.parentId) return `/campaigns/${r.parentId}`;
  if (r.entity === "advertiser" && r.entityId) return `/advertisers/${r.entityId}`;
  if (r.entity === "media" && r.parentId) return `/advertisers/${r.parentId}`;
  if (r.entity === "app_install" || r.entity === "device" || r.entity === "app_api_key" || r.entity === "app_release") return "/devices";
  if (r.entity === "emergency") return "/emergency";
  if (r.entity === "project") return "/projects";
  return null;
}
