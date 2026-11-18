import { listAppInstalls } from "@/server/routes/admin-app-installs";
import { listAppKeys } from "@/server/routes/admin-app-keys";
import { listAppReleases } from "@/server/routes/admin-app-releases";
import { listDevices } from "@/server/routes/admin-devices";
import { listProjects } from "@/server/projects";
import { requireSection } from "../section";
import { AppInstalls } from "./app-installs";
import { AppKeys } from "./app-keys";
import { AppReleases } from "./app-releases";
import { DevicesManager } from "./devices-manager";

export default async function DevicesPage() {
  const { user, item } = await requireSection("/devices");
  const [devices, projects, installs] = await Promise.all([listDevices(user, undefined, true), listProjects(user), listAppInstalls(user)]);
  return (
    <div>
      <h1 className="text-xl font-bold text-gray-900">{item.label}</h1>
      <p className="mt-0.5 text-sm text-gray-500">{item.desc}</p>
      <DevicesManager devices={devices} projects={projects.filter((p) => p.active).map((p) => ({ code: p.code, name: p.name }))} />
      <AppInstalls installs={installs} />
      {user.role === "super_admin" && (
        <AppReleases
          releases={await listAppReleases()}
          installsByVersion={installs.reduce<Record<string, number>>((acc, i) => (i.appVersion ? { ...acc, [i.appVersion]: (acc[i.appVersion] ?? 0) + 1 } : acc), {})}
        />
      )}
      {user.role === "super_admin" && <AppKeys keys={await listAppKeys()} />}
    </div>
  );
}
