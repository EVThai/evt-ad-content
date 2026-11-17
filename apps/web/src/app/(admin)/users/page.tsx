import { listActiveProjects, listUsers } from "@/server/users";
import { ROLE_LABELS } from "../nav";
import { requireSection } from "../section";
import { UsersManager } from "./users-manager";

export default async function UsersPage() {
  const { user, item } = await requireSection("/users");
  const [users, projects] = await Promise.all([listUsers(), listActiveProjects()]);
  return (
    <div>
      <h1 className="text-2xl font-semibold">{item.label}</h1>
      <p className="mt-1 text-slate-600">{item.desc}</p>
      <UsersManager users={users} projects={projects} roleLabels={ROLE_LABELS} meId={user.id} />
    </div>
  );
}
