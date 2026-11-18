import { and, asc, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@evt/ad-db";
import { listProjects } from "@/server/projects";
import { listAppInstalls } from "@/server/routes/admin-app-installs";
import { EMERGENCY_DURATIONS, listEmergencies } from "@/server/routes/admin-emergency";
import { requireSection } from "../section";
import { EmergencyConsole } from "./emergency-console";

export default async function EmergencyPage() {
  const { user, item } = await requireSection("/emergency");
  const [emergencies, projects, installs] = await Promise.all([listEmergencies(user), listProjects(user), listAppInstalls(user)]);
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
        จอในรถขึ้นเต็มจอและอ่านออกเสียง ซ้ำทุก 5 นาที (ถึงเครื่องภายใน ~1 นาที) · จอป้ายแสดงแถบข้อความ (เฉพาะประกาศทั้งโครงการ) · จนกว่าจะหมดเวลาหรือยกเลิก · เลือกขึ้นเฉพาะเส้นทางหรือเครื่องได้ · ใช้เฉพาะเหตุจำเป็น
      </p>
      <EmergencyConsole
        emergencies={emergencies}
        projects={active.map((p) => ({ code: p.code, name: p.name }))}
        routes={routes}
        devices={installs
          .filter((i) => i.registered && !i.disabled)
          .map((i) => ({ id: i.id, name: i.label ?? i.model ?? i.id.slice(0, 8), projectCodes: [i.assignedProjectCode, i.projectCode].filter((x): x is string => !!x) }))}
        durations={[...EMERGENCY_DURATIONS]}
      />
    </div>
  );
}
