import { and, asc, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@evt/ad-db";
import { batteryAnalysis, batteryInsights } from "@/server/battery";
import { batteryDays, listAppInstalls } from "@/server/routes/admin-app-installs";
import { listAppKeys } from "@/server/routes/admin-app-keys";
import { latestAppRelease, listAppReleases } from "@/server/routes/admin-app-releases";
import { listDevices } from "@/server/routes/admin-devices";
import { listProjects } from "@/server/projects";
import { requireSection } from "../section";
import { AppInstalls } from "./app-installs";
import { AppKeys } from "./app-keys";
import { AppReleases } from "./app-releases";
import { BatteryAnalysis } from "./battery-analysis";
import { DevicesManager } from "./devices-manager";

export default async function DevicesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { user, item } = await requireSection("/devices");
  const days = batteryDays((await searchParams).battery);
  const battery = await batteryAnalysis(user, days);
  const [devices, projects, installs] = await Promise.all([listDevices(user, undefined, true), listProjects(user), listAppInstalls(user)]);
  const activeProjects = projects.filter((p) => p.active).map((p) => ({ code: p.code, name: p.name }));
  const latest = await latestAppRelease();
  return (
    <div>
      <h1 className="text-xl font-bold text-gray-900">{item.label}</h1>
      <p className="mt-0.5 text-sm text-gray-500">{item.desc}</p>
      <AppInstalls
        installs={installs}
        projects={activeProjects}
        latest={latest ? { versionCode: latest.versionCode, versionName: latest.versionName } : null}
        routes={await getDb()
          .select({ id: schema.routeRefs.routeId, projectCode: schema.routeRefs.projectCode, name: schema.routeRefs.name })
          .from(schema.routeRefs)
          .where(and(eq(schema.routeRefs.active, true), inArray(schema.routeRefs.projectCode, activeProjects.length ? activeProjects.map((p) => p.code) : [""])))
          .orderBy(asc(schema.routeRefs.name))}
      />
      <BatteryAnalysis days={days} rows={battery} insights={batteryInsights(battery)} />
      <DevicesManager devices={devices.filter((d) => d.active)} />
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
