import { lastProjectSync, listCategories, listProjects } from "@/server/projects";
import { requireSection } from "../section";
import { ProjectsManager } from "./projects-manager";
import { SyncButton } from "./sync-button";

export default async function ProjectsPage() {
  const { user, item } = await requireSection("/projects");
  const [projects, categories, lastSync] = await Promise.all([listProjects(user), listCategories(), lastProjectSync()]);
  return (
    <div>
      <h1 className="text-xl font-bold text-gray-900">{item.label}</h1>
      <p className="mt-0.5 text-sm text-gray-500">{item.desc}</p>
      <p className="mt-1 mb-6 text-sm text-gray-500">ชื่อโครงการ สาย และป้าย ดึงจากระบบโครงการเดินรถ — แก้ที่ evt-fleet-mangement</p>
      <SyncButton lastSync={lastSync?.toISOString() ?? null} canSync={user.role === "super_admin"} />
      <ProjectsManager projects={projects} categories={categories.map((c) => ({ code: c.code, name: c.nameTh }))} canManageAdmins={user.role === "super_admin"} />
    </div>
  );
}
