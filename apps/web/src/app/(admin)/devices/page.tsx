import { listAppInstalls } from "@/server/routes/admin-app-installs";
import { listAppKeys } from "@/server/routes/admin-app-keys";
import { listDevices } from "@/server/routes/admin-devices";
import { listProjects } from "@/server/projects";
import { requireSection } from "../section";
import { AppInstalls } from "./app-installs";
import { AppKeys } from "./app-keys";
import { DevicesManager } from "./devices-manager";

export default async function DevicesPage() {
  const { user, item } = await requireSection("/devices");
  const [devices, projects] = await Promise.all([listDevices(user, undefined, true), listProjects(user)]);
  return (
    <div>
      <h1 className="text-xl font-bold text-gray-900">{item.label}</h1>
      <p className="mt-0.5 text-sm text-gray-500">{item.desc}</p>
      <DevicesManager devices={devices} projects={projects.filter((p) => p.active).map((p) => ({ code: p.code, name: p.name }))} />
      <AppInstalls installs={await listAppInstalls(user)} />
      {user.role === "super_admin" && <AppKeys keys={await listAppKeys()} />}
    </div>
  );
}
