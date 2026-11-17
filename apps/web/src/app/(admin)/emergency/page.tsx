import { listProjects } from "@/server/projects";
import { EMERGENCY_DURATIONS, listEmergencies } from "@/server/routes/admin-emergency";
import { requireSection } from "../section";
import { EmergencyConsole } from "./emergency-console";

export default async function EmergencyPage() {
  const { user, item } = await requireSection("/emergency");
  const [emergencies, projects] = await Promise.all([listEmergencies(user), listProjects(user)]);
  return (
    <div>
      <h1 className="text-xl font-bold text-gray-900">{item.label}</h1>
      <p className="mt-0.5 text-sm text-gray-500">{item.desc}</p>
      <p className="mt-1 text-sm text-gray-500">
        จอในรถอ่านออกเสียงทันทีและซ้ำทุก 5 นาที พร้อมแสดงแถบข้อความ · จอป้ายแสดงแถบข้อความ · จนกว่าจะหมดเวลาหรือยกเลิก · ใช้เฉพาะเหตุจำเป็น
      </p>
      <EmergencyConsole
        emergencies={emergencies}
        projects={projects.filter((p) => p.active).map((p) => ({ code: p.code, name: p.name }))}
        durations={[...EMERGENCY_DURATIONS]}
      />
    </div>
  );
}
