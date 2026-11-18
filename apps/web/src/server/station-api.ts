// อ่านข้อมูลโครงการ/สาย/ป้ายจาก Station API ของ evt-fleet-mangement (สเปกเดียวกับที่แอปเสียงตามสายใช้)
import { z } from "zod";
import { env } from "./env";

const projectsSchema = z.object({
  projects: z.array(z.object({ project_code: z.string(), project_name: z.string() })),
});

const routeStopsSchema = z.object({
  routes: z.array(
    z.object({
      route_id: z.number().int(),
      route_name: z.string(),
      route_color: z.string().nullable().optional(),
      stops: z.array(
        z.object({
          sequence: z.number().int(),
          stop_id: z.number().int(),
          stop_name: z.string(),
          // แอป StationAnnouncer รับ location เป็น null ได้ — ตรงกันเพื่อไม่ให้ป้ายเดียวทำ sync ทั้งรอบล้ม
          location: z.object({ coordinates: z.tuple([z.number(), z.number()]) }).nullable().optional(),
          display_name_th: z.string().nullable().optional(),
          display_name_en: z.string().nullable().optional(),
        }),
      ),
    }),
  ),
});

async function get<T>(path: string, schema: z.ZodType<T>): Promise<T> {
  const { baseUrl, apiKey } = env.stationApi();
  const res = await fetch(`${baseUrl}${path}`, { headers: { "x-api-key": apiKey }, cache: "no-store" });
  if (!res.ok) throw new Error(`Station API ${path} → HTTP ${res.status}`);
  return schema.parse(await res.json());
}

export const stationApi = {
  projects: () => get("/projects", projectsSchema).then((r) => r.projects),
  routeStops: (projectCode: string) =>
    get(`/projects/${encodeURIComponent(projectCode)}/route-stops`, routeStopsSchema).then((r) => r.routes),
};
