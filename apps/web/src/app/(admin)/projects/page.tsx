import { listCategories, listProjects } from "@/server/projects";
import { requireSection } from "../section";
import { ProjectsManager } from "./projects-manager";

export default async function ProjectsPage() {
  const { user, item } = await requireSection("/projects");
  const [projects, categories] = await Promise.all([listProjects(user), listCategories()]);
  return (
    <div>
      <h1 className="text-2xl font-semibold">{item.label}</h1>
      <p className="mt-1 text-slate-600">{item.desc}</p>
      <p className="mt-1 text-sm text-slate-500">ชื่อโครงการ สาย และป้าย มาจากระบบ fleet — แก้ที่ evt-fleet-mangement</p>
      <ProjectsManager projects={projects} categories={categories.map((c) => ({ code: c.code, name: c.nameTh }))} />
    </div>
  );
}
