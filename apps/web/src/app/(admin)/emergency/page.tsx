import { and, asc, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@evt/ad-db";
import { announcementStyles } from "@/server/manifest";
import { listProjects } from "@/server/projects";
import { listAppInstalls } from "@/server/routes/admin-app-installs";
import { EMERGENCY_DURATIONS, listEmergencies } from "@/server/routes/admin-emergency";
import { requireSection } from "../section";
import { AnnouncementStyles } from "./announcement-styles";
import { EmergencyConsole } from "./emergency-console";

export default async function EmergencyPage() {
  const { user, item } = await requireSection("/emergency");
  const [emergencies, projects, installs, styles] = await Promise.all([
    listEmergencies(user),
    listProjects(user),
    listAppInstalls(user),
    announcementStyles(getDb()),
  ]);
  const active = projects.filter((p) => p.active);
  // เลือกขึ้นเฉพาะเส้นทาง/เครื่องได้ (AD-136)
  const routes = await getDb()
    .select({ id: schema.routeRefs.routeId, projectCode: schema.routeRefs.projectCode, name: schema.routeRefs.name })
    .from(schema.routeRefs)
    .where(and(eq(schema.routeRefs.active, true), inArray(schema.routeRefs.projectCode, active.length ? active.map((p) => p.code) : [""])))
    .orderBy(asc(schema.routeRefs.name));
  return (
    <div>
      <h1 className="text-xl font-bold text-gray-900">{item.label}</h1>
      <p className="mt-0.5 text-sm text-gray-500">{item.desc}</p>
      <p className="mt-1 text-sm text-gray-500">
        จอในรถได้ภายใน ~1 นาที ในกรอบเดียวกับป้ายถัดไป: ประกาศทั่วไปเล่นในรอบเดียวกับป้ายและโฆษณา · ฉุกเฉินเล็กน้อย/ปานกลางสลับกับป้ายถัดไป (โฆษณาหยุด) · ฉุกเฉินมากขึ้นเต็มจอ
        ไม่มีป้าย/โฆษณา/ปุ่มปิด · ฉุกเฉินทุกระดับอ่านออกเสียงซ้ำทุก 5 นาที · จอป้ายแสดงแถบข้อความเฉพาะประกาศฉุกเฉินทั้งโครงการ · ส่งทันที หรือตั้งช่วงวันที่ วันในสัปดาห์ และเวลาในวัน · บันทึกไว้แก้ไข/คัดลอก/ปิด-เปิดได้
      </p>
      <EmergencyConsole
        emergencies={emergencies}
        projects={active.map((p) => ({ code: p.code, name: p.name }))}
        routes={routes}
        devices={installs
          .filter((i) => i.registered && !i.disabled)
          .map((i) => ({
            id: i.id,
            name: i.label ?? i.model ?? i.id.slice(0, 8),
            projectCodes: [i.assignedProjectCode, i.projectCode].filter((x): x is string => !!x),
          }))}
        durations={[...EMERGENCY_DURATIONS]}
        styles={styles}
      />
      <div className="mt-6">
        <AnnouncementStyles styles={styles} canEdit={user.role === "super_admin"} />
      </div>
    </div>
  );
}
